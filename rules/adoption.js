import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { hasInaccessibleContent } from "./shared.js"
export const ADOPTION = {
  V30: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Übernahme aus dem EASA-CAME",
    question: "Ist jede übernommene Anforderung gekennzeichnet und ihrer EASA-Klausel zugeordnet?",
    explanation:
      "Eigene Genehmigung und konkrete Übernahme unabhängig vom Register belegen. Nur vollständige, eindeutig zugeordnete Felder beanstanden.",
  },
}
export const adoptionTerms = ["adoptionMarker", "adoptionReference"]
const [marker, reference] = adoptionTerms
const columns = {
  [marker]: /^(?:Kennzeichnung|Übernahmevermerk)$/i,
  [reference]: /^(?:Klausel im EASA-CAME|EASA-Klausel)$/i,
}
const valid = {
  [marker]: /^(?:übernommen|EASA-Übernahme|ja)$/i,
  [reference]: /^(?:[A-Z]|\d+)(?:\.\d+)+(?:\([a-z0-9]+\))*$/i,
}
function cell(row, code, term) {
  const header = row.context.split("|").map((x) => x.trim())
  const values = row.text.split("|").map((x) => x.trim())
  if (header.length !== values.length || new Set(header).size !== header.length) return
  if (values[header.indexOf("DEMAR-Anforderung")] !== code) return
  const value = values[header.findIndex((h) => columns[term].test(h))]
  if (value === undefined) return
  return valid[term].test(value) ? "clear" : /^[-–—]*$/.test(value) ? "finding" : "open"
}
function registers(input, active) {
  const leads = new Map(
    active
      .filter((l) => /^(?:Vollständiges|Abschließendes) Übernahmeverzeichnis:/i.test(l.text))
      .map((l) => [l.id, l]),
  )
  return input.lines.flatMap((row) => {
    if (!row.context?.includes("DEMAR-Anforderung")) return []
    const lead = leads.get(row.section + ":" + (Number(row.id.split(":")[1]) - 1) + ":1")
    if (!lead || hasInaccessibleContent(input.document, { roots: [row.section] })) return []
    return [{ row, lead }]
  })
}
function evaluate(uses, tables, term, own) {
  const items = uses.map(({ code, line }) => {
    const results = tables
      .map(({ row, lead }) => ({ status: cell(row, code, term), row, lead }))
      .filter((x) => x.status)
    const status = results.length === 1 ? results[0].status : "open"
    return { status, sources: [...results.flatMap((r) => [r.row, r.lead]), line] }
  })
  if (!items.some((x) => x.sources.length > 1)) return []
  const status = items.some((x) => x.status === "finding")
    ? "finding"
    : items.every((x) => x.status === "clear")
      ? "clear"
      : "open"
  return [
    { term, status, sources: [...items.filter((x) => x.status === status).flatMap((x) => x.sources), own] },
  ]
}
export function adoption(input, regulations) {
  if (regulations.regime !== "DEMAR") return []
  const active = activeProcedure(input)
  const own = active.find((l) =>
    /besitzt eine eigene EASA-Teil-CAMO-Genehmigung|sind nach EASA Teil-CAMO genehmigt/i.test(l.text),
  )
  const no = active.find((l) =>
    /keine (?:eigene )?EASA-Teil-CAMO-Genehmigung.+(?:keine Abschnitte|keine Übernahme)/i.test(l.text),
  )
  const uses = active.flatMap((line) =>
    Array.from(
      line.text.matchAll(/Für (CAMO\.A\.\d+(?:\(\w+\))*) übernehmen wir .+? aus unserem EASA-CAME/gi),
      (m) => ({ code: m[1], line }),
    ),
  )
  const excluded = no && !own && !uses.length
  const tables = registers(input, active)
  const facts = adoptionTerms.flatMap((term) =>
    no
      ? [
          {
            term,
            status: excluded ? "clear" : "open",
            sources: [no, ...(own ? [own] : []), ...uses.map((x) => x.line)],
          },
        ]
      : own
        ? evaluate(uses, tables, term, own)
        : [],
  )
  const tasks = evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V30",
      terms: adoptionTerms,
      applies: (r, t) =>
        r.when.includes("CAMO.A.300(d)") &&
        (t === marker ? /kennzeichnen/.test(r.text) : /Klausel des EASA-Handbuchs/.test(r.text)),
      messages: {
        clear: excluded
          ? "Die Bedingung entfällt mangels eigener EASA-Genehmigung und Übernahme."
          : "Die Zuordnung ist im Register belegt.",
        finding: "Im vollständigen Übernahmeverzeichnis fehlt die Angabe zur betroffenen Anforderung.",
        open: "Die Zuordnung ist unvollständig oder widersprüchlich.",
      },
    },
  ])
  if (excluded)
    for (const task of tasks)
      task.assessment.reason =
        "Nicht anwendbar · Keine eigene EASA-Genehmigung und keine Übernahme aus einem EASA-CAME."
  return tasks
}
