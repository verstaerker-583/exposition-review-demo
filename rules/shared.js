// Expand compact text, form fields and tables for inspection.
export function expandDocument(document) {
  const label = (line) =>
    line.parts
      .filter((p) => typeof p === "string")
      .join("")
      .replace(/ +/g, " ")
      .trim()
  function block(b) {
    if (b.type === "citation" || b.type === "documentInfo" || b.type === "note") {
      const text =
        b.type === "note"
          ? [b.label, b.text].filter(Boolean).join(" ")
          : b.parts.map((part) => part.text ?? part).join("")
      return { type: "paragraph", text, ...(b.emphasis && { emphasis: b.emphasis }) }
    }
    if (b.type === "heading") return { type: "paragraph", text: b.text }
    if (b.type === "formLine") return { type: "paragraph", ...(b.role && { role: b.role }), text: label(b) }
    if (b.type === "table") {
      const { uppercaseMarks = [], ...table } = b
      function value(cell, i) {
        if (typeof cell === "boolean") return cell ? (uppercaseMarks.includes(i + 1) ? "X" : "x") : "-"
        if (cell?.type === "formLine") return label(cell) || null
        return cell
      }
      return { ...table, rows: b.rows.map((row) => row.map(value)) }
    }
    if (typeof b === "string") return { type: "paragraph", text: b }
    if (b.type === "referenceIndex" && typeof b.entries[0] === "string")
      return { ...b, entries: b.entries.map((reference) => ({ reference })) }
    if (b.type === "referenceIndex" && Array.isArray(b.entries?.[0]))
      return { ...b, entries: b.entries.map(([reference, pages]) => ({ reference, pages })) }
    return b
  }
  function expandBlocks(blocks) {
    return blocks.flatMap((b, index) => {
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
      const lines = b.lines.map((line) => ({
        type: "paragraph",
        text: line.map((part) => part.text ?? part).join(""),
        ...(line[0].emphasis && { emphasis: line[0].emphasis }),
      }))
      return b.singleParagraph ? { type: "paragraph", text: lines.map((line) => line.text).join(" ") } : lines
    })
  }
  function section(s) {
    const out = { ...s }
    if (s.blocks) {
      delete out.blocks
      out.content = s.blocks.length ? [{ blocks: expandBlocks(s.blocks) }] : []
    } else if (s.content) out.content = s.content.map((p) => ({ ...p, blocks: expandBlocks(p.blocks) }))
    if (s.children) out.children = s.children.map(section)
    return out
  }
  return { ...document, sections: document.sections.map(section) }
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
      for (const page of section.content ?? []) {
        if (page.role || page.reviewStatus) continue
        for (const block of page.blocks) {
          if (block.type !== "flowchart" || block.role || block.reviewStatus !== "sourceVerified") continue
          const { note, type, title = section.title, ...chart } = block
          const address =
            page.pdfPage == null
              ? { chartId: section.id + ":" + (page.blocks.indexOf(block) + 1) }
              : { pdfPage: page.pdfPage }
          charts.push({ section: section.id, ...address, type, title, ...chart })
        }
      }
      collect(section.children ?? [])
    }
  }
  collect(document.sections.some((s) => s.blocks) ? expandDocument(document).sections : document.sections)
  const has = (page, id) => charts.some((c) => chartKey(c) === page && c.nodes.some((n) => n.id === id))
  const connections = (document.flowchartConnections ?? []).filter(
    (e) => has(e.fromChart ?? e.fromPage, e.fromNode) && has(e.toChart ?? e.toPage, e.toNode),
  )
  return { document: document.id, charts, connections }
}

export function normalizeResponse(value) {
  const item = Array.isArray(value) && value.length === 1 ? value[0] : value
  if (!item || typeof item !== "object" || Array.isArray(item))
    throw new TypeError("Genau eine Antwort pro Auftrag erwartet")
  return item
}
const chartKey = (c) => c.chartId ?? c.pdfPage
const chartLocation = (id) => (typeof id === "number" ? " · PDF " + id : " · Block " + id.split(":").at(-1))
const blockLocation = (section, page, n, end) =>
  section + (page == null ? "" : " · PDF " + page + (end ? "–" + end : "")) + " · Block " + n
const passageId = (section, page, n, path) => [section, page, n, path].filter((v) => v != null).join(":")

function cellText(cell) {
  if (cell?.rowAxis) return cell.columnAxis + " / " + cell.rowAxis
  if (typeof cell === "string") return cell
  return [cell?.text, ...(cell?.footnotes ?? []).map((n) => n.marker + " " + n.text)]
    .filter(Boolean)
    .join(" ")
}

