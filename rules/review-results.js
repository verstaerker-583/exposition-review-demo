import { normalizeResponse, decodeReply, classify, coverage } from "./shared.js"
import { structuredFields, decision } from "./contradictions.js"
import {
  linkEvidence,
  linkJob,
  claimJob,
  claimFields,
  evaluateClaim,
  missingTarget,
  LINK_REASON,
  unavailableTarget,
} from "./missing-links.js"
import { quantitativeResult } from "./gaps.js"
import { transitionResult } from "./discontinuities.js"
import { termFields, termResult, abbreviationResult } from "./language.js"
import { noteResult } from "./cae-scope.js"
import { evidenceResult } from "./semantic.js"
import { facilityResult } from "./facilities.js"
import { reportingResult } from "./reporting.js"
import { arcResult } from "./arc-extension.js"
import { requirementResult } from "./required-content.js"

export const indexById = (items) => new Map(items.map((item) => [item.id, item]))

const LINK_CONCLUSIONS = {
  differentConditions: "clear",
  compatible: "clear",
  uncertain: "open",
  incompatible: "finding",
}

function linkFields() {
  return {
    evidence: {
      type: "object",
      additionalProperties: false,
      required: ["reason", "conclusion", "quotes"],
      properties: {
        reason: { type: "string" },
        conclusion: { type: "string", enum: Object.keys(LINK_CONCLUSIONS) },
        quotes: { type: "array", items: { type: "integer" } },
      },
    },
    verdict: { type: "string", enum: ["clear", "open", "finding"] },
  }
}

function proofFields(task) {
  const numbers = task.parts.map((p) => p.number)
  const proof = { type: "integer", enum: [-1, 0, ...numbers] }
  return task.rule === "checkPrerequisites"
    ? { requirement: { type: "integer", enum: [0, ...numbers] }, proof, implicit: { type: "boolean" } }
    : { proof }
}

const methods = {
  compareClaims: { fields: structuredFields, evaluate: comparisonResult },
  checkLinkContent: { fields: linkFields, evaluate: linkResult },
  checkPrerequisites: { fields: proofFields, evaluate: transitionResult },
  checkThresholds: { fields: proofFields, evaluate: quantitativeResult },
  checkTerminology: { fields: termFields, evaluate: termResult },
  explainAbbreviations: { fields: proofFields, evaluate: abbreviationResult },
}
const diagram = { fields: claimFields, evaluate: evaluateClaim }
const methodFor = (task) => (task.graph ? diagram : methods[task.rule])

function responseFormat(task) {
  const fields = methodFor(task).fields(task)
  const reason = fields.reason ?? fields.evidence?.properties.reason
  if (reason)
    reason.description =
      "Begründe das Ergebnis auf Deutsch in ein bis zwei vollständigen Sätzen mit insgesamt höchstens 300 Zeichen. Nur Klartext mit Satzschluss, ohne interne Kennungen, Wiederholungen oder Empfehlungen. " +
      (task.rule === "checkLinkContent"
        ? LINK_REASON
        : "Nenne Sachverhalt, entscheidende Belege und relevante Einschränkungen.")
  return {
    type: "json_schema",
    json_schema: {
      name: "review",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["taskId", ...Object.keys(fields)],
        properties: { taskId: { type: "string", enum: [task.id] }, ...fields },
      },
    },
  }
}

function comparisonResult(task, response, quantity) {
  const status = decision(task, response, quantity)
  if (status !== "finding") return { status }
  const reason =
    response.reason +
    (quantity ? " Unvereinbare Werte: " + quantity.measures.map((m) => m.term).join(" / ") + "." : "")
  const sources = (quantity?.sources ?? task.sources).map(({ section, location, text }) => ({
    section,
    location,
    quote: text,
  }))
  return { status, reason, sources }
}

function linkResult(task, response) {
  const { verdict: status } = response
  const { conclusion, reason, quotes } = linkEvidence(task, response)
  if (
    typeof conclusion !== "string" ||
    !Object.hasOwn(LINK_CONCLUSIONS, conclusion) ||
    LINK_CONCLUSIONS[conclusion] !== status ||
    typeof reason !== "string" ||
    !reason.trim()
  )
    throw new Error("Schlussfolgerung, Belege und Urteil sind unvollständig oder widersprüchlich")
  if (status !== "finding") return { status }
  if (
    quotes.some((q, i) => !q.trim() || !task.sources[i].text.includes(q)) ||
    quotes[0].trim() === quotes[1].trim()
  )
    throw new Error("Zwei unterschiedliche Originalzitate und Begründung erforderlich")
  const sources = task.sources.map(({ section, location }, i) => ({ section, location, quote: quotes[i] }))
  return { status, reason, sources }
}

export function resultMetrics(rows) {
  const counts = { all: rows.length, finding: 0, failed: 0, technical: 0, pending: 0, clear: 0 }
  for (const row of rows) counts[row.pending || row.resultClass == null ? "pending" : row.resultClass]++
  return counts
}

