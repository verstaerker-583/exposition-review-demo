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

const state = {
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
export function sourceAnchor(edition, location) {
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

export function check({
  manual,
  htmlBlock,
  data,
  view,
  node,
  select,
  table,
  labels,
  capabilities,
  page,
  selection,
}) {
  const metrics = { ...labels, pending: "Noch nicht geprüft", checked: "Durchgeführt" }
  const [edition, rule, status, mode, saved, chapter] = selection
  if (page === "check" && data.documents.some((d) => d.id === edition) && Object.hasOwn(metrics, status)) {
    Object.assign(state, {
      edition,
      rule,
      status,
      includeModel: mode !== "local",
      useSaved: saved !== "off",
      chapter: chapter || "",
      focus: "",
    })
  }
  if (page === "comparison" && Object.hasOwn(metrics, edition)) state.status = edition
  if (page === "manual" && data.documents.some((d) => d.id === edition)) state.edition = edition
  state.edition ||= data.documents[0].id
  const root = node("div")
  root.className = "checks " + page
  view.append(root)
  const warning = node(
    "p",
    "Lokales Speichern nicht möglich oder Arbeitsstand in einem anderen Tab geändert. Bitte vor dem Neuladen JSON exportieren.",
  )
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
    const { edition, includeModel, useSaved, group } = state
    const doc = data.documents.find((d) => d.id === edition)
    const outline = flatten(doc.outline)
    const index = new Map(outline.map(([id], i) => [id, i]))
    if (!index.has(state.chapter)) state.chapter = ""
    const { chapter, status } = state
    const prepared = (d) => prepareChecks(d, includeModel, session, useSaved, bookFor(d).imported)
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
        if (page === "manual") history.replaceState(null, "", "#manual/" + v)
        change({ edition: v, chapter: "", focus: "", filter: "" })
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
      const label = node("label", toggle, " Gespeicherte Ergebnisse einbeziehen")
      label.className = "toggle"
      bar.append(label)
    }
    const chapters = select(
      "Kapitel",
      [["", "Alle"], ...outline.map(([id, title]) => [id, id + " " + title])],
      chapter,
      (chapter) => change({ chapter, focus: "" }),
    )
    const controls = node("div")
    controls.className = "checkFilters"
    root.replaceChildren()
    if (page !== "manual") root.append(bar)
    root.append(controls)
    if (message) root.append(node("p", message))
    if (page === "comparison") {
      const metric = status || "checked"
      controls.append(
        chapters,
        select(
          "Ergebnis",
          Object.entries(metrics).filter(([id]) => includeModel || id !== "pending"),
          metric,
          (status) => change({ status, focus: "" }),
        ),
      )
      const sets = data.documents.map((d) => filterChecks(d, prepared(d).rows, { chapter }))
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
            const d = data.documents[i].id
            const link = node("a", metric === "checked" ? count + " / " + tasks.length : count)
            link.href = [
              "#check",
              d,
              code,
              metric,
              includeModel ? "both" : "local",
              useSaved ? "on" : "off",
              chapter,
            ].join("/")
            link.ariaLabel = [d, code, metrics[metric], link.textContent].join(" · ")
            return link
          })
          matrix.push([area.label, code + " · " + capabilities[code][0], ...cells])
        }
      }
      root.append(
        matrix.length
          ? table(["Unterdimension", "Regel", ...data.documents.map((d) => d.id)], matrix)
          : node("p", "Keine Prüfungen für diese Auswahl."),
      )
      return
    }
    const { plans, rows, requests } = prepared(doc)
    const local = rows.filter((r) => r.direct)
    const entriesForDoc = reviewEntries(data, doc, plans, rows, book.records)
    const { sources, latest, current, byId } = entriesForDoc
    function openFinding(entry) {
      Object.assign(state, {
        focus: entry.finding.id,
        group: state.group || (entry.rating === "open" ? "" : "chapter"),
        chapter: "",
        rule: "",
        status: "finding",
      })
    }
    if (page === "manual") {
      manual({ root, doc, picker, findings: current, openFinding })
      return
    }
    function edit(entry, values) {
      Object.assign(entry, values, { clientId, updated: new Date().toISOString() })
      save(book.records.includes(entry) ? book.records : [...book.records, entry])
    }
    function comment(entry) {
      const field = node("textarea")
      field.rows = 2
      field.value = entry.comment
      field.placeholder = "Kommentar (optional)"
      field.setAttribute("aria-label", "Kommentar zu " + entry.finding.location)
      field.oninput = () => edit(entry, { comment: field.value })
      return field
    }
    if (book.blocked) root.prepend(warning)

    if (page === "protocol") {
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
            return draw("Import abgelehnt. Das Protokoll gehört zu einem anderen Prüfstand.")
          const { records, imported } = readProtocol(data, doc, input)
          if (!file.isConnected || state.edition !== edition) return
          const live = [...session.keys()].filter((id) => id.startsWith(edition + "/"))
          if (
            (book.records.length || book.imported || live.length) &&
            !confirm(
              "Arbeitsstand für " +
                edition +
                " einschließlich Ergebnissen, Einstufungen und Kommentaren vollständig ersetzen?",
            )
          )
            return
          save(records, imported)
          for (const id of live) session.delete(id)
          Object.assign(state, { filter: "", focus: "", useSaved: true })
          draw("Prüfprotokoll übernommen.")
        } catch {
          draw("Import abgelehnt. Bitte vollständiges Prüfprotokoll, Regelstand und Fassung prüfen.")
        }
      }
      controls.append(
        picker,
        button("Fassung exportieren (JSON)", download),
        button("JSON importieren", () => file.click()),
        file,
      )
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
      root.append(
        node("p", done + " von " + current.length + " bearbeitet · Export enthält die vollständige Fassung."),
        filters,
      )
      const entries = current.filter((x) => !state.filter || state.filter === x.rating)
      if (entries.length)
        root.append(
          table(
            ["Fundstelle", "Regel", "Einstufung", "Kommentar"],
            entries.map((entry) => {
              const f = entry.finding
              const a = node("a", f.location + (f.target ? " → " + f.target : ""))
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
      else root.append(node("p", "Keine Mangelverdachtsfälle für diese Auswahl."))
      return
    }

    if (state.rule && !rows.some((r) => r.rule === state.rule)) state.rule = ""
    const { rule } = state
    controls.append(
      picker,
      chapters,
      select(
        "Gruppierung",
        [
          ["", "Keine"],
          ["chapter", "Kapitel"],
          ["rule", "Prüfregel"],
        ],
        group,
        (group) => change({ group }),
      ),
    )
    if (rule) {
      const reset = button("Regel " + rule + " ×", () => {
        history.replaceState(null, "", "#check")
        change({ rule: "" })
      })
      reset.className = "ruleFilter"
      reset.title = "Regelfilter entfernen"
      controls.append(reset)
    }
    if (!rule && requests.length) controls.append(button("Alles prüfen", () => prepare(doc)))
    const { counts, visible, total, ids, next } = workList(doc, rows, state, entriesForDoc)
    const summary = node("div")
    summary.className = "actions metrics"
    for (const [key, n] of Object.entries(counts)) {
      if (key !== status && (!n || (key === "checked" && !counts.pending))) continue
      const label =
        key === "finding" && !group && status === "finding"
          ? "Mangelverdacht · " + ids.length + " offen"
          : (metrics[key] ?? "Alle") + " · " + n
      const choice = button(label, () => change({ status: key, focus: "" }), status === key)
      choice.value = key
      summary.append(choice)
    }
    root.append(summary)
    if (total) {
      const progress = node("p", total - ids.length + " von " + total + " bearbeitet")
      progress.className = "progress"
      root.append(progress)
    }
    if (!visible.length) {
      if (!total) {
        if (rule && requests.some((j) => j.task.rule === rule))
          root.append(button("Regel prüfen", () => prepare(doc, [rule])))
        root.append(
          node(
            "p",
            status === "finding"
              ? "Kein Mangelverdacht in der gewählten Ansicht."
              : "Keine Treffer für diese Auswahl.",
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
      box.firstChild.append(" · " + ratings[item.rating])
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
              node(id === source.section ? "h3" : "h4", (id === source.section ? "" : id + " ") + title),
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

    function details(item) {
      const { code, pending, total, local: done } = item
      const box = node("details", node("summary", "Prüfdetails · " + code), node("p", data.rules[code]))
      box.className = "ruleText"
      const method = { local: "Lokal", mixed: "Lokal + Modell", model: "Modell" }[item.mode]
      const models = new Set(rows.filter((r) => r.rule === code && !r.direct && r.model).map((r) => r.model))
      box.append(node("small", [method, ...models].join(" · ")))
      const r = latest(code)
      if (r) {
        const [, batch, note] = capabilities[code]
        if (r.batch === batch && note) box.append(node("p", note))
      }
      if (total > done) box.append(button(pending ? "Prüfen" : "Erneut prüfen", () => prepare(doc, [code])))
      return box
    }
    function entry(r) {
      const badge = node("span", r.pending ? metrics.pending : labels[r.resultClass])
      badge.className = r.pending ? "pending" : "status " + r.resultClass
      const target = r.target
        ?.split(" · ")
        .filter((t) => index.has(t))
        .join(", ")
      const title =
        section(r.location) + (target ? (r.scope === "contradictions" ? " ↔ " : " → ") + target : "")
      const box = node("details", node("summary", title + " · ", badge))
      box.dataset.path = r.id
      box.className = "case"
      if (!group) box.name = "worklist"
      boxes.set(r.id, box)
      box.ontoggle = () => {
        if (!box.open || box.children.length > 1) return
        box.append(node("h3", capabilities[r.rule][0]))
        if (session.has(r.id)) box.append(node("small", "Modellergebnis dieser Sitzung"))
        if (r.reason) box.append(node("p", r.reason))
        const quotes = sources(r)
        if (quotes.length) {
          const excerpts = node("details", node("summary", "Textstellen"))
          excerpts.open = r.resultClass === "finding"
          for (const s of quotes) {
            const where = s.location ?? s.section
            const link = node("a", where)
            link.href = "#" + sourceAnchor(edition, where)
            link.title = "Im Handbuch öffnen"
            link.onclick = () => {
              state.focus = r.id
            }
            excerpts.append(node("small", link), quote(s))
          }
          box.append(excerpts)
        } else box.append(node("small", r.location))
        if (group !== "rule") box.append(details(ruleInfo(rows, r.rule)))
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
          const b = branch(parent, c.id + " " + c.title)
          b.append(...c.own.map(entry))
          nest(b, c.nested)
        }
      }
      for (const d of checkTree(doc, data.dimensions, rows, { chapter, rule, status })) {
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
        if (list.length) branch(root, id + " " + title).append(...list.map(entry))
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
        node("h2", doc.id + " prüfen"),
        node("p", done + " bereits lokal ausgewertet · " + remote.length + " Modellanfragen"),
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
            " · alle Kapitel der ausgewählten Regeln.",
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
              " · ca. 3 Zeichen pro Eingabetoken und 512 Ausgabetoken je Anfrage. Tatsächliche Kosten können abweichen."
            : "Modell auswählen"
        }
        price.before(
          select("Modell", [["", "Auswählen"], ...models.map((m) => [m.id, m.id])], model, estimate),
        )
        price.after(
          node(
            "p",
            "Beim Start gehen Textstellen und Prüfaufträge über OpenRouter an den Modellanbieter. Abbruch stoppt weitere Anfragen. Bereits versandte können Kosten verursachen.",
          ),
          node("label", "OpenRouter API-Schlüssel", key),
        )
        estimate(model)
      } catch {
        price.textContent = "Modellpreise nicht verfügbar. Kein Start möglich."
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
          draw(
            remote.length +
              " Modellanfragen abgeschlossen. Neue Ergebnisse bleiben bis zum Neuladen sichtbar.",
          )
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
            "Prüfung fehlgeschlagen. Weitere Anfragen wurden gestoppt. Bereits versandte Anfragen können Kosten verursachen.",
          )
        }
      }
    }
  }
  draw()
}
