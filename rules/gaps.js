import { blockLocation, passageId, cellText } from "./shared.js"

export const RULES = {
  checkAnnouncements: {
    code: "KHL-TA",
    title: "Vollständigkeit angekündigter Inhalte",
    version: 1,
    mode: "local",
    explanation: "Der erwartete Umfang muss aus dem Handbuch hervorgehen. „N/Z“ zählt als Eintrag.",
    question: "Sind die angekündigten Inhalte vollständig?",
  },
  checkThresholds: {
    code: "KHL-S5",
    title: "Zahlen und Grenzwerte",
    version: 2,
    mode: "mixed",
    explanation:
      "Die Prüfung erfasst kurze, ausdrücklich vollständige Fallunterscheidungen. Zuständigkeiten sind ausgenommen.",
    question: "Sind alle erforderlichen Zahlen- und Grenzwerte angegeben und eindeutig zugeordnet?",
  },
}

const continuation = (block) => /\bFortsetzung\b/i.test(block.title)

function ambiguousDiagrams(connections, units) {
  const seen = new Set()
  for (const [i, { block, chartId }] of units.entries()) {
    const content = [block.nodes, block.edges ?? []].map((parts) =>
      parts.map((p) => JSON.stringify(p)).sort(),
    )
    const key = JSON.stringify(content)
    if (seen.has(key)) return true
    seen.add(key)
    if (!continuation(block)) continue
    if (
      !i ||
      !connections.some(
        (link) =>
          (link.type === "sameStep" || link.type === "next") &&
          link.fromChart === units[i - 1].chartId &&
          link.toChart === chartId,
      )
    )
      return true
  }
  return false
}

const NUMBER_WORDS = "null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf".split(" ")
const cite = (section, location, quote) => ({ section, location, quote })

const localVerdict = (status) => (["finding", "clear"].includes(status) ? status : "open")
const assessment = (status, reason, refs = []) => ({ status, reason, refs })
const unreadableUnit = assessment(
  "technical",
  "Die angekündigte Einheit enthält nicht auswertbare oder ungeprüfte Inhalte.",
)
const unreadable = (value) => /"role":|"reviewStatus":|\[field\]/.test(JSON.stringify(value))

function announcedColumns(text, table) {
  if (
    table?.type !== "table" ||
    !table.columns?.length ||
    !table.rows.length ||
    /sofern|gegebenenfalls|falls zutreffend|ggf\./i.test(text)
  )
    return []
  const words = new Set(text.toLowerCase().split(/[^\p{L}\d]+/u))
  const fields = []
  for (const [j, name] of table.columns.entries()) {
    if (!j || typeof name !== "string" || name.length < 3) continue
    const key = name.toLowerCase()
    if (words.has(key) || words.has(key + "en") || words.has(key + "n")) fields.push(j)
  }
  return fields
}

function checkTable(s, text, rest, images) {
  const next = rest[0]?.block
  const i = next?.type === "paragraph" && !/Tabelle|:$/.test(next.text) ? 1 : 0
  const cell = rest[i]
  const fields = announcedColumns(text, cell?.block)
  if (!fields.length) return
  const { columns, rows } = cell.block
  if (new Set(columns).size !== columns.length)
    return assessment("notice", "Die Spalten sind nicht eindeutig bezeichnet.")
  if (cell.unsafe || rest[0].unsafe || images || unreadable(rows))
    return assessment("technical", "Die Tabelle enthält nicht auswertbare Felder oder Bildteile.")
  const complete = /\b(?:je|jede\w*|alle\w*)\b/i.test(text) && rest.length === i + 1 && !s.children?.length
  return checkRows(s.id, cell, fields, complete)
}

