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

export async function complete(body, key, signal) {
  const timeout = AbortSignal.timeout(90000)
  const response = await fetch(endpoint + "chat/completions", {
    ...options,
    method: "POST",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body,
  })
  if (!response.ok) return { error: response.status }
  const { id, usage, model, provider, choices } = await response.json()
  return { id, usage, model, provider, choice: choices?.[0] }
}
