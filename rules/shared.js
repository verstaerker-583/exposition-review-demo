import { markText } from "../table-marks.js"

const formLabel = (line) =>
  line.parts
    .filter((p) => typeof p === "string")
    .join("")
    .replace(/ +/g, " ")
    .trim()

// Build the inspection index from the source positions. Expanded documents already have it.
function imageReferences(document) {
  if (document.source?.imageReview) return document.source.imageReview
  const images = []
  function scan(blocks, section) {
    for (const b of blocks) {
      if (b.type === "image") images.push({ section, kind: b.kind })
      if (b.type === "list") for (const item of b.items) if (item.children) scan(item.children, section)
      if (b.type === "definition" && b.list) scan([b.list], section)
    }
  }
  function visit(sections) {
    for (const s of sections) {
      scan(s.blocks ?? [], s.id)
      if (s.children) visit(s.children)
    }
  }
  visit(document.sections)
  return images
}

// Expand compact text, form fields and tables for inspection.
export function expandDocument(document) {
  // Normalize nested source text without expanding the surrounding cell or list item.
  function list(b) {
    return {
      ...b,
      items: b.items.map((item) => {
        if (!item.children) return item
        const { children, ...rest } = item
        const parts = children.filter((part) => part.type !== "image").map(block)
        if (parts.length) return { ...rest, children: parts }
        return rest.marker || rest.footnoteRefs ? rest : rest.text
      }),
    }
  }
  function block(b) {
    if (b.type === "list") return list(b)
    if (b.type === "flowchart" && "sourceVerified" in b) {
      const { sourceVerified, ...chart } = b
      return { ...chart, reviewStatus: sourceVerified === true ? "sourceVerified" : "pendingReview" }
    }
    if (["citation", "documentInfo", "note"].includes(b.type)) {
      const text =
        b.type === "note"
          ? [b.label, b.text].filter(Boolean).join(" ")
          : b.parts.map((part) => part.text ?? part).join("")
      return { type: "paragraph", text, ...(b.emphasis && { emphasis: b.emphasis }) }
    }
    if (b.type === "heading") return { type: "paragraph", text: b.text }
    if (b.type === "formLine")
      return { type: "paragraph", ...(b.role && { role: b.role }), text: formLabel(b) }
    if (b.type === "table") {
      // A table's semantic role is not a review exclusion.
      const { uppercaseMarks = [], role, ...table } = b
      if (role) table.tableRole = role
      function value(cell, i, r) {
        if (typeof cell === "boolean") return markText(cell, uppercaseMarks, r + 1, i + 1)
        if (cell?.type === "formLine") return formLabel(cell) || null
        if (cell?.blocks) return { ...cell, blocks: cell.blocks.map(block) }
        return cell
      }
      return { ...table, rows: b.rows.map((row, r) => row.map((cell, i) => value(cell, i, r))) }
    }
    if (typeof b === "string") return { type: "paragraph", text: b }
    if (b.type === "referenceIndex" && typeof b.entries[0] === "string")
      return { ...b, entries: b.entries.map((reference) => ({ reference })) }
    if (b.type === "referenceIndex" && Array.isArray(b.entries?.[0]))
      return { ...b, entries: b.entries.map(([reference, pages]) => ({ reference, pages })) }
    return b
  }
  // Keep independent source blocks addressable even when the printed list continues after them.
  function listBlocks(b) {
    const blocks = []
    let items
    for (const [i, item] of b.items.entries()) {
      if (!items) {
        items = []
        const part = { ...b, items }
        if (i && b.style === "ordered") part.start = (b.start ?? 1) + i
        blocks.push(part)
      }
      if (!item.separateBlocks) items.push(item)
      else {
        const { text, footnoteRefs } = item
        items.push(footnoteRefs ? { text, footnoteRefs } : text)
        blocks.push(...item.children.filter((child) => child.type !== "image"))
        items = undefined
      }
    }
    return blocks.map(block)
  }
  function expandBlocks(blocks) {
    return blocks.flatMap((b, index) => {
      if (b.type === "list" && b.items.some((item) => item.separateBlocks)) return listBlocks(b)
      if (b.type === "definition") {
        const lines = [...b.definition]
        const term = b.term + (b.suffix ?? "")
        if (b.inline) lines[0] = term + " " + lines[0]
        else lines.unshift(b.emphasis ? { type: "paragraph", text: term, emphasis: b.emphasis } : term)
        if (b.list) lines.push(b.list)
        // Keep the glossary link when an already expanded edition enters a second review.
        const paragraphs = lines.map(block)
        paragraphs[0] = {
          ...paragraphs[0],
          sourceDefinition: { term: b.term, definition: b.definition, index },
        }
        return paragraphs
      }
      if (!["address", "signature", "assignment"].includes(b.type)) return block(b)
      const fields = b.lines.flat()
      const signature = b.type === "signature" &&
        ["visible", "blank"].includes(b.mark) && {
          mark: b.mark,
          name: fields.find((p) => p.field === "name")?.text,
          role: fields.find((p) => p.field === "role")?.text,
        }
      const lines = b.lines.map((line) => ({
        ...(signature && line.some((p) => p.field === "role") && { signature }),
        type: "paragraph",
        text: line.map((part) => part.text ?? part).join(""),
        ...(line[0].emphasis && { emphasis: line[0].emphasis }),
      }))
      return b.singleParagraph ? { type: "paragraph", text: lines.map((line) => line.text).join(" ") } : lines
    })
  }
  function section(s) {
    const { contentStatus, ...sectionData } = s
    const out = {
      ...sectionData,
      ...(contentStatus && { reviewStatus: contentStatus }),
      blocks: expandBlocks((s.blocks ?? []).filter((b) => b.type !== "image")),
    }
    if (s.children) out.children = s.children.map(section)
    return out
  }
  const imageReview = imageReferences(document)
  return {
    ...document,
    ...(imageReview.length && { source: { ...document.source, imageReview } }),
    sections: document.sections.map(section),
  }
}

