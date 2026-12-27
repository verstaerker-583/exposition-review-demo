import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const FINDING_LEVEL = {
  K48: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Beanstandungsstufen",
    question:
      "Entsprechen die ausdrücklich zitierten behördlichen Stufen der jeweiligen Sicherheitsschwelle?",
    explanation:
      "Stufe, Schwere, Verknüpfung und mögliche oder tatsächliche Folgen vergleichen. Eigenständige interne Stufen ausnehmen.",
  },
}
const term = "findingLevel"
function threshold({ when, text }) {
  const ref = when.match(/nach ((?:DEMAR )?CAMO\.B\.350|CAO\.A\.115)\./)?.[1]
  const levels = new Map()
  for (const [, id, definition] of text.matchAll(/Stufe (\d+) ([^.]+)/gu)) {
    if (!/Herabsetzung|herabsetz/.test(definition)) return
    levels.set(Number(id), {
      possible: /mögliche|gefährden kann/.test(definition),
      both: /Herabsetzung und|herabsetz(?:t|en) und/.test(definition),
      serious: definition.includes("ernsthaft"),
      significant: /schwerwiegende|wesentliche/.test(definition),
    })
  }
  if (ref && levels.size) return { ref, levels }
}
function check(text, spec) {
  const de = text.match(
    /(?:Nichteinhaltung|Nichterfüllung)[^.;]*?die (?:die Sicherheit|den Sicherheitsstandard(?: (?:des|eines) Luftfahrzeugs)?) (herabsetzt|herabsetzen) (und|oder) die Flugsicherheit (ernsthaft )?(gefährdet|gefährden kann)(?=[.,;]|$)/i,
  )
  const en = text.match(
    /non-compliance (?:that|which) (lowers|(?:may|could) lower) the safety standard (and|or) (seriously )?(endangers|endanger) flight safety(?=[.,;]|$)/i,
  )
  const match = de ?? en
  if (!match || /\b(?:nicht|not|never|kein|intern\w*)\b/i.test(text)) return "open"
  const possible = /herabsetzen|may|could/i.test(match[1])
  if (possible !== /kann|^endanger$/i.test(match[4])) return "open"
  if (
    possible !== spec.possible ||
    /und|and/i.test(match[2]) !== spec.both ||
    Boolean(match[3]) !== spec.serious
  )
    return "finding"
  if (spec.significant && !/wesentliche |schwerwiegende |significant /i.test(text)) return "open"
  return "clear"
}
function classify(line, spec) {
  const text = line.text
  if (
    /^(?:Interne Stufen|Internal audit levels)/i.test(text) ||
    !text.includes(spec.ref) ||
    (!spec.ref.startsWith("DEMAR") && text.includes("DEMAR CAMO.B.350"))
  )
    return []
  const chunks = text.split(/(?=(?:Stufe|level) \d+\b)/i).slice(1)
  return chunks
    .map((part) => ({ n: Number(part.match(/\d+/)[0]), line, part }))
    .filter(({ n }) => spec.levels.has(n))
}
function internal(lines, spec) {
  const context = lines.filter((l) =>
    /innerbetriebliche[nr]? Prüfung|internal audit/i.test(l.text + " " + l.title),
  )
  const defs = lines.filter((l) => {
    const id = l.text.match(/Als Beanstandung der Stufe (\d+) gilt|level (\d+) finding is/i)
    return id && spec.levels.has(Number(id[1] ?? id[2]))
  })
  if (!defs.length || !defs.every((d) => context.some((c) => c.section === d.section))) return []
  if (
    lines.some((l) =>
      /behördlich\w* (?:Beanstandung|Stufe)|authority findings|gemäß CAO\.A\.115 einzustufen/i.test(l.text),
    )
  )
    return []
  return [
    {
      term,
      status: "clear",
      sources: [...defs, ...context.filter((c) => defs.some((d) => d.section === c.section))],
    },
  ]
}
export function findingLevel(input, regulations) {
  const req = regulations.requirements[term],
    spec = req && threshold(req)
  if (!spec) return []
  const lines = input.lines.filter(
    (l) => !l.context && !obsoleteChart(l.title) && !input.view?.superseded?.procedures.has(l.section),
  )
  const rows = lines
    .flatMap((l) => classify(l, spec))
    .map(({ n, line, part }) => ({ n, line, status: check(part.split(/[.!?] +/)[0], spec.levels.get(n)) }))

  // CAE references distinguish individual definitions even within the same paragraph.
  if (regulations.subject === "CAE" && rows.length)
    return [...Map.groupBy(rows, (r) => r.n)].flatMap(([n, group]) =>
      assess(input, regulations, group, lines, spec).map((task) => ({ ...task, id: task.id + "/" + n })),
    )
  return assess(input, regulations, rows, lines, spec)
}
function assess(input, regulations, rows, lines, spec) {
  const bad = rows.filter((x) => x.status === "finding")
  const status = bad.length ? "finding" : rows.some((x) => x.status === "open") ? "open" : "clear"
  const sources = [...bad, ...rows].map((x) => x.line)
  const facts = rows.length
    ? [{ term, status, sources }]
    : regulations.subject === "CAE"
      ? internal(lines, spec)
      : []
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "K48",
      terms: [term],
      applies: () => true,
      messages: {
        clear: !rows.length
          ? "Die Definitionen betreffen die innerbetriebliche Prüfung."
          : "Die zitierten Sicherheitsschwellen stimmen überein.",
        finding:
          "Abweichende Sicherheitsschwelle bei Stufe " +
          [...new Set(bad.map((x) => x.n))].join(" und ") +
          ".",
        open: "Die Definition ist nicht eindeutig auswertbar.",
      },
    },
  ])
}
