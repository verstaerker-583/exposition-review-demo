import { procedureEvidence } from "./procedure-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { activeProcedure } from "./change-evidence.js"

export const SAFETY_REPORTING = {
  checkSafetyReporting: { title: "Internes Sicherheitsmeldesystem", version: 3, mode: "local" },
}
const specs = {
  mandatoryCollection: /Erfassung aller nach CAMO\.A\.160/,
  mandatoryEvaluation: /Bewertung aller nach CAMO\.A\.160/,
  otherCollection: /Sammlung sonstiger Fehler, Beinaheunfälle und intern gemeldeter Gefahren/,
  otherEvaluation: /Bewertung sonstiger Fehler, Beinaheunfälle und intern gemeldeter Gefahren/,
  causes: /Ursachen von Fehlern.+zu ermitteln/,
  factors: /beitragenden Faktoren zu ermitteln/,
  riskTreatment:
    /Ursachen und beitragenden Faktoren im Sicherheitsrisikomanagement gemäß CAMO\.A\.200\(a\)\(3\)/,
  safetyInformation: /bekannten relevanten Informationen.+zu bewerten/,
  safetyDistribution: /bei Bedarf ein Verfahren zur Weitergabe/,
}
export const safetyTerms = Object.keys(specs)
// Only DEMAR CAMO.A.202(c) uses “soll”. Paragraphs (a) and (b) remain mandatory.
const advisory = new Set(["causes", "factors", "riskTreatment", "safetyInformation", "safetyDistribution"])
export function reportingStatus(military, term, status) {
  return military && advisory.has(term) && status === "finding" ? "open" : status
}
function classify(action, object) {
  const collection = /^(?:erfasst|records?)$/i.test(action)
  const assessment = /^(?:bewertet|evaluates?|assess(?:es)?)$/i.test(action)
  if (collection || assessment) {
    const suffix = collection ? "Collection" : "Evaluation"
    if (
      /^(?:nach (?:DEMAR )?CAMO\.A\.160 meldepflichtige[n]? Ereignisse|occurrences reportable under (?:DEMAR )?CAMO\.A\.160)$/i.test(
        object,
      )
    )
      return "mandatory" + suffix
    if (
      /^(?:nicht meldepflichtige Fehler, Beinaheunfälle und intern gemeldete Gefahren|non-mandatory errors, near misses and internally reported hazards)$/i.test(
        object,
      )
    )
      return "other" + suffix
    if (
      assessment &&
      /^(?:relevante[n]? Informationen zu Fehlern, nicht ausführbaren Verfahren, Beinaheunfällen und Gefahren|relevant information about errors, inability to follow procedures, near misses and hazards)$/i.test(
        object,
      )
    )
      return "safetyInformation"
  }
  if (/^(?:ermittelt|identif(?:y|ies))$/i.test(action)) {
    if (
      /^(?:Ursachen von Fehlern, Beinaheunfällen und intern gemeldeten Gefahren|causes of errors, near misses and internally reported hazards)$/i.test(
        object,
      )
    )
      return "causes"
    if (
      /^(?:beitragende Faktoren bei Fehlern, Beinaheunfällen und intern gemeldeten Gefahren|factors contributing to errors, near misses and internally reported hazards)$/i.test(
        object,
      )
    )
      return "factors"
  }
  if (
    /^(?:behandelt|address(?:es)?)$/i.test(action) &&
    /^(?:Ursachen und beitragende Faktoren im Sicherheitsrisikomanagement|causes and contributing factors through safety risk management)$/i.test(
      object,
    )
  )
    return "riskTreatment"
  if (
    /^(?:verteilt|distributes?)$/i.test(action) &&
    /^(?:relevante Sicherheitsinformationen bei Bedarf an alle Betroffenen|relevant safety information to affected staff when needed)$/i.test(
      object,
    )
  )
    return "safetyDistribution"
}
function explicit(text, add) {
  const pair =
    /^(?:Die (?:Sicherheitsstelle|CAMO|Meldestelle|Sicherheitsmanagerin)|Der Sicherheitsmanager|The (?:safety office|CAMO|safety manager|reporting team)) (never |does not )?(\w+) (.+?)( grundsätzlich nicht| ausdrücklich nicht| nicht)?\.$/i.exec(
      text,
    )
  if (!pair) return
  const [, prefix, action, scope, suffix] = pair
  const term = classify(action, scope.replace(/^(?:alle |auch |all )/i, ""))
  if (!term) return
  if (!prefix && !suffix && /^(mandatory|safetyInformation)/.test(term) && !/^(?:alle |all )/i.test(scope))
    return
  add(term, prefix || suffix ? "finding" : "clear")
}
const reporting =
  /safety report|reporting system|internal report|reported (?:events|hazards)|occurrence report|Meldesystem|purpose of .*reporting/i
