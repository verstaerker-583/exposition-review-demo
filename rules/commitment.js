import { declarationTasks } from "./declaration.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const COMMITMENT = {
  V25: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Dauerhafte Bindung",
    question: "Bindet sich die Organisation dauerhaft an Vorschriften und Handbuch?",
    explanation:
      "Geltungsdauer und Bezug zu Handbuch und anwendbaren Vorschriften prüfen. Die Zeichnung wird getrennt beurteilt.",
  },
}
const term = "declaration"
const temporal = /jederzeit|stets|zu jedem Zeitpunkt|at all times|continuously|continuous compliance/i
const limited = /nur (?:im ersten Jahr|bis Ende \d{4})|only (?:in the first year|until \d{4})/i
function scope(req) {
  const { text } = req
  if (/Teil-CAO und dem CAE/.test(text)) return [/\b(?:Teil|Part)[ -]CAO\b/i, /\bCAE\b/i]
  if (/DEMAR CAMO, DEMAR M und das genehmigte CAME/.test(text))
    return [/\bDEMAR[ -]CAMO\b/i, /\bDEMAR[ -]M\b/i, /(?:genehmigte|approved) CAME/i]
  if (/Teil-CAMO, Teil-M bzw. Teil-ML und das genehmigte CAME/.test(text))
    return [
      /\b(?:Teil|Part)[ -]CAMO\b/i,
      /\b(?:Teil|Part)[ -]ML?\b/i,
      /(?:genehmigte|approved) CAME|approved exposition|procedures described in this exposition/i,
    ]
}
function classify(text) {
  if (
    /\b(?:draft|entwurf|sollte|könnte|if|may|would|not|nicht|except|sofern|partial|teilweise)\b/i.test(text)
  )
    return
  if (
    !/^(?:Wir halten|Die .+ hält|We comply|.+ complies with|Ich verpflichte|I, .+commit|It is understood .+continuous compliance)/i.test(
      text,
    )
  )
    return
  if (limited.test(text)) return "finding"
  if (temporal.test(text)) return "clear"
}
export function commitment(input, regulations) {
  const req = regulations.requirements[term]
  const parts = req?.when === "always" && scope(req)
  if (!parts) return []
  const facts = []
  const cae = regulations.subject === "CAE"
  const lines = input.lines.filter(
    (l) => !l.context && !obsoleteChart(l.title) && !input.view?.superseded?.procedures.has(l.section),
  )
  for (const line of lines) {
    for (const sentence of line.text.split(/(?<=[.!?])\s+(?=\p{Lu})/u)) {
      if (!parts.every((re) => re.test(sentence))) continue
      const status = classify(sentence)
      if (status) facts.push({ term, status, sources: [line] })
    }
  }
  if (cae) {
    const prior = declarationTasks({ ...input, lines }, regulations).find((t) => t.term === term)
    if (prior?.verdict === "clear") facts.push({ term, status: "clear", sources: prior.assessment.sources })
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V25",
      terms: [term],
      applies: () => true,
      messages: {
        clear: "Die Verpflichtung verbindet Handbuch und Vorschriften dauerhaft.",
        finding: "Der Wortlaut begrenzt die Verpflichtung ausdrücklich auf einen Zeitraum.",
        open: "Die Zeitangaben zur Verpflichtung widersprechen einander.",
      },
    },
  ])
}
