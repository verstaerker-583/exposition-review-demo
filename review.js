export { resolveMapping }
import { createCaeView } from "./rules/cae-view.js"
import { prepareManual } from "./rules/manual-view.js"
import {
  resolveMapping,
  expandDocument,
  hasInaccessibleContent,
  normalizeResponse,
  decodeReply,
  classify,
  emptyResults,
  summarizeResults,
  coverage,
} from "./rules/shared.js"
import {
  RULES as CONTRADICTIONS,
  CONCLUSIONS,
  comparisons,
  structuredFields,
  decision,
} from "./rules/contradictions.js"
import {
  RULES as LINKS,
  linkTasks,
  linkEvidence,
  linkJob,
  claimJob,
  claimFields,
  evaluateClaim,
  linkCitation,
  missingTarget,
  LINK_REASON,
  unavailableTarget,
} from "./rules/missing-links.js"
import { RULES as GAPS, GAP_CONCLUSIONS, gapTasks, quantitativeResult } from "./rules/gaps.js"
import { RULES as DISCONTINUITIES, transitionTasks, transitionResult } from "./rules/discontinuities.js"

import {
  RULES as LANGUAGE,
  languageTasks,
  termFields,
  termTasks,
  termResult,
  abbreviationResult,
} from "./rules/language.js"
import { RULES as FORMAT, formatTasks } from "./rules/format.js"
import { RULES as CAE_SCOPE, NOTE_RULES, caeScopeTasks, noteResult } from "./rules/cae-scope.js"
import { RULES as PERSONNEL, personnelTasks } from "./rules/personnel.js"
import { RULES as MANAGEMENT, managementTasks } from "./rules/management.js"
import { CAME_CHART, organizationTasks } from "./rules/came-chart.js"
import { RULES as SEMANTIC, semanticTasks, evidenceResult } from "./rules/semantic.js"
import { RULES as FACILITIES, facilityTasks, facilityResult } from "./rules/facilities.js"

export { expandDocument, normalizeResponse }
export { loadLanguageLists, compileTerminology } from "./rules/language.js"
export { diagramEvidence } from "./rules/shared.js"

const DIMENSIONS = [
  ["consistency", "Konsistenz", "contradictions", "Widersprüche"],
  ["consistency", "Konsistenz", "missingLinks", "Fehlende Verknüpfungen"],
  ["coherence", "Kohärenz", "gaps", "Lücken"],
  ["coherence", "Kohärenz", "discontinuities", "Sprünge"],
  ["standardization", "Standardisierung", "language", "Sprache"],
  ["standardization", "Standardisierung", "format", "Format"],
  ["compliance", "Compliance"],
].map(([dimension, group, id = dimension, label]) => ({ dimension, group, id, label }))

import { caeBasis } from "./rules/review-inputs.js"
import { RULES as RETENTION, compileRetention, retentionTasks } from "./rules/retention.js"
import { REVIEW_SUPERVISOR, reviewSupervisor } from "./rules/review-supervisor.js"
import { SIGNATURES, statements } from "./rules/signatures.js"
import { COMMITMENT } from "./rules/commitment.js"
import { PERMIT_REGISTER, permitRegister } from "./rules/permit-register.js"
import { REVIEW_SUBCONTRACT, reviewSubcontract } from "./rules/review-subcontract.js"
import { MAINTENANCE_EXCEPTIONS, maintenanceExceptions } from "./rules/maintenance-exceptions.js"
import { FIRST_REVIEW, firstReview } from "./rules/first-review.js"
import { CAE_PROGRAM, caeProgram } from "./rules/cae-program.js"
import { SCOPE_RIGHTS, scopeRights } from "./rules/scope-rights.js"
import { PLANNING, maintenancePlanning } from "./rules/maintenance-planning.js"
import { CAE_COVERAGE, caeCoverage } from "./rules/cae-procedural-coverage.js"
import { ACCESS_CONTROL, aircraftAccess } from "./rules/aircraft-access.js"
import { OUTCOME, reviewOutcome } from "./rules/review-outcome.js"
import { AUTHORIZATION, caeAuthorization } from "./rules/cae-authorization.js"
import { OBLIGATIONS, caeObligations } from "./rules/cae-obligations.js"
import { EVALUATION_RIGHTS, evaluationRights } from "./rules/evaluation-rights.js"
import { CAE_CHANGES, caeChanges } from "./rules/cae-changes.js"
import { ARC_ISSUER, arcIssuer } from "./rules/arc-issuer.js"
import { EVALUATION, evaluation } from "./rules/evaluation.js"
import { PERMIT_EXCEPTION, permitException } from "./rules/permit-exception.js"
import { PERMITS, permits } from "./rules/permits.js"
import { FINDING_LEVEL, findingLevel } from "./rules/finding-level.js"
import { CAE_CONDITIONS, caeConditions } from "./rules/cae-conditions.js"
import { CAE_PROCEDURES, caeProcedures } from "./rules/cae-procedures.js"
import { RULES as REPORTING, reportingTasks, reportingResult } from "./rules/reporting.js"
import { RULES as ARC, arcTasks, arcResult } from "./rules/arc-extension.js"
import { CAE_RETENTION, caeRetention } from "./rules/cae-retention.js"
import { PROGRAM_DUTIES, programDuties } from "./rules/program-duties.js"
import { REVIEW_DUTIES, reviewDuties } from "./rules/review-duties.js"
import { NATIONAL_DUTIES, nationalDuties } from "./rules/national-duties.js"
import { ARC_VALIDITY, arcValidity } from "./rules/arc-validity.js"
import { RULES as DEADLINES, deadlineTasks } from "./rules/arc-deadlines.js"
import {
  RULES as REQUIRED,
  STATEMENTS,
  localProofs,
  statementQuestions,
  requirementTasks,
  requirementResult,
} from "./rules/required-content.js"
import { RULES as OBJECTS, assignmentTasks } from "./rules/object-assignment.js"
import { RULES as OPERATING, operatingChecks, compileOperatingLimits } from "./rules/operating-limits.js"
export const reviewProfile = { basis: "CAE", documentType: "Combined Airworthiness Exposition" }

