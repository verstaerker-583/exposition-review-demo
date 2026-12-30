import { arcValues } from "./norm-values.js"
import { excludedArc } from "./extension-scope.js"
import { count } from "./normalize.js"

export const CAME_LIMITS = {
  countArcExtensions: {
    title: "Anzahl und Laufzeit der ARC-Verlängerungen",
    version: 4,
    mode: "local",
    explanation:
      "Das englischsprachige CAME muss die Zuordnung zu Teil-M oder Teil-ML ermöglichen. Aktenprüfung, Ausstellung oder Versand allein bestimmen keinen Verlängerungsbeginn.",
  },
}
const numbers = {
  a: 1,
  once: 1,
  twice: 2,
  ...Object.fromEntries(
    "one two three four five six seven eight nine ten eleven twelve"
      .split(" ")
      .map((word, i) => [word, i + 1]),
  ),
}
function number(word) {
  return numbers[word.toLowerCase()] ?? count(word)
}

function repeat(text, maximum, months) {
  const occurrences = [
    ...text.matchAll(
      /\b(once|twice|\w+ (?:consecutive )?times?) for (?:a period of )?(?:another )?(?:(\w+) (?:more )?)?(years?|months?)\b/gi,
    ),
  ]
  if (
    occurrences.length !== 1 ||
    /\b(?:or|instead|alternatively) (?:for |another )?\w+ (?:years?|months?|times?)\b/i.test(text)
  )
    return
  const [m] = occurrences
  if (!m[2] && !/another year$/i.test(m[0])) return
  const repetitions = number(m[1].split(" ")[0])
  const duration = number(m[2] ?? "one") * (/^year/i.test(m[3]) ? 12 : 1)
  if (repetitions && duration) return repetitions <= maximum && duration === months
}
function start(text, threshold, months) {
  const first = text.split(/\.\s/)[0]
  const m = first.match(
    /\b(within|more than|exactly) (?:a )?(\d+) days? (?:period )?before (?:the )?expir(?:y|ation)/i,
  )
  if (!m) return
  const base = first.match(
    /\b(\w+) (years?|months?) (?:after|from) (?:the )?(previous expir(?:y|ation)|(?:issue date of (?:the )?)?extension)/i,
  )
  if (!base || number(base[1]) * (/^year/i.test(base[2]) ? 12 : 1) !== months) return
  const limit = Number(m[2])
  const previous = /previous/i.test(base[3])
  if (!limit) return
  if (/^exactly/i.test(m[1])) return limit <= threshold ? previous : !previous
  return /^within/i.test(m[1]) ? previous && limit <= threshold : !previous && limit >= threshold
}

export function extensionBasis(lines, chapter = (id) => id.split(".")[0]) {
  const references = lines.filter(({ text, title }) => {
    const scope = [title, text].join(" ")
    return (
      /\b(?:Part[ -]ML?\b|ML?\.A\.90[12]\b)/i.test(scope) && !/\b(?:not|except|draft|DEMAR)\b/i.test(scope)
    )
  })
  return (section) =>
    references.find((p) => p.section === section) ??
    references.find((p) => section.startsWith(p.section + ".")) ??
    references.find(
      (p) =>
        chapter(p.section) === chapter(section) &&
        /extend|extension/i.test(p.text) &&
        /\bARC\b|airworthiness review certificate/i.test(p.text),
    )
}

export function cameLimits({ document, lines }, regulations, scope) {
  if (regulations.regime !== "EASA" || regulations.subject !== "CAME") return []
  const { repetitions, years, days } = arcValues(regulations)
  const months = 12 * count(years)
  // Both civil regimes have the same limits here. Bind the applicable rule to the chapter.
  const reference = extensionBasis(lines)
  const tasks = []
  for (const line of lines) {
    const { text, section } = line
    const context = [line.title, line.context, text].join(" ")
    if (!/\bARC\b|airworthiness review certificate/i.test(context) || !/extend|extension/i.test(text))
      continue
    const basis = reference(section)
    const terms = []
    if (
      /\b(?:twice|once|times?) for |\bextend(?:s|ed)? [^.]{0,80}for (?:a period of )?(?:another )?\w+ (?:more )?(?:months?|years?)\b/i.test(
        context,
      )
    )
      terms.push(["arcExtensionLimit", repeat(text, count(repetitions), months)])
    if (/days?.{0,30}before.{0,12}expir/i.test(text))
      terms.push(["extensionStart", start(text, count(days), months)])
    for (const [term, match] of terms) {
      const uncertain =
        !basis ||
        /\bDEMAR\b|not applicable|example|draft|unless|except|formerly|\bnot\b(?! one year after)|\?|\.\.\.|…/i.test(
          context,
        )
      const status = uncertain || match === undefined ? "open" : match ? "clear" : "finding"
      const limit =
        term === "arcExtensionLimit"
          ? `höchstens ${count(repetitions)} Verlängerungen um je ${months} Monate`
          : `bei mehr als ${days} Tagen Vorlauf ab Verlängerungstag, sonst ab bisherigem Ablaufdatum`
      const reason = {
        clear: `Die Angabe entspricht der Vorgabe (${limit}).`,
        finding: `Die Angabe weicht von der Vorgabe ab (${limit}).`,
        open: "Vorschrift oder Zeitangabe nicht eindeutig zuordenbar.",
      }[status]
      tasks.push({
        id: [document.id, "countArcExtensions", term, line.id].join("/"),
        rule: "countArcExtensions",
        section,
        term,
        verdict: status,
        assessment: {
          rule: "countArcExtensions",
          status,
          reason,
          sources: basis && line !== basis ? [line, basis] : [line],
        },
      })
    }
  }
  return tasks.length
    ? tasks
    : (excludedArc(document, regulations, scope, "countArcExtensions", [
        "arcExtensionLimit",
        "extensionStart",
      ]) ?? tasks)
}
