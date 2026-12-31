import { RULES as CAE_SCOPE, NOTE_RULES } from "./cae-scope.js"
import { RULES as PERSONNEL, personnelTasks } from "./personnel.js"
import { RULES as MANAGEMENT, managementTasks } from "./management.js"
import { CAME_CHART, organizationTasks } from "./came-chart.js"
import { RULES as SEMANTIC, semanticTasks } from "./semantic.js"
import { RULES as FACILITIES, facilityTasks } from "./facilities.js"

import { RULES as RETENTION, retentionTasks } from "./retention.js"
import { REVIEW_SUPERVISOR, reviewSupervisor } from "./review-supervisor.js"
import { SIGNATURES, statements } from "./signatures.js"
import { COMMITMENT } from "./commitment.js"
import { PERMIT_REGISTER, permitRegister } from "./permit-register.js"
import { REVIEW_SUBCONTRACT, reviewSubcontract } from "./review-subcontract.js"
import { MAINTENANCE_EXCEPTIONS, maintenanceExceptions } from "./maintenance-exceptions.js"
import { FIRST_REVIEW, firstReview } from "./first-review.js"
import { CAE_PROGRAM, caeProgram } from "./cae-program.js"
import { SCOPE_RIGHTS, scopeRights } from "./scope-rights.js"
import { PLANNING, maintenancePlanning } from "./maintenance-planning.js"
import { CAE_COVERAGE, caeCoverage } from "./cae-procedural-coverage.js"
import { ACCESS_CONTROL, aircraftAccess } from "./aircraft-access.js"
import { OUTCOME, reviewOutcome } from "./review-outcome.js"
import { AUTHORIZATION, caeAuthorization } from "./cae-authorization.js"
import { OBLIGATIONS, caeObligations } from "./cae-obligations.js"
import { EVALUATION_RIGHTS, evaluationRights } from "./evaluation-rights.js"
import { CAE_CHANGES, caeChanges } from "./cae-changes.js"
import { ARC_ISSUER, arcIssuer } from "./arc-issuer.js"
import { EVALUATION, evaluation } from "./evaluation.js"
import { PERMIT_EXCEPTION, permitException } from "./permit-exception.js"
import { PERMITS, permits } from "./permits.js"
import { FINDING_LEVEL, findingLevel } from "./finding-level.js"
import { CAE_CONDITIONS, caeConditions } from "./cae-conditions.js"
import { CAE_PROCEDURES, caeProcedures } from "./cae-procedures.js"
import { RULES as REPORTING, reportingTasks } from "./reporting.js"
import { RULES as ARC, arcTasks } from "./arc-extension.js"
import { CAE_RETENTION, caeRetention } from "./cae-retention.js"
import { PROGRAM_DUTIES, programDuties } from "./program-duties.js"
import { REVIEW_DUTIES, reviewDuties } from "./review-duties.js"
import { NATIONAL_DUTIES, nationalDuties } from "./national-duties.js"
import { ARC_VALIDITY, arcValidity } from "./arc-validity.js"
import { RULES as DEADLINES, deadlineTasks } from "./arc-deadlines.js"
import {
  RULES as REQUIRED,
  STATEMENTS,
  localProofs,
  statementQuestions,
  requirementTasks,
} from "./required-content.js"
import { RULES as OBJECTS, assignmentTasks } from "./object-assignment.js"
import { RULES as OPERATING, operatingChecks } from "./operating-limits.js"

// Register each planner with the rules it produces. Order also determines the
// priority of local passages passed to the comparison methods.
function single(group, code, check) {
  return [{ [code]: group[code] }, (input, basis, { ask }) => check(input, basis, code, ask)]
}
function individual(group, check) {
  return Object.keys(group).map((code) => single(group, code, check))
}

