import { consensus, evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const RECORD_FORMAT = {
  K21: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Format der Aufzeichnungen",
    question: "Ist für die Aufzeichnungen ein Format festgelegt?",
    explanation:
      "Festgelegte Papier- und elektronische Formate von Angaben zu Inhalt, Datensicherung und Aufbewahrungsfrist trennen. Keine Vollständigkeit sämtlicher Aktenarten ableiten.",
  },
}
const omission =
  /^(?:(?:Die CAMO|Die Organisation|Das Archiv|Die Leitung) (?:legt kein Format für (?:die|alle|sämtliche) (?:Aufzeichnungen|Akten) fest|schreibt kein Format für (?:die|alle|sämtliche) (?:Aufzeichnungen|Akten) vor)|The (?:CAMO|organisation|company|records office) (?:does not (?:specify|prescribe) a|defines no) format for (?:all|the) (?:records|files))$/i
const specified = [
  /^(?:[\p{L}.-]+ ){1,5}keeps paper originals and a computer database$/u,
  /^(?:Die CAMO|Die Organisation|Das Archiv|Die Leitung) (?:archiviert|speichert) (?:die|alle|sämtliche) (?:Aufzeichnungen|Akten) (?:als PDF(?:\/A)?|in Papierform|in einer Datenbank)$/i,
  /^The (?:CAMO|organisation|company|records office) (?:keeps|stores|archives) (?:the|all) (?:records|files) (?:in paper form|as PDF(?:\/A)?|in a database|in hardcopy)$/i,
  /^Keeping continuing airworthiness records in a form acceptable to [^.;]+ means in paper form or on a computer database(?: or a combination of both methods)?$/i,
  /^All folders referred to in this section exist in hardcopy$/i,
]
function statements(line) {
  const found = []
  if (line.context || obsoleteChart(line.title)) return found
  for (const sentence of line.text.split(/\.\s+|\.$/)) {
    if (omission.test(sentence)) found.push("finding")
    else if (
      specified.some((r) => r.test(sentence)) ||
      (/\b(?:Akten|Personalakten|Auditakten)\b/i.test(line.text) &&
        /^Sie archivieren (?:datiert und versioniert )?als PDF(?:\/A)?(?: mit [^.;]+)?$/i.test(sentence)) ||
      (/\b(?:records|files)\b/i.test(line.text) &&
        /^Preserve dated paper originals and indexed read-only scans(?:, [^.;]+)?$/i.test(sentence))
    )
      found.push("clear")
  }
  return found
}

export function recordFormat({ document, lines }, regulations) {
  const term = "recordFormat",
    rule = "K21"
  const requirement = regulations.requirements[term]
  if (!requirement?.when.includes("Aufzeichnungsformat")) return []
  const entries = lines.flatMap((line) => statements(line).map((status) => ({ line, status })))
  if (!entries.length) return []
  const status = consensus(entries)
  const sources = [...new Set(entries.map((e) => e.line))]
  const reason =
    requirement.text +
    " " +
    {
      finding: "Die Organisation schließt eine Formatvorgabe ausdrücklich aus.",
      clear: "Mindestens ein Format ist ausdrücklich festgelegt.",
      open: "Formatvorgabe und Ausschluss stehen nebeneinander.",
    }[status]
  return [evidenceTask(document.id, term, { rule, status, reason, sources })]
}
