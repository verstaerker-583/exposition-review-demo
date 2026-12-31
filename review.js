import { classify } from "./rules/shared.js"
import { linkCitation } from "./rules/missing-links.js"
import {
  catalogRule,
  catalogRules,
  dimensions,
  isAssigned,
  reviewProfile,
  ruleAspect,
  ruleDefinitions,
  rulesFor,
  ruleVersion,
  topicFor,
} from "./rules/review-plan.js"
import { automaticResults, indexById, jobResult, modelJob } from "./rules/review-results.js"

export { diagramEvidence, expandDocument, normalizeResponse, resolveMapping } from "./rules/shared.js"
export { loadLanguageLists, compileTerminology } from "./rules/language.js"
export {
  activateCame,
  browserPlans,
  caeView,
  catalogRule,
  catalogRules,
  dimensions,
  expandCivil,
  generateTasks,
  loadCatalog,
  outline,
  planDocument,
  prepareDocument,
  prepareReview,
  reviewProfile,
  ruleAspect,
  ruleDefinitions,
  rulesFor,
  ruleVersion,
  unreleasedQuestions,
} from "./rules/review-plan.js"
export * from "./rules/review-results.js"

// A location can itself contain the separator. Consume the longest unused match first.
function matchesTargets(locations, rest, allowTrailingSeparator) {
  const separator = " · "
  while (rest) {
    if (locations.has(rest)) return true
    let match = ""
    for (const location of locations)
      if (location?.length > match.length && rest.startsWith(location + separator)) match = location
    if (!match) return false
    locations.delete(match)
    rest = rest.slice(match.length + separator.length)
    if (!rest && !allowTrailingSeparator) return false
  }
  return true
}

function matchesEvidence(task, base, row) {
  if (row.location === base.location && row.target === base.target) return true
  if (task.semantic && typeof row.target === "string") {
    const locations = new Set(task.sources.map((p) => p.location))
    if (!locations.delete(row.location)) return false
    return matchesTargets(locations, row.target, true)
  }
  if (row.pending || task.verdict || !task.parts || typeof row.target !== "string") return false
  if (task.rule === "checkPrerequisites") {
    const locations = new Set([task.source, ...task.parts, ...(task.via ?? [])].map((p) => p.location))
    if (row.location !== (task.fork && task.via.length ? task.via[0] : task.source).location) return false
    locations.delete(row.location)
    return matchesTargets(locations, row.target, false)
  }
  return (
    ["checkThresholds", "explainAbbreviations"].includes(task.rule) &&
    row.location === base.location &&
    task.parts.some((p) => p.location === row.target)
  )
}

const isModel = (model) =>
  typeof model === "string" && !["local", "JavaScript"].includes(model) && /^\S+$/.test(model)
export const usableModelResult = (result) => result.resultClass !== "failed"

const utc = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
export const resultId = ({ id, model }) => JSON.stringify([id, model])
function validResult(row, task) {
  const { valid, verdict, reason } = row
  return (
    only(row, [
      "id",
      "rule",
      "term",
      "location",
      "target",
      "reason",
      "valid",
      "verdict",
      "model",
      "resultKey",
      "requestedAt",
      "version",
    ]) &&
    typeof valid === "boolean" &&
    (!("term" in row) || (valid && !task.term && isAssigned(row.rule, row.term))) &&
    (["clear", "finding", "notice", "technical", "open"].includes(verdict) ||
      (!valid && (verdict === null || verdict === "unknown"))) &&
    (reason === undefined || typeof reason === "string")
  )
}

// A rerun may replace a decision. A second copy of the same attempt must agree.
function conflictingResult(prior, row) {
  return (
    prior?.resultKey === row.resultKey &&
    prior.model === row.model &&
    prior.version === row.version &&
    prior.requestedAt === row.requestedAt &&
    ["valid", "verdict", "term", "location", "target", "reason"].some((key) => prior[key] !== row[key])
  )
}

