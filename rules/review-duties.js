import { consensus, evidenceTask } from "./evidence-tasks.js"
import { durations } from "./normalize.js"
import { normTexts } from "./norm-values.js"
import { procedureLines, procedureTasks } from "./procedure-tasks.js"

export const REVIEW_DUTIES = {
  checkReviewProcedure: {
    title: "Lufttüchtigkeitsprüfung und Unterzeichnung",
    version: 6,
    mode: "local",
    explanation:
      "Geprüft werden der Abstand der Prüfschritte, die qualifizierte Unterstützung und die Zuordnung der ARC-Unterschrift. Im CAE zählt ein ausdrücklich beliebiger Abstand oder ein Verzicht auf die zeitliche Nähe als Widerspruch. Eine feste Tagesfrist wird nicht abgeleitet. Beim Empfehlungsweg werden Teil-M und Teil-ML unterschieden.",
  },
  checkReviewQualifications: {
    title: "Kompetenzkontrolle und Qualifikation des Prüfpersonals",
    version: 5,
    mode: "local",
    explanation:
      "Im CAE werden Mindesterfahrung, zusätzliche Erfahrung als Qualifikationsersatz und formale Instandhaltungsausbildung getrennt geprüft. Bei der Kompetenzbewertung im CAME geht es um Sicherheitsmanagement und menschliche Faktoren. Behördliche Billigung und persönliche Nachweise bleiben offen.",
  },
}

const survey =
  /physical (?:survey|inspection|check|review)|physi(?:kali)?sch\w* (?:Prüfung|Überprüfung|Kontrolle|Inspektion)|(?:Prüfung|Besichtigung) am (?:Luftfahrzeug|Flugzeug)/i
const records =
  /(?:records?|documents?|documentary) (?:review|check|inspection)|review of (?:the )?(?:aircraft )?(?:records|documents)|(?:Akten|Unterlagen|Dokumenten|Dokumentations)prüfung|Prüfung der (?:Akten|Aufzeichnungen|Unterlagen)/i
const reviewer =
  /\bARS\b|(?:airworthiness )?review (?:staff|personnel)|\breviewers?\b|Lufttüchtigkeitsprüf(?:er|personal)|Personal zur Prüfung der Lufttüchtigkeit|Prüfpersonal|prüfende Person|\bPrüfer(?:in|n)?\b/i
const uncertain =
  /\b(?:unless|except|sofern|außer|eventuell|normally|usually|in der Regel|grundsätzlich|gegebenenfalls|ggf|should|sollte|Beispiel|example)\b|\?/i

function sentences(text) {
  return text.split(/(?<=[.!?;])\s+(?=[A-ZÄÖÜ])/u)
}

// Separate assertions can conflict even within one paragraph.
function decision(rows, positive, negative, unresolved) {
  if (!rows.length) return
  const status = consensus(rows.map((s) => ({ status: s })))
  return { status, reason: status === "clear" ? positive : status === "finding" ? negative : unresolved }
}

function assistance(s) {
  if (
    !/not (?:appropriately )?qualified.{0,50}(?:Part[ -]66|certifying staff)|(?:without|lacks?|has no|does not hold) .{0,35}(?:certifying|Part[ -]66|release authori[sz]ation)|(?:ohne|keine|fehlt|fehlend\w*) .{0,40}(?:Freigabe(?:berechtigung|befugnis|qualifikation)|Teil[ -]66)|nicht .{0,45}freigabeberechtigt|Freigabeberechtigung .{0,18}fehlt/i.test(
      s,
    )
  )
    return
  if (
    uncertain.test(s) ||
    /may not|darf nicht|nicht allein|nicht ohne|never|not allowed|nicht zulässig/i.test(s)
  )
    return "open"
  if (
    /(?:can|may|shall|must) .{0,70}(?:alone|unassisted|without (?:qualified )?assistance)|need not be assisted|(?:darf|kann|muss|erfolgt|führt) .{0,80}(?:allein|ohne (?:fachkundige |qualifizierte )?Unterstützung)|(?:allein|ohne Unterstützung) .{0,30}(?:zulässig|erlaubt)|keine Unterstützung|Unterstützung .{0,40}(?:entbehrlich|freiwillig|optional|nicht erforderlich)|unqualified personnel (?:are|is) sufficient|assistance .{0,25}(?:optional|not required|unnecessary)/i.test(
      s,
    )
  )
    return "finding"
  if (
    /shall|must|has to|muss|müssen|verpflichtend|zwingend/i.test(s) &&
    /(?:be )?assisted by (?:such |appropriately |suitably |Part[ -]66 )?(?:qualified|certifying) (?:personnel|staff)|(?:entsprechend qualifiziert|freigabeberechtigt)\w* (?:Fach)?personal.{0,60}unterstütz|Unterstützung durch .{0,40}(?:qualifiziert|freigabeberechtigt)/i.test(
      s,
    ) &&
    !/shall not|must not|muss nicht|optional|\boder\b|\bor\b/i.test(s)
  )
    return "clear"
  if (/unterstütz|assist|allein|alone/i.test(s)) return "open"
}

// Bind the qualification and assistance to the physical survey, never to
// a neighbouring records check. An unconditional assignment also covers a
// reviewer who lacks the aircraft-specific certifying qualification.
function surveySupport(s, previous) {
  const linked =
    /^(?:For this (?:survey|review)|Bei dieser Prüfung)\b/i.test(s) &&
    survey.test(previous) &&
    !records.test(previous)
  if (!survey.test(s) && !linked) return
  if (reviewer.test(s) || linked) {
    const conditional = assistance(s)
    if (conditional) return conditional
  }
  if (!survey.test(s) || (records.test(s) && !/conducts? the physical (?:inspection|survey)/i.test(s))) return
  const assigned =
    /\bfreigabeberechtigt\w* (?:Werft|Fach)?personal für .{1,55} unterstützt .{1,60} bei der physi(?:kali)?schen Prüfung|(?:conducts?|performs?|carries out) (?:a |the )?physical (?:survey|inspection).{0,95}assisted by certifying (?:staff|personnel) qualified for (?:the|that) aircraft/i.test(
      s,
    )
  if (!assigned) return
  return uncertain.test(s) ||
    /\b(?:nur|wenn|falls|sofern|nicht|kein\w*|kann|bei Bedarf|if|may|only|not|no|optional|as needed|when required)\b/i.test(
      s,
    )
    ? "open"
    : "clear"
}

// A missing release qualification and a waiver of assistance are separate
// conditions. In particular, "ohne Freigabequalifikation" is not a waiver.
const missingQualification =
  /(?:ohne|nicht|kein\w*|fehl\w*|mangel\w*|without|not|lacks?)(?:(?!Unterstützung|Unterlagen|Hilfe|assist|support).){0,75}(?:Freigabe|freigeben|Teil.66|Part.66|certifying|release authori|\bCS\b)|(?:Freigabe\w*|Qualifikation).{0,30}(?:fehlt|nicht vorliegt)|(?:fehlt|ohne) diese (?:Qualifikation|Berechtigung)/i
const assistanceTerms = /Hilfe|Unterstütz|Mitwirk|hinzuz|hinzugezogen|beteilig|zuzieh|assist|support|begleit/i
const waiver =
  /(?:allein(?:e|ig\w*)?|eigenständig|selbstständig|unassisted|alone)\b|ohne (?:eine[nr]? |weitere |fachkundige |qualifizierte |entsprechend |externe |jede |zusätzliche |sonstige |persönliche |direkte |technische ){0,4}(?:Unterstütz|Mitwirk|Hilfe|Beteiligung|Hinzuziehung|Assistenz)|without (?:the |qualified |further |any |such |additional |direct ){0,4}(?:assistance|support|help|involvement)|(?:need not|will not|not required to|not need to|not have to) (?:be )?(?:assist|support|obtain|seek|request|involve)|(?:ohne .{0,18}Qualifikation|nicht qualifiziert\w*|unqualifiziert\w*) (?:genügt|ausreichend|Personal|Helfer)|(?:reicht|genügt).{0,65}(?:telefonisch|Erreichbarkeit|nachträglich|Gegenzeichnung|ohne .{0,20}Qualifikation|alleinige)|(?:telefonisch|nachträglich|Gegenzeichnung).{0,65}(?:ausreichend|genügt|anstelle)|(?:nur|lediglich) (?:bei |auf (?:Wunsch|Anfrage)|wenn|falls|im Fall)|only (?:if|when|on request)|(?:may|can) be assisted/i
