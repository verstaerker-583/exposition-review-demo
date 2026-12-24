export const RULES = {
  V01: {
    version: 3,
    name: "Arbeitsumfang in der CAE-Rechtematrix",
    question: "Ordnet die Organisation mindestens einer Luftfahrzeugkategorie ein genehmigtes Recht zu?",
    explanation:
      "CAO.A.020(a) und CAO.A.025(a)(2). Geprüft wird die ausdrücklich als eigener Arbeitsumfang ausgewiesene Tabelle. Eine belegte Zuordnung genügt. Weitere Zeilen, Genehmigungsurkunde und Grenzen der Rechte bleiben ungeprüft.",
    mode: "local",
  },
}

const scope =
  /arbeitsumfang|umfang der genehmigung|genehmigungsumfang|rechte der (?:cao|organisation)|scope of work/i
const declared =
  /(?:umfang|genehmigung|rechte).*(?:umfasst|erstreckt sich|gelten|nachfolgend|folgend|tabelle|aufgeführt|dargestellt|enthält|lautet|siehe unten)|(?:gelten|folgende[nr]?|nachstehende[nr]?).*rechte/i
const uncertain =
  /beantrag|antrag|geplant|beispiel|entwurf|fremd|partner|dienstleister|auftragnehmer|künftig|ehemalig|abgelaufen|widerrufen|nicht |musterbeispiel|vorgesehen|vorläufig|früher|\bkunde|ungültig|historisch|ersetzt|archiv/i
const right =
  /^(?:instandhaltung|führung der (?:aufrechterhaltung der )?lufttüchtigkeit|prüfung der lufttüchtigkeit|fluggenehmigung|CAM|AR|PtF)(?:\s*\([^)]+\))?$/i
const category =
  /^(?:(?:motor|segel|leicht)?flugzeuge?|(?:heißluft|gas)?ballone?|motorsegler|hubschrauber|luftschiffe?|drehflügler)(?:\b|\/)/i
const empty = /^(?:[-–—]+|nein|0|entfällt|keine?|n\/?a)?$/i

// Interpret only the declared matrix. Never combine rights and categories across rows.
function assess(row) {
  const headers = row.context.split(" | ").map((x) => x.trim())
  const cells = row.text.split(" | ").map((x) => x.trim())
  if (
    headers.length !== cells.length ||
    !/^(?:.*kategorie|luftfahrzeug(?:art)?|klasse|muster)?$/i.test(headers[0]) ||
    uncertain.test(row.text + " " + row.context)
  )
    return "open"
  let marked = false
  for (let i = 1; i < headers.length; i++) {
    if (empty.test(cells[i])) continue
    if (!right.test(headers[i]) || !/^(?:x|ja|✓)$/i.test(cells[i])) return "open"
    marked = true
  }
  if (!headers.some((h) => right.test(h))) return "open"
  if (!marked || empty.test(cells[0])) return "finding"
  return category.test(cells[0]) ? "clear" : "open"
}

export function caeScopeTasks({ document, lines, inaccessible }) {
  const candidates = []
  for (const [index, lead] of lines.entries()) {
    if (lead.context || !scope.test(lead.title + " " + lead.text) || !declared.test(lead.text)) continue
    const next = lines[index + 1]
    const start = next?.context ? index + 1 : index + 2
    const first = lines[start]
    if (!first?.context || first.section !== lead.section || next.section !== lead.section) continue
    const block = first.id.split(":").slice(0, -1).join(":") + ":"
    const rows = []
    for (let i = start; lines[i]?.id.startsWith(block); i++) rows.push(lines[i])
    if (!rows.every((row) => row.context)) continue
    const blocked = uncertain.test(
      lead.title +
        " " +
        lines
          .slice(index, start)
          .map((x) => x.text)
          .join(" "),
    )
    const statuses = rows.map(assess)
    const proof = rows[statuses.indexOf("clear")]
    const status = blocked
      ? "open"
      : proof
        ? "clear"
        : inaccessible || statuses.includes("open")
          ? "open"
          : "finding"
    candidates.push({ status, sources: [lead, ...(proof ? [proof] : rows)] })
  }
  if (!candidates.length) return []
  const { status, sources } =
    candidates.find((c) => c.status === "clear") ??
    candidates.find((c) => c.status === "open") ??
    candidates[0]
  const verdict =
    status === "finding" &&
    lines.some((p) => /separat|anlage\b|siehe|anhang|ausgelagert|weitere rechte|verweis/i.test(p.text))
      ? "open"
      : status
  const reason = {
    clear: "Die Rechtematrix ordnet einer Luftfahrzeugkategorie mindestens ein Recht zu.",
    finding:
      "Die als Arbeitsumfang ausgewiesene Tabelle enthält keine Zuordnung einer Luftfahrzeugkategorie zu einem Recht.",
    open: "Die Zuordnung in der Rechtematrix lässt sich nicht sicher beurteilen.",
  }[verdict]
  return [
    {
      id: document.id + "/V01/workScope",
      rule: "V01",
      section: sources[0].section,
      term: "Arbeitsumfang",
      verdict,
      assessment: { rule: "V01", status: verdict, reason, sources },
    },
  ]
}
