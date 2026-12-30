import { searchFacts } from "./shared.js"

const common =
  /^(?:always|aussage|gemass|sowie|unter|durch|einer|eines|einem|einen|dabei|deren|nicht|haben|immer|prufen|handbuch|statement|applicable|these|which|must|shall)$|^(?:diese|sonstig|andere|welche|seine|ihre|keine|werde|musse|durfe|vorgese|erford|enthalt|erhalt|require)/

function fold(text) {
  return text.toLowerCase().normalize("NFD").replaceAll(/\p{M}/gu, "").replaceAll("ß", "ss")
}

// Search also for the terms used in English manuals. Keep them attached to
// the relevant facts so a generic reference to support does not suffice.
const aliases = {
  reviewerQualification: "ARS physical survey inspection certifying",
  supportQualification: "qualified assist unassisted alone",
}

function keywords({ question, text, when, requires = [] }) {
  // Fact names supply English search terms, including alternatives and conditions.
  const facts = [...searchFacts(requires)]
    .map((key) => key + " " + (aliases[key] ?? ""))
    .join(" ")
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
  const query = [question, text, when, facts].join(" ")
  const terms = new Set()
  for (const word of query.match(/\b[A-Z]+\.A\.\d+|\p{L}+/gu) ?? []) {
    const term = fold(word)
    if (common.test(term)) continue
    if (term.includes(".") || (/^[A-Z]{3,4}$/.test(word) && !/^(?:CAE|CAME|CAO|CAMO|EASA)$/.test(word))) {
      terms.add(" " + term + " ")
    } else if (term.length >= 5) {
      terms.add(term.slice(0, 7))
    }
  }
  return terms
}

function searchable(text) {
  return " " + fold(text).replaceAll(/[^\p{L}\d.]+|\.(?![a-z\d])/gu, " ") + " "
}

// Cache word matches within this edition. Only body text can nominate a passage.
// Rank original lines by distinct matches and their rarity in the document.
export function evidenceSearch(index) {
  let records
  const hits = new Map()
  function matches(term) {
    return records.filter(({ body }) => body.includes(term))
  }
  return (requirement) => {
    if (!requirement) return []
    records ??= index.evidence().map(({ line, text }, order) => ({
      order,
      line,
      body: searchable(text),
      context: searchable([line.title, line.context].join(" ")),
    }))
    const terms = keywords(requirement)
    const scores = new Map()
    for (const term of terms) {
      const rows = hits.getOrInsertComputed(term, matches)
      const weight = 1 + Math.log((records.length + 1) / (rows.length + 1))
      for (const row of rows) scores.set(row, (scores.get(row) ?? 0) + weight)
    }
    const ranked = []
    for (const [row, score] of scores) {
      let context = 0
      for (const term of terms) if (row.context.includes(term)) context++
      ranked.push({ row, score: (score + context / 2) / Math.sqrt(1 + row.body.length / 500) })
    }
    return ranked.sort((a, b) => b.score - a.score || a.row.order - b.row.order).map(({ row }) => row.line)
  }
}
