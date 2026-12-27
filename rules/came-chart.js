import { evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
import { hasInaccessibleContent } from "./shared.js"

export const CAME_CHART = {
  V14: {
    version: 3,
    mode: "local",
    aspect: "completeness",
    name: "Organigramm der Organisation",
    question: "Ist ein Organigramm mit verbundenen Leitungsfunktionen dargestellt?",
    explanation:
      "Das Diagramm muss als Organisationsstruktur aus der Quelle bestätigt sein. Vollständigkeit der Rollen und einzelne Berichtswege werden gesondert beurteilt.",
  },
}
// Bind negation to the chart itself, not to an unrelated role, field or requirement.
const omissions = [
  /^(?:dieses|das) handbuch enthält kein(?: organigramm|e grafische darstellung der organisationsstruktur)$/,
  /^(?:im handbuch fehlt das organigramm|(?:das )?organigramm fehlt (?:im|in diesem) handbuch)$/,
  /^(?:das|ein) organigramm ist (?:im|in diesem) handbuch nicht enthalten$/,
  /^im (?:vorliegenden )?handbuch ist kein organigramm enthalten$/,
  /^wir verzichten in diesem handbuch auf ein organigramm$/,
  /^(?:this|the) manual (?:contains no|omits the|does not include (?:an?|the)) chart$/,
  /^no chart is (?:included|provided) in (?:this|the) manual$/,
  /^the chart is (?:(?:absent|missing|omitted) from|not included in) (?:this|the) manual$/,
]

function excluded({ text, title }, subject) {
  if (obsoleteChart(title + " " + text)) return false
  if (subject === "CAE" ? /\b(?:CAME|CAMO)\b/i.test(text) : /\b(?:CAE|CAO)\b/i.test(text)) return false
  return text
    .toLowerCase()
    .split(/\.\s+|\.$/u)
    .some((sentence) => {
      if (
        !/\b(?:organigramm|organisationsdiagramm|organi[sz]ation(?:al)? chart|grafische darstellung der organisationsstruktur)\b/.test(
          sentence,
        )
      )
        return false
      const clause = sentence
        .replace(/\borganisationsdiagramm\b/, "organigramm")
        .replace(/\b(?:camo |cao )?organi[sz]ation(?:al)? chart\b/, "chart")
        .replace(/\bexposition\b/, "manual")
        .replace(/\b(?:cae|came)\b/, clauseLanguage(sentence))
      return omissions.some((pattern) => pattern.test(clause))
    })
}
function clauseLanguage(text) {
  return /\b(?:this|the)\b/.test(text) ? "manual" : "handbuch"
}

export function relevantCharts(charts, cao = false) {
  const pattern = cao ? /\bCAO\b/i : /\b(?:CAMO|continuing airworthiness|PCA)\b/i
  const specific = charts.filter((c) => pattern.test(c.title))
  return specific.length ? specific : charts
}

export function organizationTasks({ source, view }, regulations) {
  const term = "orgChart",
    rule = "V14"
  const requirement = regulations.requirements[term]
  if (requirement?.when !== "always") return []
  const cao = regulations.subject === "CAE"
  const roles = cao ? ["cao", "pca", "maintenance", "audit"] : ["pca"]
  const candidates = view.organization.filter((c) => c.linked.some((e) => roles.includes(e.role)))
  const selected = relevantCharts(candidates, cao)[0]
  const nodes = selected?.linked.map(({ line }) => ({ ...line, title: selected.title })) ?? []
  const gaps = view.find((p) => excluded(p.source, regulations.subject)).map((p) => p.source)
  const sources = [...nodes, ...gaps]
  if (!sources.length) return []
  const complete = gaps.length && selfContainedText(source, view)
  const status = !gaps.length ? "clear" : complete && !nodes.length ? "finding" : "open"
  const reason =
    requirement.text +
    " " +
    {
      clear:
        "Das bestätigte Organigramm enthält verbundene Leitungsfunktionen. Die einzelnen Zuständigkeiten bleiben gesondert zu prüfen.",
      finding: "Das vollständig erfasste Handbuch schließt die Darstellung ausdrücklich aus.",
      open: "Der Umfang oder die Zuordnung des Organigramms bleibt offen.",
    }[status]
  return [evidenceTask(view.documentId, term, { rule, status, reason, sources })]
}

export function selfContainedText(source, view) {
  return (
    !hasInaccessibleContent(source) &&
    source.sections.every(
      (s) =>
        !s.references &&
        !s.children?.length &&
        s.blocks.every((b) => typeof b === "string" || b.type === "paragraph"),
    ) &&
    !view.find((passage) =>
      /\b(?:see|refer to|appendix|annex|excerpt|siehe|anhang|anlage|auszug|vgl)\b/i.test(passage.source.text),
    ).length
  )
}
