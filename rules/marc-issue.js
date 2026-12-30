import { evidenceTask, requiresOnly } from "./evidence-tasks.js"
import { normTexts } from "./norm-values.js"
import { procedureLines } from "./procedure-tasks.js"

const questions = {
  arcIssueAirworthiness: {
    fields: ["airworthinessDoubts", "issueProhibition"],
    norm: /MARC darf nicht ausgestellt .*Belege .*Hinweise .*nicht lufttüchtig/,
    clear: "Bei Hinweisen auf fehlende Lufttüchtigkeit ist die MARC-Ausstellung ausgeschlossen.",
    finding: "Das Verfahren erlaubt die MARC-Ausstellung trotz Hinweisen auf fehlende Lufttüchtigkeit.",
  },
  arcClosure: {
    fields: ["nonconformities", "correctiveActionCompletion", "certificateIssueSequence"],
    norm: /MARC darf erst ausgestellt werden, wenn alle Beanstandungen behoben wurden/,
    clear: "Offene Beanstandungen schließen die MARC-Ausstellung aus.",
    finding: "Das Verfahren lässt die MARC-Ausstellung vor Behebung aller Beanstandungen zu.",
  },
}

const certificate = /\bMARC\b|Form(?:blatt)? 15b/i
const doubt =
  /Luftuntüchtig|Zweifel.*Lufttüchtigkeit|(?:Hinweis|Anzeichen|Beleg|Nachweis).*?(?:fehlend|mangelnd|nicht|eingeschränkt).*lufttüchtig/i
const defect = /beanstand|Befund|Nichtkonformität|Abhilfemaßnahme|Feststellung|Abweichung/i
const refusal =
  /verweigert|untersagt|verboten|ausgeschlossen|unzulässig|unterbleibt|keinesfalls|\bkein(?:e|en)? MARC|nicht (?:mehr )?(?:ausstellen|ausgestellt|erteilt|unterzeichn)|weder ausgestellt|sperr(?:t|en) die .*Ausstellung|gesperrt/i
const issue = /ausstell|ausgestellt|stellt .* aus\b|erteil|unterzeichn|unterschr|zulässig/i
const resolved =
  /(?:ausgeräumt|widerlegt|entkräftet|geklärt|beseitigt)|(?:nach|bis zur) (?:vollständigen )?(?:Klärung|Ausräumung)/i

// An administrative closure followed by an explicitly earlier issue does
// not establish that the underlying defect has actually been corrected.
const administrative = /(?:für |als )?erledigt|Erledigung|schließ|abgeschlossen/i
const sequence = /\bbevor\b|\bvor (?!Ablauf|Ende|der nächsten|dem nächsten)/i
const prohibition =
  /nicht (?:mehr )?(?:zulässig|gestattet|erlaubt)|bis .{0,70}zurückgestellt|nicht (?:vorzeitig |selbst |mehr )?(?:ausstellen|erteilen|unterschreiben)|darf nicht (?:das |ein )?MARC ausstellen/i
const permission =
  /\b(?:darf|kann|dürfen|können|erlaubt|zulässig|gestattet|möglich|dennoch|trotz|ungeachtet)\b/i
const early =
  /\bvor (?:der |dem |ihrer |deren |vollständiger |tatsächlicher )?(?:(?:tatsächlichen|vollständigen) )?(?:Behebung|Beseitigung|Einbau|Umsetzung|Korrektur|Abschluss|Ausführung|Ergänzung|Berichtigung|Nacharbeit)|noch offen|nachträglich|ausstehend|unbehoben|noch aussteht|nicht (?:vollständig )?(?:behoben|abgeschlossen)|(?:bei|trotz) offene[nr]?/i

