const alternative =
  /\b(?:A(?:lt)? ?MoCs?|alternative means|alternativ(?:e|en|er|es) (?:Nachweis)?verfahren)\b/i
const authority = /\b(?:LBA|LufABw|ACG|CAA|Austro Control|competent authority|the authority|[a-z]*behörde)\b/i
const submit =
  /\b(?:submit(?:ted|s)?|sent to|sends?|provided (?:with|to)|handed over|einzureichen|einreichen|vorgelegt|vorzulegen)\b|\blegt .{1,180} vor\b|\bleitet .{1,100} weiter\b/i
const sequence =
  /\b(?:vorab|(?:vor|nach) (?:der |dem )?(?:Anwendung|Einsatz|Umsetzung)|erst nach|bevor|prior (?:to |it )|(?:before|after) (?:use|implementation|application)|not be used until|may be implemented)\b/i
const contents =
  /Vorschlag.{1,55}beschreibt|Beschreibung|description|relevant (?:attachments|revisions)|supporting documents/i
const assessment =
  /compliance assessment|review for compliance|bewert\w*.{0,55}(?:Einklang|Regelkonformität|Übereinstimmung)|verification and assessment/i
const changes = /Änderung|\b(?:amendments?|changes?|revision process|revision of the CAME)\b/i
const documents =
  /Unterlagen|Handbuch|Nachweise|\b(?:CAME|Form 2|risk assessment|relevant documents|supporting documents|attachments|the revision)\b/i
const alternatives = /für (?:künftige )?Alternativen/i
const application = /Genehmigung|beantragt|Antrag|approval|application|upon request/i

const sentences = (text) => text.split(/(?<=[.!?])(?<!e\.g\.|i\.a\.w\.|z\.B\.|ggf\.)\s+(?=[A-ZÄÖÜ])/u)

function changeEvidence(line, add) {
  const { text, title } = line
  if (!changes.test(title) && !changes.test(text)) return
  const parts = sentences(text)
  for (const [i, sentence] of parts.entries()) {
    if (alternative.test(sentence) || alternatives.test(sentence)) continue
    if (/initial (?:CAME|issue)|Erstausgabe/i.test(sentence) && !changes.test(sentence)) continue
    if (!authority.test(sentence) || !submit.test(sentence) || !documents.test(sentence)) continue
    if (!application.test(sentence) && !/Antrag|beantragt|application for approval/i.test(text)) continue
    add("documentationStatement", line, sentence)
    add("relevantDocumentation", line, sentence)
    const next = parts[i + 1]
    if (next && /such amendments .{0,30}accompanied by/i.test(next) && documents.test(next))
      add("relevantDocumentation", line, next)
  }
}

// A section title alone cannot connect an unrelated submission to an AltMoC.
// Accept an explicit proposal or form continuation, keeping the underlying paragraph.
function alternativeSteps(line) {
  const named = alternative.test(line.text) || alternative.test(line.title)
  if (!named) return []
  return sentences(line.text)
    .filter(
      (text) =>
        alternative.test(text) ||
        alternatives.test(text) ||
        /den Vorschlag|the proposal|the completed form|\bform \d+(?:\.\d+)+/i.test(text),
    )
    .map((text) => ({ line, text }))
}

function alternativeEvidence(section, add) {
  const steps = section.flatMap(alternativeSteps)
  const filings = steps.filter((s) => submit.test(s.text) && authority.test(s.text))
  const explicit = filings.filter((s) => alternative.test(s.text) || alternatives.test(s.text))
  const candidates = explicit.length ? explicit : filings
  for (const step of steps) {
    const { line, text } = step
    const filing = filings.includes(step) ? step : candidates.length === 1 ? candidates[0] : undefined
    const sources = filing && line !== filing.line ? [filing.line, line] : line
    if (
      filing &&
      sequence.test(text) &&
      /an(?:ge)?wend|Einsatz|Umsetzung|used?\b|implement|application/i.test(text)
    ) {
      add("submissionTimingStatement", sources, text)
      add("submissionTiming", sources, text)
    }
    if (filing && contents.test(text)) add("submissionContentStatement", sources, text)
    if (assessment.test(text)) add("complianceAssessment", sources, text)
  }
}

export function submissionFacts(lines, add) {
  const current = lines.filter(
    (l) =>
      !/:note\d+$/.test(l.id) &&
      !l.text.includes("?") &&
      !/draft|example|Entwurf\b|Beispiel|historisch|obsolete|glossar/i.test(l.title),
  )
  for (const line of current) changeEvidence(line, add)
  for (const section of Map.groupBy(current, (l) => l.section).values()) alternativeEvidence(section, add)
}
