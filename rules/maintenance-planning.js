import { plannerLimit, plannerCount } from "./operating-limits.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
export const PLANNING = {
  K71: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Alleinige Instandhaltungsplanung",
    question: "Ist bei alleiniger Planung und Ausführung der Antrieb zugelassen?",
    explanation:
      "Sämtliche Aufgaben einer Person von gemeinsam geplanter Arbeit und fallweiser Vertretung trennen. Leistung und Motorenzahl gesondert prüfen.",
  },
  V47: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Kontrolle des Arbeitsumfangs",
    question: "Beschreibt das Änderungsverfahren die Kontrolle einer Erweiterung des Arbeitsumfangs?",
    explanation:
      "Prüfung der Genehmigung, personeller und materieller Voraussetzungen sowie Freigabe zusammenführen. Frist und Vorabmitteilung getrennt halten.",
  },
}
function allocation(lines, add, max) {
  const sole = lines.find(
    (l) =>
      plannerCount(l.text) <= max &&
      /\bplan(?:t|en) (?:sämtliche|alle) Instandhaltungsaufgaben und führ(?:t|en) sie aus\./i.test(l.text),
  )
  for (const l of lines) {
    const s = l.text
    if (/vom Leiter Instandhaltung so geplant werden.*von verschiedenen Personen ausgeführt werden/.test(s))
      add("shared", l)
    if (/Für die Planung .*CS .*hinzuzuziehen.*Gemeinsam mit ihm .*Befundbericht/.test(s)) {
      const duty = lines.find((p) =>
        /Betriebsleiter CAO entscheidet.*benennt .*verantwortlichen CS/.test(p.text),
      )
      if (duty) add("shared", l, duty)
    }
    if (!sole) continue
    const type =
      /Recht zur Instandhaltung von (?:Flugzeugen|Hubschraubern) mit (Elektromotoren|Kolbentriebwerken|Turbinenantrieb|Strahltriebwerken|Turbopropantrieb)\./i.exec(
        s,
      )
    if (type) add(/Elektro|Kolben/i.test(type[1]) ? "clear" : "finding", l, sole)
  }
}
function control(lines, add) {
  const find = (re) => lines.find((l) => re.test(l.text))
  const scope = find(/Arbeitsumfang .*internen Kontrollverfahren/)
  const check = find(/Vier-Augen-Prinzip zu prüfen/)
  const table = find(
    /Scope of Work .*Muster und Tätigkeit sind durch die Genehmigung .*abgedeckt.*Räumlichkeiten.*Personal.*Berechtigung/,
  )
  if (scope && check && table) add("clear", table, scope, check)
  const admission = find(/Zur Aufnahme weiterer Muster .*Betriebsleiter zu prüfen/)
  const covered = find(/Muster und die Tätigkeit durch die Genehmigung .*abgedeckt/)
  const staff = find(/Personal mit entsprechender Berechtigung zur Verfügung/)
  const site = find(/Betriebsstätte für die Instandhaltung geeignet/)
  const decision = find(/unterschreibt den Scope of Work.*zur Prüfung und archiviert/)
  if (admission && covered && staff && site && decision)
    add("clear", admission, covered, staff, site, decision)
  for (const l of lines) {
    if (!/(?:Änderungen|Erweiterung) des Arbeitsumfangs/i.test(l.text)) continue
    if (/verzichten wir auf jede Kontrolle|findet keine Prüfung statt/.test(l.text)) add("finding", l)
    if (/prüft .*Genehmigung, Personal und Ausstattung und dokumentiert die Freigabe/.test(l.text))
      add("clear", l)
  }
}
export function maintenancePlanning(input, regulations, rule) {
  if (regulations.subject !== "CAE") return []
  const solo = rule === "K71",
    term = solo ? "singlePlannerAircraft" : "scopeControl",
    facts = []
  const active = input.lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  const max = solo ? plannerLimit(regulations) : undefined
  const inspect = solo ? allocation : control
  for (const lines of Object.values(Object.groupBy(active, (l) => l.section)))
    inspect(lines, (status, ...sources) => facts.push({ term, status, sources }), max)
  const shared = facts.some((f) => f.status === "shared")
  const conflict =
    shared &&
    (max > 1 ||
      active.some(
        (l) =>
          /allein|einzige Person|nur eine Person/i.test(l.text) && /Instandhaltungsaufgaben/.test(l.text),
      ))
  for (const f of facts) if (f.status === "shared") f.status = conflict ? "open" : "clear"
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule,
      terms: [term],
      applies: (r) =>
        solo
          ? r.text.includes("nur Elektromotoren oder Kolbentriebwerke")
          : r.text.includes("Kontrolle des Arbeitsumfangs"),
      messages: {
        clear: solo
          ? shared
            ? "Nicht anwendbar · Planung oder Ausführung ist auf mehrere Personen verteilt."
            : "Der Antrieb ist zulässig."
          : "Genehmigungsumfang, Ressourcen und Freigabe werden kontrolliert.",
        finding: solo
          ? max > 1
            ? "Der Antrieb ist bei dieser Personenzahl ausgeschlossen."
            : "Der Antrieb ist bei alleiniger Planung und Ausführung ausgeschlossen."
          : "Auf die Kontrolle wird ausdrücklich verzichtet.",
        open: "Die Verfahrensangaben widersprechen sich.",
      },
    },
  ])
}
