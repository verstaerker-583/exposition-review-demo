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
        lineColor: "#475e6e",
        edgeLabelBackground: "#ffffff",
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
      "class " + id + " " + n.type,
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
  for (const e of chart.edges) {
    const arrow =
      e.lineStyle === "dashed"
        ? chart.directed === false
          ? "-.-"
          : "-.->"
        : chart.directed === false
          ? "---"
          : "-->"
    const label = e.label ? '|"' + escapeLabel(e.label) + '"|' : ""
    lines.push(ids.get(e.from) + " " + arrow + label + " " + ids.get(e.to))
  }
  return [
    ...lines,
    "classDef decision fill:#fff3ce,stroke:#94620c,color:#402d0e",
    "classDef documents fill:#eaf3ff,stroke:#52749a,color:#16385a",
    "classDef junction fill:#2b485b,stroke:#2b485b",
    "classDef start,terminal,connector fill:#154762,stroke:#154762,color:#fff",
    "classDef subroutine,process fill:#e0f6f0,stroke:#247465,color:#0a413b",
  ].join("\n")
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

async function draw(figure, chart, steps, node, noteId) {
  const api = await mermaid()
  if (!figure.isConnected) return
  const { svg } = await api.render("chart" + ++serial, mermaidSource(chart))
  if (!figure.isConnected) return
  const image = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement
  if (image.localName !== "svg" || image.querySelector("script,foreignObject,a")) throw Error("SVG")
  const zoom = node("button")
  zoom.setAttribute("aria-label", chart.title + " vergrößern")
  const drawing = node("div", zoom, image)
  drawing.className = "drawing"
  zoom.onclick = () => {
    const close = node("button", "Schließen")
    const dialog = node("dialog", close)
    dialog.setAttribute("aria-label", chart.title)
    drawing.style.height = drawing.offsetHeight + "px"
    image.style.width = Math.ceil(image.viewBox.baseVal.width * 1.5) + "px"
    dialog.append(image)
    function restore() {
      image.onclick = null
      drawing.append(image)
      image.style.removeProperty("width")
      drawing.style.removeProperty("height")
      dialog.remove()
    }
    close.onclick = () => dialog.close()
    dialog.onclose = restore
    image.onclick = (event) => {
      image.onclick = null
      if (event.target.closest("a")) {
        dialog.onclose = null
        dialog.close()
        restore()
      } else dialog.close()
    }
    figure.append(dialog)
    dialog.showModal()
  }
  steps.before(drawing)
  try {
    linkNotes(image, chart, noteId)
  } catch (error) {
    drawing.remove()
    throw error
  }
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
  const separator = chart.directed === false ? " – " : " → "
  const steps = node("ul")
  const figure = node("figure", node("figcaption", chart.title, ...linksFor(chart)), steps)
  if (chart.lane) steps.before(node("p", chart.lane))
  const lanes = new Map((chart.lanes ?? []).map((lane) => [lane.text ?? lane, lane]))
  const names = new Map(
    chart.nodes.map((n) => [
      n.id,
      nodeLabel(n) || (n.footnoteRefs ? "Fußnote " + n.footnoteRefs.join(", ") : "Verbindung " + n.id),
    ]),
  )
  for (const n of chart.nodes) {
    const group = chart.groups?.find((g) => g.members.includes(n.id) || g.parent === n.id)
    const links = chart.edges
      .filter((e) => e.from === n.id)
      .map((e) =>
        [e.label, e.lineStyle === "dashed" ? "gestrichelt" : "", names.get(e.to)]
          .filter(Boolean)
          .join(separator),
      )
    steps.append(
      node(
        "li",
        [n.lane || group?.label, names.get(n.id), links.join(" · ")].filter(Boolean).join(separator),
      ),
    )
  }
  for (const text of chart.annotations ?? []) figure.append(node("p", text))
  if (!globalThis.IntersectionObserver) return figure
  observer ??= new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting || !target.isConnected) continue
      observer.unobserve(target)
      pending.get(target)?.()
      pending.delete(target)
    }
  })
  figure.className = "loading"
  steps.className = "chartText"
  pending.set(figure, () =>
    draw(figure, chart, steps, node, noteId).catch((error) => {
      console.warn("Diagramm konnte nicht angezeigt werden.", error)
      figure.classList.remove("loading")
      steps.classList.remove("chartText")
      chart.nodes.forEach((n, i) =>
        steps.children[i].append(...linksFor(n), ...linksFor(lanes.get(n.lane) ?? {})),
      )
    }),
  )
  observer.observe(figure)
  return figure
}
