import { certificateValue } from "./bind-values.js"
import { evidenceTask } from "./evidence-tasks.js"

export const CAME_FORM = {
  checkCertificateForm: {
    title: "Formblatt für die Ausstellung von ARC und MARC",
    version: 1,
    mode: "local",
  },
}

const term = "arcForm"
const form =
  /\b(?:(EASA|DEMAR)[ -]*)?(?:Form|(?:Formblatt|Formular|Vordruck)(?:e?s)?)[ -]*(?:Nr\.? ?|No\.? ?)?(\d{1,3})[ -]?([a-z])?\b(?!\.\d)/gi
const certificate =
  /\bM?ARC\b|airworthiness review certificate|Lufttüchtigkeitsprüfbescheinigung|Prüfung der Lufttüchtigkeit/i
const issue =
  /ausstell|ausgestellt|auszustell|auszufertigen|ausgefertigt|erteil|unterzeich|signier|stell(?:t|en) (?:.+ )?aus\b|ausfertig|\bissu\w*|\bsign\w*|fertigt .+ aus|Ausgabe/i
const authority = /\b(?:LufABw|LBA|ACG|authority|Behörde|Luftfahrtamt der Bundeswehr)\b/i
const own = /\b(?:CAMO|ARS|AR staff|review staff|reviewer|Prüfpersonal|selbst|wir|we|eigene\w*)\b/i
const obsolete =
  /\b(?:example|draft|superseded|formerly|legacy|historical|former|sample|obsolete|historisch\w*|ehemalig\w*|vorläufig\w*|Beispiel|Entwurf|früher|vormals|obsolet|Musterformular|Archiv)\b/i

function part(text) {
  const civil = /\b(?:Part|Teil)[ -]?M\b|\bM\.A\.\d/i.test(text)
  const light = /\b(?:Part|Teil)[ -]?ML\b|\bML\.A\.\d/i.test(text)
  return civil && light ? "open" : civil ? "formM" : light ? "formML" : undefined
}

// Determine scope and issuer independently of the stated form number.
function target(text, military, scope) {
  if (!military) {
    if (
      authority.test(text) &&
      (!own.test(text) ||
        /(?:authority|ACG|LBA) issues?|issued by (?:the )?authority|(?:Behörde|LBA) (?:stellt|erteilt)|(?:durch|von) (?:die |der |das )?(?:Behörde|LBA)/i.test(
          text,
        ))
    )
      return
    return part(text) ?? scope ?? "open"
  }
  // The recommending organization and the issuing authority can share a sentence.
  const issuer = text.replace(
    /(?:Empfehlung (?:der|unserer|einer|von der|durch die) CAMO|(?:von der|durch die) CAMO (?:\p{L}+ )?Empfehlung|CAMO-Empfehlung)/giu,
    "Empfehlung",
  )
  if (
    /(?<!Empfehlung )(?:durch|vom|von) (?:das |dem )?LufABw|LufABw (?:stellt|erteilt|unterzeichnet|fertigt)|(?:stellt|erteilt|unterzeichnet) das LufABw|behördlich\w* Ausstellung|issued by (?:the )?authority/i.test(
      issuer,
    )
  )
    return "authorityForm"
  if (
    /(?:durch|von|für) (?:die |der )?CAMO|CAMO (?:stellt|erteilt|unterzeichnet|fertigt)|(?:stellt|erteilt|unterzeichnet) die CAMO|eigene\w* Ausstellung|Selbstausstellung/i.test(
      issuer,
    )
  )
    return "marcForm"
  if (authority.test(issuer) === own.test(issuer)) return "open"
  return authority.test(issuer) ? "authorityForm" : "marcForm"
}

