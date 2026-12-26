let library
function mermaid() {
  return (library ??= new Promise((resolve, reject) => {
    const script = document.createElement("script")
    script.src = import.meta.resolve("./mermaid.min.js")
    script.onerror = reject
    script.onload = () => resolve(globalThis.mermaid)
    document.head.append(script)
  }).then((api) => {
    api.initialize({
      startOnLoad: false,
      theme: "base",
      htmlLabels: false,
      deterministicIds: true,
      securityLevel: "strict",
      suppressErrorRendering: true,
      flowchart: {
        subGraphTitleMargin: { top: 6, bottom: 14 },
        curve: "monotoneY",
        nodeSpacing: 44,
        rankSpacing: 30,
        padding: 10,
        wrappingWidth: 130,
        useMaxWidth: false,
        htmlLabels: false,
      },
      themeVariables: {
        fontFamily: "Arial, sans-serif",
        fontSize: "15px",
      },
    })
    return api
  }))
}

const shapes = {
  start: "stadium",
  terminal: "stadium",
  documents: "doc",
  subroutine: "subproc",
  decision: "diam",
  junction: "f-circ",
  process: "rect",
  connector: "f-circ",
}
// Escape list markers through Mermaid's quoted strings and Markdown parser.
const escapeLabel = (text) =>
  text
    .replace(/^- /gmu, "\\\\\\\\- ")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;")
    .replace(/\r?\n/gu, "<br/>")
const nodeLabel = (n) => n.text ?? n.labels?.join("\n") ?? ""

const raised = (marker) => marker.replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d])
function withRefs(text, item) {
  return [text, ...(item.footnoteRefs ?? []).map(raised)].filter(Boolean).join(" ")
}
function mermaidSource(chart) {
  const ids = new Map(chart.nodes.map((n, i) => [n.id, "n" + i]))
  const lines = ["flowchart TB"]
  for (const n of chart.nodes) {
    const id = ids.get(n.id)
    lines.push(
      `${id}@{ shape: ${shapes[n.type]}, label: "${escapeLabel(withRefs(nodeLabel(n), n))}" }`,
      "class " + id + " " + (n.connectorSymbol === "none" ? "openEnd" : n.type),
    )
  }
  const groups = [
    ...(chart.groups ?? []),
    ...(chart.lanes ?? []).map((lane) => ({
      label: withRefs(lane.text ?? lane, lane),
      members: chart.nodes.filter((n) => n.lane === (lane.text ?? lane)).map((n) => n.id),
    })),
  ]
  for (const [i, g] of groups.entries()) {
    const members = g.parent ? [g.parent, ...g.members] : g.members
    lines.push(
      `subgraph group${i}["${escapeLabel(g.label ?? " ")}"]`,
      ...members.map((id) => ids.get(id)),
      "end",
    )
  }
  // Place the common caption once, on the middle incoming line.
  const captions = new Map()
  for (const node of chart.nodes) {
    if (!node.incomingLabel) continue
    const incoming = chart.edges.filter((edge) => edge.to === node.id)
    captions.set(incoming[Math.floor(incoming.length / 2)], node.incomingLabel)
  }
  for (const e of chart.edges) {
    const arrow =
      e.lineStyle === "dashed"
        ? chart.directed === false
          ? "-.-"
          : "-.->"
        : chart.directed === false
          ? "---"
          : "-->"
    const text = [e.label, captions.get(e)].filter(Boolean).join("\n")
    const label = text ? '|"' + escapeLabel(text) + '"|' : ""
    lines.push(ids.get(e.from) + " " + arrow + label + " " + ids.get(e.to))
  }
  return lines.join("\n")
}

let serial = 0
let observer
const pending = new WeakMap()
export function stopCharts() {
  observer?.disconnect()
}

