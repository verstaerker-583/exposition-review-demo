import { initializeInputs } from "./rules/review-inputs.js"
import * as engine from "./review.js"
import {
  resultKey,
  prepareModel,
  runModel,
  modelError,
  defaultModel,
  estimate,
  credentialLabel,
  fileStamp,
  digest,
} from "./model-client.js"
import {
  ruleDefinitions,
  ruleText,
  importResults,
  applyResults,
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

export { loadLanguageLists, planDocument, reviewProfile } from "./review.js"
const logs = []
async function keysFor(documents, sources) {
  const keys = new Map()
  const docs = indexById(documents)
  for (const { id, records } of sources) {
    const tasks = taskIndex(docs.get(id).checks)
    await Promise.all(
      records.map(async (row) => {
        const { task, plan } = tasks.get(row.id) ?? {}
        if (task && !task.verdict && row.model === defaultModel)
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
const money = (value) => value.toLocaleString("de", { maximumSignificantDigits: 4 }) + " USD"

let storagePrefix = "exposition-review."
export const ruleKey = () => storagePrefix + "disabledRules"
const disabled = new Set()
const unpublished = new Set()
const ruleChoices = new Map()
export async function loadInputs({ basis, inputs }, load) {
  const parts = await Promise.all(
    Object.entries(inputs).map(async ([file, hash]) => {
      const data = await load(file)
      if ((await digest(JSON.stringify(data))) !== hash) throw Error("Prüfgrundlage veraltet: " + file)
      return data
    }),
  )
  const laws = parts.filter((part) => part.documents)
  const data = Object.assign({}, ...parts, {
    documents: laws.flatMap((law) => law.documents),
    sources: Object.assign({}, ...laws.map((law) => law.sources)),
  })
  const inputsForReview = initializeInputs(data, basis)
  if (data.subject === "CAME") {
    await engine.activateCame(inputsForReview)
    storagePrefix = "exposition-review." + basis + "."
  }
  engine.loadRuleTexts(data.requirements)
  return { ...inputsForReview, regulations: data }
}

export function initializeRules(released = {}) {
  disabled.clear()
  unpublished.clear()
  ruleChoices.clear()
  try {
    const saved = JSON.parse(localStorage.getItem(ruleKey()) ?? "{}")
    for (const code of Object.keys(ruleDefinitions))
      if (Object.hasOwn(saved, code)) ruleChoices.set(code, saved[code])
  } catch {
    // Selection works in memory when storage is unavailable.
  }
  for (const [code, { version }] of Object.entries(ruleDefinitions)) {
    const missing = released[code] !== version
    if (missing) unpublished.add(code)
    const choice = ruleChoices.get(code)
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
  const key = storagePrefix + "v1." + doc.id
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
      notes = new Map(entries.map((entry) => [resultId(entry.finding), assessment(entry)]))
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
  return prepareChecks(doc, state.includeModel, { disabled })
}
function route(page, { edition, rule, status, includeModel, chapter, group, filter, focus }) {
  const params = new URLSearchParams()
  if (includeModel) {
    params.set("model", "1")
  }
  if (page === "protocol") {
    if (filter) params.set("rating", filter)
  } else {
    if (status !== "finding") params.set("result", status)
    if (chapter) params.set("chapter", chapter)
    if (page === "check") {
      if (rule) params.set("rule", rule)
      if (group !== resultSelection(status).group) params.set("group", group || "none")
    }
  }
  if (focus && page !== "comparison") params.set("case", focus.slice(edition.length + 1))
  return "#" + page + (page === "comparison" ? "" : "/" + edition) + (params.size ? "?" + params : "")
}
function ruleLink(rule, status = "finding", edition = state.edition) {
  return route("check", {
    edition,
    chapter: state.chapter,
    rule,
    ...resultSelection(status),
    includeModel: state.includeModel,
  })
}
function findingLink({ edition, id }) {
  return route("check", {
    edition,
    ...resultSelection("finding"),
    focus: id,
    includeModel: state.includeModel,
  })
}
export function mappingResults(doc) {
  const rows = rowsByRule(prepared(doc).rows)

  return ({ rule, term }) => {
    const unique = ruleText(rule).byId.size === 1
    const cases = rows.get(rule)?.filter((row) => row.term === term || (!row.term && unique && !row.direct))
    if (!cases?.length) return
    for (const status of ["finding", "failed", "technical", "pending", "clear"]) {
      const match = cases.find((row) => engine.matchesResult(row, status))
      if (!match) continue
      const href = route(status === "finding" ? "protocol" : "check", {
        edition: doc.id,
        rule,
        ...resultSelection(status),
        focus: match.id,
        includeModel: state.includeModel,
      })
      return { status, label: metrics[status], href }
    }
  }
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
      const link = node("a", ruleName(f.rule) + " · " + metrics.finding)
      link.href = findingLink(f)
      link.className = "marker"
      target.append(link)
    }
  }
}

export function mappingLink(edition, code, id) {
  const params = new URLSearchParams()
  if (code) params.set("rule", code)
  if (id) params.set("question", id)
  return "#mapping" + (edition ? "/" + edition : "") + (params.size ? "?" + params : "")
}

// Mapped rules use their title everywhere. Other dimensions keep their short code.
function ruleName(code) {
  const { title, byId } = ruleText(code)
  return byId ? title : code
}

function ruleTitle(node, code, edition) {
  const { title, byId } = ruleText(code)
  if (!byId) return code + " · " + title
  const link = node("a", title)
  link.href = mappingLink(edition, code)
  return link
}

function ruleDetails(node, code, model) {
  const { mode, explanation } = ruleDefinitions[code]
  const details = node("small", [methods[mode], model].filter(Boolean).join(" · "))
  return explanation ? [details, node("p", node("em", explanation))] : [details]
}

// Only shorten known wording. Changed questions must retain any new conditions.
// Keep model prompts, archived answers and bound regulatory values intact.
const checklistLabels = new Map([
  [
    "Muss berechtigtes Prüfpersonal die Empfehlung an die zuständige Behörde des Eintragungsstaats richten?",
    "Empfehlung durch berechtigtes Prüfpersonal an die zuständige Behörde des Eintragungsstaats zu richten?",
  ],
  [
    "Wer übermittelt wann die Empfehlung samt MARC-Antrag an das LufABw?",
    "Empfehlung samt MARC-Antrag an das LufABw – durch wen und wann?",
  ],
  [
    "Darf eine andere Person als die Prüfperson das ARC oder die Empfehlung unterzeichnen?",
    "ARC oder Empfehlung – Unterschrift durch andere Person als Prüfperson zulässig?",
  ],
  [
    "Muss die verlängernde Organisation die Lufttüchtigkeit seit ARC-Ausstellung lückenlos geführt haben?",
    "Lückenlose Führung der Lufttüchtigkeit seit ARC-Ausstellung durch verlängernde Organisation erforderlich?",
  ],
  [
    "Erlaubt das CAE, beim Wechsel der Lufttüchtigkeitsführung dem Übernehmer vorgeschriebene Aufzeichnungen vorzuenthalten?",
    "Wechsel der Lufttüchtigkeitsführung – laut CAE Vorenthalten vorgeschriebener Aufzeichnungen gegenüber dem Übernehmer erlaubt?",
  ],
  [
    "Muss die Prüforganisation unklare Prüfergebnisse fristgerecht dem LufABw melden?",
    "Unklare Prüfergebnisse von der Prüforganisation fristgerecht ans LufABw zu melden?",
  ],
  [
    "Müssen Bewerber vor der Berechtigung selbst eine Lufttüchtigkeitsprüfung unter Aufsicht durchführen?",
    "Lufttüchtigkeitsprüfung unter Aufsicht durch Bewerber selbst vor Berechtigung erforderlich?",
  ],
  [
    "Muss ernanntes Prüfpersonal selbst eine Lufttüchtigkeitsprüfung unter Aufsicht bestehen?",
    "Lufttüchtigkeitsprüfung unter Aufsicht von ernanntem Prüfpersonal selbst zu bestehen?",
  ],
  [
    "Umfasst die behördlich gebilligte Kompetenzkontrolle Sicherheitsmanagement und menschliche Faktoren?",
    "Behördlich gebilligte Kompetenzkontrolle einschließlich Sicherheitsmanagement und menschlicher Faktoren?",
  ],
  [
    "Darf die CAO nach Teil-ML auf die Aufbewahrung der Begründungen für Abweichungen von Empfehlungen des Inhabers der Entwurfsgenehmigung verzichten?",
    "Verzicht der CAO nach Teil-ML auf Aufbewahrung der Begründungen für Abweichungen von Empfehlungen des Inhabers der Entwurfsgenehmigung zulässig?",
  ],
  [
    "Wie oft ist das Instandhaltungsprogramm (AMP) zu prüfen?",
    "Prüfintervall für das Instandhaltungsprogramm (AMP)?",
  ],
  ["Wer prüft nach Teil-ML die Wirksamkeit des AMP?", "AMP-Wirksamkeitsprüfung nach Teil-ML – durch wen?"],
  [
    "Wie überwacht die CAO das AMP und bewertet dessen Wirksamkeit?",
    "AMP-Überwachung und Wirksamkeitsbewertung durch CAO geregelt?",
  ],
  ["Wann erfordert die Prüfung eine AMP-Änderung?", "AMP-Änderung bei welchem Prüfergebnis nötig?"],
  [
    "Wer informiert bei Uneinigkeit über die AMP-Änderung welche Behörde?",
    "Uneinigkeit über die AMP-Änderung – wer informiert welche Behörde?",
  ],
  [
    "Schließt das CAE die vorgeschriebene AMP-Kopie für den Eigentümer aus?",
    "Vorgeschriebene AMP-Kopie für den Eigentümer laut CAE ausgeschlossen?",
  ],
  [
    "Muss die CAMO Änderungen ohne Vorabgenehmigung der Behörde nach genehmigtem Verfahren melden?",
    "Änderungen ohne behördliche Vorabgenehmigung von der CAMO nach genehmigtem Verfahren zu melden?",
  ],
  [
    "Erfasst das Meldesystem auch sonstige Fehler, Beinaheunfälle und intern gemeldete Gefahren?",
    "Auch sonstige Fehler, Beinaheunfälle und intern gemeldete Gefahren im Meldesystem erfasst?",
  ],
  [
    "Erfasst die Analyse die Faktoren, die zu Fehlern, Beinaheunfällen und intern gemeldeten Gefahren beitragen?",
    "Beitragende Faktoren bei Fehlern, Beinaheunfällen und intern gemeldeten Gefahren in der Analyse erfasst?",
  ],
  [
    "Sieht das Meldesystem ein Verfahren zur bedarfsgerechten Weitergabe von Sicherheitsinformationen vor?",
    "Verfahren zur bedarfsgerechten Weitergabe von Sicherheitsinformationen im Meldesystem vorgesehen?",
  ],
  [
    "Können ermittelte Ursachen und beitragende Faktoren im Sicherheitsrisikomanagement behandelt werden?",
    "Behandlung ermittelter Ursachen und beitragender Faktoren im Sicherheitsrisikomanagement möglich?",
  ],
  [
    "Gelten die vorgeschriebenen Aufbewahrungsfristen für Managementaufzeichnungen, Verträge und Unteraufträge?",
    "Vorgeschriebene Aufbewahrungsfristen für Managementaufzeichnungen, Verträge und Unteraufträge maßgeblich?",
  ],
  [
    "Gelten nur die zulässigen Unterlagen und nur im nicht gewerblichen Betrieb als AMP?",
    "Nur zulässige Unterlagen und nur im nicht gewerblichen Betrieb als AMP anerkannt?",
  ],
  [
    "Muss die Behörde des Eintragungsmitgliedstaats das Prüfprogramm vor Prüfbeginn annehmen?",
    "Prüfprogramm vor Prüfbeginn von der Behörde des Eintragungsmitgliedstaats anzunehmen?",
  ],
  ["Stimmen die Angaben zum selben Sachverhalt überein?", "Angaben zum selben Sachverhalt übereinstimmend?"],
  ["Existiert der genannte Abschnitt im Handbuch?", "Genannter Abschnitt vorhanden?"],
  [
    "Enthält das Verweisziel die angekündigte Information?",
    "Angekündigte Information am Verweisziel vorhanden?",
  ],
  ["Sind die angekündigten Inhalte vollständig?", "Angekündigte Inhalte vollständig?"],
  [
    "Sind Fachbegriffe und Abkürzungen innerhalb der Handbuchfassung einheitlich geschrieben?",
    "Fachbegriffe und Abkürzungen einheitlich geschrieben?",
  ],
  ["Entsprechen die Benennungen dem Vorzugsbegriff?", "Benennungen gemäß Vorzugsbegriff?"],
  [
    "Sind die im Handbuch verwendeten Kürzel aus drei bis sechs Großbuchstaben erklärt?",
    "Verwendete Kürzel aus drei bis sechs Großbuchstaben erklärt?",
  ],
  [
    "Stimmen Nummern und Überschriften im Verzeichnis mit der Gliederung überein?",
    "Nummern und Überschriften im Verzeichnis mit der Gliederung übereinstimmend?",
  ],
  [
    "Ist der Luftfahrzeugkategorie das erforderliche Muster zugeordnet?",
    "Erforderliches Muster der Luftfahrzeugkategorie zugeordnet?",
  ],
  [
    "Enthält die Zeile zur Triebwerksart mindestens eine zulässige Angabe zum Arbeitsumfang?",
    "Je Zeile zur Triebwerksart mindestens eine zulässige Angabe zum Arbeitsumfang?",
  ],
  [
    "Ist der Komponente eine zulässige Systemberechtigung zugeordnet?",
    "Zulässige Systemberechtigung der Komponente zugeordnet?",
  ],
  [
    "Hebt die Fußnote das gekennzeichnete Recht ausdrücklich auf?",
    "Markiertes Recht durch Fußnote ausdrücklich aufgehoben?",
  ],
])
export function checklistQuestion(question) {
  const label = checklistLabels.get(question)
  if (label) return label
  const short = question
    .replace(/^Sind (alle .+|Listenpunkte .+)\?$/, "$1?")
    .replace(/^Sind die (Voraussetzungen .+)\?$/, "$1?")
    .replace(/^Stimmt die (Gültigkeitsdauer .+)\?$/, "$1 korrekt?")
    .replace(/^Weicht die (Gültigkeitsdauer .+) von (.+) ab\?$/, "$1 abweichend von $2?")
    .replace(/^Erlaubt das CAE die (.+)\?$/, "$1 laut CAE zulässig?")
    .replace(
      /^Muss die zuständige Behörde das Verfahren (.+) genehmigen\?$/,
      "Verfahren $1 durch zuständige Behörde zu genehmigen?",
    )
    .replace(/^Ermöglicht das interne Meldesystem die (.+)\?$/, "$1 im internen Meldesystem möglich?")
    .replace(/^Ermöglicht das Meldesystem (?:auch )?die (.+)\?$/, "$1 im Meldesystem möglich?")
    .replace(
      /^Benennt der verantwortliche Betriebsleiter eine Person für (.+)\?$/,
      "Person für $1 durch verantwortlichen Betriebsleiter benannt?",
    )
    .replace(
      /^Deckt die gelistete Berechtigung die zugewiesene (.+) ab\?$/,
      "Zugewiesene $1 durch gelistete Berechtigung abgedeckt?",
    )
  return short === question ? question : short[0].toUpperCase() + short.slice(1)
}

function questionList(node, questions) {
  const labels = questions.map((q) => (typeof q === "string" ? checklistQuestion(q) : q))
  if (labels.length === 1) return node("p", labels[0])
  return node("ol", ...labels.map((label) => node("li", label)))
}

function catalogQuestions(node, questions, planned = false) {
  const list = questionList(node, questions)
  if (questions.length === 1) return planned ? node("div", "1 geplante Prüffrage", list) : list
  const label = questions.length + (planned ? " geplante Prüffragen" : " Prüffragen")
  return node("details", node("summary", label), list)
}

function topics(items, label) {
  const info = ({ code, requirement }) => requirement ?? ruleText(code)
  const sorted = items.toSorted((a, b) => info(a).order - info(b).order)
  return Map.groupBy(sorted, (item) => info(item).topic ?? label)
}

function* catalogSections(requirements) {
  for (const area of dimensions) {
    const items = rulesFor(area.id).map((code) => ({ code }))
    if (area.id === "compliance" && requirements)
      for (const [id, requirement] of Object.entries(requirements))
        if (!requirement.primary || ruleText(requirement.primary).topic !== requirement.topic)
          items.push({ id, requirement })
    for (const [label, group] of topics(items, area.label)) yield { ...area, label, items: group }
  }
}

function questionOrder(a, b) {
  const rank = ({ rule, term }) => ruleText(rule, term).order ?? -1
  return rank(a) - rank(b)
}

export function catalog({ context, view, node, table, lists }) {
  const root = node("div")
  root.className = "checks catalog"
  view.replaceChildren(root)
  const warning = node("p", "Änderungen im Browser nicht gespeichert.")
  warning.setAttribute("role", "alert")
  let group
  const edition = context.edition || state.edition
  function questionLink(id, text, target = true) {
    const link = node("a", checklistQuestion(text))
    link.href = mappingLink(edition, null, id)
    if (target) link.id = "catalog/" + id
    return link
  }

  for (const area of catalogSections(context.requirements)) {
    if (group !== area.group) root.append(node("h2", (group = area.group)))
    const items = node("ul")
    items.setAttribute("role", "list")
    if (area.label) root.append(node("h3", area.label))
    root.append(items)
    const planned = []
    for (const { code, id, requirement } of area.items) {
      if (!code) {
        const label = questionLink(id, requirement.question)
        if (!requirement.primary) planned.push(label)
        else {
          const shared = node("a", ruleName(requirement.primary))
          shared.href = "#catalog/" + requirement.primary
          items.append(node("li", label, node("small", "Regel · ", shared)))
        }
        continue
      }
      const box = node("input")
      box.type = "checkbox"
      box.value = code
      box.checked = !disabled.has(code)
      const { questions, byId, title } = ruleText(code)
      const label = ruleTitle(node, code, edition)
      const link = node("a", byId ? node("small", "Prüfen") : label)
      const heading = node("strong", byId ? label : link)
      if (byId) link.ariaLabel = title + " prüfen"
      box.setAttribute("aria-label", heading.textContent)
      const url = ruleLink(code, "auto", edition)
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
          if (!box.checked) ruleChoices.set(code, false)
          else if (unpublished.has(code)) ruleChoices.set(code, ruleDefinitions[code].version)
          else ruleChoices.delete(code)
          localStorage.setItem(ruleKey(), JSON.stringify(Object.fromEntries(ruleChoices)))
        } catch {
          if (!warning.isConnected) root.prepend(warning)
        }
      }
      const item = node("li", box, heading, ...(byId ? [link] : []), ...ruleDetails(node, code))
      item.id = "catalog/" + code
      items.append(item)
      const list = lists[code]
      if (list?.rows.length) {
        item.append(
          node(
            "details",
            node("summary", byId ? list.title : list.title + " · " + code),
            table(list.headers, list.rows),
          ),
        )
      }
      // Only the entry in the question's own topic is the return target.
      const labels = byId
        ? [...byId].flatMap(([key, text]) => {
            const req = context.requirements[key]
            const primary = req.primary === code
            if (primary && req.topic !== area.label) return []
            return questionLink(key, text, primary)
          })
        : questions
      item.append(catalogQuestions(node, labels))
    }
    if (planned.length) items.append(node("li", catalogQuestions(node, planned, true)))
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
  selection: routeParts,
  query,
}) {
  const [requestedEdition] = routeParts
  const params = new URLSearchParams(query)
  if (page === "protocol" && !params.has("case")) state.focus = ""
  const known = (id) => data.editions.includes(id)
  if (known(requestedEdition) || query !== undefined) {
    const result = params.get("result")
    const group = params.get("group")
    const rating = params.get("rating")
    Object.assign(state, {
      ...resultSelection(Object.hasOwn(metrics, result) ? result : "finding"),
      edition: known(requestedEdition) ? requestedEdition : state.edition,
      includeModel: params.get("model") === "1",
      chapter: params.get("chapter") ?? "",
      rule: params.get("rule") ?? "",
      filter: Object.hasOwn(ratings, rating) ? rating : "",
      focus: params.get("case") ? requestedEdition + "/" + params.get("case") : "",
    })
    if (["chapter", "rule", "none"].includes(group)) state.group = group === "none" ? "" : group
  }
  if (!requestedEdition && known(context.edition) && state.edition !== context.edition)
    Object.assign(state, { edition: context.edition, chapter: "", rule: "", focus: "", filter: "" })
  state.edition ||= data.latest
  const root = div("checks " + page)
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
  function div(className, ...children) {
    const el = node("div", ...children)
    el.className = className
    return el
  }
  function anchor(label, href) {
    const a = node("a", label)
    a.href = href
    return a
  }
  function syncRoute() {
    const hash = route(page, state)
    if (location.hash !== hash) history.replaceState(null, "", hash)
  }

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

  function protocolTransfer(doc, book) {
    const { id: edition } = doc
    const stale = () => !file.isConnected || state.edition !== edition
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
        if (stale()) return
        const { documents } = loadResults(all, input, keys)
        if (
          !(await context.confirmChange(
            "Arbeitsstand ersetzen?",
            "Das Laden ersetzt die Ergebnisse, Bewertungen und Kommentare aller Fassungen. Die bisherigen KI-Rohantworten im Tab gehen verloren.",
            "Ersetzen",
          ))
        )
          return
        if (stale()) return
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
        })
        draw("Prüfprotokoll geladen.", "status")
      } catch (error) {
        if (stale()) return
        draw(
          error.message === "Invalid basis"
            ? "Das Protokoll beruht auf einer anderen Prüfgrundlage."
            : "Prüfprotokoll unvollständig oder Format nicht unterstützt.",
        )
      }
    }
    return div(
      "actions",
      button("Laden", () => file.click()),
      file,
    )
  }

  async function prepare(doc, { jobs, localCount }, runLocal) {
    const { rule, status, chapter } = state
    const dialog = node(
      "dialog",
      node("h2", [doc.id, rule && ruleName(rule)].filter(Boolean).join(" · ") + " prüfen"),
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
      cancel()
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
      batch = prepareModel(jobs)
      const { usd, paid, notice } = await estimate(jobs, abort.signal)
      const unpriced = paid === false && usd === undefined
      if (!unpriced && (!Number.isFinite(usd) || usd < 0)) throw Error()
      start.classList.toggle("paid", paid)
      price.textContent = unpriced
        ? defaultModel
        : defaultModel + " · Geschätzt " + money(usd) + ". Kosten können abweichen."
      if (notice) price.after(node("p", notice))
      if (credentialLabel) dialog.insertBefore(node("label", credentialLabel, key), start)
      start.disabled = false
    } catch (error) {
      price.textContent = error instanceof RangeError ? modelError(error) : "Modellpreise nicht verfügbar."
    }
    async function run() {
      const token = key.value.trim()
      if (credentialLabel && !token) {
        key.required = true
        key.value = ""
        key.reportValidity()
        return
      }
      key.value = ""
      key.disabled = start.disabled = true
      stop.textContent = "Abbrechen"
      const progressText = node("p")
      dialog.append(progressText)
      runLocal()
      const log = { stamp: fileStamp(), lines: [] }
      logs.push(log)
      let done = 0
      const showProgress = () => {
        progressText.textContent = done + " von " + jobs.length + " Antworten verarbeitet"
      }
      showProgress()
      try {
        await runModel(engine, batch, {
          key: token,
          signal: abort.signal,
          log: (line) => log.lines.push(line),
          save(result) {
            applyResults(doc, [result])
            updated = true
            done++
            showProgress()
          },
        })
      } catch (error) {
        if (dialog.open) {
          dialog.close("KI-Prüfung gestoppt. " + modelError(error) + ". " + progressText.textContent + ".")
        }
        return
      }
      if (status === "pending") state.status = "all"
      dialog.close()
    }
  }

  function comparison(empty) {
    const { chapter, status, edition } = state
    const documents = data.documents
    const sets = documents.map((d) => rowsByRule(filterChecks(d, prepared(d).rows, { chapter })))
    const matrix = []
    for (const area of catalogSections()) {
      for (const { code } of area.items) {
        const counts = sets.map((byRule) => comparisonCount(byRule.get(code) ?? [], status))
        if (!counts.some((count) => count > 0)) continue
        const cells = counts.map((count, i) => {
          if (count === null) return "–"
          const d = documents[i].id
          const link = anchor(count, ruleLink(code, status, d))
          link.ariaLabel = [d, ruleName(code), metrics[status], link.textContent].join(" · ")
          return link
        })
        const dimension = node("span", node("strong", area.group))
        if (area.label) dimension.append(" (" + area.label + ")")
        matrix.push([dimension, ruleTitle(node, code, edition), ...cells])
      }
    }
    return matrix.length
      ? table(["Prüfdimension (Prüfaspekt)", "Prüfregel", ...documents.map((d) => d.id)], matrix, edition)
      : empty("Keine Ergebnisse für diesen Filter.")
  }

  function quote(source, doc, titles) {
    const text = source.quote || source.text
    const parts = source.incomplete === false && doc.checks.layout?.[source.section]
    if (!parts) return node("blockquote", text)
    const container = div("original")
    let offset = 0,
      last = "",
      currentSection = "",
      part
    const flush = () => {
      if (part) container.append(htmlBlock(part))
      part = null
    }
    for (const [id, length, tag, key] of parts) {
      if (last !== key + tag || currentSection !== id) flush()
      if (currentSection !== id) {
        currentSection = id
        const title = titles.get(id)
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

  function viewSelection() {
    if (!ruleEnabled(state.rule, true, disabled)) state.rule = ""
    const rule = page === "check" ? state.rule : ""
    if (rule && ruleDefinitions[rule]?.mode !== "local") state.includeModel = true
    const { edition, includeModel } = state
    if (!rule && !includeModel && state.status === "pending") Object.assign(state, resultSelection("finding"))
    context.edition = edition
    const doc = data.documents.find((d) => d.id === edition)
    const outline = flatten(doc.outline)
    const titles = new Map(outline)
    if (!titles.has(state.chapter)) state.chapter = ""
    const book = page === "comparison" ? null : bookFor(doc)
    if (rule && params.get("result") === "auto") {
      params.delete("result")
      state.status = "auto"
    }
    const selection =
      page === "check" ? selectChecks(data, state, { disabled, book, compare: questionOrder }) : null
    if (selection && state.status === "auto") Object.assign(state, resultSelection(selection.status))
    return { rule, doc, outline, titles, book, selection }
  }
  function draw(message = "", role = "alert") {
    const { rule, doc, outline, titles, book, selection } = viewSelection()
    const { edition, includeModel, chapter, status } = state
    function locationLabel(value) {
      return locationParts(value)
        .map((id) => sectionLabel(id, titles.get(id) ?? id, true))
        .join(" · ")
    }
    const bar = div("row")
    if (!rule) {
      const mode = div(
        "mode",
        button("Lokal", () => change({ includeModel: false, rule: "", focus: "" }), !includeModel),
        button("Lokal + KI", () => change({ includeModel: true }), includeModel),
      )
      bar.append(mode)
    }
    const chapterPicker = () =>
      select(
        "Kapitel",
        [["", "Alle"], ...outline.map(([id, title]) => [id, sectionLabel(id, title)])],
        chapter,
        (value) => change({ chapter: value, focus: "" }),
      )
    const controls = div("checkFilters")
    root.replaceChildren(controls, bar)
    if (message) {
      const notice = node("p", message)
      notice.setAttribute("role", role)
      root.append(notice)
    }
    const noneActive = Object.keys(ruleDefinitions).every((code) => disabled.has(code))
    function empty(text) {
      if (!noneActive) return node("p", text)
      const link = anchor("Regelkatalog", "#catalog")
      return node("p", "Keine Regel aktiv. ", link)
    }
    if (page === "comparison") {
      state.rule = state.focus = ""
      syncRoute()
      controls.append(
        chapterPicker(),
        select(
          "Ergebnis",
          Object.entries(metrics).filter(([id]) => includeModel || id !== "pending"),
          status,
          (value) => change(resultSelection(value)),
        ),
      )
      root.append(comparison(empty))
      return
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
    const { sources, current, byId } =
      selection?.entries ?? reviewEntries(doc, prepared(doc).rows, book.records)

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

    const transfer = protocolTransfer(doc, book)
    bar.append(transfer)
    if (page === "protocol") drawProtocol()
    else drawChecks()
    function drawProtocol() {
      syncRoute()
      controls.append(picker)
      transfer.append(
        button("Speichern", async () => {
          try {
            saveProtocol(await allResults())
          } catch {
            draw("Arbeitsstand nicht vollständig verfügbar.")
          }
        }),
      )
      bar.after(
        node("small", "Gespeichert werden alle Ergebnisse, Einstufungen und Kommentare aller Fassungen."),
      )
      const filters = div("actions")
      const groups = Map.groupBy(current, (entry) => entry.rating)
      groups.set("", current)
      for (const [key, label] of Object.entries({ "": "Alle", ...ratings })) {
        const n = groups.get(key)?.length ?? 0
        if (!key || n || state.filter === key)
          filters.append(
            button(label + " · " + n, () => change({ filter: key, focus: "" }), state.filter === key),
          )
      }
      if (!noneActive) root.append(filters, progress(groups.get("open")?.length ?? 0, current.length))
      const entries = (groups.get(state.filter) ?? []).toSorted((a, b) => questionOrder(a.finding, b.finding))
      if (entries.length)
        root.append(
          table(
            ["Fundstelle", "Regel", "Einstufung", "Kommentar"],
            entries.map((entry) => {
              const f = entry.finding
              const a = anchor(
                locationLabel(f.location) + (f.target ? " → " + locationLabel(f.target) : ""),
                findingLink(f),
              )
              const choice = select("Einstufung", Object.entries(ratings), entry.rating, (rating) => {
                edit(entry, { rating })
                draw()
              })
              choice.className = "rating"
              const { title, questions, topic } = ruleText(f.rule, f.term)
              const detail = node(
                "div",
                ...(topic ? [node("small", topic), node("br")] : []),
                node("strong", topic ? title : f.rule + " · " + title),
                questionList(node, questions),
              )
              if (f.reason) detail.append(node("small", f.reason))
              return [a, detail, choice, comment(entry)]
            }),
          ),
        )
      else
        root.append(
          empty(state.filter ? "Keine Auffälligkeiten mit dieser Einstufung." : "Keine Auffälligkeiten."),
        )
      if (state.focus) {
        const index = entries.findIndex((entry) => entry.finding.id === state.focus)
        const row = root.querySelector("tbody")?.rows[index]
        if (row) {
          row.tabIndex = -1
          row.focus()
        }
      }
      const exports = div("actions")
      for (const log of logs)
        exports.append(
          button("KI-Log " + log.stamp, () =>
            download("model-log_" + log.stamp + ".jsonl", log.lines.join("")),
          ),
        )
      if (logs.length) root.append(exports)
    }
    function drawChecks() {
      const focused = byId.get(state.focus)
      if (focused && focused.rating !== "open" && !state.group) state.group = "chapter"
      syncRoute()
      if (noneActive) {
        controls.append(picker)
        root.append(empty())
        return
      }
      const { group } = state
      const { scope, counts, total, ids, count } = selection
      const visible = group ? selection.matches : selection.active
      drawSummary()
      if (!visible.length) return drawEmpty()
      drawCases(group, visible)
      function drawSummary() {
        controls.append(
          picker,
          chapterPicker(),
          select(
            "Gruppierung",
            [
              ["", "–"],
              ["chapter", "Kapitel"],
              ["rule", "Prüfdimensionen"],
            ],
            group,
            (value) => change({ group: value, focus: "" }),
          ),
        )
        const summary = div("actions metrics")
        if (rule) {
          const label = ruleText(rule).byId ? ruleName(rule) : "Regel " + rule
          const reset = button(label + " ×", () => change({ rule: "", focus: "" }), true)
          reset.className = "ruleFilter"
          reset.setAttribute("aria-label", label + " – Filter entfernen")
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
            if (selection.jobs.length) return prepare(doc, selection, runLocal)
            runLocal()
            action.textContent = "Geprüft · " + selection.localCount
            setTimeout(() => {
              action.textContent = title
            }, 1500)
          })
          action.setAttribute("aria-live", "polite")
          action.className = "run"
          summary.append(action)
        }
        root.append(summary)
        if (total) root.append(progress(ids.length, total))
        function runLocal() {
          applyResults(doc, selection.runLocal())
        }
      }
      function drawEmpty() {
        if (total) {
          const link = anchor("Prüfprotokoll →", route("protocol", { ...state, filter: "", focus: "" }))
          root.append(node("p", "Keine offenen Auffälligkeiten für diese Auswahl. ", link))
        } else {
          root.append(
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
      }
    }
    function drawCases(group, visible) {
      const boxes = new Map()
      function reveal(id) {
        const box = boxes.get(id)
        state.focus = id
        for (let el = box; el; el = el.parentElement) if (el.tagName === "DETAILS") el.open = true
        box.firstChild.focus({ preventScroll: true })
        box.scrollIntoView({ block: "start" })
      }
      function evaluate(r, box, item) {
        const actions = div("actions")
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
                change({ focus: active ? r.id : (selection.next(r.id) ?? (group ? r.id : "")) })
              },
              active,
            ),
          )
        }
        box.append(comment(item), actions)
      }

      function details(code) {
        const box = node(
          "details",
          node("summary", ruleText(code).byId ? "Prüfdetails" : "Prüfdetails · " + code),
        )
        box.className = "ruleText"
        box.append(...ruleDetails(node, code, selection.modelByRule.get(code)))
        if (!rule) {
          const link = anchor("Nur diese Regel", ruleLink(code))
          box.append(link)
        }
        return box
      }
      function criteria(box, { rule: code, term }) {
        const requirement = context.requirements[term]
        if (!requirement || !ruleText(code).byId?.has(term)) return
        const { when, text } = requirement
        if (when && when !== "always") box.append(node("small", "Anwendung · " + when))
        if (!ruleDefinitions[code].question && text && text !== requirement.question)
          box.append(node("small", "Prüfkriterium · " + text))
      }
      function caseView(r) {
        const badge = node("span", r.pending ? metrics.pending : metrics[r.resultClass])
        badge.className = r.pending ? "pending" : "status " + r.resultClass
        const target = [...new Set(locationParts(r.target))]
          .filter((t) => titles.has(t) && t !== sectionId(r.location))
          .map(locationLabel)
          .join(", ")
        const { questions } = ruleText(r.rule, r.term)
        const term = !ruleText(r.rule).byId && r.term
        const title =
          (questions.length === 1 ? checklistQuestion(questions[0]) + " · " : "") +
          (term ? term + " · " : "") +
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
          if (group !== "rule") box.append(node("h3", ruleTitle(node, r.rule, edition)))
          const quotes = sources(r)
          if (r.reason) box.append(node("p", r.reason))
          if (quotes.length) {
            const excerpts = node("details", node("summary", "Textstellen"))
            excerpts.open = r.resultClass === "finding"
            for (const s of quotes) {
              const where = s.location ?? s.section
              const link = anchor(locationLabel(where), "#" + sourceAnchor(edition, where))
              link.title = "Im Handbuch öffnen"
              link.onclick = () => {
                state.focus = r.id
                syncRoute()
              }
              excerpts.append(node("small", link), quote(s, doc, titles))
            }
            box.append(excerpts)
          } else box.append(node("small", locationLabel(r.location)))
          if (group === "rule") criteria(box, r)
          else {
            const info = details(r.rule)
            criteria(info, r)
            box.append(info)
          }
          if (questions.length > 1) box.append(questionList(node, questions))
          if (item) evaluate(r, box, item)
        }
        box.firstChild.onclick = () => {
          state.focus = r.id
        }
        return box
      }
      function branch(parent, ...title) {
        const box = node("details", node("summary", ...title))
        box.className = "branch"
        parent.append(box)
        return box
      }
      if (group === "rule") {
        function nest(parent, chapters) {
          for (const c of chapters) {
            const b = branch(parent, sectionLabel(c.id, c.title))
            b.append(...c.own.map(caseView))
            nest(b, c.nested)
          }
        }
        for (const d of checkTree(doc, visible)) {
          const parent = branch(root, d.name)
          for (const area of d.areas) {
            const sub = area.name ? branch(parent, area.name) : parent
            for (const item of area.rules) {
              const b = branch(
                sub,
                ruleTitle(node, item.code, edition),
                item.count === 1 ? " · 1 Fall" : " · " + item.count + " Fälle",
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
          if (list) branch(root, sectionLabel(id, title)).append(...list.map(caseView))
        }
      } else root.append(...visible.map(caseView))
      if (boxes.has(state.focus)) reveal(state.focus)
      else if (!group) boxes.get(visible[0].id).open = true
    }
  }
  draw()
}
