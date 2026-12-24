import {
  complete,
  defaultModel,
  digest,
  requestBasis,
  requestBody,
  requestFits,
  requestInterval,
} from "./openrouter.js"

// Masked quantities stay local. Only job and format enter the provider request.
export const modelJob = (engine, job, quantity) => ({
  job,
  format: engine.responseFormat(job),
  ...(quantity && { quantity }),
})

export function jobResult(engine, { job, quantity }, reply) {
  const plan = {
    subdimension: engine.ruleSubdimension(job.rule),
    rules: [job.rule],
    ...(quantity && { quantities: { [job.id]: quantity } }),
  }
  return engine.modelResult(plan, job, reply)
}

export const bodyFor = ({ job, format }, model) => requestBody(model, job, format)
export const resultKey = (item, model = defaultModel, hash = digest) =>
  hash(requestBasis(bodyFor(item, model), item.quantity))

export function prepareModel(jobs, model) {
  const items = jobs.map((item) => ({ ...item, body: bodyFor(item, model) }))
  if (items.some((item) => !requestFits(item.body))) throw Error("Mindestens ein Prüfauftrag ist zu groß.")
  return { items, model }
}

export function modelError(error) {
  if (error.name === "TimeoutError") return "Zeitüberschreitung"
  if (error.name === "AbortError") return "Abgebrochen"
  if (error instanceof TypeError) return "Verbindungsfehler"
  if (error instanceof SyntaxError) return "Ungültige Anbieterantwort"
  return error.message
}

export function reportedCost(reply) {
  const cost = reply.usage?.cost
  return Number.isFinite(cost) && cost >= 0 ? cost : null
}

export function runModel(engine, { items, model }, { key, log, save, signal, stats, capacity }) {
  return runJobs(items, {
    signal,
    stats,
    capacity,
    interval: requestInterval(model),
    send: ({ body, job }) => complete(body, key, signal, log, engine.ruleVersion(job.rule)),
    async save(item, reply, stop) {
      const result = jobResult(engine, item, reply)
      const cost = reportedCost(reply)
      if (cost === null) stop(Error("Kostenangabe fehlt"))
      const key = item.quantity ? await resultKey(item, model) : reply.key
      save({ ...result, model, key, timestamp: reply.timestamp }, reply, cost)
      return engine.usableModelResult(result)
    },
  })
}

// One queue per run. A provider can defer the queue without retrying a completed task.
function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel)
      resolve()
    }, ms)
    signal?.addEventListener("abort", cancel, { once: true })
  })
}

const MAX_CONCURRENCY = 10
const MAX_WAIT_MS = 120000

export async function runJobs(
  jobs,
  { send, save, signal, stats = {}, capacity = () => MAX_CONCURRENCY, interval = 0 },
) {
  const start = performance.now()
  Object.assign(stats, { attempts: 0, usable: 0, durationMs: 0 })
  const active = new Set()
  let width = 2,
    successes = 0,
    failures = 0,
    offset = 0
  let next = 0,
    spacing = interval,
    stopped
  function stop(error) {
    stopped ??= error
  }
  async function process(job, attempt) {
    const sent = performance.now()
    stats.attempts++
    let reply
    try {
      reply = await send(job)
    } finally {
      stats.durationMs += performance.now() - sent
    }
    if (signal?.aborted) return
    if (reply.retry) {
      width = Math.max(1, Math.floor(width / 2))
      successes = 0
      spacing = Math.max(250, Math.min(30000, spacing * 2))
      const delay = reply.waitMs ?? 1000 * 2 ** attempt
      if (attempt >= 2 || delay > MAX_WAIT_MS)
        throw Error(reply.errorType ?? "Anbieter vorübergehend nicht verfügbar")
      next = Math.max(next, Date.now() + delay + Math.random() * 250)
      return true
    }
    if (reply.error) throw Error(["HTTP", reply.error, reply.errorType].filter(Boolean).join(" "))
    const usable = await save(job, reply, stop)
    if (reply.waitMs) next = reply.waitMs > MAX_WAIT_MS ? Infinity : Math.max(next, Date.now() + reply.waitMs)
    if (!usable) {
      successes = 0
      if (++failures >= 5) throw Error("Wiederholt keine verwertbare Antwort")
    } else {
      stats.usable++
      failures = 0
      if (++successes >= width * 2) {
        width = Math.min(MAX_CONCURRENCY, width + 1)
        spacing = Math.max(interval, Math.floor(spacing / 2))
        successes = 0
      }
    }
  }
  const queue = []
  try {
    while (!stopped && !signal?.aborted && (active.size || queue.length || offset < jobs.length)) {
      if ((!queue.length && offset === jobs.length) || active.size >= Math.min(width, capacity())) {
        if (!active.size) throw Error("Budget erreicht")
        await Promise.race(active)
        continue
      }
      if (next === Infinity) throw Error("Anfragelimit erreicht")
      const delay = next - Date.now()
      if (delay > 0) {
        await wait(delay, signal)
        continue
      }
      next = Date.now() + spacing
      const item = queue.shift() ?? { job: jobs[offset++], attempt: 0 }
      const work = process(item.job, item.attempt)
        .then((retry) => {
          if (retry && !stopped) queue.push({ ...item, attempt: item.attempt + 1 })
        })
        .catch(stop)
        .finally(() => active.delete(work))
      active.add(work)
    }
  } finally {
    await Promise.all(active)
    stats.elapsed = performance.now() - start
  }
  signal?.throwIfAborted()
  if (stopped) throw stopped
}