export function inChapter(roots, id) {
  return roots.some((root) => id === root || id.startsWith(root + "."))
}

// Only explicitly bounded checks may narrow the default whole-document search.
export function hasInaccessibleContent(document, scope) {
  function restricted(value) {
    if (typeof value === "string") return value.includes("[field]")
    if (!value || typeof value !== "object") return false
    return (
      value.type === "flowchart" ||
      (scope && value.type === "formLine") ||
      ("role" in value && value.type !== "table") ||
      "contentStatus" in value ||
      "reviewStatus" in value ||
      Object.values(value).some(restricted)
    )
  }
  const images = imageReferences(document)
  if (!scope) return images.length > 0 || restricted(document.sections)
  const { roots, imageKinds = [] } = scope
  if (!roots?.length) return true
  const ancestor = (id) => roots.some((root) => root.startsWith(id + "."))
  const selected = new Set()
  function visit(sections, within = false) {
    for (const section of sections) {
      const { id, children = [], ...content } = section
      const include = within || inChapter(roots, id)
      if (include) selected.add(id)
      if (
        (include || ancestor(id)) &&
        (restricted(content) || content.references?.internal?.some((ref) => !scope.resolved?.includes(ref)))
      )
        return true
      if (visit(children, include)) return true
    }
    return false
  }
  if (visit(document.sections) || !selected.size) return true
  return images.some(
    ({ section, kind }) =>
      !section ||
      selected.has(section) ||
      inChapter(roots, section) ||
      ancestor(section) ||
      imageKinds.includes(kind),
  )
}

function inventory(sections) {
  return sections.flatMap(({ id, children = [] }) => [id, ...inventory(children)])
}

// Graph evidence stays separate from text passages and editorial notes.
export function diagramEvidence(document) {
  const charts = []
  function collect(sections) {
    for (const section of sections) {
      if (section.role || section.reviewStatus) continue
      for (const [index, block] of (section.blocks ?? []).entries()) {
        if (
          block.type !== "flowchart" ||
          block.role ||
          !(block.sourceVerified === true || block.reviewStatus === "sourceVerified")
        )
          continue
        const { note, type, title = section.title, ...chart } = block
        charts.push({ section: section.id, chartId: section.id + ":" + (index + 1), type, title, ...chart })
      }
      collect(section.children ?? [])
    }
  }
  collect(document.sections)
  const has = (chartId, id) => charts.some((c) => c.chartId === chartId && c.nodes.some((n) => n.id === id))
  const connections = (document.flowchartConnections ?? []).filter(
    (e) => has(e.fromChart, e.fromNode) && has(e.toChart, e.toNode),
  )
  return { document: document.id, charts, connections }
}

