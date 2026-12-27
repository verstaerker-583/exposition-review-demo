import { consensus, evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const WORK_RECORDS = {
  K25: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Arbeitsnachweise",
    question: "Erfasst die Dokumentation alle Einzelheiten der ausgeführten Arbeiten?",
    explanation:
      "Vollständige Arbeitsberichte von bloßen Zusammenfassungen und Freigaben unterscheiden. Aufbewahrungsfrist und tatsächliche Vollständigkeit einzelner Akten bleiben gesondert.",
  },
}

const direct =
  /^(?:(?:Die CAMO|Die Organisation|Das Archivteam|Die technische Leitung|Das Büro) (?:erfasst|dokumentiert|archiviert) |The (?:CAMO|operator|organisation|records office|maintenance planner) (?:records|retains|archives) )(.+)$/i
const detailed =
  /^(?:alle Einzelheiten der (?:ausgeführten|durchgeführten) Arbeiten|(?:alle|sämtliche) Arbeitsdetails samt Belegen|all details of (?:the )?work (?:performed|carried out)|all work orders and work reports)$/i
const limited =
  /^(?:nur (?:die Zusammenfassung|den Abschluss) der (?:ausgeführten|durchgeführten) Arbeiten|ausschließlich die Freigabe ohne Arbeitsdetails|only (?:a summary of the work performed|the release without work details|the completion date of the work carried out))$/i
function detail(sentence) {
  const object = direct.exec(sentence)?.[1]
  if (object) {
    if (detailed.test(object)) return "clear"
    if (limited.test(object)) return "finding"
  }
  if (/\b(?:nicht|ohne|nur|not|except|unless|only)\b/i.test(sentence)) return
  if (
    /^\p{Lu}\p{Ll}+ files all work details, orders, releases,/u.test(sentence) ||
    /^\p{Lu}\p{Ll}+ erfasst .+ und alle Arbeitsdetails samt Belegen$/u.test(sentence) ||
    /^The records contain documentation about .+ as well as all maintenance performed including components replaced, modifications performed, repairs performed and documentation of any scheduled and unscheduled maintenance performed$/i.test(
      sentence,
    )
  )
    return "clear"
}

export function workRecords({ document, lines }, regulations) {
  const term = "workRecords",
    rule = "K25"
  const req = regulations.requirements[term]
  if (!/^Alle Einzelheiten der durchgeführten Arbeiten aufzeichnen\.$/.test(req?.text)) return []
  const facts = []
  for (const [i, line] of lines.entries()) {
    if (obsoleteChart(line.title) || /:note\d+$/.test(line.id)) continue
    if (/^All work orders and work reports\.$/i.test(line.text)) {
      const start = lines.findLast((p, j) => j < i && p.section === line.section && p.text === line.context)
      if (
        start &&
        !/\b(?:not|except|unless|never)\b/i.test(start.text) &&
        /shall retain and make available information on any work performed and any scheduled maintenance including:$/i.test(
          start.text,
        )
      )
        facts.push({ status: "clear", sources: [line, start] })
    } else if (!line.context) {
      for (const sentence of line.text.split(/\.\s+|\.$/)) {
        const status = detail(sentence)
        if (status) facts.push({ status, sources: [line] })
      }
    }
  }
  if (!facts.length) return []
  const status = consensus(facts)
  const sources = [...new Set(facts.flatMap((f) => f.sources))]
  const reason =
    req.text +
    " " +
    {
      clear: "Die beschriebenen Nachweise umfassen die Arbeitsdetails.",
      finding: "Die Dokumentation ist ausdrücklich auf einen Teil der Arbeitsangaben beschränkt.",
      open: "Die Angaben zum Dokumentationsumfang widersprechen sich.",
    }[status]
  return [evidenceTask(document.id, term, { rule, status, reason, sources })]
}
