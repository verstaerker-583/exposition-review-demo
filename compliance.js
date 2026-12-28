import { dimensions, rulesFor } from "./review.js"
import { mappingClause, resolveMapping, reviewIds } from "./rules/shared.js"
import { normText } from "./norm-text.js"

const states = { Geplant: "○", "In Prüfung": "◐", Abgenommen: "●" }
const numeric = new Intl.Collator("de", { numeric: true })
const labels = new Map(dimensions.map(({ id, label }) => [id, label]))
labels.set(null, "Ohne Prüfaspekt")

// Rules own the assignments. Resolve their IDs against the active basis in both directions.
function pairs(basis, { rules, planned }) {
  const order = dimensions.flatMap(({ id }) => rulesFor(id))
  const norms = new Map()
  const laws = new Map()
  for (const norm of basis.mappings) {
    const ids = norm.links.flatMap((link) => reviewIds(link, basis.mappingPolicy))
    if (ids.length && !laws.has(norm.document)) laws.set(norm.document, [])
    for (const id of ids) norms.getOrInsertComputed(id, () => new Set()).add(norm)
  }

  function add(rule, aspect, ids, requirements) {
    const byNorm = new Map()
    for (const id of ids)
      for (const norm of norms.get(id) ?? []) byNorm.getOrInsertComputed(norm, () => []).push(id)
    for (const [norm, terms] of byNorm) {
      const entries = terms.map((id) => requirements?.[id] ?? { status: "Geplant" })
      const status = entries.every((x) => x.status === entries[0].status) ? entries[0].status : "In Prüfung"
      const notes = new Set([status])
      if (!rule) notes.add(labels.get(aspect))
      for (const entry of entries) {
        if (entry.partial) notes.add(entry.partial)
        if (entry.releasedRule) notes.add("Abgenommen über " + entry.releasedRule)
      }
      const { section } = resolveMapping(basis, norm)
      laws.get(norm.document).push({
        norm,
        section,
        rule,
        aspect,
        status,
        questions: terms.map((term) => ({ term })),
        unique: ids.length === 1 && byNorm.size === 1,
        clause: mappingClause(norm),
        approval: [...notes].join(" · "),
        index: rule ? order.indexOf(rule) : order.length,
      })
    }
  }
  for (const [rule, { aspect, requirements }] of Object.entries(rules))
    add(rule, aspect, Object.keys(requirements), requirements)
  for (const [aspect, ids] of Map.groupBy(Object.keys(planned), (id) => planned[id])) add(null, aspect, ids)
  return { laws, norms }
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
  const { laws, norms } = pairs(basis, mapping)
  const appendix = (row) => row.section.type === "appendix"
  for (const items of laws.values())
    items.sort(
      (a, b) => appendix(a) - appendix(b) || numeric.compare(a.clause, b.clause) || a.index - b.index,
    )
  const sorted = [...laws.values()].flat().sort((a, b) => a.index - b.index)
  const aspects = Map.groupBy(sorted, (row) => row.aspect)
  let byRule = new URLSearchParams(query).get("view") === "rule"
  const root = node("div")
  root.className = "checks compliance"
  const groups = node("div")
  const modes = node("div")
  modes.className = "actions"
  modes.setAttribute("role", "group")
  modes.setAttribute("aria-label", "Gruppieren nach")
  for (const [key, label] of [
    ["norm", "Normstelle"],
    ["rule", "Prüfregel"],
  ]) {
    const button = node("button", label)
    button.value = key
    button.onclick = () => {
      if (byRule === (key === "rule")) return
      byRule = key === "rule"
      draw()
    }
    modes.append(button)
  }
  const route = (id) => "#mapping/" + id + (byRule ? "?view=rule" : "")
  const picker = select(
    "Fassung",
    editions.map((id) => [id, id]),
    edition,
    (id) => {
      location.hash = route(id)
    },
  )
  const bar = node("div", picker, modes)
  bar.className = "checkFilters"
  root.append(bar)
  if (!resultFor) root.append(node("p", "Prüfergebnisse für diese Fassung nicht verfügbar."))
  root.append(groups)
  view.replaceChildren(root)
  refreshResults(resultFor)

  // Return to the selected link after a visit to the catalog or a result.
  groups.onclick = (event) => {
    const link = event.target.closest("a")
    if (!link) return
    const focus = [...groups.querySelectorAll("a")].indexOf(link)
    history.replaceState({ focus }, "")
  }
  if (history.state?.focus != null) groups.querySelectorAll("a")[history.state.focus]?.focus()
  return refreshResults

  function refreshResults(next) {
    for (const { rule, norm, unique, questions } of sorted) {
      if (!rule) continue
      for (const q of questions) q.result = next?.({ rule, norm, unique, term: q.term }, norms)
    }
    draw()
  }

  function normCell(row) {
    const label = byRule ? row.norm.document + " · " + row.clause : row.clause
    const button = node("button", label)
    button.className = "mappingNorm"
    button.setAttribute("aria-haspopup", "dialog")
    button.onclick = () => {
      const close = node("button", "Schließen")
      const head = node("div", node("h2", label), close)
      head.className = "row"
      const dialog = node("dialog", head, normText({ node, basis, mapping: row.norm, htmlBlock }))
      dialog.setAttribute("aria-label", label)
      close.onclick = () => dialog.close()
      dialog.onclose = () => dialog.remove()
      root.append(dialog)
      dialog.showModal()
    }
    const cell = node("td", button)
    cell.className = "mappingClause"
    return cell
  }

  function ruleCell({ rule, approval, status }) {
    const mark = node("span", states[status])
    mark.className = "mappingStatus"
    mark.title = approval
    mark.setAttribute("role", "img")
    mark.setAttribute("aria-label", approval)
    const code = rule ? node("a", rule) : node("span", "–")
    if (rule) code.href = "#catalog/" + rule
    const cell = node("td", mark, " ", code)
    cell.className = "mappingRule"
    return cell
  }

  function resultSignal(result) {
    const signal = node(result ? "a" : "span")
    signal.className = "mappingSignal"
    signal.title = result?.label ?? "Kein zuordenbares Prüfergebnis"
    signal.setAttribute("aria-label", signal.title)
    if (result) {
      signal.href = result.href
      signal.dataset.status = result.status
    } else signal.setAttribute("role", "img")
    return signal
  }

  function questionCell({ rule, questions }) {
    const cell = node("td")
    cell.className = "mappingQuestion"
    for (const { term, result } of questions) {
      const line = node("div", basis.requirements[term].question)
      if (rule) line.prepend(resultSignal(result))
      cell.append(line)
    }
    return cell
  }

  function sameQuestions(a, b) {
    return (
      a.length === b.length && a.every((q, i) => q.term === b[i].term && q.result?.href === b[i].result?.href)
    )
  }

  function table(items, label) {
    const grid = node("table")
    grid.setAttribute("aria-label", label)
    const fields = byRule ? ["Regel", "Normstelle"] : ["Normstelle", "Regel"]
    grid
      .createTHead()
      .insertRow()
      .append(...[...fields, "Prüffrage"].map((name) => node("th", name)))
    const primary = byRule ? ruleCell : normCell
    const secondary = byRule ? normCell : ruleCell
    const key = byRule ? (row) => (row.rule ? row.rule + "/" + row.approval : row) : (row) => row.norm
    for (const list of Map.groupBy(items, key).values()) {
      const body = grid.createTBody()
      const shared = byRule && list.every((row) => sameQuestions(row.questions, list[0].questions))
      for (const row of list) {
        const tr = body.insertRow()
        tr.className = "mappingRow"
        tr.dataset.clause = row.clause
        tr.dataset.rule = row.rule ?? ""
        if (row === list[0]) {
          const first = primary(row)
          first.rowSpan = list.length
          tr.append(first)
        }
        tr.append(secondary(row))
        if (!shared || row === list[0]) {
          const question = questionCell(row)
          if (shared) question.rowSpan = list.length
          tr.append(question)
        }
      }
    }
    return grid
  }

  function addGroup(parent, label, items) {
    const count = node("span", String(items.length))
    count.className = "mappingCount"
    count.title = items.length === 1 ? "Zuordnung" : "Zuordnungen"
    const top = parent === groups
    const box = node("section", node(top ? "h2" : "h3", count, label))
    box.className = top ? "mappingGroup" : "mappingSection"
    parent.append(box)
    return box
  }

  function draw() {
    if (location.hash !== route(edition)) history.replaceState(null, "", route(edition))
    for (const button of modes.children)
      button.setAttribute("aria-pressed", (button.value === "rule") === byRule)
    groups.replaceChildren()
    groups.className = byRule ? "byRule" : "byNorm"
    if (!laws.size) groups.append(node("p", "Keine Zuordnungen vorhanden."))
    if (byRule) {
      for (const [id, label] of labels) {
        const items = aspects.get(id)
        if (items) addGroup(groups, label, items).append(table(items, label))
      }
      return
    }
    for (const [name, items] of laws) {
      const law = addGroup(groups, name, items)
      for (const [id, part] of Map.groupBy(items, (row) => row.norm.section)) {
        const label = [id, part[0].section.title].filter(Boolean).join(" · ")
        addGroup(law, label, part).append(table(part, label))
      }
    }
  }
}