function passages(sections) {
  const sources = []
  for (const section of sections) {
    if (section.reviewStatus || section.role) continue
    const parents = new Map()
    for (const { pdfPage, blocks, blockNumbers } of section.content ?? []) {
      blocks.forEach((block, index) => {
        if (block.role || block.reviewStatus) return
        const number = blockNumbers?.[index] ?? index + 1
        function emit(text, path, context, marker) {
          if (!text || text.includes("[field]")) return
          const id = passageId(section.id, pdfPage, number, path)
          const location =
            blockLocation(section.id, pdfPage, number, block.pdfPageEnd) +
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
        }
        function visit(part, prefix, context) {
          if (part.role || part.reviewStatus) return
          if (part.type === "paragraph") emit(part.text, prefix || 1, context)
          if (part.type === "table") {
            const rowText = (row) => row.map(cellText).join(" | ")
            if (!pdfPage) {
              const heads = part.headerRows ?? []
              heads.forEach((h, i) => emit(rowText(h), prefix + "K" + (i + 1)))
            }
            part.rows.forEach((row, i) => {
              if (part.deletedRows?.includes(i + 1)) return
              const group = part.subheaders?.findLast((h) => h.before <= i + 1)
              if (group?.before === i + 1) emit(rowText(group.cells), prefix + "Z" + (i + 1))
              const columns = part.columns ?? part.headerRows?.flat() ?? (pdfPage && i ? part.rows[0] : [])
              const header = group?.rowGroup ? [...columns, ...group.cells] : (group?.cells ?? columns)
              const line = rowText(
                row.map((cell, j) => {
                  const span = part.rowSpans?.find(([r, c, n]) => j + 1 === c && i >= r && i < r + n - 1)
                  return span ? part.rows[span[0] - 1][j] : cell
                }),
              )
              if (/[\p{L}\d]/u.test(line)) emit(line, prefix + (i + 1), rowText(header))
            })
          }
          if (part.type === "list")
            part.items.forEach((item, i) => {
              const path = prefix + (i + 1)
              const text = typeof item === "string" ? item : item.text
              if (!prefix) parents.set([pdfPage, number, i + 1].join(), text)
              emit(text, path, context)
              item.children?.forEach((child, j) => visit(child, path + "." + (j + 1) + ".", text))
            })
        }
        visit(
          block,
          "",
          block.parentItem
            ? parents.get(block.parentItem.join())
            : block.type === "list"
              ? blocks[index - 1]?.text
              : undefined,
        )
        block.footnotes?.forEach(({ marker, text }, i) => emit(text, "note" + (i + 1), undefined, marker))
      })
    }
    sources.push(...passages(section.children ?? []))
  }
  return sources
}

// Classification alone cannot establish that a pictured item is missing.
function imagePages({ source }) {
  return (
    source?.imageReview?.flatMap((group) => group.pages ?? [group.section]) ??
    source?.unprocessedImagePages ??
    []
  )
}

// Status and verdict are protocol data used for replay and blind scoring.
// Only completed checks have a result class. Never infer one from display text.
function classify(status, task, { failure, reviewed = false } = {}) {
  if (failure) return "failed"
  if (!status) return null
  if (status === "notice") {
    if (!reviewed && (task.incomplete || task.inaccessible)) return "technical"
    return "finding"
  }
  if (status === "open") {
    if (task.rule === "C03") return "finding"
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

const emptyCounts = () => ({ finding: 0, notice: 0, clear: 0, technical: 0 })
function reviewTotals(rules) {
  return Object.fromEntries(
    rules.map((rule) => [rule, { counts: emptyCounts(), resultCounts: emptyResults() }]),
  )
}

function reviewedReport(plan, byRule, findings, details, failed) {
  const { documentId, dimension, subdimension, rules, tasks, sections } = plan
  const summarize = (selected) => coverage(sections, selected, (id) => failed.has(id))
  const counts = emptyCounts()
  for (const rule of rules) {
    const row = byRule[rule]
    row.coverage = summarize(tasks.filter((t) => t.rule === rule))
    row.findings = findings.filter((f) => f.rule === rule)
    for (const key of Object.keys(counts)) counts[key] += row.counts[key]
  }
  return summarizeResults({
    documentId,
    dimension,
    subdimension,
    rules,
    coverage: summarize(tasks),
    findings,
    byRule,
    counts,
    details,
  })
}

export {
  inventory,
  chartKey,
  chartLocation,
  blockLocation,
  passageId,
  cellText,
  passages,
  imagePages,
  classify,
  emptyResults,
  summarizeResults,
  coverage,
  emptyCounts,
  reviewTotals,
  reviewedReport,
}
