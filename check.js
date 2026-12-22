import {
  prepareChecks,
  checkTree,
  ruleInfo,
  filterChecks,
  comparisonCount,
  responseFormat,
  modelResult,
  flatten,
  ratings,
  reviewEntries,
  readProtocol,
  protocolResults,
  workList,
} from "./review.js"

export const session = new Map()
const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/"
const REQUEST_OPTIONS = { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" }
let model = "qwen/qwen3.5-27b"
const section = (text) => text?.split(" · ")[0]
const money = (value) => value.toLocaleString("de", { maximumSignificantDigits: 4 }) + " USD"

const EDITION_KEY = "exposition-review.edition"
function defaultEdition(documents) {
  try {
    const saved = localStorage.getItem(EDITION_KEY)
    if (documents.some((d) => d.id === saved)) return saved
  } catch {
    // Storage is optional.
  }
  return documents.reduce((latest, d) => (d.date > latest.date ? d : latest)).id
}

function comparisonPair(documents, doc) {
  const family = (id) => id.replace(/-[^-]+$/, "")
  const revisions = documents
    .filter((d) => family(d.id) === family(doc.id))
    .sort((a, b) => a.date.localeCompare(b.date))
  const start = Math.max(0, revisions.indexOf(doc) - 1)
  return revisions.slice(start, start + 2)
}

const state = {
  allEditions: false,
  edition: "",
  chapter: "",
  status: "finding",
  group: "",
  rule: "",
  includeModel: false,
  useSaved: true,
  filter: "",
  focus: "",
}
const labels = {
  finding: "Mangelverdacht",
  clear: "Unauffällig",
  technical: "Nicht prüfbar",
  failed: "Prüfung fehlgeschlagen",
}
const capabilities = {
  C01: [
    "Widersprüchliche Angaben",
    "48",
    "Widersprechen sich Werte, Fristen oder Zuordnungen für denselben Sachverhalt?",
    "Schwerpunkt sind Empfänger, Versandwege und Fristen.",
  ],
  C02: [
    "Widersprüchliche Vorgaben",
    "45",
    "Schließen sich Zuständigkeiten, Befugnisse oder Verfahrensvorgaben unter denselben Bedingungen aus?",
  ],
  C03: [
    "Fehlendes Verweisziel",
    "08",
    "Gibt es den genannten Abschnitt in dieser Fassung?",
    "Bei mehrdeutigen Formularnummern bleibt das Ziel offen.",
  ],
  C04: [
    "Unpassendes Verweisziel",
    "51",
    "Enthält der Zielabschnitt die angekündigte Information oder das benötigte Verfahren?",
    "Prüfen Sie Diagramme und mehrteilige Verweise auch bei unauffälligem Ergebnis.",
  ],
  H01: [
    "Unvollständige Angaben",
    "18",
    "Stimmt die Zahl der angekündigten Listeneinträge und Diagramme? Sind die angekündigten Tabellenfelder ausgefüllt?",
  ],
  H02: [
    "Fehlende Zahlenwerte",
    "20",
    "Fehlen erforderliche Zahlenwerte oder bleibt ein Grenzwert ohne Zuordnung?",
    "Geprüft werden kurze, ausdrücklich vollständige Fallunterscheidungen. Zuständigkeiten sind ausgenommen.",
  ],
  H03: [
    "Unterbrochene Prozesspfade",
    "23",
    "Sind alle Schritte im bestätigten Diagramm erreichbar? Fehlen Ausgänge oder bleiben Anschlüsse offen?",
    "Geprüft werden kurze Diagramme mit Schleifen, fehlendem Nein-Zweig oder vorgeschriebenem Rückweg.",
  ],
  H04: [
    "Unklare Prozessübergänge",
    "26",
    "Sind die Voraussetzungen für den nächsten Schritt auch auf alternativen Wegen erfüllt?",
    "Die lokale Prüfung umfasst kurze Genehmigungsabläufe ohne Diagramme.",
  ],
}

function sourceAnchor(edition, location) {
  const [id, part] = location.split(" · ")
  const block = /^Block ([0-9]+)$/.exec(part)?.[1]
  return ["manual", edition, id, block].filter(Boolean).join("/")
}

const clientId = (() => {
  const key = "exposition-review.clientId"
  try {
    const id = localStorage.getItem(key) ?? crypto.randomUUID()
    localStorage.setItem(key, id)
    return id
  } catch {
    return crypto.randomUUID()
  }
})()
const books = new Map()
function bookFor(doc) {
  if (books.has(doc.id)) return books.get(doc.id)
  // Keep the storage key stable for existing comments and ratings.
  const key = "exposition-review.v1." + doc.id
  let raw = null,
    records = [],
    blocked = false,
    imported = null
  try {
    raw = localStorage.getItem(key)
    if (raw) {
      const value = JSON.parse(raw)
      records = Array.isArray(value) ? value : value.records
      if (value.basis === doc.basis && value.imported) imported = new Map(value.imported)
    }
    if (!Array.isArray(records) || records.some((r) => !r?.finding?.id || !Object.hasOwn(ratings, r.rating)))
      throw Error()
  } catch {
    blocked = true
    records = []
    imported = null
  }
  const book = {
    records,
    imported,
    blocked,
    save(next, replacement = book.imported) {
      try {
        if (blocked || localStorage.getItem(key) !== raw) throw Error()
        const value = JSON.stringify({
          basis: doc.basis,
          records: next,
          imported: replacement ? [...replacement] : null,
        })
        localStorage.setItem(key, value)
        raw = value
      } catch {
        book.blocked = true
      }
      book.imported = replacement
      book.records = next
    },
  }
  books.set(doc.id, book)
  return book
}

function prepared(doc) {
  return prepareChecks(doc, state.includeModel, session, state.useSaved, bookFor(doc).imported)
}
function openFinding(entry) {
  Object.assign(state, {
    edition: entry.finding.edition,
    focus: entry.finding.id,
    chapter: "",
    rule: "",
    status: "finding",
  })
}
export function markFindings(manual, nodes, data, node) {
  const doc = data.documents.find((d) => d.id === manual.id)
  if (!doc || manual.versionDate !== doc.date) return
  const shape = (items) => items.map((s) => [s.id, s.title, shape(s.children ?? [])])
  if (JSON.stringify(shape(manual.sections)) !== JSON.stringify(doc.outline)) return
  const { plans, rows } = prepared(doc)
  const { current } = reviewEntries(data, doc, plans, rows, [])
  for (const entry of current) {
    const f = entry.finding
    const marked = new Set()
    for (const where of [f.location, ...f.sources.map((s) => s.location), f.target]) {
      const target = nodes.get(sourceAnchor(doc.id, where)) ?? nodes.get(sourceAnchor(doc.id, section(where)))
      if (!target || marked.has(target)) continue
      marked.add(target)
      const link = node("a", f.rule + " · Mangelverdacht")
      link.href = "#check"
      link.onclick = () => openFinding(entry)
      link.className = "marker"
      target.append(link)
    }
  }
}

export function check({
  context,
  sectionLabel,
  htmlBlock,
  data,
  view,
  node,
  select,
  table,
  page,
  selection,
}) {
  const metrics = { ...labels, pending: "Ausstehend", checked: "Durchgeführt" }
  function route(page, { edition, rule, status, includeModel, useSaved, chapter, group, filter }) {
    return [
      "#" + page,
      edition,
      rule,
      status,
      includeModel ? "both" : "local",
      useSaved ? "on" : "off",
      chapter,
      group,
      filter,
    ].join("/")
  }
  const [edition, rule, status, mode, saved, chapter, group, filter] = selection
  if (data.documents.some((d) => d.id === edition) && (status === "" || Object.hasOwn(metrics, status))) {
    Object.assign(state, {
      edition,
      rule,
      status,
      includeModel: mode === "both",
      useSaved: saved !== "off",
      chapter: chapter || "",
      group: ["chapter", "rule"].includes(group) ? group : "",
      filter: Object.hasOwn(ratings, filter) ? filter : "",
      focus: "",
    })
  }
  if (page === "comparison" && Object.hasOwn(metrics, edition)) state.status = edition
  if (!edition && data.documents.some((d) => d.id === context.edition) && state.edition !== context.edition)
    Object.assign(state, { edition: context.edition, chapter: "", focus: "", filter: "" })
  state.edition ||= defaultEdition(data.documents)
  const root = node("div")
  root.className = "checks " + page
  view.append(root)
  const warning = node("p", "Änderungen nicht gespeichert. Exportieren Sie das Protokoll vor dem Neuladen.")
  warning.setAttribute("role", "alert")
  function button(label, action, pressed) {
    const b = node("button", label)
    b.onclick = action
    if (pressed !== undefined) b.setAttribute("aria-pressed", String(pressed))
    return b
  }
  function change(values) {
    Object.assign(state, values)
    draw()
  }
  function draw(message = "") {
    const { edition, includeModel, useSaved } = state
    if (context.edition !== edition || !root.childElementCount) {
      context.edition = edition
      try {
        localStorage.setItem(EDITION_KEY, edition)
      } catch {
        // The current URL still retains the selection.
      }
    }
    const doc = data.documents.find((d) => d.id === edition)
    const outline = flatten(doc.outline)
    const index = new Map(outline.map(([id], i) => [id, i]))
    function locationLabel(value) {
      return value
        .split(" · ")
        .map((id) => sectionLabel(id, outline[index.get(id)]?.[1] ?? id, true))
        .join(" · ")
    }
    if (!index.has(state.chapter)) state.chapter = ""
    const { chapter, status } = state
    function syncRoute() {
      const hash = route(page, state)
      if (location.hash !== hash) history.replaceState(null, "", hash)
    }
    const book = bookFor(doc)
    const save = (records, imported) => {
      book.save(records, imported)
      if (book.blocked) root.prepend(warning)
    }
    const picker = select(
      "Fassung",
      data.documents.map((d) => [d.id, d.id]),
      edition,
      (v) => {
        change({ edition: v, chapter: "", rule: "", focus: "", filter: "" })
      },
    )
    const mode = node("div")
    mode.className = "mode"
    for (const enabled of [false, true])
      mode.append(
        button(
          enabled ? "Lokal + Modell" : "Lokal",
          () =>
            change({ includeModel: enabled, status: !enabled && status === "pending" ? "finding" : status }),
          includeModel === enabled,
        ),
      )
    const bar = node("div", mode)
    bar.className = "row"
    if (includeModel) {
      const toggle = node("input")
      toggle.type = "checkbox"
      toggle.checked = useSaved
      toggle.onchange = () => change({ useSaved: toggle.checked })
      const label = node("label", toggle, " Gespeicherte Modellergebnisse")
      label.className = "toggle"
      bar.append(label)
    }
    const chapters = select(
      "Kapitel",
      [["", "Alle"], ...outline.map(([id, title]) => [id, sectionLabel(id, title)])],
      chapter,
      (chapter) => change({ chapter, focus: "" }),
    )
    const controls = node("div")
    controls.className = "checkFilters"
    root.replaceChildren()
    root.append(controls, bar)
    if (message) root.append(node("p", message))
    if (page === "comparison") {
      syncRoute()
      const metric = status || "checked"
      controls.append(
        picker,
        chapters,
        select(
          "Ergebnis",
          Object.entries(metrics).filter(([id]) => includeModel || id !== "pending"),
          metric,
          (status) => change({ status, focus: "" }),
        ),
      )
      const pair = comparisonPair(data.documents, doc)
      if (pair.length < data.documents.length)
        bar.append(
          button("Alle Fassungen", () => change({ allEditions: !state.allEditions }), state.allEditions),
        )
      const documents = state.allEditions ? data.documents : pair
      const sets = documents.map((d) => filterChecks(d, prepared(d).rows, { chapter }))
      const matrix = []
      for (const area of data.dimensions) {
        for (const code of new Set(
          sets
            .flat()
            .filter((r) => r.scope === area.id)
            .map((r) => r.rule),
        )) {
          const cells = sets.map((rows, i) => {
            const tasks = rows.filter((r) => r.rule === code)
            const count = comparisonCount(tasks, metric)
            if (count === null) return "–"
            const d = documents[i].id
            const link = node("a", metric === "checked" ? count + " / " + tasks.length : count)
            link.href = route("check", {
              ...state,
              edition: d,
              rule: code,
              status: metric,
              group: "",
              filter: "",
            })
            link.ariaLabel = [d, code, metrics[metric], link.textContent].join(" · ")
            return link
          })
          matrix.push([area.label, code + " · " + capabilities[code][0], ...cells])
        }
      }
      root.append(
        matrix.length
          ? table(["Unterdimension", "Regel", ...documents.map((d) => d.id)], matrix, edition)
          : node("p", "Keine passenden Prüfungen."),
      )
      return
    }
    const { plans, rows, requests: jobs } = prepared(doc)
    const entriesForDoc = reviewEntries(data, doc, plans, rows, book.records)
    const { sources, latest, current, byId } = entriesForDoc
    const focused = byId.get(state.focus)
    if (page === "check" && focused && focused.rating !== "open" && !state.group) state.group = "chapter"
    const { group } = state
    function edit(entry, values) {
      Object.assign(entry, values, { clientId, updated: new Date().toISOString() })
      save(book.records.includes(entry) ? book.records : [...book.records, entry])
    }
    function comment(entry) {
      const field = node("textarea")
      field.rows = 2
      field.value = entry.comment
      field.placeholder = "Kommentar (optional)"
      field.setAttribute("aria-label", "Kommentar zu " + locationLabel(entry.finding.location))
      field.oninput = () => edit(entry, { comment: field.value })
      return field
    }
    if (book.blocked) root.prepend(warning)

    if (page === "protocol") {
      syncRoute()
      function report() {
        const all = prepareChecks(doc, true, session, true, book.imported)
        const { current, latest } = reviewEntries(data, doc, all.plans, all.rows, book.records)
        return {
          basis: doc.basis,
          clientId,
          exportedAt: new Date().toISOString(),
          edition,
          date: doc.date,
          results: protocolResults(all.rows, latest),
          records: current,
          previous: book.records.filter((x) => !current.includes(x)),
        }
      }
      function download() {
        const a = node("a")
        a.href = URL.createObjectURL(
          new Blob([JSON.stringify(report(), null, 2)], { type: "application/json" }),
        )
        a.download = "review-protocol-" + edition + ".json"
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 10000)
      }
      const file = node("input")
      file.type = "file"
      file.accept = ".json,application/json"
      file.hidden = true
      file.onchange = async () => {
        if (!file.files.length) return
        try {
          const selected = file.files[0]
          file.value = ""
          const input = JSON.parse(await selected.text())
          if (input?.edition === edition && input.basis !== doc.basis)
            return draw("Import abgelehnt. Das Protokoll hat einen anderen Prüfstand.")
          const { records, imported } = readProtocol(data, doc, input)
          if (!file.isConnected || state.edition !== edition) return
          const live = [...session.keys()].filter((id) => id.startsWith(edition + "/"))
          if (
            (book.records.length || book.imported || live.length) &&
            !confirm("Ergebnisse, Einstufungen und Kommentare für " + edition + " vollständig ersetzen?")
          )
            return
          save(records, imported)
          for (const id of live) session.delete(id)
          Object.assign(state, { filter: "", focus: "", useSaved: true })
          draw("Protokoll importiert.")
        } catch {
          draw("Import abgelehnt. Prüfen Sie Datei, Fassung und Regelstand.")
        }
      }
      controls.append(picker)
      const filters = node(
        "div",
        button("Alle · " + current.length, () => change({ filter: "" }), !state.filter),
      )
      filters.className = "actions"
      for (const [key, label] of Object.entries(ratings)) {
        const n = current.filter((e) => e.rating === key).length
        if (n || state.filter === key)
          filters.append(button(label + " · " + n, () => change({ filter: key }), state.filter === key))
      }
      const done = current.filter((e) => e.rating !== "open").length
      root.append(node("p", done + " von " + current.length + " bearbeitet"), filters)
      const entries = current.filter((x) => !state.filter || state.filter === x.rating)
      if (entries.length)
        root.append(
          table(
            ["Fundstelle", "Regel", "Einstufung", "Kommentar"],
            entries.map((entry) => {
              const f = entry.finding
              const a = node(
                "a",
                locationLabel(f.location) + (f.target ? " → " + locationLabel(f.target) : ""),
              )
              a.href = "#check"
              a.onclick = () => openFinding(entry)
              const choice = select("Einstufung", Object.entries(ratings), entry.rating, (rating) => {
                edit(entry, { rating })
                draw()
              })
              choice.className = "rating"
              return [a, f.rule, choice, comment(entry)]
            }),
          ),
        )
      else root.append(node("p", "Keine passenden Verdachtsfälle."))
      const transfer = node(
        "div",
        button("JSON exportieren", download),
        button("JSON importieren", () => file.click()),
        file,
      )
      transfer.className = "actions"
      root.append(
        transfer,
        node("small", "Der Export umfasst alle Ergebnisse und Einstufungen dieser Fassung."),
      )
      return
    }

    if (state.rule && !rows.some((r) => r.rule === state.rule)) state.rule = ""
    syncRoute()
    const { rule } = state
    const scope = filterChecks(doc, rows, { chapter, rule })
    const taskIds = new Set(scope.map((r) => r.id))
    const requests = jobs.filter((j) => taskIds.has(j.task.id))
    const local = scope.filter((r) => r.direct)
    controls.append(
      picker,
      chapters,
      select(
        "Gruppierung",
        [
          ["", "Keine"],
          ["chapter", "Kapitel"],
          ["rule", "Prüfdimension"],
        ],
        group,
        (group) => change({ group, focus: "" }),
      ),
    )
    if (rule) {
      const reset = button("Regel " + rule + " ×", () => change({ rule: "", focus: "" }))
      reset.className = "ruleFilter"
      reset.title = "Regelfilter entfernen"
      controls.append(reset)
    }
    if (!rule && requests.length)
      controls.append(
        button(requests.some((job) => job.pending) ? "Ausstehende prüfen" : "Alle erneut prüfen", () =>
          prepare(doc),
        ),
      )
    const { counts, visible, total, ids, next } = workList(doc, scope, { status, group }, entriesForDoc)
    const summary = node("div")
    summary.className = "actions metrics"
    for (const [key, n] of Object.entries(counts)) {
      if (key !== status && (!n || (key === "checked" && !counts.pending))) continue
      const label = (metrics[key] ?? "Alle") + " · " + n
      const choice = button(label, () => change({ status: key, focus: "" }), status === key)
      choice.value = key
      if (key === "finding") summary.prepend(choice)
      else summary.append(choice)
    }
    root.append(summary)
    if (total) {
      const progress = node("p", total - ids.length + " von " + total + " bearbeitet")
      progress.className = "progress"
      root.append(progress)
    }
    if (!visible.length) {
      if (total) {
        const link = node("a", "Prüfprotokoll öffnen →")
        link.href = route("protocol", { ...state, filter: "" })
        root.append(node("p", "Alle Mangelverdachtsfälle dieser Auswahl bearbeitet. ", link))
      } else {
        if (rule && requests.length) root.append(ruleButton(ruleInfo(scope, rule)))
        root.append(
          node(
            "p",
            status !== "finding" || !scope.length
              ? "Keine passenden Ergebnisse."
              : counts.pending || counts.failed || counts.technical
                ? "Bisher kein Mangelverdacht."
                : "Kein Mangelverdacht in dieser Auswahl.",
          ),
        )
      }
      return
    }
    const boxes = new Map()
    function reveal(id) {
      const box = boxes.get(id)
      if (!box) return
      state.focus = id
      for (let el = box; el; el = el.parentElement) if (el.tagName === "DETAILS") el.open = true
      box.firstChild.focus({ preventScroll: true })
      box.scrollIntoView({ block: "start" })
    }
    function evaluate(r, box) {
      const item = byId.get(r.id)
      const actions = node("div")
      actions.className = "actions"
      for (const [key, label] of Object.entries(ratings)) {
        if (key === "open") continue
        const active = key === item.rating
        actions.append(
          button(
            label,
            () => {
              edit(item, { rating: active ? "open" : key })
              change({ focus: active ? r.id : (next(r.id) ?? (group ? r.id : "")) })
            },
            active,
          ),
        )
      }
      box.append(comment(item), actions)
    }
    function quote(source) {
      const text = source.quote || source.text
      const parts = source.incomplete === false && doc.checks.layout?.[source.section]
      if (!parts) return node("blockquote", text)
      const container = node("div")
      container.className = "original"
      let offset = 0,
        last = "",
        sectionId = "",
        part
      const flush = () => {
        if (part) container.append(htmlBlock(part))
        part = null
      }
      for (const [id, length, tag, key] of parts) {
        if (last !== key + tag || sectionId !== id) flush()
        if (sectionId !== id) {
          sectionId = id
          const title = outline[index.get(id)]?.[1]
          if (title)
            container.append(
              node(
                id === source.section ? "h3" : "h4",
                id === source.section ? title : sectionLabel(id, title),
              ),
            )
        }
        const line = text.slice(offset, offset + length)
        offset += length + 1
        if (tag === "p") part = { type: "paragraph", text: line }
        else if (tag === "li") {
          part ??= { type: "list", items: [] }
          part.items.push(line)
        } else {
          part ??= { type: "table", rows: [] }
          part.rows.push(line.split(" | "))
        }
        last = key + tag
      }
      flush()
      return container
    }

    function ruleButton({ code, pending }) {
      return button(pending ? "Regel prüfen" : "Regel erneut prüfen", () => prepare(doc, [code]))
    }
    function details(item) {
      const { code, total, local: done } = item
      const [, batch, question, note] = capabilities[code]
      const box = node("details", node("summary", "Prüfdetails · " + code), node("p", question))
      box.className = "ruleText"
      const method = { local: "Lokal", mixed: "Lokal + Modell", model: "Modell" }[item.mode]
      const models = new Set(scope.filter((r) => r.rule === code && !r.direct && r.model).map((r) => r.model))
      box.append(node("small", [method, ...models].join(" · ")))
      if (note && latest(code)?.batch === batch) box.append(node("p", note))
      if (total > done) box.append(ruleButton(item))
      return box
    }
    function entry(r) {
      const badge = node("span", r.pending ? metrics.pending : labels[r.resultClass])
      badge.className = r.pending ? "pending" : "status " + r.resultClass
      const target = r.target
        ?.split(" · ")
        .filter((t) => index.has(t))
        .map(locationLabel)
        .join(", ")
      const title =
        locationLabel(section(r.location)) +
        (target ? (r.scope === "contradictions" ? " ↔ " : " → ") + target : "")
      const box = node("details", node("summary", title + " · ", badge))
      if (byId.has(r.id)) box.firstChild.append(" · " + ratings[byId.get(r.id).rating])
      box.dataset.path = r.id
      box.className = "case"
      if (!group) box.name = "worklist"
      boxes.set(r.id, box)
      box.ontoggle = () => {
        if (!box.open || box.children.length > 1) return
        box.append(node("h3", capabilities[r.rule][0]))
        if (session.has(r.id)) box.append(node("small", "Modellergebnis · aktuelle Sitzung"))
        if (r.reason) box.append(node("p", r.reason))
        const quotes = sources(r)
        if (quotes.length) {
          const excerpts = node("details", node("summary", "Textstellen"))
          excerpts.open = r.resultClass === "finding"
          for (const s of quotes) {
            const where = s.location ?? s.section
            const link = node("a", locationLabel(where))
            link.href = "#" + sourceAnchor(edition, where)
            link.title = "Im Handbuch öffnen"
            link.onclick = () => {
              state.focus = r.id
            }
            excerpts.append(node("small", link), quote(s))
          }
          box.append(excerpts)
        } else box.append(node("small", locationLabel(r.location)))
        if (group !== "rule") box.append(details(ruleInfo(scope, r.rule)))
        if (byId.has(r.id)) evaluate(r, box)
      }
      box.firstChild.onclick = () => {
        state.focus = r.id
      }
      return box
    }
    function branch(parent, title) {
      const box = node("details", node("summary", title))
      box.className = "branch"
      box.open = true
      parent.append(box)
      return box
    }
    if (group === "rule") {
      function nest(parent, chapters) {
        for (const c of chapters) {
          const b = branch(parent, sectionLabel(c.id, c.title))
          b.append(...c.own.map(entry))
          nest(b, c.nested)
        }
      }
      for (const d of checkTree(doc, data.dimensions, scope, { status })) {
        const parent = branch(root, d.name)
        for (const area of d.areas) {
          const sub = branch(parent, area.name)
          for (const item of area.rules) {
            const b = branch(
              sub,
              item.code + " · " + capabilities[item.code][0] + " (" + item.rows.length + ")",
            )
            b.dataset.path = item.code
            b.append(details(item))
            nest(b, item.chapters)
          }
        }
      }
    } else if (group === "chapter") {
      for (const [id, title] of outline) {
        const list = visible.filter((r) => section(r.location) === id)
        if (list.length) branch(root, sectionLabel(id, title)).append(...list.map(entry))
      }
    } else root.append(...visible.map(entry))
    if (boxes.has(state.focus)) reveal(state.focus)
    else if (status === "finding" && ids.length) boxes.get(ids[0]).open = true
    async function prepare(doc, list) {
      if (!includeModel) return
      const eligible = list ? requests.filter((j) => list.includes(j.task.rule)) : requests
      const missing = eligible.filter((j) => j.pending)
      const remote = missing.length ? missing : eligible
      const done = list ? local.filter((r) => list.includes(r.rule)).length : local.length
      const dialog = node(
        "dialog",
        node("h2", [doc.id, ...(list ?? [])].join(" · ") + " prüfen"),
        node(
          "p",
          (done ? done + " lokal geprüft · " : "") +
            remote.length +
            (remote.length === 1 ? " Modellanfrage" : " Modellanfragen"),
        ),
      )
      root.append(dialog)
      dialog.showModal()
      const abort = new AbortController()
      const stop = button("Schließen", () => dialog.close())
      dialog.onclose = () => {
        abort.abort()
        dialog.remove()
      }
      const price = node("p", "Preise werden geladen …")
      const key = node("input")
      key.type = "password"
      key.autocomplete = "off"
      const start = button("Prüfung starten", run)
      start.disabled = true
      dialog.append(
        node(
          "p",
          (missing.length ? "Nur ausstehende Modellprüfungen" : "Alle Modellprüfungen wiederholen") +
            (chapter ? " · Kapitel " + chapter : " · alle Kapitel"),
        ),
        price,
        start,
        stop,
      )
      try {
        const response = await fetch(OPENROUTER_ENDPOINT + "models", {
          ...REQUEST_OPTIONS,
          signal: abort.signal,
        })
        if (!response.ok) throw Error()
        const models = (await response.json()).data.filter(
          (m) =>
            m.supported_parameters?.includes("structured_outputs") &&
            [m.pricing.prompt, m.pricing.completion, m.pricing.request ?? 0].every(
              (p) => p != null && Number.isFinite(+p) && +p >= 0,
            ),
        )
        const size = remote.reduce(
          (n, j) => n + JSON.stringify(j.task).length + JSON.stringify(responseFormat(j.task)).length,
          0,
        )
        function estimate(id) {
          model = id
          const p = models.find((m) => m.id === id)?.pricing
          start.disabled = !p
          price.textContent = p
            ? "Geschätzt " +
              money((size / 3) * p.prompt + remote.length * (512 * p.completion + Number(p.request ?? 0))) +
              " bei ca. 3 Zeichen je Eingabetoken und 512 Ausgabetoken pro Anfrage. Kosten können abweichen."
            : "Modell auswählen"
        }
        price.before(
          select("Modell", [["", "Auswählen"], ...models.map((m) => [m.id, m.id])], model, estimate),
        )
        price.after(
          node(
            "p",
            "OpenRouter übermittelt Textstellen und Prüfaufträge an den Modellanbieter. Bei Abbruch können gesendete Anfragen Kosten verursachen.",
          ),
          node("label", "API-Schlüssel für OpenRouter", key),
        )
        estimate(model)
      } catch {
        price.textContent = "Modellpreise fehlen. Start nicht möglich."
      }
      async function run() {
        const token = key.value.trim()
        if (!token) {
          key.required = true
          key.value = ""
          key.reportValidity()
          return
        }
        key.value = ""
        key.disabled = start.disabled = true
        const picker = dialog.querySelector("select")
        if (picker) picker.disabled = true
        stop.textContent = "Abbrechen"
        const progress = node("p")
        dialog.append(progress)
        const results = []
        try {
          for (const { task, plan } of remote) {
            if (!dialog.isConnected || !dialog.open) return
            progress.textContent = results.length + 1 + " / " + remote.length
            const response = await fetch(OPENROUTER_ENDPOINT + "chat/completions", {
              ...REQUEST_OPTIONS,
              method: "POST",
              signal: AbortSignal.any([abort.signal, AbortSignal.timeout(90000)]),
              headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
              body: JSON.stringify({
                model,
                temperature: 0,
                max_tokens: 512,
                reasoning: { enabled: false },
                response_format: responseFormat(task),
                provider: { data_collection: "deny", require_parameters: true },
                messages: [{ role: "user", content: JSON.stringify(task) }],
              }),
            })
            if (!response.ok) throw Error()
            const payload = await response.json().catch(() => null)
            results.push({
              ...modelResult(plan, task, payload?.choices?.[0]),
              scope: plan.subdimension,
              model,
              checkedAt: new Date().toISOString(),
            })
          }
          if (!dialog.isConnected || !dialog.open) return
          for (const result of results) session.set(result.id, result)
          dialog.close()
          if (status === "pending") state.status = ""
          draw("Modellprüfung abgeschlossen. Ergebnisse bleiben bis zum Neuladen verfügbar.")
        } catch {
          if (!dialog.isConnected || !dialog.open || abort.signal.aborted) return
          const job = remote[results.length]
          if (!job) throw Error("Fehler bei der Ergebnisanzeige")
          results.push({
            ...modelResult(job.plan, job.task, null, "request"),
            scope: job.plan.subdimension,
            model,
            checkedAt: new Date().toISOString(),
          })
          for (const result of results) session.set(result.id, result)
          dialog.close()
          draw(
            "Prüfung fehlgeschlagen. Keine weiteren Anfragen. Gesendete Anfragen können Kosten verursachen.",
          )
        }
      }
    }
  }
  draw()
}