function validateRecords({ checks, records: previous = [] }, records, keyFor) {
  const tasks = taskIndex(checks)
  const known = indexById(previous)
  if (indexById(records).size !== records.length) throw Error("Duplicate model result")
  return records.filter((row) => {
    const { id, rule, model, resultKey, requestedAt, version } = row
    const pair = tasks.get(id)
    if (!pair || pair.task.verdict) return false
    const { task, plan } = pair
    if (
      typeof resultKey !== "string" ||
      !isModel(model) ||
      !/^[a-f0-9]{64}$/.test(resultKey) ||
      task.rule !== rule ||
      !Number.isSafeInteger(version) ||
      version < 1
    )
      throw Error("Invalid model result: " + id)
    if (resultKey !== keyFor(task, model, plan.quantities?.[id]) || version !== ruleVersion(rule))
      return false
    const [base] = automaticResults({ ...plan, tasks: [task] })
    if (!utc(requestedAt) || !validResult(row, task) || !matchesEvidence(task, base, row))
      throw Error("Invalid model result: " + id)
    if (conflictingResult(known.get(id), row)) throw Error("Conflicting model result: " + id)
    return true
  })
}

export function acceptAnswer(item, reply, resultKey) {
  if (reply.taskId !== item.job.id || !isModel(reply.model) || !utc(reply.requestedAt))
    throw Error("Unexpected model response")
  return { ...jobResult(item, reply), model: reply.model, resultKey, requestedAt: reply.requestedAt }
}

function modelRecord(row, checks) {
  const { id, rule, term, location, target, reason, valid, status, model, resultKey, requestedAt } = row
  return {
    id,
    rule,
    // Only the answer can identify the question for some shared tasks.
    ...(term && !taskIndex(checks).get(id).task.term && { term }),
    location,
    target,
    ...(reason && { reason }),
    valid,
    verdict: status,
    model,
    resultKey,
    requestedAt,
    version: ruleVersion(rule),
  }
}

const EDITION_ORDER = new Intl.Collator("en", { numeric: true })
export function exportResults({ documents }, { protocol = false, disabled } = {}) {
  const rules = {}
  return {
    ...(protocol && { exportedAt: new Date().toISOString(), basis: protocolBasis(documents), rules }),
    documents: documents
      .toSorted((a, b) => EDITION_ORDER.compare(a.id, b.id))
      .map((doc) => {
        const { id, basis, local, records } = doc
        const assessments = currentAssessments(doc, doc.assessments ?? []).map(assessment)
        if (protocol) return protocolDocument(doc, assessments, rules, disabled)
        return {
          id,
          records,
          ...((assessments.length || local?.length) && { basis }),
          ...(assessments.length && { assessments }),
          ...(local?.length && { local }),
        }
      }),
  }
}

// Keep protocol identity stable across editorial changes and display label corrections.
export function reviewBasis(checks) {
  return JSON.stringify(checks, (key, value) => {
    // The local verdict and its evidence identify the case. Its explanation can be reworded.
    if (key === "assessment") return { ...value, reason: undefined, applicable: undefined }
    if (value?.rule === "checkSpelling" && value.term) return { ...value, term: undefined }
    if (value?.rule === "checkAircraftRights" && value.term === "workScope")
      return { ...value, term: "Arbeitsumfang" }
    return value
  })
}