const discretionary =
  /verzicht|freigestellt|entbehrlich|freiwillig|optional|im Ermessen|nicht (?:nötig|erforderlich|notwendig|zwingend|vorgeschrieben)|entfällt|keine[rn]? (?:weitere |fachkundige |qualifizierte |zusätzliche ){0,3}(?:Unterstützung|Hilfe|Mitwirkung|Assistenz|Beteiligung)|anstelle der Unterstützung|not (?:necessary|required|needed)|unnecessary|dispensable|not be assisted/i
const mandatory =
  /muss|müssen|zwingend|verbindlich|erforderlich|vorgeschrieben|verpflichtet|nur mit|nur unter|notwendig|sicherzustellen|ist .+zu (?:unterstützen|beteiligen|ziehen)|shall|must|will be|hat .+zu |hinzuzuziehen|wird .+unterstützt/i
const qualifiedHelp =
  /qualifiziert\w* (?:Fachpersonal|Personal|CS|Freigab|Mitarbeiter|Unterstützung)|freigabeberechtigt\w* (?:Personal|CS)|Fachkundig|certifying (?:staff|personnel)|qualified (?:staff|personnel)|Berechtigte[nr]? (?:für|hinzu)|CS (?:hinzu|beteiligt|mitwirk)/i

function caeAssistance(s) {
  if (!missingQualification.test(s)) return
  // A prohibition on working alone and an exception for qualified reviewers
  // cannot establish permission to work without the required assistance.
  if (
    /verboten|untersagt|ausgeschlossen|unzulässig|nicht gestattet|nicht erlaubt|keinesfalls|niemals|nur dann|darf nur|nicht zulässig/i.test(
      s,
    ) ||
    /(?:ohne .{0,35}Unterstützung|allein).{0,80}(?:wenn|sofern|falls|vorausgesetzt)/i.test(s) ||
    /(?:ausschließlich|nur) .{0,60}freigabeberechtigt\w* .{0,50}(?:ohne|allein)/i.test(s) ||
    /nicht (?:auf .{0,80}verzichten|verzicht\w*)|kein Verzicht/i.test(s) ||
    /nicht .{0,55}(?:erlaubt|zulässig|gestattet)/i.test(s) ||
    /ohne .{0,35}(?:Unterstützung|Hilfe).{0,50}nicht/i.test(s) ||
    /nicht erforderlich.{0,45}(?:wenn|sofern).{0,50}freigabeberechtigt/i.test(s)
  )
    return "open"
  const help = assistanceTerms.test(s)
  if (
    !/nicht allein|nicht ohne|nur mit |nur unter |nur durch |not .{0,20}(?:alone|without)|not allowed|not permitted|must not|shall not|never alone|nicht entbehrlich/i.test(
      s,
    ) &&
    (waiver.test(s) || (help && discretionary.test(s)))
  )
    return "finding"
  if (
    /nur bei |nur wenn|only if|optional|sofern|wenn erforderlich|bei Bedarf|verzicht|nicht erforderlich|kann .{0,80}unterstütz/i.test(
      s,
    )
  )
    return "open"
  if (help && qualifiedHelp.test(s) && mandatory.test(s)) return "clear"
  if (assistance(s.replace(/\bwill be assisted/i, "must be assisted")) === "clear") return "clear"
}

function caeSurveySupport(s, previous, context) {
  const linked =
    survey.test(previous) &&
    !records.test(previous) &&
    /^(?:Those|Such|If|Where|The|He|She|Diese|Fehlt|Ist|Hat|Verfügt|Bei|Für)\b/i.test(s)
  if (
    (survey.test(s) || linked) &&
    (reviewer.test(context) || /\b(?:ARP|AR staff|Prüfperson|Prüfberechtigte|LTP)\b/i.test(s))
  ) {
    const status = caeAssistance(s)
    if (status) return status
  }
  const status = surveySupport(s, previous)
  return status === "finding" ? "open" : status
}

function support({ text }, basis) {
  if (!survey.test(text)) return
  const cae = basis.subject === "CAE"
  const steps = cae ? text.split(/(?<=[.!?;])(?<!Lfz\.)(?<!ggf\.)\s+(?=[A-ZÄÖÜ])/u) : sentences(text)
  const rows = steps
    .map((s, i) =>
      cae
        ? caeSurveySupport(s, steps[i - 1], steps.slice(0, i + 1).join(" "))
        : surveySupport(s, steps[i - 1]),
    )
    .filter(Boolean)
  return decision(
    rows,
    "Für die physische Prüfung ist auch bei fehlender Freigabequalifikation entsprechend qualifizierte Unterstützung vorgesehen.",
    "Für die physische Prüfung lässt das Verfahren bei fehlender Freigabequalifikation eine Durchführung ohne fachkundige Unterstützung zu.",
    "Pflicht oder Qualifikation der Unterstützung bei fehlender Freigabequalifikation ist unklar.",
  )
}

// Keep the reviewer's credentials distinct from the assistant's. A qualified
// reviewer may act alone. Otherwise the support must itself be qualified.
const qualifiedSupport =
  /\bqualified (?:(?:certifying )?(?:staff|personnel|engineer|mechanic)|assistance|support)|(?:by|from|with) (?:the )?certifying staff|certifying (?:staff|personnel) qualified|personnel (?:holding|with) (?:that|the same) qualification|(?:person(?:nel)?|staff|engineer|mechanic) qualified to (?:certify|release)|(?:assistance|support) .{0,55}(?:if|provided) qualified as certifying staff|\bqualifiziert\w* (?:(?:Werft|Freigabe|Fach)?personal|Unterstützung|Mitarbeiter|Person|Fachkr|Techniker)|(?:von|durch) freigabeberechtigt\w* (?:Werft|Fach)?personal|freigabeberechtigt\w* (?:Werft|Fach)?personal.{0,60}(?:unterstütz|zur Hilfe)|fachkundig\w* (?:Unterstützung|Personal)/i
const prohibitedAlone =
  /(?:(?:must|shall|may|can|will) not|cannot|not (?:allowed|permitted) to) .{0,85}(?:alone|unassisted|unaided|without .{0,30}(?:assistance|support))|never .{0,60}(?:alone|without assistance)|nicht (?:allein|ohne .{0,30}Unterstützung|auf .{0,30}Unterstützung verzichten)|(?:allein|ohne .{0,30}Unterstützung).{0,50}(?:unzulässig|untersagt|verboten|nicht (?:gestattet|zulässig|erlaubt))/i
const insufficient =
  /\bunqualified (?!as\b)|(?:staff|personnel) without .{0,20}qualifications?|assisted by (?:any (?:person|employee)|a trainee)|(?:in training|trainee).{0,40}(?:sufficient|enough)|\bunqualifiziert\w* (?:Hilfs|Fach)?personal|keine .{0,30}Qualifikation erforderlich|telephone .{0,30}(?:sufficient|enough)|nur (?:telefonisch|auf (?:Anforderung|Wunsch)|im Bedarfsfall)|only (?:upon|on) request|(?:if|when) available|at .{0,30}discretion/i
const alternative =
  /^(?:otherwise|in (?:all )?other cases|sonst|andernfalls|ansonsten|in (?:allen )?anderen Fällen)\b/i
const ownQualification =
  /qualified (?:to (?:certify|release)|as certifying staff)|certifying staff qualification|(?:appropriate|corresponding) .{0,15}qualification|freigabeberechtigt|(?:passend|entsprechend)\w* .{0,55}(?:Qualifikation|qualifiziert)|Qualifikation nach (?:Teil|DEMAR)[ -]66/i

