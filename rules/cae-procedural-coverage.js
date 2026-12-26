import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
export const CAE_COVERAGE = {
  V48: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Verfahren nach Teil-CAO",
    question:
      "Sind interne Kontrolle, Instandhaltung, Führung und Prüfung der Lufttüchtigkeit im Zusammenhang beschrieben?",
    explanation:
      "Für den kombinierten Arbeitsumfang die Verfahren über Kapitel hinweg verfolgen. Nur ausdrückliche Gesamtausschlüsse melden. Einzellücken bleiben bei den jeweiligen Fachfragen.",
  },
}
const steps = [
  /kontrolliert alle Verfahren jährlich im internen Audit|regelmäßige innerbetriebliche Prüfungen vom Beauftragten|Innerbetriebliche Prüfungen .*anhand der Checkliste/i,
  /prüft die erledigten Arbeiten und dokumentiert die Freigabe|Fremdkörperkontrolle stellt das CS eine Freigabebescheinigung|Freigabebescheinigung muss vor dem Flug nach Vollendung aller Instandhaltungsarbeiten/i,
  /überwacht die Fälligkeiten und prüft das AMP jährlich|AMP muss .*mindestens einmal jährlich auf seine Wirksamkeit|Überprüfung wird bei von der CAO erstellten AMPs .*durch den Leiter/i,
  /prüft Unterlagen und Luftfahrzeug|Vollständigkeit und Aktualität der Unterlagen .*Lufttüchtigkeitsprüfbericht|Prüfung wird anhand der Checkliste des Prüfberichtes/i,
  /dokumentiert das Ergebnis und stellt erst nach Mängelbehebung das ARC aus|alle Beanstandungen behoben wurden|Sind alle notwendigen Prüfungen zur Zufriedenheit abgeschlossen.*Unterschrift des Prüfberichtes/i,
]
export function caeCoverage(input, regulations) {
  if (regulations.subject !== "CAE") return []
  const term = "compliance",
    facts = []
  const active = input.lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  const explicit = active.find((l) =>
    /Unser Arbeitsumfang nach Teil-CAO umfasst Instandhaltung, Führung und Prüfung der Lufttüchtigkeit\./.test(
      l.text,
    ),
  )
  const scope = input.view?.scopeTasks?.find((t) => t.rule === "V01" && t.verdict === "clear")?.assessment
    .sources
  const combined = scope?.find(
    (l) =>
      /Instandhaltung .*Führung .*Prüfung der Lufttüchtigkeit/.test(l.context) &&
      /\| X \| X \| X(?: \| -)?$/i.test(l.text),
  )
  const evidence = steps.map((pattern) =>
    active.find(
      (l) => pattern.test(l.text) && !/keine (?:Prüfung|Freigabe)|nicht dokumentiert|nicht mehr/.test(l.text),
    ),
  )
  if ((explicit || combined) && evidence.every(Boolean))
    facts.push({ term, status: "clear", sources: [...(explicit ? [explicit] : scope), ...new Set(evidence)] })
  for (const l of active)
    if (
      /Für sämtliche genehmigten Tätigkeiten fehlt ein Verfahren zur Einhaltung von Teil-CAO|für keine genehmigte Tätigkeit Verfahren zur Einhaltung von Teil-CAO festgelegt/i.test(
        l.text,
      )
    )
      facts.push({ term, status: "finding", sources: [l] })
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V48",
      terms: [term],
      applies: (r) => r.text.includes("Einhaltung von Teil-CAO"),
      messages: {
        clear: "Die Verfahren sind übergreifend beschrieben.",
        finding: "Das Handbuch schließt die Verfahren insgesamt aus.",
        open: "Die Angaben zur Verfahrensabdeckung widersprechen sich.",
      },
    },
  ])
}