// Plans are immutable. Reuse the same task index for imports, protocols and excerpts.
const indexes = new WeakMap()
export function taskIndex(checks) {
  return indexes.getOrInsertComputed(checks, () => {
    const tasks = new Map()
    for (const plan of checks.plans) for (const task of plan.tasks) tasks.set(task.id, { task, plan })
    return tasks
  })
}
function excerpts(tasks, r) {
  const { task, plan } = tasks.get(r.id)
  if (task.semantic && r.location) {
    const selected = task.sources.filter(
      (p) => p.location === r.location || (" · " + r.target + " · ").includes(" · " + p.location + " · "),
    )
    return selected
  }
  const related =
    task.rule === "resolveLinks" ? tasks.get(r.id.replace("/resolveLinks/", "/checkLinkContent/")) : null
  const sources = related?.task.sources ??
    plan.quantities?.[r.id]?.sources ??
    task.sources ??
    r.sources ??
    task.assessment?.sources ?? [task.source]
  const list = sources
    .map((s) =>
      s?.diagrams
        ? {
            ...s,
            text: [s.text, ...Object.keys(s.diagrams).map((key) => linkCitation(s, key))]
              .filter(Boolean)
              .join("\n"),
          }
        : s,
    )
    .filter((s) => s && (s.text || s.quote))
  if (
    ["checkThresholds", "explainAbbreviations"].includes(r.rule) &&
    r.target &&
    !list.some((s) => s.location === r.target)
  ) {
    const proof = task.parts?.find((p) => p.location === r.target)
    if (proof) list.push(proof)
  }
  return list
}

function classified(row, task) {
  return { ...row, resultClass: row.valid ? classify(row.verdict, task) : "failed" }
}
export function prepareChecks(doc, includeModel = false, { disabled, catalog = false, rule } = {}) {
  const lookup = typeof catalog === "function" ? catalog : catalogRule
  const saved = indexById(doc.records)
  const local = indexById(doc.local ?? [])
  const rows = [],
    plans = doc.checks.plans
  for (const plan of plans) {
    const tasks = plan.tasks.filter((task) => {
      const entry = catalog ? lookup(task) : ruleDefinitions[task.rule]
      if (!entry || (!includeModel && entry.mode !== "local")) return false
      const code = catalog ? entry.code : task.rule
      return (!rule || code === rule) && !disabled?.has(code)
    })
    if (!tasks.length) continue
    const unresolved = tasks.filter((t) => t.verdict || !saved.has(t.id))
    const defaults = indexById(automaticResults({ ...plan, tasks: unresolved }))
    for (const task of tasks) {
      const direct = !!task.verdict
      const result = direct ? local.get(task.id) : saved.get(task.id)
      const pending = !direct && !result
      rows.push({
        ...(defaults.get(task.id) ?? classified(result, task)),
        direct,
        ...(direct && { model: "JavaScript" }),
        ...(result?.requestedAt && { checkedAt: result.requestedAt }),
        ...(direct && result && { checkedAt: result.checkedAt }),
        ...(task.term && { term: task.term }),
        ...(catalog && { code: lookup(task).code }),
        doc: doc.id,
        scope: plan.aspect,
        pending,
      })
    }
  }
  return { plans, rows }
}

export function matchesResult(row, status = "all") {
  if (status === "all") return true
  if (status === "pending") return row.pending
  return row.resultClass === status
}

export const locationParts = (text) => text?.split(" · ") ?? []
export function sectionId(text) {
  if (text == null) return
  const end = text.indexOf(" · ")
  return end < 0 ? text : text.slice(0, end)
}

export function filterChecks(doc, rows, { chapter = "", status = "all", rule = "" } = {}) {
  const branch = chapter && flatten(doc.outline).find(([id]) => id === chapter)
  if (chapter && !branch) return []
  const sections = branch && new Set(flatten([branch]).map(([id]) => id))
  return rows.filter(
    (r) =>
      (!rule || rowCode(r) === rule) &&
      matchesResult(r, status) &&
      (!chapter ||
        sections.has(sectionId(r.location)) ||
        locationParts(r.target).some((id) => sections.has(id))),
  )
}

const rowCode = (row) => row.code ?? row.rule
export const rowsByRule = (rows) => Map.groupBy(rows, rowCode)
export const rowsBySection = (rows) => Map.groupBy(rows, (r) => sectionId(r.location))

