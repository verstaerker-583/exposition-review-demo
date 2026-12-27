import { evidenceTasks } from "./evidence-tasks.js"
import { roleNumber, nameRequirements } from "./role-names.js"
import { relevantCharts } from "./came-chart.js"
import { obsoleteChart } from "./management.js"

export const ROLE_PLACEMENT = {
  K39: {
    version: 1,
    mode: "local",
    aspect: "roles",
    name: "Funktionstitel und Einordnung",
    question: "Stimmen Funktionstitel und Anbindung im Organigramm mit der Benennung überein?",
    explanation:
      "Gleichwertige Titel über die gemeinsame Funktion zuordnen. Verbindung zur Betriebsleitung ohne Richtung prüfen. Ohne Namen nur die Funktionsdarstellung vergleichen. Mehrfachbesetzungen bleiben offen.",
  },
}
const checks = Object.entries(nameRequirements).flatMap(([role, id]) =>
  ["Title", "Chart"].map((kind) => ({ role, kind, term: id.replace("Name", kind) })),
)
export const placementTerms = checks.map((c) => c.term)
function named(chart, assignment) {
  const entries = [...chart.linked, ...chart.unlinked].filter((n) => n.name === assignment.name)
  if (entries.length !== 1 || !entries[0].role) return
  const node = entries[0]
  if (node.role !== assignment.role) return { title: ["finding", assignment.line, node.line] }
  return {
    title: ["clear", assignment.line, node.line],
    chart: [chart.linked.includes(node) ? "clear" : "finding", node.line, assignment.line],
  }
}
const headings = {
  pca: /^(?:.+Nominated post holder for continuing airworthiness.+ PCA\b|The PCA is the nominated postholder, responsible for the management and supervision of continuing airworthiness)/i,
  compliance: /^CM [–-] Compliance Monitoring Manager$/i,
  quality: /^The Quality Manager is responsible for the following functions:/i,
}
function functional(chart, role, lines) {
  const matches = chart.linked.filter(
    (n) => n.role === role || (role === "compliance" && n.role === "quality"),
  )
  if (matches.length !== 1) return
  const node = matches[0]
  const pattern = headings[node.role]
  if (!pattern) return
  const head = lines.find((l) => pattern.test(l.text))
  if (!head) return
  const duty =
    node.role === "quality"
      ? lines.find(
          (l) => l.section === head.section && /^Monitoring the continued compliance with/i.test(l.text),
        )
      : node.role === "compliance"
        ? lines.find((l) => /^The CM is responsible to monitor compliance with/i.test(l.text))
        : head
  if (!duty) return
  const other =
    node.role === "pca"
      ? lines.find((l) =>
          /^PCA (?:- Person responsible for|– Nominated Person) Continuing Airworthiness$/i.test(l.text),
        )
      : node.role === "quality"
        ? lines.find((l) => /^Quality Manager$/i.test(l.text))
        : node.line
  return { title: other && ["clear", head, other], chart: ["clear", node.line, duty] }
}
export function rolePlacement({ document, view, lines }, regulations) {
  const charts = relevantCharts(view.organization)
  if (charts.length !== 1) return []
  const current = lines.filter(
    (l) => !view.superseded.staffing.has(l.section) && !obsoleteChart(l.title) && !/:note\d+$/.test(l.id),
  )
  const facts = []
  for (const role of Object.keys(nameRequirements)) {
    const assigned = view.appointments.filter((a) => a.role === role)
    if (
      assigned.length > 1 ||
      (assigned.length && view.appointments.some((a) => a.name === assigned[0].name && a.role !== role))
    )
      continue
    const pair = assigned.length ? named(charts[0], assigned[0]) : functional(charts[0], role, current)
    if (!pair) continue
    for (const check of checks.filter((c) => c.role === role)) {
      const result = check.kind === "Chart" ? pair.chart : pair.title
      if (!result) continue
      const [status, ...sources] = result
      facts.push({ term: check.term, status, sources })
    }
  }
  return evidenceTasks(document, regulations, facts, [
    {
      rule: "K39",
      terms: placementTerms,
      applies: (req, term) => {
        const { role, kind } = checks.find((c) => c.term === term)
        const subject =
          kind === "Title"
            ? "Funktionstitel der benannten Person"
            : "Einordnung der benannten Person im Organigramm"
        return roleNumber(role, req) && req.text === subject + " mit anderen Handbuchstellen abgleichen."
      },
      messages: {
        clear: "Die verglichenen Funktionsangaben stimmen überein.",
        finding: "Titel oder Anbindung im Organigramm stimmen nicht mit der Benennung überein.",
        open: "Die Zuordnung ist widersprüchlich.",
      },
    },
  ])
}
