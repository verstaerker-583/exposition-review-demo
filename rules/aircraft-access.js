import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
export const ACCESS_CONTROL = {
  V49: {
    version: 2,
    mode: "local",
    aspect: "completeness",
    name: "Vorübergehender Komponentenausbau",
    question:
      "Bleibt der Ausbau zur besseren Zugänglichkeit unter der Luftfahrzeugberechtigung kontrolliert?",
    explanation:
      "Ausbauzweck, Freigabe und Grenzen der zulässigen Instandhaltungsunterlagen zusammen prüfen. Eine eigenständige Komponentenberechtigung bleibt gesondert.",
  },
}
function access(lines, add, generalOrder) {
  const find = (re) => lines.find((l) => re.test(l.text))
  const permit = find(
    /Berechtigung für Luftfahrzeuge.*nur, solange.*zur besseren Zugänglichkeit ausgebaut|unter der Luftfahrzeugberechtigung zur besseren Zugänglichkeit .*ausgebaut|Komponenten der besseren Zugänglichkeit wegen vorübergehend auszubauen/,
  )
  if (!permit) return
  const excluded = find(
    /Kontrollverfahren (?:ist )?(?:nicht vorgesehen|ausgeschlossen|entfällt)|kein Kontrollverfahren|ohne (?:jede )?Kontrolle/i,
  )
  if (excluded) {
    add("finding", excluded, permit)
    return
  }
  const order = find(
    /prüft vor Ausbau den Arbeitsauftrag|Aus- und Einbau muss.*Arbeitsbericht.*vor Durchführung der Arbeiten.*ändern/,
  )
  const control = order ?? generalOrder
  const stop = find(/darf die Arbeiten nicht fortsetzen.*zusätzliche Instandhaltung/)
  for (const l of lines) {
    const s = l.text
    if (
      /(?:Zusatzarbeiten|zusätzliche Instandhaltung) außerhalb der Luftfahrzeugunterlagen (?:ist|sind) (?:zulässig|erlaubt)/i.test(
        s,
      )
    )
      add("finding", l, permit)
    if (
      order &&
      /(?:Zusatzarbeiten|zusätzliche Instandhaltung) außerhalb der Luftfahrzeugunterlagen (?:ist|sind|bleibt|bleiben) (?:unzulässig|ausgeschlossen)/i.test(
        s,
      )
    )
      add("clear", l, order, permit)
    if (
      order &&
      stop &&
      /keine zusätzliche Instandhaltung erforderlich.*nicht in den Instandhaltungsunterlagen des Luftfahrzeugs beschrieben/.test(
        s,
      )
    )
      add("clear", l, order, stop, permit)
    if (
      /Instandhaltung muss in Übereinstimmung mit den Instandhaltungsunterlagen des Luftfahrzeugs.*sofern .*aus den Unterlagen der Zelle verwiesen wird.*der Komponenten erfolgen/.test(
        s,
      )
    )
      add(control ? "clear" : "open", l, permit, ...(control ? [control] : []))
  }
}
export function aircraftAccess(input, regulations) {
  if (regulations.subject !== "CAE") return []
  const term = "aircraftControl",
    facts = []
  const active = input.lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  const generalOrder = active.find((l) =>
    /für jede Instandhaltung .*vor Beginn der Arbeiten .*schriftlicher Arbeitsauftrag/i.test(l.text),
  )
  for (const lines of Object.values(Object.groupBy(active, (l) => l.section)))
    access(lines, (status, ...sources) => facts.push({ term, status, sources }), generalOrder)
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V49",
      terms: [term],
      applies: (r) =>
        r.text.includes("Kontrollverfahren") && r.text.includes("außerhalb von Anlage I(b) ausschließen"),
      messages: {
        clear: "Zweck und zulässige Arbeiten sind begrenzt.",
        finding: "Die Kontrolle entfällt oder Arbeiten außerhalb der Unterlagen sind zugelassen.",
        open: "Die Kontrolle ist unklar oder die Verfahrensangaben widersprechen sich.",
      },
    },
  ])
}
