import { catalogRules } from "./review.js"
import { checklistQuestion, mappingLink } from "./review-ui.js"
import { mappingClause, resolveMapping, reviewIds } from "./rules/shared.js"
import { normText } from "./norm-text.js"

const question = (code) => checklistQuestion(catalogRules[code].question)
const states = { "In Prüfung": "◐", Abgenommen: "●" }
const numeric = new Intl.Collator("de", { numeric: true })

function byLaw(basis, filter) {
  const laws = new Map()
  for (const norm of basis.mappings) {
    const ids = norm.links.flatMap((link) => reviewIds(link, basis.mappingPolicy))
    const terms = [...new Set(ids)].filter((id) => !filter || filter === id)
    if (!terms.length) continue
    terms.sort((a, b) => basis.requirements[a].order - basis.requirements[b].order)
    const { section } = resolveMapping(basis, norm)
    const items = laws.getOrInsertComputed(norm.document, () => [])
    items.push({ norm, section, clause: mappingClause(norm), terms })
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
  const filter = basis && catalogRules[selected]?.term
  const root = node("div")
  root.className = "checks compliance"
  const route = (book) => mappingLink(book, filter && selected)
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
  if (location.hash !== route(edition)) history.replaceState(null, "", route(edition))
  if (!basis) {
    root.append(node("p", "Für nationale CAE ist kein Mapping hinterlegt."))
    view.replaceChildren(root)
    return
  }
  const laws = byLaw(basis, filter)
  if (filter) {
    const label = node("a", question(selected))
    label.href = "#catalog/" + selected
    const all = node("a", "Alle Zuordnungen")
    all.href = mappingLink(edition)
    root.append(node("p", label, " · ", all))
  }
  if (!resultFor) root.append(node("p", "Prüfergebnisse für diese Fassung nicht verfügbar."))
  if (!laws.size) root.append(node("p", "Keine Zuordnungen vorhanden."))
  const signals = new Map()
  for (const { id: name } of basis.documents) {
    const items = laws.get(name)
    if (!items) continue
    const size = items.reduce((sum, item) => sum + item.terms.length, 0)
    const count = node("span", String(size))
    count.className = "mappingCount"
    count.setAttribute("role", "img")
    count.setAttribute("aria-label", size + (size === 1 ? " Zuordnung" : " Zuordnungen"))
    const law = node("section", node("h2", count, name), table(items, name))
    law.className = "mappingGroup"
    root.append(law)
  }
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
    for (const [code, links] of signals) {
      const result = next?.(code)
      for (const signal of links) {
        const label = result?.label ?? "Prüfergebnis nicht verfügbar"
        signal.textContent = result?.symbol ?? ""
        signal.title = label
        signal.setAttribute("aria-label", label + " · " + question(code))
        if (result?.href) {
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

  function normCell({ norm, clause, terms }) {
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
    cell.rowSpan = terms.length
    return cell
  }

  function approvalMark(status) {
    const mark = node("span", states[status])
    mark.className = "mappingStatus"
    mark.title = status
    mark.setAttribute("role", "img")
    mark.setAttribute("aria-label", status)
    return mark
  }

  function table(items, label) {
    const grid = node("table")
    grid.setAttribute("aria-label", label)
    const fields = ["Normstelle", "Abnahme", "Prüfergebnis", "Prüffrage"]
    grid
      .createTHead()
      .insertRow()
      .append(...fields.map((name) => node("th", name)))
    let previous
    for (const ref of items) {
      const body = grid.createTBody()
      if (previous && ref.section !== previous) body.className = "sectionStart"
      previous = ref.section
      for (const term of ref.terms) {
        const { code } = basis.requirements[term]
        const tr = body.insertRow()
        tr.className = "mappingRow"
        tr.dataset.clause = ref.clause
        tr.dataset.rule = code
        if (tr.sectionRowIndex === 0) tr.append(normCell(ref))
        const approval = tr.insertCell()
        const results = tr.insertCell()
        const link = node("a", question(code))
        link.href = "#catalog/" + code
        tr.insertCell().append(link)
        if (catalogRules[code].rule) {
          approval.append(approvalMark(mapping[term].status))
          const signal = node("a")
          signal.className = "mappingSignal"
          signals.getOrInsertComputed(code, () => []).push(signal)
          results.append(signal)
        }
      }
    }
    return grid
  }
}
