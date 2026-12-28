import { dimensions, flatten, outline, ruleDefinitions } from "./review.js"
import { guidanceFor } from "./rules/review-inputs.js"
import { inChapter, mappingClause, resolveMapping, reviewIds } from "./rules/shared.js"
import { normText } from "./norm-text.js"

const perspectives = { requirement: "Anforderung", chapter: "Handbuch" }
const uses = {
  evidence: "Pflichtangabe",
  statement: "Aussage",
  guidance: "Auslegungshilfe",
  context: "Kontext",
}
const relations = { direkt: "Direkt", indirekt: "Indirekt", ergänzend: "Ergänzend" }
const states = { Geplant: "○", "In Prüfung": "◐", Abgenommen: "●" }
const unique = (values) => [...new Set(values)]
const normalize = (text) => text.toLowerCase().replace(/§\s*/gu, "§ ").replace(/\s+/gu, " ").trim()
const numeric = new Intl.Collator("de", { numeric: true })
const rank = (r) => (r.link.use === "context" ? 2 : r.link.use === "guidance" ? 1 : 0)
const appendix = (r) => /^(?:Appendix|Anlage|Anhang) /u.test(r.norm.section)

// Keep canonical clause IDs intact for lookup. A paragraph number alone needs its statute.
function citation(norm) {
  const clause = mappingClause(norm)
  if (!norm.section.startsWith("§")) return { clause, short: clause, full: clause }
  const short = clause.replace(/\((\d+)\)/u, " Abs. $1").replace(/\((\d+)\)/u, " Nr. $1")
  return { clause, short, full: norm.document + " " + short }
}

function contextTargets(note, primary) {
  const targets = new Set()
  const candidates = new Set()
  const references = (link, id) => link.via?.includes(id) || link.relatedTo?.includes(id)
  for (const { norm, link, clause, ids, chapters } of primary) {
    // An introductory point also applies to direct obligations under that exact point.
    const parent =
      norm.document === note.norm.document &&
      norm.section === note.norm.section &&
      (link.inheritedFrom === note.clause ||
        (!note.chapters.length && link.use === "evidence" && clause.startsWith(note.clause + "(")))
    if (parent || references(link, note.clause)) {
      for (const id of ids) targets.add(id)
    } else if (
      references(note.link, clause) &&
      note.chapters.some((ch) => inChapter(chapters, ch) || chapters.some((id) => inChapter([ch], id)))
    ) {
      for (const id of ids) candidates.add(id)
    }
  }
  // An outward reference to a broad obligation may concern several unrelated questions.
  return targets.size || candidates.size !== 1 ? targets : candidates
}

function connections(basis, mapping, titles) {
  const hints = guidanceFor(basis.mappings)
  const refs = basis.mappings.flatMap((norm) => {
    const title = resolveMapping(basis, norm).section.title
    return norm.links.map((link) => ({
      norm,
      link,
      title,
      ...citation(norm),
      chapters: link.chapters ?? [],
      ids: new Set(reviewIds(link, basis.mappingPolicy)),
    }))
  })
  const primary = refs.filter((r) => r.ids.size)
  const byLink = new Map(refs.map((r) => [r.link, r]))
  for (const { norm, link, ids } of primary)
    for (const id of ids) for (const hint of hints(norm, link, id)) byLink.get(hint).ids.add(id)
  for (const ref of refs) if (ref.link.use === "context") ref.ids = contextTargets(ref, primary)

  const aspects = new Map(dimensions.map((area) => [area.id, area.label]))
  const questions = new Map()
  for (const [id, info] of Object.entries(mapping)) {
    const { text, when } = basis.requirements[id]
    const label = aspects.get(info.aspect)
    const search = normalize(
      [id, text, when, label, info.rule, info.releasedRule, ruleDefinitions[info.rule]?.name].join(" "),
    )
    questions.set(id, { id, text, when, label, ...info, search, refs: [] })
  }
  for (const ref of refs) {
    const { norm, clause, full, title, link, chapters } = ref
    ref.search = normalize(
      [
        norm.document,
        clause,
        full,
        title,
        uses[link.use],
        link.condition,
        link.content,
        ...chapters.flatMap((ch) => [ch, titles.get(ch)]),
      ].join(" "),
    )
    for (const id of ref.ids) questions.get(id).refs.push(ref)
  }
  return { questions, refs }
}