const { describeCaoApproval, ...programs } = CAE_PROGRAM
const { checkSinglePlannerLimits, ...scope } = SCOPE_RIGHTS
const methods = [
  [{ ...CAE_SCOPE, ...NOTE_RULES }, (input) => input.view.scopeTasks],
  single(CAE_CHANGES, "verifyChangeControl", caeChanges),
  [MAINTENANCE_EXCEPTIONS, maintenanceExceptions],
  [{ describeCaoApproval }, (input, basis) => caeProgram(input, basis, true)],
  ...individual(EVALUATION, evaluation),
  [{ ...COMMITMENT, verifySignature: SIGNATURES.verifySignature }, statements],
  single(PERMIT_REGISTER, "listPermitIssuers", permitRegister),
  single(PERMITS, "issuePermits", permits),
  [CAE_PROCEDURES, caeProcedures],
  [PERSONNEL, personnelTasks],
  [MANAGEMENT, managementTasks],
  [CAME_CHART, organizationTasks],
  [FACILITIES, facilityTasks],
  ...individual(SEMANTIC, (input, basis, rule) => semanticTasks(input, rule, basis)),
  ...individual(AUTHORIZATION, caeAuthorization),
  ...individual(OBLIGATIONS, caeObligations),
  [OBJECTS, (input, basis, { assigned }) => assigned],
  [ACCESS_CONTROL, aircraftAccess],
  [CAE_COVERAGE, caeCoverage],
  single(PLANNING, "extendWorkScope", maintenancePlanning),
  [scope, (input, basis, { assigned }) => scopeRights(input, basis, { assigned })],
  [ARC, arcTasks],
  [ARC_ISSUER, arcIssuer],
  single(CAE_CHANGES, "notifyBeforeChange", caeChanges),
  [FIRST_REVIEW, firstReview],
  [programs, (input, basis) => caeProgram(input, basis, false)],
  single(PLANNING, "checkSinglePlannerAircraft", maintenancePlanning),
  ...individual(OUTCOME, reviewOutcome),
  [EVALUATION_RIGHTS, evaluationRights],
  [REVIEW_SUBCONTRACT, reviewSubcontract],
  [PERMIT_EXCEPTION, permitException],
  [FINDING_LEVEL, findingLevel],
  single(PERMITS, "checkPermitRights", permits),
  [CAE_CONDITIONS, caeConditions],
  [
    { checkSinglePlannerLimits },
    (input, basis, { operating }) => scopeRights(input, basis, { plannerFacts: operating.plannerFacts }),
  ],
  [RETENTION, (input, basis, { retention }) => retentionTasks(input, retention)],
  [CAE_RETENTION, caeRetention],
  [PROGRAM_DUTIES, programDuties],
  [REVIEW_DUTIES, reviewDuties],
  [NATIONAL_DUTIES, nationalDuties],
  [ARC_VALIDITY, arcValidity],
  [DEADLINES, (input, basis, { deadlines }) => deadlineTasks(input, basis, deadlines)],
  [OPERATING, (input, basis, { operating }) => operating.notices],
  [REPORTING, reportingTasks],
  [REVIEW_SUPERVISOR, reviewSupervisor],
]

export const CAE_RULES = Object.assign({}, ...methods.map(([rules]) => rules), REQUIRED, STATEMENTS)

export function caeTasks(input, rules, settings) {
  const { regulations, requirements, assignmentLimits, operatingLimits, retention, deadlines } = settings
  const { ask, resolve } = statementQuestions(input, regulations)
  const requested = new Set(rules)
  let assigned, operating
  const shared = {
    ask(rule, ...args) {
      if (requested.has(rule)) ask(rule, ...args)
    },
    retention,
    deadlines,
    get assigned() {
      return (assigned ??= assignmentTasks(input, assignmentLimits))
    },
    get operating() {
      return (operating ??= operatingChecks(input, operatingLimits))
    },
  }
  const comparisons = rules.filter((code) => REQUIRED[code] || STATEMENTS[code])
  const selected = new Set(requested)
  const tasks = []
  // Only procedures mapped to the same question can contribute local evidence.
  if (comparisons.length)
    for (const { id, rule } of requirements) {
      if (!comparisons.includes(rule)) continue
      const { primary, extra = [] } = settings.links[id]
      if (primary) selected.add(primary)
      for (const producer of extra) selected.add(producer)
    }
  for (const [group, run] of methods)
    if (Object.keys(group).some((code) => selected.has(code))) tasks.push(...run(input, regulations, shared))
  if (comparisons.length) {
    const search = { ...input, proofs: localProofs(tasks) }
    for (const code of comparisons) tasks.push(...requirementTasks(search, code, requirements))
  }
  // Evidence from related procedures stays local to the comparison.
  return resolve(tasks.filter((task) => requested.has(task.rule)))
}
