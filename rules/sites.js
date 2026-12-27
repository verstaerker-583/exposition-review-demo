import { facilityTasks, register, place } from "./facilities.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const SITES = {
  V29: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Einrichtungen und Standorte im CAME",
    question: "Sind Einrichtungen beschrieben und ihren Standorten zugeordnet?",
    explanation:
      "Vollständige Verzeichnisse, Standortangaben und räumlich zusammenhängende Einrichtungen prüfen. Vorlagen und unaufgelöste Verweise offenlassen.",
  },
}
export const siteTerms = ["facilities", "location"]
function prose(line, add) {
  const t = line.text
  const m = /^(?:Standort|Site) [\p{L}\d -]+ [–-] (.+)[.]$/iu.exec(t)
  if (m) {
    const value = m[1]
    if (/^(?:Beschreibung fehlt|description missing)$/i.test(value)) add("facilities", line, "finding")
    if (/^(?:Adresse fehlt|address missing)$/i.test(value)) add("location", line, "finding")
    if (/^(?:Büro mit |office with )/i.test(value)) add("facilities", line, "clear")
    const address = /^(?:Anschrift|Address): (.+)/i.exec(value)
    if (address && place(address[1])) add("location", line, "clear")
  }
  if (/einziger Standort .+Büro mit .+am selben Platz .+Hangar/i.test(t) && place(t)) {
    add("facilities", line, "clear")
    add("location", line, "clear")
  }
}
export function sites(input, regulations, prior = facilityTasks(input, regulations)) {
  const active = input.lines.filter(
    (l) => !input.view.superseded.procedures.has(l.section) && !obsoleteChart(l.title),
  )
  const facts = []
  function add(term, line, status, support = []) {
    facts.push({ term, status, sources: [line, ...support] })
  }
  for (const t of prior) {
    const sources = t.assessment?.sources
    if (sources?.every((l) => active.includes(l))) facts.push({ term: t.term, status: t.verdict, sources })
  }
  const other = active.filter((l) => !/^0\.2(?:\.|$)/.test(l.section))
  register({ ...input, lines: active }, other, add, true, true)
  for (const line of active) if (!line.context) prose(line, add)
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V29",
      terms: siteTerms,
      applies: (r, t) =>
        t === "facilities"
          ? /Einrichtungen allgemein beschreiben/.test(r.text)
          : /Standort je Einrichtung nennen/.test(r.text),
      messages: {
        clear: "Die Einrichtung ist der Angabe zugeordnet.",
        finding:
          "Der Eintrag weist die Angabe ausdrücklich als fehlend aus oder lässt das Feld im vollständigen Verzeichnis leer.",
        open: "Die Zuordnung ist unvollständig oder widersprüchlich.",
      },
    },
  ])
}
