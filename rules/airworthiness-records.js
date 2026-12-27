import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const AIRWORTHINESS_RECORDS = {
  K63: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Umfang der Lufttüchtigkeitsakten",
    question: "Umfasst die Aufbewahrung die einschlägigen Lufttüchtigkeits- und Bordbuchaufzeichnungen?",
    explanation:
      "Aufzeichnungsgrundlage mit dem verwendeten Bordbuchsystem abgleichen. Aufbewahrungsfristen getrennt prüfen.",
  },
}
const term = "airworthinessRecords"
function scope(lines, logs, military) {
  const standard = lines.filter((l) =>
    /(?:technische Bordbuch nach .* ist anzuwenden|technical log under .* is mandatory)/i.test(l.text),
  )
  const light = lines.filter((l) => /gesamte Umfang unterliegt Teil-ML|Only Part-ML applies/i.test(l.text))
  for (const task of logs) {
    if (task.verdict !== "clear") continue
    for (const l of task.assessment.sources) {
      if (/Teil-ML gilt|Part-ML excludes/i.test(l.text)) light.push(l)
      else if (l.text.includes("M.A.306")) standard.push(l)
    }
  }
  if (standard.length && light.length) return
  if (light.length && !military) return { sources: light, law: "ML.A.305" }
  const prefix = military ? "DEMAR " : ""
  if (
    standard.length &&
    standard.every(
      (l) => l.text.includes(prefix + "M.A.306") && military === l.text.includes("DEMAR M.A.306"),
    )
  )
    return { sources: standard, law: prefix + "M.A.305", log: prefix + "M.A.306" }
}
function archive(line, lines) {
  const s = line.text
  if (/verwirft alle Lufttüchtigkeitsaufzeichnungen|discards all continuing airworthiness records/i.test(s))
    return { status: "finding", sources: [line] }
  if (
    /bewahrt alle Lufttüchtigkeitsaufzeichnungen .* auf\.|retains all continuing airworthiness records/i.test(
      s,
    )
  )
    return { status: "clear", sources: [line] }
  if (
    /files all work details.*releases.*component history.*hours.*directive and programme status.*modifications.*repairs.*deferred work.*Keep detailed maintenance records/i.test(
      s,
    )
  )
    return { status: "clear", sources: [line] }
  if (
    !/führt Bordbuch.*Komponentenblätter.*Gesamtzeiten.*Freigaben.*Änderungen.*Reparaturen.*Anweisungsstand.*offene Arbeiten/i.test(
      s,
    )
  )
    return
  const kept = lines.find(
    (l) => l.section === line.section && /bewahrt die gesamte technische Historie .* auf\./i.test(l.text),
  )
  if (kept) return { status: "clear", sources: [line, kept] }
}
function retention(s) {
  if (
    /Bordbuchaufzeichnungen nach .* werden nicht aufbewahrt|Technical log records under .* are not retained/i.test(
      s,
    )
  )
    return "finding"
  if (/Bordbuchaufzeichnungen nach .* werden aufbewahrt|Technical log records under .* are retained/i.test(s))
    return "clear"
}
export function airworthinessRecords(input, regulations, logs) {
  const lines = activeProcedure(input),
    basis = scope(lines, logs, regulations.regime === "DEMAR")
  if (!basis) return []
  const facts = []
  for (const l of lines) {
    if (!l.text.includes(basis.law)) continue
    const record = archive(l, lines)
    if (!record) continue
    const ledger = basis.log
      ? lines.filter((p) => p.section === l.section && p.text.includes(basis.log) && retention(p.text))
      : []
    if (basis.log && !ledger.length && record.status === "clear") continue
    const decisions = new Set(ledger.map((p) => retention(p.text)))
    const status = decisions.size > 1 ? "open" : decisions.has("finding") ? "finding" : record.status
    facts.push({ term, status, sources: [...record.sources, ...ledger, ...basis.sources] })
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "K63",
      terms: [term],
      applies: (req) =>
        req.text.includes(basis.law) &&
        (!basis.log || req.text.includes(basis.log)) &&
        req.text.includes("aufbewahren"),
      messages: {
        clear: "Die Aufbewahrung umfasst die einschlägigen Unterlagen.",
        finding: "Benötigte Aufzeichnungen werden ausdrücklich verworfen.",
        open: "Die Angaben zur Aufbewahrung widersprechen sich.",
      },
    },
  ])
}
