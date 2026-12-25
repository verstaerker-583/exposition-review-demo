import { quantity } from "./normalize.js"
import { hasInaccessibleContent } from "./shared.js"

export const RULES = {
  V08: {
    version: 1,
    name: "Zuordnung im Arbeitsumfang",
    mode: "local",
    question: "Sind Muster, Triebwerksangaben oder Systemberechtigungen dem jeweiligen Objekt zugeordnet?",
    explanation:
      "CAO.A.020(a)(1), (2) und (4). Geprüft werden ausdrücklich vollständige Tabellen des eigenen Arbeitsumfangs. Für Triebwerke genügt eine der zulässigen Angaben. Die Prüfung umfasst das Vorliegen der Zuordnung, nicht die fachliche Richtigkeit des Musters oder der Systemklasse.",
  },
}
let limits
export function loadAssignmentLimits(values) {
  limits = values
}
const layouts = [
  [
    "aircraftType",
    /^(?:luftfahrzeugart|luftfahrzeugkategorie|kategorie|aircraft category)$/i,
    /^(?:luftfahrzeugmuster|muster|aircraft type)$/i,
  ],
  [
    "engineScope",
    /^(?:triebwerksart|antriebsart|engine category)$/i,
    /^(?:triebwerkshersteller|hersteller|gruppe|serie|muster|instandhaltungsaufgaben|manufacturer|group|series|type|maintenance tasks)$/i,
  ],
  ["componentRating", /^(?:komponente|bauteil|component)$/i, /^(?:systemberechtigung|c-klasse|rating)$/i],
]
const uncertain =
  /beispiel|entwurf|fremd|extern|nicht |kein|beantragt|geplant|früher|auftragnehmer|siehe|vgl\.|anhang|\banlage\b|auszug|vorläufig|\*|[¹²³?]|\b(?:draft|example|see|not|former|proposed)\b/i
function obligation(term, object, get) {
  if (term === "componentRating") return /motor|triebwerk|engine/i.test(object) ? undefined : true
  if (term === "engineScope") {
    if (/^(?:kolbentriebwerk|kolbenmotor|elektromotor|piston engine|electric motor)$/i.test(object))
      return false
    if (
      /^(?:turbine|turboprop|turbojet|turbofan|turbinentriebwerk|strahltriebwerk|turboshaft)$/i.test(object)
    )
      return true
    return
  }
  return aircraftCondition(object, get)
}
function aircraftCondition(object, get) {
  if (/^(?:nein|no)$/i.test(get(/^ELA2$/i))) return true
  const heli = /^(?:hubschrauber|helicopter)$/i.test(object)
  if (!heli && !/^(?:flugzeug|aeroplane)$/i.test(object)) return
  const seats = get(/^(?:insassen|zugelassene insassen|occupants)$/i)
  if (heli && /^\d+$/.test(seats) && Number(seats) > limits.occupants) return true
  const mass = get(/^MTOM(?: \(kg\))?$/i).match(/^([\d., ]+)(kg|t|g)?$/i)
  if (!mass) return
  const amount = quantity(mass[1].trim(), mass[2] ?? (get(/^MTOM \(kg\)$/i) ? "kg" : ""))
  if (!amount?.value) return
  if (amount.value > (heli ? limits.helicopter : limits.airplane)) return true
  if (!heli || /^[1-9]\d*$/.test(seats)) return false
}

