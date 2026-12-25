import { blockLocation } from "./shared.js"

export const RULES = {
  F01: {
    version: 1,
    name: "Gliederung und Inhaltsverzeichnis",
    question: "Stimmen Nummern und Überschriften im Verzeichnis mit der Gliederung überein?",
    explanation:
      "Geprüft werden zugeordnete Einträge und Abschnittsüberschriften derselben Fassung. Lokale Nummern und über mehrere Blöcke verteilte Titel werden berücksichtigt. Fehlende Einträge werden nur auf nahezu vollständig verzeichneten Gliederungsebenen gemeldet.",
    mode: "local",
  },
  F02: {
    version: 2,
    name: "Nummerierung von Aufzählungen",
    question: "Folgen die Listenpunkte einer einheitlichen Nummerierung?",
    explanation:
      "Innerhalb einer geordneten Liste werden Sprünge und Wiederholungen geprüft. Für die Zeichen nach Zahlen und Buchstaben gilt das überwiegende Muster der bisherigen Folge im Abschnitt. Fußnoten werden getrennt verglichen.",
    mode: "local",
  },
}

function result(document, rule, key, section, term, reason, sources) {
  const status = reason ? "finding" : "clear"
  return {
    id: [document.id, rule, ...key].join("/"),
    rule,
    section,
    term,
    verdict: status,
    assessment: { rule, status, reason: reason || "Keine Abweichung festgestellt.", sources },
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
    levels = new Map(),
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
        if (!index.has(target)) index.set(target, [])
        index.get(target).push({ number, title, source })
      })
    })
  }
  if (!index.size) return tasks
  for (const { id } of sections) {
    if (!id.includes(".")) continue
    const depth = id.split(".").length
    if (!levels.has(depth)) levels.set(depth, [])
    levels.get(depth).push(id)
  }
  for (const s of sections) {
    const { id, title } = s
    if (!title) continue
    const heading = { section: id, location: id, text: title }
    const entries = index.get(id)
    if (!entries) {
      const peers = levels.get(id.split(".").length)
      if (!peers || peers.length < 10) continue
      const listed = peers.filter((k) => index.has(k))
      if (listed.length < 0.9 * peers.length) continue
      tasks.push(
        result(
          document,
          "F01",
          [id],
          id,
          id,
          `Für „${id} ${title}“ fehlt der Eintrag. Auf dieser Ebene stehen ${listed.length} von ${peers.length} Abschnitten im Inhaltsverzeichnis.`,
          [heading, index.get(listed[0])[0].source],
        ),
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
        result(document, "F01", entries.length === 1 ? [id] : [id, source.location], id, id, reason, [
          heading,
          source,
        ]),
      )
    }
  }
  return tasks
}

export function formatTasks({ document }) {
  const sections = []
  function visit(s) {
    if (s.reviewStatus) return
    sections.push(s)
    s.children?.forEach(visit)
  }
  document.sections.forEach(visit)
  return [...contents(document, sections), ...lists(document, sections)]
}

// Work from printed item labels, including compact sequences and continuations.
function lists(document, sections) {
  const tasks = []
  for (const s of sections) {
    const runs = new Map()
    s.blocks.forEach((b, i) => {
      if (b.type !== "list" || b.style !== "ordered" || b.reviewStatus || b.role) return
      // Mixed levels do not establish a pattern for subsequent lists.
      const mixed = new Set(b.items.map((item) => /[a-z]/iu.test(b.marker ?? item.marker))).size > 1
      const patterns = mixed ? new Map() : runs
      if (mixed) runs.clear()
      let prior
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
        let run = patterns.get(kind)
        if (
          !run ||
          (!j && (value <= run.last || (value !== run.last + 1 && !run.styles.has(style)))) ||
          (value === 1 && prior?.kind !== kind)
        ) {
          run = { last: 0, styles: new Map() }
          patterns.set(kind, run)
        }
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
        if (!run.styles.has(style)) run.styles.set(style, { style, count: 0, source })
        run.styles.get(style).count++
        run.last = value
        prior = { kind, value, source, marker, jump }
        tasks.push(
          result(document, "F02", [s.id, String(i + 1), String(j + 1)], s.id, marker, reason, evidence),
        )
      })
    })
  }
  return tasks
}