function checkRows(section, { block: { columns, rows }, location }, fields, complete) {
  const blanks = [],
    uncertain = []
  for (const [k, row] of rows.entries()) {
    if (
      row.length !== columns.length ||
      row.some((x) => x != null && typeof x !== "string") ||
      !row[0]?.trim()
    ) {
      uncertain.push(k)
      continue
    }
    for (const j of fields) {
      const value = row[j]?.trim()
      if (!value) blanks.push(k)
      else if (/^(?:[-–—]|N\.?N\.?|\?)$/i.test(value)) uncertain.push(k)
    }
  }
  const names = fields.map((j) => columns[j]).join(", ")
  const refs = []
  for (const k of new Set([...blanks, ...uncertain]))
    refs.push(cite(section, location + " · Zeile " + (k + 1), rows[k].map(cellText).join(" | ")))
  refs.push(cite(section, location, columns.join(" | ")))
  if (uncertain.length || (blanks.length && !complete))
    return assessment(
      "notice",
      "Zuordnung oder Ausnahme für " + names + " in den markierten Zeilen klären.",
      refs,
    )
  if (blanks.length)
    return assessment(
      "finding",
      "Für jede Zeile angekündigt, aber nicht durchgehend ausgefüllt: " + names + ".",
      refs,
    )
  return assessment("clear", "In allen " + rows.length + " Zeilen ist „" + names + "“ ausgefüllt.", refs)
}

function checkCount(s, rest, expected, diagram, connections) {
  const next = rest[0]?.block
  const units = diagram ? rest.filter((c) => c.block.type === "flowchart") : rest.slice(0, 1)
  if (diagram ? units.some((c) => !c.block.nodes?.length) : unreadable(next)) return unreadableUnit
  const items = diagram
    ? units.map((c) => c.block.title ?? s.title)
    : next.items.map((x) => (typeof x === "string" ? x : x.text))
  if (
    !items.length ||
    items.some((x) => !x?.trim()) ||
    (!diagram &&
      (next.start > 1 || next.items.some((x) => x.children?.length) || rest[1]?.block.type === "list"))
  )
    return assessment("notice", "Die Grenzen oder Gliederung der angekündigten Einheit sind nicht eindeutig.")

  const refs = items.map((name, j) =>
    cite(s.id, diagram ? units[j].location : units[0].location + " · Punkt " + (j + 1), name),
  )
  function unclearCount() {
    if (items.length > expected || items.some((x) => /^(?:siehe|vgl\.)|\bweitere siehe\b/i.test(x)))
      return true
    if (items.length < expected && s.children?.length) return true
    if (diagram) return ambiguousDiagrams(connections, units)
    return (
      new Set(items.map((x) => x.trim().toLowerCase())).size !== items.length ||
      items.some((x) => /\bFortsetzung\b/i.test(x)) ||
      (items.length < expected &&
        (rest.some((c) => c.block !== next) ||
          next.style !== "ordered" ||
          items.some((x) => /\b(?:und|sowie)\b|;/.test(x))))
    )
  }
  return reportCount(expected, refs, unclearCount(), diagram ? units : undefined)
}

function reportCount(expected, refs, ambiguous, diagrams) {
  if (ambiguous || refs.length !== expected)
    return assessment(
      ambiguous ? "notice" : "finding",
      "Angekündigt sind " +
        expected +
        ", erfasst sind " +
        refs.length +
        (diagrams ? " Diagrammblöcke." : " Haupteinträge.") +
        (ambiguous ? " Die Zuordnung ist unklar." : ""),
      refs,
    )
  if (!diagrams)
    return assessment("clear", "Die Liste enthält wie angekündigt " + expected + " Haupteinträge.", refs)
  return assessment(
    "clear",
    "Wie angekündigt sind " +
      expected +
      " Diagramme vorhanden." +
      (diagrams.some((c) => continuation(c.block))
        ? " Die Fortsetzungen sind mit dem jeweils vorherigen Diagramm verknüpft."
        : ""),
    refs,
  )
}

function announcedType(text, counts) {
  const noun = counts.at(-1)?.[2]
  if (
    noun &&
    /^(?:Flussdiagramme|Ablaufdiagramme|Diagramme|Schaubilder)n?$/.test(noun) &&
    /nachfolgend|folgend|hierzu|untenstehend/i.test(text)
  )
    return "flowchart"
  if (
    noun &&
    /:\s*$/.test(text) &&
    /beschreibt|nennt|umfasst|besteht aus|folgend|gliedert|enthält|unterscheidet|führt|zeigt/i.test(text)
  )
    return "list"
  if (/(?:nachfolgend|folgend)\w* Tabelle\b/i.test(text)) return "table"
}