function decide(s, previous, term) {
  if (/\?|Entwurf|Verlängerung (?:des|eines) MARC/i.test(s)) return
  const doubts = term === "arcIssueAirworthiness"
  const subject = doubts ? doubt : defect
  const current = subject.test(s)
  const priorClosure = defect.test(previous) && administrative.test(previous)
  if (!current && (doubts || !defect.test(previous) || !(priorClosure || early.test(s)))) return
  if (!certificate.test(s) && !(certificate.test(previous) && issue.test(s))) return
  if (/nicht (?:verweigert|untersagt|verboten|ausgeschlossen|unzulässig)/i.test(s)) return "open"
  if (refusal.test(s) || prohibition.test(s))
    return /außer|es sei denn|ausgenommen|grundsätzlich|in der Regel/i.test(s) ? "open" : "clear"
  return doubts ? airworthiness(s) : closure(s, priorClosure)
}

function airworthiness(s) {
  if (!issue.test(s)) return "open"
  if (/hindern?.* nicht|nicht entgegen|kein Hindernis/i.test(s)) return "finding"
  if (resolved.test(s) && !/ungeklärt|nicht (?:ausgeräumt|geklärt)|trotz|ungeachtet/i.test(s)) return "clear"
  if (permission.test(s) || /auch bei|weiterhin|fortbestehend|bestehen|noch nicht|selbst bei/i.test(s))
    return "finding"
  return "open"
}

function closure(s, priorClosure) {
  if (/genügt nicht|reicht nicht|ersetzt nicht/i.test(s)) return
  if (permission.test(s) && /(?:Abhilfe|Korrektur|Behebung).*(?:aussteht|nicht erfolgt)/i.test(s))
    return "finding"
  if (
    /gilt|gelten|wertet|betrachtet|behandeln/i.test(s) &&
    /behoben|abgeschlossen|erledigt/i.test(s) &&
    /Plan|zusag|eingeleitet|festgelegt|Auftrag|aussteht/i.test(s)
  )
    return "open"
  if (!issue.test(s)) return "open"
  if (/(?:keine|keinerlei) .{0,55}offen|ohne offene |vor (?:der )?MARC-Ausstellung .*behoben/i.test(s))
    return "clear"
  if (early.test(s)) return "finding"
  if (
    (priorClosure || administrative.test(s)) &&
    sequence.test(s) &&
    !/vor (?:der )?(?:MARC-)?Ausstellung/i.test(s)
  )
    return "finding"
  if (
    /(?:alle|sämtlich).*(?:behoben|beseitigt|abgeschlossen|erledigt)|(?:Behebung|Beseitigung|Abschluss) (?:aller|sämtlicher)/i.test(
      s,
    )
  )
    return "clear"
  if (permission.test(s) && /zugesagt|geplant|eingeleitet|vereinbart|Maßnahmenplan/i.test(s)) return "finding"
  return "open"
}

export function marcIssue(input, basis) {
  if (basis.subject !== "CAME" || basis.regime !== "DEMAR") return []
  const tasks = []
  const lines = procedureLines(input)
  for (const [term, q] of Object.entries(questions)) {
    if (!requiresOnly(basis.requirements[term], ...q.fields)) continue
    const rows = []
    for (const line of lines) {
      const sentences = line.text.split(/(?<=[.!?;])\s+(?=\p{Lu})/u)
      for (const [i, s] of sentences.entries()) {
        const status = decide(s, sentences[i - 1] ?? "", term)
        if (status) rows.push({ status, line, primary: term === "arcClosure" && !doubt.test(s) })
      }
    }
    if (!rows.length) continue
    const norms = normTexts(basis, term).flat()
    const valid = norms.length && norms.every((s) => q.norm.test(s))
    // An explicit permission remains a contradiction alongside a general prohibition.
    const status = valid ? ["finding", "open", "clear"].find((v) => rows.some((r) => r.status === v)) : "open"
    const reason = q[status] ?? "Die Ausstellungsvoraussetzungen sind nicht eindeutig belegt."
    const sources = [
      ...new Set(
        rows
          .filter((r) => !valid || r.status === status)
          .sort((a, b) => Number(b.primary) - Number(a.primary))
          .map((r) => r.line),
      ),
    ]
    tasks.push(evidenceTask(input.document.id, term, { rule: "checkMarcIssue", status, reason, sources }))
  }
  return tasks
}