function complianceTasks(input, plan, terminology, regulations) {
  const basis = regulations ?? caeBasis
  const { ask, resolve } = statementQuestions(input, basis)
  const assigned = assignmentTasks(input)
  const { notices, plannerFacts } = operatingChecks(
    input,
    regulations ? compileOperatingLimits(regulations) : undefined,
  )
  const tasks = [
    ...(input.view?.scopeTasks ?? caeScopeTasks(input)),
    ...caeChanges(input, basis, "verifyChangeControl"),
    ...maintenanceExceptions(input, basis),
    ...caeProgram(input, basis, true),
    ...evaluation(input, basis),
    ...statements(input, basis),
    ...permitRegister(input, basis, "listPermitIssuers"),
    ...permits(input, basis, "issuePermits"),
    ...caeProcedures(input, basis),
    ...personnelTasks(input),
    ...managementTasks(input),
    ...organizationTasks(input, basis),
    ...facilityTasks(input),
    ...semanticTasks(input, "assessDeclaration"),
    ...semanticTasks(input, "assessAmendments", basis),
    ...Object.keys(AUTHORIZATION).flatMap((rule) => caeAuthorization(input, basis, rule)),
    ...Object.keys(OBLIGATIONS).flatMap((rule) => caeObligations(input, basis, rule, ask)),
    ...assigned,
    ...aircraftAccess(input, basis),
    ...caeCoverage(input, basis),
    ...maintenancePlanning(input, basis, "extendWorkScope"),
    ...scopeRights(input, basis, { assigned }),
    ...arcTasks(input, basis),
    ...arcIssuer(input, basis),
    ...caeChanges(input, basis, "notifyBeforeChange"),
    ...firstReview(input, basis),
    ...caeProgram(input, basis, false),
    ...maintenancePlanning(input, basis, "checkSinglePlannerAircraft"),
    ...reviewOutcome(input, basis, "requireCorrectiveAction"),
    ...reviewOutcome(input, basis, "verifyReviewReport"),
    ...evaluationRights(input, basis),
    ...reviewSubcontract(input, basis),
    ...permitException(input, basis),
    ...findingLevel(input, basis),
    ...permits(input, basis, "checkPermitRights"),
    ...caeConditions(input, basis),
    ...scopeRights(input, basis, { plannerFacts }),
    ...retentionTasks(input, regulations ? compileRetention(regulations) : undefined),
    ...caeRetention(input, basis),
    ...programDuties(input, basis),
    ...reviewDuties(input, basis),
    ...nationalDuties(input, basis),
    ...arcValidity(input, basis),
    ...deadlineTasks(input, regulations),
    ...notices,
    ...reportingTasks(input, basis),
    ...reviewSupervisor(input, basis),
  ]
  const search = { ...input, proofs: localProofs(tasks) }
  for (const code of plan.rules)
    if (REQUIRED[code] || STATEMENTS[code]) tasks.push(...requirementTasks(search, code))
  return resolve(tasks)
}

const modules = {
  compliance: {
    rules: {
      ...CAE_SCOPE,
      ...PERSONNEL,
      ...MANAGEMENT,
      ...CAME_CHART,
      ...FACILITIES,
      ...SEMANTIC,
      ...REQUIRED,
      ...OBJECTS,
      ...NOTE_RULES,
      ...CAE_PROCEDURES,
      ...PERMITS,
      listPermitIssuers: PERMIT_REGISTER.listPermitIssuers,
      ...COMMITMENT,
      verifySignature: SIGNATURES.verifySignature,
      ...EVALUATION,
      ...CAE_CHANGES,
      ...MAINTENANCE_EXCEPTIONS,
      ...SCOPE_RIGHTS,
      ...PLANNING,
      ...CAE_COVERAGE,
      ...ACCESS_CONTROL,
      ...OBLIGATIONS,
      ...AUTHORIZATION,
      ...CAE_PROGRAM,
      ...ARC,
      ...STATEMENTS,
      ...CAE_CONDITIONS,
      ...FINDING_LEVEL,
      ...PERMIT_EXCEPTION,
      ...ARC_ISSUER,
      ...REVIEW_SUBCONTRACT,
      ...FIRST_REVIEW,
      ...OUTCOME,
      ...EVALUATION_RIGHTS,
      ...RETENTION,
      ...CAE_RETENTION,
      ...PROGRAM_DUTIES,
      ...REVIEW_DUTIES,
      ...NATIONAL_DUTIES,
      ...ARC_VALIDITY,
      ...DEADLINES,
      ...OPERATING,
      ...REPORTING,
      ...REVIEW_SUPERVISOR,
    },
    tasks: complianceTasks,
  },
  format: { rules: FORMAT, tasks: formatTasks },
  contradictions: {
    rules: CONTRADICTIONS,
    tasks(input, plan) {
      plan.quantities = {}
      return comparisons(input, plan.quantities)
    },
  },
  missingLinks: { rules: LINKS, tasks: linkTasks },
  gaps: { rules: GAPS, tasks: gapTasks },
  discontinuities: { rules: DISCONTINUITIES, tasks: transitionTasks },
  language: {
    rules: LANGUAGE,
    tasks(input, plan, terminology) {
      plan.exclusions = []
      const tasks = languageTasks(input, plan.exclusions, terminology)
      if (terminology?.discovery)
        tasks.push(...termTasks(input, { ...terminology, basis: mappedTerminology(terminology.basis) }))
      return tasks
    },
  },
}
const caeDefinitions = Object.fromEntries(
  DIMENSIONS.flatMap(({ dimension, id }) =>
    Object.entries(modules[id]?.rules ?? {}).map(([code, rule]) => [
      code,
      { ...rule, dimension, aspect: id },
    ]),
  ),
)
export let ruleDefinitions = caeDefinitions
export const ruleVersion = (code) => ruleDefinitions[code].version
export const ruleAspect = (code) => ruleDefinitions[code]?.aspect
export function rulesFor(id) {
  const codes = Object.keys(ruleDefinitions).filter((code) => ruleAspect(code) === id)
  return id === "compliance" ? codes.sort() : codes
}

