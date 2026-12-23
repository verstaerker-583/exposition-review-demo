import {
  RULE_MODES,
  prepareChecks,
  automaticResults,
  ruleEnabled,
  checkTree,
  filterChecks,
  comparisonCount,
  resultMetrics,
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

const RULE_KEY = "exposition-review.disabledRules"
const disabled = new Set()
const restart = new URLSearchParams(location.search).has("start")
if (restart) history.replaceState(null, "", location.pathname)
try {
  if (restart) localStorage.removeItem(RULE_KEY)
  else for (const code of JSON.parse(localStorage.getItem(RULE_KEY) ?? "[]")) disabled.add(code)
} catch {
  // Selection works in memory when storage is unavailable.
}
const methods = { local: "Lokal", mixed: "Lokal + KI", model: "KI" }

function resultSelection(status) {
  return { status, group: ["", "clear", "pending"].includes(status) ? "rule" : "", focus: "" }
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
  "": "Alle",
}
const capabilities = {
  S01: [
    "Abweichende Schreibweisen",
    "Weichen Schreibweisen von den festgelegten Formen ab?",
    "Geprüft werden bekannte Schreibvarianten und eindeutige Abkürzungen mit Punkt aus den Abkürzungstabellen. Zitate in Anführungszeichen, freie Formulierungen und Grammatik sind ausgenommen.",
  ],
  S03: [
    "Unerklärte Abkürzungen",
    "Sind die verwendeten Abkürzungen im Handbuch erklärt?",
    "Geprüft werden Kürzel aus drei bis sechs Großbuchstaben. Als Belege dienen Verzeichnisse, Definitionen und Erläuterungen im Text. Bei Mehrdeutigkeit bewertet die KI ausgewählte Textstellen. Namen, Kennungen und reine Verweise werden im Kontext unterschieden. Die Positivliste gilt nur für die genannten Wortverbindungen. Andere Verwendungen desselben Kürzels bleiben prüfbar.",
  ],
  C01: [
    "Widersprüchliche Angaben",
    "Widersprechen sich Angaben zum selben Sachverhalt?",
    "Schwerpunkt sind Werte, Fristen, Empfänger und Versandwege.",
  ],
  C02: [
    "Widersprüchliche Vorgaben",
    "Schließen sich Vorgaben unter denselben Bedingungen aus?",
    "Berücksichtigt werden Zuständigkeiten, Befugnisse, Verfahrensvorgaben, Delegationen und Vertretungen.",
  ],
  C03: [
    "Fehlendes Verweisziel",
    "Existiert der genannte Abschnitt?",
    "Bei mehrdeutigen Formularnummern bleibt die Zuordnung offen.",
  ],
  C04: [
    "Unpassendes Verweisziel",
    "Enthält das Verweisziel die angekündigte Information?",
    "Eine thematische Übereinstimmung allein genügt nicht.",
  ],
  H01: [
    "Unvollständige Listen, Tabellen und Diagramme",
    "Sind die angekündigten Inhalte vollständig vorhanden?",
    "Geprüft werden die Anzahl der Listeneinträge und Diagramme sowie die Belegung der angekündigten Tabellenfelder. Untergliederungen und verknüpfte Fortsetzungen werden berücksichtigt. Auch „N/Z“ zählt als Eintrag.",
  ],
  H02: [
    "Fehlende Zahlen- und Grenzwerte",
    "Fehlen erforderliche Zahlenwerte oder bleiben Grenzwerte ohne Zuordnung?",
    "Geprüft werden kurze, ausdrücklich vollständige Fallunterscheidungen. Zuständigkeiten sind ausgenommen.",
  ],
  H03: [
    "Unterbrochene Prozesspfade",
    "Sind alle Prozessschritte erreichbar und alle erforderlichen Übergänge vorhanden?",
    "Geprüft werden kurze, bestätigte Diagramme auf offene Anschlüsse, Schleifen ohne Ausgang, fehlende Entscheidungszweige und vorgeschriebene Rückwege.",
  ],
  H04: [
    "Unklare Prozessübergänge",
    "Sind die Voraussetzungen für den nächsten Schritt auf allen vorgesehenen Wegen erfüllt?",
    "Die lokale Prüfung umfasst kurze, textlich beschriebene Genehmigungsabläufe.",
  ],
}

// Preserve the original wording in stored checks and exported protocols.
function resultText({ rule, direct, reason, resultClass, term, target }, sources) {
  if (!direct) return reason
  if (rule === "C03" && target && resultClass === "finding")
    return "Abschnitt " + target + " ist nicht verzeichnet."
  if (rule === "H01" && resultClass === "clear")
    return reason
      .replace(
        /^In allen (\d+) Zeilen belegt: (.+)\. Gefüllte Felder einschließlich N\/Z wurden nur auf Vorhandensein geprüft\.$/u,
        "In allen $1 Zeilen ist „$2“ ausgefüllt.",
      )
      .replace(
        /^Angekündigte Anzahl \([^)]+\) · (\d+)\. Vorhanden sind \1 Einträge auf der obersten Listenebene\. Geprüft wurde nur die Anzahl\.$/u,
        "Die Liste enthält wie angekündigt $1 Haupteinträge.",
      )
      .replace(
        /^Angekündigte Anzahl \([^)]+\) · (\d+)\. Vorhanden sind \1 geprüfte Diagrammblöcke\.( Geprüft wurde nur die Anzahl\.)?/u,
        "Wie angekündigt sind $1 Diagramme vorhanden.",
      )
  if (rule === "H02")
    return reason.replace(
      /^Zeitgrenze ausdrücklich angegeben (.+)\. Nur das Vorliegen der Grenze wurde geprüft\.$/u,
      "Die Zeitgrenze ist angegeben $1.",
    )
  if (rule === "H03") {
    const open = reason.match(/^([^ ]+) · Endet der Vorgang hier oder wo wird er fortgesetzt\?$/u)
    if (open) {
      const location = open[1].replace(":", " · Block ").replace(":", " · ")
      const step = sources.find((s) => s.location === location)?.quote
      if (step) return "Nach „" + step + "“ ist weder ein Prozessende noch eine Fortsetzung erkennbar."
    }
    if (reason === "Keine strukturelle Unterbrechung im geprüften Prozessgraphen.")
      return "Im geprüften Diagramm ist keine Unterbrechung erkennbar."
  }
  if (
    rule === "H04" &&
    reason === "Die zeitliche Voraussetzung ist ausdrücklich genannt. Geprüft wurde nur dieser Anschluss."
  )
    return "Die zeitliche Voraussetzung für den Übergang ist angegeben."
  if (rule === "S01" && resultClass === "clear")
    return "Im Abschnitt wurde keine gelistete Abweichung gefunden."
  if (rule === "S01")
    return reason
      .replace(/^(„[^“]+“) weicht von („[^“]+“) ab\. Grundlage ist der Variantenkatalog\.$/u, "$1 statt $2.")
      .replace(/^(„[^“]+“) weicht von („[^“]+“) ab\. Grundlage ist der Eintrag im /u, "$1 statt $2 laut ")
  if (rule === "S03" && term && reason.endsWith("keine zugehörige Erklärung erkannt."))
    return (
      "Für „" + term + "“ wurde in den geprüften Verzeichnissen und Textstellen keine Erklärung gefunden."
    )
  return reason
}

