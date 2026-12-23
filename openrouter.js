export const MAX_TOKENS = 512
export const defaultModel = "qwen/qwen3.5-27b"
const endpoint = "https://openrouter.ai/api/v1/"
const options = { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" }

export function fetchModels(signal) {
  return fetch(endpoint + "models", { ...options, signal })
}

export function requestBody(model, job, format) {
  return JSON.stringify({
    model,
    temperature: 0,
    max_tokens: MAX_TOKENS,
    reasoning: { enabled: false },
    response_format: format,
    provider: {
      data_collection: "deny",
      require_parameters: true,
      ...(model === defaultModel && { max_price: { prompt: 0.4, completion: 4 } }),
    },
    messages: [{ role: "user", content: JSON.stringify(job) }],
  })
}

export function requestFits(body) {
  return new TextEncoder().encode(body).length <= 16000
}

export function fileStamp(time = new Date()) {
  return new Date(time - time.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19)
    .replace("T", "_")
    .replace(/[-:]/g, "")
}

export async function complete(body, key, signal, log) {
  if (!requestFits(body)) throw RangeError("Auftrag zu groß")
  const request = JSON.parse(body)
  const timestamp = new Date().toISOString()
  const entry = { timestamp, taskId: JSON.parse(request.messages[0].content).id, request }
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
      if (response.ok) throw e
    }
    if (!response.ok) return { taskId: entry.taskId, model: request.model, error: response.status, timestamp }
    const { id, usage, model, provider, choices } = entry.response
    if (model !== request.model) throw Error("Unerwartetes Antwortmodell")
    const choice = choices?.[0]
    return {
      taskId: entry.taskId,
      id,
      usage,
      model,
      provider,
      finish: choice?.finish_reason,
      content: choice?.message?.content,
      timestamp,
    }
  } catch (error) {
    entry.error = error.name
    throw error
  } finally {
    entry.durationMs = Math.round(performance.now() - start)
    log(JSON.stringify(entry, (_, v) => (typeof v === "string" ? redact(v) : v)) + "\n", timestamp)
  }
}
