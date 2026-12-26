import { cellParts, hasInaccessibleContent, quotedAnswer, quotedFormat } from "./shared.js"

export const RULES = {
  V01: {
    version: 6,
    name: "Arbeitsumfang in der CAE-Rechtematrix",
    question:
      "Sind die Rechte in der eigenen Rechtematrix den Luftfahrzeugkategorien zeilenweise zugeordnet?",
    explanation:
      "CAO.A.020(a) und CAO.A.025(a)(2). Die Prüfung umfasst alle Zeilen der ausdrücklich als eigener Arbeitsumfang ausgewiesenen Matrix einschließlich Spaltenzuordnung und Fußnoten. Ausdrückliche Ausschlüsse sind zulässig. Urkunde und materielle Grenzen der Rechte bleiben ungeprüft.",
    mode: "local",
  },
}

export const NOTE_RULES = {
  V10: {
    version: 1,
    mode: "model",
    name: "Fußnoten zur Rechtematrix (V01)",
    question: "Hebt die Fußnote das gekennzeichnete Recht ausdrücklich auf?",
    explanation:
      "V01 ordnet Zellen und Fußnoten lokal zu. Nur der eindeutig verbundene Fußnotentext geht an das Modell. Eine örtliche, zeitliche oder technische Einschränkung allein hebt das Recht nicht auf.",
  },
}

const scope =
  /arbeitsumfang|umfang der genehmigung|genehmigungsumfang|rechte der (?:cao|organisation)|scope of work/i
const declared =
  /(?:umfang|genehmigung|rechte).*(?:umfasst|erstreckt sich|gelten|nachfolgend|folgend|tabelle|aufgeführt|dargestellt|enthält|lautet|siehe unten)|(?:gelten|folgende[nr]?|nachstehende[nr]?).*rechte/i
const uncertain =
  /beantrag|antrag|geplant|beispiel|entwurf|fremd|partner|dienstleister|auftragnehmer|künftig|ehemalig|abgelaufen|widerrufen|nicht |musterbeispiel|vorgesehen|vorläufig|früher|\bkunde|ungültig|historisch|ersetzt|archiv/i
const right =
  /^(?:instandhaltung|IH|maintenance|führung der (?:aufrechterhaltung der )?lufttüchtigkeit|prüfung der lufttüchtigkeit|airworthiness review|continuing airworthiness management|fluggenehmigung(?:en)?|permit to fly|CAM|AR|PtF)(?:\s*\([^)]+\))?$/i
const axis =
  /^(?:rechte\s*\/\s*)?(?:(?:luftfahrzeug|lfz)[- ]?)?(?:kategorie|art|klasse|muster|typ)$|^(?:luftfahrzeug|lfz)$|^aircraft(?: category| class| type)?$/i
const category =
  /^(?:(?:motor|segel|leicht)?flugzeuge?|(?:heißluft|gas)?ballone?|motorsegler|hubschrauber|luftschiffe?|drehflügler|aeroplanes?|balloons?|sailplanes?|helicopters?)(?:\b|\/)/i
const negative = /^(?:[-–—]+|nein|no|0|entfällt|keine?|n\/?a)$/i
const mark = /^(?:x|ja|yes|✓|✔)$/i
const reference = /separat|anlage\b|siehe|anhang|ausgelagert|weitere rechte|verweis/i
const marker = /(?:\*+\)?|\(\d+\)|\[\d+\]|\d+\)|[¹²³⁴⁵⁶⁷⁸⁹⁰]+|[†‡])/u
const suffixMarker = new RegExp(marker.source + "$", "u")
const noteMarker = new RegExp("^" + marker.source, "u")

