import * as engine from "./review.js"
import { resultKey, prepareModel, runModel, modelError } from "./model-client.js"
import { fileStamp, digest, MAX_TOKENS, defaultModel, fetchModels, supportsReview } from "./openrouter.js"
import {
  ruleDefinitions,
  importResults,
  applyResults,
  availableModels,
  assessment,
  restoreAssessments,
  resultId,
  indexById,
  exportResults,
  taskIndex,
  reviewBasis,
  sectionId,
  locationParts,
  outline as manualOutline,
  dimensions,
  rulesFor,
  prepareChecks,
  ruleEnabled,
  checkTree,
  filterChecks,
  comparisonCount,
  modelJob,
  rowsByRule,
  rowsBySection,
  flatten,
  ratings,
  reviewEntries,
  loadResults,
  selectChecks,
} from "./review.js"

export { loadLanguageLists, planDocument } from "./review.js"
const logs = []
async function keysFor(documents, sources) {
  const keys = new Map()
  const docs = indexById(documents)
  for (const { id, records } of sources) {
    const tasks = taskIndex(docs.get(id).checks)
    await Promise.all(
      records.map(async (row) => {
        const { task, plan } = tasks.get(row.id) ?? {}
        if (task && !task.verdict)
          keys.set(resultId(row), await resultKey(modelJob(task, plan.quantities?.[row.id]), row.model))
      }),
    )
  }
  return (task, model) => keys.get(resultId({ id: task.id, model }))
}
export function publishedPlan(doc, selection) {
  if (!selection) return doc
  const omitted = new Set()
  let i = 0
  const plans = doc.checks.plans.map((plan) => ({
    ...plan,
    tasks: plan.tasks.filter((task) => {
      if (selection[i++] === "1") return true
      omitted.add(task.id)
      return false
    }),
  }))
  if (i !== selection.length || /[^01]/.test(selection)) throw Error("Ungültige Prüfauswahl")
  return { ...doc, omitted, checks: { ...doc.checks, plans } }
}

