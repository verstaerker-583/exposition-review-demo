import { appointments, organization, roleOf, chartLabel } from "./management.js"

export const RULES = {
  K02: {
    version: 1,
    name: "Unterstellung der benannten Personen",
    mode: "local",
    question: "Widerspricht die beschriebene Unterstellung der benannten Leitungspersonen CAO.A.035(b)?",
    explanation:
      "Geprüft werden ausdrückliche Aussagen zur Unterstellung unter den verantwortlichen Betriebsleiter. Das Organigramm ordnet Funktionen zu. Seine Linien allein belegen keine Weisungsrechte. Personalunion und unklare Bedingungen bleiben offen.",
  },
}

// Only complete role phrases. A longer title may identify a different office.
function role(text) {
  const title = text
    .replace(/^verantwortliche[nr]? betriebsleiter/i, "Verantwortlicher Betriebsleiter")
    .replace(/^beauftragte[nr]? /i, "Beauftragter ")
  if (
    !/^(?:verantwortlicher betriebsleiter(?: \(AM\))?|AM|accountable manager|betriebsleiter (?:der )?CAO|PCA(?: der CAO)?|leiter (?:der )?(?:aufrechterhaltung der )?lufttüchtigkeit(?: \(PCA\))?|leiter (?:der )?instandhaltung|beauftragter für die innerbetriebliche prüfung(?: \(BiP\))?|BiP)$/i.test(
      title,
    )
  )
    return
  return roleOf(title)
}

const direction =
  /^(?:der )?(.+?) ist (?:dem )?(.+?) (?:(nicht )?(?:direkt |unmittelbar )?(unterstellt|vorgesetzt)|gegenüber (?:im umfang der ihm übertragenen aufgaben |für die ihm übertragenen aufgaben )?verantwortlich)$/i
const active = /^(?:der )?(.+?) untersteht (nicht )?(?:unmittelbar |direkt )?dem (.+)$/i
const inverted = /^dem (.+?) untersteht (?:unmittelbar |direkt )?der (.+)$/i
function statement(raw) {
  const text = raw.trim().replace(/\s+/g, " ").replace(/[.]$/, "")
  // This exception is evaluated only after the two appointees have been distinguished.
  const clause = text.replace(
    /,? sofern nicht in Personalunion ausgeführt(?:, insbesondere dafür, dass .*)?$/i,
    "",
  )
  const a = clause.match(active),
    b = clause.match(inverted),
    c = clause.match(direction)
  if (!a && !b && !c) return
  const subject = role(a?.[1] ?? b?.[2] ?? c?.[1])
  const object = role(a?.[3] ?? b?.[1] ?? c?.[2])
  if (!subject || !object || subject === object || ![subject, object].includes("am")) return
  const target = subject === "am" ? object : subject
  const responsible = c && !c[4]
  const reverse = subject === "am"
  const negative = Boolean(a?.[2] || c?.[3])
  const superior = c?.[4]?.toLowerCase() === "vorgesetzt"
  let status = "open"
  if (responsible) {
    if (!reverse) status = "clear"
  } else if (negative) {
    if (!reverse && !superior && !/nicht (?:unmittelbar|direkt)/i.test(clause)) status = "finding"
  } else status = reverse === superior ? "clear" : "finding"
  return { target, status, responsible, negative }
}

function identified(entry, match) {
  if (
    !/^\p{Lu}[\p{L}.'’-]+(?:[ ,]+[\p{L}.'’-]+)+$/u.test(entry.name) ||
    /siehe|gruppe|anlage|team|vertretung/i.test(entry.name)
  )
    return false
  const label = chartLabel(match, entry.role)
  return !label || label === entry.name || (label.startsWith(entry.name + " ") && /\(Stv\.\)/i.test(label))
}

export function reportingTasks({ document, lines }, regulations) {
  if (regulations && regulations.subject !== "CAE") return []
  const entries = appointments(lines)
  if (!entries.length) return []
  const chart = organization(document)
  const leaders = entries.filter((e) => e.role === "am")
  const tasks = []
  for (const line of lines) {
    if (line.context || !/untersteht|unterstellt|vorgesetzt|gegenüber .*verantwortlich/i.test(line.text))
      continue
    const parsed = statement(line.text)
    if (!parsed) continue
    const { target, responsible, negative } = parsed
    const persons = entries.filter((e) => e.role === target)
    if (!persons.length || !leaders.length) continue
    const matches = chart.nodes.filter((n) => n.role === target)
    const sources = [
      line,
      ...leaders.map((e) => e.line),
      ...persons.map((e) => e.line),
      ...chart.root.map((n) => n.source),
      ...matches.map((n) => n.source),
    ]
    let status = parsed.status
    let reason
    if (
      !chart.complete ||
      matches.length !== 1 ||
      !chart.reachable.has(matches[0].node) ||
      leaders.length !== 1 ||
      persons.length !== 1 ||
      sources.some((s) =>
        /beispiel|entwurf|historisch|früher|auftragnehmer|musterfall|ehemalig|vertretungsfall/i.test(
          s.title + " " + s.text,
        ),
      ) ||
      !identified(leaders[0], chart.root[0]) ||
      !identified(persons[0], matches[0])
    ) {
      status = "open"
      reason = "Benennung oder Zuordnung zum Organigramm ist nicht eindeutig."
    } else if (leaders[0].name.toLowerCase() === persons[0].name.toLowerCase()) {
      status = "open"
      reason = "Personalunion. Eine Unterstellung zwischen verschiedenen Personen ist nicht belegt."
    } else if (status === "finding")
      reason = negative
        ? "Die Unterstellung unter den verantwortlichen Betriebsleiter wird ausdrücklich verneint."
        : "Die beschriebene Unterstellung verläuft entgegen der vorgeschriebenen Richtung."
    else if (status === "open") reason = "Die Aussage legt keine eindeutige Unterstellung fest."
    else
      reason = responsible
        ? "Die genannte Verantwortung gegenüber dem Betriebsleiter ist mit der Vorgabe vereinbar. Sie allein belegt keine Weisungsrechte."
        : "Die ausdrücklich genannte Richtung entspricht der Vorgabe."
    tasks.push({
      id: [document.id, "K02", line.id].join("/"),
      rule: "K02",
      section: line.section,
      term: "managerReporting",
      verdict: status,
      assessment: { rule: "K02", status, reason: "CAO.A.035(b) · " + reason, sources },
    })
  }
  return tasks
}
