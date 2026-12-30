import { arcValues } from "./norm-values.js"
import { quantity, count } from "./normalize.js"
import { regime } from "./arc-extension.js"

export const RULES = {
  checkArcDeadlines: {
    title: "Fristen für ARC-Prüfung, Verlängerung und Versand",
    version: 4,
    mode: "local",
    explanation:
      "Für Teil-ML im deutschsprachigen CAE bleiben unklare Bezugsdaten und mehrere mögliche Versandfristen offen.",
  },
}
let civil
export function loadDeadlines(values) {
  civil = values
}

function descriptions({ advance: early, copy: dispatch, repetitions: maximum, years, days }) {
  return {
    reviewAdvance: [
      "ML.A.901(f)",
      `Bei unverändertem Prüfintervall sind bis zu ${early} Tage Vorziehung zulässig.`,
    ],
    arcCopyDeadline: [
      "ML.A.901(i)",
      `Die Kopie muss binnen ${dispatch} Tagen nach Ausstellung oder Verlängerung an die zuständige Behörde versandt werden.`,
    ],
    arcExtensionLimit: [
      "ML.A.902(a)",
      `Zulässig sind höchstens ${maximum} aufeinanderfolgende Verlängerungen um je ${years} ${count(years) === 1 ? "Jahr" : "Jahre"}.`,
    ],
    extensionStart: [
      "ML.A.902(a)",
      `Mehr als ${days} Tage vor Ablauf zählt der Verlängerungstag, sonst das bisherige Ablaufdatum.`,
    ],
  }
}
function measure(value, unit, base = "Tag") {
  const q = quantity(value, unit),
    scale = quantity("1", base)
  if (q?.dimension === scale.dimension && q.value > 0) return q.value / scale.value
}
function upper(value, max) {
  return value === undefined ? "open" : value > max ? "finding" : "clear"
}

function advance(text, max) {
  const clause = text
    .split(/(?<=\.)\s+(?=[A-ZÄÖÜ])/)
    .find(
      (s) =>
        /prüfung/i.test(s) && !/verlängerungsprüfung/i.test(s) && /vor (?:dem )?ablauf|vorgezogen/i.test(s),
    )
  if (!clause) return "open"
  const m = clause.match(
    /(?:maximal|höchstens|bis zu|nicht mehr als|≤)\s*([\wäöü]+) (tagen?|wochen?|stunden?) (?:vor (?:dem )?ablauf|vorgezogen)/i,
  )
  if (
    !m ||
    /nicht (?!mehr als)|unterbrechung|verlust/i.test(clause) ||
    !/unverändert\w* (?:prüf)?intervall|kontinuität|bisherige[rn]? ablauftermin|tag bleibt gleich|unverändert\w* stichtag/i.test(
      clause,
    )
  )
    return "open"
  return upper(measure(m[1], m[2]), max)
}

function copy(text, max) {
  // A second time span may qualify or replace the first deadline.
  if ((text.match(/\b[\wäöü]+ (?:tagen?|wochen?|stunden?)\b/gi) ?? []).length !== 1) return "open"
  // The same ARC is issued and dispatched in one clause. A competing trigger stays open.
  const m =
    text.match(
      /(?:innerhalb von|binnen|spätestens) ([\wäöü]+) (tagen?|wochen?|stunden?) nach (?:der )?(?:ausstellung|verlängerung)\b/i,
    ) ??
    text.match(
      /^(?:das )?ARC wird (?:von der \w+ )?(?:auf (?:einem |dem )?(?:EASA[- ])?Form(?:blatt)? \d+[a-z]?(?: \([\w.]+\))? )?ausgestellt und muss (?:dem LBA|der (?:zuständigen )?Behörde) (?:innerhalb von|binnen) ([\wäöü]+) (tagen?|wochen?|stunden?) (?:zugesandt|gesandt|versandt|übermittelt) werden(?:\.|$)/i,
    )
  if (
    !m ||
    /\b(?:nicht|kein|ohne)\b|prüfbericht|empfehlung/i.test(text) ||
    /nach (?:der )?(?:ausstellung|verlängerung) (?:der|des) (?!ARC\b|(?:zuständigen )?Behörde\b)/i.test(
      text,
    ) ||
    !/behörde|\bLBA\b/i.test(text) ||
    !/vers[ae]nd|zusend|zugesandt|gesandt|übermittel/i.test(text)
  )
    return "open"
  return upper(measure(m[1], m[2]), max)
}

function repetitions(text, max, duration) {
  const m = text.match(
    /^das ARC (?:darf|kann) (?:höchstens |maximal )?(\d+|zwei|drei|vier|ein)-?mal (?:hintereinander |aufeinanderfolgend )?um (?:jeweils |je )?([\wäöü]+) (jahre?|monate?) verlängert werden\.?$/i,
  )
  if (!m) {
    const match = text.match(/^bevor die (\d+)-malige verlängerung des ARC zulässig ist,/i)
    return match ? upper(Number(match[1]) || undefined, max) : "open"
  }
  const times = count(m[1])
  const months = measure(m[2], m[3], "Monat")
  if (times > max) return "finding"
  if (!months || !times) return "open"
  return months === duration ? "clear" : "finding"
}

