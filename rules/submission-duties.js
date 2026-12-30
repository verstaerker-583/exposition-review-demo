import { procedureTasks } from "./procedure-tasks.js"
import { mappedValue, normTexts } from "./norm-values.js"
import { count, timePeriods } from "./normalize.js"

export const SUBMISSION_DUTIES = {
  checkSubmissionDuties: {
    title: "Änderungsanträge, alternative Nachweisverfahren und Folgemeldungen",
    version: 3,
    mode: "local",
  },
}

const open = (reason) => ({ status: "open", reason })
const finding = (reason) => ({ status: "finding", reason })
const clear = (reason) => ({ status: "clear", reason })
const changed = open("Der maßgebliche Wortlaut der Vorschrift ist nicht eindeutig zugeordnet.")
const uncertain =
  /\?|Entwurf\b|Beispiel|früher|vormals|historisch|draft\b|example|formerly|unless|es sei denn|ausnahmsweise/i
const negated = /\b(?:nicht|kein\w*|never|not|no|neither|weder)\b/i
const alternative = /alternative[nrs]? (?:Nachweisverfahren|means)|\bAltMoCs?\b/i
const submission =
  /\b(?:legt|legen|reicht|reichen|einreichen|eingereicht|einzureichen|vorgelegt|vorzulegen|vorlegen|(?<!nach )Vorlage|Einreichung|submit(?:s|ted)?|submission|sends?|sent|senden|sendet)\b|übermittel/i
const sentences = (text) => text.split(/(?<=[.!?])(?<!e\.g\.|i\.a\.w\.|z\.B\.)\s+(?=[A-ZÄÖÜ])/u)

function authority(text, basis) {
  const military = /\bLufABw\b/i.test(text)
  const civil =
    /(?:\bLBA\b|\bACG\b|Luftfahrt-Bundesamt|Austro Control|zuständige[nr]? Behörde|competent authority)/i.test(
      text,
    )
  return basis.regime === "DEMAR" ? military && !/\b(?:LBA|ACG)\b/i.test(text) : civil && !military
}

const lateFiling =
  /nach (?:der |deren )?(?:ersten |erstmaligen |erstmaliger )?(?:Anwendung|Nutzung|Umsetzung|Einführung|Inbetriebnahme)|after (?:the )?(?:first |initial )?(?:use|implementation|application)|nach Aufnahme der Nutzung/i
const optionalContent =
  /(?:Bewertung|Beschreibung|Handbuchänderung|Verfahrensänderung|Revisionen|assessment|description|revisions).{0,55}(?:entfällt|entfallen|optional|freiwillig|verzichtbar|nicht (?:nötig|erforderlich)|weggelassen|omitted|not required)|verzichtet .{0,30}auf .{0,30}(?:Bewertung|Beschreibung)/i