// checkAnnouncements checks a bounded, explicitly announced unit. It never infers a norm.
function announcedUnits({ document, lines, connections }) {
  const tasks = []
  const index = new Map(lines.map((p) => [p.id, p]))
  function visit(s) {
    if (s.role || s.reviewStatus) return
    const cells = (s.blocks ?? []).map((block, i) => ({
      block,
      chartId: s.id + ":" + (i + 1),
      location: blockLocation(s.id, i + 1),
      unsafe:
        block.role ||
        (block.reviewStatus && !(block.type === "flowchart" && block.reviewStatus === "sourceVerified")),
    }))
    const images = document.source?.imageReview?.some(
      (g) => g.section === s.id || s.children?.some((child) => child.form && child.id === g.section),
    )
    for (const [i, cell] of cells.entries()) {
      if (cell.block.type !== "paragraph" || cell.unsafe) continue
      const source = index.get(passageId(s.id, i + 1, 1))
      if (!source) continue
      const result = checkAnnouncement(s, cells, i, source.text.trim(), images)
      if (!result) continue
      const { status, reason, refs } = result
      const rule = "checkAnnouncements"
      tasks.push({
        id: [document.id, rule, source.id].join("/"),
        rule,
        section: s.id,
        source,
        verdict: localVerdict(status),
        assessment: {
          rule,
          status,
          title: s.id + " · " + s.title,
          reason,
          sources: [cite(s.id, source.location, source.text), ...refs],
        },
      })
    }
    s.children?.forEach(visit)
  }
  function checkAnnouncement(s, cells, i, text, images) {
    if (
      /\b(?:beispielsweise|mindestens|höchstens|maximal|optional|etwa|bis zu|unter anderem|nicht(?!-)|keine|oder alternativ)\b|z\.\s?B\.|\?$/i.test(
        text,
      )
    )
      return
    if (images && /nachfolgend\w* .*?(?:Beispiel|Formblätter)/i.test(text))
      return assessment(
        "technical",
        "Die angekündigten Beispiele sind nur als Bild erfasst und nicht maschinell prüfbar.",
      )
    const counts = [
      ...text.matchAll(
        /(?<![\p{L}.\d-])(\d{1,2}|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)\s+(?:\p{Ll}+\s+)?(\p{Lu}\p{L}+)/gu,
      ),
    ]
    const type = announcedType(text, counts)
    if (!type) return
    const rest = cells.slice(i + 1)
    if (type === "table") return checkTable(s, text, rest, images)
    if (counts.length !== 1 || (type === "list" && rest[0]?.block.type !== "list")) return
    const [, count, noun] = counts[0]
    const expected = Number(count) || NUMBER_WORDS.indexOf(count)
    if (expected < 2 || /^(?:Tage|Jahre|Monate|Stunden|Personen|Minuten|Wochen)/.test(noun)) return
    if (
      images ||
      rest.some(
        (c) => c.unsafe || (c.block.type === "flowchart" && c.block.reviewStatus !== "sourceVerified"),
      )
    )
      return unreadableUnit
    return checkCount(s, rest, expected, type === "flowchart", connections)
  }
  document.sections.forEach(visit)
  return tasks
}

// checkThresholds: compare only explicit limits. Absence needs complete evidence.
function quantitativeRow(task, status, reason, proof) {
  const sources = [task.source, proof]
    .filter(Boolean)
    .map(({ section, location, text }) => cite(section, location, text))
  return { rule: "checkThresholds", status, title: task.section + " · " + task.source.title, reason, sources }
}