// A question has one public identity across bases. Only its assigned method supplies cases.
export const catalogRules = Object.create(null)
const uniqueQuestions = new Map()
let subjects, assignments
function isAssigned(rule, term) {
  const link = assignments?.[term]
  return link && (link.primary === rule || link.rule === rule || link.extra?.includes(rule))
}
export function loadCatalog(requirements, { links = requirements, mapping } = {}) {
  subjects = requirements
  assignments = links
  for (const code of Object.keys(catalogRules)) delete catalogRules[code]
  uniqueQuestions.clear()
  for (const [rule, definition] of Object.entries(ruleDefinitions)) {
    if (definition.dimension !== "compliance") catalogRules[definition.code] = { ...definition, rule }
  }
  const terms = Object.keys(links).sort((a, b) => requirements[a].order - requirements[b].order)
  for (const term of terms) {
    const { code, question, topic, order } = requirements[term]
    const rule = mapping?.[term]?.releasedRule ?? links[term].primary
    const { mode, version, explanation } = ruleDefinitions[rule] ?? {}
    const entry = {
      code,
      rule,
      term,
      question,
      topic,
      order,
      dimension: "compliance",
      aspect: "compliance",
      mode,
      version,
      explanation,
    }
    catalogRules[code] = entry
    if (rule) uniqueQuestions.set(rule, uniqueQuestions.has(rule) ? null : entry)
  }
}

export function unreleasedQuestions(released, mapping) {
  const disabled = new Set()
  for (const { code, rule, version, term } of Object.values(catalogRules)) {
    if (
      rule &&
      ((released[rule] ?? released[code]) !== version || (term && mapping[term]?.status !== "Abgenommen"))
    )
      disabled.add(code)
  }
  return disabled
}

export function catalogRule({ rule, term }) {
  const definition = ruleDefinitions[rule]
  if (!definition) return
  if (definition.dimension !== "compliance") return catalogRules[definition.code]
  if (!term) return uniqueQuestions.get(rule) ?? undefined
  const entry = catalogRules[subjects[term]?.code]
  if (entry?.rule === rule) return entry
}

let cameChecks
// One active basis per page. Switching basis reloads the document and its module state.
export async function activateCame({ regulations, items }) {
  const { cameDefinitions, camePlan, prepareCameBasis } = await import("./rules/came.js")
  const basis = prepareCameBasis(regulations, items)
  const definitions = cameDefinitions(basis, caeDefinitions)
  const key = "CAME-" + regulations.regime
  cameChecks = (manual) => {
    const { tasks, sections } = camePlan(manual, basis)
    for (const task of tasks)
      if (!Object.hasOwn(definitions, task.rule)) throw Error("Fehlende Regel: " + task.rule)
    const plan = {
      documentId: manual.id,
      dimension: "compliance",
      aspect: "compliance",
      sections,
      rules: rulesFor("compliance"),
      tasks,
    }
    return { basis: key, plans: [plan], layout: {} }
  }
  ruleDefinitions = definitions
}

export function expandCivil(data) {
  if (data.documentType) return { ...data, documents: data.documents.map(expandDocument) }
  if (data.regime !== "EASA" || !data.referenceIndex?.documents) return data
  function index(entry) {
    const numbers = entry.numbers.flatMap((n) => {
      if (typeof n === "string") return [n]
      const [base, ...tails] = n
      if (!base || !tails.length || tails.some((t) => !/^\(.+\)$/.test(t)))
        throw Error("Ungültige Normgruppe")
      return [base, ...tails.map((t) => base + t)]
    })
    if (new Set(numbers).size !== numbers.length) throw Error("Doppelte Normstelle")
    return { ...entry, numbers }
  }
  const ref = data.referenceIndex
  const documents = Object.fromEntries(Object.entries(ref.documents).map(([k, v]) => [k, index(v)]))
  return { ...data, referenceIndex: { ...ref, documents } }
}

// Limit terminology discovery to the same provisions as the manual review.
function mappedTerminology(basis) {
  if (!basis?.mappings) return basis
  const documents = basis.documents.map(({ id, language }) => {
    const sections = []
    for (const mapping of basis.mappings) {
      if (mapping.document !== id) continue
      const { section, target } = resolveMapping(basis, mapping)
      if (target === section) sections.push(section)
      else {
        const path = mapping.path.reduceRight((node, marker) => ({ content: [[marker, node]] }), target)
        sections.push({ id: section.id, ...path })
      }
    }
    return { id, language, sections }
  })
  return { ...basis, documents }
}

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

// Share the expanded source only within one review. Each plan owns its tasks.
export function prepareDocument(source, regulations = caeBasis) {
  if (!source?.id || !source.sections?.length)
    throw new TypeError("Ungültige Prüfgrundlage oder ungültiger Prüfaspekt")
  const input = prepareManual(source)
  const { sections, document } = input
  if (new Set(sections).size !== sections.length || sections.some((id) => !id))
    throw new Error("Abschnittskennungen fehlen oder sind mehrdeutig")
  input.inaccessible = hasInaccessibleContent(document)
  input.view = createCaeView(input, regulations)
  return input
}

export function caeView(source, regulations) {
  return prepareDocument(source, regulations).view
}

export function prepareReview(document) {
  const input = prepareDocument(document)
  return {
    view: input.view,
    plan: ({ aspect, ...options }) =>
      planFor(
        input,
        DIMENSIONS.find((d) => d.id === aspect),
        options,
      ),
  }
}