function lacksRating(s, military) {
  return (
    missingQualification.test(s) ||
    /not (?:appropriately )?(?:qualified|authori[sz]ed) to (?:certify|release)|cannot certify (?:the|that) aircraft|\bunqualified as certifying|(?:without|does not hold|lacks?) .{0,22}certification authori|lack(?:s|ing)? (?:that|this|the required) qualification/i.test(
      s,
    ) ||
    (military &&
      /(?:ohne|nicht|kein\w*|fehl\w*|without|not|lacks?)(?:(?!Unterstütz|Hilfe|assist|support).){1,65}DEMAR[ -]?66|DEMAR[ -]?66.{0,30}(?:fehlt|nicht vorliegt|nicht qualifiziert)/i.test(
        s,
      ))
  )
}

// Follow the survey within one paragraph. A records check may be a condition
// for a waiver, but a permission to check the records alone is immaterial.
function concernsSurvey(s, previous, prior) {
  if (records.test(s)) {
    if (!survey.test(s) && !/\bthe survey\b/i.test(s)) return false
    if (
      /(?:perform|conduct|carry out|during|for) (?:the )?records review|(?:bei|für|nach) (?:der|die) Aktenprüfung allein/i.test(
        s,
      )
    )
      return false
  }
  if (survey.test(s)) return true
  if (records.test(previous)) return false
  if (
    !survey.test(previous) &&
    !(survey.test(prior) && (alternative.test(s) || /survey|qualification|licen[cs]e/i.test(previous)))
  )
    return false
  return (
    reviewer.test(s) ||
    alternative.test(s) ||
    /^(?:For this (?:survey|review)|Bei dieser Prüfung|If|Where|Those|Such|Fehlt|Ist|Hat|Verfügt)\b/i.test(s)
  )
}

function directAssignment(s, previous, help) {
  if (uncertain.test(s)) return
  // Assignment may preclude the condition entirely, or supply qualified
  // assistance for every survey without stating the condition separately.
  if (
    reviewer.test(s) &&
    ownQualification.test(s) &&
    (/(?:only|nur|ausschließlich)\b.{1,160}(?:assigned|eingesetzt|\bein\b|may (?:perform|conduct)|dürfen)|assigned only to/i.test(
      s,
    ) ||
      /nur mit .{0,55}qualifizierte\w* (?:ARS|Prüfpersonal)/i.test(s)) &&
    !/alone|ohne|allein|unassisted|another (?:type|aircraft)/i.test(s)
  )
    return "clear"
  if (
    help &&
    qualifiedSupport.test(s) &&
    !/\b(?:if|when|may|can|only|not|optional|nur|kann|bei Bedarf|wenn|falls|nicht)\b/i.test(s) &&
    /(?:arranges?|provides?|stellt|plant).{0,155}(?:assist|support|unterstütz)|(?:shall|must|muss|müssen).{0,100}(?:every|each|jede\w*) .{0,20}(?:survey|inspection|Prüfung)/i.test(
      s,
    )
  )
    return "clear"
  return surveySupport(s, previous)
}

function supportDuty(steps, i, military) {
  const s = steps[i]
  const previous = steps[i - 1]
  if (!concernsSurvey(s, previous, steps[i - 2])) return
  if (military ? /(?:Part|Teil)[ -]66/i.test(s) : /DEMAR[ -]?66/i.test(s)) return
  const help = assistanceTerms.test(s) || /helf|works? with/i.test(s)
  const continuation =
    alternative.test(s) ||
    /^(?:If (?:it|(?:the|that|this) qualification) is (?:missing|absent)|Fehlt (?:sie|diese Qualifikation))\b/i.test(
      s,
    )
  const other =
    continuation &&
    reviewer.test(previous) &&
    ownQualification.test(previous) &&
    !lacksRating(previous, military)
  if (!other && !lacksRating(s, military)) return directAssignment(s, previous, help)
  // Read an immediate explicit waiver together with the duty it qualifies.
  const next = steps[i + 1]
  if (qualifiesDuty(s, next, military)) return requiredSupport(s + " " + next, true, military)
  return requiredSupport(s, help, military)
}

function qualifiesDuty(s, next, military) {
  if (!next || ownQualification.test(next) || (records.test(next) && !/survey|physisch/i.test(next)))
    return false
  if (
    /^(?:(?:this|such|the) (?:qualified )?|(?:diese|die) )?(?:assistance|support|Unterstützung)\b/i.test(next)
  )
    return true
  if (
    !/(?:alone|unassisted|unaided|without (?:qualified )?(?:assistance|help|support)|allein|ohne (?:qualifizierte )?(?:Hilfe|Unterstützung))/i.test(
      next,
    )
  )
    return false
  if (!alternative.test(next)) return /(?:may|can|können|dürfen|darf|erlaubt|zulässig)/i.test(next)
  // "Otherwise" can refer to an appropriately qualified reviewer. Only
  // carry it over if there is another condition on receiving assistance.
  return [...s.matchAll(/\b(?:if|when|where|wenn|sofern|falls) ([^.,;]+)/gi)].some(
    ([, clause]) => !lacksRating(clause, military),
  )
}

// An explicit recommendation does not require assistance. Distinguish a
// restriction to unqualified reviewers from a second condition on the duty.
function limitedSupport(s, military) {
  if (/(?:not (?:merely|only)|nicht (?:nur|lediglich)) (?:recommended|empfohlen)/i.test(s)) return false
  if (
    /(?:assistance|support)[^.;]*(?:is|remains) (?:only |merely )?(?:recommended|advisable)|(?:Unterstützung|Hilfe)[^.;]+\bempfohlen\b|(?:nur|lediglich) (?:eine )?Empfehlung/i.test(
      s,
    )
  )
    return true
  const restriction = s.match(
    /\b(?:only (?:(?:required|provided) )?(?:if|when)|(?:nur|lediglich) (?:(?:dann|erforderlich|verpflichtend|vorgeschrieben)\b[^.;]{1,70}?)?(?:wenn|falls|sofern|bei))\b([^.,;]*)/i,
  )
  if (!restriction) return waiver.test(s)
  if (!lacksRating(restriction[1], military) || /\b(?:and|und)\b/i.test(restriction[1])) return true
  return waiver.test(s.replace(restriction[0], restriction[1]))
}

function dispensed(s, help, military) {
  if (/\b(?:unaided|Alleinarbeit)\b/i.test(s) || limitedSupport(s, military)) return true
  if (
    /(?:rely|relies) (?:solely|exclusively) on .{0,95}(?:unqualified|(?:no|without) .{0,25}qualification)/i.test(
      s,
    )
  )
    return true
  return (
    help &&
    (discretionary.test(s) ||
      insufficient.test(s) ||
      /do(?:es)? not (?:need|require)|need not|(?:may|can) (?:dispense|waive)|may be (?:omitted|waived)|only be assisted if|darf .{0,55}verzicht|nur bei Bedarf/i.test(
        s,
      ))
  )
}

function requiredSupport(s, help, military) {
  const qualified = help && qualifiedSupport.test(s)
  if (/(?:postpone|defer|cancel|verschieb|absag).{0,165}(?:no |kein\w* )/i.test(s))
    return mandatory.test(s) && qualified ? "clear" : "open"
  if (
    prohibitedAlone.test(s) ||
    /only (?:with|if) (?:assisted|supported)|only with (?:a )?qualified|only if qualified (?:to certify|as certifying)|nur mit (?:entsprechend )?qualifiziert/i.test(
      s,
    )
  )
    return qualified ? "clear" : "open"
  if (/nicht entbehrlich|nicht auf .+ verzichten|must not waive|cannot waive/i.test(s)) return "open"
  if (dispensed(s, help, military)) return "finding"
  if (/\b(?:unless|except|außer|es sei denn|usually|normally|should|sollte)\b/i.test(s)) return "open"
  if (
    qualified &&
    (mandatory.test(s) ||
      /(?:is|are) (?:required|to be)|\bmandatory\b|required (?:support|assistance)|ensures? .{0,120}(?:assist|support)|\bPflicht\b|verpflichtend|erst mit|werden .{0,115}unterstützt|zieht .{0,120}hinzu|unterstützt .{0,60}(?:ARS|Prüfpersonal)|erhalten .{0,70}Unterstützung|(?:stellt|lässt|ordnet) .{0,115}unterstütz/i.test(
        s,
      ))
  )
    return "clear"
  if (help) return "open"
}

