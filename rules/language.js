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

export function languageTasks({ document, lines }) {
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
  return tasks
}
