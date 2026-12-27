import { resolveMapping } from "./rules/shared.js"

export function normText({ node, basis, mapping, htmlBlock }) {
  const match = resolveMapping(basis, mapping)
  if (!match) return node("p", "Wortlaut nicht verfügbar.")
  const { section, target } = match
  const root = node("div", node("small", [mapping.document, section.title].filter(Boolean).join(" · ")))
  root.className = "normText"
  const notes = []

  function render(part, marker, intro = false) {
    const start = root.childElementCount
    if (part.type === "definition") {
      const { prefix = "", term, suffix = "", definition } = part
      root.append(node("p", prefix, node("dfn", term), suffix, " ", definition.join(" ")))
    } else if (part.content || (part.text && !part.type)) {
      if (part.title && part !== section) root.append(node("p", node("strong", part.title)))
      if (part.text) root.append(node("p", part.text))
      for (const item of part.content ?? []) {
        if (intro && Array.isArray(item)) break
        if (Array.isArray(item)) render(item[1], item[0])
        else render(item)
      }
      if (part.closing) root.append(htmlBlock(part.closing))
      if (part.footnotes) notes.push(...part.footnotes)
    } else root.append(htmlBlock(part))
    if (marker && root.children[start]) root.children[start].prepend(node("strong", marker), " ")
  }

  // Include enclosing lead-ins without bringing unrelated sibling provisions into the excerpt.
  const path = mapping.path ?? []
  for (let i = 0; i < path.length; i++) {
    const parent = i ? resolveMapping(basis, { ...mapping, path: path.slice(0, i) }).target : section
    render(parent, path[i - 1], true)
  }
  render(target, path.at(-1))
  for (const { marker, anchor, text } of notes) {
    if (anchor && !root.textContent.includes(anchor)) continue
    const line = htmlBlock(text)
    line.prepend(marker, " ")
    root.append(line)
  }
  return root
}
