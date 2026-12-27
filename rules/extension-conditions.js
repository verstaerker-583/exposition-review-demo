import { evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const EXTENSION_CONDITIONS = {
  K26: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Lufttüchtigkeit bei ARC-Verlängerung",
    question:
      "Ist die Verlängerung bei nachgewiesener Luftuntüchtigkeit oder begründeten Zweifeln ausgeschlossen?",
    explanation:
      "Explizite Erlaubnisse und Verbote je angesprochenem Ausschlussgrund prüfen. Keine Aussagen zur Erstausstellung ableiten.",
  },
  K27: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Kopie nach MARC-Verlängerung",
    question: "Wird eine Kopie jeder einschlägigen verlängerten MARC aufbewahrt?",
    explanation:
      "Nur Verlängerungen von MARC des LufABw oder einer anderen CAMO erfassen. Erstausstellung und Dauer der Aufbewahrung bleiben gesondert.",
  },
}
const english =
  /^(?:An airworthiness review certificate|An ARC|The ARC) (shall not|cannot|may|can) be extended if (?:there is (?:evidence or )?reason to believe|the organisation is aware or has reason to believe) that the aircraft is (?:unairworthy|not airworthy)$/i
const german =
  /^(?:(?:Ein|Das) ARC|Die Bescheinigung über die Prüfung der Lufttüchtigkeit) (?:darf|kann) bei (?:(?:Nachweisen oder )?begründeten Zweifeln an der Lufttüchtigkeit|nachgewiesener Luftuntüchtigkeit) (nicht )?verlängert werden$/i
function airworthiness(text) {
  const en = english.exec(text)
  if (en) return /not/i.test(en[1]) ? "clear" : "finding"
  const de = german.exec(text)
  if (de) return de[1] ? "clear" : "finding"
}
function retention(text) {
  const match =
    /^(?:Die CAMO|Die Organisation|Das Archivteam|Die technische Leitung|Das Büro) (?:archiviert|speichert) (keine|eine) Kopie jeder verlängerten MARC (?:des LufABw|einer anderen CAMO)$/i.exec(
      text,
    ) ??
    /^The (?:CAMO|operator|organisation|records office|maintenance planner) (?:retains|archives) (no|a) copy of each extended MARC issued by (?:the LufABw|another CAMO)$/i.exec(
      text,
    )
  if (match) return /keine|no/i.test(match[1]) ? "finding" : "clear"
}
function applicable(req, military) {
  if (!req) return false
  if (!military)
    return (
      req.when.includes("ARC-Verlängerung") &&
      /Nachweise oder Gründe .+ schließen eine Verlängerung aus/.test(req.text)
    )
  const clause = req.when.match(/DEMAR CAMO\.A\.\d+\([a-z]\)\(\d+\)/)?.[0]
  return (
    clause &&
    req.text.includes(clause) &&
    req.text.includes("Kopie jedes") &&
    req.text.includes("verlängerten MARC")
  )
}
function statements(lines, check) {
  const rows = []
  for (const line of lines) {
    if (
      line.context ||
      obsoleteChart(line.title) ||
      /:note\d+$/.test(line.id) ||
      !/extended|verlängert/i.test(line.text)
    )
      continue
    for (const sentence of line.text.split(/\.\s+|\.$/)) {
      const status = check(sentence)
      if (status) rows.push({ line, status })
    }
  }
  return rows
}
export function extensionConditions({ document, lines, view }, scope, regulations) {
  const military = regulations.regime === "DEMAR"
  const [rule, term, check] = military
    ? ["K27", "extensionRetention", retention]
    : ["K26", "arcAirworthiness", airworthiness]
  const req = regulations.requirements[term]
  if (!applicable(req, military)) return []
  const claims = scope.get("extensionStaff")
  const rows = statements(lines, check)
  const excluded = view.extensions.filter((c) => c.certificate === (military ? "MARC" : "ARC") && c.excluded)
  const inactive =
    claims?.status === "excluded" &&
    !rows.length &&
    (!military || excluded.every((c) => req.when.includes("DEMAR " + c.clause)))
  if (!inactive && !rows.length) return []
  const status = inactive
    ? "clear"
    : excluded.length || rows.some((r) => r.status !== rows[0].status)
      ? "open"
      : rows[0].status
  const sources = [...new Set([...rows, ...excluded].map((r) => r.line))]
  const reason = inactive
    ? "Nicht anwendbar · Das Handbuch schließt " +
      claims.certificate +
      "-Verlängerungen im geprüften Umfang aus."
    : req.text +
      " " +
      {
        clear: military
          ? "Das Verfahren verlangt die Kopie."
          : "Der genannte Grund schließt die Verlängerung aus.",
        finding: military
          ? "Das Verfahren schließt eine Kopie ausdrücklich aus."
          : "Das Verfahren lässt die Verlängerung trotzdem zu.",
        open: "Geltungsbereich oder Verfahrensaussagen widersprechen sich.",
      }[status]
  return [evidenceTask(document.id, term, { rule, status, reason, sources })]
}