// Keep the filing and its contents together. A reference to a planned revision is not the revision.
function alternativeSubmission({ text }, basis) {
  if (!alternative.test(text) || uncertain.test(text)) return
  const filings = sentences(text).filter(
    (s) => (alternative.test(s) || /für (?:künftige )?Alternativen/i.test(s)) && submission.test(s),
  )
  if (!filings.length) return
  const partial = open(
    "Zeitpunkt, Empfänger oder vollständiger Inhalt der Vorlage sind nicht eindeutig belegt.",
  )
  if (filings.length !== 1 || optionalContent.test(text)) return partial
  const [s] = filings
  if (!authority(s, basis) || negated.test(s)) return partial
  const law = normTexts(basis, "alternativeSubmission").flat().join(" ")
  if (
    !/vor deren Anwendung eine vollständige Beschreibung/.test(law) ||
    !/alle eventuell relevanten Änderungen von Handbüchern oder Verfahren/.test(law) ||
    !/Bewertung, mit der die Einhaltung/.test(law) ||
    !authority(law, basis)
  )
    return changed
  const before =
    /vorab|vor (?:der |deren |jeder )?(?:ersten )?(?:Anwendung|Nutzung|Umsetzung)|(?:before|prior to) (?:first )?(?:use|implementation|application)/i.test(
      s,
    )
  if (before && lateFiling.test(text)) return partial
  if (lateFiling.test(s))
    return finding(
      "Das alternative Nachweisverfahren soll der Behörde erst nach der Anwendung vorgelegt werden.",
    )
  if (
    /ohne (?:eine |die )?(?:Bewertung der (?:Regelkonformität|Einhaltung)|Konformitätsbewertung|vollständige Beschreibung|(?:relevante|einschlägige)n? (?:Änderungen|Handbuch- und Verfahrensänderungen))|without (?:a )?(?:compliance assessment|full description)|nur (?:eine )?Kurzbeschreibung|unvollständige Beschreibung|incomplete description/i.test(
      s,
    )
  )
    return finding("Die Vorlage schließt einen vorgeschriebenen Bestandteil ausdrücklich aus.")
  const description = /\b(?:vollständige|lückenlose) Beschreibung|\b(?:full|complete) description/i
  const revisions =
    /\b(?:relevante|einschlägige)[nr]? (?:Handbuch- und Verfahrensänderungen|Änderungen (?:an|von|der) Handbüchern? (?:und|oder) Verfahren)|\brelevant (?:manual and procedure revisions|revisions to manuals and procedures)/i
  const assessment =
    /Konformitätsbewertung|Bewertung der (?:Regelkonformität|Einhaltung der (?:DEMARs?|Vorschriften))|compliance assessment|assessment of compliance/i
  if (
    !before ||
    ![description, revisions, assessment].every((pattern) => pattern.test(s)) ||
    /Verweis|Referenz|reference to|nur teilweise|a summary of|only (?:a |the )?list/i.test(s)
  )
    return partial
  return clear(
    "Die Vorlage vor Anwendung umfasst die vollständige Beschreibung, die relevanten Änderungen und die Konformitätsbewertung.",
  )
}

// An explicit exception can qualify an otherwise complete procedure later in the paragraph.
const implementation =
  /umsetz|umgesetzt|setz(?:t|en) [^.!?]{0,125} um\b|in Kraft (?:treten|setzen|gesetzt)|tritt .{0,75}in Kraft|durchgeführt|durchführen|implement|take effect/i
const beforeApproval =
  /(?:vor|ohne) (?:(?:dem )?(?:Erhalt|Eingang|Vorliegen|Erteilung|Zugang|Erhalt der Mitteilung) )?(?:(?:der|die|einer?|deren) )?(?:(?:formell|förmlich|schriftlich|behördlich|vorherig|erforderlich)e[nr]? ){0,2}Genehmigung|(?:before|without) (?:receipt of |receiving |obtaining )?(?:the )?(?:prior |formal |written )?(?:authority |ACG |LufABw )?approval|bevor .{0,55}Genehmigung .{0,25}(?:vorliegt|erteilt|eingegangen)/i
const priorApproval =
  /erst nach (?:Erhalt |Eingang |Erteilung |Vorliegen )?(?:der )?(?:formellen |förmlichen |schriftlichen )?Genehmigung|(?<!without )prior (?:ACG |LBA |LufABw )?approval|only be implemented (?:following|after)/i
const wrongScope =
  /nicht genehmigungspflichtig|nicht der Genehmigung|(?:do )?not requir|minor changes|type design|AMP changes|Instandhaltungsprogramm|Prüfprogramm|maintenance program|application for a permit|Meldung/i
function earlyChange(sentence) {
  if (wrongScope.test(sentence) || alternative.test(sentence) || negated.test(sentence)) return false
  if (!implementation.test(sentence) || !beforeApproval.test(sentence)) return false
  // Proposals, preparation and prohibitions are not permission to implement.
  return !/unzulässig|untersagt|verboten|ausgeschlossen|forbidden|prohibited|Antrag auf Umsetzung|Planung der Umsetzung|Vorbereitung der Umsetzung/i.test(
    sentence,
  )
}