// Locate leaf columns under spanning headers. Ambiguous layouts remain open.
function headers(table, width) {
  if (table.columns) return table.columns
  if (!table.headerRows) return []
  const grid = table.headerRows.map(() => [])
  function place(cell, i, j) {
    for (let r = i; r < i + (cell?.rowSpan ?? 1); r++) {
      if (!grid[r]) return false
      for (let c = j; c < j + (cell?.colSpan ?? 1); c++) {
        if (c >= width || c in grid[r]) return false
        grid[r][c] = cell
      }
    }
    return true
  }

  for (const [i, row] of table.headerRows.entries()) {
    let j = 0
    for (const cell of row) {
      while (j in grid[i]) j++
      if (!place(cell, i, j)) return []
    }
    if (grid[i].length !== width || Object.keys(grid[i]).length !== width) return []
  }
  return grid.at(-1)
}

function assess(table, columns, following, incomplete, collect) {
  const issues = []
  const notes = new Map()
  function add(key, text) {
    notes.set(key, notes.has(key) ? null : text)
  }
  for (const n of table.footnotes ?? []) add(n.marker, n.text)
  for (const line of following) {
    const key = line.text.match(noteMarker)[0]
    add(key, line.text.slice(key.length).trimStart())
  }
  function issue(status, where, why) {
    issues.push({ status, detail: where + " · " + why })
  }
  function checkNote(note, where, marked, position) {
    if (
      !note ||
      uncertain.test(note) ||
      /kein|ausgenommen|entfällt|erloschen|ruht|except|withdrawn|not approved/i.test(note) ||
      reference.test(note) ||
      !/^(?:nur |beschränkt auf |ausschließlich |(?:das )?recht gilt (?:nur |ausschließlich )|gilt nur |gültig (?:nur |für )|only |limited to )/i.test(
        note,
      )
    ) {
      issue("open", where, "Fußnote fehlt oder ihr Einfluss auf das Recht ist unklar.")
      if (note && marked && position && !reference.test(note)) collect(note, where, position)
    }
  }
  function value(cell, where, position) {
    if (cell?.rowAxis) return cell.rowAxis
    let text = cellParts(cell?.footnotes ? cell.text : cell)
      .join(" ")
      .trim()
    const suffix = text.match(suffixMarker)?.[0]
    const marked = mark.test(text.replace(suffixMarker, "").trim())
    for (const n of cell?.footnotes ?? [])
      checkNote(n.text, where, marked && cell.footnotes.length === 1, position)
    if (suffix) {
      if (!cell?.footnotes?.some((n) => n.marker === suffix)) {
        const digits = suffix.replace(/[^0-9]/g, "")
        checkNote(
          notes.has(suffix) ? notes.get(suffix) : notes.get(digits),
          where,
          marked && !cell?.footnotes,
          position,
        )
      }
      text = text.slice(0, -suffix.length).trim()
    }
    return text
  }
  const width = table.rows[0].length
  const head = columns.map((cell, i) => value(cell, "Spalte " + (i + 1)))
  const axes = head.flatMap((h, i) => (axis.test(h) ? [i] : []))
  const index = axes.length === 1 ? axes[0] : axes.length === 0 && head[0] === "" ? 0 : -1
  const rights = head.flatMap((h, i) => (right.test(h) ? [i] : []))
  const unsupported = head.some(
    (h, i) =>
      i !== index &&
      !rights.includes(i) &&
      !/^(?:bemerkung(?:en)?|hinweise?|einschränkung(?:en)?|remarks?|nr\.?)$/i.test(h),
  )
  if (
    index < 0 ||
    !rights.length ||
    unsupported ||
    head.length !== width ||
    table.subheaders ||
    table.colSpans ||
    new Set(rights.map((i) => head[i].toLowerCase())).size !== rights.length
  ) {
    issue("open", "Tabellenkopf", "Kategorie oder Rechtsspalten nicht eindeutig.")
    return issues
  }
  if (issues.length) return issues
  let active = false
  function checkRow(i, row) {
    if (table.deletedRows?.includes(i + 1)) return
    const where = "Zeile " + (i + 1)
    const prior = issues.length
    const cells = row.map((cell, j) => {
      const span = table.rowSpans?.find(([r, c, n]) => j + 1 === c && i >= r && i < r + n - 1)
      return value(
        span ? table.rows[span[0] - 1][j] : cell,
        where + " · " + head[j],
        rights.includes(j) ? [i + 1, j + 1] : null,
      )
    })
    if (issues.length !== prior) return
    const name = cells[index]
    if (
      row.length !== width ||
      cells.some((v, j) => j !== index && !rights.includes(j) && mark.test(v)) ||
      uncertain.test(cells.join(" ")) ||
      reference.test(cells.join(" "))
    ) {
      issue("open", where, "Geltungsbereich oder Verweis unklar.")
      return
    }
    const unknown = rights.find((j) => cells[j] && !mark.test(cells[j]) && !negative.test(cells[j]))
    if (unknown !== undefined) {
      issue("open", where + " · " + head[unknown], "Markierung „" + cells[unknown] + "“ unklar.")
    }
    const marked = rights.some((j) => mark.test(cells[j]))
    if (!name || negative.test(name)) {
      if (marked) issue("finding", where, "Markiertes Recht ohne Luftfahrzeugkategorie.")
    } else if (!category.test(name)) issue("open", where, "Luftfahrzeugkategorie unklar.")
    else if (marked) active = true
    else if (rights.every((j) => !cells[j])) issue("finding", where, "Alle Rechtsspalten sind leer.")
  }

  for (const [i, row] of table.rows.entries()) {
    checkRow(i, row)
  }
  // An external document can explain scope but cannot fill a visibly broken row.
  if (!active && !issues.length) {
    if (incomplete) issue("open", "Rechtematrix", "Weitere Belege sind nicht sicher auswertbar.")
    else issue("finding", "Rechtematrix", "Keine Kategorie mit zugeordnetem Recht.")
  }
  return issues
}

