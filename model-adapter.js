import { digest } from "./model-utils.js"

export const MAX_TOKENS = 512
export const defaultModel = "qwen/qwen3.5-27b"
export const providerName = "Alibaba"
export const providerTag = providerName.toLowerCase()
const endpoint = "https://openrouter.ai/api/v1/"
const options = { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" }

export const credentialLabel = "API-Schlüssel für OpenRouter"
export const credentialSecret = "OPENROUTER_API_KEY"

export async function estimate(jobs, signal) {
  const required = new Set(jobs.flatMap(({ sampling }) => Object.keys(profile(sampling))))
  const response = await fetch(endpoint + "models/" + defaultModel + "/endpoints", {
    ...options,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
  if (!response.ok) throw Error()
  const p = (await response.json()).data.endpoints.find((candidate) =>
    supportsReview(candidate, required),
  )?.pricing
  if (!p) throw Error()
  const size = jobs.reduce((n, j) => n + requestBody(defaultModel, j.job, j.format, j).length, 0)
  return {
    paid: Number(p.prompt) > 0 || Number(p.completion) > 0 || Number(p.request) > 0,
    usd: (size / 3) * p.prompt + jobs.length * (MAX_TOKENS * p.completion + Number(p.request ?? 0)),
    notice: `OpenRouter übermittelt Textstellen und Prüfaufträge ausschließlich an ${providerName}. Bereits gesendete Anfragen können auch bei Abbruch Kosten verursachen.`,
  }
}

const profiles = {
  precise: { temperature: 0 },
  general: { temperature: 0.7, top_p: 0.8, top_k: 20, presence_penalty: 1.5 },
  extraction: { temperature: 0.7, top_p: 0.8, top_k: 20, presence_penalty: 0 },
}

function profile(sampling = "precise") {
  if (!Object.hasOwn(profiles, sampling)) throw Error("Unbekanntes Samplingprofil")
  return profiles[sampling]
}

export function requestBody(model, job, format, { system, sampling } = {}) {
  if (model !== defaultModel) throw Error("Unerwartetes Modell")
  const messages = []
  if (system) messages.push({ role: "system", content: system })
  messages.push({ role: "user", content: JSON.stringify(job) })
  return JSON.stringify({
    model,
    ...profile(sampling),
    max_completion_tokens: MAX_TOKENS,
    reasoning: { enabled: false },
    response_format: format,
    provider: {
      only: [providerTag],
      allow_fallbacks: false,
      data_collection: "deny",
      require_parameters: true,
    },
    messages,
  })
}

function validPrice(value) {
  if (typeof value === "string" && value.trim()) value = Number(value)
  return Number.isFinite(value) && value >= 0
}

export function supportsReview(
  { model_id, tag, supported_parameters: parameters, reasoning, pricing },
  required = ["temperature"],
) {
  return (
    model_id === defaultModel &&
    tag === providerTag &&
    !reasoning?.mandatory &&
    Array.isArray(parameters) &&
    ["structured_outputs", "response_format", "reasoning", ...required].every((p) =>
      parameters.includes(p),
    ) &&
    (parameters.includes("max_tokens") || parameters.includes("max_completion_tokens")) &&
    [pricing?.prompt, pricing?.completion, pricing?.request ?? 0].every(validPrice)
  )
}

// Routing and transport options do not define the model task.
export function requestBasis(body, quantity, localTask) {
  return taskBasis(JSON.parse(body), quantity, localTask)
}

function taskBasis(request, quantity, localTask) {
  const { model, messages, response_format, reasoning, max_completion_tokens } = request
  return JSON.stringify({
    model,
    messages,
    format: response_format,
    temperature: request.temperature,
    top_p: request.top_p,
    top_k: request.top_k,
    presence_penalty: request.presence_penalty,
    reasoning,
    tokenLimit: max_completion_tokens,
    quantity,
    localTask,
  })
}

export function requestFits(body) {
  return new TextEncoder().encode(body).length <= 16000
}

// Reset uses epoch milliseconds. Organization capacity limits use durations.
function unitDelay(headers, waitMs) {
  for (const unit of ["requests", "tokens"]) {
    if (headers.get("x-ratelimit-remaining-" + unit) !== "0") continue
    const reset = headers.get("x-ratelimit-reset-" + unit) ?? ""
    const duration = reset
      .matchAll(/([\d.]+)(ms|s|m|h)/g)
      .reduce((ms, [, n, u]) => ms + Number(n) * { ms: 1, s: 1000, m: 60000, h: 3600000 }[u], 0)
    if (duration > 0) waitMs = Math.max(waitMs ?? 0, duration)
  }
  return waitMs
}

function limits({ headers, status }, error) {
  const retryAfter = headers.get("retry-after")
  const retry =
    headers.get("x-should-retry") !== "false" &&
    (status === 429 ||
      status === 503 ||
      (status === 402 &&
        error?.metadata?.limit_source === "openrouter_in_flight_budget" &&
        retryAfter !== null))
  let waitMs
  const now = Date.now()
  if (retry && retryAfter) {
    const delay = /^\d+(\.\d+)?$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - now
    if (Number.isFinite(delay)) waitMs = Math.max(0, delay)
  }
  if (headers.get("x-ratelimit-remaining") === "0" || (retry && waitMs === undefined)) {
    const delay = Number(headers.get("x-ratelimit-reset")) - now
    if (delay > 0) waitMs = Math.max(waitMs ?? 0, delay)
  }
  waitMs = unitDelay(headers, waitMs)
  return { ...(retry && { retry }), ...(waitMs !== undefined && { waitMs }) }
}

function responseError(data) {
  return data?.error ?? data?.choices?.[0]?.error
}

function requestIdentity({ request, taskId, requestKey, requestedAt, version }) {
  return { model: request.model, taskId, requestKey, requestedAt, version }
}

function completionResult(response, entry) {
  const error = responseError(entry.response)
  const type = error?.metadata?.error_type
  const errorType = typeof type === "string" && /^[a-z0-9_]{1,80}$/.test(type) ? type : undefined
  if (errorType) entry.errorType = errorType
  if (entry.status === 200 && !entry.response?.model && entry.response?.error) {
    const { code } = entry.response.error
    throw Error(["OpenRouter-Fehler", Number.isInteger(code) && code, errorType].filter(Boolean).join(" "))
  }
  const control = limits(response, error)
  const reply = decodeLog(entry)
  if (reply) return { ...control, ...reply, errorType }
  return {
    ...requestIdentity(entry),
    error: response.status,
    errorMessage: ["HTTP", response.status, errorType].filter(Boolean).join(" "),
    errorType,
    ...control,
  }
}

// Live calls and archived logs must interpret the same wire response identically.
export function decodeLog(entry, { strict = false } = {}) {
  if (entry.error || entry.status !== 200) return null
  const { request, response } = entry
  if (request?.model !== defaultModel || response?.model !== request.model)
    throw Error("Unerwartetes Antwortmodell")
  if (strict && response.provider !== providerName) throw Error("Unerwarteter Anbieter")
  const choice = response.choices?.[0]
  return {
    ...requestIdentity(entry),
    cost: response.usage?.cost,
    promptTokens: response.usage?.prompt_tokens,
    finish: responseError(response) ? "error" : choice?.finish_reason,
    content: choice?.message?.content,
  }
}

export async function complete(body, key, signal, log, version) {
  if (!Number.isSafeInteger(version) || version < 1) throw Error("Ungültige Regelversion")
  if (!requestFits(body)) throw RangeError("Auftrag zu groß")
  const request = JSON.parse(body)
  const requestKey = await digest(taskBasis(request))
  const requestedAt = new Date().toISOString()
  const entry = {
    requestedAt,
    version,
    requestKey,
    taskId: JSON.parse(request.messages.at(-1).content).id,
    request,
  }
  const start = performance.now()
  const redact = (text) => text.replaceAll(key, "[redacted]")
  try {
    const timeout = AbortSignal.timeout(90000)
    const response = await fetch(endpoint + "chat/completions", {
      ...options,
      method: "POST",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body,
    })
    entry.status = response.status
    entry.response = redact(await response.text())
    try {
      entry.response = JSON.parse(entry.response)
    } catch (e) {
      if (entry.status === 200) throw e
    }
    return completionResult(response, entry)
  } catch (error) {
    entry.error = error.name
    throw error
  } finally {
    entry.durationMs = Math.round(performance.now() - start)
    log(JSON.stringify(entry, (_, v) => (typeof v === "string" ? redact(v) : v)) + "\n")
  }
}
