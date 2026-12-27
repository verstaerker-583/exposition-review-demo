import { evidenceTasks } from "./evidence-tasks.js"
import { validName, obsoleteChart } from "./management.js"
import { matchingAuthorizations } from "./permit-register.js"

export const REVIEW_REGISTER = {
  V32: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Verzeichnis des Prüfpersonals",
    question: "Ist das zugewiesene Prüfpersonal im Berechtigungsverzeichnis aufgeführt?",
    explanation:
      "Für Ausstellung und Empfehlungen das Verzeichnis prüfen. Eine reine Verlängerung genügt nicht.",
  },
  K53: {
    version: 1,
    mode: "local",
    aspect: "roles",
    name: "Zuweisung an Prüfpersonal",
    question: "Stimmt der Auftrag mit der persönlichen ARS-Berechtigung überein?",
    explanation:
      "Nur identische Personen, Muster und Zeiträume vergleichen. Gemeinsame ARS-Berechtigungen genügen.",
  },
}
export const reviewAssignments = ["reviewAssignment", "recommendationAssignment"]
const [issue, recommend] = reviewAssignments,
  list = "reviewList"
function assignment(line, military) {
  const de = line.text.match(/^(.+?) übernimmt (\d{4}) für (.+?) die (Empfehlungen|Ausstellung des M?ARC)\.$/)
  const en = line.text.match(/^(.+?) is assigned to (recommendations|M?ARC issue) for (.+?) in (\d{4})\.$/)
  const name = de?.[1] ?? en?.[1]
  if (!name || !validName(name)) return
  const job = de?.[4] ?? en[2]
  const term = /recommendations|Empfehlungen/.test(job) ? recommend : issue
  if (term === issue && military !== job.includes("MARC")) return
  return { name, line, term, year: de?.[2] ?? en[4], type: de?.[3] ?? en[3] }
}
function register(line) {
  if (!/ARS-Berechtigung|ARS authorisation/.test(line.context)) return
  const keys = line.context.split(" | "),
    values = line.text.split(" | ")
  if (keys.length !== values.length || new Set(keys).size !== keys.length) return
  const read = (re) => values[keys.findIndex((k) => re.test(k))]
  const name = read(/^(?:Prüfpersonal|Reviewer|Airworthiness Review Staff)$/)
  const year = read(/^(?:Jahr|Year)$/)
  const type = read(/^(?:Muster|Aircraft type)$/i)
  const status = read(/^(?:ARS-Berechtigung|ARS authorisation)$/)
  if (
    !name ||
    !validName(name) ||
    !year ||
    !type ||
    !/^(berechtigt|authorised|gesperrt|suspended)$/.test(status)
  )
    return
  return { line, name, year, type, allowed: /^(berechtigt|authorised)$/.test(status) }
}
function entries(active, people) {
  const records = active.map(register).filter(Boolean)
  const missing = active.find((l) =>
    /^(Wir führen keine Liste der Lufttüchtigkeitsprüfer|We keep no register of airworthiness review staff)\./.test(
      l.text,
    ),
  )
  const facts = []
  for (const person of people) {
    if (missing) facts.push({ term: list, status: "finding", sources: [missing, person.line] })
    for (const row of matchingAuthorizations(records, person)) {
      facts.push(
        { term: list, status: "clear", sources: [row.line, person.line] },
        { term: person.term, status: row.allowed ? "clear" : "finding", sources: [person.line, row.line] },
      )
    }
  }
  return facts
}
export function reviewRegister(input, regulations) {
  const active = input.lines.filter(
    (l) => !obsoleteChart(l.title) && !input.view.superseded.procedures.has(l.section),
  )
  const people = active.map((l) => assignment(l, regulations.regime === "DEMAR")).filter(Boolean)
  const facts = entries(active, people)
  const denial = active.find((l) =>
    /Empfehlungen nach M\.A\.901 entfallen|Wir erteilen keine Empfehlungen|No recommendations or separate issuer retention period apply/i.test(
      l.text,
    ),
  )
  const excluded = denial && !people.some((p) => p.term === recommend)
  if (denial) facts.push({ term: recommend, status: excluded ? "clear" : "open", sources: [denial] })
  const tasks = evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V32",
      terms: [list],
      applies: (r) => r.text.includes("CAMO.A.305(e) auflisten"),
      messages: {
        clear: "Zugewiesenes Personal ist aufgelistet.",
        finding: "Die Organisation schließt die Listenführung trotz Zuweisung aus.",
        open: "Die Angaben zur Liste widersprechen sich.",
      },
    },
    {
      rule: "K53",
      terms: reviewAssignments,
      applies: (r, t) =>
        r.text.includes("CAMO.A.300(a)(8)") &&
        r.when.includes("CAMO.A.125(e)(" + (t === issue ? 1 : 2) + ")"),
      messages: {
        clear: "Die Liste bestätigt die Zuweisung.",
        finding: "Für dasselbe Jahr und Muster ist die zugewiesene Person gesperrt.",
        open: "Liste und Verfahren sind nicht eindeutig.",
      },
    },
  ])
  if (excluded)
    for (const task of tasks)
      if (task.term === recommend)
        task.assessment.reason = "Nicht anwendbar · Empfehlungen sind ausgeschlossen."
  return tasks
}
