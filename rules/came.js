import { marcIssue } from "./marc-issue.js"
import { REVIEW_SUPERVISOR, reviewSupervisor } from "./review-supervisor.js"
import { WORK_RECORDS, workRecords } from "./work-records.js"
import { RECORD_CLOSURE, recordClosure } from "./record-closure.js"
import { PRIOR_APPROVAL, priorApproval, priorTerms } from "./prior-approval.js"
import { MINOR_AMENDMENTS, minorAmendments, minorTerms, handlingTerms } from "./minor-amendments.js"
import { MANUAL_APPROVAL, manualApproval, manualTerms } from "./manual-approval.js"
import { ROLE_DUTIES, roleDuties } from "./role-duties.js"
import { MAINTENANCE, maintenance } from "./maintenance.js"
import { REVIEW_RETENTION, reviewRetention } from "./review-retention.js"
import { PERMIT_EXCEPTION, permitException } from "./permit-exception.js"
import { PERMITS, permits } from "./permits.js"
import { PERMIT_REGISTER, permitRegister } from "./permit-register.js"
import { ROLE_PLACEMENT, rolePlacement } from "./role-placement.js"
import { ALTERNATIVE_MEANS, alternativeMeans } from "./alternative-means.js"
import { SAFETY_CHANNEL, safetyChannel } from "./safety-channel.js"
import { SIGNATURES, statements } from "./signatures.js"
import { COMMITMENT } from "./commitment.js"
import { SAFETY_POLICY, safetyPolicy } from "./safety-policy.js"
import { SITES, sites } from "./sites.js"
import { DEFENSE_TERMS, defenseDefinitions } from "./defense-terms.js"
import { PROGRAM_APPROVAL, programApproval } from "./program-approval.js"
import { LOG_CHANGES, logChanges } from "./log-changes.js"
import { REVIEW_REGISTER, reviewRegister } from "./review-register.js"
import { ISSUER_RECORDS, issuerRecords } from "./issuer-records.js"
import { EVALUATION, evaluation } from "./evaluation.js"
import { EMPLOYMENT, employment } from "./employment.js"
import { REVIEW_PROCEDURE, reviewProcedure } from "./review-procedure.js"
import { MANAGEMENT_PROCEDURES, managementProcedures } from "./management-procedures.js"
import { AIRWORTHINESS_RECORDS, airworthinessRecords } from "./airworthiness-records.js"
import { CAME_SCOPE, cameScope } from "./came-scope.js"
import { INVESTIGATION_COOPERATION, investigationCooperation } from "./investigation-cooperation.js"
import { MAINTENANCE_DECISION, maintenanceDecision } from "./maintenance-decision.js"
import { ROLE_MANDATES, roleMandates } from "./role-mandates.js"
import { SYSTEM_PROCEDURES, systemProcedures } from "./system-procedures.js"
import { CONTRACT_CONTROL, contractControl } from "./contract-control.js"
import { ADOPTION, adoption } from "./adoption.js"
import { FINDING_LEVEL, findingLevel } from "./finding-level.js"
import { SUBCONTRACTING, subcontracting } from "./subcontracting.js"
import { SAFETY_REPORTING, safetyReporting } from "./safety-reporting.js"
import { MANAGER_ACCESS, managerAccess } from "./manager-access.js"
import { REVIEW_APPROVAL, reviewApproval } from "./review-approval.js"
import { STAFF_ADEQUACY, staffAdequacy, staffTerms } from "./staff-adequacy.js"
import { RECORD_FORMAT, recordFormat } from "./record-format.js"
import { EXTENSION_ASSIGNMENT, extensionAssignment } from "./extension-assignment.js"
import { TRANSFER_RETENTION, transferRetention } from "./transfer-retention.js"
import { MANAGEMENT_RETENTION, managementRetention } from "./management-retention.js"
import { EXTENSION_ROLES, extensionRoles } from "./extension-roles.js"
import { EXTENSION_CONDITIONS, extensionConditions } from "./extension-conditions.js"
import { EXTENSION_STAFF, extensionStaff } from "./extension-staff.js"
import { extensionScope } from "./extension-scope.js"
import { ROLE_COVERAGE, roleCoverage } from "./role-coverage.js"
import { nameChecks, ROLE_NAMES } from "./role-names.js"
import { organizationTasks, CAME_CHART } from "./came-chart.js"
import { cameRetention, CAME_RETENTION } from "./came-retention.js"
import {
  CIVIL_SEARCH,
  civilProfiles,
  civilSearch,
  bilingualEvidence,
  civilFocus,
  procedureQuestions,
  conditionQuestions,
} from "./came-evidence.js"
import { cameReviewStaff, CAME_REVIEW_STAFF } from "./came-review-staff.js"
import { staffingEvidence, cameStaffing, CAME_STAFFING } from "./came-staffing.js"
import { cameConditions, CAME_CONDITIONS } from "./came-conditions.js"
import { prepareCame } from "./came-view.js"
export { cameView } from "./came-view.js"
import { localProofs, requirementTasks, statementQuestions } from "./required-content.js"
import { facilityTasks } from "./facilities.js"
import { declarationTasks } from "./declaration.js"
import { amendmentTasks, CAME_AMENDMENTS } from "./amendments.js"
import { workScope } from "./completeness.js"
import { compileRetention, retentionTasks } from "./retention.js"
import { PROGRAM_DUTIES, programDuties } from "./program-duties.js"
import { REVIEW_DUTIES, reviewDuties, surveySupportTasks } from "./review-duties.js"
import { SUBMISSION_DUTIES, submissionDuties } from "./submission-duties.js"
import { ARC_VALIDITY, arcValidity } from "./arc-validity.js"
import { CAME_FORM, cameForm } from "./came-form.js"
import { cameLimits, CAME_LIMITS } from "./came-limits.js"

