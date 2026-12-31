import { ruleAspect } from "./review-plan.js"
import {
  normalizeResponse,
  decodeReply,
  classify,
  emptyResults,
  summarizeResults,
  coverage,
} from "./shared.js"
import { CONCLUSIONS, structuredFields, decision } from "./contradictions.js"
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
import { GAP_CONCLUSIONS, quantitativeResult } from "./gaps.js"
import { transitionResult } from "./discontinuities.js"
import { termFields, termResult, abbreviationResult } from "./language.js"
import { noteResult } from "./cae-scope.js"
import { evidenceResult } from "./semantic.js"
import { facilityResult } from "./facilities.js"
import { reportingResult } from "./reporting.js"
import { arcResult } from "./arc-extension.js"
import { requirementResult } from "./required-content.js"

export const indexById = (items) => new Map(items.map((item) => [item.id, item]))

const outcomes = (task) =>
  ["checkAnnouncements", "checkThresholds"].includes(task.rule) ? GAP_CONCLUSIONS : CONCLUSIONS

export function responseFormat(task) {
  const verdict = { type: "string", enum: ["clear", "open", "finding"] }
  const evidence = {
    type: "object",
    additionalProperties: false,
    required: ["reason", "conclusion", "quotes"],
    properties: {
      reason: { type: "string" },
      conclusion: { type: "string", enum: Object.keys(outcomes(task)) },
      quotes: { type: "array", items: { type: task.rule === "checkLinkContent" ? "integer" : "string" } },
    },
  }
  const fields = task.graph
    ? claimFields(task)
    : task.rule === "checkPrerequisites"
      ? {
          requirement: { type: "integer", enum: [0, ...task.parts.map((p) => p.number)] },
          proof: { type: "integer", enum: [-1, 0, ...task.parts.map((p) => p.number)] },
          implicit: { type: "boolean" },
        }
      : task.rule === "checkTerminology"
        ? termFields(task)
        : ["checkThresholds", "explainAbbreviations"].includes(task.rule) && task.parts
          ? {
              proof: { type: "integer", enum: [-1, 0, ...task.parts.map((p) => p.number)] },
            }
          : task.mode
            ? structuredFields(task)
            : { evidence, verdict }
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

export function evaluateResponses({ plan, responses }) {
  if (!Array.isArray(responses)) throw new TypeError("Antwortliste erwartet")
  const { tasks, dimension, aspect } = plan
  const gapDetails = []
  const pending = indexById(tasks)
  const checked = new Set()
  const findings = []
  function localResult(task) {
    pending.delete(task.id)
    if (task.verdict !== "open") checked.add(task.id)
    if (task.assessment) {
      gapDetails.push({ ...task.assessment, resultClass: classify(task.assessment.status, task) })
      if (task.verdict === "finding") findings.push(task.assessment)
      return
    }
    if (task.verdict === "finding")
      findings.push({
        rule: task.rule,
        section: task.section,
        location: task.source.location,
        quote: task.source.text,
        reason: missingTarget(task.target),
      })
  }
  function comparisonResult(task, response) {
    const { taskId } = response
    const quantity = plan.quantities?.[taskId]
    const outcome = decision(task, response, quantity)
    if (outcome !== "open") checked.add(taskId)
    if (outcome === "finding")
      findings.push({
        rule: task.rule,
        reason:
          response.reason +
          (quantity ? " Unvereinbare Werte: " + quantity.measures.map((m) => m.term).join(" / ") + "." : ""),
        sources: (quantity?.sources ?? task.sources).map(({ section, location, text }) => ({
          section,
          location,
          quote: text,
        })),
      })
  }
  function recordResponse(response) {
    const { taskId, verdict } = response
    const task = pending.get(taskId)
    if (!pending.delete(taskId)) throw new Error("Unbekannte, doppelte oder ungültige Antwort")
    if (
      task.graph ||
      task.rule === "checkPrerequisites" ||
      (["checkThresholds", "checkTerminology", "explainAbbreviations"].includes(task.rule) && task.parts)
    ) {
      const evaluate = {
        checkLinkContent: evaluateClaim,
        checkPrerequisites: transitionResult,
        checkThresholds: quantitativeResult,
        checkTerminology: termResult,
        explainAbbreviations: abbreviationResult,
      }[task.rule]
      const row = evaluate(task, response)
      gapDetails.push({ ...row, resultClass: classify(row.status, task) })
      if (
        row.status === "clear" ||
        row.status === "finding" ||
        (task.rule === "checkPrerequisites" && row.status !== "technical")
      )
        checked.add(taskId)
      if (row.status === "finding") findings.push(row)
      return
    }
    if (task.mode) return comparisonResult(task, response)
    if (!["clear", "finding", "open"].includes(verdict))
      throw new Error("Unbekannte, doppelte oder ungültige Antwort")
    const evidence = validatedEvidence(task, response, aspect)
    if (verdict === "open") return
    if (verdict === "finding") findings.push(responseFinding(task, evidence, dimension))
    checked.add(taskId)
  }
  for (const task of tasks) if (task.verdict) localResult(task)
  for (const value of responses) recordResponse(normalizeResponse(value))
  return responseReport(plan, checked, findings, gapDetails)
}
function validatedEvidence(task, response, aspect) {
  const { verdict } = response
  const evidence = task.rule === "checkLinkContent" ? linkEvidence(task, response) : response.evidence
  if (task.sources && (aspect === "gaps" || verdict === "finding" || evidence !== undefined)) {
    if (
      typeof evidence?.conclusion !== "string" ||
      outcomes(task)[evidence.conclusion] !== verdict ||
      typeof evidence.reason !== "string" ||
      !evidence.reason.trim() ||
      !Array.isArray(evidence.quotes) ||
      (verdict !== "finding" && evidence.quotes.length)
    )
      throw new Error("Schlussfolgerung, Belege und Urteil sind unvollständig oder widersprüchlich")
  }
  return evidence
}
function responseFinding(task, evidence, dimension) {
  if (task.sources) {
    const { quotes, reason } = evidence ?? {}

    if (
      quotes.length !== 2 ||
      quotes.some((q, i) => typeof q !== "string" || !q.trim() || !task.sources[i].text.includes(q)) ||
      quotes[0].trim() === quotes[1].trim()
    )
      throw new Error("Zwei unterschiedliche Originalzitate und Begründung erforderlich")
    return {
      rule: task.rule,
      reason,
      sources: task.sources.map(({ section, location }, i) => ({
        section,
        location,
        quote: quotes[i],
      })),
    }
  }
  const fields = ["location", "quote", "reason"]
  if (dimension === "compliance") fields.push("provision")
  if (!fields.every((key) => typeof evidence?.[key] === "string" && evidence[key].trim()))
    throw new Error("Unvollständiger Beleg")
  return {
    rule: task.rule,
    section: task.section,
    ...Object.fromEntries(fields.map((key) => [key, evidence[key]])),
  }
}
function responseReport(plan, checked, findings, gapDetails) {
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
    const rows = gapDetails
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
  if (aspect === "missingLinks" && gapDetails.length) report.details = gapDetails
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
  if (job.graph) return { job: claimJob(job), format: responseFormat(job), localTask: job }
  if (job.rule === "checkLinkContent")
    return { job: linkJob(job), format: responseFormat(job), localTask: job }
  return { job, format: responseFormat(job), ...(quantity && { quantity }) }
}

export function jobResult({ job, quantity, localTask }, reply) {
  return modelResult(
    {
      aspect: ruleAspect(job.rule),
      rules: [job.rule],
      ...(quantity && { quantities: { [job.id]: quantity } }),
    },
    localTask ?? job,
    reply,
  )
}

function readAnswer(task, reply) {
  const { value: answer } = decodeReply(reply)
  if (!answer || answer.taskId !== task.id) throw Error()
  const reason = answer.evidence?.reason ?? answer.reason
  if (reason !== undefined && typeof reason !== "string") throw Error()
  return answer
}

const semanticResults = {
  checkScopeNotes: noteResult,
  describeFacilities: facilityResult,
  checkReportingLines: reportingResult,
  verifyArcEligibility: arcResult,
}

export function modelResult(plan, task, reply) {
  if (task.semantic && !reply.error) {
    const { requirement, basis } = task.semantic.job
    const evaluate = semanticResults[task.rule] ?? (requirement && basis ? requirementResult : evidenceResult)
    const detail = evaluate(task, reply)
    if (detail) {
      const [first, ...rest] = detail.sources
      return {
        ...completed(
          {
            ...detail,
            id: task.id,
            rule: task.rule,
            location: first.location,
            target: rest.map((p) => p.location).join(" · "),
            direct: false,
          },
          task,
        ),
        valid: true,
      }
    }
    return { ...automaticResults({ ...plan, tasks: [task] }, [], "invalid")[0], valid: false }
  }
  let failure = reply.error ? "request" : null
  const one = { ...plan, tasks: [task] }
  if (!failure) {
    try {
      const answer = readAnswer(task, reply)
      return { ...automaticResults(one, [answer])[0], valid: true }
    } catch {
      failure = "invalid"
    }
  }
  return { ...automaticResults(one, [], failure)[0], valid: false }
}

function taskSources(plan, task) {
  return task.assessment?.sources ?? plan.quantities?.[task.id]?.sources ?? task.sources ?? [task.source]
}

export function automaticResults(plan, responses = [], failure = null) {
  const answers = new Map(responses.map((r) => [r.taskId, r]))
  return plan.tasks.map((task) => {
    const { id, rule } = task,
      answer = answers.get(id)
    let proof = task.assessment
    let status = task.assessment?.status ?? task.verdict
    let sources = taskSources(plan, task)
    if (!status && answer) {
      const one = evaluateResponses({
        plan: { ...plan, tasks: [task], sections: [...new Set(sources.map((s) => s.section))] },
        responses: [answer],
      })
      const detail = one.details?.[0]
      status =
        detail?.status ?? (one.findings.length ? "finding" : one.coverage.open.length ? "open" : "clear")
      proof = detail ?? one.findings[0]
      if (detail) sources = detail.sources
    }
    const location = sources[0].location
    const target =
      task.target ??
      sources
        .slice(1)
        .map((s) => s.location)
        .join(" · ")
    return completed(
      {
        id,
        rule,
        location,
        target: rule === "checkLinkContent" ? sources[1]?.section : target,
        status: status ?? null,
        direct: !!task.verdict,
        ...(proof?.reason && { reason: proof.reason }),
        sources: proof?.sources ?? sources,
      },
      task,
      failure,
    )
  })
}
