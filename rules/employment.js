import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const EMPLOYMENT = {
  K60: {
    version: 1,
    mode: "local",
    aspect: "roles",
    name: "Personalunion",
    question: "Ist derselbe Betriebsleiter für CAMO und Luftfahrtunternehmen zuständig?",
    explanation: "Personalunion bei eigener Betriebsgenehmigung prüfen.",
  },
  K59: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Benennung und Beschäftigung",
    question: "Gelten Einzelbenennung und Zustimmung bei Beschäftigung im Instandhaltungsbetrieb?",
    explanation:
      "Eigene Zulassung und Gruppenvertrag getrennt auswerten. Funktion, Auftraggeber und zuständige Behörde abgleichen.",
  },
}
export const employmentTerms = {
  K60: ["accountableManagerIdentity"],
  K59: ["responsibleIndividual", "groupIndependence", "independence"],
}
function appointment(text, term) {
  if (term === "accountableManagerIdentity") {
    if (
      !/CAMO und Luftfahrtunternehmen haben nach ORO\.GEN\.210\(a\)|Under ORO\.GEN\.210\(a\) the CAMO and air carrier have/i.test(
        text,
      )
    )
      return
    if (/denselben verantwortlichen Betriebsleiter|the same accountable manager/i.test(text)) return "clear"
    if (/verschiedene verantwortliche Betriebsleiter|different accountable managers/i.test(text))
      return "finding"
  }
  if (
    term === "responsibleIndividual" &&
    /verantwortliche Betriebsleiter benennt für Führung und Überwachung der Lufttüchtigkeit|accountable manager appoints .* for management and supervision of continuing airworthiness/i.test(
      text,
    )
  ) {
    if (/nur eine Gruppe ohne Einzelzuständigkeit|only a group without individual responsibility/i.test(text))
      return "finding"
    if (
      /benennt für Führung und Überwachung der Lufttüchtigkeit eine zuständige Einzelperson|appoints one designated person/i.test(
        text,
      )
    )
      return "clear"
  }
}
function consent(text, req, defense, group) {
  const clause = req.when.match(/(?:DEMAR )?CAMO\.A\.305\([ab]\)\(\d\)/)?.[0]
  if (!clause || !text.includes(clause) || !/(Beschäftigung nach|Employment under)/i.test(text)) return
  if (!(defense ? /DEMAR-145/ : /(?:Part|Teil)-145/).test(text)) return
  const by = text.match(
    /(?:Auftraggeber |contractor of the )(Operator|CAMO|betreibende Organisation|Betreiber)\b/i,
  )?.[1]
  if (!by || (!defense && group !== /^CAMO$/i.test(by))) return
  const authority = defense
    ? /Zustimmung (?:des )?LufABw|consent of LufABw/i
    : /Zustimmung der zuständigen Behörde|consent of the competent authority/i
  if (!authority.test(text) || /Ausnahme|except/i.test(text)) return "open"
  if (/auch ohne ausdrücklicher? Zustimmung|even without express consent/i.test(text)) return "finding"
  if (/nur mit ausdrücklicher Zustimmung|only with express consent/i.test(text)) return "clear"
}
function scope(text, group, license) {
  if (group) {
    if (/keinen Gruppenvertrag nach M\.A\.201\(ea\)|no group contract under M\.A\.201\(ea\)/i.test(text))
      return "excluded"
    if (/im Gruppenvertrag nach M\.A\.201\(ea\)|under a group contract per M\.A\.201\(ea\)/i.test(text))
      return "active"
  } else if (license && text.includes(license)) {
    if (
      /Beide Unternehmen arbeiten ohne Betriebsgenehmigung|Neither company holds an operating licence|Die CAMO hat keine Betriebsgenehmigung|The CAMO has no operating licence/i.test(
        text,
      )
    )
      return "excluded"
    if (/CAMO ist ein zugelassenes Luftfahrtunternehmen|CAMO is a licensed air carrier/i.test(text))
      return "active"
  }
}
export function employment(input, regulations) {
  const lines = activeProcedure(input),
    defense = regulations.regime === "DEMAR",
    facts = [],
    excluded = new Set()
  for (const term of Object.values(employmentTerms).flat()) {
    const req = regulations.requirements[term]
    if (!req) continue
    const group = term === "groupIndependence",
      license = req.when.match(/\d{4}\/\d{4}/)?.[0]
    if (!defense && !(group ? req.when.includes("M.A.201(ea)") : license)) continue
    const relevant = defense ? [] : lines.filter((l) => scope(l.text, group, license))
    const off = relevant.filter((l) => scope(l.text, group, license) === "excluded")
    if (off.length) {
      const status = off.length === relevant.length ? "clear" : "open"
      if (status === "clear") excluded.add(term)
      facts.push({ term, status, sources: relevant })
      continue
    }
    if (!defense && !relevant.length) continue
    for (const l of lines) {
      const status = /independence/i.test(term)
        ? consent(l.text, req, defense, group)
        : appointment(l.text, term)
      if (status) facts.push({ term, status, sources: [l, ...relevant] })
    }
  }
  const tasks = evidenceTasks(
    input.document,
    regulations,
    facts,
    Object.entries(employmentTerms).map(([rule, terms]) => ({
      rule,
      terms,
      applies: (req) => /ausdrücklicher Zustimmung|ORO\.GEN\.210\(a\)|eine Person für Führung/.test(req.text),
      messages: {
        open: "Anwendungsbereich oder Zustimmung ungeklärt.",
        clear: "Die Regelung deckt die Bedingung ab.",
        finding: "Die Regelung widerspricht der Bedingung.",
      },
    })),
  )
  for (const t of tasks)
    if (excluded.has(t.term))
      t.assessment.reason =
        "Nicht anwendbar · " +
        (t.term === "groupIndependence"
          ? "Kein Gruppenvertrag nach M.A.201(ea)."
          : "Die CAMO hat keine eigene Betriebsgenehmigung als Luftfahrtunternehmen.")
  return tasks
}