function matchingRef(refs, q, chapterId) {
  if (chapterId) return { match: (r) => r.chapters.includes(chapterId) }
  const key = q.includes("§") ? q.replace(/ (?:abs|nr)\. (\d+)/gu, "($1)") : q
  const qualified = key.includes(" §")
  const exact = (r) => {
    const clause = normalize(qualified ? r.norm.document + " " + r.clause : r.clause)
    return clause === key || clause.startsWith(key + "(")
  }
  return q && refs.some(exact) ? { match: exact } : { match: (r) => r.search.includes(q), free: true }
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
  const tree = outline(doc.sections)
  const titles = new Map(flatten(tree))
  const parents = new Map()
  for (const [parent, , children] of tree) for (const [id] of flatten(children)) parents.set(id, parent)
  const { questions, refs } = connections(basis, mapping, titles)
  const chapterIds = new Map(refs.flatMap((r) => r.chapters.map((id) => [normalize(id), id])))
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
  const displayed = () => [...results.querySelectorAll(".mappingRow")]
  results.onclick = (event) => {
    const row = event.target.closest("a")?.closest(".mappingRow")
    if (row) history.replaceState({ row: displayed().indexOf(row) }, "")
  }
  const previous = displayed()[history.state?.row]
  if (previous) {
    previous.closest(".mappingGroup").open = true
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

  function provision({ norm, full, link, chapters }, current) {
    const line = [full, relations[link.relationship], uses[link.use]]
    if (!current && chapters.length) line.push(chapters.join(", "))
    const entry = node("details", node("summary", line.join(" · ")))
    entry.ontoggle = () => {
      if (!entry.open || entry.childElementCount > 1) return
      for (const text of [link.condition, link.content]) if (text) entry.append(node("p", text))
      if (link.via) entry.append(node("p", "Über " + link.via.join(", ")))
      entry.append(normText({ node, basis, mapping: norm, htmlBlock }))
    }
    return entry
  }

  function detail(row, links, current) {
    const info = node("p", row.label ?? "Ohne Prüfaspekt")
    if (row.rule) {
      const rule = ruleDefinitions[row.rule]
      const a = node(rule ? "a" : "span", row.rule + (rule ? " · " + rule.name : ""))
      if (rule) a.href = "#catalog/" + row.rule
      info.append(" · ", a)
    }
    if (row.releasedRule) info.append(" · Abgenommen über " + row.releasedRule)
    if (row.partial) info.append(" · ", row.partial)
    const panel = node("div", info)
    panel.className = "mappingDetail"
    if (row.when && row.when !== "always")
      panel.append(node("p", node("strong", "Anwendbarkeit · "), row.when))

    const sources = node("div", node("strong", "Vorschrift"), ...links.map((r) => provision(r, current)))
    const pair = node("div", sources)
    pair.className = "mappingSources"
    const ids = unique(links.flatMap((r) => r.chapters)).filter((id) => id !== current)
    if (ids.length) {
      const book = node("div", node("strong", current ? "Weitere Kapitel" : "Handbuch · Suchhinweise"))
      for (const id of ids) book.append(node("p", chapter(id)))
      pair.append(book)
    }
    panel.append(pair)
    return panel
  }

  function compact(values) {
    const items = unique(values)
    return !items.length ? "–" : items[0] + (items.length > 1 ? " +" + (items.length - 1) : "")
  }

  function requirement(row, local, current) {
    const links = unique([...local, ...row.refs]).sort((a, b) => rank(a) - rank(b))
    const title = node("span", row.text)
    title.className = "mappingText"
    const { norm, clause, short } = local[0]
    if (!current && norm.path?.length) {
      const point = short === clause ? clause.slice(norm.section.length) : short
      title.prepend(node("span", point + " "))
    }
    const cells = current
      ? [node("span", compact(links.map((r) => r.full))), title]
      : [title, node("span", compact(links.flatMap((r) => r.chapters)))]
    const summary = node("summary", ...cells, node("span", states[row.status] + " " + row.status))
    const item = node("details", summary)
    item.className = "mappingRow"
    item.dataset.requirement = row.id
    item.ontoggle = () => {
      if (item.open && !summary.nextSibling) item.append(detail(row, links, current))
    }
    return item
  }

  function group(label, open) {
    const box = node("details", node("summary", label))
    box.className = "mappingGroup"
    box.open = open
    results.append(box)
    return box
  }

  function laws(entries, filtered) {
    const documents = Map.groupBy(entries, (e) => e.ref.norm.document)
    for (const name of unique(refs.map((r) => r.norm.document))) {
      const list = documents.get(name)
      if (!list) continue
      const box = group(name, filtered || results.childElementCount === 1)
      list.sort((a, b) => appendix(a.ref) - appendix(b.ref) || numeric.compare(a.ref.clause, b.ref.clause))
      for (const [section, items] of Map.groupBy(list, (e) => e.ref.norm.section)) {
        const { title } = items[0].ref
        box.append(node("h3", [section, title].filter(Boolean).join(" · ")))
        for (const { row, ref } of items) {
          if (row) box.append(requirement(row, [ref]))
          else box.append(provision(ref))
        }
      }
    }
  }

  function handbook(entries, filtered, chapterId) {
    const chapters = new Map()
    for (const { row, ref } of entries)
      for (const id of ref.chapters) {
        if (chapterId && id !== chapterId) continue
        const rows = chapters.getOrInsertComputed(id, () => new Map())
        rows.getOrInsertComputed(row, () => []).push(ref)
      }
    const ids = [...chapters.keys()].sort(numeric.compare)
    for (const [parent, keys] of Map.groupBy(ids, (id) => parents.get(id) ?? id.split(".")[0])) {
      const box = group(
        [parent, titles.get(parent)].filter(Boolean).join(" · "),
        filtered || results.childElementCount === 1,
      )
      for (const id of keys) {
        if (parent !== id) box.append(node("h3", chapter(id)))
        else if (titles.has(id)) box.firstChild.replaceChildren(chapter(id))
        for (const [row, local] of chapters.get(id)) box.append(requirement(row, local, id))
      }
    }
  }

  function selection(q, chapterId, byBook) {
    const { match, free } = matchingRef(refs, q, chapterId)
    const linked = (r) => !relation.lastChild.value || r.link.relationship === relation.lastChild.value
    const entries = []
    for (const row of questions.values()) {
      if (aspect.lastChild.value && row.aspect !== aspect.lastChild.value) continue
      if (status.lastChild.value && row.status !== status.lastChild.value) continue
      const matches = row.refs.filter((r) => linked(r) && (match(r) || (free && row.search.includes(q))))
      if (!matches.length) continue
      // Hints find their requirement, but never become independently approved obligations.
      const anchors = byBook
        ? matches.filter((r) => r.chapters.length)
        : matches.filter((r) => r.link.requirementIds)
      for (const ref of anchors.length ? anchors : row.refs.filter((r) => r.link.requirementIds))
        entries.push({ row, ref })
    }
    const notes =
      aspect.lastChild.value || status.lastChild.value
        ? []
        : refs.filter((r) => !r.ids.size && linked(r) && match(r))
    return { entries, notes }
  }

  function update() {
    const hash = route(doc.id)
    if (location.hash !== hash) history.replaceState(null, "", hash)
    for (const button of modes.children) button.setAttribute("aria-pressed", button.value === mode)
    const q = normalize(search.value)
    const chapterId = chapterIds.get(q)
    const byBook = mode === "chapter"
    const filtered = !!(q || aspect.lastChild.value || status.lastChild.value || relation.lastChild.value)
    const { entries, notes } = selection(q, chapterId, byBook)
    const total = new Set(entries.map((e) => e.row)).size
    count.textContent = [
      total + (total === 1 ? " Anforderung" : " Anforderungen"),
      basis.subject,
      basis.regime,
    ].join(" · ")
    results.replaceChildren()
    if (!byBook) for (const ref of notes) entries.push({ ref })
    if (!entries.length) {
      results.append(node("p", "Keine Zuordnungen gefunden."))
      if (notes.length) {
        const button = node("button", "Hinweise unter „Anforderung“ anzeigen")
        button.onclick = () => modes.firstChild.click()
        results.append(button)
      }
      return
    }
    results.className = byBook ? "byChapter" : ""
    const labels = byBook ? ["Vorschrift", "Anforderung"] : ["Anforderung", "Handbuch"]
    const head = node("div", ...[...labels, "Abnahme"].map((label) => node("span", label)))
    head.className = "mappingHead"
    results.append(head)
    if (byBook) handbook(entries, filtered, chapterId)
    else laws(entries, filtered)
  }
}
