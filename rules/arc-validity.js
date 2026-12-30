import { consensus, evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
import { compareMonths, timePeriods } from "./normalize.js"
import { validityYears } from "./norm-values.js"
import { provisionsFor, resolveMapping } from "./shared.js"

export const ARC_VALIDITY = {
  checkInitialValidity: { title: "Erstgültigkeit der Prüfbescheinigung", version: 7, mode: "local" },
}

const term = "arcInitialValidity"
const civil =
  /\bARC\b|(?<!military )airworthiness review certificate|Lufttüchtigkeitsprüfbescheinigung|Bescheinigung über die Prüfung der Lufttüchtigkeit/i
const validity =
  /\bgilt\b|\bgültig|geltungsdauer|laufzeit|\bvalid(?:ity)?\b|erstgültig|befrist|läuft .+ ab\b|\bexpires?\b|(?:from (?:first )?issue to|between issue and) expiry|in force|initial term|is good for|stell\w* .{0,50}für .{1,35} aus\b|für .{1,35} ausgestellt|\bissues? .{0,50}for\b|ausstellung für|ausgestellt für|\bissued? for|für die Dauer .+ wirksam/i
const secondary =
  /verlänger|extension|extend|aufbewahr|retention|retain|withdrawn from service|Außerbetriebnahme|supporting documents|\bcop(?:y|ies) of|ablaufdatum|vor Ablauf|before (?:the )?(?:new )?expir|Ablauftermin|Prüfintervall|(?:Melde|Vorlage|Übersendungs|Versand|Unterschrifts|Unterzeichnungs)frist|reporting deadline/i
const uncertain =
  /\b(?:nicht|kein\w*|not|never|unless|es sei denn|instead|oder|or|zwischen(?! Ausstellung und)|between(?! issue and)|mindestens|höchstens|maximal|bis zu|at least|up to|more than|weniger als|mehr als|etwa|ca\.|ungefähr|Entwurf|früher|vormals|draft|formerly|example|Beispiel)\b|[?<>≤≥]|\d\s*[-–/]\s*\d/i

function certificate(text, basis) {
  const military = basis.regime === "DEMAR"
  if (military && /\bMARC\b/i.test(text)) return !/\bARC\b/i.test(text)
  if (
    military ? civil.test(text) : /\bMARC\b|military airworthiness review certificate|\bDEMAR\b/i.test(text)
  )
    return false
  if (military ? /military airworthiness review certificate/i.test(text) : civil.test(text)) return true
  const form = text.match(/(?:EASA|DEMAR)[ -]Form(?:blatt)? (\d+[a-z])/i)
  return form && basis.requirements.arcForm?.text.includes(form[0])
}

// Calendar expressions without a number immediately followed by a unit.
function periods(entry) {
  const amounts = timePeriods(entry)
  const { text } = entry.source
  for (const match of text.matchAll(
    /\b(?:eines Jahres|Vierteljahr|Jahresfrist|a year|(?:a|one) (?:full|single) year)\b/gi,
  ))
    amounts.push({
      before: text.slice(0, match.index),
      raw: match[0],
      months: /Viertel/i.test(match[0]) ? 3 : 12,
    })
  return amounts
}

function unrelatedPeriod(title, text, raw) {
  // An expiry date can be computed from an explicit initial term.
  const primary = text.replace(
    /\b(?:vor (?:der |einer )?(?:ersten )?Verlängerung|before (?:any |the first )?extension)\b/gi,
    "",
  )
  const expiry = /(?:Gültigkeitsdauer|Geltungsdauer|Laufzeit) (?:von|beträgt) /i.test(primary)
    ? primary.replace(/\b(?:Ablaufdatum|Ablauftermin)\b/gi, "")
    : primary
  return (
    secondary.test(expiry) ||
    (/vorgezogen|vorziehen|anticipat/i.test(text) &&
      /Tage|days/i.test(raw) &&
      /Prüfung|review/i.test(text)) ||
    (/verlängerung|extension|aufbewahrung|retention/i.test(title) && !/Gültigkeit|validity/i.test(title))
  )
}

function environmentPeriod(text, start, end) {
  // Time spent in a controlled environment and the certificate's own term are independent.
  return (
    /kontrolliert\w* Umgebung|controlled environment/i.test(text) &&
    !/(?:gilt|gültig|Gültigkeitsdauer|valid|validity|term)(?: (?:für|von|for|of|beträgt))? $/i.test(start) &&
    !/(?:validity|validity period|period of validity) of (?:the |a |an )?(?:new |newly issued )?(?:M?ARC|airworthiness review certificate) (?:is|shall be) $/i.test(
      start,
    ) &&
    !/^ (?:lang )?(?:gültig|valid)\b/i.test(end)
  )
}

// A passage can give an initial term and an extension in consecutive clauses.
function evidence(line, amount, basis, previous) {
  const { before, raw } = amount
  const start = before
    .split(/(?<=[.!?;])\s+|(?:months?|years?|Monat(?:en?)?|Jahr(?:en?)?) (?:and|und) |, (?:auch )?wenn /i)
    .at(-1)
  const end = line.text
    .slice(before.length + raw.length)
    .split(/[.!?;](?!\w)|\b(?:und|and)\b(?=.{1,45}(?:verlänger|extend))/i)[0]
  const text = start + raw + end
  if (environmentPeriod(text, start, end)) return
  if (
    unrelatedPeriod(line.title, text, raw) ||
    (/^ (?:and|und) /i.test(end) && !certificate(start, basis)) ||
    /(?:innerhalb (?:von )?|binnen |within )$/i.test(start) ||
    !certificate(text, basis)
  )
    return
  if (
    basis.regime !== "DEMAR" &&
    /Member State|Mitgliedstaat/i.test(text) &&
    /(?:unless|sofern|außer).+(?:safety|Flugsicherheit)/i.test(text)
  )
    return
  if (
    validity.test(text) ||
    /unterzeichn\w* .{0,90}für $/i.test(start) ||
    (/für $/i.test(start) && /^ (?:erteilt|ausgegeben)\b/i.test(end))
  )
    return { text, sources: [line] }
  // An inclusive last day may follow a list of applicable issue types.
  if (
    /später abzüglich (?:1|einen) Tag\b/i.test(end) &&
    previous?.section === line.section &&
    /(?:Erst|Neu)ausstellung/i.test(previous.text) &&
    /Ablauf der Gültigkeit/i.test(previous.context)
  )
    return { text, sources: [line, previous] }
}

// On import only the authority may shorten a MARC for flight safety (M.A.904(e)).
function shorterImport(basis, text, title) {
  if (basis.regime !== "DEMAR") return "finding"
  const safety = /Flugsicherheit|flight safety/i.test(text)
  if (!/Einfuhr|Import|M\.A\.904\b/i.test(title + " " + text))
    return safety && /\bLufABw\b/i.test(text) ? "open" : "finding"
  if (
    /\bCAMO\b.{1,30}(?:beschließt|verkürzt|begrenzt|legt .+ fest)|(?:beschließt|verkürzt|begrenzt|legt) die CAMO|ohne (?:die )?(?:Entscheidung|Anordnung|Zustimmung) des LufABw/i.test(
      text,
    )
  )
    return "finding"
  if (
    !safety ||
    !/(?:Entscheidung|Anordnung|Beschluss|Festlegung) des LufABw|(?:durch das|vom|by(?: the)?) LufABw\b|\bLufABw (?:stellt|entscheidet|beschließt|verkürzt|begrenzt|legt|issues|limits|(?:darf|kann) .+verkürzen)|(?:stellt|entscheidet|beschließt|verkürzt|begrenzt|legt) das LufABw/i.test(
      text,
    )
  )
    return "open"
  const permits = provisionsFor(basis, "aircraftImport", "statement").some((anchor) => {
    const clause = resolveMapping(basis, { ...anchor, path: ["e"] })?.target
    return /das LufABw .+aus Gründen der Flugsicherheit zu verkürzen/.test(clause)
  })
  return permits ? "clear" : "open"
}

function classify(match, difference, basis) {
  const { text } = match
  if (difference === undefined) return "open"
  if (
    /Kund|Halter|Betreiber|customer|owner|operator/i.test(text) &&
    /Wunsch|verlangt|beantragt|request/i.test(text) &&
    /es sei denn|außer|unless|except|auf .{0,30}Wunsch|on request/i.test(text) &&
    /(?:länger|kürzer|abweichend)\w* (?:Gültigkeit|Geltungsdauer|Laufzeit)|(?:longer|shorter) (?:period|validity|term)/i.test(
      text,
    ) &&
    !/nicht|kein|never|not|(?:selbst|auch) wenn|even if/i.test(text)
  )
    return "finding"
  // Alternative forms can share one unambiguous period.
  const duration = text.replace(
    /\bForm(?:blatt)? \d+[a-z] (?:oder|or) (?:(?:EASA|DEMAR)[ -])?(?:Form(?:blatt)? )?\d+[a-z]\b/gi,
    "",
  )
  if (uncertain.test(duration)) return "open"
  if (difference < 0) return shorterImport(basis, text, match.sources[0].title)
  return difference === 0 ? "clear" : "finding"
}

export function arcValidity({ document, lines, view }, basis) {
  if (!basis.requirements[term]) return []
  const months = 12 * validityYears(basis)
  const rows = []
  for (const [i, line] of lines.entries()) {
    if (obsoleteChart(line.title) || /:note\d+$/.test(line.id) || !certificate(line.text, basis)) continue
    for (const amount of periods(view.get(line.id))) {
      const match = evidence(line, amount, basis, lines[i - 1])
      if (!match) continue
      const difference = amount.conflict ? undefined : compareMonths(amount, months)
      const status = classify(match, difference, basis)
      rows.push({ status, sources: match.sources, shortened: status === "clear" && difference < 0 })
    }
  }
  if (!rows.length) return []
  // In a contradiction check, a second compliant clause cannot cancel a definite deviation.
  const conflict = basis.subject === "CAE" && rows.find((r) => r.status === "finding")
  const status = conflict ? "finding" : consensus(rows)
  const sources = [...new Set([...(conflict?.sources ?? []), ...rows.flatMap((r) => r.sources)])]
  const reason =
    status === "open"
      ? "Die Erstgültigkeit ist nicht eindeutig."
      : status === "clear"
        ? rows.some((r) => r.shortened)
          ? "Bei Einfuhr darf das LufABw die MARC-Gültigkeit aus Gründen der Flugsicherheit verkürzen."
          : "Die Erstgültigkeit entspricht der Vorgabe von " + months + " Monaten."
        : "Die Erstgültigkeit weicht von den vorgeschriebenen " + months + " Monaten ab."
  return [evidenceTask(document.id, term, { rule: "checkInitialValidity", status, sources, reason })]
}
