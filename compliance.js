import { dimensions, flatten, outline, ruleDefinitions } from "./review.js"
import { guidanceFor } from "./rules/review-inputs.js"
import { mappingClause, reviewIds } from "./rules/shared.js"
import { normText } from "./norm-text.js"

const perspectives = { law: "Vorschrift", requirement: "Anforderung", chapter: "Handbuch" }
const uses = {
  evidence: "Pflichtangabe",
  statement: "Aussage",
  guidance: "Auslegungshilfe",
  context: "Kontext",
}
const relations = { direkt: "Direkt", indirekt: "Indirekt", ergänzend: "Ergänzend" }
const states = { Geplant: "○", "In Prüfung": "◐", Abgenommen: "●" }
const unique = (values) => [...new Set(values)]
const normalize = (text) => text.toLowerCase().replace(/\s+/gu, " ").trim()

// Keep each clause and its own chapter hints together across searches and perspectives.
function connections(basis, mapping, titles) {
  const hints = guidanceFor(basis.mappings)
  const ids = new Map()
  for (const norm of basis.mappings) {
    for (const link of norm.links) {
      const targets = reviewIds(link, basis.mappingPolicy)
      if (targets.length) ids.set(link, targets)
      for (const id of targets) {
        for (const hint of hints(norm, link, id)) ids.getOrInsertComputed(hint, () => new Set()).add(id)
      }
    }
  }
  const aspects = new Map(dimensions.map((area) => [area.id, area.label]))
  const rows = []
  for (const norm of basis.mappings) {
    const clause = mappingClause(norm)
    for (const link of norm.links) {
      const chapters = link.chapters ?? []
      for (const id of ids.get(link) ?? [null]) {
        const { text, when } = basis.requirements[id] ?? {}
        const info = id ? mapping[id] : {}
        const label = aspects.get(info.aspect)
        const search = normalize(
          [
            norm.document,
            clause,
            id,
            text,
            when,
            label,
            info.rule,
            info.releasedRule,
            ruleDefinitions[info.rule]?.name,
            uses[link.use],
            link.condition,
            link.content,
            ...chapters.flatMap((ch) => [ch, titles.get(ch)]),
          ].join(" "),
        )
        rows.push({
          id,
          text,
          when,
          ...info,
          label,
          norm,
          clause,
          link,
          chapters,
          search,
        })
      }
    }
  }
  return rows
}

function groupRows(rows, mode, chapterId) {
  if (mode === "law") return Map.groupBy(rows, (r) => r.clause)
  if (mode === "requirement") return Map.groupBy(rows, (r) => (r.id ? "" : "Auslegungshilfen und Kontext"))
  const groups = new Map()
  for (const row of rows) {
    for (const key of row.chapters.length ? row.chapters : ["Ohne Kapitel"]) {
      if (!chapterId || key === chapterId) groups.getOrInsertComputed(key, () => []).push(row)
    }
  }
  return groups
}

