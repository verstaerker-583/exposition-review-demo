import { markText } from "./table-marks.js"
import { diagram, stopCharts } from "./flowcharts.js"
const context = { confirmChange }
function sectionLabel(id, title, short = false) {
  if (!title || title === id) return id
  if (/^\p{L}{2,}$/u.test(id) && title.toLowerCase().includes(id.toLowerCase())) return title
  return short ? id : id + " " + title
}
const view = document.querySelector("#view")
const pageTitle = document.querySelector("h1")

function node(tag, ...children) {
  const element = document.createElement(tag)
  element.append(...children)
  return element
}

function confirmChange(question, description, action) {
  const cancel = node("button", "Abbrechen")
  cancel.autofocus = true
  cancel.className = "neutral"
  const accept = node("button", action)
  accept.value = "accept"
  const form = node("form", node("h2", question), node("p", description), cancel, accept)
  form.method = "dialog"
  const dialog = node("dialog", form)
  dialog.className = "confirm"
  form.firstChild.id = "question"
  dialog.setAttribute("aria-labelledby", "question")
  form.querySelector("p").id = "consequences"
  dialog.setAttribute("aria-describedby", "consequences")
  document.body.append(dialog)
  return new Promise((resolve) => {
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue === "accept")
    }
    dialog.showModal()
  })
}

function select(label, options, value, change) {
  const input = node("select")
  for (const [id, text] of options) input.add(new Option(text, id))
  input.value = value
  input.onchange = () => change(input.value)
  return node("label", label, input)
}

function table(headers, rows, current) {
  const grid = node("table")
  grid
    .createTHead()
    .insertRow()
    .append(...headers.map((title) => node("th", title)))
  let body
  const column = current ? headers.indexOf(current) : -1
  if (column >= 0) grid.rows[0].cells[column].className = "selectedEdition"
  for (const values of rows) {
    if (!Array.isArray(values)) {
      if (!body || body.querySelector("td")) body = grid.createTBody()
      const heading = node("th", values)
      heading.colSpan = headers.length
      heading.scope = "rowgroup"
      body.insertRow().append(heading)
      continue
    }
    body ??= grid.createTBody()
    const row = body.insertRow()
    values.forEach((value, i) => {
      const cell = row.insertCell()
      cell.append(value)
      if (current) cell.dataset.label = headers[i]
      if (i === column) cell.className = "selectedEdition"
    })
  }
  const container = node("div", grid)
  container.className = "scroll"
  return container
}

function hyperlink(label, href) {
  return Object.assign(node("a", label), { href })
}
const manualLink = (label, id) => hyperlink(label, "#" + id)

