import {
  normalizeResponse,
  decodeReply,
  classify,
  emptyResults,
  summarizeResults,
  coverage,
} from "./shared.js"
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
  checkPrerequisites: { fields: proofFields, detail: transitionResult },
  checkThresholds: { fields: proofFields, detail: quantitativeResult },
  checkTerminology: { fields: termFields, detail: termResult },
  explainAbbreviations: { fields: proofFields, detail: abbreviationResult },
}
const diagram = { fields: claimFields, detail: evaluateClaim }
const methodFor = (task) => (task.graph ? diagram : methods[task.rule])

export function responseFormat(task) {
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
  return { status, finding: { rule: task.rule, reason, sources } }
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
  return { status, finding: { rule: task.rule, reason, sources } }
}

function evaluate(task, response, quantity) {
  const method = methodFor(task)
  if (method.evaluate) return method.evaluate(task, response, quantity)
  const detail = method.detail(task, response)
  return { status: detail.status, detail }
}

export function evaluateResponses({ plan, responses }) {
  if (!Array.isArray(responses)) throw new TypeError("Antwortliste erwartet")
  const pending = new Map()
  const checked = new Set()
  const findings = []
  const rows = []
  function record(task, { status, finding, detail }) {
    if (task.verdict) {
      if (status !== "open") checked.add(task.id)
    } else if (
      status === "clear" ||
      status === "finding" ||
      (task.rule === "checkPrerequisites" && status !== "technical")
    )
      checked.add(task.id)
    if (detail) rows.push({ ...detail, resultClass: classify(detail.status, task) })
    if (status === "finding")
      findings.push(
        finding ??
          detail ?? {
            rule: task.rule,
            section: task.section,
            location: task.source.location,
            quote: task.source.text,
            reason: missingTarget(task.target),
          },
      )
  }
  for (const task of plan.tasks) {
    if (task.verdict) record(task, { status: task.verdict, detail: task.assessment })
    else pending.set(task.id, task)
  }
  for (const value of responses) {
    const response = normalizeResponse(value)
    const task = pending.get(response.taskId)
    if (!pending.delete(response.taskId)) throw new Error("Unbekannte, doppelte oder ungültige Antwort")
    record(task, evaluate(task, response, plan.quantities?.[task.id]))
  }
  return responseReport(plan, checked, findings, rows)
}

function responseReport(plan, checked, findings, rows) {
  const { documentId, dimension, aspect, sections, rules: planRules, tasks } = plan
  const summarize = (selected) => coverage(sections, selected, (id) => !checked.has(id))
  const byRule = Object.fromEntries(
    planRules.map((rule) => [
      rule,
      {
        coverage: summarize(tasks.filter((task) => task.rule === rule)),
        findings: findings.filter((finding) => finding.rule === rule),
      },
    ]),
  )
  const report = {
    documentId,
    dimension,
    aspect,
    rules: planRules,
    coverage: summarize(tasks),
    findings,
    byRule,
  }
  if (["gaps", "discontinuities", "language", "format"].includes(aspect)) {
    const counts = (list) =>
      Object.fromEntries(
        ["finding", "notice", "clear", "technical"].map((k) => [
          k,
          list.filter((r) => r.status === k).length,
        ]),
      )
    report.counts = counts(rows)
    report.details = rows
    for (const rule of planRules) {
      byRule[rule].counts = counts(rows.filter((r) => r.rule === rule))
      byRule[rule].resultCounts = emptyResults()
    }
    for (const row of rows) byRule[row.rule].resultCounts[row.resultClass]++
    return summarizeResults(report)
  }
  if (aspect === "missingLinks" && rows.length) report.details = rows
  return report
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

function evaluateReply(task, reply, quantity) {
  if (task.semantic) {
    const { requirement, basis } = task.semantic.job
    const assess = semanticResults[task.rule] ?? (requirement && basis ? requirementResult : evidenceResult)
    const detail = assess(task, reply)
    return detail && { detail }
  }
  const { value: response } = decodeReply(reply)
  if (response?.taskId !== task.id) return
  try {
    return evaluate(task, response, quantity)
  } catch {
    return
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

function resultRow(task, quantity, result = {}, failure) {
  const { id, rule } = task
  const { detail = task.assessment, finding, status = task.verdict } = result
  const proof = detail ?? finding
  const sources = detail?.sources ?? quantity?.sources ?? task.sources ?? [task.source]
  return completed(
    {
      ...(task.semantic && detail),
      id,
      rule,
      location: sources[0].location,
      target: targetFor(task, sources),
      status: detail?.status ?? status ?? null,
      direct: !!task.verdict,
      ...(proof?.reason && { reason: proof.reason }),
      sources: proof?.sources ?? sources,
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

export function modelResult(plan, task, reply) {
  return jobResult({ job: task, quantity: plan.quantities?.[task.id] }, reply)
}

export function automaticResults(plan) {
  return plan.tasks.map((task) => resultRow(task, plan.quantities?.[task.id]))
}
