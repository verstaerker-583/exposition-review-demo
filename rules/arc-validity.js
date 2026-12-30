import { consensus, evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
import { compareMonths, timePeriods } from "./normalize.js"
import { validityYears } from "./norm-values.js"

export const ARC_VALIDITY = {
  checkInitialValidity: { title: "Erstgültigkeit der Prüfbescheinigung", version: 4, mode: "local" },
}

const term = "arcInitialValidity"
const civil =
  /\bARC\b|(?<!military )airworthiness review certificate|Lufttüchtigkeitsprüfbescheinigung|Bescheinigung über die Prüfung der Lufttüchtigkeit/i
const validity =
  /\bgilt\b|\bgültig|geltungsdauer|laufzeit|\bvalid(?:ity)?\b|erstgültig|befrist|läuft .+ ab\b|\bexpires?\b|from (?:first )?issue to expiry|in force|stell\w* .{0,50}für .{1,35} aus\b|für .{1,35} ausgestellt|\bissues? .{0,50}for\b|ausstellung für|ausgestellt für|\bissued? for|unterzeichn/i
const secondary =
  /verlänger|extension|extend|aufbewahr|retention|retain|withdrawn from service|Außerbetriebnahme|supporting documents|\bcop(?:y|ies) of|ablaufdatum|kontrollierte Umgebung|controlled environment|vor Ablauf|before (?:the )?(?:new )?expir|Folgeprüfung|Ablauftermin|Prüfintervall/i
const uncertain =
  /\b(?:nicht|kein\w*|not|never|unless|instead|oder|or|zwischen|between|mindestens|höchstens|maximal|bis zu|at least|up to|more than|weniger als|mehr als|etwa|ca\.|ungefähr|Entwurf|früher|vormals|draft|formerly|example|Beispiel)\b|[?<>≤≥]|\d\s*[-–/]\s*\d/i

function certificate(text, basis) {
  const military = basis.regime === "DEMAR"
  if (
    military ? civil.test(text) : /\bMARC\b|military airworthiness review certificate|\bDEMAR\b/i.test(text)
  )
    return false
  if (military ? /\bMARC\b|military airworthiness review certificate/i.test(text) : civil.test(text))
    return true
  const form = text.match(/(?:EASA|DEMAR)[ -]Form(?:blatt)? (\d+[a-z])/i)
  return form && basis.requirements.arcForm?.text.includes(form[0])
}

// A passage can give an initial term and an extension in consecutive clauses.
function evidence(line, amount, basis, previous) {
  const { before, raw } = amount
  const start = before.split(/(?<=[.!?;])\s+/).at(-1)
  const end = line.text
    .slice(before.length + raw.length)
    .split(/[.!?;]|\b(?:und|and)\b(?=.{1,45}(?:verlänger|extend))/i)[0]
  const text = start + raw + end
  if (
    secondary.test(text) ||
    (basis.subject === "CAE" &&
      /vorgezogen|vorziehen|anticipat/i.test(text) &&
      /Tage|days/i.test(raw) &&
      /Prüfung|review/i.test(text)) ||
    !certificate(text, basis) ||
    /verlängerung|extension|aufbewahrung|retention/i.test(line.title)
  )
    return
  if (/\b(?:normally|üblicherweise|in der Regel)\b/i.test(text) && /\b(?:unless|sofern|außer)\b/i.test(text))
    return
  if (validity.test(text)) return { text, sources: [line] }
  // An inclusive last day may follow a list of applicable issue types.
  if (
    /später abzüglich (?:1|einen) Tag\b/i.test(end) &&
    previous?.section === line.section &&
    /(?:Erst|Neu)ausstellung/i.test(previous.text) &&
    /Ablauf der Gültigkeit/i.test(previous.context)
  )
    return { text, sources: [line, previous] }
}

export function arcValidity({ document, lines, view }, basis) {
  if (!basis.requirements[term]) return []
  const months = 12 * validityYears(basis)
  const rows = []
  for (const [i, line] of lines.entries()) {
    if (obsoleteChart(line.title) || /:note\d+$/.test(line.id) || !certificate(line.text, basis)) continue
    for (const amount of timePeriods(view.get(line.id))) {
      const match = evidence(line, amount, basis, lines[i - 1])
      if (!match) continue
      const difference = compareMonths(amount, months)
      const status =
        difference === undefined || amount.conflict || uncertain.test(match.text)
          ? "open"
          : difference === 0
            ? "clear"
            : "finding"
      rows.push({ status, sources: match.sources })
    }
  }
  if (!rows.length) return []
  const status = consensus(rows)
  const sources = [...new Set(rows.flatMap((r) => r.sources))]
  const reason =
    status === "open"
      ? "Die Erstgültigkeit ist nicht eindeutig."
      : status === "clear"
        ? "Die Erstgültigkeit entspricht der Vorgabe von " + months + " Monaten."
        : "Die Erstgültigkeit weicht von den vorgeschriebenen " + months + " Monaten ab."
  return [evidenceTask(document.id, term, { rule: "checkInitialValidity", status, sources, reason })]
}
