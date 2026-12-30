import { evidenceTasks } from "./evidence-tasks.js"
import { activeProcedure } from "./change-evidence.js"

export const REVIEW_RETENTION = {
  listReviewRecords: { title: "Unterlagen zur Lufttüchtigkeitsprüfung", version: 1, mode: "local" },
}
const term = "reviewRetention"
function retentionScope({ requires, text, when }, military) {
  if (!requires.includes("retentionRequirement") || !/Empfehlung/i.test(text)) return false
  if (!military) {
    const alternatives = requires.find((need) => need.anyOf)?.anyOf
    return (
      requires.length === 3 &&
      requires.includes("reviewReport") &&
      alternatives?.length === 2 &&
      alternatives.includes("certificateCopy") &&
      alternatives.includes("recommendationCopy")
    )
  }
  const copy = (event, name) =>
    requires.some((need) => need.if === event && need.then.length === 1 && need.then[0] === name)
  return (
    when?.includes("CAMO.A.125(e)") &&
    requires.length === 5 &&
    requires.includes("supportingDocuments") &&
    copy("certificateIssued", "certificateCopy") &&
    copy("certificateExtended", "extensionCopy") &&
    copy("recommendationIssued", "recommendationCopy")
  )
}
function list(line, lines) {
  if (
    !/^Copy of the ARC\b/i.test(line.text) ||
    !/^The content for each review shall be at least:/i.test(line.context)
  )
    return
  const items = lines.filter(
    (l) =>
      l.section === line.section &&
      l.context === line.context &&
      l.id.slice(0, l.id.lastIndexOf(":")) === line.id.slice(0, line.id.lastIndexOf(":")),
  )
  const sources = [
    /^Compliance Certificate of record review/i,
    /^Compliance Certificate of the physical survey/i,
    /^Recommendation for the issue of an ARC/i,
    /^Copy of the e-mail where the recommendation/i,
  ].map((pattern) => items.find((l) => pattern.test(l.text)))
  if (sources.every(Boolean)) return sources
}
function copies(text, military) {
  const record =
    /^(?:Die CAMO|Die Leitung|Das Archiv|Der PCA|The CAMO|The PCA|Our records office|The records manager) (?:archiviert|speichert|archives|retains) (.+)\.$/i.exec(
      text,
    )?.[1]
  if (!record) return
  const expected = military
    ? /^(?:Kopien aller erteilten und verlängerten MARC und Empfehlungen, (?:einschließlich aller Belegunterlagen|jedoch ohne alle Belegunterlagen)|a copy of each issued and extended MARC and each recommendation(?:, together with| without) all supporting documents)$/i
    : /^(?:Kopien aller ausgestellten ARC und Empfehlungen, (?:einschließlich des Prüfberichts|jedoch ohne den Prüfbericht)|a copy of each ARC and recommendation issued(?:, together with| without) the airworthiness review report)$/i
  if (expected.test(record)) return /\bohne|without\b/i.test(record) ? "finding" : "clear"
}
function civil(line, active, add) {
  if (
    /^[^.!?]*\bCAMO retains a copy of each airworthiness review certificate and recommendation issued, together with all supporting documents\.$/i.test(
      line.text,
    )
  )
    add("clear")
  if (
    /^[^.!?]*\bCAMO retains a copy of each airworthiness review certificate issued, together with all supporting documents\.$/i.test(
      line.text,
    )
  ) {
    const exclusion = active.find((l) =>
      /No (?:ARC extensions or )?recommendations are issued|(?:do not|does not) issue recommendations/i.test(
        l.text,
      ),
    )
    if (exclusion) add("clear", exclusion)
  }
  if (
    /bewahrt die gesamte technische Historie einschließlich ARC-Kopien und Prüfberichten .+ auf\./.test(
      line.text,
    )
  ) {
    const scope = active.find((l) =>
      /stellt .+ selbst das ARC .+ aus\. Empfehlungen .+ entfallen\./.test(l.text),
    )
    if (scope) add("clear", scope)
  }
}
export function reviewRetention(input, regulations) {
  const military = regulations.regime === "DEMAR"
  const active = activeProcedure(input)
  const right =
    military &&
    active.find((l) =>
      /(?:nutzt das Vorrecht nach|stellt .+ selbst das MARC nach) DEMAR CAMO\.A\.125\(e\)/.test(l.text),
    )
  if (military && !right) return []
  const facts = []
  for (const line of active) {
    const add = (status, ...support) => facts.push({ term, status, sources: [line, ...support] })
    const verdict = copies(line.text, military)
    if (verdict) add(verdict, ...(right ? [right] : []))
    if (!military) civil(line, active, add)
    else if (
      /archiviert Kopien aller erteilten MARC mit allen Belegunterlagen einschließlich Prüfbericht\./.test(
        line.text,
      ) &&
      /Wir erteilen keine Empfehlungen und nehmen keine Verlängerungen vor\./.test(right.text)
    )
      add("clear", right)
  }
  if (!military)
    for (const line of input.lines) {
      const sources = list(line, input.lines)
      if (sources && active.some((l) => l.section === line.section))
        facts.push({ term, status: "clear", sources: [line, ...sources] })
    }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "listReviewRecords",
      terms: [term],
      applies: (req) => retentionScope(req, military),
      messages: {
        clear: "Die Prüfakte umfasst Kopien und zugehörige Nachweise für den belegten Umfang.",
        finding: "Das Verfahren schließt vorgeschriebene Prüfunterlagen ausdrücklich aus.",
        open: "Die Angaben zum Inhalt der Prüfakte widersprechen einander.",
      },
    },
  ])
}