export const SHARED_CAME_RULES = ["findRequiredContent", "assessConditions", "assessAuthority"]

// CAME releases and inputs are separate from CAE.
export const CAME_RULES = {
  checkMarcIssue: { title: "Voraussetzungen der MARC-Ausstellung", version: 3, mode: "local" },
  checkSurveySupport: {
    title: "Qualifizierte Unterstützung bei der physischen Prüfung",
    version: 3,
    mode: "local",
  },
  ...PROGRAM_DUTIES,
  ...REVIEW_DUTIES,
  ...SUBMISSION_DUTIES,
  ...ARC_VALIDITY,
  ...CAME_FORM,
  ...CAME_LIMITS,
  ...EXTENSION_STAFF,
  ...EXTENSION_CONDITIONS,
  ...EXTENSION_ROLES,
  ...EXTENSION_ASSIGNMENT,
  ...RECORD_FORMAT,
  ...STAFF_ADEQUACY,
  ...REVIEW_APPROVAL,
  ...MANAGER_ACCESS,
  ...SAFETY_REPORTING,
  ...SUBCONTRACTING,
  ...FINDING_LEVEL,
  ...ADOPTION,
  ...CONTRACT_CONTROL,
  ...SYSTEM_PROCEDURES,
  ...ROLE_MANDATES,
  ...INVESTIGATION_COOPERATION,
  ...MAINTENANCE_DECISION,
  ...CAME_SCOPE,
  ...AIRWORTHINESS_RECORDS,
  ...MANAGEMENT_PROCEDURES,
  ...REVIEW_PROCEDURE,
  ...EMPLOYMENT,
  ...EVALUATION,
  ...ISSUER_RECORDS,
  ...REVIEW_REGISTER,
  ...LOG_CHANGES,
  ...PROGRAM_APPROVAL,
  ...DEFENSE_TERMS,
  ...SITES,
  ...SAFETY_POLICY,
  ...COMMITMENT,
  ...SIGNATURES,
  ...SAFETY_CHANNEL,
  ...ALTERNATIVE_MEANS,
  ...ROLE_PLACEMENT,
  ...PERMIT_REGISTER,
  ...PERMITS,
  ...PERMIT_EXCEPTION,
  ...REVIEW_RETENTION,
  ...MAINTENANCE,
  ...ROLE_DUTIES,
  ...MANUAL_APPROVAL,
  ...MINOR_AMENDMENTS,
  ...PRIOR_APPROVAL,
  ...RECORD_CLOSURE,
  ...WORK_RECORDS,
  ...REVIEW_SUPERVISOR,
  ...MANAGEMENT_RETENTION,
  ...TRANSFER_RETENTION,
  ...CAME_CHART,
  ...ROLE_NAMES,
  ...ROLE_COVERAGE,
  ...CAME_RETENTION,
  ...CIVIL_SEARCH,
  ...CAME_REVIEW_STAFF,
  ...CAME_STAFFING,
  ...CAME_CONDITIONS,
  ...CAME_AMENDMENTS,
  matchRequiredItems: {
    title: "Zuordnung einzelner Pflichtangaben",
    version: 6,
    mode: "model",
    prompt:
      "Welche konkrete Angabe verlangt requirement.text je Objekt? Erfasse alle betroffenen Rollen oder Personen einzeln, auch solche ohne Angabe. Liefere pro Objekt genau ein Paar aus object (Originalbezeichnung), value (nur der zugeordnete Wert im selben Satz) und id (Passagen-ID). Ein Platzhalter oder die ausdrückliche Angabe, dass ein Eintrag fehlt, ist kein Wert. Gib in diesen Fällen value als leere Zeichenfolge zurück. Keine Aussagen über mehrere Objekte zusammenfassen. Keine Sammelobjekte oder Normen als Objekt. Nenne alle verwendeten IDs in evidenceIds. Setze content auf enumerated, wenn die Objektmenge vollständig erfasst ist, auch bei leeren Werten, sonst uncertain. Begründe knapp.",
    explanation:
      "Bezeichnung und Wert müssen im selben Satz stehen. Eine Lücke setzt eine vollständig erfasste und ausgewertete Objektmenge voraus.",
  },
  defineTerms: {
    title: "Bedeutung und Verwendung von Fachbegriffen",
    version: 4,
    mode: "model",
    prompt:
      "Widerspricht die eigene Begriffsbestimmung der ausdrücklich vorgeschriebenen Bedeutung? Prüfe jede behauptete Zugehörigkeit einzeln. Eine zutreffende Teilmenge ist consistent. Eine Liste allein schließt nur bei ausdrücklich abschließender Aufzählung weitere Elemente aus. Prüfe getrennt jede Verneinung oder Ausnahme. Ein ausdrücklicher Ausschluss einer vorgeschriebenen Teilmenge ist immer conflict, auch ohne Aufzählung. Bei einem Verwendungsverbot prüfe die Übernahme als eigenen Fachbegriff. Bloße Schreibvarianten, Zitate und historische Verwendungen sind kein Bedeutungswiderspruch.",
    explanation:
      "Für militärische Handbücher ist die Begriffsbestimmung nach A-275/3 maßgeblich. Beispiele schließen weitere Fälle nicht aus, und Zitate allein gelten nicht als eigene Definition.",
  },
}