function changeProcedure(text) {
  if (!/Änderung|\b(?:changes?|amendments?)\b/i.test(text) || uncertain.test(text)) return
  const clauses = sentences(text)
  const scope = clauses.find(
    (s) =>
      !alternative.test(s) &&
      !wrongScope.test(s) &&
      /Genehmigung|approval/i.test(s) &&
      /genehmigungspflichtige[nr]? .{0,35}Änderung|Genehmigung .{0,80}Änderung|Änderung.{0,120}(?:beantragt|umgesetzt|umsetzen|Genehmigung|Auflagen)|(?:changes?|amendments?).{0,100}(?:requir\w* (?:prior )?approval|implement|for approval)|(?:prior )?approval for changes/i.test(
        s,
      ),
  )
  if (!scope) return
  const i = clauses.indexOf(scope)
  const selected = [scope]
  for (const sentence of clauses.slice(i + 1, i + 4)) {
    if (
      !/^(?:Sie |Er |Der Antrag |Die Änderung |Während |Bis |CAME amendments |The (?:last|change)|[A-Z]\w+ submits )/i.test(
        sentence,
      ) ||
      wrongScope.test(sentence) ||
      alternative.test(sentence)
    )
      break
    selected.push(sentence)
  }
  const procedure = selected.join(" ")
  if (
    implementation.test(procedure) ||
    /beantragt|Antrag|Auflagen|Unterlagen|submits?|handed over|until .{0,60}approved/i.test(procedure)
  )
    return procedure
}

function changeImplementation({ text }, basis) {
  const procedure = changeProcedure(text)
  if (!procedure) return
  const partial = open(
    "Antrag, Unterlagen, Genehmigungszeitpunkt und behördliche Übergangsauflagen sind nicht gemeinsam belegt.",
  )
  const law = normTexts(basis, "changeImplementation").flat().join(" ")
  if (
    !/Antrag (?:muss|wird) vor der Umsetzung/.test(law) ||
    !/(?:einschlägige|alle relevanten) Unterlagen/.test(law) ||
    !/erst nach Erhalt der formellen Genehmigung/.test(law) ||
    !/Während solcher Änderungen .+ festgelegten, jeweils .+ Bedingungen/.test(law) ||
    !authority(law, basis)
  )
    return changed
  if (
    /beachtet (?:die )?(?:behördlichen )?Übergangsauflagen nicht|does not comply with (?:ACG|LufABw|authority) conditions/i.test(
      procedure,
    )
  )
    return finding(
      "Das Verfahren sieht ausdrücklich vor, die behördlichen Übergangsauflagen nicht einzuhalten.",
    )
  if (negated.test(procedure)) return partial
  if (sentences(procedure).some(earlyChange) && !priorApproval.test(procedure))
    return finding("Das Verfahren erlaubt die Umsetzung vor Erhalt der vorgeschriebenen Genehmigung.")
  if (
    /(?:beantragt|Antrag) .{0,90}erst nach (?:der )?Umsetzung|erst nach (?:der )?Umsetzung .{0,60}(?:beantragt|Antrag)|submits? .{0,60}application after implementation/i.test(
      procedure,
    )
  )
    return finding("Der Genehmigungsantrag soll erst nach der Umsetzung gestellt werden.")
  if (
    /ignoriert .{0,40}(?:Auflagen|Bedingungen)|ignores .{0,40}conditions|ohne (?:einschlägige|relevante) Unterlagen|without relevant documents/i.test(
      procedure,
    )
  )
    return finding(
      "Das Verfahren schließt erforderliche Unterlagen oder behördliche Auflagen ausdrücklich aus.",
    )
  const application =
    /beantragt .{0,70}Genehmigung|Antrag .{0,50}vor (?:der )?Umsetzung|application before implementation/i
  const documents =
    /(?:relevante[nr]?|einschlägige[nr]?) Unterlagen|vollständige Handbuch samt Anlagen|relevant documents/i
  const conditions =
    /(?:beachtet|erfüllt) (?:die )?(?:behördlichen )?Übergangsauflagen|hält .{0,50}behördlichen Auflagen ein|complies with (?:ACG|LufABw|authority) conditions throughout the change/i
  if (
    !authority(procedure, basis) ||
    !application.test(procedure) ||
    !submission.test(procedure) ||
    !documents.test(procedure) ||
    !priorApproval.test(procedure) ||
    sentences(text).some(earlyChange) ||
    !conditions.test(procedure)
  )
    return partial
  return clear(
    "Das Verfahren verbindet den Antrag und die Unterlagen mit vorheriger Genehmigung und der Einhaltung der Übergangsauflagen.",
  )
}

