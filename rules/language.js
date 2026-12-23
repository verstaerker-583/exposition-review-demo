import { blockLocation, cellText, passages } from "./shared.js"

export const RULES = {
  S01: "Abweichende Fachbegriffe und Schreibweisen. Prüfe gelistete Varianten und die im Handbuch festgelegten Abkürzungen.",
}
export const MODES = { S01: "local" }

// Exact lexical variants only. A shared spelling does not imply a shared meaning.
const SPELLINGS = new Map(
  Object.entries({
    lesebetätigung: "Lesebestätigung",
    genehmgungsumfang: "Genehmigungsumfang",
    instandhaltunsgbetriebes: "Instandhaltungsbetriebes",
    freigabebescheinigng: "Freigabebescheinigung",
    "cao-vertag": "CAO-Vertrag",
    lufttüchtigkeitszegnis: "Lufttüchtigkeitszeugnis",
    betriebstätte: "Betriebsstätte",
    segeflugzeugen: "Segelflugzeugen",
    motroseglern: "Motorseglern",
    stichprobeprüfung: "Stichprobenprüfung",
    oganisation: "organisation",
    ammendments: "amendments",
    occurences: "occurrences",
  }),
)

function collect(document, lines) {
  const sources = [...lines],
    forms = new Map(),
    titles = new Map()
  function visit(s) {
    if (s.reviewStatus) return
    if (s.role) sources.push(...passages([{ ...s, role: undefined, children: [] }]))
    const section = s.id
    titles.set(section, s.title)
    function add(text, location) {
      if (typeof text === "string" && text.trim()) sources.push({ section, location, text })
    }
    if (s.title !== s.content?.[0]?.blocks[0]?.text) add(s.title, section)
    for (const note of s.footnotes ?? []) add(note.text, section + " · Fußnote " + note.marker)
    for (const page of s.content ?? []) {
      if (page.role || page.reviewStatus) continue
      page.blocks.forEach((b, i) => {
        if (b.role || (b.reviewStatus && b.reviewStatus !== "sourceVerified")) return
        const base = blockLocation(section, page.pdfPage, page.blockNumbers?.[i] ?? i + 1)
        if (b.tableRole === "abbreviations")
          b.rows.forEach((row, j) => {
            if (b.deletedRows?.includes(j + 1)) return
            const form = cellText(row[0]).trim()
            if (!/^[A-Za-z]{2,8}\.?$/u.test(form) || !row.slice(1).some(cellText)) return
            const key = form.replace(/\.$/u, "").toLowerCase()
            const prior = forms.get(key)
            forms.set(
              key,
              prior && prior.form !== form
                ? { form: null }
                : { form, location: base + " · Zeile " + (j + 1) },
            )
          })
        if (b.type === "table") {
          b.rows.forEach((row, j) => {
            if (b.deletedRows?.includes(j + 1)) return
            row.forEach((cell, k) => {
              if (!cell?.blocks) return
              const nested = passages([{ id: section, content: [{ blocks: cell.blocks }] }])
              for (const line of nested) add(line.text, base + " · Zeile " + (j + 1) + " · Spalte " + (k + 1))
            })
          })
          add(b.caption, base)
          b.columns?.forEach((c, j) => add(cellText(c), base + " · Spalte " + (j + 1)))
        }
        if (b.type === "tableOfContents")
          b.entries.forEach((e, j) => add(e.title, base + " · Eintrag " + (j + 1)))
        if (b.type !== "flowchart" || b.reviewStatus !== "sourceVerified") return
        add(b.title, base)
        b.nodes.forEach((n) => add(n.text, base + " · Knoten " + n.id))
        b.edges?.forEach((e) => add(e.label, base + " · " + e.from + " → " + e.to))
        b.groups?.forEach((g) => add(g.label, base))
        b.annotations?.forEach((a, j) => add(a, base + " · Anmerkung " + (j + 1)))
      })
    }
    s.children?.forEach(visit)
  }
  document.sections.forEach(visit)
  return { sources, forms, titles }
}

