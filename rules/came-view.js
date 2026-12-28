import { manualFacts } from "./manual-facts.js"
import { extensionNominee } from "./extension-roles.js"
import { extensionEvidence } from "./extension-scope.js"
import { passages, diagramGraph, diagramCitations } from "./shared.js"
import { prepareManual, passageView, cues } from "./manual-view.js"
import { referencesIn } from "./missing-links.js"
import { chartComponents, chartRole, namedFunctions, validName, obsoleteChart } from "./management.js"

const hints = [
  ...Object.entries(cues),
  [
    "party",
    /\b(?:ACG|Austro Control(?: GmbH)?|CAMO|PCA|QM|Accountable Manager|Safety Manager|Compliance Monitoring Manager|Member State of Registry)\b/giu,
  ],
  [
    "action",
    /(?<!\p{L})(?:übermittelt|sendet|erteilt|meldet|transmitted|sent|sends?|notified|forwarded|submitted|issued|retained|approves?|updates?)\b/giu,
  ],
  ["condition", /\b(?:if|unless|before|after|within|following|provided that|binnen|innerhalb)\b/giu],
  ["document", /\b(?:CAME|OMM|AMP|airworthiness review certificate|EASA-Formblatt \d+[a-z]?)\b/giu],
]

function sentences(text) {
  return text.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ])/u)
}
const authority = /\b(?:ACG|Austro Control|LBA|Luftfahrt-Bundesamt|competent authority)\b/i
function changeNotice({ text }) {
  return sentences(text).some(
    (s) =>
      /revision|amendment|changes?|Änderung|Neufassung|pages/i.test(s) &&
      authority.test(s) &&
      /for notification|shall be notified|for information|zur Kenntnis|unterricht/i.test(s),
  )
}
function arcDispatch({ text }) {
  return sentences(text).some(
    (s) =>
      /\bARC\b|airworthiness review certificate|Form(?:blatt)? 15c/i.test(s) &&
      !/recommendation|Empfehlung/i.test(s) &&
      /(?:\b(?:sent|transmitted|sends?|sendet)|übermittelt)\b/i.test(s) &&
      /\b(?:copy|Kopie|transmitted|within|binnen|innerhalb)\b/i.test(s) &&
      (authority.test(s) || /Member State of Registry/i.test(s)),
  )
}
export function prepareCame(source, regulations) {
  const input = prepareManual(source, { englishTime: true })
  const { document, sections, charts, connections } = input
  const graph = diagramGraph(document, charts, connections)
  const labels = diagramCitations(graph)
  const nodes = graph.broken ? [] : graph.nodes.filter((n) => n.kind === "organization")
  const organizations = nodes.map(({ key, section, location }) => ({
    id: key,
    section,
    location,
    text: labels[key],
    title: "Organigramm",
  }))
  function references(text, numeric) {
    const refs = referencesIn(text, numeric)
    for (const [id, ref] of refs) {
      const target = ref.book ? ref.book + " " + id : id
      ref.target = sections.includes(target) ? target : null
    }
    return refs
  }
  const roles = organizations.map((line, i) => ({
    line,
    ...chartRole(nodes[i].text),
    nominee: extensionNominee(nodes[i].text),
  }))
  const superseded = replacements(input.lines, sections, charts)
  const current = input.lines.filter((l) => !superseded.staffing.has(l.section))
  const appointments = namedFunctions(current)
  const profileRegisters = []
  const view = {
    ...passageView(input, { cues: hints, references, changeNotice, arcDispatch }),
    facts: manualFacts(input, regulations, superseded),
    chart: graph,
    superseded,
    appointments,
    extensions: extensionEvidence(input.lines),
    profiles: personnelProfiles(document, current, appointments),
    registers: nominationRegisters(current, profileRegisters),
    profileRegisters,
    organization: chartComponents(
      charts.filter((c) => !superseded.diagrams.has(c.section)),
      graph,
      roles.map((entry, i) => ({ ...entry, node: nodes[i] })),
    ),
    roles,
  }
  return { ...input, view }
}

export function cameView(source, regulations) {
  return prepareCame(source, regulations).view
}

// Treat a closed list as one unit. Do not join rows from separate sections.
const missingField =
  /^(?:no (?:entry|information)|not (?:listed|provided|given|yet assigned)|to be confirmed|omitted|fehlt|nicht (?:angegeben|benannt)|offen|n\.?\s*n\.?|[-–—])$/i
function registerRole(value) {
  if (/^Airworthiness Coordinator$/i.test(value)) return "pca"
  if (/^(?:Monitoring Lead|Leitung Compliance)$/i.test(value)) return "compliance"
  if (/^Head of Safety$/i.test(value)) return "safety"
  return chartRole(value).role
}
function registerRow(line) {
  const cells = line.text.replace(/\.$/, "").split(/:\s+|\s+[|/—–]\s+/)
  if (cells.length !== 2) return
  const [subject, value] = cells
  const role = registerRole(subject)
  const vacant = missingField.test(value)
  if (role && (vacant || validName(value))) return { line, role, vacant, term: "roleName", subject }
  if (validName(subject) && (vacant || registerRole(value)))
    return { line, role: registerRole(value), vacant, term: "roleTitle", subject }
}

