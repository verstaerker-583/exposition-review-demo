import { consensus, evidenceTask } from "./evidence-tasks.js"
export const STAFF_ADEQUACY = {
  K22: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Personalstärke und Qualifikation",
    question: "Berücksichtigt die Planung die erforderliche Personalstärke und Qualifikation?",
    explanation:
      "Personalbedarf und Qualifikation getrennt prüfen. Weder eine feste Mindestzahl noch die tatsächliche Besetzung oder Qualifikation ableiten.",
  },
}
export const staffTerms = ["staffNumbers", "staffPlanningMatch"]
const explicit = [
  /^(?:die erforderliche Personalstärke|die notwendige Personalstärke|die erforderliche Anzahl an Personen|the (?:required|necessary) headcount|the number of people required)$/i,
  /^(?:die (?:erforderliche|notwendige) Qualifikation|die Qualifikation des Personals|the (?:required|necessary) qualifications|staff qualifications)$/i,
]

function statement(text) {
  const de = text.match(
    /^(?:Die CAMO|Die Leitung|Die Organisation|Der Betrieb|Das Planungsteam) berücksichtigt bei der Personalplanung für (?:alle Aufgaben|sämtliche Tätigkeiten|die erwartete Arbeit|den gesamten Arbeitsumfang) (.+?)( nicht)?$/i,
  )
  const en = text.match(
    /^The (?:CAMO|organisation|operator|planning office|planning team) (considers|does not consider) (.+?) when planning staffing for (?:all duties|the expected work|all tasks|all approved activities)$/i,
  )
  if (!de && !en) return
  const topic = de?.[1] ?? en[2]
  const term = staffTerms[explicit.findIndex((r) => r.test(topic))]
  if (term) return { term, status: de?.[2] || /not/i.test(en?.[1]) ? "finding" : "clear" }
}
export function staffAdequacy({ document }, regulations, staffing) {
  const tasks = []
  const facts = []
  for (const line of staffing.current) {
    if (line.context || !staffing.active(line)) continue
    for (const sentence of line.text.split(/\.\s+|\.$/)) {
      const result = statement(sentence)
      if (result) facts.push({ ...result, line })
    }
  }
  for (const term of staffTerms) {
    const req = regulations.requirements[term]
    if (
      !req?.when.match(/^Aussage zur Planung der Personalverfügbarkeit nach (?:DEMAR )?CAMO\.A\.305\(d\)\.$/)
    )
      continue
    const skills = term === "staffPlanningMatch"
    const found = facts.filter((f) => f.term === term)
    for (const line of staffing.qualified) found.push({ line, status: "clear" })
    if (!found.length) continue
    const sources = [...new Set(found.map((f) => f.line))]
    const status = consensus(found)
    const reason =
      req.text +
      " " +
      (skills ? "Die Qualifikation" : "Der Personalbedarf") +
      {
        clear: " wird berücksichtigt.",
        finding: " wird ausdrücklich außer Acht gelassen.",
        open: " wird widersprüchlich behandelt.",
      }[status]
    const rule = "K22"
    tasks.push(evidenceTask(document.id, term, { rule, status, reason, sources }))
  }
  return tasks
}