// Keep block-local node IDs and explicit links between blocks. Never infer a missing edge.
export function diagramGraph(document, parts, connections) {
  const nodes = new Map(),
    key = (chart, id) => chart + ":" + id
  let broken = false
  for (const c of parts) {
    const ids = new Set(c.nodes.map((n) => n.id))
    for (const group of c.groups ?? []) if (group.members.some((id) => !ids.has(id))) broken = true
    for (const n of c.nodes) {
      const k = key(c.chartId, n.id)
      if (nodes.has(k)) broken = true
      nodes.set(k, {
        ...n,
        key: k,
        kind: c.kind,
        groups: (c.groups ?? []).filter((g) => g.members.includes(n.id)).map((g) => g.label),
        section: c.section,
        location: c.section + " · Block " + c.chartId.split(":").at(-1) + " · " + n.id,
        text: n.text || n.labels?.join(" / ") || c.title,
        prev: [],
        next: [],
      })
    }
  }
  function edge(a, b, label, transition) {
    const u = nodes.get(a),
      v = nodes.get(b)
    if (!u || !v) {
      broken = true
      return
    }
    if (!transition && v.incomingLabel) label = [label, v.incomingLabel].filter(Boolean).join("\n")
    u.next.push({ to: v, label, transition })
    v.prev.push(u)
  }
  for (const c of parts) for (const e of c.edges) edge(key(c.chartId, e.from), key(c.chartId, e.to), e.label)
  const included = new Set(parts.map((c) => c.chartId))
  for (const e of document.flowchartConnections ?? []) {
    const a = key(e.fromChart, e.fromNode),
      b = key(e.toChart, e.toNode)
    if (!included.has(e.fromChart) && !included.has(e.toChart)) continue
    if (!connections.includes(e) || !["sameStep", "next", "return"].includes(e.type)) broken = true
    else edge(a, b, undefined, e.type)
  }
  return { nodes: [...nodes.values()], broken }
}

// Each key identifies one verified node with its outgoing links or organizational membership.
export function diagramCitations(graph) {
  if (graph.broken) return {}
  const transitions = { sameStep: "gleicher Schritt", next: "weiter", return: "Rücksprung" }
  return Object.fromEntries(
    graph.nodes.map((n) => {
      const org = n.kind === "organization"
      const lines = [n.text, ...n.groups.map((g) => "Gruppe " + g)]
      for (const { to, label, transition } of n.next) {
        const relation = transition ? transitions[transition] : label
        lines.push((org ? "—" : "→") + (relation ? " [" + relation + "]" : "") + " " + to.key)
      }
      return [n.key, lines.join(" ")]
    }),
  )
}

// The active provider sometimes wraps a single object in an array.
export function normalizeResponse(value) {
  const item = Array.isArray(value) && value.length === 1 ? value[0] : value
  if (!item || typeof item !== "object" || Array.isArray(item))
    throw new TypeError("Genau eine Antwort pro Auftrag erwartet")
  return item
}
const blockLocation = (section, n) => section + " · Block " + n
const passageId = (section, n, path) => [section, n, path].join(":")

// Keep list items separate for language checks, join them only for row evidence.
export function cellParts(cell, markers = true) {
  if (cell?.blocks) return cell.blocks.flatMap((part) => cellParts(part, markers))
  if (cell?.type === "checkboxGroup") return cell.lines
  if (cell?.type === "list")
    return cell.items.flatMap((item, index) => {
      const marker = item.marker ?? cell.marker?.replace(/^1/, String((cell.start ?? 1) + index))
      return [
        [markers && marker, cellText(item)].filter(Boolean).join(" "),
        ...(item.children ?? []).flatMap((part) => cellParts(part, markers)),
      ]
    })
  return [cellText(cell)]
}