const preliminary =
  /vorläufige[nr]? (?:Analyse)?ergebnisse|Zwischenergebnisse|preliminary (?:analysis )?(?:findings|results)|interim results/i
const final =
  /Endergebnis|(?:endgültige|abschließende)[nr]? (?:Analyse)?ergebnisse|final (?:analysis )?(?:outcome|results)/i
const incompleteReport = open(
  "Auslöser, Empfänger, Fristbeginn oder Übermittlung der Folgeergebnisse sind nicht eindeutig belegt.",
)

function reportLimits(basis) {
  const term = "occurrenceFollowUp"
  const law = normTexts(basis, term).map((parts) => parts.join(" "))
  if (
    law.length !== 2 ||
    !law.every(
      (t) =>
        /Risiko für die (?:zivile )?Flugsicherheit/.test(t) &&
        /Mitteilung des Ereignisses durch den Meldenden/.test(t) &&
        /erforderlichenfalls unmittelbar nach Verfügbarkeit/.test(t) &&
        /ab dem Tag der Meldung des Ereignisses/.test(t),
    )
  )
    return
  const days = count(mappedValue(basis, term, "preliminaryDays"))
  const months = count(mappedValue(basis, term, "finalMonths"))
  if (days && months) return { days, months }
}

// A time limit may precede the object, but not in an unrelated sentence.
function deadline(periods, clause, name) {
  const matching = sentences(clause).filter((s) => name.test(s))
  if (matching.length !== 1) return
  const [sentence] = matching
  const times = periods.filter((p) => sentence.includes(p.raw))
  if (times.length !== 1 || times[0].conflict) return
  const [period] = times
  if (
    !/(?:binnen|innerhalb(?: von)?|within|spätestens(?: nach)?|höchstens|at most|no later than|maximal|Frist von|Frist beträgt) $/i.test(
      period.before,
    )
  )
    return
  return period
}

function completeResults(initial, end) {
  return (
    /Maßnahmen|actions/i.test(initial) &&
    /erforderlichenfalls|bei Bedarf|falls erforderlich|if required|where necessary/i.test(end) &&
    /sobald (?:sie )?verfügbar|unmittelbar nach Verfügbarkeit|as soon as available/i.test(end)
  )
}

