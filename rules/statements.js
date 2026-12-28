// One assertion at a time. A conjunction starts a new assertion if it
// introduces another predicate. Never copy a negation across that boundary.
const contrast = /\s+(?:aber|jedoch|hingegen|but|whereas|while)\s+/i
const negative =
  /\b(?:nicht|nie|niemals|keinesfalls|keinerlei|kein(?:e[nrms]?)?|weder|ohne(?! (?:Verzug|Verzögerung))|not|never|no|neither|without(?! delay))\b/i
const exclusion =
  /\b(?:untersag|verbiet|verbot|ausgeschloss|auszuschließ|ausschließ(?:t|en)|abgelehnt|ablehn|verweiger|unterbleib|entfällt|entfallen|entlast|ablös|unzulässig|trennung|auszunehmen|entbund|entbind|freigestellt|verzicht|prohibit|forbid|ban(?:s|ned)?\b|bar(?:s|red)?\b|refus|declin|exclud|prevent|exempt|reliev|releas|avoid|cease)|\bschließ(?:t|en)\b.+\baus\b/i
const partial =
  /\b(?:sofern|soweit|ausgenommen|außer|teilweise|gelegentlich|manchmal|einige|ausgewählte|nur auf|erst auf|auf (?:Anfrage|Verlangen|Antrag)|except|unless|sometimes|occasionally|some|on request|not only|nicht nur|nicht immer)\b/i
const reference =
  /\b(?:hierfür|er|ih[nmr]|ihnen|diese\w*|deren|dabei|hierzu|davon|dazu|sie|letztere\w*|these|those|them|that|such|he|she|it|its)\b/i

function splitClauses(sentence, action, deny) {
  return sentence.split(contrast).flatMap((part) => {
    const clauses = []
    for (const phrase of part.split(/\s+(?:und|and)\s+/i)) {
      if (
        !clauses.length ||
        action.test(phrase) ||
        deny.test(phrase) ||
        /^(?:(?:does|do|is|will|may|shall|must) )?(?:not|never)\b/i.test(phrase)
      )
        clauses.push(phrase)
      else clauses[clauses.length - 1] += " " + phrase
    }
    return clauses
  })
}

const sentences = (text) => text.split(/(?<=[.!?;])\s+(?=[\p{Lu}\d])/u)

function* scopedSentences(text, { scope, otherScope, role, object, action }) {
  let previous = ""
  for (const sentence of sentences(text)) {
    const prior = previous
    previous = ""
    if (/\?$/.test(sentence) || otherScope?.test(sentence)) continue
    previous = sentence
    const linked =
      reference.test(sentence) ||
      (scope?.test(prior) &&
        [role, object, action].some((pattern) => pattern.test(sentence) && pattern.test(prior)))
    const context = linked ? prior : ""
    if (scope && !scope.test(sentence) && !scope.test(context)) continue
    yield { sentence, context }
  }
}

// A positive excerpt cannot settle a restriction on the same action.
// Check the omitted text too, without turning a possible exception into a finding.
export function qualifiedAction(text, quote, action, object) {
  const end = text.indexOf(quote) + quote.length
  const rest = text.slice(end).trim()
  if (partial.test(quote)) return true
  const [continuation] = sentences(rest)
  if (!/[.!?;]$/.test(quote) && !/^[.!?;]/.test(rest) && action.test(continuation)) return true
  if (sentences(rest).some((s) => action.test(s) && object.test(s) && negative.test(s))) return true
  const subject = object.exec(quote)
  if (!subject) return false
  const after = quote.slice(subject.index + subject[0].length)
  const verb = action.exec(after)
  return !!verb && negative.test(after.slice(0, verb.index))
}

function polarity(clause, positive, deny) {
  const negated = negative.test(clause)
  const denied = !positive || exclusion.test(clause)
  const limited =
    partial.test(clause) ||
    (negated && (denied || deny.test(clause))) ||
    /, (?:(?:auch|selbst|even) )?(?:nicht|not|ohne|without|wenn|falls|if|unless|when)\b/i.test(clause)
  return { negated, denied, limited }
}

// The rule supplies the vocabulary and checks direction (actor vs recipient).
// Only a reference or a repeated argument can link two adjacent sentences.
// Return the original spans so the rule can check case, order and scope.
export function* statements(text, profile) {
  const { role, object, action, deny } = profile
  for (const { sentence, context } of scopedSentences(text, profile)) {
    let subject, last
    for (const clause of splitClauses(sentence, action, deny)) {
      const first = clause.replace(/^(?:(?:do|does|shall|may|must|is|are|not) )+/i, "").split(" ", 1)[0]
      if (!action.test(first) && !deny.test(first)) subject = undefined
      subject = role.exec(clause) ?? subject
      const positive = action.exec(clause)
      const verb = positive ?? deny.exec(clause)
      const antecedent =
        subject && subject.input === last && reference.test(clause) && !object.test(clause) ? last : context
      last = clause
      if (!verb || (!object.test(clause) && !object.test(antecedent))) continue
      const party = subject ?? (reference.test(clause) && role.exec(context))
      yield { clause, sentence, context: antecedent, party, verb, ...polarity(clause, positive, deny) }
    }
  }
}
