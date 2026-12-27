import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const ISSUER_RECORDS = {
  K54: {
    version: 1,
    mode: "local",
    aspect: "limits",
    name: "Fristen für Aussteller",
    question: "Stimmen die Fristen für Fluggenehmigungen und getrennte Ausstellerrollen?",
    explanation:
      "Fristbeginn und Dauer aus der Aufbewahrungsprüfung verwenden. Eigene Führung und Ausschluss der Ausstellung getrennt belegen.",
  },
  K55: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Militärische Fluggenehmigungen",
    question: "Bewahrt die Organisation eine Kopie jeder erteilten Fluggenehmigung auf?",
    explanation: "Nur eigene Erteilung nach DEMAR prüfen. Keine zivile Frist übertragen.",
  },
}
export const issuerRecordTerms = ["permitRetention", "issuerRetention"]
const [permit, issuer] = issuerRecordTerms
function militaryCopies(active, claims, req) {
  const reference = req?.text.match(/DEMAR 21\.A\.\d+/)?.[0]
  if (!reference || !claims.length) return []
  return active
    .filter(
      (l) =>
        l.text.includes(reference) &&
        /(?:archiviert Kopien|verwahrt keine Kopien) aller militärischen Fluggenehmigungen nach|(?:retains copies|keeps no copies) of all military permits to fly under/i.test(
          l.text,
        ),
    )
    .map((line) => ({
      term: permit,
      status: /keine Kopien|no copies/i.test(line.text) ? "finding" : "clear",
      sources: [line, ...claims],
    }))
}
function deadlines(records) {
  return records
    .filter((t) => issuerRecordTerms.includes(t.term))
    .map((t) => ({ term: t.term, status: t.verdict, sources: t.assessment.sources }))
}
export function issuerRecords(input, regulations, records) {
  const { claims, denied } = input.view.permitEvidence()
  const active = activeProcedure(input)
  const mil = regulations.regime === "DEMAR"
  const facts = mil ? militaryCopies(active, claims, regulations.requirements[permit]) : deadlines(records)
  const own =
    !mil &&
    active.find((l) =>
      /stellt .* selbst das ARC .* aus\..*ausschließlich das selbst geführte Flugzeug|review only our own managed aircraft and issue the certificate ourselves/i.test(
        l.text,
      ),
    )
  const exceptions = new Map()
  function exclude(term, sources, conflict, reason) {
    if (!sources.length) return
    const exclusive = !conflict && !facts.some((f) => f.term === term)
    if (exclusive) exceptions.set(term, reason)
    facts.push({ term, status: exclusive ? "clear" : "open", sources })
  }
  exclude(permit, denied, claims.length, "Keine eigene Erteilung von Fluggenehmigungen.")
  if (own) exclude(issuer, [own], false, "Die ausstellende CAMO führt die Lufttüchtigkeit selbst.")
  const tasks = evidenceTasks(input.document, regulations, facts, [
    {
      rule: mil ? "K55" : "K54",
      terms: mil ? [permit] : issuerRecordTerms,
      applies: (r, t) =>
        mil
          ? r.text.includes("militärischen Fluggenehmigung aufbewahren")
          : t === permit
            ? r.when.includes("erteilter Fluggenehmigungen")
            : r.when.includes("andere Organisation"),
      messages: {
        clear: mil ? "Die Archivierung jeder Kopie ist vorgesehen." : "Die Frist ist belegt.",
        finding: mil
          ? "Die Archivierung von Kopien wird ausdrücklich ausgeschlossen."
          : "Die genannte Frist ist zu kurz.",
        open: "Die Frist oder ihre Anwendbarkeit bleibt unklar.",
      },
    },
  ])
  for (const task of tasks)
    if (exceptions.has(task.term)) task.assessment.reason = "Nicht anwendbar · " + exceptions.get(task.term)
  return tasks
}