// Separate the two clocks. Ninety days need not equal three calendar months.
function reportDeadlines(report, periods, { days, months }) {
  const firstStart =
    /(?:ab|nach|seit) (?:dem Tag )?(?:der )?(?:Mitteilung|Meldung|Ereignismeldung)(?: des Ereignisses)? (?:durch (?:den Meldenden|die meldende Person|den Melder)|des Meldenden|der meldenden Person)|(?:of|from|after) (?:the )?(?:notification|report)(?: of the occurrence)? by the reporter/i
  const finalStart =
    /(?:ab|nach|seit) (?:dem Tag )?(?:der )?(?:Meldung|Ereignismeldung)\b(?! (?:der Ergebnisse|an die Behörde|an das LBA))|(?:of|from|after) (?:the )?(?:occurrence )?report\b/i
  const split = preliminary.test(report) ? report.search(final) : 0
  const initial = split < 0 ? report : report.slice(0, split)
  const end = split < 0 ? "" : report.slice(split)
  const first = firstStart.test(initial) ? deadline(periods, initial, preliminary) : undefined
  const last = finalStart.test(end) ? deadline(periods, end, final) : undefined
  if (first?.days > days || first?.months * 28 > days)
    return finding(
      "Die Frist für die vorläufigen Ergebnisse überschreitet " +
        days +
        " Tage ab Mitteilung durch den Meldenden.",
    )
  if (last?.months > months || last?.days > 31 * months)
    return finding(
      "Die reguläre Frist für die Endergebnisse überschreitet " + months + " Monate ab Ereignismeldung.",
    )
  if (!(first?.days > 0 && last?.months > 0) || !completeResults(initial, end)) return incompleteReport
  return clear(
    "Vorläufige Ergebnisse und Maßnahmen sowie erforderliche Endergebnisse sind für den genannten Meldeweg fristgerecht vorgesehen.",
  )
}

function reportRoute(text) {
  const national =
    /\b(?:LBA|ACG)\b|Luftfahrt-Bundesamt|zuständige[nr]? (?:nationale[nr]? )?Behörde|competent (?:national )?authority/i.test(
      text,
    )
  const agency =
    /von der EASA (?:zugelassen|zertifiziert)|EASA[- ](?:certified|approved)|Art(?:ikel|\.) 13 ?(?:\(5\)|Abs(?:atz|\.) 5)/i.test(
      text,
    )
  const recipient = /(?:(?<!von )der |an die |to (?:the )?)EASA\b/i.test(text)
  if (national && recipient) return "ambiguous"
  if (agency && national) return "misdirected"
  if (agency ? recipient : national) return "known"
}

function occurrenceFollowUp(line, basis, input) {
  const { text, title } = line
  if (
    uncertain.test(text) ||
    !/Ereignis|Meldung|occurrence|report|Mitteilung .{0,30}Meldenden/i.test(title + " " + text)
  )
    return
  const risk = /risik(?:o|en)|risks?\b/i
  if (!risk.test(text)) return
  const relevant = sentences(text).filter((s) => risk.test(s) || preliminary.test(s) || final.test(s))
  const report = relevant.join(" ")
  if (
    !(preliminary.test(report) || final.test(report)) ||
    !/übermittel|meldet|sendet|leitet .+ weiter|erhält|gehen .{0,90}an|supplies|sends?|transmits?|reports?|submit|receives?/i.test(
      report,
    )
  )
    return
  if (
    negated.test(report) ||
    /mindestens|at least|ungefähr|etwa |circa |about |zwischen |between /i.test(report)
  )
    return incompleteReport
  const safety =
    /Flugsicherheitsrisik(?:o|en)|Risik(?:o|en) für die (?:zivile )?Flugsicherheit|(?:flight |aviation )safety risk/i.test(
      text,
    )
  const route = reportRoute(report)
  if (!safety || route === "ambiguous") return incompleteReport
  if (!route && !/der Behörde|an die Behörde|to the authority/i.test(report)) return incompleteReport
  const limits = reportLimits(basis)
  if (!limits) return changed
  if (route === "misdirected")
    return finding(
      "Für die von der EASA zugelassene Organisation ist die nationale Behörde statt der Agentur als Empfänger genannt.",
    )
  const result = reportDeadlines(report, timePeriods(input.view.get(line.id)), limits)
  // Both reporting routes have the same maximum durations.
  return !route && result.status !== "finding" ? incompleteReport : result
}

export function submissionDuties(input, basis) {
  return procedureTasks(input, basis, {
    changeImplementation: ["checkSubmissionDuties", changeImplementation],
    alternativeSubmission: ["checkSubmissionDuties", alternativeSubmission],
    occurrenceFollowUp: ["checkSubmissionDuties", occurrenceFollowUp],
  })
}