function start(text, threshold) {
  const first = text.split(/\.\s+\(Beispiel/i)[0]
  if (/\b(?:nicht|kein|ohne)\b/i.test(first)) return "open"
  const previous =
    /bisherige[nmrs]* ablaufdatum|gültigkeitsdatum des aktuellen ARC|bisherige[rn]? ablauftermin/i.test(first)
  const actual = /datum der (?:verlängerung|prüfung)|verlängerungstag/i.test(first)
  if (actual === previous) return "open"
  if (/^bei (?:einer )?(?:ARC-)?verlängerung nach (?:dem )?ablauf/i.test(first))
    return previous ? "clear" : "finding"
  const m = first.match(
    /(mehr als|bis zu|innerhalb von|genau|höchstens|im zeitraum|in einem zeitraum|\+\/-) ([\wäöü]+) (tagen?|wochen?) vor(?:\/nach)? (?:dem )?ablauf/i,
  )
  if (!m) return "open"
  const days = measure(m[2], m[3])
  if (!days || /\b(?:oder|und) (?:mehr|weniger|genau|bis|\d)/i.test(first)) return "open"
  if (/^mehr als$/i.test(m[1])) return actual && days >= threshold ? "clear" : "finding"
  if (/^genau$/i.test(m[1])) {
    const fromExtension = days > threshold
    return actual === fromExtension ? "clear" : "finding"
  }
  return previous && days <= threshold ? "clear" : "finding"
}

// Require a link from the ARC row of the same table, not a nearby footnote.
export function linkedRow(line, lines) {
  const note = line.id.match(/^(.+:)note(\d+)$/)
  if (!note) return
  return lines.find(
    (l) =>
      l.id.startsWith(note[1]) &&
      /^ARC\s*\|/i.test(l.text) &&
      new RegExp("\\b" + note[2] + "\\)").test(l.text),
  )
}

export function arcDispatch(line, row) {
  const { title, text } = line
  return (
    (row || /\bARC\b/i.test(text) || /(?:versand|verteilung) (?:des )?ARC/i.test(title)) &&
    /kopie|ausfertigung|exemplar|ausgestellt und muss/i.test(text) &&
    /innerhalb|binnen|spätestens/i.test(text) &&
    /behörde|\bLBA\b/i.test(text)
  )
}

export function deadlineTasks({ document, lines, view }, regulations) {
  if (regulations && (regulations.subject !== "CAE" || regulations.regime !== "EASA")) return []
  const values = regulations ? arcValues(regulations) : civil
  const limits = descriptions(values)
  const applies = regime(lines, true),
    tasks = []
  for (const line of lines) {
    const { text, title, section } = line
    if (!applies(section) || /\?/.test(text)) continue
    const entry = view.get(line.id)
    const row = entry.arcRow
    const scope = [title, line.context, text, row?.text].join(" ")
    if (!/\bARC\b/i.test(scope)) continue
    const blocked =
      /entwurf|historisch|aufgehoben|früher|beispiel|ausnahme|falls|nicht (?:zulässig|erlaubt|mehr gültig)|darf nicht|keinesfalls|abweichend|nur wenn|nicht (?:innerhalb|binnen|spätestens|bei)|weder|frühestens|mindestens|ungefähr|circa|jedoch|außer/i.test(
        scope.split(/\.\s+\(Beispiel/i)[0],
      )
    function add(term, status) {
      if (blocked) status = "open"
      const [norm, limit] = limits[term]
      const reason =
        norm +
        " · " +
        limit +
        " " +
        {
          open: "Der Bezug oder die Frist ist nicht eindeutig.",
          clear: "Die genannte Teilangabe ist damit vereinbar.",
          finding: "Die genannte Regelung widerspricht dieser Vorgabe.",
        }[status]
      tasks.push({
        id: [document.id, "checkArcDeadlines", line.id, term].join("/"),
        rule: "checkArcDeadlines",
        section,
        term,
        verdict: status,
        assessment: { rule: "checkArcDeadlines", status, reason, sources: row ? [line, row] : [line] },
      })
    }
    if (
      /prüfung/i.test(text) &&
      /vorgezogen|vor (?:dem )?ablauf/i.test(text) &&
      /prüfung der lufttüchtigkeit|lufttüchtigkeitsprüfung|folgeprüfungen|physische prüfung/i.test(text)
    )
      add("reviewAdvance", advance(text, count(values.advance)))
    if (entry.arcDispatch) add("arcCopyDeadline", copy(text, count(values.copy)))
    if (/(?:\d+-?|ein|zwei|drei|vier)mal/i.test(text) && /verlänger/i.test(text))
      add("arcExtensionLimit", repetitions(text, count(values.repetitions), 12 * count(values.years)))
    if (
      /verlängerung des ARC|ARC-Verlängerung/i.test(scope) &&
      /ablauf/i.test(text) &&
      /gilt|gültigkeitsdatum|ist die gültigkeit|zählt|beginnt|maßgeblich/i.test(text) &&
      !/verlängerungsprüfung/i.test(text)
    )
      add("extensionStart", start(text, count(values.days)))
  }
  return tasks
}