function relevant(body, sentence, text, military) {
  if ((!certificate.test(body) && !(issue.test(sentence) && certificate.test(text))) || !issue.test(body))
    return false
  if (
    /(?:last|since|previous) ARC issue|work package|replaced parts|for (?:the |a )?components?\b|für (?:das |die )?(?:Bauteil|Komponente)|(?:filed|archived) with|zusammen mit .{0,30}abgelegt|extension form|verlängerungsformular/i.test(
      sentence,
    )
  )
    return false
  if (
    /extension|verlänger|retain|aufbewahr|archivier|copy of|kopie des|Versand/i.test(sentence) &&
    !issue.test(sentence)
  )
    return false
  if (!military && /\bMARC\b/i.test(body)) return false
  return !military || !/\bARC\b/i.test(body) || /\bMARC\b/i.test(body)
}

function evaluate(line, military, scope, expected) {
  const { text, title, context } = line
  const head = [title, context].join(" ")
  const parts = text.split(/(?<=[.!?;])(?<!\b(?:Nr|No)\.)\s+/i)
  const rows = []
  for (const [i, sentence] of parts.entries()) {
    const hits = [...sentence.matchAll(form)]
    if (!hits.length || obsolete.test(sentence)) continue
    const previous = parts[i - 1] ?? ""
    const phrase =
      !certificate.test(sentence) && issue.test(previous) && certificate.test(previous)
        ? previous + " " + sentence
        : sentence
    if (!relevant(head + " " + phrase, sentence, text, military)) continue
    const key = target(phrase, military, part(head) ?? part(text) ?? scope)
    if (!key) continue
    if (
      key === "open" ||
      hits.length !== 1 ||
      /\b(?:nicht|kein\w*|never|not|instead|statt|wahlweise|alternativ|entweder|unless)\b|\?/i.test(phrase)
    ) {
      rows.push({ status: "open", source: line })
      continue
    }
    const [, regime, n, suffix = ""] = hits[0]
    const required = expected[key]
    const match =
      (!regime || regime.toUpperCase() === (military ? "DEMAR" : "EASA")) &&
      n + suffix.toLowerCase() === required
    rows.push({ status: match ? "clear" : "finding", source: line, required })
  }
  return rows
}

export function cameForm({ document, lines, view }, basis) {
  if (basis.subject !== "CAME" || !basis.requirements[term]) return []
  const military = basis.regime === "DEMAR"
  const keys = military ? ["marcForm", "authorityForm"] : ["formM", "formML"]
  const expected = Object.fromEntries(keys.map((k) => [k, certificateValue(basis, term, k)]))
  const active = lines.filter(
    (l) => !view.superseded.procedures.has(l.section) && !obsolete.test(l.title) && !/:note\d+$/.test(l.id),
  )
  // A controlled supplement may expressly replace earlier form instructions.
  const current = active
    .find((l) => /supersedes .{0,110}\bforms\b|ersetzt .{0,100}Formblätter/i.test(l.text))
    ?.section.replace(/^(?:Part|Teil) /i, "")
  const sections = Map.groupBy(active, (l) => l.section)
  const scope = military ? null : part(active.map((l) => l.text).join(" "))
  const rows = []
  for (const [section, group] of sections) {
    if (current && section !== current && !section.startsWith(current + ".")) continue
    const candidates = group.filter((l) => /\b(?:Form|Vordruck)/i.test(l.text))
    if (!candidates.length) continue
    const local = military ? null : (part(group.map((l) => l.text).join(" ")) ?? scope)
    for (const line of candidates) rows.push(...evaluate(line, military, local, expected))
  }
  if (!rows.length) return []
  const main = rows.find((r) => r.status === "finding") ?? rows.find((r) => r.status === "open") ?? rows[0]
  const sources = [...new Set([main.source, ...rows.map((r) => r.source)])]
  const { status } = main
  const reason =
    status === "finding"
      ? "Für diese Ausstellung ist Formblatt " + main.required + " vorgeschrieben."
      : status === "open"
        ? "Die Zuordnung von Formblatt, Aussteller und Prüfgrundlage bleibt offen."
        : "Das verwendete Formblatt entspricht der Vorgabe für die Ausstellung."
  return [evidenceTask(document.id, term, { rule: "checkCertificateForm", sources, status, reason })]
}
