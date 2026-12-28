import { dimensions, ruleDefinitions, rulesFor } from "./review.js"
import { mappingClause, resolveMapping, reviewIds } from "./rules/shared.js"
import { normText } from "./norm-text.js"

const states = { Geplant: "○", "In Prüfung": "◐", Abgenommen: "●" }
const numeric = new Intl.Collator("de", { numeric: true })
const appendix = (norm) => /^(?:Appendix|Anlage|Anhang) /u.test(norm.section)

// The same clause can be reached through several questions or links.
function pairs(basis, mapping, resultFor) {
  const order = dimensions.flatMap((area) => rulesFor(area.id))
  const rows = []
  for (const norm of basis.mappings) {
    const ids = new Set(norm.links.flatMap((link) => reviewIds(link, basis.mappingPolicy)))
    // Planned checks do not have a code yet. Keep their distinct aspects.
    const byRule = Map.groupBy(ids, (id) => mapping[id].rule ?? mapping[id].aspect)
    for (const terms of byRule.values()) {
      const entries = terms.map((id) => mapping[id])
      const { rule, aspect } = entries[0]
      const status = entries.every((x) => x.status === entries[0].status) ? entries[0].status : "In Prüfung"
      const notes = new Set([status])
      if (!rule) notes.add(dimensions.find((area) => area.id === aspect).label)
      for (const entry of entries) {
        if (entry.partial) notes.add(entry.partial)
        if (entry.releasedRule) notes.add("Abgenommen über " + entry.releasedRule)
      }
      rows.push({
        norm,
        rule,
        status,
        aspect,
        clause: mappingClause(norm),
        approval: [...notes].join(" · "),
        index: rule ? order.indexOf(rule) : order.length,
        result: rule && resultFor?.(rule, terms, norm),
      })
    }
  }
  return rows
}

function citation({ norm, clause }, byRule) {
  if (norm.section.startsWith("§"))
    return norm.document + " " + clause.replace(/\((\d+)\)/u, " Abs. $1").replace(/\((\d+)\)/u, " Nr. $1")
  return byRule && (appendix(norm) || /^Art(?:ikel|\.) /u.test(clause))
    ? norm.document + " " + clause
    : clause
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
  const laws = Map.groupBy(pairs(basis, mapping, resultFor), (row) => row.norm.document)
  for (const items of laws.values())
    items.sort(
      (a, b) =>
        appendix(a.norm) - appendix(b.norm) || numeric.compare(a.clause, b.clause) || a.index - b.index,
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
  const actions = node("div")
  actions.className = "actions"
  for (const open of [true, false]) {
    const button = node("button", open ? "Alle aufklappen" : "Alle zuklappen")
    button.onclick = () => {
      for (const group of groups.querySelectorAll("details")) group.open = open
    }
    actions.append(button)
  }
  const bar = node("div", picker, modes, actions)
  bar.className = "checkFilters"
  root.append(bar)
  if (!resultFor) root.append(node("p", "Prüfergebnisse für diese Fassung nicht verfügbar."))
  root.append(groups)
  view.replaceChildren(root)
  draw()

  // Save the disclosure state on the mapping history entry, not on the destination.
  groups.onclick = (event) => {
    const link = event.target.closest("a")
    if (!link) return
    const open = [...groups.querySelectorAll("details")].map((group) => group.open)
    const focus = [...groups.querySelectorAll("a")].indexOf(link)
    history.replaceState({ open, focus }, "")
  }
  if (history.state?.open) {
    groups.querySelectorAll("details").forEach((group, i) => {
      group.open = history.state.open[i]
    })
    groups.querySelectorAll("a")[history.state.focus]?.focus()
  }

  function normCell(row) {
    const label = citation(row, byRule)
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

  function questionCell({ rule, result }) {
    const cell = node("td")
    cell.className = "mappingQuestion"
    if (!rule) {
      cell.append("–")
      return cell
    }
    const signal = node(result ? "a" : "span")
    signal.className = "mappingSignal"
    signal.title = result?.label ?? "Kein zuordenbares Prüfergebnis"
    signal.setAttribute("aria-label", signal.title)
    if (result) {
      signal.href = result.href
      signal.dataset.status = result.status
    } else signal.setAttribute("role", "img")
    cell.append(node("div", signal, node("span", ruleDefinitions[rule].question)))
    return cell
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
      const shared = byRule && list.every((row) => row.result?.href === list[0].result?.href)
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
    const box = node("details", node("summary", count, label))
    box.className = parent === groups ? "mappingGroup" : "mappingSection"
    box.open = !byRule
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
      for (const { id, label } of dimensions) {
        const items = aspects.get(id)
        if (items) addGroup(groups, label, items).append(table(items, label))
      }
      return
    }
    for (const [name, items] of laws) {
      const law = addGroup(groups, name, items)
      for (const [id, part] of Map.groupBy(items, (row) => row.norm.section)) {
        const { section } = resolveMapping(basis, part[0].norm)
        const label = [id, section.title].filter(Boolean).join(" · ")
        addGroup(law, label, part).append(table(part, label))
      }
    }
  }
}