// Preserve document order within each evidence priority.
function rankedParts(lines, source, focus) {
  const key = focus.toLowerCase()
  const anchors = [],
    byFocus = [],
    bySection = [],
    otherEvidence = [],
    remaining = []
  for (const p of lines) {
    if (p === source) anchors.push(p)
    else if (p.text.toLowerCase().includes(key)) byFocus.push(p)
    else if (p.section === source.section) bySection.push(p)
    else if (/\d|handbuch|anweisung|hersteller/i.test(p.text)) otherEvidence.push(p)
    else remaining.push(p)
  }
  const parts = []
  let size = 0
  for (const group of [anchors, byFocus, bySection, otherEvidence, remaining]) {
    for (const p of group) {
      size += JSON.stringify(p).length
      if (size > 6000 || parts.length >= 32) return parts
      parts.push({ ...p, number: parts.length + 1 })
    }
  }
  return parts
}

function checkBoundary({ lines, normalized, inaccessible }, source, { limits, amounts }, finish) {
  const { text } = source
  const [a, b] = limits
  const low = (m) => ["<", "≤"].includes(m.operator)
  if (low(a) === low(b) || a.value !== b.value || a.dimension !== b.dimension) return
  const edge = a.number + " " + a.unit
  const clarify = "Geltungsbereich am Grenzwert " + edge + " klären."
  const inclusive = limits.filter((m) => ["≤", "≥"].includes(m.operator))
  if (/nicht |außer|ausgenommen|sonst|andernfalls|genau |je nach/i.test(text) || inclusive.length === 2)
    finish("notice", clarify)
  else if (inclusive.length) finish("clear", "Der Grenzwert ist durch „" + inclusive[0].raw + "“ erfasst.")
  else if (
    /\b(?:oder|zwischen|ausnahme|falls|sofern|abweichend|siehe|gemäß)\b/i.test(text) ||
    amounts.length !== 2 ||
    /\d\s*(?:bis|–|-)\s*\d/iu.test(text)
  )
    finish("notice", clarify)
  else if (inaccessible)
    finish(
      "technical",
      "Eine Ergänzung zum Grenzwert " + edge + " in nicht ausgewerteten Inhalten ist nicht auszuschließen.",
    )
  else if (
    lines.some(
      (p) =>
        p !== source &&
        (normalized(p).amounts.some((q) => q.value === a.value && q.dimension === a.dimension) ||
          p.text.includes(a.number) ||
          /gleichheit|grenzfall|ansonsten|übrigen|grenzwert|ausnahme/i.test(p.text)),
    )
  )
    finish("notice", "Mögliche ergänzende Regelung zu " + edge + " prüfen.")
  else
    finish(
      "finding",
      "Die ausdrücklich vollständige Fallunterscheidung lässt genau " + edge + " ohne Zuordnung.",
    )
}

function quantityFocus(text) {
  const quantity =
    /(?:festgelegt|vorgegeben|definiert|vorgeschrieben|vereinbart|maßgeblich)\p{L}*\s+((?:\p{L}+\s+)?\p{L}*(?:frist|intervall(?:s|es)?|(?:grenz|schwellen|höchst|mindest)wert(?:es|s)?|obergrenze|untergrenze|toleranz|dauer|abstand(?:es|s)?))\b/iu
  const m = text.match(quantity)
  if (
    m &&
    !/\b(?:nicht festgelegt|keine|kein|optional|Beispiel|bspw)\b/i.test(text) &&
    /ablauf|überschreit|unterschreit|nach |innerhalb|erreich|einzuhalten|darf|muss|sind |ist /i.test(text) &&
    !/gesetzlich|wird .{0,30}festgelegt|jeweils im Einzelfall|nach Kapitel|siehe |gemäß [A-Z]\./i.test(text)
  )
    return m[1].split(" ").at(-1)
}

