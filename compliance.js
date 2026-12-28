import { dimensions, ruleDefinitions, rulesFor, ruleText } from "./review.js"
import { mappingLink } from "./review-ui.js"
import { mappingClause, resolveMapping, reviewIds } from "./rules/shared.js"
import { normText } from "./norm-text.js"

const states = { Geplant: "○", "In Prüfung": "◐", Abgenommen: "●" }
const numeric = new Intl.Collator("de", { numeric: true })
const labels = new Map(dimensions.map(({ id, label }) => [id, label]))
labels.set(null, "Ohne Prüfaspekt")

function mappingRow(refs, questions) {
  const { rule, aspect, status: first } = questions[0]
  const status = questions.every((q) => q.status === first) ? first : "In Prüfung"
  const notes = new Set([status])
  if (!rule) notes.add(labels.get(aspect))
  for (const { partial, releasedRule } of questions) {
    if (partial) notes.add(partial)
    if (releasedRule) notes.add("Abgenommen über " + releasedRule)
  }
  return { refs, questions, rule, status, approval: [...notes].join(" · ") }
}

// Both views share one question per requirement, including its approval and result.
function pairs(basis, { rules, planned }, filter) {
  const order = dimensions.flatMap(({ id }) => rulesFor(id))
  const questions = new Map()
  for (const rule of order) {
    if (!rules[rule]) continue
    const { aspect, requirements } = rules[rule]
    const entries = Object.entries(requirements)
    for (const [term, entry] of entries)
      questions.set(term, { term, rule, aspect, ...entry, unique: entries.length === 1, refs: [] })
  }
  for (const [term, aspect] of Object.entries(planned))
    questions.set(term, { term, aspect, status: "Geplant", refs: [] })
  if (filter) for (const term of questions.keys()) if (!filter.has(term)) questions.delete(term)

  const laws = new Map()
  for (const norm of basis.mappings) {
    const linked = norm.links.flatMap((link) => reviewIds(link, basis.mappingPolicy))
    const ids = new Set(filter ? linked.filter((term) => filter.has(term)) : linked)
    if (!ids.size) continue
    const { section } = resolveMapping(basis, norm)
    const ref = { norm, section, clause: mappingClause(norm) }
    const items = Array.from(ids, (term) => questions.get(term))
    for (const q of items) q.refs.push(ref)
    const rows = laws.getOrInsertComputed(norm.document, () => [])
    for (const group of Map.groupBy(items, (q) => q.rule ?? q.aspect).values())
      rows.push(mappingRow([ref], group))
  }

  const appendix = (ref) => ref.section.type === "appendix"
  const compare = (a, b) => appendix(a) - appendix(b) || numeric.compare(a.clause, b.clause)
  const rank = ({ rule }) => (rule ? order.indexOf(rule) : order.length)
  for (const items of laws.values()) items.sort((a, b) => compare(a.refs[0], b.refs[0]) || rank(a) - rank(b))
  const aspects = new Map()
  for (const q of questions.values()) {
    q.refs.sort((a, b) => numeric.compare(a.norm.document, b.norm.document) || compare(a, b))
    const items = aspects.getOrInsertComputed(q.aspect, () => [])
    const row = mappingRow(q.refs, [q])
    const shared = items.find(
      ({ rule, approval, refs }) =>
        rule === q.rule &&
        approval === row.approval &&
        refs.length === q.refs.length &&
        refs.every((ref, i) => ref === q.refs[i]),
    )
    if (shared) shared.questions.push(q)
    else items.push(row)
  }
  return { laws, aspects, questions }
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
  const params = new URLSearchParams(query)
  const selected = params.get("rule")
  const filter = Object.hasOwn(ruleDefinitions, selected) && ruleText(selected).byId
  const { laws, aspects, questions } = pairs(basis, mapping, filter)
  let byRule = params.get("view") === "rule"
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
  const route = (id) => mappingLink(id, filter && selected, byRule)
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
  const all = filter && node("a", "Alle Prüffragen")
  if (filter) {
    const label = node("a", ruleText(selected).role + " " + selected)
    label.href = "#catalog/" + selected
    const count = questions.size + (questions.size === 1 ? " Prüffrage" : " Prüffragen")
    root.append(node("p", label, " · ", count, " · ", all))
    if (!mapping.rules[selected])
      root.append(node("p", "Abnahme und Ergebnis gelten für die jeweilige Hauptregel."))
  }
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
    for (const q of questions.values()) if (q.rule) q.result = next?.(q)
    draw()
  }

  function normButton({ norm, clause }) {
    const label = byRule ? norm.document + " · " + clause : clause
    const button = node("button", label)
    button.className = "mappingNorm"
    button.setAttribute("aria-haspopup", "dialog")
    button.onclick = () => {
      const close = node("button", "Schließen")
      const head = node("div", node("h2", label), close)
      head.className = "row"
      const dialog = node("dialog", head, normText({ node, basis, mapping: norm, htmlBlock }))
      dialog.setAttribute("aria-label", label)
      close.onclick = () => dialog.close()
      dialog.onclose = () => dialog.remove()
      root.append(dialog)
      dialog.showModal()
    }
    return button
  }

  function normCell({ refs }) {
    const cell = node("td", ...refs.map(normButton))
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

  function questionCell({ rule, questions: items }) {
    const cell = node("td")
    cell.className = "mappingQuestion"
    for (const { term, refs, result } of items) {
      const line = node("div", basis.requirements[term].question)
      // A shared result cannot be attributed to an individual clause.
      if (rule) line.prepend(resultSignal(byRule || refs.length === 1 ? result : undefined))
      cell.append(line)
    }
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
    const key = byRule ? (row) => (row.rule ? row.rule + "/" + row.approval : row) : (row) => row.refs[0]
    for (const list of Map.groupBy(items, key).values()) {
      const body = grid.createTBody()
      for (const row of list) {
        const tr = body.insertRow()
        tr.className = "mappingRow"
        if (row.refs.length === 1) tr.dataset.clause = row.refs[0].clause
        tr.dataset.rule = row.rule ?? ""
        if (row === list[0]) {
          const first = primary(row)
          first.rowSpan = list.length
          tr.append(first)
        }
        tr.append(secondary(row), questionCell(row))
      }
    }
    return grid
  }

  function addGroup(parent, label, items) {
    const size = byRule ? items.reduce((sum, item) => sum + item.questions.length, 0) : items.length
    const count = node("span", String(size))
    count.className = "mappingCount"
    const units = byRule ? ["Prüffrage", "Prüffragen"] : ["Zuordnung", "Zuordnungen"]
    count.title = units[size === 1 ? 0 : 1]
    const top = parent === groups
    const box = node("section", node(top ? "h2" : "h3", count, label))
    box.className = top ? "mappingGroup" : "mappingSection"
    parent.append(box)
    return box
  }

  function draw() {
    if (location.hash !== route(edition)) history.replaceState(null, "", route(edition))
    if (all) all.href = mappingLink(edition, null, byRule)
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
      for (const [id, part] of Map.groupBy(items, (row) => row.refs[0].norm.section)) {
        const label = [id, part[0].refs[0].section.title].filter(Boolean).join(" · ")
        addGroup(law, label, part).append(table(part, label))
      }
    }
  }
}