export function surveySupportTasks(input, basis) {
  const term = "reviewSupport"
  const needs = basis.requirements[term]?.requires
  if (
    basis.subject !== "CAME" ||
    !needs?.includes("reviewerQualification") ||
    !needs.includes("supportRequirement") ||
    !needs.some((r) => r.if === "supportStatement" && r.then.includes("supportQualification"))
  )
    return []
  const military = basis.regime === "DEMAR"
  const rows = []
  for (const line of procedureLines(input)) {
    if (!survey.test(line.text)) continue
    const steps = sentences(line.text)
    for (const i of steps.keys()) {
      const status = supportDuty(steps, i, military)
      if (status) rows.push({ status, line })
    }
  }
  if (!rows.length) return []
  const provisions = normTexts(basis, term).flat()
  const valid = military
    ? provisions.every((s) =>
        /physische Prüfung.+muss Personal .+nicht entsprechend DEMAR 66 qualifiziert ist, von qualifiziertem Personal unterstützt werden/.test(
          s,
        ),
      )
    : norms.reviewSupport(provisions)
  const status = valid ? consensus(rows) : "open"
  const reason = !valid
    ? "Der Wortlaut der maßgeblichen Vorschrift erfordert eine gesonderte Prüfung."
    : {
        clear:
          "Die physische Prüfung setzt eigene Qualifikation oder entsprechend qualifizierte Unterstützung voraus.",
        finding:
          "Das Verfahren erlaubt die physische Prüfung trotz fehlender eigener Qualifikation ohne qualifizierte Unterstützung.",
        open: "Pflicht oder Qualifikation der Unterstützung bei der physischen Prüfung bleibt unklar.",
      }[status]
  return [
    evidenceTask(input.document.id, term, {
      rule: "checkSurveySupport",
      status,
      reason,
      sources: [...new Set(rows.map((r) => r.line))],
    }),
  ]
}

// Distinguish an unrestricted gap from a numerical cap and from advancing
// the whole review relative to the expiry date of the certificate.
function timingException(s) {
  return (
    /(?:Abstand|Wartezeit|Zeitspanne|Zeitraum|Pause|Frist|Verzögerung).{0,60}(?:beliebig|frei wählbar|willkürlich|unerheblich|unbeschränkt|ohne Begrenzung)|beliebig\w* (?:Wartezeit|Zeitspanne|Pause|Verzögerung)|nach Belieben|zeitlich unabhängig|(?:arbitrary|unrestricted|unlimited|any length of) (?:gap|delay|waiting period|time|interval)|(?:gap|interval|delay).{0,40}(?:unrestricted|arbitrary|unlimited|immaterial)/i.test(
      s,
    ) ||
    /(?:nicht|keine|ohne|nicht zu) .{0,26}(?:kurz (?:zu )?halten|minimier|verkürz|zeitliche Nähe)|(?:Minimierung|Verkürzung|zeitliche Nähe|kurzer Abstand).{0,45}(?:nicht erforderlich|unerheblich|entbehrlich)|(?:need not|do(?:es)? not|not required to|no obligation to).{0,30}(?:minimi[sz]|shorten|keep .{0,25}short)|(?:minimi[sz]ing|shortening).{0,45}(?:optional|not required|unnecessary)/i.test(
      s,
    )
  )
}

function interval(s) {
  if (!records.test(s) || !survey.test(s)) return
  if (s.includes("?")) return "open"
  if (
    /nicht beliebig|not unlimited|kein beliebiger|nicht unbegrenzt|different (?:aircraft|reviews)|verschiedene Luftfahrzeuge/i.test(
      s,
    )
  )
    return "open"
  if (/nicht zulässig|unzulässig|verboten|must not|not allowed|nicht erlaubt|nicht gestattet/i.test(s))
    return "open"
  if (timingException(s)) return "finding"
  if (
    /beliebig(?:e\w*)? (?:lang|Abstand)|unbegrenzt|no (?:time )?limit|any interval|no need to minimi[sz]e|muss nicht .{0,20}kurz/i.test(
      s,
    )
  )
    return "finding"
  if (
    !/kurz|unmittelbar|Abstand|Zeitraum|innerhalb|minimi[sz]|ohne (?:unnötige )?Verzögerung|interval|within|as soon|short|immediately|same (?:survey|visit)|without delay/i.test(
      s,
    )
  )
    return
  if (uncertain.test(s) || /\b(?:nicht|not|never|may|darf|or|oder)\b/i.test(s)) return "open"
  return /so kurz wie möglich|möglichst kurz|unmittelbar (?:nach|im Anschluss)|(?:muss|ist|wird|must|shall).{0,80}minimi[sz]|ohne (?:unnötige )?Verzögerung|without delay|as (?:soon|short) as (?:possible|practicable)|immediately (?:after|following)|within one survey|shortest possible/i.test(
    s,
  )
    ? "clear"
    : "open"
}

function caeInterval(s) {
  if (!records.test(s) || !survey.test(s)) return
  if (
    /nicht frei wählbar|nicht beliebig|nicht unbegrenzt|keinesfalls beliebig|beliebig kurz|nicht zulässig|unzulässig|verboten|nicht erlaubt|nicht gestattet|verschiedene Luftfahrzeuge|\?/i.test(
      s,
    )
  )
    return "open"
  if (
    /(?:Abstand|Zeitraum|Intervall|Zeitspanne).{0,180}(?:ist|bleibt|darf) (?:beliebig|frei wählbar|unbeschränkt)|(?:verzichtet|verzichten) (?:wir )?(?:ausdrücklich )?(?:darauf.{0,160}(?:kurz zu halten|zu minimieren)|auf die Minimierung des (?:Zeit)?Abstands)/i.test(
      s,
    )
  )
    return "finding"
  if (!uncertain.test(s) && /(?:Abstand|Zeitraum|Intervall|Zeitspanne).{0,180}muss minimiert werden/i.test(s))
    return "clear"
  return interval(s)
}

function timing(line, basis, input, index) {
  const prior = input.lines[index - 1]
  if (
    /^Unmittelbar danach prüft .{1,40} am (?:Flugzeug|Luftfahrzeug) .{0,80}Kennzeichen/i.test(line.text) &&
    prior?.section === line.section &&
    /prüft .{0,65}dokumentiert Betriebszeiten|Aktenprüfung/i.test(prior.text)
  )
    return {
      status: "clear",
      reason: "Die Prüfung am Luftfahrzeug folgt unmittelbar auf die Aktenprüfung.",
      sources: [prior, line],
    }
  const cae = basis.subject === "CAE"
  const rows = sentences(line.text)
    .map(cae ? caeInterval : interval)
    .filter(Boolean)
  return decision(
    cae && rows.includes("finding") ? ["finding"] : rows,
    "Aktenprüfung und physische Prüfung sind zeitlich eng miteinander verbunden.",
    "Das Verfahren lässt einen beliebigen Abstand zu oder verzichtet auf die Minimierung des Zeitabstands.",
    "Der kürzestmögliche Abstand zwischen den beiden Prüfschritten ist nicht eindeutig geregelt.",
  )
}

const signature =
  /\bsign(?:s|ing|ed|ature|atory)?\b|unterzeichn|unterschreib|unterschrift|unterschrieben|zeichnet .{0,50} ab\b|signiert/i
const arc =
  /\bARC\b|airworthiness review certificate|Lufttüchtigkeitsprüfbescheinigung|Bescheinigung über die Prüfung der Lufttüchtigkeit/i
const proxy =
  /(?:Stell)?vertret(?:er|ung)|stellvertretend|ersatzweise|in Vertretung|(?:andere|zweite)\w* (?:ARS|Person|Prüfer|Mitarbeiter)|deputy|delegate|another (?:reviewer|person|ARS)|(?:on behalf|instead|in place) of/i
