import { consensus, evidenceTask, notApplicable } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
import { timePeriods } from "./normalize.js"
import { retentionValue } from "./norm-values.js"
import { compareRetention } from "./retention.js"

export const CAE_RETENTION = {
  retainReviewFiles: {
    title: "Aufbewahrung von Prüfpersonalakten und Überwachungsnachweisen",
    version: 5,
    mode: "local",
  },
}

const staff = "reviewStaffRetention",
  monitoring = "monitoringRetention"
const reviewer =
  /\bARS\b|Lufttüchtigkeitsprüf(?:personal|er)|Person.{0,42}Lufttüchtigkeitsprüfungen|Prüfer(?:s|in|innen)? (?:für die |der )Lufttüchtigkeit|Prüfpersonal.{0,30}Lufttüchtigkeit|Personal.{0,32}Prüfung der Lufttüchtigkeit|Prüfung der Lufttüchtigkeit.{0,32}Person|airworthiness review staff|CAO\.A\.045\s*\(e\)/i
const records = /akte[n]?\b|unterlagen|aufzeichnungen|nachweise|dokumentation|dossiers?|records?|files?/i
const quality =
  /Qualitäts(?:sicherungs)?system|Qualitätssicherung|Qualitätsüberwachung|\bQS\b|quality (?:system|assurance|records)|CAO\.A\.100\s*\([bc]\)/i
const oversight = /überwach|monitoring|oversight|audit|CAO\.A\.100\s*\(c\)/i
const internal =
  /(?:anstelle|statt) (?:eines |des )?Qualitätssicherungssystems|CAO\.A\.100\s*\(e\) und \(f\)/i
const departure =
  /\b(?:ab|nach|seit|mit) (?:dem |ihrem |seinem |deren |dessen )?(?:(?:Tag|Datum|Zeitpunkt) des )?(?:Ausscheiden|(?:Betriebs)?austritt|Verlassen|(?:Ende|Beendigung) (?:(?:der|des) )?(?:jeweiligen )?(?:Beschäftigung|Arbeitsverhältnis))|\bscheidet .{1,100} aus\b|\bverlässt .{1,80}(?:Organisation|Betrieb)|(?:after|following) (?:departure|leaving|the staff are no longer employed)/i

function personnel(line, view) {
  if (!records.test(line.text) || /(?:Zulassung|Eintragung) des Luftfahrzeugs/i.test(line.text)) return
  if (reviewer.test(line.text) && !/Außerbetrieb|Ausserbetrieb/i.test(line.text)) return [line]
  if (!/personalakt|personalunterlag/i.test(line.text)) return
  // Follow an explicit reference into the personnel lists. Keep an unbounded range open.
  for (const [id, ref] of view.get(line.id).references) {
    if (ref.book) continue
    const start = view.find(({ source }) => source.section === id)[0]?.source
    if (!start) continue
    if (reviewer.test(start.title)) return [line, start]
    if (!/\bff\b/.test(line.text) || !/Personal/i.test(start.title)) continue
    const prefix = id.slice(0, id.lastIndexOf(".") + 1)
    const lists = new Map()
    for (const { source } of view.find(
      ({ source: s }) => s.section.startsWith(prefix) && /Personal/i.test(s.title),
    )) {
      lists.getOrInsert(source.section, source)
    }
    for (let n = Number(id.slice(prefix.length)) + 1; lists.has(prefix + n); n++) {
      const next = lists.get(prefix + n)
      if (reviewer.test(next.title)) return [line, next]
    }
  }
}

function periodStatus(line, spec, amounts) {
  const { text } = line
  if (amounts.length !== 1 || /\b(?:nie|weder|früher als|später als)\b/i.test(text)) return "open"
  let [amount] = amounts
  if (spec.id === staff && /vor Ablauf von\s*$/i.test(amount.before)) {
    if (
      !/\b(?:vernichtet|gelöscht|vernichten|löschen)\b/i.test(text) ||
      /\b(?:verboten|untersagt|unzulässig|ausgeschlossen|keinesfalls)\b/i.test(text)
    )
      return "open"
    // Destruction before a deadline sets an exclusive upper bound.
    amount = { ...amount, before: amount.before.replace(/vor Ablauf von\s*$/i, "weniger als ") }
  }
  return compareRetention(line, spec, amount, text, spec.id === staff ? departure : undefined)
}

function reviewPeriod(input, spec) {
  const term = spec.id
  const { view, lines } = input
  const rows = []
  let alternative
  for (const line of lines) {
    const { text, context, title } = line
    if (obsoleteChart(title) || /:note\d+$/.test(line.id)) continue
    if (term === monitoring && internal.test(text) && /innerbetriebliche Prüfungen/i.test(text))
      alternative = line
    if (
      !/bewahr|archiv|verwahr|vorhalt|speicher|aufzubewahr|lösch|gelöscht|vernicht|retention|retain|kept/i.test(
        [text, context].join(" "),
      )
    )
      continue
    const amounts = timePeriods(view.get(line.id))
    if (!amounts.length) continue
    const sources = term === staff ? personnel(line, view) : monitoringSources(line)
    if (!sources) continue
    rows.push({ status: periodStatus(line, spec, amounts), sources })
  }
  return assess(rows, alternative, spec)
}

function assess(rows, alternative, spec) {
  if (!rows.length && alternative)
    return {
      status: "clear",
      sources: [alternative],
      ...notApplicable("Innerbetriebliche Prüfungen ersetzen das Qualitätssicherungssystem."),
    }
  if (!rows.length) return
  const status = alternative ? "open" : consensus(rows)
  const sources = [...new Set(rows.flatMap((r) => r.sources))]
  if (alternative) sources.push(alternative)
  const reason =
    status === "open"
      ? spec.id === monitoring
        ? "Aufbewahrungsdauer oder Geltungsbereich ist unklar."
        : "Dauer, Fristbeginn oder Geltungsbereich ist unklar."
      : "Die Mindestfrist von " +
        spec.months +
        " Monaten" +
        (spec.start ? " ab " + spec.start : "") +
        (status === "clear" ? " ist eingehalten." : " ist unterschritten.")
  return { status, sources, reason }
}
function monitoringSources(line) {
  const { text, title, context } = line
  if (
    /innerbetr/i.test(text) ||
    !oversight.test(text) ||
    !quality.test([text, title, context].join(" ")) ||
    /lieferant|supplier|auditintervall/i.test(text)
  )
    return
  if (records.test(text) || /protokoll|bericht|reports?|dokumente/i.test(text)) return [line]
}

export function caeRetention(input, regulations) {
  if (regulations.subject !== "CAE") return []
  const tasks = []
  for (const term of [staff, monitoring]) {
    const spec = retentionValue(regulations, term)
    const result = reviewPeriod(input, { ...spec, id: term })
    if (result) tasks.push(evidenceTask(input.document.id, term, { rule: "retainReviewFiles", ...result }))
  }
  return tasks
}