function browserResponseFormat(task) {
  const format = responseFormat(task)
  const fields = format.json_schema.schema.properties
  const reason = fields.reason ?? fields.evidence?.properties.reason
  if (reason)
    reason.description =
      "Begründe das Ergebnis auf Deutsch in ein bis zwei kurzen Sätzen. Nenne den konkreten Sachverhalt und die entscheidenden Belege. Nenne relevante Einschränkungen. Keine internen Kennungen, Wiederholungen oder Empfehlungen."
  return format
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
  return prepareChecks(doc, state.includeModel, session, bookFor(doc).imported, disabled)
}
function route(page, { edition, rule, status, includeModel, chapter, group, filter, focus }) {
  const params = new URLSearchParams()
  if (includeModel) params.set("model", "1")
  if (page === "protocol") {
    if (filter) params.set("rating", filter)
  } else {
    if (status !== "finding") params.set("result", status || "all")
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
      const link = node("a", f.rule + " · " + metrics.finding)
      link.href = findingLink(f)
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
  query,
}) {
  const [edition] = selection
  const known = (id) => data.documents.some((d) => d.id === id)
  if (known(edition) || query !== undefined) {
    const params = new URLSearchParams(query)
    const result = params.get("result")
    const group = params.get("group")
    const rating = params.get("rating")
    Object.assign(state, {
      ...resultSelection(result === "all" ? "" : Object.hasOwn(metrics, result) ? result : "finding"),
      edition: known(edition) ? edition : state.edition,
      includeModel: params.get("model") === "1",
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
  const warning = node("p", "Änderungen nicht gespeichert.")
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
    if (!ruleEnabled(state.rule, true, disabled)) state.rule = ""
    const rule = page === "check" ? state.rule : ""
    if (rule && RULE_MODES[rule] !== "local") state.includeModel = true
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
    function rowsByRule(d, rows) {
      const byRule = new Map()
      for (const row of filterChecks(d, rows, { chapter: state.chapter })) {
        if (!byRule.has(row.rule)) byRule.set(row.rule, [])
        byRule.get(row.rule).push(row)
      }
      return byRule
    }
    const codesFor = (area) => doc.reviews.find((r) => r.subdimension === area.id)?.rules ?? []
    if (page === "catalog") {
      const byRule = rowsByRule(doc, prepareChecks(doc, true, session, bookFor(doc).imported).rows)
      let group
      for (const area of data.dimensions) {
        const codes = codesFor(area)
        if (!codes.length) continue
        if (group !== area.group) root.append(node("h2", (group = area.group)))
        root.append(node("h3", area.label))
        for (const code of codes) {
          const [name, question, note] = capabilities[code]
          const mode = RULE_MODES[code]
          const box = node("input")
          box.type = "checkbox"
          box.value = code
          box.checked = !disabled.has(code)
          box.setAttribute("aria-label", code + " · " + name)
          const link = node("a", code + " · " + name)
          const counts = resultMetrics(byRule.get(code) ?? [])
          const url = ruleLink(code, counts.finding ? "finding" : counts.pending ? "pending" : "")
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
              localStorage.setItem(RULE_KEY, JSON.stringify([...disabled]))
            } catch {
              if (!warning.isConnected) root.prepend(warning)
            }
          }
          root.append(
            node("h4", box, link, node("small", methods[mode])),
            node("p", question),
            node("p", node("em", note)),
          )
          const positive = area.positive?.[code]
          if (positive?.length) {
            const list = node("ul")
            for (const { term, phrases } of positive)
              list.append(node("li", node("strong", term), " · ", phrases.join(", ")))
            root.append(node("details", node("summary", "Positivliste · " + code), list))
          }
        }
      }
      return
    }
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
      const error = node("p", message)
      error.setAttribute("role", "alert")
      root.append(error)
    }
    const noneActive = !Object.keys(data.rules).some((code) => !disabled.has(code))
    function empty(message) {
      if (!noneActive) return node("p", message)
      const link = node("a", "Regelkatalog")
      link.href = "#catalog"
      return node("p", "Keine Regeln aktiviert. ", link)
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
      const sets = documents.map((d) => rowsByRule(d, prepared(d).rows))
      const matrix = []
      for (const area of data.dimensions) {
        for (const code of codesFor(area)) {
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
          matrix.push([area.label, code + " · " + capabilities[code][0], ...cells])
        }
      }
      root.append(
        matrix.length
          ? table(["Unterdimension", "Regel", ...documents.map((d) => d.id)], matrix, edition)
          : empty("Keine passenden Prüfungen."),
      )
      return
    }
    const { plans, rows, requests: jobs } = prepared(doc)
    const entriesForDoc = reviewEntries(data, doc, plans, rows, book.records)
    const { sources, current, byId } = entriesForDoc
    const focused = byId.get(state.focus)
    if (page === "check" && focused && focused.rating !== "open" && !state.group) state.group = "chapter"
    function edit(entry, values) {
      Object.assign(entry, values, { clientId, updated: new Date().toISOString() })
      save(book.records.includes(entry) ? book.records : [...book.records, entry])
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
        if (input?.edition === edition && input.basis !== doc.basis)
          return draw("Das Protokoll basiert auf einem anderen Prüfstand.")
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
        Object.assign(state, {
          ...resultSelection("finding"),
          filter: "",
          rule: "",
          chapter: "",
          includeModel: input.results.some((r) => r.model && r.model !== "local"),
        })
        draw()
      } catch {
        draw("Datei, Fassung oder Regelstand nicht kompatibel.")
      }
    }
    const load = button(page === "protocol" ? "Laden" : "Ergebnisse laden", () => file.click())
    if (page === "check") bar.append(load, file)
    function progress(open, total) {
      const p = node("p", open + " von " + total + " offen")
      p.className = "progress"
      return p
    }
    if (page === "protocol") {
      syncRoute()
      function report() {
        const all = prepareChecks(doc, true, session, book.imported)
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
        const data = report()
        const time = new Date(data.exportedAt)
        const local = new Date(time.getTime() - time.getTimezoneOffset() * 60000)
        const stamp = local.toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-")
        const a = node("a")
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }))
        a.download = "Prüfprotokoll_" + edition + "_" + stamp + ".json"
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 10000)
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
      else root.append(empty("Keine passenden Auffälligkeiten."))
      const transfer = node("div", load, button("Speichern", download), file)
      transfer.className = "actions"
      root.append(
        transfer,
        node("small", "Enthält alle Prüfergebnisse, Einstufungen und Kommentare dieser Fassung."),
      )
      return
    }

    syncRoute()
    if (noneActive) {
      controls.append(picker)
      root.append(empty())
      return
    }
    const { group } = state
    const { scope, counts, visible, total, ids, next } = workList(doc, rows, state, entriesForDoc)
    const retryRule = RULE_MODES[rule] === "local" && status === "finding" && !total
    const tasks = retryRule ? scope : visible
    const taskIds = new Set(tasks.map((r) => r.id))
    const requests = jobs.filter((j) => taskIds.has(j.task.id))
    const localCount = tasks.length - requests.length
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
      const reset = button("Regel " + rule, () => change({ rule: "", focus: "" }), true)
      reset.className = "ruleFilter"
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
    if (tasks.length) {
      const label = status === "" ? "Alle prüfen" : status === "pending" ? "Prüfen" : "Erneut prüfen"
      const title = label + " · " + tasks.length
      const action = button(title, () => {
        if (requests.length) return prepare()
        runLocal()
        action.textContent = "Geprüft · " + localCount
        setTimeout(() => {
          action.textContent = title
        }, 1500)
      })
      action.setAttribute("aria-live", "polite")
      action.className = requests.length ? "run paid" : "run"
      summary.append(action)
    }
    root.append(summary)
    if (total) root.append(progress(ids.length, total))
    if (!visible.length) {
      if (total) {
        const link = node("a", "Prüfprotokoll →")
        link.href = route("protocol", { ...state, filter: "" })
        root.append(node("p", "Alle Auffälligkeiten bearbeitet. ", link))
      } else {
        root.append(
          node(
            "p",
            status !== "finding" || !scope.length
              ? "Keine passenden Ergebnisse."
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

    const modelsByRule = new Map()
    for (const { rule, direct, model } of scope) {
      if (direct || !model) continue
      if (!modelsByRule.has(rule)) modelsByRule.set(rule, new Set())
      modelsByRule.get(rule).add(model)
    }
    function details(code) {
      const [, question, note] = capabilities[code]
      const box = node("details", node("summary", "Prüfdetails · " + code), node("p", question))
      box.className = "ruleText"
      const method = methods[RULE_MODES[code]]
      const models = modelsByRule.get(code) ?? []
      box.append(node("small", [method, ...models].join(" · ")))
      box.append(node("p", node("em", note)))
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
      const target = [...new Set(r.target?.split(" · "))]
        .filter((t) => index.has(t) && t !== section(r.location))
        .map(locationLabel)
        .join(", ")
      const title =
        (r.term ? r.term + " · " : "") +
        locationLabel(section(r.location)) +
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
        box.append(node("h3", capabilities[r.rule][0]))
        const quotes = sources(r)
        if (r.reason) box.append(node("p", resultText(r, quotes)))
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
            b.append(details(item.code))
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
    else if (!group) boxes.get(visible[0].id).open = true
    function runLocal() {
      if (!localCount) return
      const checkedAt = new Date().toISOString()
      for (const plan of plans) {
        const tasks = plan.tasks.filter((t) => t.verdict && taskIds.has(t.id))
        for (const row of automaticResults({ ...plan, tasks }, [], null, true))
          session.set(row.id, { ...row, checkedAt })
      }
    }
    async function prepare() {
      const dialog = node(
        "dialog",
        node("h2", [doc.id, rule].filter(Boolean).join(" · ") + " prüfen"),
        node(
          "p",
          (localCount ? localCount + " lokal · " : "") +
            requests.length +
            (requests.length === 1 ? " Modellanfrage" : " Modellanfragen"),
        ),
      )
      root.append(dialog)
      dialog.showModal()
      const abort = new AbortController()
      const stop = button("Schließen", () => dialog.close())
      stop.className = "neutral"
      let updated = false
      dialog.onclose = () => {
        abort.abort()
        dialog.remove()
        if (updated && root.isConnected) draw(dialog.returnValue)
      }
      const price = node("p", "Preise werden geladen …")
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
        const size = requests.reduce(
          (n, j) => n + JSON.stringify(j.task).length + JSON.stringify(responseFormat(j.task)).length,
          0,
        )
        function estimate(id) {
          model = id
          const p = models.find((m) => m.id === id)?.pricing
          start.disabled = !p
          start.classList.toggle("paid", !!p && (+p.prompt > 0 || +p.completion > 0 || +p.request > 0))
          price.textContent = p
            ? "Geschätzt " +
              money((size / 3) * p.prompt + requests.length * (512 * p.completion + Number(p.request ?? 0))) +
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
        for (const [i, { task, plan }] of requests.entries()) {
          progress.textContent = i + 1 + " / " + requests.length
          let choice, failure
          try {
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
                response_format: browserResponseFormat(task),
                provider: { data_collection: "deny", require_parameters: true },
                messages: [{ role: "user", content: JSON.stringify(task) }],
              }),
            })
            if (!response.ok) throw Error()
            const payload = await response.json().catch(() => null)
            choice = payload?.choices?.[0]
          } catch {
            failure = "request"
          }
          if (!dialog.isConnected || !dialog.open) return
          session.set(task.id, {
            ...modelResult(plan, task, choice, failure),
            scope: plan.subdimension,
            model,
            checkedAt: new Date().toISOString(),
          })
          updated = true
          if (failure) {
            dialog.close(
              "Prüfung fehlgeschlagen. Keine weiteren Anfragen. Gesendete Anfragen können Kosten verursachen.",
            )
            return
          }
        }
        if (status === "pending") state.status = ""
        dialog.close()
      }
    }
  }
  draw()
}
