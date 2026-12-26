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

// A chart label does not establish an appointment or the direction of reporting.
const otherRoles = {
  am: /^(?:Verantwortliche Betriebsleiterin|Accountable Manager)\b/i,
  pca: /^(?:Leiterin (?:der )?Lufttüchtigkeit|CAMO Manager|Continuing Airworthiness Manager|Person responsible for continuing airworthiness)\b/i,
  ars: /^(?:airworthiness review staff|Lufttüchtigkeitsprüfer(?:in)?)\b/i,
  compliance: /^Leiter(?:in)? Compliance-Überwachung\b/i,
  safety: /^Sicherheitsmanager(?:in)?\b/i,
}
const secondary = /\b(?:deputy|former|vacant|assistant|ehemalig\w*|stellvertret\w*)\b/i
const contextual =
  /\b(?:draft|former|historical|example|sample|obsolete|proposed|contractor|supplier|previous|superseded|extern\w*|veraltet\w*|früher\w*|dienstleister)\b/i

export function obsoleteChart(title) {
  return ignored.test(title) || contextual.test(title)
}

// Bind the title to a name in the same statement. Lists, hypothetical appointments
// and inferred reporting lines cannot establish an individual appointment.
const candidateName = /^\p{Lu}[\p{L}’'-]+(?:[ -]\p{Lu}[\p{L}’'-]+){1,3}$/u

export function validName(value) {
  return (
    candidateName.test(value) &&
    !roleOf(value) &&
    !/\b(?:manager|head|team|department|leitung|leiter|camo|cao|amt|name|person|unknown|open|vacant|unbekannt|muster|sample|example)\b/i.test(
      value,
    )
  )
}

export function namedFunctions(lines) {
  const entries = []
  for (const line of lines) {
    for (const clause of line.text.split(/\.\s+|\.$/u)) parseAppointment(line, clause, entries)
  }
  return entries
}
function parseAppointment(line, clause, entries) {
  const { title } = line
  if (
    obsoleteChart(title + " " + clause) ||
    secondary.test(clause) ||
    /\b(?:nicht|kein\w*|not|never|if|wenn|falls|interim|temporary|previously|until|bis|vorgesehen|vertretung|acting|proposes?|withdrawn|provisional)\b/i.test(
      clause,
    )
  )
    return
  const appoint = clause.match(/^(.+?) appoints (.+)$/i)
  if (appoint && !validName(appoint[1])) return
  const parts = appoint ? appoint[2].split(/, (?:and )?| and /) : [clause]
  for (const part of parts) {
    const pair = appoint
      ? part.match(/^(.+?) as (?:independent )?(.+)$/i)
      : part.match(/^(.+?), ([^,]+), .+$/)
    if (!pair || !validName(pair[1])) continue
    const { role } = chartRole(pair[2].replace(/ \([A-Z]{2,5}\)$/u, ""))
    if (role) entries.push({ role, name: pair[1], title: pair[2], line })
  }
}

export function chartRole(text) {
  const match = text.match(/^(.+?) (?:· (.+)|\(([^()]+)\))$/)
  const title = match?.[2] ?? match?.[3] ?? text
  const role =
    secondary.test(text) ||
    /^(?:stellv|stv)\./i.test(text) ||
    (/^(?:stellv|stv)\./i.test(title) && !roleOf(text))
      ? undefined
      : (roleOf(title) ?? roleOf(text) ?? Object.keys(otherRoles).find((k) => otherRoles[k].test(title)))
  const name = match?.[1]
  return {
    role,
    title,
    name: name && validName(name) ? name : undefined,
  }
}

// Preserve source nodes. A path through another diagram or a process is not an organizational link.
function connectedNodes(root, members, parent) {
  const connected = new Set(root ? [root] : [])
  for (const node of connected)
    for (const peer of [...node.prev, ...node.next.map((e) => e.to)])
      if (!connected.has(peer) && (!members || members.has(peer))) {
        parent?.set(peer, node)
        connected.add(peer)
      }
  return connected
}

export function chartComponents(charts, graph, entries) {
  if (graph.broken) return []
  const result = []
  for (const chart of charts) {
    if (chart.kind !== "organization" || obsoleteChart(chart.title)) continue
    const members = new Map(
      entries.filter(({ node }) => node.key === chart.chartId + ":" + node.id).map((e) => [e.node, e]),
    )
    const roots = [...members.values()].filter((e) => e.role === "am")
    if (roots.length !== 1) continue
    const [root] = roots
    const parent = new Map()
    const connected = connectedNodes(root.node, members, parent)
    const linked = [...connected].map((n) => members.get(n))
    result.push({
      id: chart.chartId,
      title: chart.title,
      linked,
      pathsTo(targets) {
        const nodes = new Set(targets.map((e) => e.node))
        for (const node of nodes) if (parent.has(node)) nodes.add(parent.get(node))
        return linked.filter((e) => nodes.has(e.node))
      },
      unlinked: [...members.values()].filter((e) => !connected.has(e.node)),
    })
  }
  return result
}

// A link is structural evidence only. Never infer the reporting direction.
export function organization(document) {
  const { charts, connections } = diagramEvidence(document)
  const parts = charts.filter((c) => c.kind === "organization" && !ignored.test(c.title))
  const graph = diagramGraph(document, parts, connections)
  const citations = diagramCitations(graph)
  const nodes = graph.nodes.map((node) => {
    const text = node.text.trim()
    const named = text.match(/\s\(([^()]+)\)$/)
    const role = roleOf(text) ?? (named ? roleOf(named[1]) : undefined)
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
  const reachable = connectedNodes(!graph.broken && root.length === 1 ? root[0].node : null)
  return {
    nodes,
    root,
    reachable,
    get components() {
      return chartComponents(
        parts,
        graph,
        nodes.map(({ node, source }) => ({ node, line: source, ...chartRole(node.text) })),
      )
    },
    complete: parts.length === 1 && !graph.broken && root.length === 1,
  }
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

export function managementTasks({ document, lines, view }) {
  const entries = view.roles
  if (!entries.length) return []
  const chart = view.chart
  return entries.map(({ role, name, line, duty }) => {
    const matches = chart.nodes.filter((n) => role && n.role === role)
    const node = matches.length === 1 ? matches[0] : null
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
    function checkAssignment() {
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
    }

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
    return checkAssignment()
  })
}