export function compliance({
  basis,
  mapping,
  doc,
  editions,
  query,
  view,
  node,
  select,
  htmlBlock,
  manualAnchor,
}) {
  const titles = new Map(flatten(outline(doc.sections)))
  const rows = connections(basis, mapping, titles)
  const chapterIds = new Map(rows.flatMap((r) => r.chapters.map((id) => [normalize(id), id])))
  const clauses = unique(rows.map((r) => normalize(r.clause)))
  const params = new URLSearchParams(query)
  let mode = params.get("view")
  if (!Object.hasOwn(perspectives, mode)) mode = "requirement"
  const root = node("div")
  root.className = "checks compliance"
  const count = node("span")
  count.setAttribute("role", "status")
  const results = node("div")
  const modes = node("div")
  modes.className = "actions"
  modes.setAttribute("role", "group")
  modes.setAttribute("aria-label", "Gruppieren nach")
  for (const [key, name] of Object.entries(perspectives)) {
    const button = node("button", name)
    button.value = key
    button.onclick = () => {
      mode = key
      update()
    }
    modes.append(button)
  }

  const search = node("input")
  search.type = "search"
  search.placeholder = "Norm, Anforderung, Kapitel oder Regel"
  search.value = params.get("q") ?? ""
  search.oninput = update
  function filter(name, key, options) {
    const picker = select(name, [["", "Alle"], ...options], params.get(key) ?? "", update)
    if (!picker.lastChild.value) picker.lastChild.value = ""
    return picker
  }
  const aspect = filter(
    "Prüfaspekt",
    "aspect",
    dimensions.filter((d) => d.dimension === "compliance").map((d) => [d.id, d.label]),
  )
  const relation = filter("Bezug", "relation", Object.entries(relations))
  const status = filter(
    "Abnahme",
    "status",
    Object.keys(states).map((s) => [s, s]),
  )
  const edition = select(
    "Fassung",
    editions.map((id) => [id, id]),
    doc.id,
    (id) => {
      location.hash = route(id)
    },
  )
  const controls = node("div", edition, node("label", "Suche", search), aspect, relation, status)
  controls.className = "checkFilters"
  const bar = node("div", modes, count)
  bar.className = "row"
  root.append(controls, bar, results)
  view.replaceChildren(root)
  update()

  // Return from a chapter or rule to the exact row, even in a grouped list.
  results.onclick = (event) => {
    const row = event.target.closest("a")?.closest(".mappingRow")
    if (row) history.replaceState({ row: [...results.children].indexOf(row) }, "")
  }
  const previous = results.children[history.state?.row]
  if (previous?.classList.contains("mappingRow")) {
    previous.open = true
    previous.querySelector("summary").focus()
  }

  function route(id) {
    const p = new URLSearchParams()
    if (mode !== "requirement") p.set("view", mode)
    if (search.value) p.set("q", search.value)
    for (const [key, picker] of [
      ["aspect", aspect],
      ["relation", relation],
      ["status", status],
    ])
      if (picker.lastChild.value) p.set(key, picker.lastChild.value)
    return "#compliance/" + id + (p.size ? "?" + p : "")
  }

  function chapter(id) {
    if (!titles.has(id))
      return node("span", id + (id === "Gesamt" ? "" : " · ohne Kapitel in dieser Fassung"))
    const a = node("a", [id, titles.get(id)].filter(Boolean).join(" · "))
    a.href = "#" + manualAnchor(doc.id, id)
    return a
  }

  function provision({ norm, clause, link, chapters }) {
    const line = [clause, relations[link.relationship], uses[link.use]]
    if (chapters.length) line.push(chapters.join(", "))
    const entry = node("details", node("summary", line.join(" · ")))
    entry.ontoggle = () => {
      if (!entry.open || entry.childElementCount > 1) return
      for (const text of [link.condition, link.content]) if (text) entry.append(node("p", text))
      if (link.via) entry.append(node("p", "Über " + link.via.join(", ")))
      entry.append(normText({ node, basis, mapping: norm, htmlBlock }))
    }
    return entry
  }

  function detail(row, links) {
    const panel = node("div")
    panel.className = "mappingDetail"
    if (row.id) {
      const info = node("p", row.label ?? "Ohne Prüfaspekt")
      if (row.rule) {
        const rule = ruleDefinitions[row.rule]
        const a = node(rule ? "a" : "span", row.rule + (rule ? " · " + rule.name : ""))
        if (rule) a.href = "#catalog/" + row.rule
        info.append(" · ", a)
      }
      if (row.releasedRule) info.append(" · Abgenommen über " + row.releasedRule)
      if (row.partial) info.append(" · ", row.partial)
      panel.append(info)
      if (row.when && row.when !== "always")
        panel.append(node("p", node("strong", "Anwendbarkeit · "), row.when))
    }
    const laws = node("div", node("strong", "Vorschrift"), ...links.map(provision))
    const book = node("div", node("strong", "Handbuch · Suchhinweise"))
    const ids = unique(links.flatMap((x) => x.chapters))
    for (const id of ids) book.append(node("p", chapter(id)))
    if (!ids.length) book.append(node("p", "Kein Kapitel zugeordnet."))
    const pair = node("div", laws, book)
    pair.className = "mappingSources"
    panel.append(pair)
    return panel
  }

  function compact(values, preferred) {
    const items = unique(values)
    return !items.length ? "–" : (preferred || items[0]) + (items.length > 1 ? " +" + (items.length - 1) : "")
  }

  function requirement(links, chapterId) {
    const row = links[0]
    const title = row.text || row.link.content || row.link.condition || uses[row.link.use]
    const books = links.flatMap((r) => r.chapters)
    const summary = node(
      "summary",
      node("span", compact(links.map((r) => r.clause))),
      node("strong", title),
      node("span", compact(books, chapterId)),
      node("span", row.status ? states[row.status] + " " + row.status : "–"),
    )
    const item = node("details", summary)
    item.className = "mappingRow"
    if (row.id) item.dataset.requirement = row.id
    item.ontoggle = () => {
      if (item.open && !summary.nextSibling) item.append(detail(row, links))
    }
    return item
  }

  function update() {
    const hash = route(doc.id)
    if (location.hash !== hash) history.replaceState(null, "", hash)
    for (const button of modes.children) button.setAttribute("aria-pressed", button.value === mode)
    const q = normalize(search.value)
    const chapterId = chapterIds.get(q)
    const matchesClause = (clause) => clause === q || clause.startsWith(q + "(")
    const exactNorm = clauses.some(matchesClause)
    function found(row) {
      if (chapterId) return row.chapters.includes(chapterId)
      if (exactNorm) return matchesClause(normalize(row.clause))
      return row.search.includes(q)
    }
    const matches = rows.filter(
      (r) =>
        (!aspect.lastChild.value || r.aspect === aspect.lastChild.value) &&
        (!relation.lastChild.value || r.link.relationship === relation.lastChild.value) &&
        (!status.lastChild.value || r.status === status.lastChild.value) &&
        found(r),
    )
    const total = new Set(matches.map((r) => r.id).filter(Boolean)).size
    const notes = matches.filter((r) => !r.id).length
    const numbers = [total + (total === 1 ? " Anforderung" : " Anforderungen")]
    if (notes) numbers.push(notes + (notes === 1 ? " Hinweis" : " Hinweise"))
    count.textContent = [...numbers, basis.subject, basis.regime].join(" · ")
    results.replaceChildren()
    if (!matches.length) {
      results.append(node("p", "Keine Zuordnungen gefunden."))
      return
    }
    const head = node(
      "div",
      ...["Vorschrift", "Anforderung", "Handbuch", "Abnahme"].map((label) => node("span", label)),
    )
    head.className = "mappingHead"
    results.append(head)
    const groups = groupRows(matches, mode, chapterId)
    const keys = [...groups.keys()]
    if (mode !== "law") keys.sort((a, b) => a.localeCompare(b, "de", { numeric: true }))
    for (const key of keys) {
      const entries = groups.get(key)
      const byChapter = mode === "chapter" && entries[0].chapters.length
      if (key) results.append(node("h3", byChapter ? chapter(key) : key))
      for (const links of Map.groupBy(entries, (r) => r.id ?? r.link).values())
        results.append(requirement(links, byChapter ? key : chapterId))
    }
  }
}
