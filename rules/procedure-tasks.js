import { consensus, evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

// The browser also receives raw mappings without a compiled primary rule.
// Check the scope against the private compliance matrix in tests.
export const dutyScope = {
  CAE: {
    checkProgramDuties: [
      "ampCopy",
      "ampDevelopment",
      "ampApprovalM",
      "ampApprovalML",
      "ampSignatureML",
      "ampDeviationRecordsML",
    ],
    coordinateMaintenance: ["maintenanceCoordination", "managementSubcontract", "modificationRepairData"],
    checkReviewProcedure: ["reviewSupport", "reviewTiming"],
    checkReviewQualifications: [
      "reviewQualifications",
      "reviewQualificationSubstitution",
      "reviewFormalTraining",
    ],
    checkNationalProcedures: [
      "deApprovalLimits",
      "deApprovalScope",
      "deCertificates",
      "deMaintenanceProgram",
      "deMaintenanceProgramOrigin",
      "deSportAircraftCertificate",
      "deSportAircraftDataSheet",
      "deSportAircraftReview",
    ],
  },
  "CAME-EASA": {
    checkProgramDuties: ["ampCopy", "ampMonitoring"],
    coordinateMaintenance: ["maintenanceCoordination", "modificationRepairData"],
    checkReviewProcedure: ["arcRecommendation", "arcSigner", "reviewSupport", "reviewTiming"],
    checkReviewQualifications: ["reviewQualifications", "staffQualification"],
    checkSubmissionDuties: ["alternativeSubmission", "changeImplementation", "occurrenceFollowUp"],
  },
  "CAME-DEMAR": {
    checkProgramDuties: ["ampCopy", "ampReliabilityM"],
    coordinateMaintenance: ["modificationRepairData"],
    checkReviewQualifications: ["staffQualification"],
    checkSubmissionDuties: ["alternativeSubmission", "changeImplementation"],
  },
}

export const historical =
  /\b(?:Änderungshistorie|Glossar|Entwurf|früher|vormals|Beispiel|example|historical(?! (?:[A-Z]+ )?approval route)|previously|formerly|draft|superseded|obsolete(?! copies)|glossary)\b/i

export function procedureLines(input, excludeTitle = obsoleteChart) {
  const superseded = input.view?.superseded
  return input.lines.filter(
    (line) =>
      !/:note\d+$/.test(line.id) &&
      !excludeTitle(line.title) &&
      !historical.test(line.title + " " + line.text) &&
      !/Änderungsverzeichnis|Revision history/i.test(line.title) &&
      !superseded?.procedures.has(line.section) &&
      !superseded?.staffing.has(line.section),
  )
}

export function procedureTasks(input, basis, checks) {
  const key = basis.subject === "CAME" ? "CAME-" + basis.regime : basis.subject
  const scope = dutyScope[key]
  const lines = procedureLines(input)
  const active = { ...input, lines }
  const tasks = []
  for (const [term, [rule, classify]] of Object.entries(checks)) {
    if (!scope?.[rule]?.includes(term) || !basis.requirements[term]) continue
    const rows = []
    for (const [i, line] of lines.entries()) {
      const row = classify(line, basis, active, i)
      if (row) rows.push({ sources: [line], ...row })
    }
    if (!rows.length) continue
    // A general statement in another chapter cannot cancel an explicit conflict.
    const conflict =
      key === "CAE" &&
      (rule === "coordinateMaintenance" ||
        term === "reviewTiming" ||
        rule === "checkReviewQualifications" ||
        rule === "checkNationalProcedures") &&
      rows.find((r) => r.status === "finding")
    const status = conflict ? "finding" : consensus(rows)
    const sources = [...new Set(rows.flatMap((r) => r.sources))]
    const reason = conflict
      ? conflict.reason
      : rows.every((r) => r.status === status)
        ? [...new Set(rows.map((r) => r.reason))].join(" ")
        : "Die Angaben zur Prüffrage sind nicht eindeutig oder widersprechen sich."
    tasks.push(evidenceTask(input.document.id, term, { rule, status, reason, sources }))
  }
  return tasks
}