export function checkTree(doc, visible) {
  const byMethod = Map.groupBy(visible, (row) => row.rule)
  function chapters(items, bySection) {
    return items.flatMap(([id, title, children]) => {
      const nested = chapters(children, bySection),
        own = bySection.get(id) ?? []
      return own.length || nested.length ? [{ id, title, own, nested }] : []
    })
  }
  function branch(code, matches) {
    return { code, count: matches.length, chapters: chapters(doc.outline, rowsBySection(matches)) }
  }
  const groups = []
  for (const [name, group] of Map.groupBy(dimensions, (area) => area.group)) {
    const areas = []
    for (const d of group) {
      if (d.id === "compliance") {
        const rows = visible.filter((r) => ruleAspect(r.rule) === d.id)
        const byTopic = Map.groupBy(rows, topicFor)
        for (const [topic, entries] of byTopic)
          areas.push({
            name: topic,
            rules: Array.from(rowsByRule(entries), ([key, list]) => branch(key, list)),
          })
        continue
      }
      const ruleGroups = []
      for (const method of rulesFor(d.id)) {
        const matches = byMethod.get(method)
        if (matches) ruleGroups.push(branch(rowCode(matches[0]), matches))
      }
      if (ruleGroups.length) areas.push({ name: d.label, rules: ruleGroups })
    }
    if (areas.length) groups.push({ name, areas })
  }
  return groups
}

const RATINGS = {
  open: "Offen",
  confirmed: "Bestätigt",
  dismissed: "Verworfen",
  ignored: "Ausgeblendet",
}
export const flatten = (items) => items.flatMap((item) => [item, ...flatten(item[2])])

export function resultMetrics(rows) {
  const counts = { all: rows.length, finding: 0, failed: 0, technical: 0, pending: 0, clear: 0 }
  for (const row of rows) counts[row.pending ? "pending" : row.resultClass]++
  return counts
}

// Mapping points to a specific case. The catalog opens a result group.
export function priorityResult(rows) {
  for (const status of ["finding", "failed", "technical", "pending", "clear"]) {
    const match = rows.find((row) => matchesResult(row, status))
    if (match) return { status, id: match.id }
  }
}

export function defaultResult(rows) {
  return defaultStatus(resultMetrics(rows))
}
function defaultStatus(counts) {
  return counts.finding ? "finding" : counts.pending ? "pending" : "all"
}
export function comparisonCount(rows, metric) {
  const counts = resultMetrics(rows)
  if (!rows.length || (metric !== "all" && metric !== "pending" && counts.pending === rows.length))
    return null
  return counts[metric]
}

// A technical revision or wording change leaves the evidence unchanged.
function evidenceKey({ id, edition, date, rule, term, location, target, resultClass, model, sources }) {
  return JSON.stringify([
    id,
    edition,
    date,
    rule,
    ruleAspect(rule) === "compliance" ? term : null,
    location,
    target,
    resultClass,
    model,
    sources.map((s) => [s.location, s.text]),
  ])
}

const LOCATION_ORDER = new Intl.Collator("de", { numeric: true })
export function reviewEntries(doc, rows, records = []) {
  const edition = doc.id
  const tasks = taskIndex(doc.checks)
  const sources = (r) => excerpts(tasks, r)
  const index = new Map(flatten(doc.outline).map(([id], i) => [id, i]))
  const order = (a, b) =>
    index.get(sectionId(a.location)) - index.get(sectionId(b.location)) ||
    LOCATION_ORDER.compare(a.location, b.location)
  const findings = rows.filter((r) => r.resultClass === "finding").sort(order)
  const stored = new Map()
  for (const entry of records) stored.getOrInsert(evidenceKey(entry.finding), entry)
  const current = findings.map((r) => {
    const finding = {
      id: r.id,
      edition,
      date: doc.date,
      rule: r.rule,
      version: ruleVersion(r.rule),
      term: r.term ?? tasks.get(r.id).task.term,
      location: r.location,
      target: r.target ?? "",
      resultClass: r.resultClass,
      reason: r.reason ?? "",
      model: r.direct ? "local" : r.model,
      sources: sources(r).map((s) => ({ location: s.location ?? s.section, text: s.quote || s.text })),
    }
    const entry = stored.size && stored.get(evidenceKey(finding))
    if (!entry) return { finding, rating: "open", comment: "", updatedAt: null }
    entry.finding = finding
    return entry
  })
  const byId = new Map(current.map((x) => [x.finding.id, x]))
  return { current, byId, sources, order }
}

