import { statements } from "./statements.js"
import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const SAFETY_POLICY = {
  assignSafetyAccountability: {
    title: "Sicherheitsverantwortung der Betriebsleitung",
    version: 11,
    mode: "mixed",
  },
  verifySafetyPolicy: { title: "Sicherheitsrichtlinie", version: 1, mode: "local" },
  implementSafetyPolicy: {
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
const manager = /\b(?:AM|[Aa]ccountable [Mm]anagers?|[Vv]erantwortliche[rsnm]? Betriebsleiter(?:in|s)?)\b/
const relinquish =
  /(?<!\p{L})(?:delegat(?!ion)|transfer|assign|relinquish|übertr(?!agung)|delegier|ab(?:zu)?geb|abgibt|abtritt|tritt .+ ab\b|gibt .+ ab\b|abzutreten|übergeh|wechselt|geht .+ (?:auf|an) |aufzugeben|abtreten|freizustellen|abzulösen|verlager|herauslös|enden|in place of|entfällt|trennung|entlast|ablös|entbind|entbund|befrei|freigestellt|exempt|reliev|release|exclude|untersag|verbiet)/iu
// Require an assertion of ownership. A nominal reference may describe
// options, proposals or even the content of a rejected policy.
const retain =
  /\b(?:(?:retain|hold|remain|stay|keep|rest)(?:s|ing)?|lies?|behält|behalten|bleibt|bleiben|verbleibt|verbleiben|trägt|tragen?|liegt|directly accountable|answer directly|rechenschaftspflichtig|no direct accountability|keine Rechenschaft|Rechenschaft .+abzulegen|unmittelbar .+verantwortlich)\b/i
const responsibility = {
  role: manager,
  object: /\b(?:safety|Sicherheit(?:sverantwortung|sverantwortlich\w*|srechenschaftspflicht)?)\b/i,
  action: retain,
  deny: relinquish,
}
const direct = /\b(?:direct(?:ly)?|ultimate|overall|final|all safety|direkt\w*|unmittelbar\w*|letzt\w*)\b/i
const liability =
  /accountability|accountable for|answer (?:directly )?for|verantwortung|verantwortlich\b|rechenschaft/i
const regulation = /\b(?:DEMAR|Sollvorgabe|Sollbestimmung|Sollregel)\b/i
const directive =
  /\b(?:vorgeschrieben|schreib|verlang|forder|gemäß|nach|muss|müssen|soll|vorgabe|verpflicht|zwingend|weise?n?\b|ausdrücklich|bestimm|untersag|verbiet|legen|ordne|laut)/i

export function safetyGap(rule, answer, quote) {
  if (rule === "assignSafetyAccountability" && answer === "yes" && !responsibility.object.test(quote))
    return "Das Zitat belegt keine Verantwortung für die Sicherheit."
}

function safetyDuty({ clause, context, negated }) {
  const duty = /\b(?:it|sie|(?:that|this|dies\w*) (?:accountability|Pflicht|Verantwortung))\b/i.test(clause)
    ? context + " " + clause
    : clause
  if (!liability.test(duty) || !(direct.test(duty) || (negated && /Rechenschaft/i.test(duty)))) return false
  // A task-specific delegation says nothing about overall accountability.
  if (
    /accountability for (?!safety\b|CAMO safety)|for safety (?:training|reviews?|meetings?|checks?|audits?|reports?|investigations?|management|promotion)\b|Sicherheitsverantwortung für (?!die (?:CAMO|Organisation))/i.test(
      clause,
    )
  )
    return false
  return true
}

function holdsRole({ clause, sentence, party, context, verb }, personal) {
  const self = personal && /^(?:I|Ich)\b/.test(sentence)
  if (!party && !self) return false
  // A reference to the same duty does not carry its former holder forward.
  if (
    context &&
    party?.input === context &&
    !/^(?:Er|Sie|He|She)\b/i.test(clause) &&
    !sentence.includes(context)
  )
    return false
  const before = party?.input === clause ? clause.slice(0, party.index) : ""
  if (/\b(?:to|an|auf|durch|für|mit) (?:(?:the|den|die|dem) )?$/i.test(before)) return false
  if (/\b(?:instruct|ask|require)\w* .+ to (?:retain|hold|keep|assume)/i.test(clause)) return false
  if (party?.input === clause && party.index < verb.index) {
    const between = clause.slice(party.index + party[0].length, verb.index)
    if (/\b(?:that|dass|the|der|die|ein|eine)\b/i.test(between) && !liability.test(between)) return false
  }
  return true
}

function confirmedHolder({ clause, party, verb }) {
  const before = party?.input === clause ? clause.slice(0, party.index) : ""
  // With an inverted subject, bind the holder to the predicate. A
  // possessive or a comparison with the manager is not an assignment.
  if (
    before &&
    verb.index < party.index &&
    !/\b(?:bei(?:m)?|with|by|trägt|tragen|bleibt|behält|ist|hat) (?:dem |der |die |the |our )?$/i.test(before)
  )
    return false
  return true
}

function misstatesGuidance(sentence, context) {
  return (
    regulation.test(sentence + " " + context) &&
    directive.test(sentence) &&
    !/abweich|entgegen|anders als|trotz|ungeachtet/i.test(sentence)
  )
}

function* accountability(text, advisory, signed) {
  const personal = signed || /\bI, [^.]+\baccountable manager,/i.test(text)
  for (const claim of statements(text, responsibility)) {
    const { clause, sentence, context, negated, denied, limited } = claim
    if (!safetyDuty(claim) || !holdsRole(claim, personal)) continue
    if (negated && (/\bwithout\b/i.test(clause) || (relinquish.test(clause) && !retain.test(clause))))
      continue
    if (limited || /\b(?:nur|only)\b/i.test(clause)) yield "open"
    else if (negated || denied) {
      // Only a misstatement of the norm itself contradicts an advisory provision.
      yield advisory && !misstatesGuidance(sentence, context) ? "open" : "finding"
    } else if (/\b(?:may|might|can|kann|darf)\b/i.test(clause)) yield "open"
    else {
      if (!confirmedHolder(claim)) continue
      // An attributed recommendation can reverse the embedded statement.
      if (advisory && regulation.test(sentence)) {
        yield "open"
        continue
      }
      if (
        /\b(?:außerhalb|anstelle|statt|outside|instead|alone|allein|exclusively|ausschließlich)\b/i.test(
          clause,
        )
      )
        yield "open"
      else yield "clear"
    }
  }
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
export function safetyPolicy(input, regulations, ask) {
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
    const signed =
      /\bIch\b/.test(l.text) &&
      lines.find((r) => r.section === l.section && /^Gez\. .+, verantwortliche Betriebsleiterin/.test(r.text))
    for (const status of accountability(l.text, advisory, signed))
      add(account, status, l, ...(signed ? [signed] : []))
  }
  provisions(lines, add)
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "assignSafetyAccountability",
      ask: ask && ((rule, term) => ask(rule, term, advisory)),
      terms: [account],
      applies: (req) => /unmittelbare Sicherheits(?:rechenschaftspflicht|verantwortung)/i.test(req.text),
      messages: {
        clear: "Die Leitung behält die unmittelbare Verantwortung.",
        finding: advisory
          ? "Die Aussage kehrt die Sollvorgabe zur Sicherheitsverantwortung um."
          : "Die unmittelbare Sicherheitsverantwortung liegt ausdrücklich nicht bei der Leitung.",
        open: advisory
          ? "Die Zuordnung der unmittelbaren Verantwortung bleibt offen."
          : "Die Angaben zur Verantwortung widersprechen einander.",
      },
    },
    {
      rule: "verifySafetyPolicy",
      terms: [policy],
      applies: (req) => /Sicherheitsrichtlinien der Organisation angeben/.test(req.text),
      messages: {
        clear: "Konkrete Sicherheitsgrundsätze sind belegt.",
        finding: "Das Handbuch bezeichnet die Richtlinie ausdrücklich als fehlend.",
        open: "Die Aussagen zur Richtlinie widersprechen einander.",
      },
    },
    {
      rule: "implementSafetyPolicy",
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
