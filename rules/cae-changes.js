import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const CAE_CHANGES = {
  K62: {
    version: 2,
    mode: "local",
    aspect: "conditions",
    name: "Vorabmitteilung",
    question: "Meldet die CAO genehmigungspflichtige Änderungen vor Umsetzung?",
    explanation:
      "Mitteilungszeitpunkt oder vorherige Genehmigung prüfen. Die Zuordnung der einzelnen Änderungen bleibt getrennt.",
  },
  V36: {
    version: 2,
    mode: "local",
    aspect: "completeness",
    name: "Interne Änderungskontrolle",
    question: "Beschreibt das CAE Prüfung und Freigabe sonstiger Änderungen?",
    explanation:
      "Direkte Verfahren und ausdrücklich einbezogene Prüfschritte gemeinsam auswerten. Arbeitsumfang und Meldefrist getrennt prüfen.",
  },
}
function notice({ text, title }, clause) {
  const explicit = text.replaceAll(" ", "").includes(clause)
  const scope =
    /Genehmigungspflichtige Änderungen/i.test(title) ||
    /Änderungen (?:in der Organisation|(?:dieses|am) Handbuch)/i.test(text)
  if (!explicit && !scope) return
  if (
    /Änderungen .*bedürfen der vorherigen Genehmigung durch die Genehmigungsbehörde|Änderungen sind dem LBA .*mitzuteilen und bedürfen vor ihrer Umsetzung .*der Genehmigung/.test(
      text,
    )
  )
    return "clear"
  if (
    !explicit ||
    !/meldet|mitzuteilen|notifies/i.test(text) ||
    !/LBA|Luftfahrt-Bundesamt|zuständigen? Behörde|competent authority/i.test(text)
  )
    return
  if (/nicht erst nach|not (?:only )?after/i.test(text)) return "open"
  if (
    /(?:nach|nicht vor) (?:der )?(?:Änderung|Durchführung|Umsetzung)|(?:after|not before) implementation/i.test(
      text,
    )
  )
    return "finding"
  if (/vor (?:der )?(?:Änderung|Durchführung|Umsetzung)|before implementation/i.test(text))
    return /nicht|keine?|never|\bnot\b/i.test(text) ? "open" : "clear"
}
function control(lines, view, clause, add) {
  for (const l of lines) {
    const s = l.text
    if (s.replaceAll(" ", "").includes(clause)) {
      if (
        /ohne interne Kontrolle|verzichtet .*auf jede Kontrolle|without internal control|nicht kontrolliert|niemand prüft (?:die )?(?:Regel)?Konformität|not checked for compliance/i.test(
          s,
        )
      ) {
        add("finding", l)
        continue
      }
      if (
        /prüft .*Konformität .*dokumentiert die Freigabe|prüft .*Regelkonformität .*gibt sie schriftlich frei|checked for compliance and released in writing/i.test(
          s,
        )
      )
        add(/nicht|niemand|keine?|\bnot\b/i.test(s) ? "open" : "clear", l)
      if (/sonstigen Änderungen .*internen Kontrollverfahren/i.test(s)) {
        const check = lines.find((p) => /Vier-Augen-Prinzip zu prüfen/i.test(p.text))
        const sign = lines.find((p) => /gibt die Revision durch seine Unterschrift frei/i.test(p.text))
        if (check && sign) add("clear", l, check, sign)
      }
    }
    const ref = s.match(
      /Änderungen werden nach Kapitel ([\w.]+) .*ohne die Prüfung und Unterschrift des LBA/i,
    )?.[1]
    if (!ref || !lines.some((p) => p.text.replaceAll(" ", "").includes(clause))) continue
    const steps = view.revisionSteps(ref)
    const check = steps.find((p) => /Änderungen durch den .*Betriebsleiter geprüft/i.test(p.text))
    const sign = steps.find((p) => /Handbuch durch den .*Betriebsleiter unterschrieben/i.test(p.text))
    if (check && sign) add("clear", l, check, sign)
  }
}
export function caeChanges(input, regulations, rule) {
  const prior = rule === "K62",
    term = prior ? "priorNotice" : "changeControl"
  const req = regulations.requirements[term]
  const clause = req?.text.match(/CAO\.A\.\d+\([ab]\)/)?.[0]
  if (!clause || regulations.subject !== "CAE") return []
  const facts = [],
    add = (status, ...sources) => facts.push({ term, status, sources })
  const active = input.lines.filter(
    (l) =>
      !obsoleteChart(l.title) &&
      !/:note\d+$/.test(l.id) &&
      !/Entwurf|früher|stattdessen|draft|Ausnahmefall/i.test(l.text),
  )
  for (const lines of Object.values(Object.groupBy(active, (l) => l.section))) {
    if (!prior) {
      control(lines, input.view, clause, add)
      continue
    }
    for (const l of lines) {
      const status = notice(l, clause)
      if (status) add(status, l)
    }
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule,
      terms: [term],
      applies: (r) =>
        prior
          ? r.text.includes("vor der Änderung mitteilen")
          : r.text.includes("Kontrolle sonstiger Änderungen"),
      messages: {
        clear: prior
          ? "Vorabmitteilung oder vorherige Genehmigung ist vorgesehen."
          : "Prüfung und Freigabe sind beschrieben.",
        finding: prior
          ? "Die vorgeschriebene Vorabmitteilung ist ausgeschlossen."
          : "Das Verfahren schließt eine interne Kontrolle aus.",
        open: "Die Verfahrensangaben widersprechen sich.",
      },
    },
  ])
}