// Findings use the same classification as the review queue. Coverage tracks unresolved sections separately.
export function evaluateResponses({ plan, responses }) {
  if (!Array.isArray(responses)) throw new TypeError("Antwortliste erwartet")
  const { documentId, dimension, aspect, sections, rules, tasks, quantities } = plan
  const answers = new Map()
  for (const value of responses) {
    const response = normalizeResponse(value)
    if (answers.has(response.taskId)) throw new Error("Doppelte Antwort")
    answers.set(response.taskId, response)
  }
  const checked = new Set()
  const details = tasks.map((task) => {
    const quantity = quantities?.[task.id]
    const answer = answers.get(task.id)
    let row
    if (answer && !task.verdict) {
      answers.delete(task.id)
      const detail = evaluateTask(task, answer, quantity)
      if (!detail) throw new Error("Ungültige Antwort")
      row = resultRow(task, quantity, detail)
    } else row = taskResult(task, quantity)
    if (row.status && row.status !== "open" && (row.direct || row.status !== "technical"))
      checked.add(task.id)
    return row
  })
  if (answers.size) throw new Error("Antwort ohne passenden Auftrag")
  const summary = (selected, rows) => ({
    coverage: coverage(sections, selected, (id) => !checked.has(id)),
    findings: rows.filter((row) => row.resultClass === "finding"),
    resultCounts: resultMetrics(rows),
  })
  const byRule = Object.fromEntries(
    rules.map((rule) => [
      rule,
      summary(
        tasks.filter((t) => t.rule === rule),
        details.filter((row) => row.rule === rule),
      ),
    ]),
  )
  return { documentId, dimension, aspect, rules, ...summary(tasks, details), details, byRule }
}

function completed(row, task, failure) {
  const resultClass = classify(row.status, task, { failure })
  let reason = row.reason
  if (failure === "request") reason = "Die Modellanfrage ist fehlgeschlagen."
  else if (failure === "invalid") reason = "Die Modellantwort war ungültig oder unvollständig."
  else if (resultClass === "failed") reason ??= "Kein eindeutiges Prüfergebnis."
  else if (row.status === "open" && task.rule === "resolveLinks") reason = missingTarget(task.target)
  else if (resultClass === "technical")
    reason ??=
      task.rule === "checkLinkContent"
        ? unavailableTarget(task.sources[1])
        : "Prüfgrundlage unvollständig oder nicht lesbar."
  return { ...row, resultClass, ...(reason && { reason }) }
}

// Only job and format go to the provider. Graphs and quantities remain local.
export function modelJob(job, quantity) {
  if (job.semantic) return { ...job.semantic, localTask: job }
  if (job.rule === "checkLinkContent")
    return { job: job.graph ? claimJob(job) : linkJob(job), format: responseFormat(job), localTask: job }
  return { job, format: responseFormat(job), ...(quantity && { quantity }) }
}

const semanticResults = {
  checkScopeNotes: noteResult,
  describeFacilities: facilityResult,
  checkReportingLines: reportingResult,
  verifyArcEligibility: arcResult,
}

function evaluateTask(task, response, quantity) {
  if (task.semantic) {
    const { requirement, basis } = task.semantic.job
    const assess = semanticResults[task.rule] ?? (requirement && basis ? requirementResult : evidenceResult)
    return assess(task, response)
  }
  return methodFor(task).evaluate(task, response, quantity)
}

function evaluateReply(task, reply, quantity) {
  const response = task.semantic ? reply : decodeReply(reply).value
  if (response?.taskId !== task.id) return
  try {
    return evaluateTask(task, response, quantity)
  } catch {
    // Invalid evidence follows the same path as an undecodable answer.
  }
}

function targetFor(task, sources) {
  if (task.rule === "checkLinkContent") return sources[1].section
  return (
    task.target ??
    sources
      .slice(1)
      .map((s) => s.location)
      .join(" · ")
  )
}

function resultRow(task, quantity, detail, failure) {
  const { id, rule } = task
  const sources = detail?.sources ?? quantity?.sources ?? task.sources ?? [task.source]
  return completed(
    {
      ...detail,
      id,
      rule,
      location: sources[0].location,
      target: targetFor(task, sources),
      status: detail?.status ?? task.verdict ?? null,
      direct: !!task.verdict,
      sources,
    },
    task,
    failure,
  )
}

export function jobResult({ job, quantity, localTask }, reply) {
  const task = localTask ?? job
  const result = reply.error ? undefined : evaluateReply(task, reply, quantity)
  const failure = reply.error ? "request" : result ? null : "invalid"
  return { ...resultRow(task, quantity, result, failure), valid: !!result }
}

export function taskResult(task, quantity) {
  return resultRow(task, quantity, task.assessment)
}

export function automaticResults(plan) {
  return plan.tasks.map((task) => taskResult(task, plan.quantities?.[task.id]))
}