function originalLink(label, source, page) {
  if (typeof source !== "string" || !/^https?:\/\//i.test(source)) return label
  const link = hyperlink(label, page == null ? source : source.split("#")[0] + "#page=" + page)
  link.rel = "noreferrer"
  link.setAttribute("aria-label", link.textContent + " – Original öffnen")
  if (page != null) link.target = "_blank"
  return link
}

function contactPart(part) {
  if (typeof part === "string") return part
  const { field, text } = part
  const label = part.emphasis === "strong" ? node("b", text) : text
  let href
  if (field === "telephone" && /^\+?[\d ()-]+$/.test(text)) href = "tel:" + text.replace(/[ ()-]/g, "")
  if (field === "email" && /^[^\s@?#]+@[^\s@?#]+$/.test(text)) href = "mailto:" + text
  if (field === "url" && /^(https?:\/\/|www\.)/i.test(text))
    href = /^www\./i.test(text) ? "https://" + text : text
  return href ? hyperlink(label, href) : label
}

function inlineContent(item, linked = (text) => [text]) {
  const { url, revision } = item?.form ?? {}
  const content = url?.startsWith("https://")
    ? [hyperlink(item.text, url)]
    : linked(item?.text ?? item, item?.type === "paragraph" ? undefined : item)
  if (revision) content.push(" · ", revision)
  return content
}

function htmlImage(b, source) {
  const labels = {
    facilityPlan: "Gebäudeplan",
    approvalRecord: "Freigabevermerk",
    sampleForm: "Musterformular",
    workedExample: "Ausfüllbeispiel",
  }
  const ref = node("p", (labels[b.kind] ?? "Abbildung") + " im Original · S. ")
  ref.className = "imageReference"
  for (const [i, page] of b.sourcePages.entries()) {
    if (i) ref.append(", ")
    ref.append(originalLink(String(page), source, page))
  }
  return ref
}

function htmlDefinition(b, linked, block) {
  const term = node("dt", node("dfn", b.term), b.suffix ?? "")
  const body = node("dd")
  for (const [i, text] of b.definition.entries()) {
    if (i) body.append(" ")
    body.append(node("span", ...linked(text)))
  }
  if (b.list) body.append(block(b.list))
  return node("dl", term, body)
}

function htmlBlock(b, linked = (text) => [text ?? ""], source) {
  const block = (part) => htmlBlock(part, linked, source)
  if (b.type === "image") return htmlImage(b, source)
  if (typeof b === "string") return node("p", ...linked(b))
  if (b.type === "definition") return htmlDefinition(b, linked, block)
  if (b.type === "note") {
    const note = node("p", node("strong", b.label))
    note.className = b.kind
    if (b.text) note.append(" ", ...linked(b.text))
    return note
  }
  if (["citation", "documentInfo", "signature", "assignment"].includes(b.type)) {
    const paragraph = (parts) =>
      node(
        "p",
        ...parts.map((part) => {
          if (typeof part === "string") return part
          const value = node(part.field === "title" ? "cite" : "span", part.text)
          value.dataset.field = part.field
          return value
        }),
      )
    const content = b.lines ? node("div", ...b.lines.map(paragraph)) : paragraph(b.parts)
    content.className = b.type
    if (b.emphasis) content.classList.add("emphasis")
    return content
  }
  if (b.type === "address")
    return node("address", ...b.lines.map((line) => node("div", ...line.map(contactPart))))
  if (b.type === "checkboxGroup") return node("div", ...b.lines.map((line) => node("div", ...linked(line))))
  if (b.type === "formLine")
    return node(
      "p",
      ...b.parts.flatMap((part) => {
        if (typeof part === "string") return linked(part)
        const field = node("span")
        field.className = "formField"
        field.setAttribute("role", "img")
        field.setAttribute("aria-label", "Formularfeld")
        return field
      }),
    )
  if (b.type === "paragraph") {
    const content = inlineContent(b, linked)
    return b.emphasis === "strong" ? node("p", node("b", ...content)) : node("p", ...content)
  }
  if (b.type === "list") return htmlList(b, linked, block)
  if (b.type === "table") return htmlTable(b, linked, block)
}

function htmlList(b, linked, block) {
  const list = node(b.style === "ordered" ? "ol" : "ul")
  if (b.start) list.start = b.start
  for (const [i, item] of b.items.entries()) {
    const li = node(
      "li",
      ...linked(item.text ?? item, item.footnoteRefs ? item : undefined),
      ...(item.children ?? []).map(block),
    )
    const marker = item.marker ?? b.marker?.replace(/^1/, String((b.start ?? 1) + i))
    if (marker) li.dataset.marker = marker === "o" ? "○" : marker === "·" ? "•" : marker
    if (item.marker && /^\d/.test(item.marker)) li.value = parseInt(item.marker, 10)
    list.append(li)
  }
  return list
}

function htmlTable(b, linked, block) {
  const grid = node("table")
  if (b.role) grid.dataset.role = b.role
  if (b.caption) grid.append(node("caption", b.caption))
  function cell(c, i, r) {
    if (typeof c === "boolean") {
      const mark = node("span", markText(c, b.uppercaseMarks, r + 1, i + 1))
      mark.setAttribute("role", "img")
      mark.setAttribute("aria-label", c ? "Ja" : "Nein")
      return [mark]
    }
    if (c?.type === "formLine") return [block(c)]
    if (c?.text === null) return []
    return c?.blocks ? c.blocks.map(block) : inlineContent(c, linked)
  }
  function heading(cells, group = false) {
    return node(
      "tr",
      ...cells.map((c, i) => {
        const label = c?.rowAxis ? [c.columnAxis, node("br"), c.rowAxis] : cell(c, i)
        const th = node(c == null || c?.text === null || c?.rowAxis || (group && i) ? "td" : "th", ...label)
        if (th.tagName === "TH") th.scope = group ? "rowgroup" : c?.colSpan ? "colgroup" : "col"
        if (c?.colSpan) th.colSpan = c.colSpan
        if (c?.rowSpan) th.rowSpan = c.rowSpan
        return th
      }),
    )
  }
  const heads = b.headerRows ?? (b.columns ? [b.columns] : [])
  if (heads.length) grid.append(node("thead", ...heads.map((h) => heading(h))))
  const rows = b.rows.map((cells, r) =>
    node(
      "tr",
      ...cells.map((c, i) => {
        const label = i < (b.rowHeaders ?? 0) && c != null
        const values = cell(c, i, r)
        const term = label && ["abbreviations", "definitions"].includes(b.role)
        const td = node(label ? "th" : "td", ...(term ? [node("dfn", ...values)] : values))
        if (label) td.scope = "row"
        return td
      }),
    ),
  )
  for (const n of b.deletedRows ?? [])
    for (const td of rows[n - 1].cells) {
      if (td.textContent) td.replaceChildren(node("del", ...td.childNodes))
    }
  applySpans(b, rows)
  let body
  const headers = Map.groupBy(b.subheaders ?? [], (h) => h.before)
  rows.forEach((row, i) => {
    const group = headers.get(i + 1) ?? []
    if (!body || group.some((h) => h.rowGroup)) grid.append((body = node("tbody")))
    for (const h of group) body.append(heading(h.cells, h.rowGroup))
    body.append(row)
  })
  return grid
}

function applySpans(b, rows) {
  const cells = rows.map((row) => [...row.cells])
  for (const [r, c, n] of b.rowSpans ?? []) {
    const extra = b.subheaders?.filter((h) => h.before > r && h.before < r + n).length ?? 0
    cells[r - 1][c - 1].rowSpan = n + extra
    for (let j = r; j < r + n - 1; j++) cells[j][c - 1].remove()
  }
  for (const [r, c, n] of b.colSpans ?? []) {
    cells[r - 1][c - 1].colSpan = n
    for (let j = c; j < c + n - 1; j++) cells[r - 1][j].remove()
  }
}

const manuals = new Map()
let catalog
async function loadCatalog() {
  if (catalog == null) {
    const files = await load(prefix + "manuals.json")
    catalog ??= files
  }
}
function compareManuals(a, b) {
  return (catalog[a].group ?? a).localeCompare(catalog[b].group ?? b, "de")
}
function canReview(id) {
  return !!versions.basis && Object.hasOwn(catalog, id) && catalog[id].basis === versions.basis
}
function reviewEdition(requested) {
  return requested || context.edition || Object.keys(catalog).find(canReview)
}
async function load(url) {
  const response = await fetch(url, { cache: "no-cache", credentials: "omit", referrerPolicy: "no-referrer" })
  if (!response.ok) throw Error("HTTP " + response.status)
  return response.json()
}
const manualAnchor = (edition, id, block) => ["manual", edition, id, block].filter(Boolean).join("/")
function jump() {
  const key = decodeURI(location.hash.slice(1))
  const target = document.getElementById(key) ?? document.getElementById(key.split("/", 3).join("/"))
  if (!target) return
  if (key.startsWith("catalog/")) {
    const group = target.closest("details")
    if (group) group.open = true
    target.setAttribute("aria-current", "location")
    target.scrollIntoView({ block: "center" })
    return
  }
  target.scrollIntoView()
}

async function loadManual(id) {
  if (manuals.has(id)) return manuals.get(id)
  const entry = catalog[id]
  const url = new URL(typeof entry === "string" ? entry : entry.url, new URL(prefix, document.baseURI))
  if (!["http:", "https:"].includes(url.protocol)) throw Error()
  const doc = await load(url)
  if (doc.id !== id || !Array.isArray(doc.sections)) throw Error()
  manuals.set(id, doc)
  return doc
}

async function manual(requested) {
  const root = node("div")
  root.className = "checks manual"
  const status = node("p", "Handbuch wird geladen …")
  status.setAttribute("role", "status")
  view.replaceChildren(root)
  root.append(status)
  let selected
  try {
    await loadCatalog()
    const editions = Object.keys(catalog)
    if (!status.isConnected) return
    const id = requested || context.edition || editions[0]
    const picker = select(
      "Fassung",
      editions.sort(compareManuals).map((key) => [key, key]),
      id,
      (key) => {
        location.hash = "manual/" + key
      },
    )
    const controls = node("div", picker)
    controls.className = "checkFilters"
    root.prepend(controls)
    if (!editions.includes(id)) {
      status.textContent = "Handbuchfassung nicht verfügbar."
      return
    }
    selected = await loadManual(id)
  } catch {
    if (!status.isConnected) return
    const retry = node("button", "Erneut versuchen")
    retry.onclick = () => manual(requested)
    status.replaceChildren("Handbuch konnte nicht geladen werden. ", retry)
    return
  }
  if (!status.isConnected) return
  status.remove()
  context.edition = selected.id
  const address = (id, blockNumber) => manualAnchor(selected.id, id, blockNumber)
  const label = [selected.name || selected.id, selected.versionDate].filter(Boolean).join(" · ")
  const source = selected.source?.url
  root.append(node("h2", originalLink(label, source)))
  function identifiers(items) {
    return items.flatMap((s) => [s.id, ...identifiers(s.children ?? [])])
  }
  const ids = identifiers(selected.sections)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((id) => {
      // Short and ordinary words are ambiguous without an explicit cross-reference.
      const cue = id.length === 1 || (/^\p{L}+$/u.test(id) && !/^\p{Lu}+$/u.test(id))
      return (
        (cue
          ? "(?<=\\b(?:Kapitel|Abschnitt|Teil|Anlage|Anhang|siehe|Chapter|Section|Part|Annex|Appendix|see)\\s)"
          : "") + RegExp.escape(id)
      )
    })
  const reference = !ids.length
    ? undefined
    : new RegExp("(?<![\\p{L}\\p{N}_.])(" + ids.join("|") + ")(?![\\p{L}\\p{N}_]|\\.[\\p{L}\\p{N}])", "gu")
  function linked(text) {
    return String(text ?? "")
      .split(reference)
      .map((part, i) => (i % 2 ? manualLink(part, address(part)) : part))
  }
  function block(b, part, noteId, blockId, heading) {
    let count = 0
    function notes(items = []) {
      return items.map(({ marker, text, anchor }) => {
        const body = node("p", node("sup", marker), node("span", ...linked(text)))
        body.id = blockId + "/note" + ++count
        body.className = "footnote"
        body.tabIndex = -1
        return { marker, text, body, anchor }
      })
    }
    const group = notes(b.footnotes)
    const markers = group.toSorted((a, right) => right.marker.length - a.marker.length)
    function referenceMark(marker, id, title) {
      const link = manualLink(marker, id)
      link.setAttribute("aria-label", "Fußnote " + marker)
      if (title) link.title = title
      return node("sup", link)
    }
    function annotated(text, cell) {
      if (!text) return [""]
      if (cell?.footnoteRefs) {
        return text.split(/(\d+\))/u).flatMap((token, i) => {
          const marker = token.slice(0, -1)
          return i % 2 && cell.footnoteRefs.includes(marker)
            ? referenceMark(marker, noteId(marker))
            : linked(token)
        })
      }
      const own = notes(cell?.footnotes)
      const candidates = own.length ? own : markers
      const note =
        candidates.find(({ marker, anchor }) =>
          anchor
            ? text.includes(anchor)
            : text.endsWith(marker) &&
              (!/^\d/.test(marker) || text === marker || text.endsWith(" " + marker)),
        ) ?? own.find((n) => text.includes(n.marker))
      if (!note) return heading ? [text] : linked(text)
      const { marker, body, anchor = marker } = note
      const at = text.lastIndexOf(anchor)
      const before = text.slice(0, at).trimEnd()
      const box = before.match(/[☑☐]$/)?.[0]
      return [
        ...annotated(box ? before.slice(0, -1).trimEnd() : before),
        ...(box ? [" " + box + " "] : []),
        referenceMark(marker, body.id, note.text),
        ...(heading ? [text.slice(at + anchor.length)] : linked(text.slice(at + anchor.length))),
        ...own.map((n) => n.body),
      ]
    }
    if (heading) heading.replaceChildren(...annotated(b.text))
    const content = heading ?? htmlBlock(b, annotated, source)
    if (content) {
      if (b.footnoteList)
        Array.from(content.children).forEach((item, i) => {
          item.id = noteId(b.items[i].marker ? parseInt(b.items[i].marker, 10) : (b.start ?? 1) + i)
        })
      if (b.footnoteMarker) content.id = noteId(b.footnoteMarker)
      part.append(...group.map((n) => n.body))
      return content
    }
    if (b.type === "tableOfContents") {
      const list = node(
        "ul",
        ...b.entries.map(({ number, title, target }) =>
          node("li", manualLink([number, title].filter(Boolean).join(" · "), address(target))),
        ),
      )
      list.className = "toc"
      return list
    }
    if (b.type === "referenceIndex") return node("ul", ...b.entries.map((x) => node("li", x)))
    if (b.type === "flowchart") return diagram(b, node, noteId)
    return node("p", b.text || b.title || "Siehe Original")
  }
  const article = node("article")
  const nodes = new Map()
  function sections(items, depth) {
    for (const s of items) {
      const first = s.blocks?.[0]
      const heading = first?.type === "heading" ? first : null
      const text = heading?.text ?? sectionLabel(s.id, s.title)
      const title = node("h" + Math.min(depth, 6), ...inlineContent({ text, form: s.form }))
      title.id = address(s.id)
      nodes.set(title.id, title)
      if (!heading) article.append(title)
      const noteId = (marker) => address(s.id, "note-" + marker)
      let number = 0
      for (const b of s.blocks ?? []) {
        const part = node("div")
        part.prepend(block(b, part, noteId, address(s.id, number + 1), b === heading ? title : null))
        let targets = b.type === "image" ? [] : [part]
        if (["address", "signature", "assignment"].includes(b.type) && !b.singleParagraph)
          targets = part.firstChild.children
        if (b.type === "definition") {
          const [term, body] = part.firstChild.children
          targets = [term, ...Array.from(body.children).slice(b.inline ? 1 : 0)]
        }
        for (const target of targets) {
          target.id = address(s.id, ++number)
          nodes.set(target.id, target)
        }
        article.append(part)
      }
      sections(s.children ?? [], depth + 1)
    }
  }
  sections(selected.sections, 2)
  for (const link of selected.flowchartConnections ?? []) {
    const from = nodes.get(address(...link.fromChart.split(":")))
    const target = nodes.get(address(...link.toChart.split(":")))
    const direction = link.type === "return" ? "Zurück zu " : "Weiter zu "
    from
      .querySelector("figure")
      .append(
        manualLink(
          direction + (target.querySelector("figcaption")?.textContent ?? link.toChart.split(":")[0]),
          target.id,
        ),
      )
  }
  root.append(article)
  root.dataset.manual = selected.id
  jump()
  if (!canReview(selected.id)) return
  try {
    const [{ markFindings }, data] = await results(selected.id)
    if (article.isConnected) markFindings(selected, nodes, data, node)
  } catch {
    // The manual remains usable without results.
  }
}

let tools, saved, versions, storageKey, prefix, refreshMapping
function reviewTools() {
  return (tools ??= Promise.all([
    import("./review-ui.js"),
    prefix ? null : load("spelling-variants.json"),
    prefix ? null : load("abbreviation-exceptions.json"),
  ])
    .then(async ([ui, words, phrases]) => {
      const { regulations } = await ui.loadInputs(versions, (file) => load(prefix + file))
      context.requirements = regulations.requirements
      const lists = prefix ? {} : ui.loadLanguageLists(words, phrases, versions.terminology)
      ui.initializeRules(versions.released, versions.mapping)
      window.addEventListener("storage", ({ key, storageArea }) => {
        if (storageArea !== localStorage || (key !== null && key !== ui.ruleKey())) return
        ui.initializeRules(versions.released, versions.mapping)
        refreshMapping?.()
      })
      return { ui, lists, regulations }
    })
    .catch((error) => {
      tools = undefined
      throw error
    }))
}

const reviews = new Map()
async function results(requested, compare = false) {
  const { ui } = await reviewTools()
  if (saved == null) {
    const stored = await load("model-results.json").catch(() => null)
    saved ??= stored
  }
  const editions = Object.keys(catalog).filter(canReview)
  const latest = editions[0]
  const selected = [requested, context.edition, latest].find((id) => editions.includes(id))
  editions.sort(compareManuals)
  const documents = await Promise.all(
    (compare ? editions : [selected]).map(async (id) => {
      const source = saved?.documents.find((d) => d.id === id) ?? { id, records: [] }
      if (reviews.has(id)) return reviews.get(id)
      const doc = ui.planDocument(await loadManual(id))
      const review = await ui.loadReview(doc, source, versions.bases ?? {})
      if (saved) reviews.set(id, review)
      return review
    }),
  )
  return [ui, { documents, editions, latest }]
}

async function referenceView(page, edition, query, hash) {
  context.edition = edition
  if (page === "mapping") {
    const editions = Object.keys(catalog).filter(canReview)
    const [{ compliance }, { ui, regulations }, review] = await Promise.all([
      import("./compliance.js"),
      reviewTools(),
      context.national
        ? null
        : results(edition).then(
            ([, data]) => data.documents[0],
            () => null,
          ),
    ])
    if (hash !== location.hash) return
    const resultFor = () => review && ui.mappingResults(review)
    const refreshResults = compliance({
      basis: context.national ? null : regulations,
      mapping: versions.mapping,
      resultFor: resultFor(),
      edition,
      editions: editions.sort(compareManuals),
      query,
      view,
      node,
      select,
      htmlBlock,
    })
    if (review) refreshMapping = () => refreshResults(resultFor())
    return
  }

  const { ui, lists } = await reviewTools()
  if (hash !== location.hash) return
  ui.catalog({ context, view, node, table, lists })
  jump()
}

async function render() {
  refreshMapping = undefined
  const hash = location.hash
  const [path, query] = hash.slice(1).split("?")
  const [route, ...selection] = path.split("/")
  const page = ["manual", "comparison", "protocol", "mapping", "catalog"].includes(route) ? route : "check"
  if (page === "manual" && selection[0] && view.firstChild?.dataset?.manual === selection[0]) {
    jump()
    return
  }
  stopCharts()
  const previous = document.querySelector("nav a[aria-current]")
  pageTitle.textContent = {
    manual: "Handbuch",
    mapping: "Mapping",
    catalog: "Regelkatalog",
    check: "Prüfen",
    comparison: "Vergleichen",
    protocol: "Prüfprotokoll",
  }[page]
  for (const link of document.querySelectorAll("nav a"))
    link.ariaCurrent = link.hash === "#" + page ? "page" : null
  document.title = pageTitle.textContent + " · Exposition Review"
  if (previous && previous.hash !== "#" + page) pageTitle.focus({ preventScroll: true })
  if (page === "manual") return manual(selection[0])
  view.replaceChildren("Ansicht wird geladen …")
  try {
    await loadCatalog()
    if (hash !== location.hash) return
    const requested = reviewEdition(page !== "catalog" && selection[0])
    if (!canReview(requested)) {
      view.replaceChildren(
        node("p", "Für diese Handbuchfassung ist keine Prüfung verfügbar."),
        manualLink("Handbuch öffnen", manualAnchor(requested)),
      )
      return
    }
    context.national = catalog[requested].authority === "LBA"
    if (["mapping", "catalog"].includes(page)) return await referenceView(page, requested, query, hash)
    const [{ check }, data] = await results(requested, page === "comparison")
    if (hash !== location.hash) return
    view.replaceChildren()
    check({
      allResults: async () => {
        const [, all] = await results(null, true)
        if (!saved) throw Error()
        return all
      },
      replace(input) {
        saved = input
        sessionStorage.removeItem(storageKey)
        sessionStorage.setItem(storageKey, JSON.stringify(input))
      },
      context,
      sectionLabel,
      htmlBlock,
      data,
      view,
      node,
      select,
      table,
      page,
      selection,
      query,
    })
  } catch {
    if (hash === location.hash) view.replaceChildren("Ansicht konnte nicht geladen werden.")
  }
}

export function start(metadata) {
  const keys = [metadata.basis, ...Object.keys(metadata.profiles ?? {})].filter(Boolean)
  const basis = new URL(location.href).searchParams.get("basis") ?? keys[0]
  prefix = basis === "CAE" ? "" : basis + "/"
  versions = basis === metadata.basis ? metadata : metadata.profiles?.[basis]
  if (
    !keys.includes(basis) ||
    versions?.basis !== basis ||
    (prefix && !["CAME-EASA", "CAME-DEMAR"].includes(basis))
  )
    throw Error("Unbekannte Prüfgrundlage")
  if (keys.length > 1)
    pageTitle.after(
      select(
        "Prüfgrundlage",
        keys.map((key) => [key, key]),
        basis,
        (key) => {
          const url = new URL("index.html", document.baseURI)
          url.searchParams.set("basis", key)
          if (location.hash.startsWith("#mapping")) url.hash = "mapping"
          location.assign(url)
        },
      ),
    )
  storageKey = "exposition-review." + (prefix ? basis + "." : "") + "protocol"
  try {
    saved = JSON.parse(sessionStorage.getItem(storageKey))
  } catch {
    // Browser storage is optional.
  }
  if (prefix) saved ??= { documents: [] }
  window.onhashchange = render
  render()
}
