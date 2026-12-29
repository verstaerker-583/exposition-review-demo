import { ruleDefinitions, ruleText } from "./review.js"
import { checklistQuestion, mappingLink } from "./review-ui.js"
import { mappingClause, resolveMapping, reviewIds } from "./rules/shared.js"
import { normText } from "./norm-text.js"

const states = { Geplant: "○", "In Prüfung": "◐", Abgenommen: "●" }
const numeric = new Intl.Collator("de", { numeric: true })

// Keep the exact set of requirements connecting each provision and primary rule.
function byLaw(basis, filter) {
  const laws = new Map()
  for (const norm of basis.mappings) {
    const ids = norm.links.flatMap((link) => reviewIds(link, basis.mappingPolicy))
    const terms = filter ? ids.filter((id) => filter.has(id)) : ids
    if (!terms.length) continue
    const { section } = resolveMapping(basis, norm)
    const groups = Map.groupBy(terms, (id) => basis.requirements[id].primary)
    const items = laws.getOrInsertComputed(norm.document, () => [])
    items.push({ norm, section, clause: mappingClause(norm), groups })
  }
  const appendix = (ref) => ref.section.type === "appendix"
  for (const items of laws.values())
    items.sort((a, b) => appendix(a) - appendix(b) || numeric.compare(a.clause, b.clause))
  return laws
}

export function compliance({
  basis,
  mapping,
  resultFor,
  edition,
  editions,
  query,
  view,
  node,
  select,
  htmlBlock,
}) {
  const selected = new URLSearchParams(query).get("rule")
  const filter = Object.hasOwn(ruleDefinitions, selected) && ruleText(selected).byId
  const laws = byLaw(basis, filter)
  const root = node("div")
  root.className = "checks compliance"
  const route = (id) => mappingLink(id, filter && selected)
  const picker = select(
    "Fassung",
    editions.map((id) => [id, id]),
    edition,
    (id) => {
      location.hash = route(id)
    },
  )
  const bar = node("div", picker)
  bar.className = "checkFilters"
  root.append(bar)
  if (filter) {
    const label = node("a", selected + " · " + ruleDefinitions[selected].title)
    label.href = "#catalog/" + selected
    const all = node("a", "Alle Zuordnungen")
    all.href = mappingLink(edition)
    root.append(node("p", label, " · ", all))
    if (Array.from(filter.keys()).some((id) => basis.requirements[id].primary !== selected))
      root.append(node("p", "Abnahme und Ergebnis gelten für die jeweilige Hauptregel."))
  }
  if (!resultFor) root.append(node("p", "Prüfergebnisse für diese Fassung nicht verfügbar."))
  if (!laws.size) root.append(node("p", "Keine Zuordnungen vorhanden."))
  const signals = new Map()
  for (const [name, items] of laws) {
    const law = group("h2", name, items)
    law.className = "mappingGroup"
    for (const [section, part] of Map.groupBy(items, (ref) => ref.section)) {
      const label = [section.id, section.title].filter(Boolean).join(" · ")
      const box = group("h3", label, part)
      box.className = "mappingSection"
      box.append(table(part, label))
      law.append(box)
    }
    root.append(law)
  }
  if (location.hash !== route(edition)) history.replaceState(null, "", route(edition))
  view.replaceChildren(root)
  refreshResults(resultFor)

  // Return to the selected link after a visit to the catalog or a result.
  root.onclick = (event) => {
    const link = event.target.closest("a")
    if (!link) return
    const focus = [...root.querySelectorAll("a")].indexOf(link)
    history.replaceState({ focus }, "")
  }
  if (history.state?.focus != null) root.querySelectorAll("a")[history.state.focus]?.focus()
  return refreshResults

  function refreshResults(next) {
    for (const [term, links] of signals) {
      const { primary: rule, question } = basis.requirements[term]
      const result = next?.({ rule, term })
      for (const signal of links) {
        const label = result?.label ?? "Kein zuordenbares Prüfergebnis"
        signal.title = label + " · " + checklistQuestion(question)
        signal.setAttribute("aria-label", signal.title)
        if (result) {
          signal.removeAttribute("role")
          signal.href = result.href
          signal.dataset.status = result.status
        } else {
          signal.removeAttribute("href")
          delete signal.dataset.status
          signal.setAttribute("role", "img")
        }
      }
    }
  }

  function normCell({ norm, clause, groups }) {
    const button = node("button", clause)
    button.className = "mappingNorm"
    button.setAttribute("aria-haspopup", "dialog")
    button.onclick = () => {
      const close = node("button", "Schließen")
      const head = node("div", node("h2", clause), close)
      head.className = "row"
      const dialog = node("dialog", head, normText({ node, basis, mapping: norm, htmlBlock }))
      dialog.setAttribute("aria-label", clause)
      close.onclick = () => dialog.close()
      dialog.onclose = () => dialog.remove()
      root.append(dialog)
      dialog.showModal()
    }
    const cell = node("td", button)
    cell.rowSpan = groups.size
    return cell
  }

  function approvalCell(terms) {
    const entries = terms.map((id) => mapping[id] ?? { status: "Geplant" })
    const first = entries[0].status
    const status = entries.every((q) => q.status === first) ? first : "In Prüfung"
    const notes = new Set([status])
    for (const { partial, releasedRule } of entries) {
      if (partial) notes.add(partial)
      if (releasedRule) notes.add("Abgenommen über " + releasedRule)
    }
    const mark = node("span", states[status])
    mark.className = "mappingStatus"
    mark.title = [...notes].join(" · ")
    mark.setAttribute("role", "img")
    mark.setAttribute("aria-label", mark.title)
    return node("td", mark)
  }

  function table(items, label) {
    const grid = node("table")
    grid.setAttribute("aria-label", label)
    const fields = ["Normstelle", "Abnahme", "Prüfergebnis", "Prüfregel"]
    grid
      .createTHead()
      .insertRow()
      .append(...fields.map((name) => node("th", name)))
    for (const ref of items) {
      const body = grid.createTBody()
      for (const [rule, terms] of ref.groups) {
        const tr = body.insertRow()
        tr.className = "mappingRow"
        tr.dataset.clause = ref.clause
        tr.dataset.rule = rule ?? ""
        if (tr.sectionRowIndex === 0) tr.append(normCell(ref))
        tr.append(approvalCell(terms))
        const results = tr.insertCell()
        if (!rule) {
          tr.insertCell().append("Geplant")
          continue
        }
        const link = node("a", ruleDefinitions[rule].title)
        link.href = "#catalog/" + rule
        tr.insertCell().append(link)
        for (const term of terms) {
          const signal = node("a")
          signal.className = "mappingSignal"
          signals.getOrInsertComputed(term, () => []).push(signal)
          results.append(signal)
        }
      }
    }
    return grid
  }

  function group(tag, label, items) {
    const size = items.reduce((sum, item) => sum + item.groups.size, 0)
    const count = node("span", String(size))
    count.className = "mappingCount"
    count.title = size === 1 ? "Zuordnung" : "Zuordnungen"
    return node("section", node(tag, count, label))
  }
}
