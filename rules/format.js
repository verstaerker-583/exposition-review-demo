import { blockLocation } from "./shared.js"

export const RULES = {
  compareOutline: {
    code: "STF-AX",
    title: "Gliederung und Inhaltsverzeichnis",
    version: 1,
    mode: "local",
    explanation:
      "Fehlende Einträge zählen nur auf nahezu vollständig verzeichneten Ebenen. Seitenzahlen bleiben ungeprüft.",
    question: "Stimmen Nummern und Überschriften im Verzeichnis mit der Gliederung überein?",
  },
  checkNumbering: {
    code: "STF-RB",
    title: "Listennummerierung",
    version: 3,
    mode: "local",
    question: "Sind Listenpunkte und Fußnoten jeweils einheitlich nummeriert?",
  },
}

function result(document, rule, key, { term = key[0], reason, sources }) {
  const status = reason ? "finding" : "clear"
  return {
    id: [document.id, rule, ...key].join("/"),
    rule,
    section: key[0],
    term,
    verdict: status,
    assessment: { rule, status, reason, sources },
  }
}

const normalize = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

function titleMatches(title, section) {
  const expected = normalize(title)
  const actual = normalize(section.title)
  if (actual === expected || normalize(section.title.replace(/\s+\([A-Z]{2,8}\)$/u, "")) === expected)
    return true
  // Imported headings may continue as individual words in adjacent paragraphs.
  let combined = actual
  for (const block of section.blocks) {
    if (!expected.startsWith(combined) || block.type !== "paragraph" || block.role || block.reviewStatus)
      break
    combined += normalize(block.text)
    if (combined === expected) return true
  }
  return false
}

function contents(document, sections) {
  const tasks = [],
    index = new Map()
  for (const s of sections) {
    s.blocks.forEach((block, i) => {
      if (block.type !== "tableOfContents" || block.reviewStatus) return
      block.entries.forEach(({ target, number, title }, j) => {
        const source = {
          section: s.id,
          location: blockLocation(s.id, i + 1) + " · Eintrag " + (j + 1),
          text: [number, title].filter(Boolean).join(" "),
        }
        index.getOrInsertComputed(target, () => []).push({ number, title, source })
      })
    })
  }
  if (!index.size) return tasks
  const depth = (id) => id.split(".").length
  const levels = Map.groupBy(
    sections.map((s) => s.id).filter((id) => id.includes(".")),
    depth,
  )
  for (const s of sections) {
    const { id, title } = s
    if (!title) continue
    const heading = { section: id, location: id, text: title }
    const entries = index.get(id)
    if (!entries) {
      const peers = levels.get(depth(id))
      if (!peers || peers.length < 10) continue
      const listed = peers.filter((k) => index.has(k))
      if (listed.length < 0.9 * peers.length) continue
      tasks.push(
        result(document, "compareOutline", [id], {
          reason: `Für „${id} ${title}“ fehlt der Eintrag. Auf dieser Ebene stehen ${listed.length} von ${peers.length} Abschnitten im Inhaltsverzeichnis.`,
          sources: [heading, index.get(listed[0])[0].source],
        }),
      )
      continue
    }
    for (const { number, title: label, source } of entries) {
      const token = number.trim().replace(/^\(|[.)]$/gu, "")
      let reason
      if (token && token !== id && token !== id.split(".").at(-1))
        reason = `Die Verzeichnisnummer „${number}“ weicht vom Abschnitt ${id} ab.`
      else if (!titleMatches(label, s))
        reason = `Im Verzeichnis steht bei ${id} „${label}“, als Überschrift „${title}“.`
      tasks.push(
        result(document, "compareOutline", entries.length === 1 ? [id] : [id, source.location], {
          reason,
          sources: [heading, source],
        }),
      )
    }
  }
  return tasks
}

