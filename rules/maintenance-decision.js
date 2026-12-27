import { provisionsFor } from "./shared.js"
import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const MAINTENANCE_DECISION = {
  V39: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Abgrenzung der Instandhaltung",
    question: "Ist die Anwendung des Entscheidungsrationals bei verbleibenden Zweifeln beschrieben?",
    explanation:
      "Vorschriftenprüfung, dokumentierte Entscheidung und Prüfung der Programmänderung abgleichen. Nur die eingebundene Fassung des Infoschreibens auswerten.",
  },
}
const term = "maintenanceDecision"
function reference(regulations) {
  const { documents } = regulations
  const [mapping] = provisionsFor(regulations, term, "evidence")
  const notice = documents?.find((d) => d.id === mapping?.document)
  if (!notice?.issueDate) return
  const expiry = notice.sections.find((s) => s.id === "Gültigkeit")?.content.find((block) => block.references)
  const base = documents.find((d) => expiry?.references?.includes(d.id))
  if (!base?.effectiveDate || base.effectiveDate >= notice.issueDate) return
  const rule = notice.sections.find((s) => s.id === mapping.section)?.content.join(" ")
  if (
    /Änderung des Instandhaltungsprogramms.*Anwendung des Rationals.*Entscheidungen sind zu dokumentieren/.test(
      rule,
    )
  )
    return notice.id
}
function decision(text) {
  if (!/Abgrenzung unklar|classification remains unclear/i.test(text)) return
  if (/kein Verfahren für dessen Anwendung|no procedure for its application/i.test(text)) return "finding"
  if (
    /wendet den Entscheidungsbaum an.*dokumentiert die Entscheidung.*prüft .*Instandhaltungsprogramms|applies the decision tree.*records the decision.*checks .*maintenance programme/i.test(
      text,
    )
  )
    return "clear"
  return "open"
}
export function maintenanceDecision(input, regulations) {
  if (!regulations.requirements[term]) return []
  const id = reference(regulations)
  if (!id) return []
  const facts = []
  for (const l of activeProcedure(input)) {
    if (!l.text.includes(id)) continue
    const status = decision(l.text)
    if (status) facts.push({ term, status, sources: [l] })
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V39",
      terms: [term],
      applies: (req) => req.requires.some((need) => need.anyOf?.includes("decisionProcedure")),
      messages: {
        clear: id + " wird mit Dokumentation und Programmprüfung angewendet.",
        finding: "Das Handbuch schließt ein Verfahren trotz erklärter Anwendung aus.",
        open: "Die Schritte zur Anwendung sind unklar.",
      },
    },
  ])
}