const cause = /\b(?:causes?|causal|causation|root reasons?|why .*occurred)\b/i
const factor = /\b(?:contribut\w* factors?|factors? contributing|contributing circumstances)\b/i
const riskProcess =
  /\b(?:safety )?risk (?:management|assessment|register|control)|assess\w* (?:or control\w* )?risk/i
const information = /\b(?:information|data|evidence|accounts?|material|details|documents?|findings?)\b/i
const circulation =
  /\b(?:circulat\w*|distribut\w*|disseminat\w*|shar(?:e|ing)\w*|pass\w* on|forward\w*|relay\w*|communicat\w*|issu\w* safety|notif\w*|withhold\w*)\b/i
const limitation =
  /\b(?:not|never|no(?![. ]+\d)|without|omit\w*|except|unless|exclud\w*|disregard\w*|outside (?:the )?(?:scope|risk|safety)|exempt\w*|ignor\w*|unexamined|optional|alone|only|limit\w* .*?to|confine\w*|restrict\w*|set\w* aside|out of|other than|prohibit\w*|withhold\w*|rule\w* out|drop\w*)\b/i
const events =
  /\berrors?\b.+near miss(?:es)?.*hazards?|\b(?:all|every|each|any) (?:reports?|events?|occurrences?)\b/i
const investigate = /\b(?:identif\w*|analys\w*|analyz\w*|investigat\w*|examin\w*|determin\w*|establish\w*)\b/i

function objectiveStatus(clause, complete) {
  const scope = clause.replace(
    /\b(?:not only|without exception|without delay|no later than|not limited to|whether or not|inside and outside|no further action)\b/gi,
    "",
  )
  if (limitation.test(scope)) {
    if (
      /\b(?:irrelevant|not relevant|no bearing|confidential|personal (?:data|details)|anonymi[sz]ed)\b/i.test(
        scope,
      )
    )
      return "open"
    return "finding"
  }
  if (complete) return "clear"
}

// Separate investigation from the subsequent use of its results. A limit
// on one objective need not apply to the others in the same list item.
function investigationGoals(text, add) {
  const actions = text.split(
    /\b(?:and|but|then|while) (?=(?:address|treat|incorporate|manage|consider|enter|keep|pass|exclude|retain|feed|include|apply|record|use|refer|submit|take|transfer|send|forward|handle|assess|do not address)\b)/i,
  )
  const use = actions.findIndex((s) => riskProcess.test(s))
  const analysis = use > 0 ? actions.slice(0, use).join(" and ") : text
  if (investigate.test(analysis)) {
    const parts = analysis.split(
      /(?:\b(?:but|while|and)|,)\s+(?=(?:omit|exclu|disregard|ignore|restrict|limit|confine|leave|skip|do not|never|not (?:the )?(?:causes|contribut)|dropp|rule out))/i,
    )
    for (const [term, subject] of [
      ["causes", cause],
      ["factors", factor],
    ]) {
      const clause = parts.findLast((s) => subject.test(s))
      if (clause) add(term, objectiveStatus(clause, events.test(clause)))
    }
  }
  if (use >= 0) {
    const treatment = actions.slice(use).join(" and ")
    add(
      "riskTreatment",
      objectiveStatus(
        treatment,
        /\b(?:address|treat|include|incorporate|manage|consider|enter)\w*\b/i.test(treatment) &&
          cause.test(text) &&
          factor.test(text) &&
          (use === 0 || !limitation.test(analysis)),
      ),
    )
  }
}

function informationGoals(text, add) {
  const split = text.search(
    /(?:,?\s+(?:and|but)\s+|;\s*|\.\s+)(?=(?:a method to |a procedure to |shall |will |never |do not )?(?:circulat|distribut|disseminat|shar|pass|forward|relay|communicat|issu|notif|withhold|keep|retain|send|restrict|prohibit|no (?:method|procedure)))/i,
  )
  const assessment = split < 0 ? text : text.slice(0, split)
  if (
    /\b(?:evaluat|assess|examin|review|analys|analyz)\w*\b/i.test(assessment) &&
    information.test(assessment)
  ) {
    const status = objectiveStatus(
      assessment,
      /all (?:known[ ,]+)?(?:relevant |available )?information/i.test(assessment) &&
        events.test(assessment) &&
        /procedur/i.test(assessment),
    )
    add("safetyInformation", status)
    if (status === "clear") add("otherEvaluation", status)
  }
  const distribution = split < 0 ? text : text.slice(split)
  if (circulation.test(distribution))
    add(
      "safetyDistribution",
      objectiveStatus(
        distribution,
        /\b(?:necessary|needed|required|as appropriate|need arises|where appropriate)\b/i.test(distribution),
      ),
    )
}