function profileRow(line) {
  const [subject, value] = line.text.replace(/\.$/, "").split(/:\s+|\s+[|/—–]\s+/)
  const role = registerRole(subject)
  if (role && value)
    return {
      line,
      role,
      value,
      vacant:
        missingField.test(value) ||
        /^(not (?:entered|recorded|stated)|(?:information|entry) absent|(?:entry )?missing|left blank|no (?:details|data)|awaiting entry|unspecified|details unavailable)$/i.test(
          value,
        ),
    }
}
function nominationRegisters(lines, profileRegisters) {
  const registers = []
  for (const section of Map.groupBy(lines, (l) => l.section).values()) {
    const [header, ...rest] = section.flatMap((line) =>
      sentences(line.text).map((text) => ({ ...line, text })),
    )
    if (obsoleteChart(header.title)) continue
    const scope = header.text.match(
      /^(?:(?:the following |this )?(?:register|list) covers all (?:applicable )?(?:positions|roles) (?:for|under)|(?:dieses register|diese liste) erfasst alle (?:einschlägigen )?funktionen nach) (?:DEMAR )?CAMO\.A\.305\(a\)((?:\(\d+\)(?:, | and | und )?)+)\.?$/i,
    )
    if (!scope) continue
    const numbers = scope[1].match(/\d+/g).map(Number)
    const names = rest[0]?.text
      .match(/^(?:the personnel in scope are|erfasste personen:) (.+?)\.?$/i)?.[1]
      .split(/,\s*/)
    if (!names && rest.length === numbers.length) {
      const rows = rest.map(profileRow)
      if (rows.every(Boolean)) profileRegisters.push({ header, numbers, rows })
    }
    const rows = rest.slice(names ? 1 : 0).map(registerRow)
    if (rows.length !== numbers.length || !rows.every((r) => r?.term === (names ? "roleTitle" : "roleName")))
      continue
    if (new Set(rows.map((r) => r.subject)).size !== rows.length) continue
    if (names && (names.length !== rows.length || rows.some((r) => !names.includes(r.subject)))) continue
    registers.push({ header, numbers, rows })
  }
  return registers
}

// A glossary can resolve a label, never a person's appointment.
function profileAliases(document, appointments) {
  const glossary = document.sections
    .filter((s) => s.role === "glossary")
    .flatMap((s) => passages([{ ...s, role: undefined, children: [] }]))
  const aliases = new Map()
  for (const { title, role } of appointments) {
    const code = title.match(/\(([A-Z]{2,6})\)$/)?.[1]
    if (!code) continue
    const definitions = glossary.filter((l) => l.text.startsWith(code + " | "))
    if (definitions.length !== 1) continue
    const [definition] = definitions
    const label = definition.text.split(" | ")[1].toLowerCase()
    aliases.set(label, aliases.has(label) && aliases.get(label)?.role !== role ? null : { role, definition })
  }
  return aliases
}
function personnelProfiles(document, lines, appointments) {
  const profiles = []
  const aliases = profileAliases(document, appointments)
  for (const [index, line] of lines.entries()) {
    if (obsoleteChart(line.title + " " + line.text)) continue
    const current = line.text.match(/^The (?:sole )?current ([^,]+) is ([^,.]+)(?:, not [^,.]+)?\.?$/i)
    const prior = lines[index - 1]
    const field = line.text.match(/^Name: ([^.]+)(?:\.|$)/i)
    const name = current?.[2] ?? field?.[1]
    if (!validName(name)) continue
    if (!current && (prior?.section !== line.section || obsoleteChart(prior.text))) continue
    const title = current?.[1] ?? prior.text
    const alias = aliases.get(title.toLowerCase())
    if (alias === null || /[.?!]/.test(title)) continue
    const role = alias?.role ?? chartRole(title).role
    if (role)
      profiles.push({
        role,
        title,
        name,
        line,
        context: [!current && prior, alias?.definition].filter(Boolean),
      })
  }
  return profiles
}

// Resolve explicit replacements within their subject. Keep the original passages available.
function replacedSections(ids, sections, current) {
  const inside = (section, id) => section === id || section.startsWith(id + ".")
  return sections.filter((s) => ids.some((id) => !inside(current, id) && inside(s, id)))
}
function replacements(lines, sections, charts) {
  const procedures = new Map(),
    staffing = new Map(),
    diagrams = new Map()
  for (const line of lines) {
    if (obsoleteChart(line.title)) continue
    for (const sentence of sentences(line.text)) {
      const procedure =
        /^(?:This procedure supersedes|Dieses Verfahren ersetzt) (\d+(?:\.\d+)*)(?: (?:and|und) (\d+(?:\.\d+)*))?\.?$/i.exec(
          sentence,
        )
      if (procedure)
        for (const section of replacedSections(procedure.slice(1).filter(Boolean), sections, line.section))
          procedures.set(section, line)
      const staff = sentence.match(
        /^(?:These appointments replace|Diese Benennungen ersetzen) (?:section |Abschnitt )?([\w.-]+?)\.?$/i,
      )
      if (staff && sections.includes(staff[1]) && staff[1] !== line.section) staffing.set(staff[1], line)
      const chart = sentence.match(
        /^(?:The (?:organisation )?chart in|Das Organigramm in) ([\w.-]+) (?:replaces|ersetzt) (?:section |Abschnitt )?([\w.-]+?)\.?$/i,
      )
      if (
        chart &&
        chart[1] !== chart[2] &&
        sections.includes(chart[2]) &&
        charts.some((c) => c.kind === "organization" && c.section === chart[1] && !obsoleteChart(c.title))
      )
        diagrams.set(chart[2], line)
    }
  }
  return { staffing, diagrams, procedures }
}
