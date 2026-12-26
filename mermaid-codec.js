const shapes = new Map(
  Object.entries({
    start: "rounded",
    terminal: "terminal",
    labeledCircle: "circle",
    documents: "document",
    stackedDocuments: "stacked-document",
    subroutine: "subroutine",
    decision: "decision",
    junction: "small-circle",
    process: "process",
    stackedProcess: "stacked-rectangle",
    connector: "filled-circle",
  }),
)
const types = new Map([...shapes].map(([type, shape]) => [shape, type]))

function check(ok) {
  if (!ok) throw new Error("Ungültiges Mermaid-Flussdiagramm")
}

// Keep ordinary IDs readable and reserve Z for escaped code points.
const key = (id) => "n" + id.replace(/[^a-zA-Y0-9]/gu, (c) => "Z" + c.codePointAt(0).toString(16) + "Z")
const decode = (id) =>
  id.slice(1).replace(/Z([0-9a-f]+)Z/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
const escapes = new Map(
  Object.entries({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "\\": "&bsol;",
    "\r": "&crarr;",
    "\n": "<br/>",
    "|": "&vert;",
    "%": "&percnt;",
  }),
)
function escapeLabel(text) {
  return text.replace(/[&<>"\\\r\n|%]/gu, (c) => escapes.get(c)).replace(/(^|<br\/>)- /gu, "$1\\\\\\\\- ")
}
function unescapeLabel(text) {
  text = text.replaceAll("\\\\\\\\- ", "- ")
  for (const [char, entity] of [...escapes].reverse()) text = text.replaceAll(entity, char)
  return text
}

export const raised = (marker) => marker.replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d])
const refs = (item) => (item.footnoteRefs ?? []).map(raised).join(" ")
const join = (label, suffix, separator = " ") => [label, suffix].filter(Boolean).join(separator)
function strip(label, suffix, separator = " ") {
  if (!suffix) return label
  if (label === suffix) return ""
  check(label.endsWith(separator + suffix))
  return label.slice(0, -suffix.length - separator.length)
}

// Only the middle incoming edge carries the shared caption in the drawing.
function captions({ nodes, edges }) {
  const result = new Map()
  for (const node of nodes) {
    if (!node.incomingLabel) continue
    const incoming = edges.filter((edge) => edge.to === node.id)
    check(incoming.length)
    result.set(incoming[Math.floor(incoming.length / 2)], node.incomingLabel)
  }
  return result
}

function comment(tag, data) {
  return (
    "%% " +
    tag +
    " " +
    JSON.stringify(data, (_, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, value[k]]),
          )
        : value,
    )
      .replaceAll("%", "\\u0025")
      .replaceAll("<", "\\u003c")
  )
}

const classStyles = new Map([
  ["external", "stroke-width:3px"],
  ["freelance", "stroke-width:2px,stroke-dasharray:6 4"],
  ["management", "stroke-width:3px"],
  ["otherStaff", "stroke-width:1px"],
])

function writeNodes(lines, nodes, laneIds, ref, legend) {
  const used = new Set()
  for (const { id, type, text, labels, lane, borderStyle, class: nodeClass, ...extra } of nodes) {
    check(shapes.has(type) && (!lane || laneIds.includes(lane)))
    const name = ref(id)
    if (labels) extra.lengths = labels.map((label) => label.length)
    if (Object.keys(extra).length) lines.push(comment("node", extra))
    const label = join(text ?? labels?.join("\n"), refs(extra))
    lines.push(
      name + "@{ shape: " + shapes.get(type) + ', label: "' + escapeLabel(label) + '" }',
      "class " + name + " " + (extra.connectorSymbol === "none" ? "openEnd" : type),
    )
    if (nodeClass) {
      check(classStyles.has(nodeClass))
      used.add(nodeClass)
      lines.push("class " + name + " " + nodeClass)
    }
    if (borderStyle === "dashed") lines.push("style " + name + " stroke-dasharray:5 5")
  }
  for (const item of legend ?? []) {
    check(used.delete(item.class))
    lines.push("classDef " + item.class + " " + classStyles.get(item.class))
  }
  check(!used.size)
}

// Mermaid rotates titles without fitting them to the lane height.
// Record only the spaces replaced for layout, preserving original line breaks.
function wrapLane(text, extra) {
  let start = 0
  return text.replace(/\n| (?=\S)/gu, (separator, index) => {
    if (separator === " ") {
      const next = text.slice(index + 1).match(/^\S+/u)[0]
      if (index + 1 + next.length - start <= 18) return separator
      ;(extra.wrap ??= []).push(index)
    }
    start = index + 1
    return "\n"
  })
}