function cellText(cell) {
  if (cell?.type === "note") return [cell.label, cell.text].filter(Boolean).join(" ")
  if (cell?.rowAxis) return cell.columnAxis + " / " + cell.rowAxis
  if (typeof cell === "string") return cell
  if (cell?.type === "formLine") return formLabel(cell)
  if (cell?.blocks) return cellParts(cell).join(" ")
  return [cell?.text, ...(cell?.footnotes ?? []).map((n) => n.marker + " " + n.text)]
    .filter(Boolean)
    .join(" ")
}

// Keep each heading once per path, even when it occupies several header rows.
export function headerPaths(table) {
  const width = table.rows[0].length
  const paths = Array.from({ length: width }, () => [])
  const until = Array(width).fill(0)
  const heads = table.headerRows ?? (table.columns ? [table.columns] : [])
  for (const [i, row] of heads.entries()) {
    let x = 0
    for (const cell of row) {
      while (until[x] > i) x++
      const end = x + (cell?.colSpan ?? 1)
      const bottom = i + (cell?.rowSpan ?? 1)
      if (end > width || bottom > heads.length) return []
      for (; x < end; x++) {
        if (until[x] > i) return []
        until[x] = bottom
        paths[x].push(cell)
      }
    }
    if (until.some((y) => y <= i)) return []
  }
  return paths
}

export function tableRows(table) {
  const base = headerPaths(table)
  const rows = table.rows.map((row) => row.slice())
  const occupied = rows.map(() => new Set())
  for (const [r, c, n] of table.rowSpans ?? [])
    for (let i = r; i < r + n - 1; i++) {
      rows[i][c - 1] = rows[r - 1][c - 1]
      occupied[i].add(c - 1)
    }
  // Resolve each coordinate while keeping horizontal continuations empty in the quoted line.
  const values = rows.slice()
  for (const [r, c, n] of table.colSpans ?? []) {
    if (values[r - 1] === rows[r - 1]) values[r - 1] = rows[r - 1].slice()
    values[r - 1].fill(rows[r - 1][c - 1], c, c + n - 1)
  }
  const groups = [],
    byRow = Map.groupBy(table.subheaders ?? [], (h) => h.before)
  let columns = base,
    group
  return rows.map((cells, i) => {
    const headings = byRow.get(i + 1) ?? []
    for (const heading of headings)
      if (heading.rowGroup) {
        groups.length = (heading.level ?? 1) - 1
        groups.push(heading.cells)
        group = groups.flat()
        columns = base
      } else {
        columns = base.slice()
        let j = 0
        for (const cell of heading.cells) {
          while (occupied[i].has(j)) j++
          for (let k = 0; k < (cell?.colSpan ?? 1); k++, j++)
            columns[j] = cell?.rowAxis ? [cell] : [...base[j], cell]
        }
      }
    const corner = columns[0]?.at(-1)
    const rowHeaders = cells.slice(0, table.rowHeaders ?? 0).filter((c) => c != null)
    return {
      cells,
      values: values[i],
      columns,
      rowHeaders,
      group,
      headings,
      columnAxis: corner?.columnAxis,
      rowAxis: corner?.rowAxis,
    }
  })
}