export function languageTasks({ source, document, lines }, exclusions) {
  const { sources, forms, titles } = collect(document, lines)
  const tasks = [],
    sections = new Map()
  for (const { section, location, text } of sources) {
    if (!sections.has(section)) sections.set(section, 0)
    const clean = text.replace(/https?:\/\/\S+|\S+@\S+|„[^“]*“|“[^”]*”|"[^"]*"/gu, (m) =>
      " ".repeat(m.length),
    )
    for (const hit of clean.matchAll(/[\p{L}\p{M}\p{N}_]+(?:-[\p{L}\p{M}\p{N}_]+)*/gu)) {
      const word = hit[0],
        key = word.toLowerCase()
      let preferred = SPELLINGS.get(key),
        basis = "Variantenkatalog"
      if (preferred && /^[a-z]/u.test(preferred) && /^[A-Z]/u.test(word))
        preferred = preferred[0].toUpperCase() + preferred.slice(1)
      if (!preferred) {
        // Only dotted short forms explicitly defined in this edition.
        const [stem, ...suffix] = word.split("-")
        const entry = forms.get(stem.toLowerCase())
        if (!entry?.form?.endsWith(".") || !/^[A-Z]/u.test(stem)) continue
        if (suffix.length && stem === entry.form.slice(0, -1)) continue
        if (word + "." === entry.form && clean[hit.index + word.length] === ".") continue
        preferred = suffix.length ? [entry.form.slice(0, -1), ...suffix].join("-") : entry.form
        basis = "Abkürzungsverzeichnis " + entry.location
      }
      const n = sections.get(section) + 1
      sections.set(section, n)
      finish(
        section,
        n,
        location,
        text,
        "finding",
        "„" +
          word +
          "“ weicht von „" +
          preferred +
          "“ ab. Grundlage ist der " +
          (basis === "Variantenkatalog" ? basis : "Eintrag im " + basis) +
          ".",
      )
    }
  }
  for (const [section, count] of sections)
    if (!count)
      finish(
        section,
        0,
        section,
        titles.get(section) ?? section,
        "clear",
        "Im geprüften Abschnitt wurde keine gelistete Abweichung gefunden.",
      )
  function finish(section, n, location, text, status, reason) {
    const rule = "S01"
    tasks.push({
      id: [document.id, rule, section, n].join("/"),
      rule,
      section,
      verdict: status,
      assessment: { rule, status, reason, sources: [{ section, location, text }] },
    })
  }
  if (exclusions) tasks.push(...abbreviationTasks(source, sources, exclusions))
  return tasks
}

// Retain structured definitions before expandDocument flattens them into paragraphs.
function terminology(document, sources) {
  const definitions = new Map()
  function record(term, text, section, location) {
    if (!term || !/\p{L}{2}/u.test(text) || text.trim() === term) return
    const entries = definitions.get(term) ?? []
    entries.push({ section, location, text })
    definitions.set(term, entries)
  }
  function visit(s) {
    if (s.reviewStatus) return
    for (const page of s.content ?? [{ blocks: s.blocks ?? [] }]) {
      if (page.role || page.reviewStatus) continue
      page.blocks.forEach((b, i) => {
        if (b.role || b.reviewStatus) return
        const base = blockLocation(s.id, page.pdfPage, page.blockNumbers?.[i] ?? i + 1)
        if (b.type === "definition") record(b.term.trim(), b.definition.map(cellText).join(" "), s.id, base)
        if (b.tableRole === "abbreviations")
          b.rows.forEach((row, j) => {
            if (!b.deletedRows?.includes(j + 1))
              record(
                cellText(row[0]).trim(),
                row.slice(1).map(cellText).join(" "),
                s.id,
                base + " · Zeile " + (j + 1),
              )
          })
      })
    }
    s.children?.forEach(visit)
  }
  document.sections.forEach(visit)
  const ambiguous = new Map()
  function explain(term, phrase, source, before) {
    const words = phrase.trim().split(/[\s-]+/u)
    const last = words.at(-1)
    const initials = (before ? words.slice(-term.length) : words)
      .map((w) => w[0])
      .join("")
      .toUpperCase()
    const compact = words.slice(-2).join("")
    const matches = (word) => {
      if (!word || word.length <= term.length || word[0].toUpperCase() !== term[0]) return false
      let i = 0
      for (const letter of word.toUpperCase()) if (letter === term[i]) i++
      return i === term.length
    }
    const compound = matches(last) || (phrase.includes("-") && matches(compact))
    if (initials === term || compound) record(term, source.text, source.section, source.location)
    else if (/\p{Ll}{2}/u.test(phrase) && !ambiguous.has(term)) ambiguous.set(term, source)
  }
  for (const source of sources) {
    const { text } = source
    for (const hit of text.matchAll(/\(([A-ZÄÖÜ]{3,6})\)|\[([A-ZÄÖÜ]{3,6})\]/gu)) {
      explain(
        hit[1] ?? hit[2],
        text
          .slice(0, hit.index)
          .trim()
          .split(/[^\p{L} -]/u)
          .at(-1),
        source,
        true,
      )
    }
    for (const [, term, meaning] of text.matchAll(
      /(?<!\p{L})([A-ZÄÖÜ]{3,6})\s*(?:\(|=\s*)([^()|,;]{4,120})(?=[),;|]|$)/gu,
    ))
      explain(term, meaning, source, false)
  }
  return { definitions, ambiguous }
}