const identifier = (x) => typeof x === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x)
const only = (value, keys) => Object.keys(value).every((key) => keys.includes(key))

// Reconstruct evidence from the current plan; the exchange file carries no copies of excerpts.
function findingIndex(doc, records) {
  const { rows } = prepareChecks({ ...doc, records: [] }, true)
  const tasks = taskIndex(doc.checks)
  const entries = reviewEntries(doc, [
    ...rows.filter((r) => r.direct),
    ...records.map((r) => classified(r, tasks.get(r.id).task)),
  ])
  return new Map(entries.current.map((e) => [resultId(e.finding), e]))
}

export function assessment({ finding, rating, comment, updatedAt, clientId }) {
  return {
    id: finding.id,
    model: finding.model,
    location: finding.location,
    target: finding.target,
    version: ruleVersion(finding.rule),
    ...(rating !== "open" && { rating }),
    ...(comment && { comment }),
    ...(updatedAt && { updatedAt }),
    ...(clientId && { clientId }),
  }
}
function currentAssessments(doc, entries) {
  if (!entries.length) return []
  const available = findingIndex(doc, doc.records)
  return entries.filter(({ finding, rating, comment }) => {
    const current = available.get(resultId(finding))
    return (comment || rating !== "open") && current && evidenceKey(current.finding) === evidenceKey(finding)
  })
}

// A protocol names the question once. Case IDs still identify the exact evidence and model request.
function protocolBasis(documents) {
  const bases = new Set(documents.map((doc) => doc.checks.basis ?? reviewProfile.basis))
  if (bases.size !== 1) throw Error("Invalid basis")
  return [...bases][0]
}

function protocolDocument(doc, assessments, rules, disabled) {
  const { rows } = prepareChecks(doc, true, { catalog: true, disabled })
  const cases = new Map()
  const local = []
  for (const row of rows) {
    if (row.pending) continue
    const { code, question, version } = catalogRules[row.code]
    rules[code] ??= { question, version }
    cases.set(row.id, code)
    if (row.direct)
      local.push({
        id: row.id,
        rule: code,
        verdict: row.resultClass,
        ...(row.checkedAt && { checkedAt: row.checkedAt }),
      })
  }
  const selected = (row) => cases.has(row.id)
  const records = doc.records.filter(selected).map((row) => {
    const result = { ...row, rule: cases.get(row.id) }
    delete result.term
    delete result.version
    return result
  })
  const notes = assessments.filter(selected)
  return {
    id: doc.id,
    basis: doc.basis,
    records,
    ...(local.length && { local }),
    ...(notes.length && { assessments: notes }),
  }
}

function protocolSource(doc, source, rules) {
  const tasks = taskIndex(doc.checks)
  const cases = new Set()
  function resolve({ id, rule }, direct) {
    const task = tasks.get(id)?.task
    if (
      !task ||
      !!task.verdict !== direct ||
      cases.has(id) ||
      !Object.hasOwn(rules, rule) ||
      catalogRule(task)?.code !== rule
    )
      throw Error("Invalid protocol case")
    cases.add(id)
    return task
  }
  if (!source || !Array.isArray(source.records) || ("local" in source && !Array.isArray(source.local)))
    throw Error("Invalid protocol")
  if (source.basis !== doc.basis) throw Error("Invalid basis")
  const records = source.records.map((row) => {
    if ("term" in row || "version" in row) throw Error("Invalid model result")
    const task = resolve(row, false)
    const { term, version } = catalogRules[row.rule]
    return {
      ...row,
      rule: task.rule,
      ...(term && !task.term && row.valid && { term }),
      version,
    }
  })
  const local = []
  for (const row of source.local ?? []) {
    const task = resolve(row, true)
    if (
      !only(row, ["id", "rule", "verdict", "checkedAt"]) ||
      row.verdict !== classify(task.assessment?.status ?? task.verdict, task)
    )
      throw Error("Invalid local check")
    if ("checkedAt" in row)
      local.push({ id: row.id, version: ruleVersion(task.rule), checkedAt: row.checkedAt })
  }
  if (source.assessments?.some((a) => !cases.has(a.id))) throw Error("Invalid assessment")
  return { selected: { ...source, records, local }, cases }
}