export function generateTasks({ document, ...options }) {
  return prepareReview(document).plan(options)
}

function planFor(input, scope, { regulations, terminology, rules }) {
  if (
    !scope ||
    (regulations !== undefined &&
      (regulations?.subject !== "CAE" ||
        regulations.regime !== "EASA" ||
        !regulations.referenceIndex?.documents))
  )
    throw new TypeError("Ungültige Prüfgrundlage oder ungültiger Prüfaspekt")

  const { dimension, id: aspect } = scope
  const plan = {
    documentId: input.document.id,
    dimension,
    aspect,
    sections: input.sections.slice(),
    rules: rulesFor(aspect).filter((code) => !rules || rules.has(code)),
    tasks: [],
  }
  const tasks = modules[aspect].tasks(input, plan, terminology, regulations)
  plan.tasks = rules ? tasks.filter((task) => rules.has(task.rule)) : tasks
  return plan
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

// A location can itself contain the separator. Consume the longest unused match first.
function matchesTargets(locations, rest, allowTrailingSeparator) {
  const separator = " · "
  while (rest) {
    if (locations.has(rest)) return true
    let match = ""
    for (const location of locations)
      if (location?.length > match.length && rest.startsWith(location + separator)) match = location
    if (!match) return false
    locations.delete(match)
    rest = rest.slice(match.length + separator.length)
    if (!rest && !allowTrailingSeparator) return false
  }
  return true
}

function matchesEvidence(task, base, row) {
  if (row.location === base.location && row.target === base.target) return true
  if (task.semantic && typeof row.target === "string") {
    const locations = new Set(task.sources.map((p) => p.location))
    if (!locations.delete(row.location)) return false
    return matchesTargets(locations, row.target, true)
  }
  if (row.pending || task.verdict || !task.parts || typeof row.target !== "string") return false
  if (task.rule === "checkPrerequisites") {
    const locations = new Set([task.source, ...task.parts, ...(task.via ?? [])].map((p) => p.location))
    if (row.location !== (task.fork && task.via.length ? task.via[0] : task.source).location) return false
    locations.delete(row.location)
    return matchesTargets(locations, row.target, false)
  }
  return (
    ["checkThresholds", "explainAbbreviations"].includes(task.rule) &&
    row.location === base.location &&
    task.parts.some((p) => p.location === row.target)
  )
}

const isModel = (model) =>
  typeof model === "string" && !["local", "JavaScript"].includes(model) && /^\S+$/.test(model)
export const usableModelResult = (result) => result.resultClass !== "failed"

const utc = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
export const resultId = ({ id, model }) => JSON.stringify([id, model])
function validResult(row, task) {
  const { valid, verdict, reason } = row
  return (
    only(row, [
      "id",
      "rule",
      "term",
      "location",
      "target",
      "reason",
      "valid",
      "verdict",
      "model",
      "resultKey",
      "requestedAt",
      "version",
    ]) &&
    typeof valid === "boolean" &&
    (!("term" in row) || (valid && !task.term && isAssigned(row.rule, row.term))) &&
    (["clear", "finding", "notice", "technical", "open"].includes(verdict) ||
      (!valid && (verdict === null || verdict === "unknown"))) &&
    (reason === undefined || typeof reason === "string")
  )
}

function validateRecords(checks, records, keyFor) {
  const tasks = taskIndex(checks)
  if (indexById(records).size !== records.length) throw Error("Duplicate model result")
  return records.filter((row) => {
    const { id, rule, model, resultKey, requestedAt, version } = row
    const pair = tasks.get(id)
    if (!pair || pair.task.verdict) return false
    const { task, plan } = pair
    if (
      typeof resultKey !== "string" ||
      !isModel(model) ||
      !/^[a-f0-9]{64}$/.test(resultKey) ||
      task.rule !== rule ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      (requestedAt !== undefined && !utc(requestedAt))
    )
      throw Error("Invalid model result: " + id)
    if (resultKey !== keyFor(task, model, plan.quantities?.[id]) || version !== ruleVersion(rule))
      return false
    const [base] = automaticResults({ ...plan, tasks: [task] })
    if (!validResult(row, task) || !matchesEvidence(task, base, row))
      throw Error("Invalid model result: " + id)
    return true
  })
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

export function acceptAnswer(item, reply, resultKey) {
  if (reply.taskId !== item.job.id || !isModel(reply.model) || !utc(reply.requestedAt))
    throw Error("Unexpected model response")
  return { ...jobResult(item, reply), model: reply.model, resultKey, requestedAt: reply.requestedAt }
}

function modelRecord(row, checks) {
  const { id, rule, term, location, target, reason, valid, status, model, resultKey, requestedAt } = row
  return {
    id,
    rule,
    // Only the answer can identify the question for some shared tasks.
    ...(term && !taskIndex(checks).get(id).task.term && { term }),
    location,
    target,
    ...(reason && { reason }),
    valid,
    verdict: status,
    model,
    resultKey,
    requestedAt,
    version: ruleVersion(rule),
  }
}

const EDITION_ORDER = new Intl.Collator("en", { numeric: true })
export function exportResults({ documents }, { protocol = false, disabled } = {}) {
  const rules = {}
  return {
    ...(protocol && { exportedAt: new Date().toISOString(), basis: protocolBasis(documents), rules }),
    documents: documents
      .toSorted((a, b) => EDITION_ORDER.compare(a.id, b.id))
      .map((doc) => {
        const { id, basis, local, records } = doc
        const assessments = currentAssessments(doc, doc.assessments ?? []).map(assessment)
        if (protocol) return protocolDocument(doc, assessments, rules, disabled)
        return {
          id,
          records,
          ...((assessments.length || local?.length) && { basis }),
          ...(assessments.length && { assessments }),
          ...(local?.length && { local }),
        }
      }),
  }
}

function readAnswer(task, reply) {
  const { value: answer } = decodeReply(reply)
  if (!answer || answer.taskId !== task.id) throw Error()
  const reason = answer.evidence?.reason ?? answer.reason
  if (reason !== undefined && typeof reason !== "string") throw Error()
  return answer
}

export function modelResult(plan, task, reply) {
  if (task.semantic && !reply.error) {
    const detail =
      task.rule === "checkScopeNotes"
        ? noteResult(task, reply)
        : task.rule === "describeFacilities"
          ? facilityResult(task, reply)
          : task.rule === "checkReportingLines"
            ? reportingResult(task, reply)
            : task.rule === "verifyArcEligibility"
              ? arcResult(task, reply)
              : task.semantic.job.requirement && task.semantic.job.basis
                ? requirementResult(task, reply)
                : evidenceResult(task, reply)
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

export function browserPlans(document) {
  const input = prepareDocument(document)
  const plans = DIMENSIONS.filter(
    ({ id }) =>
      modules[id] &&
      (id !== "compliance" || (document.authority ?? "EASA") === "EASA") &&
      (id !== "language" || (document.language ?? "de") === "de"),
  )
    .map((scope) => planFor(input, scope, {}))
    .filter((p) => p.tasks.length)
  const layout = {}
  const { lines } = input
  for (const plan of plans)
    for (const task of plan.tasks)
      for (const value of task.sources ?? (task.source ? [task.source] : [])) {
        if (value.incomplete !== false || layout[value.section]) continue
        const parts = lines.filter(
          (p) => p.section === value.section || p.section.startsWith(value.section + "."),
        )
        if (parts.map((p) => p.text).join("\n") !== value.text) continue
        layout[value.section] = parts.map((p) => [
          p.section,
          p.text.length,
          p.location.includes(" · Punkt ") ? "li" : p.location.includes(" · Zeile ") ? "tr" : "p",
          p.id.split(":").slice(1, -1).join(":"),
        ])
      }
  return { plans, layout }
}

// Keep protocol identity stable across editorial changes and display label corrections.
export function reviewBasis(checks) {
  return JSON.stringify(checks, (key, value) => {
    // The local verdict and its evidence identify the case. Its explanation can be reworded.
    if (key === "assessment") return { ...value, reason: undefined, applicable: undefined }
    if (value?.rule === "checkSpelling" && value.term) return { ...value, term: undefined }
    if (value?.rule === "checkAircraftRights" && value.term === "workScope")
      return { ...value, term: "Arbeitsumfang" }
    return value
  })
}

export function planDocument(manual) {
  return {
    id: manual.id,
    date: manual.versionDate,
    outline: outline(manual.sections),
    checks: cameChecks ? cameChecks(manual) : browserPlans(manual),
  }
}

// Plans are immutable. Reuse the same task index for imports, protocols and excerpts.
const indexes = new WeakMap()
export function taskIndex(checks) {
  return indexes.getOrInsertComputed(checks, () => {
    const tasks = new Map()
    for (const plan of checks.plans) for (const task of plan.tasks) tasks.set(task.id, { task, plan })
    return tasks
  })
}
function excerpts(tasks, r) {
  const { task, plan } = tasks.get(r.id)
  if (task.semantic && r.location) {
    const selected = task.sources.filter(
      (p) => p.location === r.location || (" · " + r.target + " · ").includes(" · " + p.location + " · "),
    )
    return selected
  }
  const related =
    task.rule === "resolveLinks" ? tasks.get(r.id.replace("/resolveLinks/", "/checkLinkContent/")) : null
  const sources = related?.task.sources ??
    plan.quantities?.[r.id]?.sources ??
    task.sources ??
    r.sources ??
    task.assessment?.sources ?? [task.source]
  const list = sources
    .map((s) =>
      s?.diagrams
        ? {
            ...s,
            text: [s.text, ...Object.keys(s.diagrams).map((key) => linkCitation(s, key))]
              .filter(Boolean)
              .join("\n"),
          }
        : s,
    )
    .filter((s) => s && (s.text || s.quote))
  if (
    ["checkThresholds", "explainAbbreviations"].includes(r.rule) &&
    r.target &&
    !list.some((s) => s.location === r.target)
  ) {
    const proof = task.parts?.find((p) => p.location === r.target)
    if (proof) list.push(proof)
  }
  return list
}

export const indexById = (items) => new Map(items.map((item) => [item.id, item]))

function classified(row, task) {
  return { ...row, resultClass: row.valid ? classify(row.verdict, task) : "failed" }
}
export function prepareChecks(doc, includeModel = false, { disabled, catalog = false, rule } = {}) {
  const lookup = typeof catalog === "function" ? catalog : catalogRule
  const saved = indexById(doc.records)
  const local = indexById(doc.local ?? [])
  const rows = [],
    plans = doc.checks.plans
  for (const plan of plans) {
    const tasks = plan.tasks.filter((task) => {
      const entry = catalog ? lookup(task) : ruleDefinitions[task.rule]
      if (!entry || (!includeModel && entry.mode !== "local")) return false
      const code = catalog ? entry.code : task.rule
      return (!rule || code === rule) && !disabled?.has(code)
    })
    if (!tasks.length) continue
    const unresolved = tasks.filter((t) => t.verdict || !saved.has(t.id))
    const defaults = indexById(automaticResults({ ...plan, tasks: unresolved }))
    for (const task of tasks) {
      const direct = !!task.verdict
      const result = direct ? local.get(task.id) : saved.get(task.id)
      const pending = !direct && !result
      rows.push({
        ...(defaults.get(task.id) ?? classified(result, task)),
        direct,
        ...(direct && { model: "JavaScript" }),
        ...(result?.requestedAt && { checkedAt: result.requestedAt }),
        ...(direct && result && { checkedAt: result.checkedAt }),
        ...(task.term && { term: task.term }),
        ...(catalog && { code: lookup(task).code }),
        doc: doc.id,
        scope: plan.aspect,
        pending,
      })
    }
  }
  return { plans, rows }
}

export function matchesResult(row, status = "all") {
  if (status === "all") return true
  if (status === "pending") return row.pending
  return row.resultClass === status
}

export const locationParts = (text) => text?.split(" · ") ?? []
export function sectionId(text) {
  if (text == null) return
  const end = text.indexOf(" · ")
  return end < 0 ? text : text.slice(0, end)
}

export function filterChecks(doc, rows, { chapter = "", status = "all", rule = "" } = {}) {
  const branch = chapter && flatten(doc.outline).find(([id]) => id === chapter)
  if (chapter && !branch) return []
  const sections = branch && new Set(flatten([branch]).map(([id]) => id))
  return rows.filter(
    (r) =>
      (!rule || rowCode(r) === rule) &&
      matchesResult(r, status) &&
      (!chapter ||
        sections.has(sectionId(r.location)) ||
        locationParts(r.target).some((id) => sections.has(id))),
  )
}

export function outline(sections) {
  return sections.map((s) => [s.id, s.title, outline(s.children ?? [])])
}

const rowCode = (row) => row.code ?? row.rule
export const rowsByRule = (rows) => Map.groupBy(rows, rowCode)
export const rowsBySection = (rows) => Map.groupBy(rows, (r) => sectionId(r.location))

export function checkTree(doc, visible) {
  const byMethod = Map.groupBy(visible, (row) => row.rule)
  function chapters(items, bySection) {
    return items.flatMap(([id, title, children]) => {
      const nested = chapters(children, bySection),
        own = bySection.get(id) ?? []
      return own.length || nested.length ? [{ id, title, own, nested }] : []
    })
  }
  function branch(code, matches) {
    return { code, count: matches.length, chapters: chapters(doc.outline, rowsBySection(matches)) }
  }
  const groups = []
  for (const [name, dimensions] of Map.groupBy(DIMENSIONS, (area) => area.group)) {
    const areas = []
    for (const d of dimensions) {
      if (d.id === "compliance") {
        const rows = visible.filter((r) => ruleAspect(r.rule) === d.id)
        const byTopic = Map.groupBy(rows, (r) => subjects[r.term]?.topic ?? catalogRule(r)?.topic)
        for (const [topic, entries] of byTopic)
          areas.push({
            name: topic,
            rules: Array.from(rowsByRule(entries), ([key, list]) => branch(key, list)),
          })
        continue
      }
      const ruleGroups = []
      for (const method of rulesFor(d.id)) {
        const matches = byMethod.get(method)
        if (matches) ruleGroups.push(branch(rowCode(matches[0]), matches))
      }
      if (ruleGroups.length) areas.push({ name: d.label, rules: ruleGroups })
    }
    if (areas.length) groups.push({ name, areas })
  }
  return groups
}

const RATINGS = {
  open: "Offen",
  confirmed: "Bestätigt",
  dismissed: "Verworfen",
  ignored: "Ausgeblendet",
}
export const flatten = (items) => items.flatMap((item) => [item, ...flatten(item[2])])

export function resultMetrics(rows) {
  const counts = { all: rows.length, finding: 0, failed: 0, technical: 0, pending: 0, clear: 0 }
  for (const row of rows) counts[row.pending ? "pending" : row.resultClass]++
  return counts
}

// Mapping points to a specific case. The catalog opens a result group.
export function priorityResult(rows) {
  for (const status of ["finding", "failed", "technical", "pending", "clear"]) {
    const match = rows.find((row) => matchesResult(row, status))
    if (match) return { status, id: match.id }
  }
}

export function defaultResult(rows) {
  return defaultStatus(resultMetrics(rows))
}
function defaultStatus(counts) {
  return counts.finding ? "finding" : counts.pending ? "pending" : "all"
}
export function comparisonCount(rows, metric) {
  const counts = resultMetrics(rows)
  if (!rows.length || (metric !== "all" && metric !== "pending" && counts.pending === rows.length))
    return null
  return counts[metric]
}

// A technical revision or wording change leaves the evidence unchanged.
function evidenceKey({ id, edition, date, rule, term, location, target, resultClass, model, sources }) {
  return JSON.stringify([
    id,
    edition,
    date,
    rule,
    ruleAspect(rule) === "compliance" ? term : null,
    location,
    target,
    resultClass,
    model,
    sources.map((s) => [s.location, s.text]),
  ])
}

const LOCATION_ORDER = new Intl.Collator("de", { numeric: true })
export function reviewEntries(doc, rows, records = []) {
  const edition = doc.id
  const tasks = taskIndex(doc.checks)
  const sources = (r) => excerpts(tasks, r)
  const index = new Map(flatten(doc.outline).map(([id], i) => [id, i]))
  const order = (a, b) =>
    index.get(sectionId(a.location)) - index.get(sectionId(b.location)) ||
    LOCATION_ORDER.compare(a.location, b.location)
  const findings = rows.filter((r) => r.resultClass === "finding").sort(order)
  const stored = new Map()
  for (const entry of records) stored.getOrInsert(evidenceKey(entry.finding), entry)
  const current = findings.map((r) => {
    const finding = {
      id: r.id,
      edition,
      date: doc.date,
      rule: r.rule,
      version: ruleVersion(r.rule),
      term: r.term ?? tasks.get(r.id).task.term,
      location: r.location,
      target: r.target ?? "",
      resultClass: r.resultClass,
      reason: r.reason ?? "",
      model: r.direct ? "local" : r.model,
      sources: sources(r).map((s) => ({ location: s.location ?? s.section, text: s.quote || s.text })),
    }
    const entry = stored.size && stored.get(evidenceKey(finding))
    if (!entry) return { finding, rating: "open", comment: "", updatedAt: null }
    entry.finding = finding
    return entry
  })
  const byId = new Map(current.map((x) => [x.finding.id, x]))
  return { current, byId, sources, order }
}

const identifier = (x) => typeof x === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x)
const only = (value, keys) => Object.keys(value).every((key) => keys.includes(key))

// Reconstruct evidence from the current plan; the exchange file carries no copies of excerpts.
function findingIndex(doc, records) {
  const { rows } = prepareChecks({ ...doc, records: [] }, true)
  const tasks = taskIndex(doc.checks)
  const entries = reviewEntries(doc, [
    ...rows.filter((r) => r.direct),
    ...records.map((r) => classified(r, tasks.get(r.id).task)),
  ])
  return new Map(entries.current.map((e) => [resultId(e.finding), e]))
}

export function assessment({ finding, rating, comment, updatedAt, clientId }) {
  return {
    id: finding.id,
    model: finding.model,
    location: finding.location,
    target: finding.target,
    version: ruleVersion(finding.rule),
    ...(rating !== "open" && { rating }),
    ...(comment && { comment }),
    ...(updatedAt && { updatedAt }),
    ...(clientId && { clientId }),
  }
}
function currentAssessments(doc, entries) {
  if (!entries.length) return []
  const available = findingIndex(doc, doc.records)
  return entries.filter(({ finding, rating, comment }) => {
    const current = available.get(resultId(finding))
    return (comment || rating !== "open") && current && evidenceKey(current.finding) === evidenceKey(finding)
  })
}

// A protocol names the question once. Case IDs still identify the exact evidence and model request.
function protocolBasis(documents) {
  const bases = new Set(documents.map((doc) => doc.checks.basis ?? reviewProfile.basis))
  if (bases.size !== 1) throw Error("Invalid basis")
  return [...bases][0]
}

function protocolDocument(doc, assessments, rules, disabled) {
  const { rows } = prepareChecks(doc, true, { catalog: true, disabled })
  const cases = new Map()
  const local = []
  for (const row of rows) {
    if (row.pending) continue
    const { code, question, version } = catalogRules[row.code]
    rules[code] ??= { question, version }
    cases.set(row.id, code)
    if (row.direct)
      local.push({
        id: row.id,
        rule: code,
        verdict: row.resultClass,
        ...(row.checkedAt && { checkedAt: row.checkedAt }),
      })
  }
  const selected = (row) => cases.has(row.id)
  const records = doc.records.filter(selected).map((row) => {
    const result = { ...row, rule: cases.get(row.id) }
    delete result.term
    delete result.version
    return result
  })
  const notes = assessments.filter(selected)
  return {
    id: doc.id,
    basis: doc.basis,
    records,
    ...(local.length && { local }),
    ...(notes.length && { assessments: notes }),
  }
}

function protocolSource(doc, source, rules) {
  const tasks = taskIndex(doc.checks)
  const cases = new Set()
  function resolve({ id, rule }, direct) {
    const task = tasks.get(id)?.task
    if (
      !task ||
      !!task.verdict !== direct ||
      cases.has(id) ||
      !Object.hasOwn(rules, rule) ||
      catalogRule(task)?.code !== rule
    )
      throw Error("Invalid protocol case")
    cases.add(id)
    return task
  }
  if (!source || !Array.isArray(source.records) || ("local" in source && !Array.isArray(source.local)))
    throw Error("Invalid protocol")
  if (source.basis !== doc.basis) throw Error("Invalid basis")
  const records = source.records.map((row) => {
    if ("term" in row || "version" in row) throw Error("Invalid model result")
    const task = resolve(row, false)
    const { term, version } = catalogRules[row.rule]
    return {
      ...row,
      rule: task.rule,
      ...(term && !task.term && row.valid && { term }),
      version,
    }
  })
  const local = []
  for (const row of source.local ?? []) {
    const task = resolve(row, true)
    if (
      !only(row, ["id", "rule", "verdict", "checkedAt"]) ||
      row.verdict !== classify(task.assessment?.status ?? task.verdict, task)
    )
      throw Error("Invalid local check")
    if ("checkedAt" in row)
      local.push({ id: row.id, version: ruleVersion(task.rule), checkedAt: row.checkedAt })
  }
  if (source.assessments?.some((a) => !cases.has(a.id))) throw Error("Invalid assessment")
  return { selected: { ...source, records, local }, cases }
}

function restoreLocal(checks, local, refresh) {
  const tasks = taskIndex(checks)
  return local.filter((row) => {
    const task = tasks.get(row.id)?.task
    const current = task?.verdict && row.version === ruleVersion(task.rule)
    if (refresh && !current) return false
    if (!current || !utc(row.checkedAt) || !only(row, ["id", "version", "checkedAt"]))
      throw Error("Invalid local check")
    return true
  })
}

export function importResults(doc, source, keyFor, { refresh = false } = {}) {
  if (
    source?.id !== doc.id ||
    !only(source, ["id", "basis", "records", "local", "assessments"]) ||
    !Array.isArray(source.records)
  )
    throw Error("Invalid edition")
  const { basis, local = [], assessments = [] } = source
  if (!Array.isArray(local) || !Array.isArray(assessments) || indexById(local).size !== local.length)
    throw Error("Invalid protocol")
  const records = validateRecords(doc.checks, source.records, keyFor)
  if (!refresh && records.length !== source.records.length) throw Error("Outdated model results")
  const hasProtocol = local.length || assessments.length
  if ((basis !== undefined || hasProtocol) && basis !== doc.basis) {
    if (refresh) return { ...doc, records }
    throw Error("Invalid basis")
  }
  if (!hasProtocol) return { ...doc, records, local, assessments: [] }
  return {
    ...doc,
    records,
    local: restoreLocal(doc.checks, local, refresh),
    assessments: restoreAssessments({ ...doc, records }, assessments, refresh),
  }
}
export function restoreAssessments(doc, assessments, refresh = true) {
  if (!assessments.length) return []
  const available = findingIndex(doc, doc.records)
  const entries = assessments.map((a) => {
    const key = resultId(a),
      entry = available.get(key)
    const { rating = "open", comment = "", updatedAt = null, clientId } = a
    const matches =
      entry &&
      a.version === entry.finding.version &&
      a.location === entry.finding.location &&
      a.target === entry.finding.target
    if (refresh && !matches) return null
    if (
      !matches ||
      !only(a, [
        "id",
        "model",
        "version",
        "location",
        "target",
        "rating",
        "comment",
        "updatedAt",
        "clientId",
      ]) ||
      !Object.hasOwn(RATINGS, rating) ||
      typeof rating !== "string" ||
      typeof comment !== "string" ||
      (rating === "open" && !comment) ||
      (updatedAt !== null && !utc(updatedAt)) ||
      (clientId !== undefined && !identifier(clientId))
    )
      throw Error("Invalid assessment")
    available.delete(key)
    return { ...entry, rating, comment, updatedAt, clientId }
  })
  return entries.filter(Boolean)
}

export function loadResults({ documents }, input, keyFor) {
  const protocol = "exportedAt" in input
  if (
    !only(input, protocol ? ["documents", "exportedAt", "basis", "rules"] : ["documents"]) ||
    !Array.isArray(input.documents) ||
    input.documents.length !== documents.length
  )
    throw Error("Invalid results")
  if (protocol) {
    if (!utc(input.exportedAt) || input.basis !== protocolBasis(documents)) throw Error("Invalid basis")
    if (!input.rules || typeof input.rules !== "object" || Array.isArray(input.rules))
      throw Error("Invalid protocol")
    for (const [code, rule] of Object.entries(input.rules)) {
      const current = catalogRules[code]
      if (
        !Object.hasOwn(catalogRules, code) ||
        !only(rule, ["question", "version"]) ||
        rule.question !== current.question ||
        rule.version !== current.version
      )
        throw Error("Invalid protocol rule")
    }
  }
  const sources = indexById(input.documents)
  return {
    documents: documents.map((doc) => {
      const source = sources.get(doc.id)
      if (!protocol) return importResults(doc, source, keyFor)
      const { selected, cases } = protocolSource(doc, source, input.rules)
      const next = importResults(doc, selected, keyFor)
      // Only cases included in the protocol replace existing evidence and decisions.
      next.records = [...indexById([...doc.records, ...next.records]).values()]
      next.local.push(...(doc.local ?? []).filter((row) => !cases.has(row.id)))
      next.assessments.push(...(doc.assessments ?? []).filter((entry) => !cases.has(entry.finding.id)))
      return next
    }),
  }
}

export function applyResults(doc, results) {
  const records = [],
    local = []
  for (const row of results) {
    if (!row.id.startsWith(doc.id + "/")) continue
    if (row.resultKey) records.push(modelRecord(row, doc.checks))
    else local.push({ id: row.id, version: ruleVersion(row.rule), checkedAt: row.checkedAt })
  }
  if (local.length) doc.local = [...indexById([...(doc.local ?? []), ...local]).values()]
  if (records.length) {
    const current = indexById(doc.records)
    for (const row of records) current.set(row.id, row)
    doc.records = [...current.values()]
    if (doc.assessments?.length) doc.assessments = currentAssessments(doc, doc.assessments)
  }
}

// Human decisions change the queue, never the machine totals.
export function selectChecks(
  review,
  { edition, chapter, rule, status = "all", includeModel = true } = {},
  { disabled, book, compare, catalog } = {},
) {
  const documents = review.documents.filter((doc) => !edition || doc.id === edition)
  if (book && documents.length !== 1) throw Error("A review protocol requires one edition")
  let entries
  const scope = documents.flatMap((doc) => {
    const { rows } = prepareChecks(doc, includeModel, { disabled, catalog, rule })
    if (book) entries = reviewEntries(doc, rows, book.records)
    return chapter ? filterChecks(doc, rows, { chapter }) : rows
  })
  const { byId = new Map(), order } = entries ?? {}
  const counts = resultMetrics(scope)
  if (status === "auto") status = defaultStatus(counts)
  const matches = scope.filter((r) => matchesResult(r, status))
  if (order) matches.sort(order)
  if (compare) matches.sort(compare)
  const work = matches.filter((r) => byId.has(r.id))
  const open = work.filter((r) => byId.get(r.id).rating === "open")
  const active = matches.filter((r) => !byId.has(r.id) || byId.get(r.id).rating === "open")
  const ids = open.map((r) => r.id)
  function next(id) {
    const i = ids.indexOf(id)
    return ids.length === 1 && i === 0 ? undefined : (ids[i + 1] ?? ids[0])
  }
  const selected = new Set(active.map((r) => r.id))
  const local = [],
    modelTasks = []
  for (const doc of documents)
    for (const item of taskIndex(doc.checks).values()) {
      if (!selected.has(item.task.id)) continue
      if (item.task.verdict) local.push(item)
      else modelTasks.push(item)
    }
  let jobs
  const modelByRule = new Map()
  for (const row of scope) if (!row.direct && row.model) modelByRule.set(rowCode(row), row.model)
  return {
    scope,
    counts,
    entries,
    status,
    matches,
    active,
    total: work.length,
    ids,
    next,
    get jobs() {
      return (jobs ??= modelTasks.map(({ task, plan }) => modelJob(task, plan.quantities?.[task.id])))
    },
    localCount: local.length,
    count: local.length + modelTasks.length,
    runLocal() {
      const checkedAt = new Date().toISOString()
      return local.map(({ task, plan }) => ({
        ...automaticResults({ ...plan, tasks: [task] })[0],
        checkedAt,
      }))
    },
    modelByRule,
  }
}

// Keep the public module interface stable.
export { DIMENSIONS as dimensions, RATINGS as ratings }
