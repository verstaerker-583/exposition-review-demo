import { evidenceTasks } from "./evidence-tasks.js"
import { validName, obsoleteChart } from "./management.js"

export const EVALUATION = {
  V33: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Prüfprogramme nach Teil 21",
    question: "Sind Berechtigte, Entwicklung, Untersuchungen und Berichterstellung beschrieben?",
    explanation:
      "Nur Verfahren zum Zusatzrecht prüfen. Standläufe, gewöhnliche Lufttüchtigkeitsprüfungen und Instandhaltungsprogramme abgrenzen.",
  },
  K56: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Voraussetzungen für Prüfprogramme",
    question: "Sind die erforderlichen Rechte, Personalbedingungen und Aufzeichnungen vorgesehen?",
    explanation:
      "Grundrechte der Organisation, persönliche Berechtigung und Aufbewahrung eigenständig anhand der jeweiligen Vorschrift bewerten.",
  },
  K57: {
    version: 1,
    mode: "local",
    aspect: "roles",
    name: "Genehmigung für das Prüfluftfahrzeug",
    question:
      "Setzt das Zusatzrecht die Genehmigung der Organisation zur Lufttüchtigkeitsprüfung für das betroffene Luftfahrzeug voraus?",
    explanation: "Die persönliche Qualifikation ersetzt die Genehmigung der Organisation nicht.",
  },
}
export const evaluationTerms = {
  V33: ["evaluationList", "program", "investigation", "report"],
  K56: ["evaluationRights", "evaluationPersonnel", "programRetention"],
  K57: ["evaluationAircraft"],
}
const [list, program, investigation, report] = evaluationTerms.V33
const [rights, personnel, retention] = evaluationTerms.K56
const [aircraft] = evaluationTerms.K57
const spec = {
  [list]: /Personal für Prüfprogramme und Untersuchungen auflisten/,
  [program]: /Entwicklung des Prüfprogramms/,
  [investigation]: /Durchführung der im Prüfprogramm vorgesehenen Untersuchungen/,
  [report]: /Ausstellung des Prüfberichts/,
  [rights]: /CAO\.A\.095\(c\)\(1\) oder \(2\)|CAMO\.A\.125\(e\)/,
  [personnel]: /Personal zur Lufttüchtigkeitsprüfung für das betroffene Luftfahrzeug berechtigt/,
  [retention]: /Kopien jedes ausgestellten Prüfprogramms und Prüfberichts aufbewahren/,
  [aircraft]: /Genehmigung zur Prüfung der Lufttüchtigkeit für das betreffende Luftfahrzeug/,
}
const patterns = {
  [list]: [
    /^(?:Liste|Verzeichnis) der Berechtigten für Prüfprogramme und Untersuchungen: (.+?) – .+\.$/,
    /Liste für Prüfprogramme und Untersuchungen führen wir nicht/,
  ],
  [program]: [
    /entwickelt das Prüfprogramm nach 21L?\.A\.\d+\([dh]\) aus .*Nachweisen und legt Prüfschritte und Kriterien fest/,
    /Entwicklung des Prüfprogramms nach .+ ist kein Verfahren vorgesehen/,
  ],
  [investigation]: [
    /führt jede Untersuchung nach dem Prüfprogramm durch und dokumentiert Methode, Ergebnis und Abweichungen/,
    /Untersuchungen nach dem Prüfprogramm erfolgen ohne festgelegtes Verfahren/,
  ],
  [report]: [
    /erstellt den Prüfbericht nach .+ aus den Untersuchungsergebnissen, unterzeichnet ihn und gibt ihn dem Antragsteller/,
    /kein Verfahren zur Ausstellung des Prüfberichts nach/,
  ],
  [rights]: [/^Voraussetzung ist die Berechtigung nach/, /^Auf die Berechtigung nach .* wird verzichtet/],
  [personnel]: [
    /Alle Aufgaben nach .+ übernimmt nur ARS mit Berechtigung für das betreffende Luftfahrzeug/,
    /Personal ohne ARS-Berechtigung für das betreffende Luftfahrzeug darf alle Aufgaben nach/,
  ],
  [retention]: [
    /archiviert Kopien jedes Prüfprogramms und Prüfberichts nach/,
    /vernichtet alle Kopien der Prüfberichte nach .* sofort nach Ausgabe/,
  ],
  [aircraft]: [
    /führt das Prüfprogramm für .+ nur mit eigener Genehmigung zur Prüfung der Lufttüchtigkeit dieses Musters durch/,
    /führt das Prüfprogramm für .+ auch ohne eigene Genehmigung zur Prüfung der Lufttüchtigkeit dieses Musters durch/,
  ],
}
function classify(term, text, req) {
  if (term === rights && !text.includes(req.text.match(spec[term])?.[0])) return
  if ([program, report, retention].includes(term) && !/(?:21\.A\.174\(d\)|21L\.A\.143\(h\))/.test(text))
    return
  const [yes, no] = patterns[term]
  if (no.test(text)) return "finding"
  const match = yes.exec(text)
  if (match && (term !== list || validName(match[1]))) return "clear"
}
export function evaluationEvidence(lines) {
  const active = lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  const partial = active.find((l) => /(?:berechtigt|autorisiert).+Prüfprogramme.+Teil[ -]21/.test(l.text))
  const denied = active.find((l) =>
    /Kein Recht und kein Antrag nach CAMO\.A\.125\(g\).*ohne Vorhaben nach 21\.A\.174\(d\) oder 21L\.A\.143\(h\)|neither hold nor request the privilege under CAMO\.A\.125\(g\).*No project under 21\.A\.174\(d\) or 21L\.A\.143\(h\)/i.test(
      l.text,
    ),
  )
  const claims = active.filter((l) =>
    /(?:nutzen das Zusatzrecht|beansprucht das Recht) nach (?:CAO\.A\.095\(c\)\(3\)|CAMO\.A\.125\(g\))/.test(
      l.text,
    ),
  )
  return { active, partial, denied, claims }
}
function evidence(data, term, req, cae) {
  const { active, partial, denied, claims } = data
  const own = claims.filter((c) => c.text.includes(cae ? "CAO.A.095(c)(3)" : "CAMO.A.125(g)"))
  if (!cae && denied) return [{ term, status: own.length ? "open" : "clear", sources: [denied, ...own] }]
  const facts = []
  for (const line of active) {
    const claim = own.find((c) => c.section === line.section)
    if (!claim) continue
    const status = classify(term, line.text, req)
    if (status) facts.push({ term, status, sources: [line, claim] })
  }
  if (cae && partial && !facts.length) {
    const links = active.filter(
      (l) =>
        (l.section === partial.section && l.context?.includes("Erstellung")) ||
        /Prüfprogramm und die darin beschriebenen Untersuchungen|Prüfprogramm werden die Tätigkeiten angegeben/.test(
          l.text,
        ),
    )
    facts.push({ term, status: "open", sources: [partial, ...links] })
  }
  if (!facts.length && own.length) facts.push({ term, status: "open", sources: own })
  return facts
}
export function evaluation(input, regulations, selected) {
  if (regulations.regime !== "EASA") return []
  const cae = regulations.subject === "CAE"
  const data = input.view.evaluationEvidence()
  const rules = selected ? [selected] : Object.keys(evaluationTerms)
  const groups = rules.map((rule) => ({
    rule,
    terms: evaluationTerms[rule],
    applies: (r, t) => spec[t].test(r.text),
    messages: {
      clear: "Die geforderte Angabe ist ausdrücklich belegt.",
      finding: "Die Vorgabe wird ausdrücklich ausgeschlossen.",
      open: "Die Teilangaben belegen die Anforderung nicht eindeutig.",
    },
  }))
  const facts = groups.flatMap((g) =>
    g.terms.flatMap((t) => {
      const r = regulations.requirements[t]
      return r && g.applies(r, t) && r.when.includes(cae ? "CAO.A.095(c)(3)" : "CAMO.A.125(g)")
        ? evidence(data, t, r, cae)
        : []
    }),
  )
  const tasks = evidenceTasks(input.document, regulations, facts, groups)
  if (!cae && data.denied)
    for (const task of tasks)
      if (task.verdict === "clear")
        task.assessment.reason = "Nicht anwendbar · Kein Vorhaben nach Teil 21 oder Teil 21 Leicht."
  return tasks
}
