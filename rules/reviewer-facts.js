// Treat conditions and denials as evidence. Never infer the issuer from an
// extension or from a reference to the last issue date.
const route = /controlled environment|managed by another CAMO|überwacht\w* Umgebung|andere CAMO/i
const issuance =
  /\bissues? (?:an? |the )?(?:ARCs?|recommendations?|airworthiness review certificate)\b|\bARC\b.{1,32}ausstell|stellt.{1,48}\bARC\b.{1,15}aus\b|Empfehlung.{0,40}(?:abgeben|aussprechen)/i
const survey = /physical (?:survey|inspection)|physi(?:kali)?sch\w* Prüfung/i
const records =
  /(?:records?|document) review|review of (?:aircraft )?records|Aktenprüfung|Prüfung der (?:Akten|Aufzeichnungen)/i
const interval =
  /within (?:one|the same|\d+ (?:days?|hours?))|as soon as|shortest|between .{0,110}(?:days?|hours?)|immediately|so kurz|unmittelbar|innerhalb|Abstand|Zeitraum zwischen/i
const reviewer =
  /\bARS\b|airworthiness review (?:staff|personnel)|Lufttüchtigkeitsprüfer|Prüfpersonal|\breviewer\b/i
const rating =
  /qualified.{0,48}(?:Part|DEMAR)[ -]66|(?:Teil|DEMAR)[ -]66.{0,45}qualifiziert|als Freigabeberechtigt\w* Personal.{0,45}qualifiziert|ohne (?:passende )?Freigabeberechtigung/i
const help = /assisted by|assistance (?:is|from)|unterstütz(?:ung|t|en)\b/i
const helperRating =
  /assisted by .{0,42}(?:qualified|certifying)|(?:qualifiziert\w* Personal|Freigabeberechtigt\w*).{0,48}unterstütz|Unterstützung durch .{0,32}(?:qualifiziert|freigabeberechtigt)/i

function inspection(line, previous, add) {
  const { text } = line
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ])/u)
  if (sentences.some((s) => route.test(s) && issuance.test(s))) {
    const group = /^For aircraft .{0,55}MTOM/i.test(previous?.text)
    add("issueConditions", group ? [previous, line] : line)
  }
  // An explicit continuation must follow the records check, in this section.
  if (
    /^Unmittelbar danach prüft .{1,40} am (?:Flugzeug|Luftfahrzeug) .{0,80}Kennzeichen/i.test(text) &&
    /prüft .{0,60}dokumentiert Betriebszeiten|Aktenprüfung/i.test(previous?.text)
  )
    add("reviewIntervalPolicy", [previous, line])
  if (!survey.test(text)) return
  for (const sentence of sentences)
    if (records.test(sentence) && survey.test(sentence) && interval.test(sentence))
      add("reviewIntervalPolicy", line, sentence)
  // A helper's qualification alone establishes no requirement for the reviewer.
  const rated = reviewer.test(text) && rating.test(text.split(/assisted by|Unterstützung durch/i)[0])
  if (rated) add("reviewerQualification", line)
  if (!sentences.some((s) => help.test(s) && (survey.test(s) || rating.test(s) || helperRating.test(s))))
    return
  add("supportStatement", line)
  if (helperRating.test(text)) add("supportQualification", line)
  if (
    rated &&
    /not (?:appropriately )?qualified|ohne (?:passende )?Freigabeberechtigung|nicht .{0,40}qualifiziert/i.test(
      text,
    )
  )
    add("supportRequirement", line)
}

const credential =
  /(?:Part|Teil|DEMAR)[ -]66[ -](?:Lizenz|licen[cs]e)|Lizenz nach Teil-66|licen[cs]e (?:in compliance with .{0,20}Part 66|or degree)|luftfahrttechnischen? Abschluss|aeronautical degree/i
const position =
  /responsible position|verantwortliche\w* Stellung|position within .{0,60}responsibilities|responsibilities in .{0,20}position within/i
const duties =
  /(?:overall authority on|independent from) the airworthiness management process|unabhängig von der Führung der Lufttüchtigkeit/i
const timing =
  /(?:before|after) .{0,30}(?:nomination|nominated|appointment)|(?:vor|nach) der (?:Benennung|Ernennung)/i
function reviewerContext({ text, title, context = "" }) {
  if (
    /personal record|Personalakte|licen[cs]e renewal|Erweiterung der .{0,15}Lizenz/i.test(
      context + " " + text,
    )
  )
    return false
  return (
    reviewer.test(text) ||
    (!context.includes("|") && reviewer.test(context)) ||
    (reviewer.test(title) && /Mindestvoraussetzung|requirements|prior to|before/i.test(context)) ||
    /Erfahrung in der Aufrechterhaltung der Lufttüchtigkeit.{0,90}Instandhaltungsausbildung/i.test(text) ||
    /licen[cs]e is a category .{0,65}aircraft reviewed/i.test(text) ||
    (/^For Aircraft .{0,32}MTOM/i.test(context) && /experience.*qualification/i.test(title))
  )
}

