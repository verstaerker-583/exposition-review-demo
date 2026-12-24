import { diagramEvidence, diagramGraph, diagramCitations } from "./shared.js"

export const RULES = {
  V03: {
    version: 1,
    name: "Leitungspersonal und Organigramm",
    mode: "local",
    question: "Sind Leitungsfunktionen mit Namen, Aufgaben und Verbindungen im Organigramm belegt?",
    explanation:
      "CAO.A.025(a)(3) und (4). Geprüft werden ausdrückliche Zuordnungen in Leitungstabellen und Rollenabschnitten sowie die Verbindung zum verantwortlichen Betriebsleiter. Personalunion ist zulässig. Stellvertretungen, die fachliche Angemessenheit und die Richtung der Unterstellung bleiben ungeprüft.",
  },
}
export const managementRequirements = ["roleTitle", "roleName", "orgChart", "orgLinks"]
const titles = {
  am: /^(?:verantwortlicher betriebsleiter|accountable manager|AM)\b/i,
  cao: /^betriebsleiter (?:der )?CAO\b/i,
  pca: /^(?:leiter (?:der )?(?:aufrechterhaltung der )?lufttüchtigkeit|PCA|nominated (?:person|post ?holder) (?:for )?continuing airworthiness)\b/i,
  maintenance: /^leiter (?:der )?instandhaltung\b/i,
  audit: /^(?:beauftragter für die innerbetriebliche prüfung|BiP)\b/i,
  compliance: /^compliance monitoring manager\b/i,
  safety: /^safety manager\b/i,
  quality: /^quality manager\b/i,
}
const deputy = /^(?:stv\.|stellv|deputy)|\bdeputy$/i
const placeholder = /^(?:N\.?\s*N\.?|vakant|unbesetzt|offen|[-–—]+|\?+)?$/i
const person = /^\p{Lu}[\p{L}.’'-]+(?:[ ,]+[\p{L}.’'-]+)+$/u
export const roleOf = (text) =>
  deputy.test(text) ? undefined : Object.keys(titles).find((key) => titles[key].test(text))
const split = (text) => text.split(" | ").map((x) => x.trim())
const ignored = /musterbeispiel|beispiel|entwurf|ehemalig|historisch|geplant|auftragnehmer|vorläufig/i

// A link is structural evidence only. Never infer the reporting direction.
export function organization(document) {
  const { charts, connections } = diagramEvidence(document)
  const parts = charts.filter((c) => c.kind === "organization" && !ignored.test(c.title))
  const graph = diagramGraph(document, parts, connections)
  const citations = diagramCitations(graph)
  const nodes = graph.nodes.map((node) => {
    const text = node.text.trim()
    const named = text.match(/^(.+?)\s+\(([^()]+)\)$/)
    const role = roleOf(text) ?? (named ? roleOf(named[2]) : undefined)
    return {
      node,
      role,
      source: {
        id: node.key,
        section: node.section,
        location: node.location,
        text: citations[node.key] ?? text,
      },
    }
  })
  const root = nodes.filter((n) => n.role === "am")
  const reachable = new Set()
  if (!graph.broken && root.length === 1) reachable.add(root[0].node)
  for (const node of reachable) {
    for (const p of node.prev) reachable.add(p)
    for (const { to } of node.next) reachable.add(to)
  }
  return { nodes, root, reachable, complete: parts.length === 1 && !graph.broken && root.length === 1 }
}

export function appointments(lines) {
  const entries = []
  for (const line of lines) {
    if (
      !/leitendes personal|leitungspersonal|benannte personen/i.test(line.title) ||
      !line.context ||
      ignored.test(line.title)
    )
      continue
    const columns = split(line.context),
      cells = split(line.text)
    const i = columns.findIndex((x) => /^(?:titel|funktion|funktionstitel|position)$/i.test(x))
    const j = columns.findIndex((x) => /^(?:name|vor- und nachname)$/i.test(x))
    if (i < 0 || j < 0 || columns.length !== cells.length || deputy.test(cells[i])) continue
    const role = roleOf(cells[i])
    if (role || (!cells[i] && person.test(cells[j]))) entries.push({ role, name: cells[j], line })
  }
  for (const line of lines) {
    if (!line.text.endsWith(":") || !person.test(line.text.slice(0, -1))) continue
    const role = roleOf(line.title)
    if (!role || !lines.some((l) => l.section === line.section && roleOf(l.text) === role)) continue
    if (
      !lines.some(
        (l) =>
          line.section.startsWith(l.section + ".") && /leitendes personal|leitungspersonal/i.test(l.title),
      )
    )
      continue
    if (lines.find((l) => l.section === line.section) !== line) continue
    entries.push({ role, name: line.text.slice(0, -1), line })
  }
  return entries
}