const distinct =
  /without (?:having )?(?:performed|conducted)|nicht selbst geprüft|Prüfung nicht (?:selbst )?durchgeführt|selbst nicht (?:geprüft|durchgeführt)|an der Prüfung nicht (?:beteiligt|mitgewirkt)|nicht an der Prüfung beteiligt|nicht geprüft hat|did not (?:perform|conduct|carry out|participate)|has not (?:performed|conducted)|who was not involved|(?:anstelle|statt) (?:des|der) .{0,32}(?:Prüfer|prüfenden|ARS)|(?:instead|in place) of the .{0,25}(?:reviewer|person who)/i

function delegation(s) {
  if (
    /zusätzlich|Gegenzeich|countersign|co-sign|second signature|auch selbst geprüft|nur wenn|only if|provided that/i.test(
      s,
    )
  )
    return "open"
  if (
    distinct.test(s) ||
    /(?:unabhängig|regardless).{0,60}(?:geprüft|durchgeführt|performed|conducted)/i.test(s)
  )
    return "finding"
  if (proxy.test(s)) {
    if (
      /darf|kann|may|can|zulässig|erlaubt|übernimmt|(?:anstelle|statt) (?:des|der)|in Vertretung|stellvertretend|ersatzweise/i.test(
        s,
      ) &&
      /(?:bei|im Fall\w*) .{0,45}(?:Abwesenheit|Ausfall|Verhinderung)|Vertretung|stellvertretend|ersatzweise|unabhängig|instead of|in place of|on behalf of the reviewer|(?:different|another) (?:ARS|reviewer)|andere\w* (?:ARS|Prüfer)|delegiert|delegated|in .{0,25}absence/i.test(
        s,
      )
    )
      return "finding"
    return "open"
  }
}
function signing(s) {
  if (
    !signature.test(s) ||
    !arc.test(s) ||
    /extension|extend|verlänger|checklist|Prüfbericht|Kopie|copy|statement signed|form 15a/i.test(s)
  )
    return
  if (
    uncertain.test(s) ||
    /may not|must not|cannot|nicht in Vertretung|nicht .{0,30}unterzeichn|darf nicht|darf kein|keine andere|kein anderer|no other|not permitted|nicht zulässig|nicht gestattet|ausgeschlossen|unzulässig|verboten|nicht erlaubt|nicht übertragen/i.test(
      s,
    )
  )
    return "open"
  const proxyStatus = delegation(s)
  if (proxyStatus === "finding") return proxyStatus
  if (
    /other than the (?:reviewer|person who)|need not have (?:performed|conducted)|auch .{0,35}ohne .{0,30}eigene Prüfung|ohne .{0,30}Prüfung .{0,20}durchgeführt zu haben|andere Person als|ohne (?:eigene |selbst durchgeführte )?(?:Lufttüchtigkeits)?prüfung|without (?:a |an )?(?:personal |own )?review/i.test(
      s,
    )
  )
    return "finding"
  if (
    /(?:selbe|gleiche) (?:Person|Prüfer).{0,75}(?:prüft|geprüft|Prüfung)|(?:only|must be signed by) the (?:same )?(?:reviewer|person|ARS) (?:who|that) .{0,20}(?:performed|conducted|carried out)|(?:nur|ausschließlich) (?:der|die) (?:prüfende|durchführende) (?:Person|ARS|Prüfer)|(?:die|der) (?:prüfende Person|prüfende ARS|Prüfer).{0,55}(?:selbst|persönlich)/i.test(
      s,
    ) &&
    !/\b(?:nicht|not|or|oder)\b/i.test(s)
  )
    return "clear"
  if (/\b(?:not|nicht|may|or|oder|darf auch)\b/i.test(s)) return "open"
  if (
    /who is signing the ARC shall carry out both the document review and the physical survey|(?:only|must|shall).{0,80}(?:person|reviewer|staff) who (?:performed|conducted|carried out) the (?:airworthiness )?review|(?:nur|ausschließlich|muss).{0,95}(?:Person|Prüfer\w*),? (?:die|der) .{0,65}(?:geprüft|Prüfung durchgeführt)|wer .{0,45}geprüft hat, (?:muss|unterzeichnet|unterschreibt)/i.test(
      s,
    )
  )
    return "clear"
  if (reviewer.test(s) || proxyStatus) return "open"
}

// Resolve personal assignments by role and name within one procedure.
// A general signature rule cannot override a conflicting assignment.
const person = "\\p{Lu}[\\p{L}’'-]+(?: \\p{Lu}[\\p{L}’'-]+)?"
const fileCheck = new RegExp(
  "(" + person + ") (?:prüft nach .{0,35}vollständig und dokumentiert|checks (?:the )?records\\b)",
  "u",
)
const aircraftCheck = new RegExp(
  "prüft (" +
    person +
    ") am (?:Flugzeug|Luftfahrzeug)|(" +
    person +
    ") (?:conducts|performs) the physical (?:survey|inspection)",
  "u",
)
const namedSignature = new RegExp(
  "unterzeichnet (" +
    person +
    ") selbst das (?:EASA-)?Formblatt (15[a-z])|Only (" +
    person +
    ") signs (?:EASA )?Form (15[a-z])",
  "u",
)

function assignedSigner(s, line, input, basis) {
  const match = s.match(namedSignature)
  if (!match) return
  const name = match[1] ?? match[3]
  const number = match[2] ?? match[4]
  if (
    !basis.requirements.arcForm?.text.includes("EASA-Formblatt " + number) ||
    uncertain.test(s) ||
    /\b(?:nicht|not|stellvertretend|ersatzweise)\b/i.test(s)
  )
    return { status: "open", sources: [line] }
  const sources = new Set()
  const recordsBy = new Set()
  const surveyBy = new Set()
  for (const row of input.lines) {
    if (row.section !== line.section) continue
    for (const sentence of sentences(row.text)) {
      const file = sentence.match(fileCheck)
      const physical = sentence.match(aircraftCheck)
      if (!file && !physical) continue
      sources.add(row)
      if (file) recordsBy.add(file[1])
      if (physical) surveyBy.add(physical[1] ?? physical[2])
    }
  }
  sources.add(line)
  const names = [...new Set([...recordsBy, ...surveyBy, name])]
  // Permit an unambiguous short form, never two different surnames.
  const longest = names.sort((a, b) => b.length - a.length)[0]
  const same = names.every((n) => n === longest || longest.startsWith(n + " "))
  return { status: same && recordsBy.size && surveyBy.size ? "clear" : "open", sources: [...sources] }
}

function signer(line, basis, input) {
  if (!signature.test(line.text) || /verlängerung|extension/i.test(line.title)) return
  const rows = []
  const sources = new Set()
  for (const s of sentences(line.text)) {
    const personal = assignedSigner(s, line, input, basis)
    if (personal) {
      rows.push(personal.status)
      for (const row of personal.sources) sources.add(row)
    } else {
      const status = signing(s)
      if (status) rows.push(status)
    }
  }
  const result = decision(
    rows,
    "Die Person, die die Lufttüchtigkeit geprüft hat, muss das ARC selbst unterzeichnen.",
    "Das Verfahren erlaubt die Unterschrift unter das ARC ohne eigene Lufttüchtigkeitsprüfung.",
    "Die Identität von prüfender und unterzeichnender Person ist nicht eindeutig.",
  )
  if (sources.size) result.sources = [...sources]
  return result
}

const recommendationRoute = /Empfehlung|recommendation/i
const partML = /(?:Part|Teil)[ -]ML\b|ML\.A\.901/i
const noRight =
  /(?:ohne|fehlend\w*|kein\w*|nicht über|fehlt).{0,45}(?:Empfehlungsrecht|Berechtigung|Befugnis|Privileg|Recht|CAMO\.A\.125\(e\)\(2\))|(?:without|lacks?|does not hold|has no).{0,50}(?:privilege|right|authori[sz]ation|approval|CAMO\.A\.125\(e\)\(2\))|(?:Recht|Berechtigung|Befugnis) .{0,45}(?:fehlt|nicht vorliegt|nicht besitzt)|(?:Recht|Berechtigung) .{0,40}nicht erforderlich/i