// English search hints only. These patterns never decide a compliance result.
const topics = {
  safetyPolicy: /safety (?:policy|objectives|concerns)|just culture/i,
  staffPlanning: /man.?power|man.?hour|staff (?:availability|planning)/i,
  staffResources:
    /personnel resources|man.?power|staffing|qualified staff|number of employees|staff complement/i,
  safetyReporting: /safety report|internal (?:occurrence|report)|reporting system/i,
  reviewProcedure: /physical survey|documented review|airworthiness review procedure/i,
  arcControlPeriod: /continuously.{0,30}managed|controlled environment|since (?:the )?(?:last )?issue/i,
  arcMaintenance: /maintenance.{0,80}(?:approved|part.?145)|maintained by|pilot.owner/i,
  arcAirworthiness:
    /airworth.{0,40}(?:doubt|evidence)|doubt.{0,50}airworth|not airworthy|airworthy condition/i,
  maintenanceProvider:
    /appropriately approved|approved (?:maintenance )?organi[sz]ation|approved under.{0,15}145/i,
  directAccess: /direct access|reports? directly to (?:the )?(?:AM|accountable manager)\b/i,
  safetyAccountability: /safety accountability|accountable for safety/i,
  reviewSupervisor: /under (?:the )?supervision|supervised (?:airworthiness )?review|supervis.{0,30}review/i,
  reviewStaff:
    /authori[sz].{0,60}(?:review staff|ARS)|(?:ARS|review staff).{0,90}(?:approval|authori[sz]|acceptance)|competence assessment|approval.{0,80}ARS|ARS may start|these staff shall have acquired/i,
  extensionStaff: /extension personnel|authori[sz]ed to extend/i,
}