function passages(sections) {
  const sources = []
  for (const section of sections) {
    if (section.reviewStatus || section.role) continue
    const blocks = section.blocks ?? []
    blocks.forEach((block, index) => {
      if (block.role || block.reviewStatus) return
      const number = index + 1
      function emit(text, path, context, marker) {
        if (!text || text.includes("[field]")) return
        const id = passageId(section.id, number, path)
        const location =
          blockLocation(section.id, number) +
          (marker
            ? " · Fußnote " + marker
            : block.type === "list"
              ? " · Punkt " + path
              : block.type === "table"
                ? " · Zeile " + path
                : "")
        sources.push({
          id,
          section: section.id,
          title: section.title,
          location,
          text,
          ...(context && !context.includes("[field]") && { context }),
        })
        // Keep the visual check local. Model requests use only the transcribed text.
        if (block.signature) Object.defineProperty(sources.at(-1), "signature", { value: block.signature })
      }
      function visit(part, prefix, context) {
        if (part.role || part.reviewStatus) return
        if (part.type === "paragraph") emit(part.text, prefix || 1, context)
        if (part.type === "table") {
          // A merged form field still occupies each blank column in the quoted row.
          const rowText = (row) =>
            row
              .map((cell) =>
                cell?.type === "formLine" && cell.colSpan
                  ? cellText(cell) + " | ".repeat(cell.colSpan - 1)
                  : cellText(cell),
              )
              .join(" | ")

          const heads = part.headerRows ?? []
          heads.forEach((h, i) => emit(rowText(h), prefix + "K" + (i + 1)))
          // Quote each heading once in source order. Repeating parents per column biases evidence ranking.
          const header = part.columns ?? heads.flat()
          let labels = header
          tableRows(part).forEach(({ cells, headings, group }, i) => {
            const last = headings.at(-1)
            if (last) labels = last.rowGroup ? [...header, ...group] : last.cells
            if (part.deletedRows?.includes(i + 1)) return
            headings.forEach((h, j) =>
              emit(rowText(h.cells), prefix + "Z" + (i + 1) + (j ? "." + (j + 1) : "")),
            )
            const line = rowText(cells)
            if (/[\p{L}\d✓✔]/u.test(line)) emit(line, prefix + (i + 1), rowText(labels))
          })
        }
        if (part.type === "list")
          part.items.forEach((item, i) => {
            const path = prefix + (i + 1)
            const text = typeof item === "string" ? item : item.text
            emit(text, path, context)
            item.children?.forEach((child, j) => visit(child, path + "." + (j + 1) + ".", text))
          })
      }
      visit(block, "", block.type === "list" ? blocks[index - 1]?.text : undefined)
      block.footnotes?.forEach(({ marker, text }, i) => emit(text, "note" + (i + 1), undefined, marker))
    })
    sources.push(...passages(section.children ?? []))
  }
  return sources
}

// Status and verdict are protocol data used for replay and blind scoring.
// Only completed checks have a result class. Never infer one from display text.
function classify(status, task, { failure } = {}) {
  if (failure) return "failed"
  if (!status) return null
  if (status === "notice") {
    if (task.incomplete || task.inaccessible) return "technical"
    return "finding"
  }
  if (status === "open") {
    if (task.rule === "resolveLinks") return "finding"
    return task.verdict ? "technical" : "failed"
  }
  if (["finding", "clear", "technical"].includes(status)) return status
  throw Error("Unbekannter Prüfstatus")
}

const emptyResults = () => ({ finding: 0, clear: 0, technical: 0, failed: 0 })
function summarizeResults(report) {
  for (const part of [report, ...Object.values(report.byRule)])
    part.findings = part.findings.map((f) => ({ ...f, resultClass: "finding" }))
  report.resultCounts = emptyResults()
  for (const rule of report.rules) {
    const counts = report.byRule[rule].resultCounts
    for (const key of Object.keys(counts)) report.resultCounts[key] += counts[key]
  }
  return report
}

// A link covers its source section. A comparison covers both source sections.
// One unresolved task keeps the section open, regardless of task order.
function coverage(sections, tasks, isOpen) {
  const states = new Map()
  for (const task of tasks) {
    const ids = task.section ? [task.section] : (task.sources?.map((s) => s.section) ?? [])
    const status = isOpen(task.id) ? "open" : "checked"
    for (const id of ids) if (states.get(id) !== "open") states.set(id, status)
  }
  const result = { checked: [], unchecked: [], open: [] }
  for (const id of sections) result[states.get(id) ?? "unchecked"].push(id)
  return result
}

export {
  inventory,
  blockLocation,
  passageId,
  cellText,
  passages,
  classify,
  emptyResults,
  summarizeResults,
  coverage,
}

export function quotedFormat(name) {
  return {
    type: "json_schema",
    json_schema: {
      name,
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["quote", "answer"],
        properties: {
          quote: { type: "string" },
          answer: { type: "string", enum: ["ja", "nein", "unklar"] },
        },
      },
    },
  }
}