export function dutyEvidence(lines, role) {
  return lines.find(
    (l) =>
      roleOf(l.title) === role &&
      !ignored.test(l.title + " " + l.text) &&
      !/^.{1,2}\) |nicht (?:zuständig|verantwortlich)|not responsible/i.test(l.text) &&
      /\b(?:leitet|regelt|verantwortlich|verantwortlicher für|zuständig|sorgt für|überwacht|sicherstellung|durchführung|organisation der|responsible|responsibility|corporate authority|focal point)\b/i.test(
        l.text,
      ) &&
      l.text.length > 25,
  )
}

export function chartLabel(node, role) {
  return node.node.text
    .replace(titles[role], "")
    .replace(/^\s*\((?:AM|PCA|BiP)\)/i, "")
    .trim()
}

export function managementTasks({ document, lines }) {
  const entries = appointments(lines)
  if (!entries.length) return []
  const chart = organization(document)
  return entries.map(({ role, name, line }) => {
    const matches = chart.nodes.filter((n) => role && n.role === role)
    const node = matches.length === 1 ? matches[0] : null
    const duty = role && dutyEvidence(lines, role)
    const sources = [line, ...(duty ? [duty] : []), ...(node ? [node.source] : [])]
    if (role !== "am" && chart.root.length === 1) sources.push(chart.root[0].source)
    function answer(status, term, reason) {
      return {
        id: [document.id, "V03", line.id].join("/"),
        rule: "V03",
        term,
        section: line.section,
        verdict: status,
        assessment: { rule: "V03", status, reason: line.location + " · " + reason, sources },
      }
    }
    const open = (why) => answer("open", "orgLinks", why)
    if (
      ignored.test(line.text) ||
      lines.some((l) => l.section === line.section && !l.context && ignored.test(l.text))
    )
      return open("Aktuelle Benennung nicht eindeutig.")
    if (
      lines.some(
        (l) =>
          l.section === line.section &&
          /siehe (?:anlage|anhang)|separate[rns]? (?:liste|dokument)|außerhalb des/i.test(l.text),
      )
    )
      return open("Ergänzende Benennung außerhalb des Abschnitts möglich.")
    if (!role && (!chart.complete || chart.nodes.some((n) => n.node.text.includes(name))))
      return open("Namenszuordnung im Organigramm möglich.")
    if (!role)
      return answer("finding", "roleTitle", "Der Name steht ohne Funktionstitel in der Leitungstabelle.")
    if (entries.filter((e) => e.role === role).length > 1)
      return open("Mehrere Benennungen zur selben Funktion.")
    if (!chart.complete || !node)
      return open("Keine eindeutige Verbindung mit einem geprüften Organigrammknoten.")
    const label = chartLabel(node, role)
    if (placeholder.test(name)) {
      if (name || label || lines.some((l) => l !== line && roleOf(l.text) === role && l.text.includes(":")))
        return open("Weitere Namensangabe zur Funktion möglich.")
      return answer(
        "finding",
        "roleName",
        "In der Leitungstabelle fehlt der Name zur ausgewiesenen Funktion.",
      )
    }
    if (!person.test(name) || /siehe|anlage|gruppe|team|gemäß/i.test(name))
      return open("Name nicht eindeutig.")
    if (label && !(label === name || (label.startsWith(name + " ") && /\(Stv\.\)/i.test(label))))
      return open("Namensangaben in Benennung und Organigramm nicht eindeutig zuordenbar.")
    if (!duty) return open("Keine eindeutige Aufgabenbeschreibung zum Funktionstitel.")
    if (role === "am" && chart.reachable.size === 1)
      return open("Keine Verbindung zu einer weiteren Funktion belegt.")
    if (role !== "am" && !chart.reachable.has(node.node)) {
      if (node.node.groups.some((g) => /unterstell|verantwort|leitung durch|berichtet/i.test(g)))
        return open("Verbindung über Gruppierung möglich.")
      return answer(
        "finding",
        "orgLinks",
        "Die Funktion hat im Organigramm keine Verbindung zum verantwortlichen Betriebsleiter.",
      )
    }
    return answer(
      "clear",
      "orgLinks",
      "Funktion, Name, Aufgaben und Einordnung im Organigramm sind zugeordnet.",
    )
  })
}