function englishSearch(id) {
  const phrase = id.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
  return ({ text, line }) => {
    if (topics[id]?.test(text) || text.includes(phrase)) return 20
    if (id.startsWith("arc") && /\bARC\b|airworthiness review certificate/i.test(text) && /exten/i.test(text))
      return 10
    if (id.includes("Chart") && line.title === "Organigramm") return 9
    return 0
  }
}

export function prepareCameBasis(regulations, items) {
  if (regulations.regime === "EASA") {
    const alternatives = items.flatMap((item) => {
      return civilProfiles(item.id, item.rule).map((rule) => ({ ...item, rule }))
    })
    items.push(...alternatives)
  }
  return { regulations, items, retention: compileRetention(regulations) }
}

export function cameDefinitions({ regulations, items }, shared) {
  const codes = new Set([
    "describeFacilities",
    "assessDeclaration",
    "checkRetention",
    ...items.map((item) => item.rule),
  ])
  for (const { primary } of Object.values(regulations.requirements)) if (primary) codes.add(primary)
  return Object.fromEntries(
    [...codes].map((code) => {
      const rule = CAME_RULES[code] ?? shared[code]
      if (!rule) throw Error("Unbekannte CAME-Regel: " + code)
      return [code, { ...rule, dimension: "compliance", aspect: "compliance" }]
    }),
  )
}

// A replacement only changes the search for the procedure or plan it supersedes.
function currentEvidence({ lines, view }, staffing, proofs) {
  const active = new Map()
  function use(terms, replacements, current) {
    if (replacements.size === 0) return
    for (const term of terms) {
      active.set(term, current)
      const preferred = proofs.getOrInsertComputed(term, () => new Map())
      for (const line of replacements.values()) preferred.set(line.id, line)
      for (const [id, line] of preferred) if (replacements.has(line.section)) preferred.delete(id)
    }
  }
  use([...staffTerms, "staffPlanning", "staffResources"], staffing.superseded, staffing.current)
  const { procedures } = view.superseded
  if (procedures.size)
    use(
      [
        ...manualTerms,
        ...minorTerms,
        ...handlingTerms,
        ...priorTerms,
        "processChanges",
        "amendments",
        "changeImplementation",
      ],
      procedures,
      lines.filter((line) => !procedures.has(line.section)),
    )
  return active
}

