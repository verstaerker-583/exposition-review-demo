import { diagram, stopCharts } from "./charts.js"
import { flatten } from "./review.js"
import { check, sectionLabel, sourceAnchor } from "./check.js"
const view = document.querySelector("#view")
const title = document.querySelector("h1")

function node(tag, ...children) {
  const element = document.createElement(tag)
  element.append(...children)
  return element
}

function select(label, options, value, change) {
  const input = node("select")
  for (const [id, text] of options) input.add(new Option(text, id))
  input.value = value
  input.onchange = () => change(input.value)
  return node("label", label, input)
}

function table(headers, rows) {
  const container = node(
    "div",
    node(
      "table",
      node("thead", node("tr", ...headers.map((h) => node("th", h)))),
      node(
        "tbody",
        ...rows.map((row) =>
          node(
            "tr",
            ...row.map((c, i) => {
              const cell = node("td", c)
              cell.dataset.label = headers[i]
              return cell
            }),
          ),
        ),
      ),
    ),
  )
  container.className = "scroll"
  return container
}

const RESULT_LABELS = {
  finding: "Mangelverdacht",
  clear: "Unauffällig",
  technical: "Nicht prüfbar",
  failed: "Prüfung fehlgeschlagen",
}
const RULE_CAPABILITIES = {
  C01: [
    "Widersprüchliche Angaben",
    "48",
    "Widersprechen sich Werte, Fristen oder Zuordnungen für denselben Sachverhalt?",
    "Schwerpunkt sind Empfänger, Versandwege und Fristen.",
  ],
  C02: [
    "Widersprüchliche Vorgaben",
    "45",
    "Schließen sich Zuständigkeiten, Befugnisse oder Verfahrensvorgaben unter denselben Bedingungen aus?",
  ],
  C03: [
    "Fehlendes Verweisziel",
    "08",
    "Gibt es den genannten Abschnitt in dieser Fassung?",
    "Bei mehrdeutigen Formularnummern bleibt das Ziel offen.",
  ],
  C04: [
    "Unpassendes Verweisziel",
    "51",
    "Enthält der Zielabschnitt die angekündigte Information oder das benötigte Verfahren?",
    "Prüfen Sie Diagramme und mehrteilige Verweise auch bei unauffälligem Ergebnis.",
  ],
  H01: [
    "Unvollständige Angaben",
    "18",
    "Stimmt die Zahl der angekündigten Listeneinträge und Diagramme? Sind die angekündigten Tabellenfelder ausgefüllt?",
  ],
  H02: [
    "Fehlende Zahlenwerte",
    "20",
    "Fehlen erforderliche Zahlenwerte oder bleibt ein Grenzwert ohne Zuordnung?",
    "Geprüft werden kurze, ausdrücklich vollständige Fallunterscheidungen. Zuständigkeiten sind ausgenommen.",
  ],
  H03: [
    "Unterbrochene Prozesspfade",
    "23",
    "Sind alle Schritte im bestätigten Diagramm erreichbar? Fehlen Ausgänge oder bleiben Anschlüsse offen?",
    "Geprüft werden kurze Diagramme mit Schleifen, fehlendem Nein-Zweig oder vorgeschriebenem Rückweg.",
  ],
  H04: [
    "Unklare Prozessübergänge",
    "26",
    "Sind die Voraussetzungen für den nächsten Schritt auch auf alternativen Wegen erfüllt?",
    "Die lokale Prüfung umfasst kurze Genehmigungsabläufe ohne Diagramme.",
  ],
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
  if (!href) return label
  const link = node("a", label)
  link.href = href
  return link
}

