import { provisionsFor } from "./shared.js"
import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const MAINTENANCE_DECISION = {
  defineMaintenanceLimits: {
    title: "Abgrenzung der Instandhaltung",
    version: 2,
    mode: "local",
    explanation:
      "Maßgeblich ist die eingebundene Fassung des Infoschreibens. Ein Verweis auf ein mitgeltendes Handbuchverfahren genügt. Die Einstufung einzelner Arbeiten bleibt ungeprüft.",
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
// Distinguish an incorporated CAME procedure from a citation of the notice itself.
function decision(text, permitsReference) {
  const applies = /Abgrenzung unklar|classification remains unclear/i.test(text)
  const linked =
    permitsReference &&
    /\b(?:Entscheidungs)?rationals? nach @/i.test(text) &&
    /(?:^|\. )Für die Anwendung des (?:Entscheidungs)?rationals(?: nach @)? gilt (?:das mitgeltende (?:CAME-)?Verfahren|die mitgeltende Verfahrensanweisung) [A-Z][\w-]*, Abschnitt \d+(?:\.\d+)*\.$/i.test(
      text,
    )
  const denied = /kein Verfahren für dessen Anwendung|no procedure for its application/i.test(text)
  if (linked)
    return denied || /Entwurf|nicht|ungültig|aufgehoben|geplant|entfällt|widerrufen/i.test(text)
      ? "open"
      : "reference"
  if (!applies) return
  if (denied) return "finding"
  if (
    /wendet den Entscheidungsbaum an.*dokumentiert die Entscheidung.*prüft .*Instandhaltungsprogramms|applies the decision tree.*records the decision.*checks .*maintenance programme/i.test(
      text,
    )
  )
    return "clear"
  return "open"
}
export function maintenanceDecision(input, regulations) {
  const requirement = regulations.requirements[term]
  if (!requirement) return []
  const permitsReference = requirement.requires.some((need) =>
    need.anyOf?.includes("permittedProcedureReference"),
  )
  const id = reference(regulations)
  if (!id) return []
  const facts = []
  for (const l of activeProcedure(input)) {
    if (!l.text.includes(id)) continue
    const status = decision(l.text.replace(id, "@"), permitsReference)
    if (status)
      facts.push({
        term,
        status: status === "reference" ? "clear" : status,
        sources: [l],
        linked: status === "reference",
      })
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "defineMaintenanceLimits",
      terms: [term],
      applies: (req) => req.requires.some((need) => need.anyOf?.includes("decisionProcedure")),
      messages: {
        clear: facts.some((f) => f.linked)
          ? "Das CAME verweist für die Anwendung auf ein mitgeltendes Verfahren. Dessen Inhalt bleibt ungeprüft."
          : "Das CAME beschreibt die Anwendung von " + id + " mit Dokumentation und Programmprüfung.",
        finding: "Das Handbuch schließt ein Verfahren trotz erklärter Anwendung aus.",
        open: "Die Schritte zur Anwendung sind unklar.",
      },
    },
  ])
}