function objectives({ line, via }, add) {
  const { text, context, title } = line
  const local = reporting.test([context, title].join(" "))
  if (!local && !reporting.test([via?.title, via?.text].join(" "))) return
  const record = (term, status) => {
    if (status) add(term, status, local ? [line] : [line, via])
  }
  for (const sentence of text.split(/(?<=[.!?])(?<!No\.)\s+(?=[A-Z])/u)) {
    if (cause.test(sentence) || factor.test(sentence)) investigationGoals(sentence, record)
    if (information.test(sentence)) informationGoals(sentence, record)
  }
}
function process(lines, view, facts) {
  const intake = lines.find((l) =>
    /Erfasst werden auch freiwillige Hinweise, Fehler, Beinaheunfälle, Gefahren und nicht ausführbare Verfahren\.|report errors, hazards, near misses and unworkable instructions directly to/i.test(
      l.text,
    ),
  )
  if (!intake) return
  const link = (term, ...sources) => facts.push({ term, status: "clear", sources: [...new Set(sources)] })
  link("otherCollection", intake)
  const register = lines.find((l) =>
    /registriert jede Meldung mit Zeit|registers mandatory occurrences and voluntary reports separately/i.test(
      l.text,
    ),
  )
  const assess = lines.find((l) =>
    /prüft unverzüglich Gefährdung und Meldepflicht nach (?:DEMAR )?CAMO\.A\.160|evaluates every mandatory and voluntary report .+assesses reporting duties under CAMO\.A\.160/i.test(
      l.text,
    ),
  )
  if (!register || !assess) return
  link("mandatoryCollection", register, assess)
  link("mandatoryEvaluation", assess, register)
  link("otherEvaluation", assess, intake)
  const investigation = lines.find((l) =>
    /untersucht Ursachen und beitragende Faktoren|investigates causes and contributing factors/i.test(l.text),
  )
  if (!investigation) return
  const text = investigation.text
  for (const term of ["causes", "factors"]) link(term, investigation, intake)
  if (/wertet alle verfügbaren Informationen .+ aus\.|assesses all relevant information/i.test(text))
    link("safetyInformation", investigation, intake)
  if (
    /gibt anonymisierte Erkenntnisse an Betroffene weiter|sends anonymised lessons to affected staff and partners/i.test(
      text,
    )
  )
    link("safetyDistribution", investigation, intake)
  const target = /überführt sie in (\d+(?:\.\d+)+),/.exec(text)?.[1]
  const risk = target
    ? view
        .find(
          (p) => p.source.section === target && /bewertet Schwere und Wahrscheinlichkeit/.test(p.source.text),
        )
        .at(0)?.source
    : lines.find((l) => /records severity, likelihood, controls, owner and due date/i.test(l.text))
  if (risk && (target || /enters causes and contributing factors in the risk register/i.test(text)))
    link("riskTreatment", investigation, risk)
}
function linkedReports(input, active, facts) {
  for (const line of input.lines) {
    const target = /^Reports required i\.a\.w\. ([\d.]+) of this exposition/i.exec(line.text)?.[1]
    if (!target || !active.some((l) => l.section === line.section)) continue
    const reports = active.filter((l) => l.section === target)
    const basis = reports.find((l) =>
      /^According to CAMO\.A\.160,.+ reporting of defects.+Safety Management System/.test(l.text),
    )
    const evaluate = reports.find((l) =>
      /responsible to analyze the report, identify potential safety risks and determine whether .+ required iaw CAMO\.A\.160/i.test(
        l.text,
      ),
    )
    const access = active.find(
      (l) => l.section === line.section && /^Reports can be made by any member/i.test(l.text),
    )
    if (basis && access)
      facts.push({ term: "mandatoryCollection", status: "clear", sources: [line, basis, access] })
    if (basis && evaluate)
      facts.push({ term: "mandatoryEvaluation", status: "clear", sources: [evaluate, line, basis] })
  }
}
export function safetyReporting(input, regulations) {
  const military = regulations.regime === "DEMAR"
  const facts = []
  const active = activeProcedure(input)
  for (const item of procedureEvidence(input, regulations, advisory, reporting))
    objectives(item, (term, status, sources) =>
      facts.push({ term, status: reportingStatus(military, term, status), sources }),
    )
  linkedReports(input, active, facts)
  for (const line of active)
    explicit(line.text, (term, status) =>
      facts.push({ term, status: reportingStatus(military, term, status), sources: [line] }),
    )
  for (const section of Object.values(Object.groupBy(active, (l) => l.section)))
    process(section, input.view, facts)
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "checkSafetyReporting",
      terms: safetyTerms,
      applies: (req, term) => specs[term].test(req.text),
      messages: {
        clear: "Die Tätigkeit ist für diesen Meldeumfang beschrieben.",
        finding: "Das Verfahren schließt diese Tätigkeit ausdrücklich aus.",
        open: military
          ? "Widersprüchliche Verfahrensangaben oder Abweichung von einer Sollvorgabe."
          : "Die Angaben sind mehrdeutig oder widersprechen sich.",
      },
    },
  ])
}