// SVG text spans can report the bounds of the whole label. Link only the marked characters.
function linkNotes(image, chart, noteId) {
  const refs = [...chart.nodes, ...(chart.lanes ?? [])].flatMap((n) => n.footnoteRefs ?? [])
  if (!refs.length) return
  const markers = new Map(refs.map((m) => [raised(m), m]))
  for (const label of image.querySelectorAll("text")) {
    for (const span of label.querySelectorAll("tspan:not(:has(tspan))")) {
      const token = span.textContent.trim()
      const marker = markers.get(token)
      if (!marker) continue
      span.classList.add("reference")
      const offset = label.textContent.lastIndexOf(token)
      const first = label.getExtentOfChar(offset)
      const last = label.getExtentOfChar(offset + token.length - 1)
      const link = document.createElementNS(image.namespaceURI, "a")
      link.setAttribute("href", "#" + noteId(marker))
      link.setAttribute("aria-label", "Fußnote " + marker)
      const hit = document.createElementNS(image.namespaceURI, "rect")
      hit.setAttribute("x", first.x - 2)
      hit.setAttribute("y", first.y)
      hit.setAttribute("width", last.x + last.width - first.x + 4)
      hit.setAttribute("height", first.height)
      link.append(hit)
      label.parentNode.append(link)
    }
  }
  if (image.querySelectorAll("a").length !== refs.length) throw Error("Fußnoten")
}

async function draw(figure, chart, noteId, placeholder) {
  const api = await mermaid()
  if (!figure.isConnected) return
  const { svg } = await api.render("chart" + ++serial, mermaidSource(chart))
  if (!figure.isConnected) return
  const image = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement
  if (image.localName !== "svg" || image.querySelector("script,foreignObject,a")) throw Error("SVG")
  // Keep the routed lines but remove the layout anchors at open ends.
  for (const anchor of image.querySelectorAll(".node.openEnd")) {
    // Mermaid stops at the circle perimeter. Start outgoing lines at its center.
    const id = anchor.id.split("-").at(-2)
    const { e, f } = anchor.transform.baseVal.consolidate().matrix
    for (const line of image.querySelectorAll(`.flowchart-link[data-id^="L_${id}_"]`))
      line.setAttribute("d", line.getAttribute("d").replace(/^M[-.0-9]+,[-.0-9]+/, `M${e},${f}`))
    anchor.remove()
  }
  for (const path of image.querySelectorAll(".connector path"))
    path.setAttribute("d", "M-7 -7 H7 V1 L0 7 L-7 1 Z")
  // Mermaid sets an inline !important fill on filled circles.
  for (const path of image.querySelectorAll(".junction path, .connector path"))
    path.style.removeProperty("fill")
  placeholder.before(image)
  try {
    linkNotes(image, chart, noteId)
  } catch (error) {
    image.remove()
    throw error
  }
  placeholder.remove()
  figure.classList.remove("loading")
}

export function diagram(chart, node, noteId) {
  function linksFor(item) {
    return (item.footnoteRefs ?? []).map((marker) => {
      const a = node("a", marker)
      a.href = "#" + noteId(marker)
      a.setAttribute("aria-label", "Fußnote " + marker)
      return node("sup", a)
    })
  }
  const figure = node("figure")
  if (chart.title) figure.append(node("figcaption", chart.title, ...linksFor(chart)))
  if (chart.lane) figure.append(node("p", chart.lane))
  const placeholder = node("p")
  figure.append(placeholder)
  for (const text of chart.annotations ?? []) figure.append(node("p", text))
  function render() {
    draw(figure, chart, noteId, placeholder).catch((error) => {
      console.warn("Diagramm konnte nicht angezeigt werden.", error)
      figure.classList.remove("loading")
      const refs = [...chart.nodes, ...(chart.lanes ?? [])].flatMap(linksFor)
      placeholder.append("Diagramm nicht verfügbar.", ...refs)
    })
  }
  figure.className = "loading"
  if (!globalThis.IntersectionObserver) {
    render()
    return figure
  }
  observer ??= new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting || !target.isConnected) continue
      observer.unobserve(target)
      pending.get(target)?.()
      pending.delete(target)
    }
  })
  pending.set(figure, render)
  observer.observe(figure)
  return figure
}
