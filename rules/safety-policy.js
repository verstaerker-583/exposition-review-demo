import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const SAFETY_POLICY = {
  K45: { title: "Sicherheitsverantwortung der Betriebsleitung", version: 5, mode: "local" },
  V28: { title: "Sicherheitsrichtlinie", version: 1, mode: "local" },
  K46: {
    title: "Umsetzung der Sicherheitsgrundsätze",
    version: 2,
    mode: "local",
    explanation:
      "Arbeitsstopp, Meldeschutz und Lernen aus Fehlern zählen jeweils nur mit zugehörigem Verfahrensbeleg.",
  },
}
const account = "safetyAccountability",
  policy = "safetyPolicy",
  consistency = "safetyPrinciples"
// Bind the predicate to the accountable manager. A recipient or an assigned task alone proves nothing.
const manager =
  /(?:^|, )(?:(?:the|our|der|die|unser|unsere) )?(?:AM|accountable manager|verantwortlicher? Betriebsleiter(?:in)?)(?: \(AM\))? (.+)/i
const duty =
  /^(?:(?:the|his|her|die|seine|ihre) )?(?:(?:direct|ultimate|overall|final) (?:safety accountability|accountability for safety)|(?:direkte|unmittelbare|letzte) (?:Sicherheitsverantwortung|(?:Verantwortung|Rechenschaftspflicht) für die Sicherheit))\b(?! (?:for|für) )/i
function assignment(action) {
  const predicate = /^(?:is|remains|ist|bleibt) (.+)/i.exec(action)?.[1]
  if (
    predicate &&
    (/^(?:not |no longer )?directly accountable for safety(?:[.!,:]|$| (?:even|at|while|throughout|in|under|regardless|despite)\b)/i.test(
      predicate,
    ) ||
      /^(?:für die Sicherheit (?:nicht (?:mehr )?)?(?:direkt|unmittelbar)|(?:nicht (?:mehr )?)?(?:direkt|unmittelbar) für die Sicherheit) rechenschaftspflichtig/i.test(
        predicate,
      ))
  )
    return /^(?:(?:für die Sicherheit )?nicht|not|no longer)\b/i.test(predicate) ? "finding" : "clear"
  const denied = /^(?:no longer (?:holds|retains)|does not (?:hold|retain)|trägt keine|hat keine) (.+)/i.exec(
    action,
  )
  if (denied && duty.test(denied[1])) return "finding"
  if (/\b(?:not|nicht|niemals|keinesfalls)\b/i.test(action)) return
  const keep = /^(?:holds?|retains?|keeps?|is holding|behält|trägt) (.+)/i.exec(action)
  if (keep && duty.test(keep[1])) return "clear"
  const change =
    /^(?:(?:may|can|shall|must) )?(?:delegates?|transfers?|assigns?|relinquishes|überträgt|delegiert|gibt) (.+)/i.exec(
      action,
    )
  if (!change || (/^gibt /i.test(action) && !/\bab\b/i.test(action))) return
  if (duty.test(change[1]) || /^(?:all |the )?safety accountability\b/i.test(change[1])) return "finding"
}
function accountable(text, self) {
  if (/\?$|\b(?:never|only|nur|unless|außer|except|nicht nur|not only)\b/i.test(text)) return
  if (
    /^(?:die )?(?:unmittelbare|direkte) (?:Sicherheitsverantwortung|Rechenschaftspflicht für die Sicherheit) (?:geht|wechselt) vom (?:AM|verantwortlichen Betriebsleiter|Accountable Manager) (?:auf|an) /i.test(
      text,
    )
  )
    return "finding"
  const subject = duty.exec(text)?.[0]
  if (subject) {
    const owner =
      /^ (?:rests|lies|remains|stays) (not |no longer )?with (?:the |our )?(?:accountable manager|AM)[.!]?$|^ (?:liegt|bleibt) (nicht (?:mehr )?)?beim (?:AM|verantwortlichen Betriebsleiter|Accountable Manager)[.!]?$/i.exec(
        text.slice(subject.length),
      )
    if (owner) return owner[1] || owner[2] ? "finding" : "clear"
  }
  const action = manager.exec(text)?.[1] ?? (self && /^I (.+)/i.exec(text)?.[1])
  if (!action) return
  const parts = action
    .split(/ (?:and|und) /i)
    .map(assignment)
    .filter(Boolean)
  if (parts.length) return parts.every((status) => status === parts[0]) ? parts[0] : "open"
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
  const requirement = regulations.requirements[account]
  const advisory = /Sollvorgabe/u.test(requirement?.text)
  const lines = activeProcedure(input),
    facts = []
  function add(term, status, ...sources) {
    facts.push({ term, status, sources })
  }
  const active = new Set(lines)
  for (const l of input.view.evidence(requirement)) {
    if (!active.has(l)) continue
    const self = /\bI, [^.]+\baccountable manager,/i.test(l.text)
    for (const sentence of l.text.split(/(?<=[.!?;])\s+/)) {
      const status = accountable(sentence, self)
      if (status) add(account, advisory && status === "finding" ? "open" : status, l)
    }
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
        finding: "Die unmittelbare Sicherheitsverantwortung liegt ausdrücklich nicht bei der Leitung.",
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
