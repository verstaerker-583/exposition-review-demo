import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
import { quantity } from "./normalize.js"
export const CAE_COVERAGE = {
  V48: {
    version: 2,
    mode: "local",
    aspect: "completeness",
    name: "Verfahren nach Teil-CAO",
    question:
      "Sind interne Kontrolle, Instandhaltung, Führung und Prüfung der Lufttüchtigkeit im Zusammenhang beschrieben?",
    explanation:
      "Bei kombiniertem Arbeitsumfang die Verfahren und den externen Meldeweg zusammen prüfen. Ausdrückliche Meldefristen der Organisation ab Kenntnis gesondert vergleichen.",
  },
}
const steps = [
  /kontrolliert alle Verfahren jährlich im internen Audit|regelmäßige innerbetriebliche Prüfungen vom Beauftragten|Innerbetriebliche Prüfungen .*anhand der Checkliste/i,
  /prüft die erledigten Arbeiten und dokumentiert die Freigabe|Fremdkörperkontrolle stellt das CS eine Freigabebescheinigung|Freigabebescheinigung muss vor dem Flug nach Vollendung aller Instandhaltungsarbeiten/i,
  /überwacht die Fälligkeiten und prüft das AMP jährlich|AMP muss .*mindestens einmal jährlich auf seine Wirksamkeit|Überprüfung wird bei von der CAO erstellten AMPs .*durch den Leiter/i,
  /prüft Unterlagen und Luftfahrzeug|Vollständigkeit und Aktualität der Unterlagen .*Lufttüchtigkeitsprüfbericht|Prüfung wird anhand der Checkliste des Prüfberichtes/i,
  /dokumentiert das Ergebnis und stellt erst nach Mängelbehebung das ARC aus|alle Beanstandungen behoben wurden|Sind alle notwendigen Prüfungen zur Zufriedenheit abgeschlossen.*Unterschrift des Prüfberichtes/i,
]
function lateReport(line, normalized, hours) {
  const s = line.text
  if (
    !Number.isFinite(hours) ||
    !/376\/2014/.test(s) ||
    !/\b(?:CAO|Organisation)\b/i.test(s) ||
    !/meldepflichtig|Pflichtmeldung|Art(?:ikel|\.) 4/i.test(s) ||
    /außergewöhnlich|Ausnahme|freiwillig|Folgemeldung|Meldeperson/i.test(s)
  )
    return false
  const limit = quantity(String(hours), "Stunden").value
  return normalized(line).amounts.some(
    ({ dimension, value, index, raw }) =>
      dimension === "minute" &&
      value > limit &&
      /(?:binnen|innerhalb von|spätestens nach) $/i.test(s.slice(0, index)) &&
      /^ (?:ab|nach) (?:der )?Kenntnis(?:nahme)?\b/i.test(s.slice(index + raw.length)),
  )
}
const authority = /(?:^|an )(?:das LBA|die (?:EASA|(?:zuständige )?Behörde)|das Luftfahrt-Bundesamt)/i
function reporting(lines, normalized, hours) {
  const sources = []
  for (const section of Object.values(Object.groupBy(lines, (l) => l.section))) {
    for (const [i, report] of section.entries()) {
      if (!/meldet .*Ereignisse|leitet die Meldung|Meldung (?:geht|erfolgt)/i.test(report.text)) continue
      if (/keine?|nicht|nur intern/i.test(report.text)) continue
      const recipient = /(?:geht|erfolgt)(?: an)?$/i.test(report.text) ? section[i + 1] : report
      if (!recipient || !authority.test(recipient.text)) continue
      if (lateReport(report, normalized, hours)) return { late: report }
      sources.push(report, recipient)
    }
  }
  return { sources }
}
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
  const hours = regulations.requirements[term]?.reportingHours
  const { late, sources } = reporting(active, input.normalized, hours)
  const excluded = active.find((l) =>
    /für meldepflichtige Ereignisse .*kein Verfahren|keine Meldung an die (?:zuständige )?Behörde|externe Meldungen (?:entfallen|sind ausgeschlossen)|meldet meldepflichtige Ereignisse (?:nur intern|nicht an (?:das LBA|die Behörde))/i.test(
      l.text,
    ),
  )
  const denial = late ?? excluded
  if (denial) facts.push({ term, status: "finding", sources: [denial] })
  else if ((explicit || combined) && evidence.every(Boolean))
    facts.push({
      term,
      status: sources.length ? "clear" : "open",
      sources: [...(explicit ? [explicit] : scope), ...new Set([...evidence, ...sources])],
    })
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
        finding: late
          ? "Die Meldefrist der Organisation ab Kenntnis überschreitet die zulässige Dauer."
          : "Das Handbuch schließt erforderliche Verfahren aus.",
        open: "Der externe Meldeweg ist unklar oder die Verfahrensangaben widersprechen sich.",
      },
    },
  ])
}
