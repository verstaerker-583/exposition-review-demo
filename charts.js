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
const escapeLabel = (text) => text.replace(/[&<>"|{}#\n\r]/gu, (c) => "#" + c.codePointAt(0) + ";")
const nodeLabel = (n) => n.text ?? n.labels?.join(" · ") ?? ""

function mermaidSource(chart) {
  const ids = new Map(chart.nodes.map((n, i) => [n.id, "n" + i]))
  const lines = ["flowchart TB"]
  for (const n of chart.nodes) {
    const id = ids.get(n.id)
    lines.push(
      `${id}@{ shape: ${shapes[n.type]}, label: "${escapeLabel(nodeLabel(n))}" }`,
      "class " + id + " " + n.type,
    )
  }
  const groups = [
    ...(chart.groups ?? []),
    ...(chart.lanes ?? []).map((label) => ({
      label,
      members: chart.nodes.filter((n) => n.lane === label).map((n) => n.id),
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

async function draw(figure, chart, steps, node) {
  const api = await mermaid()
  if (!figure.isConnected) return
  const { svg } = await api.render("chart" + ++serial, mermaidSource(chart))
  const image = node("img")
  image.alt = ""
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
  await image.decode()
  if (!figure.isConnected) return
  const zoom = node("button", image)
  zoom.setAttribute("aria-label", chart.title + " vergrößern")
  zoom.onclick = () => {
    const close = node("button", "Schließen")
    const large = image.cloneNode()
    large.width = Math.ceil(image.naturalWidth * 1.5)
    const dialog = node("dialog", close, large)
    dialog.setAttribute("aria-label", chart.title)
    close.onclick = large.onclick = () => dialog.close()
    dialog.onclose = () => dialog.remove()
    figure.append(dialog)
    dialog.showModal()
  }
  steps.before(zoom)
  figure.classList.remove("loading")
}

export function diagram(chart, node) {
  const separator = chart.directed === false ? " – " : " → "
  const steps = node("ul")
  const figure = node("figure", node("figcaption", chart.title), steps)
  if (chart.lane) steps.before(node("p", chart.lane))
  const names = new Map(chart.nodes.map((n) => [n.id, nodeLabel(n) || "Verbindung " + n.id]))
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
    draw(figure, chart, steps, node).catch((error) => {
      console.warn("Diagramm konnte nicht angezeigt werden.", error)
      figure.classList.remove("loading")
      steps.classList.remove("chartText")
    }),
  )
  observer.observe(figure)
  return figure
}
