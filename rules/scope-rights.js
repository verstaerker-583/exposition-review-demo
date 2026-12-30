import { evidenceTasks, excludeTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
import { quantity } from "./normalize.js"
const scopeTerms = {
  classifyScope: ["aircraftType", "engineScope", "componentRating"],
  checkInstalledWork: ["engineControl", "componentControl"],
  checkSinglePlannerLimits: ["singlePlannerEngine", "singlePlannerHelicopter"],
}
export const SCOPE_RIGHTS = {
  classifyScope: {
    title: "Muster und Berechtigungen im Arbeitsumfang",
    version: 1,
    mode: "local",
    explanation:
      "Reine Luftfahrzeugrechte belegen keine gesonderten Triebwerks- oder Komponentenrechte. Die Genehmigungsurkunde bleibt ungeprüft.",
  },
  checkInstalledWork: {
    title: "Arbeiten an eingebauten Triebwerken und Komponenten",
    version: 2,
    mode: "local",
  },
  checkSinglePlannerLimits: {
    title: "Motorenzahl und Leistung bei Einzelplanung",
    version: 1,
    mode: "local",
    explanation:
      "Arbeiten am Luftfahrzeug begründen kein eigenständiges Recht zur Instandhaltung vollständiger Triebwerke.",
  },
}
function controls(group) {
  const result = []
  for (const l of group) {
    const component = /Unter der Komponentenberechtigung /i.test(l.text)
    const mountedEngine =
      component &&
      /am eingebauten Motor .+keine vollständigen Motoren/i.test(l.text) &&
      !/\b(?:nicht|nie|niemals)\b/i.test(l.text)
    if (component && !mountedEngine && /eingebauten (?:Motor|Komponenten?)\b/i.test(l.text)) {
      result.push({ term: "componentControl", status: "open", sources: [l] })
      continue
    }
    const term =
      /Unter der Triebwerksberechtigung .*?(?:Base|Line) Maintenance am eingebauten Triebwerk/i.test(l.text)
        ? "engineControl"
        : mountedEngine
          ? "componentControl"
          : null
    if (!term) continue
    for (const step of group) {
      if (/Kontrollverfahren ist nicht vorgesehen|verzichten ausdrücklich auf jede Kontrolle/.test(step.text))
        result.push({ term, status: "finding", sources: [step, l] })
      if (
        /prüft vorab Berechtigung und Arbeitsunterlagen.*überwacht die Arbeiten und dokumentiert die Freigabe/.test(
          step.text,
        )
      )
        result.push({ term, status: "clear", sources: [step, l] })
    }
  }
  return result
}
function simpleAircraft(rows, req) {
  const limit = req?.when?.match(/Flugzeug über ([\d ]+) kg/)?.[1]
  if (!limit || !req.when.includes("außerhalb ELA2")) return false
  return rows.every((l) => {
    if (/^(?:Heißluftballone|Ballone|Segelflugzeuge)\b/i.test(l.text)) return true
    const mass = l.text.match(/^Flugzeuge .*?bis (?:zu )?([\d. ]+)kg/i)
    return (
      mass &&
      quantity(mass[1].trim().replace(/\.(?=\d{3}$)/, ""), "kg")?.value <= quantity(limit, "kg")?.value
    )
  })
}
export function scopeFacts(input, regulations, active, terms) {
  const tasks = input.view?.scopeTasks?.filter((t) => t.rule === "checkAircraftRights")
  if (tasks?.length !== 1 || tasks[0].verdict !== "clear") return []
  const [lead, ...rows] = tasks[0].assessment.sources
  const ml = active.find((l) =>
    /Arbeitsumfang .*?(?:umfasst nur Luftfahrzeuge, die unter Teil-ML fallen|beschränkt sich auf Luftfahrzeuge gemäß Teil-ML)/i.test(
      l.text,
    ),
  )
  if (
    !ml ||
    !rows.length ||
    !rows.every((l) => l.context && /^(?:Flugzeuge|Heißluftballone|Ballone|Segelflugzeuge)\b/i.test(l.text))
  )
    return []
  if (
    active.some((l) =>
      /Triebwerksberechtigung|Komponentenberechtigung|Lizenz für Hubschrauber|Berechtigung für (?:vollständige|Hubschrauber)|\b[BC]\d+\s*(?:rating|Berechtigung)/i.test(
        l.text,
      ),
    )
  )
    return []
  return terms
    .filter((t) => t !== "aircraftType" || simpleAircraft(rows, regulations.requirements[t]))
    .map((term) => ({ term, status: "clear", sources: [lead, ...rows, ml] }))
}
export function scopeRights(input, regulations, { assigned = [], plannerFacts } = {}) {
  if (regulations.subject !== "CAE") return []
  const groups = plannerFacts ? ["checkSinglePlannerLimits"] : ["classifyScope", "checkInstalledWork"]
  const active = input.lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  const terms = groups.flatMap((k) => scopeTerms[k])
  const facts =
    plannerFacts ??
    assigned
      .filter((t) => terms.includes(t.term))
      .map((t) => ({ term: t.term, status: t.verdict, sources: t.assessment.sources }))
  if (!plannerFacts) facts.push(...Object.values(Object.groupBy(active, (l) => l.section)).flatMap(controls))
  const excluded = scopeFacts(input, regulations, active, terms)
  const tasks = evidenceTasks(
    input.document,
    regulations,
    [...facts, ...excluded],
    groups.map((rule) => ({
      rule,
      terms: scopeTerms[rule],
      applies: (r) => Boolean(r.when),
      messages: {
        clear: "Die geprüften Angaben entsprechen der Anforderung.",
        finding: "Die belegte Angabe widerspricht der Anforderung.",
        open: "Die Zuordnung oder der Geltungsbereich ist unklar.",
      },
    })),
  )
  for (const t of tasks)
    if (excluded.some((f) => f.term === t.term) && !facts.some((f) => f.term === t.term))
      excludeTask(
        t,
        t.term === "aircraftType"
          ? "Die ausgewiesenen Teil-ML-Kategorien und Massen lösen keine Musterpflicht aus."
          : "Die Rechtematrix umfasst ausschließlich Luftfahrzeugkategorien. Eine gesonderte Triebwerks-, Komponenten- oder Hubschrauberberechtigung ist nicht ausgewiesen.",
      )
  return tasks
}
