import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const MANAGEMENT_PROCEDURES = {
  V37: {
    version: 2,
    mode: "local",
    aspect: "completeness",
    name: "Unterweisung und Dokumentenänderung",
    question: "Wie werden Aufgaben vermittelt und Änderungen der Managementdokumentation gelenkt?",
    explanation:
      "Unterweisung und Kenntnisnahme zusammen prüfen. Bei Verweis auf das CAME dessen Änderungsverfahren mit der betroffenen Dokumentation verbinden.",
  },
}
export const managementTerms = ["processOwnership", "processChanges", "amendments"]
function instruction(text) {
  if (!/Personal|Mitarbeiter|Beschäftigten|Unterweisung|staff|employee/i.test(text)) return
  if (
    !/Zuständigkeiten und Verantwortlichkeiten|Aufgaben und Befugnisse|duties and responsibilities/i.test(
      text,
    )
  )
    return
  if (/informiert .* nicht über|does not inform|verzichtet auf jede Unterweisung/i.test(text))
    return "finding"
  if (/(?:erläutert|weist .* ein|briefs?).*(?:bestätig|records? acknowledgement|acknowledge)/i.test(text))
    return "clear"
}
function documentation(text) {
  if (!/Managementdokumentation|management documentation/i.test(text)) return
  if (
    /kein Änderungsverfahren|schließt .*von jedem Änderungsverfahren aus|excludes .*from all change procedures/i.test(
      text,
    )
  )
    return "finding"
  if (
    /prüft .*?(?:genehmigt .*verteilt|verteilt die freigegebene)|reviews changes .*approves .*distributes/i.test(
      text,
    )
  )
    return "clear"
}
function amendments(text) {
  if (!/CAME/i.test(text)) return
  if (
    /kein Verfahren zur Änderung des CAME|Änderungen des CAME ist kein Verfahren vorgesehen|no procedure for CAME amendments/i.test(
      text,
    )
  )
    return "finding"
  if (
    /prüft Änderungen des CAME .*LufABw vor Umsetzung zur Genehmigung|CAME .*prüft .*vor Umsetzung die Genehmigung des LufABw|reviews CAME amendments .*LufABw for approval before implementation/i.test(
      text,
    )
  )
    return "clear"
}
export function managementProcedures(input, regulations, approvals) {
  const defense = regulations.regime === "DEMAR",
    facts = []
  for (const l of activeProcedure(input)) {
    const add = (term, status, sources = []) => {
      // DEMAR CAMO.A.200(a) is a “soll” provision. A missing detail alone is inconclusive.
      if (defense && term !== "amendments" && status === "finding") status = "open"
      if (status) facts.push({ term, status, sources: [l, ...sources] })
    }
    add("processOwnership", instruction(l.text))
    add("processChanges", documentation(l.text))
    if (defense) add("amendments", amendments(l.text))
    const route = approvals.find(
      (t) => t.term === "manualApproval" && t.verdict === "clear" && t.assessment.sources.includes(l),
    )
    if (!route) continue
    if (
      /CAME-Änderungsverfahren gilt auch für die gesamte Managementdokumentation|CAME amendment procedure also covers all management documentation/i.test(
        l.text,
      )
    )
      add("processChanges", "clear", route.assessment.sources)
    if (defense && /aktualisiert CAME.*beantragt beim LufABw .*Genehmigung .*aller Änderungen/.test(l.text))
      add("amendments", "clear", route.assessment.sources)
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V37",
      terms: managementTerms,
      applies: (req) =>
        /Personal seine Verantwortlichkeiten|Änderung der Managementdokumentation|Änderung des CAME/.test(
          req.text,
        ),
      messages: {
        clear: "Zuständigkeit und Ablauf sind beschrieben.",
        finding: "Das Handbuch schließt das Verfahren ausdrücklich aus.",
        open: "Das Verfahren lässt sich anhand der Angaben nicht abschließend beurteilen.",
      },
    },
  ])
}
