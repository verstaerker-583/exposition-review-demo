import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const SAFETY_POLICY = {
  K45: {
    version: 3,
    mode: "local",
    aspect: "roles",
    name: "Sicherheitsverantwortung",
    question: "Bleibt die unmittelbare Verantwortung für die Sicherheit beim Accountable Manager?",
    explanation: "Die Übertragung einzelner Sicherheitsaufgaben ändert die Verantwortung nicht.",
  },
  V28: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Sicherheitsrichtlinie",
    question: "Sind konkrete Grundsätze zur Sicherheit festgelegt?",
    explanation:
      "Den Sicherheitsgrundsätze oder verbindliche Verbesserungsziele mit konkreten Maßnahmen belegen.",
  },
  K46: {
    version: 2,
    mode: "local",
    aspect: "conditions",
    name: "Sicherheitsgrundsätze",
    question: "Passen Arbeitsstopp, Meldeschutz und Lernen aus Fehlern zur Sicherheitsrichtlinie?",
    explanation:
      "Ausdrückliche Anweisungen zum selben Grundsatz vergleichen. Bei fehlendem Vergleichsbeleg bleibt der Teilaspekt offen.",
  },
}
const account = "safetyAccountability",
  policy = "safetyPolicy",
  consistency = "safetyPrinciples"
function accountable(text) {
  const direct = /\b(?:AM|accountable manager|verantwortliche[rn]? Betriebsleiter(?:in)?)\b/i.test(text)
  if (!direct) return
  if (
    !/\b(?:not|never|nicht)\b/i.test(text) &&
    /relinquishes (?:all |direct )?safety accountability|gibt die unmittelbare Sicherheitsverantwortung ab|(?:delegates?|transfers?|assigns?) (?:the |his |her )?(?:direct |ultimate |overall )?safety accountability to|überträgt die unmittelbare Sicherheitsverantwortung an|no longer (?:holds|retains) (?:ultimate |direct )?safety accountability/i.test(
      text,
    )
  )
    return "finding"
  if (
    /(?:retains?|holds?|holding) (?:the )?(?:direct |ultimate |overall )safety accountability|(?:remains|is) directly accountable for safety|behält die unmittelbare Sicherheitsverantwortung|trägt die letzte Verantwortung für die Sicherheit/i.test(
      text,
    ) &&
    !/\b(?:not|never|nicht)\b/i.test(text)
  )
    return "clear"
}
function provisions(lines, add) {
  const principles = [
    [
      /Sicherheit geht vor |safety policy (?:prioritises safety over|gives safe operation priority over)/i,
      /Bei (?:akuter Gefahr wird die Arbeit eingestellt|möglicher schwerer Folge oder wahrscheinlichem Schaden stoppt die Tätigkeit)|Immediate danger requires work to stop|High severity or likely harm stops the task/i,
      /bei akuter Gefahr muss die Arbeit fortgesetzt werden|in immediate danger work must continue/i,
    ],
    [
      /schützen redliche Meldungen|protect good-faith reports/i,
      /Redliche Meldungen bleiben straffrei|Good-faith reports are never punished/i,
      /Jede redliche Meldung führt zu einer Strafe|Every good-faith report is punished/i,
    ],
    [
      /lernen aus Fehlern und verbessern|(?:learn from errors and |feedback and )improve controls/i,
      /nach Fehlern prüfen wir die Wirksamkeit der Korrekturmaßnahmen|veranlasst sie Ursachenanalyse, Nachkontrolle und Unterweisung|after errors we verify the effectiveness of corrective actions|checks effectiveness.+reopens ineffective measures/i,
      /verbieten Korrekturmaßnahmen nach Fehlern|Corrective action after errors is prohibited/i,
    ],
  ]
  for (const l of lines) {
    const t = l.text
    if (
      /keine Sicherheitsrichtlinie|Sicherheitspolitik ist nicht festgelegt|have no safety policy|safety policy is missing/i.test(
        t,
      )
    )
      add(policy, "finding", l)
    if (
      /Sicherheit geht vor |safety policy (?:prioritises safety over|gives safe operation priority over)/i.test(
        t,
      ) &&
      /darf unsichere Arbeit stoppen|anyone (?:can|may) stop (?:unsafe work|a job)/i.test(t)
    ) {
      add(policy, "clear", l)
    }
    if (/We are committed to .+constantly improve.+allocation of resources.+safety performance/i.test(t))
      add(policy, "clear", l)
  }
  for (const [claim, yes, no] of principles) {
    const policies = lines.filter((l) => claim.test(l.text))
    if (!policies.length) continue
    const controls = lines.filter((l) => yes.test(l.text) || no.test(l.text))
    if (!controls.length) add(consistency, "open", ...policies)
    for (const l of controls) add(consistency, no.test(l.text) ? "finding" : "clear", l, ...policies)
  }
}
export function safetyPolicy(input, regulations) {
  const advisory = /Sollvorgabe/u.test(regulations.requirements[account]?.text)
  const lines = activeProcedure(input),
    facts = []
  function add(term, status, ...sources) {
    facts.push({ term, status, sources })
  }
  for (const l of lines) {
    const status = accountable(l.text)
    if (status) add(account, advisory && status === "finding" ? "open" : status, l)
    if (/trage unmittelbar die letzte Verantwortung für die Sicherheit/.test(l.text)) {
      const signed = lines.find(
        (r) => r.section === l.section && /^Gez\. .+, verantwortliche Betriebsleiterin/.test(r.text),
      )
      if (signed) add(account, "clear", l, signed)
    }
  }
  provisions(lines, add)
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "K45",
      terms: [account],
      applies: (req) => /unmittelbare Sicherheits(?:rechenschaftspflicht|verantwortung)/i.test(req.text),
      messages: {
        clear: "Die Leitung behält die unmittelbare Verantwortung.",
        finding: "Die Leitung gibt die Sicherheitsverantwortung ausdrücklich ab.",
        open: advisory
          ? "Eine Abgabe der unmittelbaren Verantwortung ist beschrieben."
          : "Die Angaben zur Verantwortung widersprechen einander.",
      },
    },
    {
      rule: "V28",
      terms: [policy],
      applies: (req) => /Sicherheitsrichtlinien der Organisation angeben/.test(req.text),
      messages: {
        clear: "Konkrete Sicherheitsgrundsätze sind belegt.",
        finding: "Das Handbuch bezeichnet die Richtlinie ausdrücklich als fehlend.",
        open: "Die Aussagen zur Richtlinie widersprechen einander.",
      },
    },
    {
      rule: "K46",
      terms: [consistency],
      applies: (req) => /Grundsätzen der Organisation zur Sicherheit abgleichen/.test(req.text),
      messages: {
        clear: "Die Anweisungen stimmen mit den geprüften Sicherheitsgrundsätzen überein.",
        finding: "Die Anweisung widerspricht der Sicherheitsrichtlinie.",
        open: "Die Belege sind unvollständig oder widersprüchlich.",
      },
    },
  ])
}