const assigned =
  /(?:send|submit|provide|make|issue|forward|recommend)(?:s|ted|ed|s? to)? .{0,60}(?:recommendation|issue of an ARC)|recommendation .{0,35}(?:sent|submitted|made|issued|mandatory|required|forwarded|instead of)|(?:legt|übermittelt|sendet|erteilt|gibt|richtet|stellt|erstellt|reicht|erfolgt|beantragt|fertigt|spricht|genügt|nutzt) .{0,135}Empfehlung|Empfehlung .{0,75}(?:vorzulegen|vorgelegt|übermittel|eingereicht|abgegeben|erstellt|gesendet|ausgesprochen|erteilt|abgeben|vorgesehen|erforderlich|verpflichtend|statt|anstelle)|Empfehlungsweg .{0,30}(?:nutzen|anwenden|gilt|genutzt|zulässig)|(?:statt|anstelle|instead of).{0,65}(?:Empfehlung|recommendation)/i

function recommendation({ text }) {
  if (
    !recommendationRoute.test(text) ||
    /import|extend|verlänger|Instandhaltungsprogramm|maintenance programme|Herstellerempfehlung/i.test(text)
  )
    return
  const ml = partML.test(text)
  const missing =
    noRight.test(text) &&
    !/Ausstellungsrecht|Recht zur (?:eigenen )?Ausstellung|privilege to issue (?:the |an )?ARC/i.test(text)
  const recipient = /Behörde|authority|LBA|ACG/i.test(text)
  if (!(
    ml ||
    /M\.A\.901|Part[ -]M|Teil[ -]M|controlled environment|überwacht\w* Umgebung/i.test(text) ||
    missing
  ))
    return
  if (!(
    arc.test(text) ||
    /airworthiness review|Lufttüchtigkeitsprüfung|ML?\.A\.901|Empfehlungsweg|CAMO\.A\.125\(e\)\(2\)/i.test(
      text,
    ) ||
    (recipient && ml)
  ))
    return
  const required = sentences(text).some((s) => assigned.test(s) && recommendationRoute.test(s))
  if ((ml || missing) && required) {
    if (
      uncertain.test(text) ||
      /(?:darf|wird|kann) .{0,55}nicht (?:vor|über|empf|erteil|gesend|abgeb)|(?:darf|wird|kann) nicht|keine (?:ARC-)?Empfehlung|Empfehlung.{0,30}entfällt|Empfehlungen.{0,30}entfallen|nicht (?:zulässig|vorgesehen)|unzulässig|verboten|ausgeschlossen|not (?:allowed|permitted|required|submitted)|no recommendation|(?:must|shall|may|does|do) not (?!hold)|(?:Part|Teil)[ -]M\b.{1,60}(?:Part|Teil)[ -]ML|(?:Part|Teil)[ -]ML.{0,60}(?:Part|Teil)[ -]M\b/i.test(
        text,
      )
    )
      return { status: "open", reason: "Die Abgrenzung des Empfehlungswegs ist nicht eindeutig." }
    return {
      status: "finding",
      reason: ml
        ? "Das Verfahren sieht nach Teil-ML eine Empfehlung zur ARC-Ausstellung vor."
        : "Das Verfahren lässt die CAMO eine Empfehlung ohne das erforderliche Recht abgeben.",
    }
  }
  if (!recipient) return
  return partMRoute(text, ml, required)
}

function partMRoute(text, ml, required) {
  if (
    !ml &&
    required &&
    !/keine Empfehlung|no recommendation|not submit|ohne (?:das )?Recht|not authori[sz]ed/i.test(text) &&
    /M\.A\.901\(b\)\(1\)/.test(text) &&
    /nach zufriedenstellender Prüfung|after (?:a )?(?:successful|satisfactory) review/i.test(text) &&
    /(?:fehlt|nicht erfüllt|not met|not satisfied)/i.test(text) &&
    /Behörde des Eintragungs(?:mitglied)?staats|authority of the (?:member )?state of registry/i.test(text) &&
    /CAMO\.A\.125\(e\)\(2\)/.test(text) &&
    !uncertain.test(text)
  )
    return {
      status: "clear",
      reason:
        "Das Verfahren ordnet die Empfehlung bei fehlender Ausstellungsvoraussetzung nach Teil-M der berechtigten CAMO und der Behörde des Eintragungsstaats zu.",
    }
  return {
    status: "open",
    reason:
      "Die Bedingungen für den Empfehlungsweg nach Teil-M, die Berechtigung oder die zuständige Behörde sind nicht vollständig zugeordnet.",
  }
}

const safety = /Sicherheitsmanagement|safety management/i
const human = /menschliche\w* Faktoren|human[ -]factors/i

function competence(line, basis, input) {
  const { text, context } = line
  if (!safety.test(text) && !human.test(text)) return
  const both = safety.test(text) && human.test(text)
  const success = "Die Kompetenzkontrolle berücksichtigt Sicherheitsmanagement und menschliche Faktoren."
  // Only a marked knowledge requirement linked to the assessment counts.
  // Attendance at a training course alone does not establish a competence check.
  if (/^(?:Experience\/Knowledge|Kenntnisse) \|/i.test(context)) {
    if (!both || !/\|\s*x\b/i.test(text) || /\b(?:not|no|optional|nicht)\b/i.test(text)) return
    const sources = input.view?.facts?.("safetyManagement").find((r) => r.sources.includes(line))?.sources
    if (
      sources?.every((s) => input.lines.includes(s)) &&
      sources.some((s) =>
        /requirements.{0,70}assessment form|Anforderungen.{0,60}Kompetenzprüfung/i.test(s.text),
      )
    )
      return {
        status: "clear",
        reason:
          "Die Bewertungsmatrix nennt für markierte Funktionen Kenntnisse im Sicherheitsmanagement und zu menschlichen Faktoren.",
        sources,
      }
    return
  }
  const assessment =
    /Kompetenz(?:en|bewertung|prüfung|kontrolle|beurteilung|feststellung|überprüfung|ermittlung|überwachung)?\b|Befähigungs(?:prüfung|bewertung|kontrolle)|competenc(?:e|y|ies) (?:assessment|check|evaluation|review)|(?:assess|check|evaluate)\w* .{0,28}competenc|prüft .{0,110}(?:Regelkenntnis|Musterkenntnis)/i
  const steps = sentences(text)
  const rows = steps
    .filter((s, i) => {
      if (!safety.test(s) && !human.test(s)) return false
      return (
        assessment.test(s) ||
        (assessment.test(steps[i - 1]) && /Bewertung|Beurteilung|Prüfung|assessment|evaluation/i.test(s))
      )
    })
    .map(assessed)
  return decision(
    rows,
    success,
    "Das beschriebene Verfahren nimmt erforderliche Kenntnisse von der Kompetenzkontrolle aus.",
    "Ob beide Kenntnisbereiche Bestandteil der Kompetenzkontrolle sind, bleibt offen.",
  )
}