export function camePlan(source, { regulations, items, retention }, { comparison = false } = {}) {
  const prepared = prepareCame(source, regulations)
  const { lines, charts, view } = prepared
  const organizations = view.roles.map((r) => r.line)
  const input = { ...prepared, ...(regulations.regime === "EASA" && { search: englishSearch }) }
  const { ask, resolve } = statementQuestions(input, regulations)
  const structured = { ...input, lines: [...organizations, ...lines] }
  const titles = new Map(charts.map((c) => [c.chartId, c.title]))
  const roles = {
    ...input,
    lines: [
      ...organizations.map((p) => ({ ...p, context: titles.get(p.id.slice(0, p.id.lastIndexOf(":"))) })),
      ...lines,
    ],
  }
  const facilities = facilityTasks(input, regulations)
  const approvals = reviewApproval(input, regulations)
  const manual = manualApproval(input, regulations)
  const logs = logChanges(input, regulations)
  const scope = workScope(prepared, regulations, { applicable: true, complete: false })
  const reports = safetyReporting(input, regulations)
  const contracts = maintenance(input, regulations)
  const records = retentionTasks(input, retention)
  const extension = extensionScope(view, regulations)
  const staffing = staffingEvidence(input)
  const tasks = [
    ...extensionStaff(view, extension, regulations),
    ...extensionConditions(input, extension, regulations),
    ...extensionRoles(view, extension),
    ...extensionAssignment(view, extension),
    ...facilities,
    ...sites(input, regulations, facilities),
    ...declarationTasks(input, regulations),
    ...(regulations.regime === "EASA" ? amendmentTasks(input, regulations, manual) : []),
    ...records,
    ...issuerRecords(input, regulations, records),
    ...cameLimits(input, regulations, extension),
    ...organizationTasks(input, regulations),
    ...nameChecks(view, regulations),
    ...roleCoverage(input, regulations),
    ...cameRetention(input, retention, regulations),
    ...managementRetention(input, retention),
    ...transferRetention(input, retention, regulations),
    ...recordFormat(input, regulations),
    ...cameReviewStaff(input, regulations),
    ...approvals,
    ...reviewProcedure(input, regulations, approvals),
    ...managerAccess(input, regulations),
    ...reports,
    ...investigationCooperation(input, regulations, reports, ask),
    ...maintenanceDecision(input, regulations),
    ...subcontracting(input, regulations),
    ...findingLevel(input, regulations),
    ...adoption(input, regulations),
    ...evaluation(input, regulations),
    ...reviewRegister(input, regulations),
    ...logs,
    ...airworthinessRecords(input, regulations, logs),
    ...programApproval(input, regulations),
    ...defenseDefinitions(input, regulations),
    ...safetyPolicy(input, regulations, ask),
    ...statements(input, regulations),
    ...safetyChannel(input, regulations),
    ...alternativeMeans(input, regulations),
    ...rolePlacement(input, regulations),
    ...permitRegister(input, regulations, "listPermitIssuers"),
    ...permitRegister(input, regulations, "authorizePermitStaff"),
    ...permits(input, regulations, "issuePermits"),
    ...permits(input, regulations, "checkPermitRights"),
    ...permitException(input, regulations),
    ...reviewRetention(input, regulations),
    ...contracts,
    ...contractControl(input, regulations, contracts),
    ...employment(input, regulations),
    ...roleDuties(input, regulations),
    ...cameScope(input, regulations, scope),
    ...manual,
    ...managementProcedures(input, regulations, manual),
    ...minorAmendments(input, regulations),
    ...priorApproval(input, regulations),
    ...recordClosure(input, regulations),
    ...workRecords(input, regulations),
    ...reviewSupervisor(input, regulations),
    ...cameStaffing(input, regulations, staffing),
    ...staffAdequacy(input, regulations, staffing),
    ...programDuties(input, regulations),
    ...reviewDuties(input, regulations, { includeSupport: comparison }),
    ...surveySupportTasks(input, regulations),
    ...marcIssue(input, regulations),
    ...submissionDuties(input, regulations),
    ...arcValidity(input, regulations),
    ...cameConditions(input, regulations, extension),
  ]
  tasks.push(...roleMandates(input, regulations, tasks))
  tasks.push(...systemProcedures(input, regulations, tasks))
  const proofs = localProofs(tasks)
  const active = currentEvidence(input, staffing, proofs)
  const forms = cameForm(input, regulations)
  // Only an explicit comparison needs model evidence for an already decided question.
  if (!comparison) {
    const local = Map.groupBy([...tasks, ...forms], (t) => t.term)
    items = items.filter(
      ({ id }) => !local.get(id)?.every(({ verdict }) => verdict === "clear" || verdict === "finding"),
    )
  }
  for (const rule of new Set(items.map((item) => item.rule))) {
    const selected = CIVIL_SEARCH[rule]
      ? {
          ...(CIVIL_SEARCH[rule].base === "assessAuthority" ? roles : input),
          ...(CIVIL_SEARCH[rule].bilingual
            ? bilingualEvidence
            : {
                search: civilSearch,
                focus: civilFocus,
                questions:
                  rule === "findCivilContent"
                    ? procedureQuestions
                    : rule === "assessCivilProcedures"
                      ? conditionQuestions
                      : undefined,
              }),
        }
      : rule === "matchRequiredItems" || rule === "assessAuthority"
        ? structured
        : input
    tasks.push(...requirementTasks({ ...selected, proofs, active }, rule, items, CAME_RULES[rule]))
  }
  tasks.push(...forms)
  return {
    tasks: resolve(tasks),
    sections: prepared.sections,
    view,
    extension,
    scope,
  }
}