// Keep transport and JSON failures distinct from the rule's evidence checks.
export function decodeReply(reply) {
  if (reply.error) return { issue: "Anfragefehler" }
  if (reply.finish !== "stop")
    return { issue: reply.finish === "length" ? "Ausgabelimit" : "Abgebrochene Antwort" }
  if (typeof reply.content !== "string") return { issue: "Antwortformat" }
  try {
    return { value: normalizeResponse(JSON.parse(reply.content)) }
  } catch (error) {
    return { issue: error instanceof SyntaxError ? "JSON-Syntax" : "Antwortformat" }
  }
}

export function quotedAnswer(task, reply, text = task.sources[0].text) {
  if (reply.taskId !== task.id) return
  const { value } = decodeReply(reply)
  if (!value || Object.keys(value).length !== 2 || typeof value.quote !== "string") return
  const { answer } = value
  if (!["ja", "nein", "unklar"].includes(answer)) return
  const quote = value.quote.trim().replace(/[.;:]$/, "")
  if ((quote && !text.includes(quote)) || (answer !== "unklar" && quote.length < 3)) return
  return { quote, answer }
}

// Spend the reserve only when it fits the entire section. Never clear a prior gap.
export function selectContext(section, limit, fullLimit = limit) {
  if (section.text.length <= fullLimit) return section
  return { ...section, text: section.text.slice(0, limit), incomplete: true }
}

const encoder = new TextEncoder()
function evidenceRecord(line) {
  return {
    line,
    size: encoder.encode(JSON.stringify(line)).length + 1,
    text: line.text.toLowerCase(),
    norm: line.text
      .match(/^\[?([A-Z]+\.A\.\d+ *\([a-z]\))/)?.[1]
      .replaceAll(" ", "")
      .toLowerCase(),
    links: line.text.match(/\b(?:[A-Z]|\d+)\.\d+(?:\.\d+)*(?:\.[a-z])?\b/g) ?? [],
  }
}

// One index per run. Rules and the read-only view share the original passage objects.
export function passageIndex(lines) {
  let byId, bySection
  const selections = new WeakMap()
  const records = new WeakMap()
  return {
    // A rule may prepend chart evidence. Reuse text analysis while keeping each ordering intact.
    evidence(selection = lines) {
      return selections.getOrInsertComputed(selection, (rows) =>
        rows.map((line) => records.getOrInsertComputed(line, evidenceRecord)),
      )
    },
    get byId() {
      return (byId ??= new Map(lines.map((line) => [line.id, line])))
    },
    get bySection() {
      return (bySection ??= Map.groupBy(lines, (line) => line.section))
    },
  }
}

// Rank explicit norm references and distinctive words across the whole manual.
// Keep adjacent context and one hop of chapter links. Never infer applicability from rank.
function rankedEvidence(entries, chapters, related, requirement, { view, sections = [] }) {
  // Keep the printed IDs. Resolve A.5 to A5 only if there is no exact chapter.
  const mapped = (id) => {
    if (sections.includes(id)) return id
    const compact = id.replace(/^([A-Z])\.(?=\d)/, "$1")
    return sections.includes(compact) ? compact : id
  }
  chapters = chapters.map(mapped)
  related = related.map(mapped)
  const query = [requirement.text, requirement.when, ...requirement.anchors].join(" ").toLowerCase()
  const words = query.match(/\b[a-z]+\.a\.\d+\b|\b\d+[a-z]\b|\p{L}{7,}/gu) ?? []
  const terms = new Set(words.map((word) => word.replace(/(?<=\p{L}{7})e[nrs]?$/u, "")))
  const norms = query.match(/\b[a-z]+\.a\.\d+\([a-z]\)/g) ?? []
  const identifiers = requirement.text.toLowerCase().match(/\b\d+[a-z]\b/g) ?? []
  const links = new Set()
  const cited = new Set()
  const specific = new Set()
  for (const { line, text, norm, links: targets } of entries) {
    if (norm && norms.includes(norm)) cited.add(line.section)
    if (identifiers.length && identifiers.some((id) => text.includes(id))) specific.add(line.section)
    if (!inChapter(chapters, line.section)) continue
    for (const target of targets)
      if (!view?.get(line.id)?.references.get(target)?.book) links.add(mapped(target))
    for (const [title] of line.text.matchAll(/\bappendix \d+\b/gi)) links.add(title.toUpperCase())
  }
  const referenced = [...links]
  const parents = new Set([...specific].map((s) => s.split(".").slice(0, -1).join(".")))
  const fallback = (requirement.fallback ?? []).map(mapped)
  const sectionScores = new Map()
  function sectionScore(section) {
    let score = inChapter(chapters, section) ? 5 : inChapter(related, section) ? 3 : 0
    if (!score && inChapter(fallback, section)) score = 1
    if (inChapter(referenced, section)) score += 2
    if (requirement.domestic?.has(section)) score += 4
    return score
  }
  const weights = entries.map((entry) => {
    const { line, text } = entry
    const bonus = requirement.search?.(entry)
    if (bonus) return bonus
    if (specific.has(line.section)) return identifiers.some((id) => text.includes(id)) ? 16 : 9
    if (parents.has(line.section)) return 12
    if (cited.has(line.section)) return 11
    let score = sectionScores.getOrInsertComputed(line.section, sectionScore)
    if (specific.size && !score) return 0
    for (const term of terms) if (text.includes(term)) score += /\d/.test(term) ? 9 : 2
    // Length alone gives long paragraphs more opportunities for incidental matches.
    return score * Math.sqrt(1000 / (500 + text.length))
  })
  function priority({ line }, i) {
    let score = weights[i]
    if (entries[i - 1]?.line.section === line.section) score = Math.max(score, weights[i - 1] * 0.6)
    if (entries[i + 1]?.line.section === line.section) score = Math.max(score, weights[i + 1] * 0.6)
    return score
  }
  return entries
    .map((entry, i) => ({ entry, score: priority(entry, i) }))
    .filter(
      ({ entry: { text }, score }) =>
        score > 0 &&
        !/^(?:\[[^\]]+\]|(?:amc\d* )?[a-z]+\.a\.\d+(?: *\([a-z0-9]+\))*)[^„“"\n]{0,20}[„“"][^“"]+[“"](?: *\([a-z]+\))?$/.test(
          text,
        ),
    )
    .sort((a, b) => b.score - a.score)
    .map(({ entry }) => entry)
}