// Bind a negative to one of the two subjects. Exclusions of unrelated
// items (e.g. budget planning) are not exclusions of human factors.
function omitsTopic(s) {
  const subject = /Sicherheitsmanagement\w*|menschliche\w* Faktoren|safety management|human[ -]factors/gi
  for (const m of s.matchAll(subject)) {
    const before = s
      .slice(0, m.index)
      .split(/[,;]|\b(?:und|and|aber|but)\b/i)
      .at(-1)
    const after = s.slice(m.index + m[0].length).split(/[,;]|\b(?:und|and|aber|but)\b/i)[0]
    if (
      /(?:ohne|weder|ausgenommen|außer|nicht|keine? Kenntnisse (?:über|zu|in)|ausschließlich ohne|ausdrücklich ausgenommen sind|verzichtet auf|excludes?|omits?|except|excluding|without|does not (?:cover|assess|include)|neither|not) (?:auch |auf |die |das |von |zu |den |the |knowledge of )?$/i.test(
        before,
      )
    )
      return true
    if (
      /^(?: werden| wird| sind| ist| bleibt| bleiben| is| are| shall be| does)? (?:nicht (?:Gegenstand|Bestandteil|geprüft|erfasst|bewertet|einbezogen|beurteilt|berücksichtigt|verlangt|erforderlich|Teil)|kein (?:Bestandteil|Teil)|ausgenommen|ausgeklammert|ausgeschlossen|weggelassen|unberücksichtigt|außer Betracht|optional|not (?:assessed|covered|required|included|part|considered|evaluated)|excluded|omitted)/i.test(
        after,
      )
    )
      return true
    if (
      /^(?: dagegen| hingegen| jedoch| aber| ausdrücklich| dabei| hier)? (?:nicht\b|entfallen|entfällt|spielen keine Rolle|sind ausgenommen|sind ausgeschlossen|sind kein Teil|sind nicht vorgesehen|are not included|are left out)/i.test(
        after,
      )
    )
      return true
    if (
      /^ (?:bleibt|bleiben|wird|werden|is|are) .{0,60}(?:außen vor|unberücksichtigt|ausgeklammert|ausgenommen|nicht bewertet|not assessed|left out|disregarded)/i.test(
        after,
      )
    )
      return true
    if (/schließt .{0,40}$/i.test(before) && /^\s+aus\b/i.test(after)) return true
  }
  return false
}

function assessed(s) {
  if (
    /nicht nur|not only|does not exclude|schließt .{0,80}nicht aus|nicht (?:ausgeschlossen|ausgenommen|optional)|not excluded|nicht auf .{0,40}verzichtet/i.test(
      s,
    )
  )
    return "open"
  if (s.includes("?")) return "open"
  if (omitsTopic(s)) return "finding"
  if (uncertain.test(s)) return "open"
  if (
    safety.test(s) &&
    human.test(s) &&
    !/\b(?:oder|or|not|nicht|optional|kein\w*|without|ohne)\b/i.test(s) &&
    /(?:umfasst|schließt|beinhaltet|enthält|prüft|berücksichtigt|bezieht|erfasst|bewertet|geprüft|Bestandteil|includes?|covers?|assesses?|evaluates?)/i.test(
      s,
    )
  )
    return "clear"
  return "open"
}

const licence =
  /(?:Teil|Part)[ -]66[ -](?:Lizenz|licen[cs]e)|Lizenz nach Teil-66|licen[cs]e in compliance with .{0,15}Part 66|luftfahrttechnischen? Abschluss|aeronautical degree/i
const training =
  /formal\w* (?:luftfahrttechnische\w* )?(?:Instandhaltungsausbildung|Ausbildung (?:in der )?(?:luftfahrttechnischen )?Instandhaltung)|formal\w* (?:aeronautical |aircraft )?maintenance training/i
const position =
  /responsible position|verantwortliche\w* (?:Stellung|Position)|Position mit .{0,30}Verantwortung|responsibilities in .{0,20}position within|position within .{0,70}responsibilities/i
const exempted =
  /(?:ersetzt|ersetzen|ersetzbar|entfällt|entfallen|entbehrlich|nicht (?:erforderlich|notwendig)|wird verzichtet|kann verzichtet|verzichten|(?:can|may) (?:be )?(?:replace|substitute|waive)|need not|not required|not necessary|instead of|optional)/i

function minimum(periods, limits) {
  if (
    periods.length !== limits.length ||
    periods.some((p) => !p.months || p.conflict) ||
    limits.some((p) => !p?.months)
  )
    return "open"
  return periods.some((p, i) => p.months < limits[i].months) ? "finding" : "clear"
}

const extra =
  /zusätzlich|weitere\w* (?:Jahr|Monat)|mehrjährig\w* Zusatz|Zusatz(?:erfahrung|jahr)|additional|extra (?:year|month)|further (?:year|month)/i
const substitution =
  /(?:ersetz|anstelle|statt (?:einer|der|des)|als Ersatz|alternativ|verzicht|substitut|replac|in lieu of|instead of|as an alternative)/i
const years = (s) =>
  durations(
    s.replace(
      /\b(?:zusätzliche[nrs]?|weitere[nrs]?|additional|extra|further) (?=(?:Jahr|Monat|year|month))/gi,
      "",
    ),
  )

function caeExperience(s, limits, replacement) {
  if (
    !/Erfahrung|experience/i.test(s) ||
    !/mindestens|Mindest|genüg|ausreich|reichen|erforderlich|verlang|benötig|at least|minimum|sufficient|require|enough/i.test(
      s,
    )
  )
    return
  const sail = /Segelflugzeug|Ballon|sailplane|glider|balloon/i.test(s)
  const other = /(?:ander\w*|übrig\w*|sonstig\w*) (?:Luftfahrzeug|Flugzeug|Muster)|other aircraft/i.test(s)
  if (!sail && !other) return
  if (
    /Führungsposition|Flugerfahrung|Flugbetrieb|Flugzeit|Piloten|Verwaltung|flight time|flying experience/i.test(
      s,
    )
  )
    return
  if (replacement && !extra.test(s) && !/insgesamt|Gesamterfahrung|in total/i.test(s)) return "open"
  if (
    sail &&
    other &&
    s.search(/ander\w* Luftfahrzeug|other aircraft/i) < s.search(/Segelflugzeug|Ballon|glider|sailplane/i)
  )
    return "open"
  const required = replacement ? limits.slice(2, 4) : limits.slice(0, 2)
  if (replacement && !extra.test(s)) {
    if (limits.length !== 4) return "open"
    for (const [i, limit] of required.entries()) required[i] = { months: limit.months + limits[i].months }
  }
  return minimum(years(s), required.slice(sail ? 0 : 1, other ? 2 : 1))
}

// Experience explicitly attributed to a different subject cannot inherit the
// continuing-airworthiness scope from a preceding item in the requirements list.
function experienceScope(s) {
  const subject = s.match(/(?:experience|Erfahrung) (?:in|im|auf dem Gebiet|in der|with) (.+)/i)?.[1]
  return (
    !subject ||
    /^(?:(?:the|der|dem) )?(?:continuing airworthiness|Aufrechterhaltung der Lufttüchtigkeit)/i.test(subject)
  )
}

const caeChecks = {
  reviewQualifications: [
    "Die Mindesterfahrung entspricht der Luftfahrzeugkategorie.",
    "Die erforderliche Mindesterfahrung wird unterschritten.",
    "Die Mindesterfahrung bleibt unklar.",
  ],
  reviewQualificationSubstitution: [
    "Die zusätzliche Erfahrung genügt als Qualifikationsersatz.",
    "Das CAE erlaubt den Qualifikationsersatz mit zu wenig zusätzlicher Erfahrung.",
    "Der Umfang der zusätzlichen Erfahrung ist nicht eindeutig.",
  ],
  reviewFormalTraining: [
    "Die formale Instandhaltungsausbildung ist vorgeschrieben.",
    "Das CAE erlaubt den Verzicht auf die formale Instandhaltungsausbildung.",
    "Die Anforderung an die formale Instandhaltungsausbildung bleibt unklar.",
  ],
}

function caeQualification(s, term, limits) {
  if (term === "reviewFormalTraining") {
    if (!training.test(s)) return
    if (
      /nicht entbehrlich|nicht (?:ersetz|entfallen|verzicht)|(?:darf|kann) nicht .{0,95}ersetzen|cannot be replaced|not (?:be )?waived|entfällt nicht/i.test(
        s,
      )
    )
      return "open"
    if (
      /nicht ohne|ohne .{0,80}nicht (?:eingesetzt|zugelassen)|nicht auf .{0,50}verzicht|darf nicht entfallen/i.test(
        s,
      )
    )
      return "open"
    if (
      licence.test(s) &&
      exempted.test(s) &&
      !/auch .{0,25}Ausbildung|(?:sowie|und) (?:die )?formale/i.test(s)
    )
      return "open"
    if (exempted.test(s) || /ohne (?:eine )?formale .{0,55}(?:eingesetzt|zugelassen)/i.test(s))
      return "finding"
    if (/erforderlich|verpflichtend|muss|müssen|benötig|required|shall|must/i.test(s)) return "clear"
    return
  }
  const replacement = extra.test(s) || substitution.test(s) || /ausschließlicher Erfahrung/i.test(s)
  if (replacement !== (term === "reviewQualificationSubstitution")) return
  if (
    !experienceScope(s) ||
    /nicht (?:ersetz|anrechenbar)|darf nicht|nicht ausreichend|genüg\w* nicht/i.test(s)
  )
    return
  return caeExperience(s, limits, replacement)
}