function personnel(line, header, prior, add) {
  if (!reviewerContext(line)) return
  const { text, context } = line
  const lines = [...header, line]
  const basis =
    credential.test(text) &&
    (context ||
      /als ARS|ARS-Personal|verlangt|verif(?:y|ies)|\bmust\b|\bshall\b|aircraft reviewed/i.test(text))
  // Alternatives can occur in consecutive list items, or explicitly replace
  // a credential in the same list. Do not lose their conditions.
  const substitute = /(?:replaced|substituted) by .{0,60}experience|bei ausschließlicher Erfahrung/i.test(
    text,
  )
  if (basis || substitute) {
    const options = prior.filter((p) => credential.test(p.text) && (substitute || / oder$/i.test(p.text)))
    if (basis || options.length) add("qualificationBasis", [...header, ...options, line])
  }
  if (position.test(text)) {
    add("positionStatement", lines)
    if (timing.test(context) && header.some((row) => row.text === context))
      add("positionTiming", lines, context)
    else if (timing.test(text)) add("positionTiming", line)
  }
  if (
    duties.test(text) ||
    /responsible position|verantwortliche\w* Stellung|review permit.{0,40}limited.{0,130}conflicts/i.test(
      text,
    )
  )
    add("positionResponsibility", lines)
}

const safety = /safety management|Sicherheitsmanagement/i
const human = /human factors|menschliche\w* Faktoren/i
const assessmentIntro = /minimum requirements for each position.{0,45}assessment form/i
function competence(line, header, section, add) {
  const { text, context } = line
  const table =
    /^(?:experience\/knowledge|training|kenntnisse|schulung)\s*\|/i.test(context) &&
    /\|\s*(?:X\b|[✓✔]|yes|ja|nein|no\b)/i.test(text)
  const assessment =
    /competence assessment|Kompetenz(?:kontrolle|prüfung|bewertung)|prüft .{0,110}(?:Regelkenntnis|Musterkenntnis)/i.test(
      text,
    )
  if (/re-?assessed.{0,180}same procedure as for the initial assessment/i.test(text)) {
    const initial = section.findLast((row) => /competence assessment/i.test(row.text))
    if (initial) add("competenceContentStatement", [initial, line])
  }
  if (assessmentIntro.test(text)) add("competenceContentStatement", line)
  if (!table && !assessment) return
  const sources = [...header, line]
  if (table && /^In addition to the trainings/i.test(header[0]?.text)) {
    const intro = section.findLast((row) => assessmentIntro.test(row.text))
    if (intro) sources.unshift(intro)
  }
  if (
    assessment &&
    (safety.test(text) ||
      human.test(text) ||
      /experience.{0,35}knowledge|training need|Erfahrung.{0,35}kenntnis/i.test(text))
  )
    add("competenceContentStatement", sources)
  if (safety.test(text)) add("safetyManagement", sources)
  if (human.test(text)) add("humanFactors", sources)
}

// Rebuild even a multi-row table header only when it matches the passage
// context exactly. Never reuse an introduction across a section boundary.
function heading(lines, index, line, section) {
  const marker = line.location?.match(/ · Fußnote (\d+)$/)?.[1]
  if (marker) {
    const block = line.location.split(" · Fußnote ")[0]
    return section.filter(
      (row) =>
        row.location?.startsWith(block + " · ") &&
        row.text.match(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g)?.some((n) => n.normalize("NFKC") === marker),
    )
  }
  if (!line.context) return []
  const result = []
  let context = line.context
  for (let i = index - 1; i >= 0 && lines[i].section === line.section; i--) {
    const earlier = lines[i]
    if (earlier.text === context) {
      result.unshift(earlier)
      const intro = lines[i - 1]
      if (line.context.includes("|") && intro?.section === line.section && intro.text.endsWith(":"))
        result.unshift(intro)
      return result
    }
    // A table with column labels may not have a separate heading passage.
    if (line.context.includes("|") && earlier.text.endsWith(":")) return [earlier, ...result]
    if (!context.endsWith(" | " + earlier.text)) break
    context = context.slice(0, -earlier.text.length - 3)
    result.unshift(earlier)
  }
  return []
}

export function reviewerFacts(lines, add) {
  let previous, header
  const prior = []
  const section = []
  for (const [i, line] of lines.entries()) {
    if (section.at(-1)?.section !== line.section) {
      previous = undefined
      section.length = 0
    }
    if (!previous || !line.context || line.context !== previous.context) {
      prior.length = 0
      header = heading(lines, i, line, section)
    }
    if (
      !/draft|obsolete|glossar|Entwurf|historisch|Änderungsverzeichnis/i.test(line.title) &&
      !/^(?:draft|obsolete|historical|Entwurf|historisch|veraltet)\s*[:–-]/i.test(line.text) &&
      !line.text.trimEnd().endsWith("?")
    ) {
      inspection(line, previous, add)
      personnel(line, header, prior, add)
      competence(line, header, section, add)
      section.push(line)
      prior.push(line)
      previous = line
    } else previous = undefined
  }
}