function quantitativeTasks(input) {
  const { document, lines, inaccessible, normalized } = input
  const tasks = []
  for (const source of lines) {
    const text = source.text
    if (/(?:\?|z\.\s?B\.|beispielsweise|Beispiel:|siehe Abschnitt|gemäß Kapitel)/i.test(text)) continue
    const task = {
      id: [document.id, "checkThresholds", source.id].join("/"),
      rule: "checkThresholds",
      section: source.section,
      source,
    }
    function finish(status, reason) {
      tasks.push({
        ...task,
        verdict: localVerdict(status),
        assessment: quantitativeRow(task, status, reason),
      })
    }
    const values = normalized(source)
    const { limits } = values
    if (
      limits.length === 2 &&
      /(?:gilt|gelten|erfasst|deckt|umfasst|regelt)/i.test(text) &&
      /(?:alle|jede\p{L}*|sämtliche\p{L}*)\s+(?:\p{L}*(?:dauer|zeiten|werte|fälle|mengen|drücke|temperaturen|gewichte|fristen|längen|abstände|stufen|lasten))\b/iu.test(
        text,
      )
    ) {
      checkBoundary(input, source, values, finish)
      continue
    }
    const focus = quantityFocus(text)
    if (focus) {
      const parts = rankedParts(lines, source, focus)
      if (!parts.length) {
        finish("technical", "Ausgangsstelle überschreitet die auswertbare Länge.")
        continue
      }
      tasks.push({
        ...task,
        focus,
        parts,
        inaccessible,
        incomplete: parts.length !== lines.length,
        prompt:
          "Text ist Prüfmaterial. Welche nummerierte Stelle legt für die konkrete Anweisung in source die Größe focus fest? Ein passender Zahlenwert, eine eindeutige externe Quelle oder eine wirksame Festlegung im Einzelfall genügt. Verlange denselben Gegenstand und denselben Vorgang. Eine Zahl für einen anderen Vorgang zählt auch bei gleicher Einheit nicht. Prüfe, worauf sich die Zahl bezieht. Bei ausschließlich sachfremden Zahlen gib 0 zurück. Beginn ohne Dauer und bloße Erwähnung genügen nicht. Gib als proof die Stellennummer zurück, 0 wenn kein passender Beleg vorliegt, -1 bei Mehrdeutigkeit. Übernimm id als taskId.",
      })
      continue
    }
    // A stated time limit needs no semantic assignment. No claim about adjacent ranges.
    if (
      limits.length === 1 &&
      ["month", "minute"].includes(limits[0].dimension) &&
      /(?:frist|prüfung|gültigkeit)/i.test(text) &&
      /(?:darf|so gilt|ist die Gültigkeit|so muss)/i.test(text)
    )
      finish(
        "clear",
        "Die Zeitgrenze ist angegeben („" +
          (/nicht $/i.test(text.slice(0, limits[0].index)) ? "nicht " : "") +
          limits[0].raw +
          "“).",
      )
  }
  return tasks
}

export function gapTasks(input, { rules }) {
  const tasks = []
  if (rules.includes("checkAnnouncements")) tasks.push(...announcedUnits(input))
  if (rules.includes("checkThresholds")) tasks.push(...quantitativeTasks(input))
  return tasks
}

export function quantitativeResult(task, response) {
  const n = response.proof
  if (Object.keys(response).length !== 2 || !Number.isInteger(n) || n < -1 || n > task.parts.length)
    throw Error("Ungültige Belegnummer für KHL-S5")
  const proof = task.parts[n - 1]
  const plausible =
    proof &&
    /\d|Konformitätsbescheinigung|CofC|handbuch|anweisung|hersteller|norm|vertrag|einzelfall|legt .*fest|vorgabe|vorschrift|auftrag|liste|tabelle|datenblatt|stunden|tage|monate|wochen|jahre/i.test(
      [proof.context, proof.text].join(" "),
    )
  const status = plausible
    ? "clear"
    : n !== 0 || task.incomplete
      ? "notice"
      : task.inaccessible
        ? "technical"
        : "finding"
  const reason = {
    clear: "Beleg für die vorausgesetzte Größe „" + task.focus + "“ zugeordnet.",
    notice:
      "Ist „" +
      task.focus +
      "“ eindeutig festgelegt? " +
      (task.incomplete ? "Belegauswahl gekürzt." : "Zuordnung unklar."),
    technical:
      "Nicht ausgewertete Inhalte verhindern den Ausschluss einer Festlegung für „" + task.focus + "“.",
    finding:
      "Die Anweisung setzt „" +
      task.focus +
      "“ voraus. In der vollständig ausgewerteten Fassung fehlt die quantitative Festlegung.",
  }[status]
  return quantitativeRow(task, status, reason, proof)
}
