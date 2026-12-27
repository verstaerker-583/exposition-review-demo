import { mermaidSource, raised } from "./mermaid-codec.js"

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
        subGraphTitleMargin: { top: 6, bottom: 26 },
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
  for (const span of image.querySelectorAll("text:not(:has(tspan)), tspan:not(:has(tspan))")) {
    const parts = span.textContent.split(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/u)
    if (parts.length === 1) continue
    span.replaceChildren(
      ...parts.map((part) => {
        if (!markers.has(part)) return part
        const ref = document.createElementNS(image.namespaceURI, "tspan")
        ref.classList.add("reference")
        ref.textContent = part
        return ref
      }),
    )
  }
  for (const label of image.querySelectorAll("text")) {
    for (const ref of label.querySelectorAll(".reference")) {
      const token = ref.textContent
      const marker = markers.get(token)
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
      if (label.hasAttribute("transform")) link.setAttribute("transform", label.getAttribute("transform"))
      link.append(hit)
      label.parentNode.append(link)
    }
  }
  if (image.querySelectorAll("a").length !== refs.length) throw Error("Fußnoten")
}

// Mermaid can size lanes before wrapping titles or laying out nested groups.
// Fit the frames to the rendered content without moving nodes or edges.
function fitLanes(image) {
  const lanes = Array.from(image.querySelectorAll(".cluster.swimlane"), (lane) => {
    const body = lane.querySelector(".swimlane-body")
    const label = lane.querySelector(".swimlane-label")
    return { body, label, title: lane.querySelector(".swimlane-title"), box: label.getBBox() }
  })
  if (!lanes.length) return
  const bounds = image.getBBox()
  const bottom = bounds.y + bounds.height
  const divider = Math.min(...lanes.map(({ body }) => body.y.baseVal.value)) - 6
  const height = Math.max(...lanes.map(({ box }) => box.height)) + 12
  for (const { body, label, title, box } of lanes) {
    body.setAttribute("y", divider)
    body.setAttribute("height", bottom - divider)
    title.setAttribute("y", divider - height)
    title.setAttribute("height", height)
    const x = title.x.baseVal.value + (title.width.baseVal.value - box.width) / 2 - box.x
    const y = divider - (height + box.height) / 2 - box.y
    label.setAttribute("transform", `translate(${x},${y})`)
  }
  const view = image.viewBox.baseVal
  view.y = divider - height - 8
  view.height = bottom + 8 - view.y
  image.setAttribute("height", view.height)
}

async function draw(figure, chart, noteId, placeholder) {
  const api = await mermaid()
  if (!figure.isConnected) return
  const chartId = "chart" + ++serial
  const { svg } = await api.render(chartId, mermaidSource(chart))
  if (!figure.isConnected) return
  const image = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement
  if (image.localName !== "svg" || image.querySelector("script,foreignObject,a")) throw Error("SVG")
  image.setAttribute("width", image.viewBox.baseVal.width)
  if (chart.lanes?.length) image.setAttribute("aria-roledescription", "swimlane")
  else for (const title of image.querySelectorAll(".cluster-label")) image.append(title)
  // Keep the routed lines but remove the layout anchors at open ends.
  for (const anchor of image.querySelectorAll(".node.openEnd")) {
    // Mermaid stops at the circle perimeter. Start outgoing lines at its center.
    const id = anchor.dataset.id
    const { e, f } = anchor.transform.baseVal.consolidate().matrix
    for (const line of image.querySelectorAll(`.flowchart-link[data-id^="L_${id}_"] > path:not(.marker)`))
      line.setAttribute("d", line.getAttribute("d").replace(/^M[-.0-9]+,[-.0-9]+/, `M${e},${f}`))
    anchor.remove()
  }
  for (const path of image.querySelectorAll(".connector path"))
    path.setAttribute("d", "M-7 -7 H7 V1 L0 7 L-7 1 Z")
  placeholder.before(image)
  try {
    fitLanes(image)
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
  const placeholder = node("p")
  figure.append(placeholder)
  for (const item of chart.legend ?? []) {
    const legend = node("p", "= " + item.label)
    legend.className = "chart-legend " + item.class
    figure.append(legend)
  }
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