function assess(term, columns, targets, row) {
  const cells = row.text.split(" | ").map((x) => x.trim())
  if (cells.length !== columns.length || uncertain.test(row.text)) return
  const get = (pattern) => cells[columns.findIndex((c) => pattern.test(c))] ?? ""
  const object = get(layouts.find(([id]) => id === term)[1])
  if (!/\p{L}/u.test(object)) return
  const applies = obligation(term, object, get)
  if (applies === false) return "excluded"
  if (!applies) return
  const values = targets.map((i) => cells[i]).filter(Boolean)
  if (!values.length)
    return columns.some(
      (c, j) =>
        cells[j] &&
        !layouts.find(([id]) => id === term)[1].test(c) &&
        !/^(?:MTOM(?: \(kg\))?|insassen|zugelassene insassen|occupants|ELA2|kennung|kennzeichen|nr\.)$/i.test(
          c,
        ),
    )
      ? undefined
      : "finding"
  if (values.some((v) => /^(?:offen|n\.n\.|tbd|entfällt|n\/a|x|ja|nein|[-–—]+)$/i.test(v))) return
  if (term === "componentRating") {
    if (values.length !== 1 || !/^C\d+$/i.test(values[0])) return
    return limits.ratings.includes(values[0].toUpperCase()) ? "clear" : "finding"
  }
  if (values.some((v) => v.length > 2 && /\p{L}/u.test(v))) return "clear"
}

function isClosed(document, section, lead, table, columns) {
  return (
    /\b(?:vollständig|abschließend|complete\b|exhaustive)/i.test(lead.text) &&
    /\b(?:unser\p{L}*|eigene\p{L}*|our)\b/iu.test(lead.text) &&
    !uncertain.test([section.title, lead.text, table.caption].join(" ")) &&
    !table.footnotes &&
    !table.rows.flat().some((c) => c?.footnotes) &&
    !table.rowSpans &&
    !table.colSpans &&
    !table.subheaders &&
    new Set(columns.map((c) => c.toLowerCase())).size === columns.length &&
    section.blocks[1] === table &&
    section.blocks.length === 2 &&
    !section.children?.length &&
    !hasInaccessibleContent(document, { roots: [section.id] })
  )
}

function decision(result, targets, columns) {
  const status = result === "excluded" ? "clear" : (result ?? "open")
  const reason =
    result === "excluded"
      ? "Nicht anwendbar · Die angegebene Kategorie fällt nicht unter die Teilpflicht."
      : status === "finding"
        ? "Die vollständige Zeile enthält keine gültige Zuordnung für „" +
          targets.map((j) => columns[j]).join(" / ") +
          "“."
        : status === "clear"
          ? "Die geforderte Angabe steht beim selben Objekt."
          : "Anwendbarkeit, Vollständigkeit oder Zuordnung bleibt unklar."
  return { status, reason }
}

export function assignmentTasks({ document, lines }) {
  if (!limits) return []
  const tasks = []
  function visit(sections) {
    for (const section of sections) {
      visit(section.children ?? [])
      const blocks = section.blocks ?? []
      for (const [i, table] of blocks.entries()) {
        if (table.type !== "table" || !table.columns?.every((c) => typeof c === "string")) continue
        const columns = table.columns.map((c) => c.trim())
        const lead = lines.find((p) => p.id === section.id + ":" + i + ":1")
        if (
          !lead ||
          lead.context ||
          !/(?:arbeitsumfang|scope of work)/i.test(section.title + " " + lead.text)
        )
          continue
        const prefix = section.id + ":" + (i + 1) + ":"
        const rows = lines.filter((p) => p.id.startsWith(prefix) && p.context)
        for (const [term, axis, target] of layouts) {
          const targets = columns.flatMap((c, j) => (target.test(c) ? [j] : []))
          if (!targets.length || columns.filter((c) => axis.test(c)).length !== 1) continue
          const closed = isClosed(document, section, lead, table, columns)
          for (const row of rows) {
            const result = closed ? assess(term, columns, targets, row) : undefined
            const { status, reason } = decision(result, targets, columns)
            tasks.push({
              id: [document.id, "V08", term, row.id].join("/"),
              rule: "V08",
              term,
              section: section.id,
              verdict: status,
              assessment: { rule: "V08", status, reason, sources: [row, lead] },
            })
          }
        }
      }
    }
  }
  visit(document.sections)
  return tasks
}

loadAssignmentLimits({"airplane":2730000000,"helicopter":1200000000,"occupants":4,"ratings":["C1","C2","C3","C4","C5","C6","C7","C8","C9","C10","C11","C12","C13","C14","C15","C16","C17","C18","C19","C20","C21","C22","C23"]})