function restoreLocal(checks, local, refresh) {
  const tasks = taskIndex(checks)
  return local.filter((row) => {
    const task = tasks.get(row.id)?.task
    const current = task?.verdict && row.version === ruleVersion(task.rule)
    if (refresh && !current) return false
    if (!current || !utc(row.checkedAt) || !only(row, ["id", "version", "checkedAt"]))
      throw Error("Invalid local check")
    return true
  })
}

export function importResults(doc, source, keyFor, { refresh = false } = {}) {
  if (
    source?.id !== doc.id ||
    !only(source, ["id", "basis", "records", "local", "assessments"]) ||
    !Array.isArray(source.records)
  )
    throw Error("Invalid edition")
  const { basis, local = [], assessments = [] } = source
  if (!Array.isArray(local) || !Array.isArray(assessments) || indexById(local).size !== local.length)
    throw Error("Invalid protocol")
  const records = validateRecords(doc, source.records, keyFor)
  if (!refresh && records.length !== source.records.length) throw Error("Outdated model results")
  const hasProtocol = local.length || assessments.length
  if ((basis !== undefined || hasProtocol) && basis !== doc.basis) {
    if (refresh) return { ...doc, records }
    throw Error("Invalid basis")
  }
  if (!hasProtocol) return { ...doc, records, local, assessments: [] }
  return {
    ...doc,
    records,
    local: restoreLocal(doc.checks, local, refresh),
    assessments: restoreAssessments({ ...doc, records }, assessments, refresh),
  }
}
export function restoreAssessments(doc, assessments, refresh = true) {
  if (!assessments.length) return []
  const available = findingIndex(doc, doc.records)
  const entries = assessments.map((a) => {
    const key = resultId(a),
      entry = available.get(key)
    const { rating = "open", comment = "", updatedAt = null, clientId } = a
    const matches =
      entry &&
      a.version === entry.finding.version &&
      a.location === entry.finding.location &&
      a.target === entry.finding.target
    if (refresh && !matches) return null
    if (
      !matches ||
      !only(a, [
        "id",
        "model",
        "version",
        "location",
        "target",
        "rating",
        "comment",
        "updatedAt",
        "clientId",
      ]) ||
      !Object.hasOwn(RATINGS, rating) ||
      typeof rating !== "string" ||
      typeof comment !== "string" ||
      (rating === "open" && !comment) ||
      (updatedAt !== null && !utc(updatedAt)) ||
      (clientId !== undefined && !identifier(clientId))
    )
      throw Error("Invalid assessment")
    available.delete(key)
    return { ...entry, rating, comment, updatedAt, clientId }
  })
  return entries.filter(Boolean)
}

export function loadResults({ documents }, input, keyFor) {
  const protocol = "exportedAt" in input
  if (
    !only(input, protocol ? ["documents", "exportedAt", "basis", "rules"] : ["documents"]) ||
    !Array.isArray(input.documents) ||
    input.documents.length !== documents.length
  )
    throw Error("Invalid results")
  if (protocol) {
    if (!utc(input.exportedAt) || input.basis !== protocolBasis(documents)) throw Error("Invalid basis")
    if (!input.rules || typeof input.rules !== "object" || Array.isArray(input.rules))
      throw Error("Invalid protocol")
    for (const [code, rule] of Object.entries(input.rules)) {
      const current = catalogRules[code]
      if (
        !Object.hasOwn(catalogRules, code) ||
        !only(rule, ["question", "version"]) ||
        rule.question !== current.question ||
        rule.version !== current.version
      )
        throw Error("Invalid protocol rule")
    }
  }
  const sources = indexById(input.documents)
  return {
    documents: documents.map((doc) => {
      const source = sources.get(doc.id)
      if (!protocol) return importResults(doc, source, keyFor)
      const { selected, cases } = protocolSource(doc, source, input.rules)
      const next = importResults(doc, selected, keyFor)
      // Only cases included in the protocol replace existing evidence and decisions.
      next.records = [...indexById([...doc.records, ...next.records]).values()]
      next.local.push(...(doc.local ?? []).filter((row) => !cases.has(row.id)))
      next.assessments.push(...(doc.assessments ?? []).filter((entry) => !cases.has(entry.finding.id)))
      return next
    }),
  }
}

