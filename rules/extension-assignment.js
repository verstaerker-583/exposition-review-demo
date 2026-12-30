import { evidenceTask, notApplicable } from "./evidence-tasks.js"
import { relevantCharts } from "./came-chart.js"
export const EXTENSION_ASSIGNMENT = {
  compareExtensionRoles: {
    title: "Verlängerungszuständigkeit in Verfahren und Organigramm",
    version: 1,
    mode: "local",
    explanation:
      "Alle Belege müssen dieselbe Verlängerungsbefugnis betreffen. Aus der Verbindung zur Leitung lässt sich keine Berichtsrichtung ableiten.",
  },
}
export const assignmentTerms = ["roleDutiesMatchExtension", "roleChartMatchExtension"]

function compare(claims, scope, others) {
  const exclusions = claims.filter((c) => c.excluded)
  const nominations = claims.filter((c) => c.nominee)
  const applicable = others.filter((e) => (e.person.issuer === "ARC") === (scope.certificate === "ARC"))
  if (scope.status === "excluded" && !applicable.length)
    return {
      status: "clear",
      sources: scope.sources,
      ...notApplicable(
        "Das Handbuch schließt die hier maßgeblichen " +
          scope.certificate +
          "-Verlängerungen ausdrücklich aus.",
      ),
    }
  if (exclusions.length && applicable.length)
    return {
      status: "open",
      sources: [...scope.sources, ...applicable.map((e) => e.line)],
      reason: "Ein Ausschluss steht der Zuordnung gegenüber.",
    }
  if (!nominations.length || !applicable.length) return
  const entries = nominations.map((c) => c.nominee)
  if (new Set(entries.map((p) => p.name)).size !== 1 || new Set(entries.map((p) => p.issuer)).size !== 1)
    return
  const matching = applicable.filter((e) => e.person.issuer === entries[0].issuer)
  if (!matching.length) return
  const status = matching.every((e) => e.person.name === entries[0].name) ? "clear" : "finding"
  const sources = [...new Set([...nominations, ...matching].map((e) => e.line))]
  return {
    status,
    sources,
    reason:
      status === "clear"
        ? "Dieselbe Person ist für die Verlängerung vorgesehen."
        : "Die ausschließlichen Zuordnungen nennen verschiedene Personen.",
  }
}

export function extensionAssignment(view, extension) {
  const tasks = []
  for (const term of assignmentTerms) {
    const scope = extension.get(term)
    if (!scope) continue
    const claims = view.extensions.filter((c) => c.certificate === scope.certificate)
    const others =
      term === assignmentTerms[0]
        ? claims.filter((c) => c.duty).map((c) => ({ line: c.line, person: c.duty }))
        : relevantCharts(view.organization).flatMap((c) =>
            c.linked.filter((n) => n.nominee).map((n) => ({ line: n.line, person: n.nominee })),
          )
    const result = compare(claims, scope, others)
    if (!result) continue
    tasks.push(evidenceTask(view.documentId, term, { rule: "compareExtensionRoles", ...result }))
  }
  return tasks
}
