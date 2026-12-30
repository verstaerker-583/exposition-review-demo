export function sectionLabel(id, title, short = false) {
  if (!title || title === id) return id
  if (/^\p{L}{2,}$/u.test(id) && title.toLowerCase().includes(id.toLowerCase())) return title
  return short ? id : id + " " + title
}

export function node(tag, ...children) {
  const element = document.createElement(tag)
  element.append(...children)
  return element
}

export function select(label, options, value, change) {
  const input = node("select")
  for (const [id, text] of options) input.add(new Option(text, id))
  input.value = value
  input.onchange = () => change(input.value)
  return node("label", label, input)
}

export function editionPicker(editions, edition, route) {
  return select(
    "Fassung",
    editions.map((id) => [id, id]),
    edition,
    (id) => {
      location.hash = route(id)
    },
  )
}

export function table(headers, rows, current) {
  const grid = node("table")
  grid
    .createTHead()
    .insertRow()
    .append(...headers.map((title) => node("th", title)))
  let body
  const column = current ? headers.indexOf(current) : -1
  if (column >= 0) grid.rows[0].cells[column].className = "selectedEdition"
  for (const values of rows) {
    if (!Array.isArray(values)) {
      if (!body || body.querySelector("td")) body = grid.createTBody()
      const heading = node("th", values)
      heading.colSpan = headers.length
      heading.scope = "rowgroup"
      body.insertRow().append(heading)
      continue
    }
    body ??= grid.createTBody()
    const row = body.insertRow()
    values.forEach((value, i) => {
      const cell = row.insertCell()
      cell.append(value)
      if (current) cell.dataset.label = headers[i]
      if (i === column) cell.className = "selectedEdition"
    })
  }
  return div("scroll", grid)
}

export function hyperlink(label, href) {
  return Object.assign(node("a", label), { href })
}

export function button(label, action, pressed) {
  const b = node("button", label)
  b.onclick = action
  if (pressed !== undefined) b.setAttribute("aria-pressed", String(pressed))
  return b
}

export function div(className, ...children) {
  return Object.assign(node("div", ...children), { className })
}
