import { consensus, evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

// The browser also receives raw mappings without a compiled primary rule.
// Check the scope against the private compliance matrix in tests.
export const dutyScope = {
  CAE: {
    K88: [
      "ampCopy",
      "ampDevelopment",
      "ampApprovalM",
      "ampApprovalML",
      "ampSignatureML",
      "ampDeviationRecordsML",
    ],
    K89: ["maintenanceCoordination", "managementSubcontract", "modificationRepairData"],
    K90: ["reviewSupport", "reviewTiming"],
    K91: ["reviewQualifications", "reviewQualificationSubstitution", "reviewFormalTraining"],
    K93: [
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
    K88: ["ampCopy", "ampMonitoring"],
    K89: ["maintenanceCoordination", "modificationRepairData"],
    K90: ["arcRecommendation", "arcSigner", "reviewSupport", "reviewTiming"],
    K91: ["reviewQualifications", "staffQualification"],
    K92: ["alternativeSubmission", "changeImplementation", "occurrenceFollowUp"],
  },
  "CAME-DEMAR": {
    K88: ["ampCopy", "ampReliabilityM"],
    K89: ["modificationRepairData"],
    K91: ["staffQualification"],
    K92: ["alternativeSubmission", "changeImplementation"],
  },
}

const historical =
  /\b(?:Änderungshistorie|Glossar|Entwurf|früher|vormals|Beispiel|example|historical(?! (?:[A-Z]+ )?approval route)|previously|formerly|draft|superseded|obsolete(?! copies)|glossary)\b/i

export function procedureTasks(input, basis, checks) {
  const key = basis.subject === "CAME" ? "CAME-" + basis.regime : basis.subject
  const scope = dutyScope[key]
  const superseded = input.view?.superseded
  const lines = input.lines.filter(
    (line) =>
      !/:note\d+$/.test(line.id) &&
      !obsoleteChart(line.title) &&
      !historical.test(line.title + " " + line.text) &&
      !/Änderungsverzeichnis|Revision history/i.test(line.title) &&
      !superseded?.procedures.has(line.section) &&
      !superseded?.staffing.has(line.section),
  )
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
      (rule === "K89" || term === "reviewTiming" || rule === "K91" || rule === "K93") &&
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