// A complete excerpt must also cover the original structures and references.
function fullyRepresented(source, sources, view) {
  function represented(sections) {
    return sections.every(
      ({ blocks = [], children = [], references }) =>
        !references &&
        blocks.every((b) => typeof b === "string" || b.type === "paragraph") &&
        represented(children),
    )
  }
  return (
    represented(source.sections) &&
    !hasInaccessibleContent(source) &&
    !sources.some(
      ({ id, text }) =>
        view
          ?.get(id)
          ?.references.values()
          .some((ref) => !ref.target) ||
        /\b(?:siehe|vgl\.|see(?=\s+(?:section|chapter|part|table|[A-Z]?\.?\d))|refer to|anhang|anlage|appendix|auszug|excerpt)\s/i.test(
          text,
        ),
    )
  )
}

// Chapter mappings guide the search. Only complete coverage can prove absence.
export function selectEvidence(input, chapters, related, requirement, limit = 11200) {
  const { lines, source, view, index = passageIndex(lines) } = input
  const entries = index.evidence(requirement.active ?? lines)
  const selected = new Set()
  let room = limit
  // Local rules can also supply chart nodes and procedural lists outside the text index.
  const preferred = requirement.preferred
  const extra = new Map(preferred)
  if (extra.size) for (const { line } of entries) extra.delete(line.id)
  const candidates = extra.size ? [...entries, ...index.evidence([...extra.values()])] : entries
  function include({ line, size }) {
    if (size > room || selected.has(line)) return
    selected.add(line)
    room -= size
  }
  // Resolve only attachments supplied with this handbook, one hop from a selected passage.
  function includeAttachments(line) {
    for (const ref of view?.get(line.id)?.references.values() ?? []) {
      if (!ref.book || !ref.target) continue
      const linked = index.bySection.get(ref.target)
      if (linked) index.evidence(linked).forEach(include)
    }
  }
  if (preferred?.size) for (const entry of candidates) if (preferred.has(entry.line.id)) include(entry)
  const ranked = candidates.reduce((sum, e) => sum + e.size, 0) > limit
  for (const entry of ranked ? rankedEvidence(entries, chapters, related, requirement, input) : entries) {
    include(entry)
    if (ranked && entry.links.length && selected.has(entry.line)) includeAttachments(entry.line)
  }
  const sources = candidates.filter((e) => selected.has(e.line)).map((e) => e.line)
  const complete =
    sources.length > 0 &&
    !extra.size &&
    sources.length === lines.length &&
    fullyRepresented(source, sources, view)
  return { sources, complete }
}