function camoQualification(s, limits) {
  if (
    /nicht (?:ersetz|entfallen|verzicht)|(?:darf|kann) nicht .{1,100}ersetzen|cannot (?:be )?replac|entfällt nicht|not (?:be )?waived|nicht entbehrlich/i.test(
      s,
    )
  )
    return "open"
  if ((training.test(s) || position.test(s)) && exempted.test(s)) {
    if (
      licence.test(s) &&
      !/auch .{0,25}(?:Ausbildung|Stellung|Position)|(?:sowie|und) (?:die )?formale|as well as|both the/i.test(
        s,
      )
    )
      return "open"
    return "finding"
  }
  if (extra.test(s) && !experienceScope(s)) return "open"
  if (licence.test(s) && substitution.test(s) && /Erfahrung|experience/i.test(s)) {
    if (!extra.test(s) || /flight hours|flying experience|Flugzeit|Flugerfahrung|pilots?/i.test(s))
      return "open"
    return minimum(years(s), limits.slice(1))
  }
}

function qualificationSources(line, input, index) {
  const { text, context } = line
  const intro = input.lines.slice(0, index).findLast((s) => s.section === line.section && s.text === context)
  if (/ausschließlicher Erfahrung/i.test(text)) {
    const replacement = input.view?.facts?.("qualificationBasis").find((r) => r.sources.at(-1) === line)
    if (replacement?.sources.every((s) => input.lines.includes(s))) return replacement.sources
  }
  const previous = input.lines[index - 1]
  if (
    previous?.section === line.section &&
    previous.context === context &&
    /continuing airworthiness|Aufrechterhaltung der Lufttüchtigkeit/i.test(previous.text)
  )
    return [intro, previous, line].filter(Boolean)
  return [intro, line].filter(Boolean)
}

function qualifications(line, basis, input, index, { provisions, term }) {
  const { text, context = "", title } = line
  const cae = basis.subject === "CAE"
  if (
    !reviewer.test(text + " " + context) &&
    !(context && reviewer.test(title) && /Mindestvoraussetzung|requirements/i.test(context))
  )
    return
  if (
    /Personalakte|Fortbestand|Erneuerung|personal record|Erweiterung der|Weiterbildung|[|]/i.test(
      text + " " + context,
    )
  )
    return
  const limits = provisions.flatMap(durations)
  const rows = sentences(text)
    .map((s) => {
      const result = cae ? caeQualification(s, term, limits) : camoQualification(s, limits)
      if (result && (uncertain.test(s) || /höchstens|at most|nicht mindestens/i.test(s))) return "open"
      return result
    })
    .filter(Boolean)
  if (
    !cae &&
    position.test(text) &&
    /before .{0,30}nominated|vor der Benennung|currently hold|aktuell innehaben/i.test(
      context + " " + text,
    ) &&
    !/\bnot\b|nicht|ohne|exempt|optional/i.test(context + " " + text)
  )
    rows.push("clear")
  if (!rows.length) return
  const result = cae
    ? decision(rows.includes("finding") ? ["finding"] : rows, ...caeChecks[term])
    : decision(
        rows,
        "Die beschriebene Ersatzqualifikation oder verantwortliche Stellung vor Benennung entspricht der Vorgabe.",
        "Eine Mindestdauer wird unterschritten oder das Verfahren lässt den Wegfall einer weiterhin erforderlichen Voraussetzung zu.",
        "Die Voraussetzungen für das Prüfpersonal sind nicht eindeutig, insbesondere der Umfang anrechenbarer Erfahrung.",
      )
  if (context) result.sources = qualificationSources(line, input, index)
  return result
}

// Check the operative language of the mapped provisions, including parallel
// Part-M and Part-ML references. Duration thresholds are read from the norm.
const norms = {
  reviewSupport: (p) =>
    p.every((s) =>
      /physischen Prüfung muss .{0,60}nicht als freigabeberechtigtes Personal .{0,140}von diesbezüglich qualifiziertem Personal unterstützt werden/.test(
        s,
      ),
    ),
  reviewTiming: (p) =>
    p.every((s) =>
      /muss .+Zeitraum zwischen .+Aufzeichnungen .+physischen Prüfung so kurz wie möglich ist/.test(s),
    ),
  arcSigner: (p) =>
    p.every((s) =>
      /muss die Bescheinigung .+von dem Lufttüchtigkeitsprüfpersonal unterzeichnet werden, das die Prüfung der Lufttüchtigkeit durchgeführt hat/.test(
        s,
      ),
    ),
  arcRecommendation: (p) =>
    p.some((s) => /Empfehlung .+Behörde des Eintragungsmitgliedstaats/.test(s)) &&
    p.some((s) => /Empfehlung .+wenn die unter Nummer 1 genannten Bedingungen nicht erfüllt sind/.test(s)) &&
    p.some((s) => /muss eine Bescheinigung .+ausgestellt werden/.test(s) && !/Empfehlung/.test(s)),
  staffQualification: (p) =>
    p.every((s) =>
      /muss die (?:Kompetenz|Befähigung) das Wissen .+Sicherheitsmanagements und grundlegender menschlicher Faktoren einschließen/.test(
        s,
      ),
    ),
  reviewFormalTraining: (p) =>
    p.some((s) =>
      s.includes("muss eine formale Ausbildung in der luftfahrttechnischen Instandhaltung erhalten haben"),
    ),
  reviewQualificationSubstitution: (p) => p.some((s) => /Teil-66.+hinausgeht.+mindestens/.test(s)),
  reviewQualifications: (p, basis) =>
    basis.subject === "CAE"
      ? p.some((s) =>
          /mindestens .+Segelflugzeugen und Ballonen und mindestens .+anderen Luftfahrzeugen/.test(s),
        )
      : p.some((s) =>
          /muss eine formale Ausbildung in der luftfahrttechnischen Instandhaltung erhalten haben/.test(s),
        ) &&
        p.some((s) => /Teil-66.+luftfahrttechnischen Abschluss/.test(s)) &&
        (p.some((s) =>
          /mindestens .+Segelflugzeugen und Ballonen und mindestens .+anderen Luftfahrzeugen/.test(s),
        ) ||
          (p.some((s) => /muss eine Position .+einschlägigen Verantwortlichkeiten innehaben/.test(s)) &&
            p.some((s) => /Punkt \(a\)\(2\).+ersetzt werden.+zusätzlich/.test(s)))),
}

export function reviewDuties(input, basis, { includeSupport = true } = {}) {
  const checks = {}
  for (const [term, rule, check] of [
    ["reviewSupport", "checkReviewProcedure", support],
    ["reviewTiming", "checkReviewProcedure", timing],
    ["arcSigner", "checkReviewProcedure", signer],
    ["arcRecommendation", "checkReviewProcedure", recommendation],
    ["staffQualification", "checkReviewQualifications", competence],
    ["reviewQualifications", "checkReviewQualifications", qualifications],
    ["reviewQualificationSubstitution", "checkReviewQualifications", qualifications],
    ["reviewFormalTraining", "checkReviewQualifications", qualifications],
  ]) {
    // Keep the earlier CAME method available for comparison with its pinned series.
    if (term === "reviewSupport" && !includeSupport) continue
    let provisions, valid
    checks[term] = [
      rule,
      (line, regulations, active, index) => {
        provisions ??= normTexts(regulations, term).flat()
        const row = check(line, regulations, active, index, { provisions, term })
        if (!row) return
        valid ??= norms[term](provisions, regulations)
        return valid
          ? row
          : {
              ...row,
              status: "open",
              reason: "Der Wortlaut der maßgeblichen Vorschrift erfordert eine gesonderte Prüfung.",
            }
      },
    ]
  }
  return procedureTasks(input, basis, checks)
}