function htmlBlock(b, linked = (text) => [text ?? ""]) {
  const block = (part) => htmlBlock(part, linked)
  if (typeof b === "string") return node("p", ...linked(b))
  if (b.type === "definition") {
    const term = node("dt", node("dfn", b.term), b.suffix ?? "")
    const body = node("dd")
    for (const [i, text] of b.definition.entries()) {
      if (i) body.append(" ")
      body.append(node("span", ...linked(text)))
    }
    if (b.list) body.append(block(b.list))
    return node("dl", term, body)
  }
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
    if (b.emphasis) content.style.fontWeight = "bold"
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
  if (b.type === "paragraph")
    return b.emphasis === "strong" ? node("p", node("b", ...linked(b.text))) : node("p", ...linked(b.text))
  if (b.type === "list") {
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
  if (b.type === "table") {
    const grid = node("table")
    if (b.tableRole) grid.dataset.role = b.tableRole
    if (b.caption) grid.append(node("caption", b.caption))
    function cell(c, i) {
      if (typeof c === "boolean") {
        const mark = node("abbr", c ? (b.uppercaseMarks?.includes(i + 1) ? "X" : "x") : "-")
        mark.title = c ? "Ja" : "Nein"
        return [mark]
      }
      if (c?.type === "formLine") return [block(c)]
      if (c?.text === null) return []
      return c?.blocks ? c.blocks.map(block) : linked(c?.text ?? c, c)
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
    const rows = b.rows.map((cells) =>
      node(
        "tr",
        ...cells.map((c, i) => {
          const label = b.rowHeader === i + 1 && c != null
          const values = cell(c, i)
          const term = label && ["abbreviations", "definitions"].includes(b.tableRole)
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
    const cells = rows.map((row) => Array.from(row.cells))
    for (const [r, c, n] of b.rowSpans ?? []) {
      const extra = b.subheaders?.filter((h) => h.before > r && h.before < r + n).length ?? 0
      cells[r - 1][c - 1].rowSpan = n + extra
      for (let j = r; j < r + n - 1; j++) cells[j][c - 1].remove()
    }
    for (const [r, c, n] of b.colSpans ?? []) {
      cells[r - 1][c - 1].colSpan = n
      for (let j = c; j < c + n - 1; j++) cells[r - 1][j].remove()
    }
    let body
    const headers = new Map(b.subheaders?.map((h) => [h.before, h]))
    rows.forEach((row, i) => {
      const h = headers.get(i + 1)
      if (!body || h?.rowGroup) grid.append((body = node("tbody")))
      if (h) body.append(heading(h.cells, h.rowGroup))
      body.append(row)
    })
    return grid
  }
}

const manuals = new Map()
async function loadManual(doc) {
  const response = await fetch("manual-" + doc.id + ".json", { cache: "no-cache" })
  if (!response.ok) throw Error()
  const manual = await response.json()
  const shape = (items) => items.map((s) => [s.id, s.title, shape(s.children ?? [])])
  if (
    manual.id !== doc.id ||
    manual.versionDate !== doc.date ||
    JSON.stringify(shape(manual.sections)) !== JSON.stringify(doc.outline)
  )
    throw Error()
  return manual
}
const anchor = (edition, id, block) => ["manual", edition, id, block].filter(Boolean).join("/")
function manualLink(label, id) {
  const link = node("a", label)
  link.href = "#" + id
  return link
}
function jump() {
  const key = location.hash.slice(1)
  const target = document.getElementById(key) ?? document.getElementById(key.split("/").slice(0, 3).join("/"))
  if (target) target.scrollIntoView()
}

async function manual({ root, doc, picker, findings, openFinding }) {
  const controls = node("div", picker)
  controls.className = "checkFilters"
  const status = node("p", "Handbuch wird geladen …")
  status.setAttribute("role", "status")
  delete root.dataset.manual
  root.replaceChildren(controls, status)
  if (!manuals.has(doc.id)) manuals.set(doc.id, loadManual(doc))
  const request = manuals.get(doc.id)
  let selected
  try {
    selected = await request
  } catch {
    if (manuals.get(doc.id) === request) manuals.delete(doc.id)
    if (!status.isConnected) return
    const retry = node("button", "Erneut versuchen")
    retry.onclick = () => manual({ root, doc, picker, findings, openFinding })
    status.replaceChildren("Handbuch nicht geladen. ", retry)
    return
  }
  if (!status.isConnected) return
  status.remove()
  const ids = new Set(flatten(doc.outline).map(([id]) => id))
  const address = (id, block) => anchor(doc.id, id, block)
  root.append(node("h2", selected.name + " · " + doc.date))
  function linked(text) {
    return String(text ?? "")
      .split(/(?<![\p{L}\d.])((?:[A-E]|0)(?:\.\d+)+(?:\.[a-z])?)(?![\p{L}\d]|\.\d)/gu)
      .map((part, i) => (i % 2 && ids.has(part) ? manualLink(part, address(part)) : part))
  }
  function block(b, part, noteId) {
    let count = 0
    function notes(items = []) {
      return items.map(({ marker, text }) => {
        const body = node("p", node("sup", marker), node("span", ...linked(text)))
        body.id = part.id + "/note" + ++count
        body.className = "footnote"
        body.tabIndex = -1
        return { marker, text, body }
      })
    }
    const group = notes(b.footnotes)
    const markers = [...group].sort((a, b) => b.marker.length - a.marker.length)
    function annotated(text, cell) {
      if (cell?.footnoteRefs) {
        const marker = cell.footnoteRefs[0]
        const at = text.indexOf(marker + ")")
        const link = manualLink(marker, noteId(marker))
        link.setAttribute("aria-label", "Fußnote " + marker)
        return [
          ...linked(text.slice(0, at)),
          node("sup", link),
          ...linked(text.slice(at + marker.length + 1)),
        ]
      }
      if (!text) return [""]
      const own = notes(cell?.footnotes)
      const candidates = own.length ? own : markers
      const note =
        candidates.find(
          ({ marker }) =>
            text.endsWith(marker) && (!/^\d/.test(marker) || text === marker || text.endsWith(" " + marker)),
        ) ?? own.find((n) => text.includes(n.marker))
      if (!note) return linked(text)
      const { marker, body } = note
      const at = text.lastIndexOf(marker)
      const link = manualLink(marker, body.id)
      link.title = note.text
      link.setAttribute("aria-label", "Fußnote " + marker)
      const before = text.slice(0, at).trimEnd()
      const box = before.match(/[☑☐]$/)?.[0]
      return [
        ...annotated(box ? before.slice(0, -1).trimEnd() : before),
        ...(box ? [" " + box + " "] : []),
        node("sup", link),
        ...linked(text.slice(at + marker.length)),
        ...own.map((n) => n.body),
      ]
    }
    const content = htmlBlock(b, annotated)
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
          node("li", manualLink(number + " · " + title, address(target))),
        ),
      )
      list.className = "toc"
      return list
    }
    if (b.type === "referenceIndex") return node("ul", ...b.entries.map((x) => node("li", x)))
    if (b.type === "flowchart") return diagram(b, node, noteId)
    return node("p", b.text || b.title || "Siehe Original-PDF")
  }
  const article = node("article")
  const nodes = new Map()
  function sections(items, depth) {
    for (const s of items) {
      const first = s.blocks[0]
      const heading = first?.type === "heading" ? first : null
      const title = node("h" + Math.min(depth, 6), heading?.text ?? sectionLabel(s.id, s.title))
      title.id = address(s.id)
      nodes.set(title.id, title)
      if (!heading) article.append(title)
      const noteId = (marker) => address(s.id, "note-" + marker)
      let number = 0
      for (const b of s.blocks) {
        const part = node("div")
        part.prepend(b === heading ? title : block(b, part, noteId))
        let targets = [part]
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
    const label = link.type === "return" ? "Zurück zu " : "Weiter zu "
    from
      .querySelector("figure")
      .append(manualLink(label + target.querySelector("figcaption").textContent, target.id))
  }
  for (const entry of findings) {
    const f = entry.finding
    const marked = new Set()
    for (const where of [f.location, ...f.sources.map((s) => s.location), f.target]) {
      const target = nodes.get(sourceAnchor(doc.id, where)) ?? nodes.get(address(where.split(" · ")[0]))
      if (!target || marked.has(target)) continue
      marked.add(target)
      const link = manualLink(f.rule + " · Mangelverdacht", "check")
      link.onclick = () => openFinding(entry)
      link.className = "marker"
      target.append(link)
    }
  }
  root.append(article)
  root.dataset.manual = doc.id
  jump()
}

let reviewData
async function load(name) {
  const response = await fetch(name + ".json", { cache: "no-cache" })
  if (!response.ok) throw new Error(name)
  const data = await response.json()
  if (name === "review" ? !Array.isArray(data.documents) || !data.rules : !Array.isArray(data.runs))
    throw new Error(name)
  return data
}

async function render() {
  const hash = location.hash
  const [route, ...selection] = hash.slice(1).split("/")
  const page = ["manual", "comparison", "protocol"].includes(route) ? route : "check"
  if (page === "manual" && selection[0] && view.firstChild?.dataset?.manual === selection[0]) {
    jump()
    return
  }
  stopCharts()
  title.textContent = {
    manual: "Handbuch",
    check: "Prüfen",
    comparison: "Vergleichen",
    protocol: "Prüfprotokoll",
  }[page]
  for (const link of document.querySelectorAll("nav a"))
    link.ariaCurrent = link.hash === "#" + page ? "page" : null
  view.replaceChildren("Ergebnisse werden geladen …")
  try {
    reviewData ??= Object.assign({}, ...(await Promise.all([load("review"), load("validation")])))
    if (hash !== location.hash) return
    view.replaceChildren()
    check({
      manual,
      htmlBlock,
      data: reviewData,
      view,
      node,
      select,
      table,
      labels: RESULT_LABELS,
      capabilities: RULE_CAPABILITIES,
      page,
      selection,
    })
  } catch {
    if (hash === location.hash)
      view.replaceChildren("Ergebnisse nicht geladen. Bitte laden Sie die Seite neu.")
  }
}

window.onhashchange = render
render()
