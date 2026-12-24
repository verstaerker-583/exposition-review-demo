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
    const usable = save(job, reply)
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
        .catch((error) => {
          stopped ??= error
        })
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
