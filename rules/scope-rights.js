import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
import { quantity } from "./normalize.js"
export const scopeTerms = {
  V45: ["aircraftType", "engineScope", "componentRating"],
  V46: ["engineControl", "componentControl"],
  K70: ["singlePlannerEngine", "singlePlannerHelicopter"],
}
export const SCOPE_RIGHTS = {
  V45: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Objekte und Berechtigungen",
    question: "Ist die erforderliche Objektzuordnung im erklärten Arbeitsumfang vorhanden?",
    explanation:
      "V08 für vollständige Objekttabellen nutzen. Bei reinen Luftfahrzeugrechten Teil-ML, Kategorie und Masse einbeziehen. Keine externe Urkunde rekonstruieren.",
  },
  V46: {
    version: 2,
    mode: "local",
    aspect: "completeness",
    name: "Arbeiten an eingebauten Triebwerken und Komponenten",
    question:
      "Ist bei gesonderten Triebwerks- oder Komponentenrechten die Kontrolle der Arbeiten im eingebauten Zustand geregelt?",
    explanation:
      "Reine Luftfahrzeugrechte abgrenzen. Bei unterschiedlicher Reichweite der Sprachfassungen von Anlage I(d) bleibt die Bewertung offen.",
  },
  K70: {
    version: 1,
    mode: "local",
    aspect: "limits",
    name: "Grenzen bei Einzelplanung",
    question:
      "Hält eine Person bei alleiniger Planung und Ausführung die Grenzen für Hubschrauber und vollständige Motoren ein?",
    explanation:
      "Rechtematrix und Grenzen aus K06 zusammenführen. Arbeiten am Luftfahrzeug begründen keine eigenständige Motorenberechtigung.",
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
  const tasks = input.view?.scopeTasks?.filter((t) => t.rule === "V01")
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
export function scopeRights(input, regulations, prior, limits) {
  if (regulations.subject !== "CAE") return []
  const groups = limits ? ["K70"] : ["V45", "V46"]
  const active = input.lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  const terms = groups.flatMap((k) => scopeTerms[k])
  const facts = prior
    .filter((t) => terms.includes(t.term))
    .map((t) => ({ term: t.term, status: t.verdict, sources: t.assessment.sources }))
  if (!limits) facts.push(...Object.values(Object.groupBy(active, (l) => l.section)).flatMap(controls))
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
      t.assessment.reason =
        "Nicht anwendbar · " +
        (t.term === "aircraftType"
          ? "Die ausgewiesenen Teil-ML-Kategorien und Massen lösen keine Musterpflicht aus."
          : "Die Rechtematrix umfasst ausschließlich Luftfahrzeugkategorien. Eine gesonderte Triebwerks-, Komponenten- oder Hubschrauberberechtigung ist nicht ausgewiesen.")
  return tasks
}