// Opt-in trial. One decision per short form and edition, never across editions.
function abbreviationTasks(document, sources, exclusions) {
  const { definitions, ambiguous } = terminology(document, sources)
  const uses = new Map()
  const mixed = new Set()
  for (const { text } of sources)
    for (const [word] of text.matchAll(/(?<![\p{L}\p{N}])[A-Za-zÄÖÜäöü][a-zäöü]{2,5}(?![\p{L}\p{N}])/gu))
      mixed.add(word.toUpperCase())
  for (const { section, location, text } of sources) {
    const clean = text.replace(
      /https?:\/\/\S+|\S+@\S+|„[^“]*“|“[^”]*”|"[^"]*"|\b[A-Z]{1,2}-[A-Z]{3,5}\b|\b[A-ZÄÖÜ]{2,}(?:\s+[A-ZÄÖÜ]{2,}){2,}\b/gu,
      " ",
    )
    for (const part of clean.split("|")) {
      if (!/\p{Ll}{2}/u.test(part)) continue
      for (const [term] of part.matchAll(/(?<![\p{L}\p{N}_.])[A-ZÄÖÜ]{3,6}(?![\p{L}\p{N}_]|\.[\p{L}\d])/gu)) {
        if (
          /^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/u.test(term) ||
          term === document.organization?.code?.toUpperCase()
        )
          continue
        if (!uses.has(term)) uses.set(term, { section, location, text })
      }
    }
  }
  const rule = "S03",
    tasks = []
  for (const [term, use] of uses) {
    const evidence = definitions.get(term)?.[0]
    if (!evidence && mixed.has(term)) {
      exclusions.push({
        rule,
        term,
        reason: "Auch als Wort in gemischter Schreibweise belegt.",
        sources: [use],
      })
      continue
    }
    if (!evidence && ambiguous.has(term)) {
      exclusions.push({
        rule,
        term,
        reason: "Mögliche Erklärung mit abweichenden Initialen.",
        sources: [use, ambiguous.get(term)],
      })
      continue
    }
    const status = evidence ? "clear" : "finding"
    const reason = evidence
      ? "„" + term + "“ ist im Handbuch erläutert."
      : "„" +
        term +
        "“ wird verwendet. In den geprüften Definitionen, Abkürzungstabellen und Klammerzusätzen fehlt eine zugehörige Erklärung."
    tasks.push({
      id: [document.id, rule, use.section, term].join("/"),
      rule,
      section: use.section,
      verdict: status,
      assessment: {
        rule,
        status,
        reason,
        sources: evidence && evidence.location !== use.location ? [use, evidence] : [use],
      },
    })
  }
  return tasks
}
