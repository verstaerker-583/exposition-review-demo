import { historical, procedureLines } from "./procedure-tasks.js"

// A contractor or supplier may be the subject of a current procedure.
// Keep the chart-specific exclusions for appointments out of this search.
const outdated =
  /Änderungshistorie|ehemalig|historisch|geplant|vorläufig|\b(?:former|sample|proposed|previous|veraltet\w*)\b/i

// Search nominates passages, never verdicts. Include unranked local cues and
// one explicit link from the procedure, without traversing chains of links.
export function procedureEvidence(input, regulations, terms, topic) {
  const { view } = input
  const lines = procedureLines(input, (title) => outdated.test(title)).filter(
    (line) => !historical.test(line.context) && !outdated.test(line.context),
  )
  const active = new Set(lines)
  const selected = new Set()
  for (const term of terms) {
    const requirement = regulations.requirements[term]
    if (!requirement) continue
    for (const line of view.evidence(requirement)) if (active.has(line)) selected.add(line)
  }
  const links = new Map()
  for (const line of lines) {
    if (!topic.test([line.title, line.context, line.text].join(" "))) continue
    selected.add(line)
    for (const [id, ref] of view.get(line.id).references) {
      const target = ref.target ?? (!ref.book && id)
      if (target && target !== line.section && !links.has(target)) links.set(target, line)
    }
  }
  for (const line of lines) if (links.has(line.section)) selected.add(line)
  return Array.from(selected, (line) => ({ line, via: links.get(line.section) }))
}