// Only a permitted reference can cover an unstated procedure. Check explicit claims independently.
export function neededFacts({ requires }, facts = new Map()) {
  const missing = new Set()
  const reference = "permittedProcedureReference"
  const covered = (field) =>
    facts.get(reference) === true &&
    requires.some(({ anyOf }) => anyOf?.includes(reference) && anyOf.includes(field))
  const established = (name) => facts.get(name) != null && facts.get(name) !== false
  function request(name) {
    if (facts.get(name) == null) missing.add(name)
  }
  for (const need of requires) {
    if (typeof need === "string") request(need)
    else if (need.anyOf) {
      if (!need.anyOf.some(established)) need.anyOf.forEach(request)
    } else if (facts.get(need.if) === true) need.then.forEach(request)
    else if (!covered(need.if)) request(need.if)
  }
  return missing
}

// Include conditional evidence in searches. Evaluation determines applicability.
export function searchFacts(requires) {
  return neededFacts({ requires: requires.flatMap((r) => (r.then ? [r.if, ...r.then] : r)) })
}

export function mappingClause({ section, path = [] }) {
  return section + path.map((p) => "(" + p.trim().replace(/^\(|[.)]$/gu, "") + ")").join("")
}

export function reviewIds(link, policy) {
  if (!Object.hasOwn(policy.usage, link.use)) throw Error("Unknown mapping use " + link.use)
  if (link.use !== "evidence" && link.use !== "statement") return []
  if (link.via && policy.maxReferenceDepth < 1) return []
  if (link.basis && link.use !== "statement") throw Error("Supplementary link cannot require evidence")
  return link.requirementIds
}

export function provisionsFor({ mappings = [], mappingPolicy }, id, use) {
  return mappings.filter((m) =>
    m.links.some((link) => link.use === use && reviewIds(link, mappingPolicy).includes(id)),
  )
}

// A scalar limit must have one unambiguous source in the applicable handbook mapping.
export function mappedTarget(basis, id, use) {
  const anchors = provisionsFor(basis, id, use)
  const target = anchors.length === 1 && resolveMapping(basis, anchors[0])?.target
  if (!target) throw Error("Normbezug nicht eindeutig: " + id)
  return target
}

// Compare markers across editions without changing their printed form.
export function resolveMapping(regulations, mapping) {
  const doc = regulations.documents.find((d) => d.id === mapping.document)
  if (!doc) return
  const hits = []
  function visit(sections) {
    for (const section of sections) {
      if (section.id === mapping.section) hits.push(section)
      if (section.children) visit(section.children)
    }
  }
  visit(doc.sections)
  if (hits.length !== 1) return
  const section = hits[0]
  const source = regulations.sources[section.source ?? doc.source ?? doc.id]
  if (!source) return
  const marker = (s) => s.trim().replace(/^\(([^()]+)\)$|^([^()]+)[.)]$/, (_, a, b) => a ?? b)
  let target = section
  for (const part of mapping.path ?? []) {
    const points = (target.content ?? [])
      .flatMap((block) => (block.type === "form" ? block.content : [block]))
      .filter(Array.isArray)
    let matches = points.filter(([id]) => id === part)
    if (!matches.length) matches = points.filter(([id]) => marker(id) === marker(part))
    if (matches.length !== 1) return
    target = matches[0][1]
  }
  return { source, section, target }
}