export function applyResults(doc, results) {
  const records = [],
    local = []
  for (const row of results) {
    if (!row.id.startsWith(doc.id + "/")) continue
    if (row.resultKey) records.push(modelRecord(row, doc.checks))
    else local.push({ id: row.id, version: ruleVersion(row.rule), checkedAt: row.checkedAt })
  }
  if (local.length) doc.local = [...indexById([...(doc.local ?? []), ...local]).values()]
  if (records.length) {
    const current = indexById(doc.records)
    for (const row of records) current.set(row.id, row)
    doc.records = [...current.values()]
    if (doc.assessments?.length) doc.assessments = currentAssessments(doc, doc.assessments)
  }
}

// Human decisions change the queue, never the machine totals.
export function selectChecks(
  review,
  { edition, chapter, rule, status = "all", includeModel = true } = {},
  { disabled, book, compare, catalog } = {},
) {
  const documents = review.documents.filter((doc) => !edition || doc.id === edition)
  if (book && documents.length !== 1) throw Error("A review protocol requires one edition")
  let entries
  const scope = documents.flatMap((doc) => {
    const { rows } = prepareChecks(doc, includeModel, { disabled, catalog, rule })
    if (book) entries = reviewEntries(doc, rows, book.records)
    return chapter ? filterChecks(doc, rows, { chapter }) : rows
  })
  const { byId = new Map(), order } = entries ?? {}
  const counts = resultMetrics(scope)
  if (status === "auto") status = defaultStatus(counts)
  const matches = scope.filter((r) => matchesResult(r, status))
  if (order) matches.sort(order)
  if (compare) matches.sort(compare)
  const work = matches.filter((r) => byId.has(r.id))
  const open = work.filter((r) => byId.get(r.id).rating === "open")
  const active = matches.filter((r) => !byId.has(r.id) || byId.get(r.id).rating === "open")
  const ids = open.map((r) => r.id)
  function next(id) {
    const i = ids.indexOf(id)
    return ids.length === 1 && i === 0 ? undefined : (ids[i + 1] ?? ids[0])
  }
  const selected = new Set(active.map((r) => r.id))
  const local = [],
    modelTasks = []
  for (const doc of documents)
    for (const item of taskIndex(doc.checks).values()) {
      if (!selected.has(item.task.id)) continue
      if (item.task.verdict) local.push(item)
      else modelTasks.push(item)
    }
  let jobs
  const modelByRule = new Map()
  for (const row of scope) if (!row.direct && row.model) modelByRule.set(rowCode(row), row.model)
  return {
    scope,
    counts,
    entries,
    status,
    matches,
    active,
    total: work.length,
    ids,
    next,
    get jobs() {
      return (jobs ??= modelTasks.map(({ task, plan }) => modelJob(task, plan.quantities?.[task.id])))
    },
    localCount: local.length,
    count: local.length + modelTasks.length,
    runLocal() {
      const checkedAt = new Date().toISOString()
      return local.map(({ task, plan }) => ({
        ...automaticResults({ ...plan, tasks: [task] })[0],
        checkedAt,
      }))
    },
    modelByRule,
  }
}

// Keep the public module interface stable.
export { RATINGS as ratings }