// Keep strict protocol validation for every other task, including unknown IDs.
export function selectProtocol(input, documents) {
  const docs = indexById(documents)
  for (const part of input.documents) {
    const omitted = docs.get(part.id)?.omitted
    if (!omitted) continue
    for (const field of ["records", "local", "assessments"])
      if (Array.isArray(part[field])) part[field] = part[field].filter((r) => !omitted.has(r.id))
  }
}
export async function loadReview(doc, source, bases, coverage) {
  const actual = await digest(reviewBasis(doc.checks))
  const basis = bases[actual] ?? actual
  doc = publishedPlan(doc, coverage?.[actual])
  return importResults({ ...doc, basis }, source, await keysFor([doc], [source]), {
    refresh: true,
  })
}
function download(name, data) {
  const a = document.createElement("a")
  a.href = URL.createObjectURL(
    new Blob([typeof data === "string" ? data : JSON.stringify(data, null, 2)], {
      type: name.endsWith(".jsonl") ? "application/x-ndjson" : "application/json",
    }),
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
let model = defaultModel
const money = (value) => value.toLocaleString("de", { maximumSignificantDigits: 4 }) + " USD"

const RULE_KEY = "exposition-review.disabledRules"
const disabled = new Set()
const unpublished = new Set()
const selection = new Map()
export function initializeRules(released = {}) {
  try {
    const saved = JSON.parse(localStorage.getItem(RULE_KEY) ?? "[]")
    // Older clients stored only explicitly disabled codes.
    for (const [code, value] of Array.isArray(saved)
      ? saved.map((code) => [code, false])
      : Object.entries(saved))
      selection.set(code, value)
  } catch {
    // Selection works in memory when storage is unavailable.
  }
  for (const [code, { version }] of Object.entries(ruleDefinitions)) {
    const missing = released[code] !== version
    if (missing) unpublished.add(code)
    const choice = selection.get(code)
    if (choice === false || (missing && choice !== version)) disabled.add(code)
  }
}
const methods = { local: "Lokal", mixed: "Lokal + KI", model: "KI" }

function resultSelection(status) {
  return { status, group: ["all", "clear", "pending"].includes(status) ? "rule" : "", focus: "" }
}

const state = {
  edition: "",
  chapter: "",
  ...resultSelection("finding"),
  rule: "",
  includeModel: false,
  filter: "",
}
const metrics = {
  finding: "Auffällig",
  failed: "Prüfung fehlgeschlagen",
  technical: "Nicht prüfbar",
  pending: "Ausstehend",
  clear: "Unauffällig",
  all: "Alle",
}
function sourceAnchor(edition, location) {
  const [id, part] = locationParts(location)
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
  const key = "exposition-review.v1." + doc.id
  let raw = null,
    blocked = false,
    notes = new Map(),
    records = [],
    source
  function save() {
    try {
      if (blocked || localStorage.getItem(key) !== raw) throw Error()
      const value = JSON.stringify({ basis: doc.basis, assessments: [...notes.values()] })
      localStorage.setItem(key, value)
      raw = value
    } catch {
      book.blocked = true
    }
  }
  try {
    raw = localStorage.getItem(key)
    const value = JSON.parse(raw)
    if (value?.basis === doc.basis) notes = new Map(value.assessments.map((a) => [resultId(a), a]))
  } catch {
    blocked = true
  }
  const book = {
    blocked,
    get records() {
      if (source !== doc.records) {
        source = doc.records
        try {
          records = restoreAssessments(doc, [...notes.values()])
        } catch {
          book.blocked = true
          records = []
        }
      }
      return records
    },
    update(entry) {
      const id = resultId(entry.finding)
      if (entry.rating !== "open" || entry.comment) notes.set(id, assessment(entry))
      else notes.delete(id)
      source = null
      save()
    },
    replace(entries) {
      notes = new Map(entries.map(assessment).map((a) => [resultId(a), a]))
      source = null
      save()
    },
  }
  books.set(doc.id, book)
  return book
}

function saveProtocol({ documents }) {
  const report = exportResults(
    { documents: documents.map((doc) => ({ ...doc, assessments: bookFor(doc).records })) },
    { protocol: true },
  )
  download("review-protocol_" + fileStamp(new Date(report.exportedAt)) + ".json", report)
}
function prepared(doc) {
  return prepareChecks(doc, state.includeModel, {
    disabled,
    model: state.model,
  })
}
function route(page, { edition, rule, status, includeModel, chapter, group, filter, focus }) {
  const params = new URLSearchParams()
  if (includeModel) {
    params.set("model", "1")
    if (state.model) params.set("source", state.model)
  }
  if (page === "protocol") {
    if (filter) params.set("rating", filter)
  } else {
    if (status !== "finding") params.set("result", status)
    if (chapter) params.set("chapter", chapter)
    if (page === "check") {
      if (rule) params.set("rule", rule)
      if (group !== resultSelection(status).group) params.set("group", group || "none")
      if (focus) params.set("case", focus.slice(edition.length + 1))
    }
  }
  return "#" + page + (page === "comparison" ? "" : "/" + edition) + (params.size ? "?" + params : "")
}
function findingLink({ edition, id }) {
  return route("check", {
    edition,
    ...resultSelection("finding"),
    focus: id,
    includeModel: state.includeModel,
  })
}
export function markFindings(manual, nodes, data, node) {
  const doc = data.documents.find((d) => d.id === manual.id)
  if (!doc || manual.versionDate !== doc.date) return
  if (JSON.stringify(manualOutline(manual.sections)) !== JSON.stringify(doc.outline)) return
  const { current } = reviewEntries(doc, prepared(doc).rows)
  for (const entry of current) {
    const f = entry.finding
    const marked = new Set()
    for (const where of [f.location, ...f.sources.map((s) => s.location), f.target]) {
      const target =
        nodes.get(sourceAnchor(doc.id, where)) ?? nodes.get(sourceAnchor(doc.id, sectionId(where)))
      if (!target || marked.has(target)) continue
      marked.add(target)
      const link = node("a", f.rule + " · " + metrics.finding)
      link.href = findingLink(f)
      link.className = "marker"
      target.append(link)
    }
  }
}

export function catalog({ context, view, node, table, lists }) {
  const root = node("div")
  root.className = "checks catalog"
  view.replaceChildren(root)
  const warning = node("p", "Änderungen im Browser nicht gespeichert.")
  warning.setAttribute("role", "alert")
  let group
  for (const area of dimensions) {
    const codes = rulesFor(area.id)
    if (!codes.length) continue
    if (group !== area.group) root.append(node("h2", (group = area.group)))
    const items = node("ul")
    items.setAttribute("role", "list")
    root.append(node("h3", area.label), items)
    for (const code of codes) {
      const { name, question, explanation, mode } = ruleDefinitions[code]
      const box = node("input")
      box.type = "checkbox"
      box.value = code
      box.checked = !disabled.has(code)
      box.setAttribute("aria-label", code + " · " + name)
      const link = node("a", code + " · " + name)
      const url = route("check", {
        edition: context.edition || state.edition,
        chapter: state.chapter,
        rule: code,
        ...resultSelection("auto"),
        includeModel: state.includeModel,
      })
      if (box.checked) link.href = url
      box.onchange = () => {
        if (box.checked) {
          disabled.delete(code)
          link.href = url
        } else {
          disabled.add(code)
          link.removeAttribute("href")
        }
        try {
          if (!box.checked) selection.set(code, false)
          else if (unpublished.has(code)) selection.set(code, ruleDefinitions[code].version)
          else selection.delete(code)
          localStorage.setItem(RULE_KEY, JSON.stringify(Object.fromEntries(selection)))
        } catch {
          if (!warning.isConnected) root.prepend(warning)
        }
      }
      const item = node(
        "li",
        box,
        node("strong", link),
        node("small", methods[mode]),
        node("p", question),
        node("p", node("em", explanation)),
      )
      if (unpublished.has(code))
        item.append(node("p", "Diese Regelversion ist für die Demo noch nicht freigegeben."))
      items.append(item)
      const list = lists[code]
      if (list?.rows.length) {
        item.append(
          node("details", node("summary", list.title + " · " + code), table(list.headers, list.rows)),
        )
      }
    }
  }
}
export function check({
  allResults,
  replace,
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
  query,
}) {
  const [edition] = selection
  const params = new URLSearchParams(query)
  const known = (id) => data.editions.includes(id)
  if (known(edition) || query !== undefined) {
    const result = params.get("result")
    const group = params.get("group")
    const rating = params.get("rating")
    Object.assign(state, {
      ...resultSelection(Object.hasOwn(metrics, result) ? result : "finding"),
      edition: known(edition) ? edition : state.edition,
      includeModel: params.get("model") === "1",
      model: params.get("source") ?? "",
      chapter: params.get("chapter") ?? "",
      rule: params.get("rule") ?? "",
      filter: Object.hasOwn(ratings, rating) ? rating : "",
      focus: params.get("case") ? edition + "/" + params.get("case") : "",
    })
    if (["chapter", "rule", "none"].includes(group)) state.group = group === "none" ? "" : group
  }
  if (!edition && known(context.edition) && state.edition !== context.edition)
    Object.assign(state, { edition: context.edition, chapter: "", rule: "", focus: "", filter: "" })
  state.edition ||= data.latest
  const root = node("div")
  root.className = "checks " + page
  view.append(root)
  const warning = node("p", "Änderungen im Browser nicht gespeichert.")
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
  function draw(message = "", role = "alert") {
    if (!ruleEnabled(state.rule, true, disabled)) state.rule = ""
    const rule = page === "check" ? state.rule : ""
    if (rule && ruleDefinitions[rule]?.mode !== "local") state.includeModel = true
    const { edition, includeModel } = state
    if (!rule && !includeModel && state.status === "pending") Object.assign(state, resultSelection("finding"))
    context.edition = edition
    const doc = data.documents.find((d) => d.id === edition)
    function ruleLink(code, result = "finding", editionId = edition) {
      return route("check", {
        edition: editionId,
        chapter: state.chapter,
        rule: code,
        ...resultSelection(result),
        includeModel,
      })
    }
    const outline = flatten(doc.outline)
    const index = new Map(outline.map(([id], i) => [id, i]))
    function locationLabel(value) {
      return locationParts(value)
        .map((id) => sectionLabel(id, outline[index.get(id)]?.[1] ?? id, true))
        .join(" · ")
    }
    if (!index.has(state.chapter)) state.chapter = ""
    const book = bookFor(doc)
    const sourcesAvailable = availableModels(data)
    if (!includeModel || !sourcesAvailable.has(state.model)) state.model = ""
    if (rule && params.get("result") === "auto") {
      params.delete("result")
      state.status = "auto"
    }
    const selection = page === "check" ? selectChecks(data, state, { disabled, book }) : null
    if (selection && state.status === "auto") Object.assign(state, resultSelection(selection.status))
    const { chapter, status } = state
    function syncRoute() {
      const hash = route(page, state)
      if (location.hash !== hash) history.replaceState(null, "", hash)
    }
    const picker = select(
      "Fassung",
      data.editions.map((id) => [id, id]),
      edition,
      (v) => {
        context.edition = v
        location.hash = route(page, { ...state, edition: v, chapter: "", rule: "", focus: "", filter: "" })
      },
    )
    const bar = node("div")
    bar.className = "row"
    if (!rule) {
      const mode = node(
        "div",
        button("Lokal", () => change({ includeModel: false, rule: "", focus: "" }), !includeModel),
        button("Lokal + KI", () => change({ includeModel: true }), includeModel),
      )
      mode.className = "mode"
      bar.append(mode)
    }
    if (includeModel && sourcesAvailable.size > 1)
      bar.append(
        select(
          "KI-Ergebnisse",
          [["", "Jeweils neuestes"], ...[...sourcesAvailable].sort().map((m) => [m, m])],
          state.model,
          (m) => change({ model: m, focus: "" }),
        ),
      )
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
    if (message) {
      const notice = node("p", message)
      notice.setAttribute("role", role)
      root.append(notice)
    }
    const noneActive = !Object.keys(ruleDefinitions).some((code) => !disabled.has(code))
    function empty(message) {
      if (!noneActive) return node("p", message)
      const link = node("a", "Regelkatalog")
      link.href = "#catalog"
      return node("p", "Keine Regel aktiv. ", link)
    }
    if (page === "comparison") {
      state.rule = state.focus = ""
      syncRoute()
      controls.append(
        chapters,
        select(
          "Ergebnis",
          Object.entries(metrics).filter(([id]) => includeModel || id !== "pending"),
          status,
          (status) => change(resultSelection(status)),
        ),
      )
      const documents = data.documents
      const sets = documents.map((d) => rowsByRule(filterChecks(d, prepared(d).rows, { chapter })))
      const matrix = []
      for (const area of dimensions) {
        for (const code of rulesFor(area.id)) {
          if (!sets.some((byRule) => byRule.has(code))) continue
          const cells = sets.map((byRule, i) => {
            const count = comparisonCount(byRule.get(code) ?? [], status)
            if (count === null) return "–"
            const d = documents[i].id
            const link = node("a", count)
            link.href = ruleLink(code, status, d)
            link.ariaLabel = [d, code, metrics[status], link.textContent].join(" · ")
            return link
          })
          matrix.push([area.label, code + " · " + ruleDefinitions[code].name, ...cells])
        }
      }
      root.append(
        matrix.length
          ? table(["Unterdimension", "Regel", ...documents.map((d) => d.id)], matrix, edition)
          : empty("Keine Prüfungen für diese Auswahl."),
      )
      return
    }
    const { sources, current, byId } =
      selection?.entries ?? reviewEntries(doc, prepared(doc).rows, book.records)
    const focused = byId.get(state.focus)
    if (page === "check" && focused && focused.rating !== "open" && !state.group) state.group = "chapter"
    function edit(entry, values) {
      Object.assign(entry, values, { clientId, updatedAt: new Date().toISOString() })
      book.update(entry)
      if (book.blocked) root.prepend(warning)
    }
    function comment(entry) {
      const field = node("textarea")
      field.rows = 2
      field.value = entry.comment
      field.placeholder = "Kommentar"
      field.setAttribute("aria-label", "Kommentar zu " + locationLabel(entry.finding.location))
      field.oninput = () => edit(entry, { comment: field.value })
      return field
    }
    if (book.blocked) root.prepend(warning)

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
        const all = await allResults()
        selectProtocol(input, all.documents)
        const keys = await keysFor(all.documents, input.documents)
        if (!file.isConnected || state.edition !== edition) return
        const { documents } = loadResults(all, input, keys)
        if (
          !(await context.confirmChange(
            "Arbeitsstand ersetzen?",
            "Das Laden ersetzt die Ergebnisse, Bewertungen und Kommentare aller Fassungen. Die bisherigen KI-Rohantworten im Tab gehen verloren.",
            "Ersetzen",
          ))
        )
          return
        if (!file.isConnected || state.edition !== edition) return
        for (const [i, next] of documents.entries()) {
          Object.assign(all.documents[i], next)
          bookFor(all.documents[i]).replace(next.assessments)
        }
        logs.length = 0
        try {
          replace(input)
        } catch {
          book.blocked = true
        }
        Object.assign(state, {
          ...resultSelection("finding"),
          filter: "",
          rule: "",
          chapter: "",
          includeModel: doc.records.length > 0,
          model: "",
        })
        draw("Prüfprotokoll geladen.", "status")
      } catch (error) {
        draw(
          error.message === "Invalid basis"
            ? "Das Protokoll beruht auf einer anderen Prüfgrundlage."
            : "Prüfprotokoll unvollständig oder Format nicht unterstützt.",
        )
      }
    }
    const load = button(page === "protocol" ? "Laden" : "Ergebnisse laden", () => file.click())
    if (page === "check") bar.append(load, file)
    function progress(open, total) {
      const p = node("p", open + " von " + total + " offen")
      p.className = "progress"
      if (total) {
        const meter = node("progress")
        meter.max = total
        meter.value = total - open
        meter.setAttribute("aria-label", "Bearbeitete Befunde")
        p.append(meter)
      }
      return p
    }
    if (page === "protocol") {
      syncRoute()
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
      const open = current.filter((e) => e.rating === "open").length
      if (!noneActive) root.append(progress(open, current.length), filters)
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
              a.href = findingLink(f)
              const choice = select("Einstufung", Object.entries(ratings), entry.rating, (rating) => {
                edit(entry, { rating })
                draw()
              })
              choice.className = "rating"
              return [a, f.rule, choice, comment(entry)]
            }),
          ),
        )
      else
        root.append(
          empty(state.filter ? "Keine Auffälligkeiten mit dieser Einstufung." : "Keine Auffälligkeiten."),
        )
      const transfer = node(
        "div",
        load,
        button("Speichern", async () => {
          try {
            saveProtocol(await allResults())
          } catch {
            draw("Arbeitsstand nicht vollständig verfügbar.")
          }
        }),
        file,
      )
      transfer.className = "actions"
      root.append(
        transfer,
        node("small", "Gespeichert werden alle Ergebnisse, Einstufungen und Kommentare aller Fassungen."),
      )
      const exports = node("div")
      exports.className = "actions"
      for (const log of logs)
        exports.append(
          button("KI-Log " + log.stamp, () =>
            download("model-log_" + log.stamp + ".jsonl", log.lines.join("")),
          ),
        )
      if (logs.length) root.append(exports)
      return
    }

    syncRoute()
    if (noneActive) {
      controls.append(picker)
      root.append(empty())
      return
    }
    const { group } = state
    const {
      scope,
      counts,
      matches,
      active,
      total,
      ids,
      next,
      jobs,
      localCount,
      count,
      runLocal: localResults,
      modelsByRule,
    } = selection
    const visible = group ? matches : active
    controls.append(
      picker,
      chapters,
      select(
        "Gruppierung",
        [
          ["", "–"],
          ["chapter", "Kapitel"],
          ["rule", "Prüfdimensionen"],
        ],
        group,
        (group) => change({ group, focus: "" }),
      ),
    )
    const summary = node("div")
    summary.className = "actions metrics"
    if (rule) {
      const reset = button("Regel " + rule + " ×", () => change({ rule: "", focus: "" }), true)
      reset.className = "ruleFilter"
      reset.setAttribute("aria-label", "Regel " + rule + " – Filter entfernen")
      reset.title = "Regelfilter entfernen"
      summary.append(reset)
    }
    for (const [key, name] of Object.entries(metrics)) {
      if (!counts[key] && key !== status) continue
      const label = name + " · " + counts[key]
      const choice = button(label, () => change(resultSelection(key)), status === key)
      choice.value = key
      summary.append(choice)
    }
    if (count) {
      const label = status === "all" ? "Alle prüfen" : status === "pending" ? "Prüfen" : "Erneut prüfen"
      const title = label + " · " + count
      const action = button(title, () => {
        if (jobs.length) return prepare()
        runLocal()
        action.textContent = "Geprüft · " + localCount
        setTimeout(() => {
          action.textContent = title
        }, 1500)
      })
      action.setAttribute("aria-live", "polite")
      action.className = jobs.length ? "run paid" : "run"
      summary.append(action)
    }
    const panel = node("aside", node("h2", "Prüfumfang"), controls, bar, summary)
    const results = node("div", ...root.children)
    results.className = "results"
    const workspace = node("div", panel, results)
    workspace.className = "workspace"
    root.append(workspace)
    if (total) results.append(progress(ids.length, total))
    if (!visible.length) {
      if (total) {
        const link = node("a", "Prüfprotokoll →")
        link.href = route("protocol", { ...state, filter: "" })
        results.append(node("p", "Keine offenen Auffälligkeiten für diese Auswahl. ", link))
      } else {
        results.append(
          node(
            "p",
            !scope.length
              ? "Keine Prüfungen für diese Auswahl."
              : status !== "finding"
                ? "Keine Ergebnisse für diesen Filter."
                : counts.pending || counts.failed || counts.technical
                  ? "Bisher keine Auffälligkeiten."
                  : "Keine Auffälligkeiten.",
          ),
        )
      }
      return
    }
    const boxes = new Map()
    function reveal(id) {
      const box = boxes.get(id)
      state.focus = id
      for (let el = box; el; el = el.parentElement) if (el.tagName === "DETAILS") el.open = true
      box.firstChild.focus({ preventScroll: true })
      box.scrollIntoView({ block: "start" })
    }
    function evaluate(r, box, item) {
      const actions = node("div")
      actions.className = "actions"
      for (const [key, label] of Object.entries({
        confirmed: "Bestätigen",
        dismissed: "Verwerfen",
        ignored: "Ausblenden",
      })) {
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
        if (tag === "p") container.append(htmlBlock(line))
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

    function details(code) {
      const { question, explanation, mode } = ruleDefinitions[code]
      const box = node("details", node("summary", "Prüfdetails · " + code), node("p", question))
      box.className = "ruleText"
      const method = methods[mode]
      const models = modelsByRule.get(code) ?? []
      box.append(node("small", [method, ...models].join(" · ")))
      box.append(node("p", node("em", explanation)))
      if (!rule) {
        const link = node("a", "Nur diese Regel")
        link.href = ruleLink(code)
        box.append(link)
      }
      return box
    }
    function entry(r) {
      const badge = node("span", r.pending ? metrics.pending : metrics[r.resultClass])
      badge.className = r.pending ? "pending" : "status " + r.resultClass
      const target = [...new Set(locationParts(r.target))]
        .filter((t) => index.has(t) && t !== sectionId(r.location))
        .map(locationLabel)
        .join(", ")
      const title =
        (r.term ? r.term + " · " : "") +
        locationLabel(sectionId(r.location)) +
        (target ? (r.scope === "contradictions" ? " ↔ " : " → ") + target : "")
      const box = node("details", node("summary", title + " · ", badge))
      const item = byId.get(r.id)
      const rating = item?.rating
      if (rating && rating !== "open") box.firstChild.append(" · " + ratings[rating])
      box.dataset.path = r.id
      box.className = "case"
      if (!group) box.name = "worklist"
      boxes.set(r.id, box)
      box.ontoggle = () => {
        if (!box.open || box.children.length > 1) return
        box.append(node("h3", ruleDefinitions[r.rule].name))
        const quotes = sources(r)
        if (r.reason) box.append(node("p", r.reason))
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
              syncRoute()
            }
            excerpts.append(node("small", link), quote(s))
          }
          box.append(excerpts)
        } else box.append(node("small", locationLabel(r.location)))
        if (group !== "rule") box.append(details(r.rule))
        if (item) evaluate(r, box, item)
      }
      box.firstChild.onclick = () => {
        state.focus = r.id
      }
      return box
    }
    function branch(parent, title) {
      const box = node("details", node("summary", title))
      box.className = "branch"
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
      for (const d of checkTree(doc, visible)) {
        const parent = branch(results, d.name)
        for (const area of d.areas) {
          const sub = branch(parent, area.name)
          for (const item of area.rules) {
            const b = branch(
              sub,
              item.code + " · " + ruleDefinitions[item.code].name + " (" + item.count + ")",
            )
            b.dataset.path = item.code
            b.append(details(item.code))
            nest(b, item.chapters)
          }
        }
      }
    } else if (group === "chapter") {
      const sections = rowsBySection(visible)
      for (const [id, title] of outline) {
        const list = sections.get(id)
        if (list) branch(results, sectionLabel(id, title)).append(...list.map(entry))
      }
    } else results.append(...visible.map(entry))
    if (boxes.has(state.focus)) reveal(state.focus)
    else if (!group) boxes.get(visible[0].id).open = true
    function runLocal() {
      applyResults(doc, localResults())
    }
    async function prepare() {
      const dialog = node(
        "dialog",
        node("h2", [doc.id, rule].filter(Boolean).join(" · ") + " prüfen"),
        node(
          "p",
          (localCount ? localCount + " lokal · " : "") +
            jobs.length +
            (jobs.length === 1 ? " KI-Anfrage" : " KI-Anfragen"),
        ),
      )
      root.append(dialog)
      dialog.showModal()
      const abort = new AbortController()
      const cancel = () => abort.abort()
      for (const event of ["hashchange", "pagehide", "popstate"])
        window.addEventListener(event, cancel, { signal: abort.signal })
      dialog.oncancel = cancel
      const stop = button("Schließen", () => {
        cancel()
        dialog.close()
      })
      stop.className = "neutral"
      let updated = false
      dialog.onclose = () => {
        abort.abort()
        dialog.remove()
        if ((updated || dialog.returnValue) && root.isConnected) draw(dialog.returnValue)
      }
      const price = node("p", "Modellpreise werden geladen …")
      const key = node("input")
      key.type = "password"
      key.autocomplete = "off"
      const start = button("Prüfung starten", run)
      start.disabled = true
      dialog.append(
        node("p", metrics[status] + (chapter ? " · Kapitel " + chapter : " · alle Kapitel")),
        price,
        start,
        stop,
      )
      let batch
      try {
        const response = await fetchModels(abort.signal)
        if (!response.ok) throw Error()
        const models = (await response.json()).data.filter(supportsReview)
        const size = jobs.reduce(
          (n, j) => n + JSON.stringify(j.job).length + JSON.stringify(j.format).length,
          0,
        )
        function estimate(id) {
          model = id
          const p = models.find((m) => m.id === id)?.pricing
          start.disabled = !p
          try {
            batch = p && prepareModel(jobs, id)
          } catch (error) {
            start.disabled = true
            price.textContent = modelError(error)
            return
          }
          start.classList.toggle("paid", !!p && (+p.prompt > 0 || +p.completion > 0 || +p.request > 0))
          price.textContent = p
            ? "Geschätzt " +
              money(
                (size / 3) * p.prompt + jobs.length * (MAX_TOKENS * p.completion + Number(p.request ?? 0)),
              ) +
              ". Kosten können abweichen."
            : ""
        }
        if (state.model) model = state.model
        price.before(
          select(
            "KI-Modell",
            [["", "Modell auswählen"], ...models.map((m) => [m.id, m.id])],
            model,
            estimate,
          ),
        )
        price.after(
          node(
            "p",
            "OpenRouter übermittelt Textstellen und Prüfaufträge an den KI-Anbieter. Bei Abbruch können Kosten für gesendete Anfragen anfallen.",
          ),
          node("label", "API-Schlüssel für OpenRouter", key),
        )
        estimate(model)
      } catch {
        price.textContent = "Modellpreise nicht verfügbar."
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
        runLocal()
        const log = { stamp: fileStamp(), lines: [] }
        logs.push(log)
        let done = 0
        const showProgress = () => {
          progress.textContent = done + " von " + jobs.length + " Antworten verarbeitet"
        }
        showProgress()
        try {
          await runModel(engine, batch, {
            key: token,
            signal: abort.signal,
            log: (line) => log.lines.push(line),
            save(result) {
              applyResults(doc, [result])
              if (state.model) state.model = result.model
              updated = true
              done++
              showProgress()
            },
          })
        } catch (error) {
          if (dialog.open) {
            dialog.close(
              "KI-Prüfung gestoppt. " +
                modelError(error) +
                ". " +
                done +
                " von " +
                jobs.length +
                " Antworten verarbeitet.",
            )
          }
          return
        }
        if (status === "pending") state.status = "all"
        dialog.close()
      }
    }
  }
  draw()
}