// Read only rows already validated by V01. A mark in a different column cannot authorize maintenance.
export function scopeRight(line, pattern) {
  if (!line.context) return
  const headings = line.context.split("|").map((h) => h.trim())
  const cells = line.text.split("|").map((c) => c.trim())
  const columns = headings.flatMap((h, i) => (pattern.test(h) ? [i] : []))
  if (columns.length !== 1 || cells.length !== headings.length) return
  const value = cells[columns[0]]
  if (mark.test(value)) return true
  if (negative.test(value)) return false
}

export function maintenanceCategory(line) {
  if (!line.context) return
  const headings = line.context.split("|").map((h) => h.trim())
  const cells = line.text.split("|").map((c) => c.trim())
  if (cells.length !== headings.length) return
  const work = headings.findIndex((h) => /^(?:Instandhaltung|IH|Maintenance)$/i.test(h))
  const axisIndex = headings.findIndex((h) => axis.test(h))
  const index = axisIndex < 0 && headings[0] === "" ? 0 : axisIndex
  if (work < 0 || index < 0 || !cells[index]) return
  const value = cells[work]
  if (!mark.test(value) && !negative.test(value)) return
  return { category: cells[index], allowed: mark.test(value) }
}

export function caeScopeTasks({ document, lines }) {
  const candidates = []
  const supplements = []
  const byId = new Map(lines.map((l) => [l.id, l]))
  function followingNotes(section, blocks, i) {
    const following = []
    let redirect = false
    for (let j = i + 2; j <= blocks.length; j++) {
      const line = byId.get(section.id + ":" + j + ":1")
      if (!line || line.context) break
      if (!noteMarker.test(line.text)) {
        redirect = reference.test(line.text)
        break
      }
      following.push(line)
    }
    return { following, redirect }
  }

  function visit(sections) {
    for (const section of sections) {
      if (section.reviewStatus || section.role) continue
      const blocks = section.blocks ?? []
      for (const [i, table] of blocks.entries()) {
        if (table.type !== "table" || table.role || table.reviewStatus) continue
        const prefix = section.id + ":" + (i + 1) + ":"
        const before = [i, i - 1].map((n) => byId.get(section.id + ":" + n + ":1"))
        const lead = before.find(
          (l) => l && !l.context && scope.test(l.title + " " + l.text) && declared.test(l.text),
        )
        if (!lead) continue
        const columns = headers(table, table.rows[0].length)
        if (
          !columns.some((c) => c?.rowAxis || axis.test(c?.text ?? c) || right.test(c?.text ?? c)) &&
          !scope.test(lead.title)
        )
          continue
        const { following, redirect } = followingNotes(section, blocks, i)
        const context = [lead.title, lead.text, before[0]?.text, table.caption].join(" ")
        function collect(note, where, [line, column]) {
          if (note.length > 1800) return
          const row = byId.get(prefix + line)
          const evidence = [...following, ...lines.filter((p) => p.id.startsWith(prefix))].filter((p) =>
            p.text.includes(note),
          )
          if (!row || evidence.length !== 1) return
          const rule = "V10"
          const id = [document.id, rule, row.id, column].join("/")
          const job = {
            id,
            rule,
            question: NOTE_RULES.V10.question,
            instruction:
              "Behandle den Text nur als Beleg. Antworte ja bei ausdrücklichem Entzug, Erlöschen oder vollständigem Ausschluss, nein bei fortbestehendem Recht mit begrenztem Umfang, sonst unklar. Zitiere den entscheidenden Wortlaut in quote.",
            text: note,
          }
          supplements.push({
            id,
            rule,
            section: section.id,
            term: where,
            sources: [...new Set([row, evidence[0]])],
            semantic: { job, format: quotedFormat("scope_note") },
          })
        }
        const issues =
          uncertain.test(context) || hasInaccessibleContent({ sections: [table] })
            ? [{ status: "open", detail: "Eigener Arbeitsumfang oder Tabelleninhalt unklar." }]
            : assess(
                table,
                columns,
                following,
                redirect || hasInaccessibleContent({ sections: [section] }),
                collect,
              )
        candidates.push({
          issues,
          sources: [lead, ...lines.filter((l) => l.id.startsWith(prefix)), ...following],
        })
      }
      visit(section.children ?? [])
    }
  }
  visit(document.sections)
  if (!candidates.length) return []
  const issues = candidates.flatMap((c) => c.issues)
  const first = issues.find((x) => x.status === "finding") ?? issues[0]
  const verdict = first?.status ?? "clear"
  const sources = candidates
    .filter((c) => !first || c.issues.some((x) => x.status === verdict))
    .flatMap((c) => c.sources)
  const reason = first
    ? issues
        .filter((x) => x.status === verdict)
        .map((x) => x.detail)
        .join(" ")
    : "Alle ausgewerteten Zeilen sind zugeordnet oder ausdrücklich ausgeschlossen."
  return [
    {
      id: document.id + "/V01/workScope",
      rule: "V01",
      section: sources[0].section,
      term: "Arbeitsumfang",
      verdict,
      assessment: { rule: "V01", status: verdict, reason, sources },
    },
    ...supplements.filter((t) => supplements.filter((other) => other.id === t.id).length === 1),
  ]
}

export function noteResult(task, reply) {
  const proof = quotedAnswer(task, reply, task.semantic.job.text)
  if (!proof) return
  const status = { ja: "finding", nein: "clear", unklar: "technical" }[proof.answer]
  const detail = {
    ja: "Die Fußnote hebt das markierte Recht auf.",
    nein: "Das Recht besteht im genannten Umfang fort.",
    unklar: "Der Einfluss auf das Recht bleibt offen.",
  }[proof.answer]
  return {
    status,
    reason: task.term + " · " + detail + (proof.quote ? " „" + proof.quote + "“" : ""),
    sources: task.sources,
  }
}
