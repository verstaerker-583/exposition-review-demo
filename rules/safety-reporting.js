import { evidenceTasks } from "./evidence-tasks.js"
import { activeProcedure } from "./change-evidence.js"

export const SAFETY_REPORTING = {
  checkSafetyReporting: { title: "Internes Sicherheitsmeldesystem", version: 2, mode: "local" },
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
function objectives(line, add) {
  if (!/^The main purpose of this reporting is to:/i.test(line.context)) return
  if (
    /^identify the causes of and contributing factors to any errors, near misses, and hazards reported and address them as part of safety risk management$/i.test(
      line.text,
    )
  )
    for (const term of ["causes", "factors", "riskTreatment"]) add(term)
  if (
    /^ensure evaluation of all known, relevant information relating to errors, the inability to follow procedures, near misses, and hazards, and a method to circulate the information as necessary\.$/i.test(
      line.text,
    )
  )
    for (const term of ["otherEvaluation", "safetyInformation", "safetyDistribution"]) add(term)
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
  const sections = new Set(active.map((l) => l.section))
  for (const line of input.lines) {
    if (!sections.has(line.section)) continue
    const add = (term, status = "clear") => facts.push({ term, status, sources: [line] })
    objectives(line, add)
  }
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
          : "Die Verfahrensangaben widersprechen sich.",
      },
    },
  ])
}