// Reference each nested group once. Listing its nodes again would move them out of the group.
function writeGroups(lines, { nodes, groups = [], lanes = [], edges }, ref) {
  function group(name, label, members, nested = false) {
    check(members.length && new Set(members).size === members.length)
    // A long title can widen the cluster into neighboring nodes. Keep soft breaks
    // distinct from explicit line breaks (<br/>) for the roundtrip.
    const title = escapeLabel(label)
    const wrapped = label.length > 40 ? title.replace(" (", "<br>(") : title
    lines.push("subgraph " + name + '["' + wrapped + '"]')
    if (nested) lines.push("direction TB")
    lines.push(...members, "end")
  }
  const laneByNode = new Map(nodes.map((n) => [n.id, n.lane]))
  const groupByNode = new Map()
  for (const [i, g] of groups.entries()) {
    const name = (g.parent ? "parent" : "group") + i
    const members = g.parent ? [g.parent, ...g.members] : g.members
    group(name, g.label ?? " ", members.map(ref))
    const lane = laneByNode.get(members[0])
    for (const id of members) {
      check(laneByNode.get(id) === lane)
      if (lane) {
        check(!groupByNode.has(id))
        groupByNode.set(id, name)
      }
    }
  }
  // An unassigned open end would create an empty lane in Mermaid.
  const anchors = nodes.filter((n) => !n.lane && n.connectorSymbol === "none")
  for (const { id, text, ...extra } of lanes) {
    check(/^lane[1-9][0-9]*$/.test(id) && text)
    const members = nodes.filter((n) => n.lane === id)
    for (const anchor of anchors) {
      const links = edges.filter((e) => e.from === anchor.id || e.to === anchor.id)
      if (links.length !== 1) continue
      const { from, to } = links[0]
      if (laneByNode.get(from === anchor.id ? to : from) === id) {
        members.push(anchor)
        ;(extra.anchors ??= []).push(anchor.id)
      }
    }
    const title = wrapLane(text, extra)
    if (Object.keys(extra).length) lines.push(comment("lane", extra))
    const names = new Set(members.map((n) => groupByNode.get(n.id) ?? ref(n.id)))
    group(
      id,
      join(title, refs(extra)),
      [...names],
      members.some((n) => groupByNode.has(n.id)),
    )
  }
}

export function mermaidSource(chart) {
  check(!("lane" in chart))
  const { type: chartType, nodes, edges, groups, lanes = [], directed, ...meta } = chart
  const ids = new Set(nodes.map((n) => n.id))
  check(chartType === "flowchart" && ids.size && ids.size === nodes.length)
  function ref(id) {
    check(id && ids.has(id))
    return key(id)
  }
  if (meta.start) ref(meta.start)
  if (!edges.length && directed === false) meta.directed = false
  const lines = [lanes.length ? "swimlane-beta LR" : "flowchart TB", comment("chart-v1", meta)]
  const laneIds = lanes.map((lane) => lane.id)
  check(new Set(laneIds).size === laneIds.length)
  writeNodes(lines, nodes, laneIds, ref, meta.legend)
  writeGroups(lines, chart, ref)
  const shared = captions(chart)
  for (const e of edges) {
    const arrow =
      e.lineStyle === "dashed" ? (directed === false ? "-.-" : "-.->") : directed === false ? "---" : "-->"
    const label = join(e.label, shared.get(e), "\n")
    lines.push(ref(e.from) + " " + arrow + (label ? '|"' + escapeLabel(label) + '"|' : "") + " " + ref(e.to))
  }
  return lines.join("\n")
}

function readLane(chart, id, label, members, { anchors = [], wrap = [], ...meta } = {}) {
  const text = strip(label, refs(meta)).replace(/\n/gu, (c, i) => (wrap.includes(i) ? " " : c))
  ;(chart.lanes ??= []).push({ id, text, ...meta })
  for (const node of members) if (!anchors.includes(node.id)) node.lane = id
}