export function formatTasks({ document }, { rules }) {
  const sections = []
  function visit(s) {
    if (s.reviewStatus) return
    sections.push(s)
    s.children?.forEach(visit)
  }
  document.sections.forEach(visit)
  const tasks = []
  if (rules.includes("compareOutline")) tasks.push(...contents(document, sections))
  if (rules.includes("checkNumbering")) tasks.push(...lists(document, sections))
  return tasks
}

// Some bullet lists carry a second, numbered sequence in the printed text.
// Only use a complete sequence of labelled items. Keep the source text intact.
function numberedList(block) {
  if (block.style === "ordered") return block
  if (block.items.length < 2) return
  const items = []
  for (const item of block.items) {
    const match = /^(\d+[.)\]]{1,2})\s(.+)$/su.exec(item.text ?? item)
    if (!match) return
    items.push({ marker: match[1], text: match[2].trimStart() || match[2].slice(-1) })
  }
  return { items }
}

// Work from printed item labels, including compact sequences and continuations.
function lists(document, sections) {
  const tasks = []
  for (const s of sections) {
    const runs = new Map()
    s.blocks.forEach((block, i) => {
      if (block.type !== "list" || block.reviewStatus || block.role) return
      const b = numberedList(block)
      if (!b) return
      if (b !== block) runs.clear()
      // Mixed levels do not establish a pattern for subsequent lists.
      const mixed = new Set(b.items.map((item) => /[a-z]/iu.test(b.marker ?? item.marker))).size > 1
      const patterns = mixed ? new Map() : runs
      if (mixed) runs.clear()
      let prior
      function styleRun(kind, value, style, j) {
        let run = patterns.get(kind)
        if (
          !run ||
          (!j && (value <= run.last || (value !== run.last + 1 && !run.styles.has(style)))) ||
          (value === 1 && prior?.kind !== kind)
        ) {
          run = { last: 0, styles: new Map() }
          patterns.set(kind, run)
        }
        return run
      }

      b.items.forEach((item, j) => {
        const marker = b.marker ? b.marker.replace(/^1/u, String((b.start ?? 1) + j)) : item.marker
        const match = /^(\(?)(\d+|[a-zA-Z])([.)\]]{1,2})$/u.exec(marker)
        if (!match) {
          prior = null
          return
        }
        const [, prefix, label, suffix] = match
        const number = /^\d/u.test(label)
        const value = number ? Number(label) : label.toLowerCase().charCodeAt(0) - 96
        const kind = [
          !!b.footnoteList,
          number ? "number" : label === label.toLowerCase() ? "small" : "capital",
        ].join("/")
        const source = {
          section: s.id,
          location: blockLocation(s.id, i + 1) + " · Punkt " + (j + 1),
          text: marker + " " + (item.text ?? item),
        }
        const style = prefix + "#" + suffix

        const run = styleRun(kind, value, style, j)
        const dominant = [...run.styles.values()].sort((a, right) => right.count - a.count)
        const evidence = [source]
        let reason
        const jump = prior?.kind === kind && value !== prior.value + 1 && !prior.jump
        if (jump) {
          reason = `Die Nummerierung wechselt innerhalb der Liste von „${prior.marker}“ zu „${marker}“.`
          evidence.push(prior.source)
        } else if (
          dominant.length &&
          dominant[0].count >= 2 &&
          dominant[0].count > (dominant[1]?.count ?? 0) &&
          dominant[0].style !== style
        ) {
          const preferred = dominant[0]
          reason = `„${marker}“ weicht vom bisherigen Muster ab. Nach ${preferred.count} gleich formatierten Punkten wäre „${preferred.style.replace("#", label)}“ einheitlich.`
          evidence.push(preferred.source)
        }
        run.styles.getOrInsertComputed(style, () => ({ style, count: 0, source })).count++
        run.last = value
        prior = { kind, value, source, marker, jump }
        tasks.push(
          result(document, "checkNumbering", [s.id, String(i + 1), String(j + 1)], {
            term: marker,
            reason,
            sources: evidence,
          }),
        )
      })
    })
  }
  return tasks
}