// Parse the canonical profile, never arbitrary Mermaid directives or generated SVG.
export function parseMermaid(source) {
  const lines = source.split("\n")
  let i = 0
  function read(tag) {
    const prefix = "%% " + tag + " "
    if (lines[i]?.startsWith(prefix)) return JSON.parse(lines[i++].slice(prefix.length))
  }
  check(["flowchart TB", "swimlane-beta LR"].includes(lines[i++]))
  const nodes = [],
    edges = [],
    byId = new Map()
  const chart = { ...read("chart-v1"), type: "flowchart", nodes, edges }
  while (i < lines.length) {
    const extra = read("node") ?? {}
    const match = /^(n\w+)@\{ shape: ([\w-]+), label: "([^"]*)" \}$/.exec(lines[i])
    if (!match) break
    const [, name, shape, label] = match
    const { lengths, ...data } = extra
    const node = { id: decode(name), type: types.get(shape), ...data }
    const text = strip(unescapeLabel(label), refs(node))
    if (lengths) {
      let offset = 0
      node.labels = lengths.map((length) => {
        const start = offset
        offset += length + 1
        return text.slice(start, start + length)
      })
    } else if (text) node.text = text
    nodes.push(node)
    byId.set(name, node)
    i += 2 // The class and style are checked by canonical re-encoding below.
    i = readStyle(lines, i, name, node)
  }
  if (chart.legend) i += chart.legend.length // Re-encoding verifies each class definition.
  const groupMembers = new Map()
  while (i < lines.length) {
    const data = read("lane")
    const match = /^subgraph (lane|group|parent)(\d+)\["([^"]*)"\]$/.exec(lines[i])
    if (!match) break
    const [, kind, number, title] = match
    const label = unescapeLabel(title.replace("<br>", " "))
    i++
    const members = []
    if (lines[i] === "direction TB") i++
    while (lines[i] !== "end") {
      const name = lines[i++]
      if (kind === "lane" && groupMembers.has(name)) members.push(...groupMembers.get(name))
      else {
        const node = byId.get(name)
        check(node)
        members.push(node)
      }
    }
    i++
    if (kind === "lane") {
      readLane(chart, "lane" + number, label, members, data)
    } else {
      groupMembers.set(kind + number, [...members])
      const group = {}
      if (kind === "parent") group.parent = members.shift().id
      else group.label = label
      group.members = members.map((n) => n.id)
      ;(chart.groups ??= []).push(group)
    }
  }
  readEdges(lines, i, chart)
  check(mermaidSource(chart) === source)
  return chart
}

function readStyle(lines, i, name, node) {
  const prefix = "class " + name + " "
  if (lines[i]?.startsWith(prefix)) {
    node.class = lines[i].slice(prefix.length)
    i++
  }
  if (lines[i]?.startsWith("style ")) {
    node.borderStyle = "dashed"
    i++
  }
  return i
}

function readEdges(lines, i, chart) {
  const { edges } = chart
  while (i < lines.length) {
    const match = /^(n\w+) (-\.->?|--[->])(?:\|"([^"]*)"\|)? (n\w+)$/.exec(lines[i++])
    check(match)
    const [, from, arrow, label, to] = match
    const edge = { from: decode(from), to: decode(to) }
    if (arrow.endsWith("-")) chart.directed = false
    if (arrow.includes(".")) edge.lineStyle = "dashed"
    if (label) edge.label = unescapeLabel(label)
    edges.push(edge)
  }
  for (const [edge, caption] of captions(chart)) {
    const label = strip(edge.label, caption, "\n")
    if (label) edge.label = label
    else delete edge.label
  }
}

// A continuation between drawings is not an edge within either drawing.
export function mermaidSet(charts, connections) {
  const sources = new Map()
  for (const [id, chart] of charts) sources.set(id, mermaidSource(chart))
  for (const [index, link] of connections.entries()) {
    const { fromChart, fromNode, toChart, toNode, type } = link
    check(["next", "sameStep", "return"].includes(type))
    check(charts.get(fromChart)?.nodes.some((n) => n.id === fromNode))
    check(charts.get(toChart)?.nodes.some((n) => n.id === toNode))
    sources.set(
      fromChart,
      sources.get(fromChart) + "\n" + comment("link", [index, type, fromNode, toChart, toNode]),
    )
  }
  return sources
}

export function parseMermaidSet(sources) {
  const charts = new Map(),
    connections = []
  for (const [fromChart, source] of sources) {
    const [body, ...links] = source.split("\n%% link ")
    charts.set(fromChart, parseMermaid(body))
    for (const link of links) {
      const [index, type, fromNode, toChart, toNode] = JSON.parse(link)
      check(Number.isSafeInteger(index) && index >= 0 && !Object.hasOwn(connections, index))
      connections[index] = { fromChart, fromNode, toChart, toNode, type }
    }
  }
  for (const [id, source] of mermaidSet(charts, connections)) check(sources.get(id) === source)
  return { charts, connections }
}
