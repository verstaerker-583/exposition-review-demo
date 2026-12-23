import {
  expandDocument,
  inventory,
  normalizeResponse,
  passages,
  imagePages,
  classify,
  emptyResults,
  summarizeResults,
  coverage,
} from "./rules/shared.js"
import {
  RULES as CONTRADICTIONS,
  DESCRIPTIONS as CONTRADICTIONS_DESCRIPTIONS,
  MODES as CONTRADICTION_MODES,
  CONCLUSIONS,
  comparisons,
  structuredFields,
  decision,
  comparisonBatch as createBatch,
  assessContradictions as assessPairs,
} from "./rules/contradictions.js"
import {
  RULES as LINKS,
  DESCRIPTIONS as LINKS_DESCRIPTIONS,
  MODES as LINK_MODES,
  linkTasks,
  missingTarget,
  LINK_REASON,
  unavailableTarget,
  splitLinks,
  relationFields,
  checkRelation,
  segmentResult,
  linkIndex,
  linkKey,
  linkReports as collectLinks,
  assessLinks as assessTargets,
} from "./rules/missing-links.js"
import {
  RULES as GAPS,
  DESCRIPTIONS as GAPS_DESCRIPTIONS,
  MODES as GAP_MODES,
  GAP_CONCLUSIONS,
  gapTasks,
  quantitativeResult,
} from "./rules/gaps.js"
import {
  RULES as DISCONTINUITIES,
  DESCRIPTIONS as DISCONTINUITIES_DESCRIPTIONS,
  MODES as DISCONTINUITY_MODES,
  transitionTasks,
  transitionResult,
} from "./rules/discontinuities.js"

import {
  RULES as LANGUAGE,
  DESCRIPTIONS as LANGUAGE_DESCRIPTIONS,
  MODES as LANGUAGE_MODES,
  POSITIVE,
  languageTasks,
  termFields,
  termTasks,
  termResult,
  abbreviationResult,
} from "./rules/language.js"

export { expandDocument, normalizeResponse, linkIndex, linkKey }
export { diagramEvidence } from "./rules/shared.js"

const DIMENSIONS = [
  ["consistency", "Konsistenz", "contradictions", "Widersprüche"],
  ["consistency", "Konsistenz", "missingLinks", "Fehlende Verknüpfungen"],
  ["coherence", "Kohärenz", "gaps", "Lücken"],
  ["coherence", "Kohärenz", "discontinuities", "Sprünge"],
  ["standardization", "Standardisierung", "language", "Sprache"],
  ["standardization", "Standardisierung", "format", "Format"],
  ["compliance", "Compliance", "completeness", "Vollständigkeit", "evidence"],
  ["compliance", "Compliance", "conformity", "Vorschriftenkonformität", "statement"],
].map(([dimension, group, id, label, mode]) => ({
  dimension,
  group,
  id,
  label,
  ...(mode && { mode }),
  ...(id === "language" && { positive: { S03: POSITIVE } }),
}))

const RULES = { ...GAPS, ...DISCONTINUITIES, ...LANGUAGE, ...LINKS, ...CONTRADICTIONS }
export const capabilities = {
  ...LANGUAGE_DESCRIPTIONS,
  ...CONTRADICTIONS_DESCRIPTIONS,
  ...LINKS_DESCRIPTIONS,
  ...GAPS_DESCRIPTIONS,
  ...DISCONTINUITIES_DESCRIPTIONS,
}
export const RULE_MODES = Object.freeze({
  ...CONTRADICTION_MODES,
  ...LINK_MODES,
  ...GAP_MODES,
  ...DISCONTINUITY_MODES,
  ...LANGUAGE_MODES,
})

export function expandCivil(data) {
  if (data.documentType) return { ...data, documents: data.documents.map(expandDocument) }
  if (data.regime !== "EASA" || !data.referenceIndex?.documents) return data
  function index(entry) {
    const numbers = entry.numbers.flatMap((n) => {
      if (typeof n === "string") return [n]
      const [base, ...tails] = n
      if (!base || !tails.length || tails.some((t) => !/^\(.+\)$/.test(t)))
        throw Error("Ungültige Normgruppe")
      return [base, ...tails.map((t) => base + t)]
    })
    if (new Set(numbers).size !== numbers.length) throw Error("Doppelte Normstelle")
    return { ...entry, numbers }
  }
  const ref = data.referenceIndex
  const documents = Object.fromEntries(Object.entries(ref.documents).map(([k, v]) => [k, index(v)]))
  const referenceIndex = { ...ref, documents }
  if (ref.previous) referenceIndex.previous = index(ref.previous)
  return { ...data, referenceIndex }
}

// Compare markers across editions without changing their printed form.
export function resolveMapping(regulations, mapping) {
  const doc = regulations.documents.find((d) => d.id === mapping.document)
  if (!doc) return
  const hits = []
  function visit(sections) {
    for (const section of sections) {
      if (section.id === mapping.section) hits.push(section)
      if (section.children) visit(section.children)
    }
  }
  visit(doc.sections)
  if (hits.length !== 1) return
  const section = hits[0]
  const source = regulations.sources[section.source ?? doc.source ?? doc.id]
  if (!source) return
  const marker = (s) => s.trim().replace(/^\(([^()]+)\)$|^([^()]+)[.)]$/, (_, a, b) => a ?? b)
  let target = section
  for (const part of mapping.path ?? []) {
    const points = target.content?.filter(Array.isArray) ?? []
    let matches = points.filter(([id]) => id === part)
    if (!matches.length) matches = points.filter(([id]) => marker(id) === marker(part))
    if (matches.length !== 1) return
    target = matches[0][1]
  }
  return { source, section, target }
}

const outcomes = (task) => (["H01", "H02"].includes(task.rule) ? GAP_CONCLUSIONS : CONCLUSIONS)

export function responseFormat(task) {
  const verdict = { type: "string", enum: ["clear", "open", "finding"] }
  const evidence = {
    type: "object",
    additionalProperties: false,
    required: ["reason", "conclusion", "quotes"],
    properties: {
      reason: { type: "string" },
      conclusion: { type: "string", enum: Object.keys(outcomes(task)) },
      quotes: { type: "array", items: { type: "string" } },
    },
  }
  const fields =
    task.rule === "H04"
      ? {
          requirement: { type: "integer", enum: [0, ...task.parts.map((p) => p.number)] },
          proof: { type: "integer", enum: [-1, 0, ...task.parts.map((p) => p.number)] },
          implicit: { type: "boolean" },
        }
      : task.rule === "S02"
        ? termFields(task)
        : ["H02", "S03"].includes(task.rule) && task.parts
          ? {
              ...(task.relevance && {
                need: { type: "string", enum: ["required", "optional", "uncertain"] },
              }),
              proof: { type: "integer", enum: [-1, 0, ...task.parts.map((p) => p.number)] },
            }
          : task.relations
            ? relationFields(task)
            : task.mode
              ? structuredFields(task)
              : task.segments
                ? {
                    presence: { type: "string", enum: ["present", "absent", "ambiguous"] },
                    segment: { type: "integer", enum: [0, ...task.segments.map((p) => p.number)] },
                    reason: { type: "string" },
                  }
                : { evidence, verdict }
  const reason = fields.reason ?? fields.evidence?.properties.reason
  if (reason)
    reason.description =
      "Begründe das Ergebnis auf Deutsch in ein bis zwei vollständigen Sätzen mit insgesamt höchstens 300 Zeichen. Nur Klartext mit Satzschluss, ohne interne Kennungen, Wiederholungen oder Empfehlungen. " +
      (task.rule === "C04"
        ? LINK_REASON
        : "Nenne Sachverhalt, entscheidende Belege und relevante Einschränkungen.")
  return {
    type: "json_schema",
    json_schema: {
      name: "review",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["taskId", ...Object.keys(fields)],
        properties: { taskId: { type: "string", enum: [task.id] }, ...fields },
      },
    },
  }
}

// Share the expanded source only within one review. Each plan owns its tasks.
function prepareDocument(source) {
  if (!source?.id || !source.sections?.length)
    throw new TypeError("Ungültige Prüfgrundlage oder Unterdimension")
  const document = expandDocument(source)
  const sections = inventory(document.sections)
  if (new Set(sections).size !== sections.length || sections.some((id) => !id))
    throw new Error("Abschnittskennungen fehlen oder sind mehrdeutig")
  return { source, document, sections, lines: passages(document.sections) }
}

export function generateTasks({ document, subdimension, ...options }) {
  return planFor(
    prepareDocument(document),
    DIMENSIONS.find((d) => d.id === subdimension),
    options,
  )
}

function planFor(
  input,
  scope,
  {
    regulations,
    structured = false,
    segmented = false,
    split = false,
    diagramSegments = false,
    diagramRelations = false,
    abbreviations = "screened",
    positive = POSITIVE,
    terminology,
  },
) {
  if (
    !scope ||
    ((regulations !== undefined || scope.dimension === "compliance") &&
      (regulations?.subject !== "CAE" ||
        regulations.regime !== "EASA" ||
        !regulations.referenceIndex?.documents))
  )
    throw new TypeError("Ungültige Prüfgrundlage oder Unterdimension")

  const { dimension, id: subdimension } = scope
  const plan = {
    documentId: input.document.id,
    dimension,
    subdimension,
    sections: input.sections.slice(),
    rules: [],
    tasks: [],
  }
  switch (subdimension) {
    case "contradictions":
      plan.rules = ["C01", "C02"]
      if (structured) plan.quantities = {}
      plan.tasks = comparisons(input, structured, plan.quantities)
      break
    case "missingLinks": {
      const diagrams = diagramSegments || diagramRelations
      if ((diagrams && (segmented || split)) || (diagramSegments && diagramRelations))
        throw Error("Getrennte Verweisprotokolle erforderlich")
      plan.rules = ["C03", "C04"]
      if (diagramRelations) plan.graphs = {}
      plan.tasks = linkTasks(input, segmented || split, diagrams, plan.graphs)
      if (split) return splitLinks(plan)
      break
    }
    case "language":
      plan.rules = abbreviations ? ["S01", "S03"] : ["S01"]
      if (abbreviations) plan.exclusions = []
      plan.tasks = languageTasks(
        input,
        plan.exclusions,
        ["context", "relevance", "screened"].includes(abbreviations) ? abbreviations : false,
        positive,
      )
      if (terminology) {
        plan.rules.splice(1, 0, "S02")
        plan.tasks.push(...termTasks(input, terminology))
      }
      break
    case "gaps":
      plan.rules = ["H01", "H02"]
      plan.tasks = gapTasks(input)
      break
    case "discontinuities":
      plan.rules = ["H03", "H04"]
      plan.tasks = transitionTasks(input)
      break
  }
  return plan
}

export function evaluateResponses({ plan, responses }) {
  if (!Array.isArray(responses)) throw new TypeError("Antwortliste erwartet")
  const { documentId, dimension, subdimension, sections, rules, tasks } = plan
  const gapDetails = []
  const missing = new Map()
  const pending = new Map(tasks.map((task) => [task.id, task]))
  const checked = new Set()
  const findings = []
  for (const task of tasks) {
    if (!task.verdict) continue
    pending.delete(task.id)
    if (task.verdict !== "open") checked.add(task.id)
    if (task.assessment) {
      gapDetails.push({ ...task.assessment, resultClass: classify(task.assessment.status, task) })
      if (task.verdict === "finding") findings.push(task.assessment)
      continue
    }
    if (task.verdict === "finding")
      findings.push({
        rule: task.rule,
        section: task.section,
        location: task.source.location,
        quote: task.source.text,
        reason: missingTarget(task.target),
      })
  }
  for (const value of responses) {
    const response = normalizeResponse(value)
    const { taskId, verdict, evidence } = response
    const task = pending.get(taskId)
    if (task?.rule === "H04" || (["H02", "S02", "S03"].includes(task?.rule) && task.parts)) {
      const evaluate = {
        H04: transitionResult,
        H02: quantitativeResult,
        S02: termResult,
        S03: abbreviationResult,
      }[task.rule]
      const row = evaluate(task, response)
      pending.delete(taskId)
      gapDetails.push({ ...row, resultClass: classify(row.status, task) })
      if (
        row.status === "clear" ||
        row.status === "finding" ||
        (task.rule === "H04" && row.status !== "technical")
      )
        checked.add(taskId)
      if (row.status === "finding") findings.push(row)
      continue
    }
    if (task?.relations) {
      const target = plan.graphs?.[taskId]
      const proof = checkRelation(task, target, response)
      pending.delete(taskId)
      if (!proof) continue
      checked.add(taskId)
      if (!proof.ok) {
        const { section, location, text } = task.sources[0]
        findings.push({
          rule: task.rule,
          reason:
            "Die angekündigte Beziehung stimmt mit dem Diagramm nicht überein. Belegt ist „" +
            proof.quote +
            "“.",
          sources: [
            { section, location, quote: text },
            { section: target.section, location: proof.location, quote: proof.quote },
          ],
        })
      }
      continue
    }
    if (task?.mode) {
      const quantity = plan.quantities?.[taskId]
      const outcome = decision(task, response, quantity)
      pending.delete(taskId)
      if (outcome !== "open") checked.add(taskId)
      if (outcome === "finding")
        findings.push({
          rule: task.rule,
          reason:
            response.reason +
            (quantity
              ? " Unvereinbare Werte: " + quantity.measures.map((m) => m.term).join(" / ") + "."
              : ""),
          sources: (quantity?.sources ?? task.sources).map(({ section, location, text }) => ({
            section,
            location,
            quote: text,
          })),
        })
      continue
    }
    if (task?.segments) {
      const result = segmentResult(task, response)
      pending.delete(taskId)
      if (!result) continue
      checked.add(taskId)
      if (!result.ok) {
        const hit = result.finding
        if (plan.groups?.some((group) => group.ids.includes(taskId))) missing.set(taskId, hit)
        else findings.push(hit)
      }
      continue
    }
    if (!task || !["clear", "finding", "open"].includes(verdict))
      throw new Error("Unbekannte, doppelte oder ungültige Antwort")
    if (task.rule === "C04" && verdict === "finding" && task.sources[1].incomplete)
      throw Error("Unvollständiges Verweisziel")
    if (task.sources && (subdimension === "gaps" || verdict === "finding" || evidence !== undefined)) {
      if (
        typeof evidence?.conclusion !== "string" ||
        outcomes(task)[evidence.conclusion] !== verdict ||
        typeof evidence.reason !== "string" ||
        !evidence.reason.trim() ||
        !Array.isArray(evidence.quotes) ||
        (verdict !== "finding" && evidence.quotes.length)
      )
        throw new Error("Schlussfolgerung, Belege und Urteil sind unvollständig oder widersprüchlich")
    }
    pending.delete(taskId)
    if (verdict === "open") continue
    if (verdict === "finding") {
      if (task.sources) {
        const { quotes, reason } = evidence ?? {}
        if (
          !Array.isArray(quotes) ||
          quotes.length !== 2 ||
          typeof reason !== "string" ||
          !reason.trim() ||
          quotes.some((q, i) => typeof q !== "string" || !q.trim() || !task.sources[i].text.includes(q)) ||
          quotes[0].trim() === quotes[1].trim()
        )
          throw new Error("Zwei unterschiedliche Originalzitate und Begründung erforderlich")
        findings.push({
          rule: task.rule,
          reason,
          sources: task.sources.map(({ section, location }, i) => ({ section, location, quote: quotes[i] })),
        })
        checked.add(taskId)
        continue
      }
      const fields = ["location", "quote", "reason"]
      if (dimension === "compliance") fields.push("provision")
      if (!fields.every((key) => typeof evidence?.[key] === "string" && evidence[key].trim()))
        throw new Error("Unvollständiger Beleg")
      findings.push({
        rule: task.rule,
        section: task.section,
        ...Object.fromEntries(fields.map((key) => [key, evidence[key]])),
      })
    }
    checked.add(taskId)
  }
  for (const { ids, source } of plan.groups ?? []) {
    const hits = ids.map((id) => missing.get(id)).filter(Boolean)
    if (!hits.length) continue
    for (const id of ids) checked.add(id)
    const { section, location, text } = source
    findings.push({
      rule: "C04",
      reason: hits.map((h) => h.reason).join(" "),
      sources: [{ section, location, quote: text }, hits[0].sources[1]],
    })
  }
  const summarize = (selected) => coverage(sections, selected, (id) => !checked.has(id))
  const byRule = Object.fromEntries(
    rules.map((rule) => [
      rule,
      {
        coverage: summarize(tasks.filter((task) => task.rule === rule)),
        findings: findings.filter((finding) => finding.rule === rule),
      },
    ]),
  )
  const report = { documentId, dimension, subdimension, rules, coverage: summarize(tasks), findings, byRule }
  if (["gaps", "discontinuities", "language"].includes(subdimension)) {
    const rows = gapDetails
    const counts = (list) =>
      Object.fromEntries(
        ["finding", "notice", "clear", "technical"].map((k) => [
          k,
          list.filter((r) => r.status === k).length,
        ]),
      )
    report.counts = counts(rows)
    report.details = rows
    for (const rule of rules) {
      byRule[rule].counts = counts(rows.filter((r) => r.rule === rule))
      byRule[rule].resultCounts = emptyResults()
    }
    for (const row of rows) byRule[row.rule].resultCounts[row.resultClass]++
    return summarizeResults(report)
  }
  return report
}

export function comparisonBatch() {
  return createBatch(generateTasks, evaluateResponses)
}

export function assessContradictions(input) {
  return assessPairs(evaluateResponses, input)
}

export function assessLinks(input) {
  return assessTargets(evaluateResponses, input)
}

export function linkReports(manuals, regulations, linkResponses, reviews) {
  return collectLinks(generateTasks, evaluateResponses, manuals, regulations, linkResponses, reviews)
}

// Evaluate original tasks before any editorial decisions. Qwen jobs are already
// recorded in firstPass by the replay, before overrides are applied.
function completed(row, task, failure) {
  const resultClass = classify(row.status, task, { failure })
  let reason = row.reason
  if (failure === "request") reason = "Die Modellanfrage ist fehlgeschlagen."
  else if (failure === "invalid") reason = "Die Modellantwort war ungültig oder unvollständig."
  else if (resultClass === "failed") reason ??= "Kein eindeutiges Prüfergebnis."
  else if (row.status === "open" && task.rule === "C03") reason = missingTarget(task.target)
  else if (resultClass === "technical")
    reason ??=
      task.rule === "C04"
        ? unavailableTarget(task.sources[1])
        : "Prüfgrundlage unvollständig oder nicht lesbar."
  return { ...row, resultClass, ...(reason && { reason }) }
}

export function modelResult(plan, task, choice, failure) {
  const one = { ...plan, tasks: [task] }
  if (!failure) {
    try {
      const answer = normalizeResponse(JSON.parse(choice?.message?.content))
      if (choice?.finish_reason !== "stop" || answer.taskId !== task.id) throw Error()
      return { ...automaticResults(one, [answer], null, true)[0], valid: true }
    } catch {
      failure = "invalid"
    }
  }
  return { ...automaticResults(one, [], null, true, failure)[0], valid: false }
}

export function automaticResults(plan, responses, pass, live = false, failure = null) {
  const recorded = new Set(pass?.items.map((r) => r.id))
  const answers = new Map(responses.map((r) => [r.taskId, r]))
  return plan.tasks
    .filter((t) => !recorded.has(t.id))
    .map((task) => {
      const { id, rule } = task,
        answer = answers.get(id)
      let proof = task.assessment
      let status = task.assessment?.status ?? task.verdict
      let sources = task.assessment?.sources ??
        plan.quantities?.[id]?.sources ??
        task.sources ?? [task.source]
      if (!status && answer) {
        const one = evaluateResponses({
          plan: { ...plan, tasks: [task], sections: [...new Set(sources.map((s) => s.section))] },
          responses: [answer],
        })
        const detail = one.details?.[0]
        status =
          detail?.status ?? (one.findings.length ? "finding" : one.coverage.open.length ? "open" : "clear")
        proof = detail ?? one.findings[0]
        if (detail) sources = detail.sources
      }
      const location = sources[0].location
      const target =
        task.target ??
        sources
          .slice(1)
          .map((s) => s.location)
          .join(" · ")
      return completed(
        {
          id,
          rule,
          location,
          target,
          status: status ?? null,
          direct: !!task.verdict,
          ...(proof?.reason && { reason: proof.reason }),
          ...(live && {
            sources: proof?.sources ?? sources,
            target: task.rule === "C04" ? sources[1]?.section : target,
          }),
        },
        task,
        failure,
      )
    })
}

// Share repeated CAE excerpts and instructions across results and reruns.
export function browserPlans(document) {
  return packPlans(prepareDocument(document))
}

function packPlans(input) {
  const values = [],
    index = new Map()
  function ref(value) {
    const key = JSON.stringify(value)
    if (!index.has(key)) index.set(key, values.push(value) - 1)
    return index.get(key)
  }
  const plans = []
  for (const scope of DIMENSIONS) {
    if (scope.dimension === "compliance") continue
    const plan = planFor(input, scope, { structured: true })
    if (!plan.tasks.length) continue
    for (const task of plan.tasks) {
      if (task.fork === undefined) delete task.fork
      if (task.sources) task.sources = task.sources.map(ref)
      if (task.source) task.source = ref(task.source)
      if (task.prompt) task.prompt = ref(task.prompt)
    }
    plans.push(plan)
  }
  const layout = {}
  const { lines } = input
  for (const value of values) {
    if (value.incomplete !== false || layout[value.section]) continue
    const parts = lines.filter(
      (p) => p.section === value.section || p.section.startsWith(value.section + "."),
    )
    if (parts.map((p) => p.text).join("\n") !== value.text) continue
    layout[value.section] = parts.map((p) => [
      p.section,
      p.text.length,
      p.location.includes(" · Punkt ") ? "li" : p.location.includes(" · Zeile ") ? "tr" : "p",
      p.id.split(":").slice(1, -1).join(":"),
    ])
  }
  return { values, plans, layout }
}

export function unpackPlans({ values, plans }) {
  return plans.map((plan) => ({
    ...plan,
    tasks: plan.tasks.map((task) => ({
      ...task,
      ...(task.sources && { sources: task.sources.map((id) => values[id]) }),
      ...(task.source !== undefined && { source: values[task.source] }),
      ...(task.prompt !== undefined && { prompt: values[task.prompt] }),
    })),
  }))
}

export function excerptsFor(plan, id, stored) {
  const task = plan.tasks.find((t) => t.id === id)
  if (!task) return stored ?? []
  if (task.rule === "C03") {
    const related = plan.tasks.find((t) => t.id === id.replace("/C03/", "/C04/"))
    if (related) return related.sources
  }
  return plan.quantities?.[id]?.sources ?? task.sources ?? stored ?? task.assessment?.sources ?? [task.source]
}

export function buildResults({
  manuals,
  regulations,
  firstPass,
  linkReviews,
  reviews = [],
  responses = {},
  linkResponses = {},
  gapResponses = {},
  transitionResponses = {},
  structured = false,
  segmented = false,
  split = false,
}) {
  if (manuals.documentType !== "Combined Airworthiness Exposition") throw new Error("CAE erwartet")
  const assessed = linkReviews && linkReports(manuals, regulations, linkResponses, linkReviews)
  if (firstPass && assessed)
    for (const report of assessed) report.byRule.C04.firstPass = firstPass[report.documentId]
  const outline = (sections) => sections.map((s) => [s.id, s.title, outline(s.children ?? [])])
  const options = { regulations, structured, segmented, split }
  const answersByScope = {
    contradictions: responses,
    missingLinks: linkResponses,
    gaps: gapResponses,
    discontinuities: transitionResponses,
  }
  const documents = manuals.documents.map((source) => {
    const input = prepareDocument(source)
    const { document } = input
    return {
      id: document.id,
      date: document.versionDate,
      pages: document.source.pageCount,
      outline: outline(document.sections),
      ...(firstPass && { checks: packPlans(input) }),
      imagePages: imagePages(document),
      reviews: DIMENSIONS.map((scope) => {
        const { id } = scope
        const plan = planFor(input, scope, options)
        const answers = answersByScope[id]?.[document.id] ?? []
        const report =
          id === "missingLinks" && assessed
            ? assessed.find((r) => r.documentId === document.id)
            : id === "contradictions"
              ? assessContradictions({ plan, responses: answers, reviews })
              : evaluateResponses({ plan, responses: answers })
        if (firstPass && plan.tasks.length) {
          const pass = report.byRule.C04?.firstPass
          if (pass) {
            const tasks = new Map(plan.tasks.map((t) => [t.id, t]))
            report.byRule.C04.firstPass = {
              ...pass,
              items: pass.items.map((row) => completed(row, tasks.get(row.id), row.valid ? null : "invalid")),
            }
          }
          report.automatic = automaticResults(plan, answers, pass)
        }
        return report
      }),
    }
  })
  return { dimensions: DIMENSIONS, rules: RULES, documents }
}

// Export only reproducible local inputs and approved model decisions.
// Historical overrides, crosschecks and other responses stay in the private replay.
export function publicReview({ dimensions, rules, documents }) {
  return {
    dimensions,
    rules,
    documents: documents.map(({ id, date, pages, outline, checks, reviews }) => ({
      id,
      date,
      pages,
      outline,
      checks,
      reviews: reviews.map(({ subdimension, rules, byRule }) => {
        const records = []
        for (const rule of rules) {
          const pass = byRule[rule]?.firstPass
          if (RULE_MODES[rule] === "local" || pass?.model !== "qwen/qwen3.5-27b") continue
          for (const { id, location, target, resultClass, reason, valid, verdict } of pass.items)
            records.push({
              id,
              rule,
              location,
              target,
              resultClass,
              ...(reason && { reason }),
              valid,
              verdict,
              model: pass.model,
            })
        }
        return { subdimension, rules, records }
      }),
    })),
  }
}

export function ruleEnabled(code, includeModel, disabled) {
  return (
    Object.hasOwn(RULE_MODES, code) && !disabled.has(code) && (includeModel || RULE_MODES[code] === "local")
  )
}

export function prepareChecks(
  doc,
  includeModel = false,
  session = new Map(),
  imported = null,
  disabled = new Set(),
) {
  const saved = imported ?? new Map(doc.reviews.flatMap((s) => s.records).map((r) => [r.id, r]))
  const rows = [],
    requests = [],
    plans = unpackPlans(doc.checks)
  for (const plan of plans) {
    const tasks = plan.tasks.filter((t) => ruleEnabled(t.rule, includeModel, disabled))
    const unresolved = tasks.filter((t) => !session.has(t.id) && (t.verdict || !saved.has(t.id)))
    const defaults = new Map(
      automaticResults({ ...plan, tasks: unresolved }, [], null, true).map((r) => [r.id, r]),
    )
    for (const task of tasks) {
      const direct = !!task.verdict
      const result = session.get(task.id) ?? saved.get(task.id)
      const pending = !direct && !result
      if (!direct) requests.push({ plan, task, pending })
      rows.push({
        ...(defaults.get(task.id) ?? result),
        direct,
        ...(direct && { model: "JavaScript" }),
        ...(direct && result && { checkedAt: result.checkedAt }),
        ...(task.term && { term: task.term }),
        doc: doc.id,
        scope: plan.subdimension,
        pending,
      })
    }
  }
  return { plans, rows, requests }
}

export function matchesResult(row, status) {
  if (!status) return true
  if (status === "pending") return row.pending
  return row.resultClass === status
}

export function filterChecks(doc, rows, { chapter = "", status = "", rule = "" } = {}) {
  const branch = chapter && flatten(doc.outline).find(([id]) => id === chapter)
  if (chapter && !branch) return []
  const sections = branch && new Set(flatten([branch]).map(([id]) => id))
  return rows.filter(
    (r) =>
      (!rule || r.rule === rule) &&
      matchesResult(r, status) &&
      (!chapter ||
        sections.has(r.location.split(" · ")[0]) ||
        r.target?.split(" · ").some((id) => sections.has(id))),
  )
}

export function ruleInfo(rows, code) {
  const all = rows.filter((r) => r.rule === code)
  return {
    code,
    mode: RULE_MODES[code],
    pending: all.filter((r) => r.pending).length,
    local: all.filter((r) => r.direct).length,
    total: all.length,
  }
}

export function checkTree(doc, dimensions, rows, filters = {}) {
  const visible = filterChecks(doc, rows, filters)
  function chapters(items, bySection) {
    return items.flatMap(([id, title, children]) => {
      const nested = chapters(children, bySection),
        own = bySection.get(id) ?? []
      return own.length || nested.length ? [{ id, title, own, nested }] : []
    })
  }
  const groups = []
  const names = [...new Set(dimensions.map((d) => d.group))]
  for (const [i, name] of names.entries()) {
    const areas = []
    for (const [j, d] of dimensions.filter((x) => x.group === name).entries()) {
      const rules = []
      for (const code of doc.reviews.find((r) => r.subdimension === d.id).rules) {
        const matches = visible.filter((r) => r.rule === code)
        if (!matches.length) continue
        const bySection = new Map()
        for (const row of matches) {
          const id = row.location.split(" · ")[0]
          if (!bySection.has(id)) bySection.set(id, [])
          bySection.get(id).push(row)
        }
        rules.push({ ...ruleInfo(rows, code), rows: matches, chapters: chapters(doc.outline, bySection) })
      }
      if (rules.length)
        areas.push({
          name: i + 1 + "." + (j + 1) + " " + d.label,
          id: d.id,
          rules,
          rows: rules.flatMap((r) => r.rows),
        })
    }
    if (areas.length) groups.push({ name: i + 1 + " " + name, areas, rows: areas.flatMap((a) => a.rows) })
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
  const counts = { "": rows.length, finding: 0, failed: 0, technical: 0, pending: 0, clear: 0 }
  for (const row of rows) counts[row.pending ? "pending" : row.resultClass]++
  return counts
}

export function comparisonCount(rows, metric) {
  const counts = resultMetrics(rows)
  if (!rows.length || (metric && metric !== "pending" && counts.pending === rows.length)) return null
  return counts[metric]
}

export function reviewEntries(data, doc, plans, rows, records) {
  const edition = doc.id
  const sources = (r) => {
    const plan = plans.find((p) => p.subdimension === r.scope)
    const list = excerptsFor(plan, r.id, r.sources).filter((s) => s && (s.text || s.quote))
    if (["H02", "S03"].includes(r.rule) && r.target && !list.some((s) => s.location === r.target)) {
      const proof = plan.tasks.find((t) => t.id === r.id)?.parts?.find((p) => p.location === r.target)
      if (proof) return [...list, proof]
    }
    return list
  }
  const runs = new Map()
  for (const r of data.runs) {
    if (r.basis !== "blind" || r.mode !== "rules") continue
    const prior = runs.get(r.rule)
    if (!prior || Number(r.batch) > Number(prior.batch)) runs.set(r.rule, r)
  }
  // A newer blind trial may use a different mode from the published checks.
  const latest = (code) =>
    doc.activeRevisions?.[code] ? { commit: doc.activeRevisions[code] } : runs.get(code)
  const index = new Map(flatten(doc.outline).map(([id], i) => [id, i]))
  const section = (text) => text.split(" · ")[0]
  const order = (a, b) =>
    index.get(section(a.location)) - index.get(section(b.location)) ||
    a.location.localeCompare(b.location, "de", { numeric: true })
  const findings = rows.filter((r) => r.resultClass === "finding").sort(order)
  // Wording may vary. Prefer an exact match and never guess between prior decisions.
  const stored = new Map()
  const evidence = new Map()
  const key = (finding) => JSON.stringify({ ...finding, reason: undefined })
  for (const entry of records) {
    const f = entry.finding
    stored.set(JSON.stringify(f), entry)
    const id = key(f)
    evidence.set(id, evidence.has(id) ? null : entry)
  }
  const current = findings.map((r) => {
    const finding = {
      id: r.id,
      edition,
      date: doc.date,
      rule: r.rule,
      revision: latest(r.rule)?.commit ?? "",
      description: data.rules[r.rule],
      location: r.location,
      target: r.target ?? "",
      resultClass: r.resultClass,
      reason: r.reason ?? "",
      model: r.direct ? "local" : r.model,
      sources: sources(r).map((s) => ({ location: s.location ?? s.section, text: s.quote || s.text })),
    }
    const entry = stored.get(JSON.stringify(finding)) ?? evidence.get(key(finding))
    if (!entry) return { finding, rating: "open", comment: "", updated: null }
    entry.finding = finding
    return entry
  })
  const byId = new Map(current.map((x) => [x.finding.id, x]))
  return { current, byId, latest, sources, order }
}

export function protocolResults(rows, latest) {
  return rows.map((r) => ({
    id: r.id,
    rule: r.rule,
    revision: latest(r.rule)?.commit ?? "",
    location: r.location,
    target: r.target,
    model: r.direct ? "local" : r.pending ? null : r.model,
    checkedAt: r.checkedAt ?? null,
    resultClass: r.resultClass,
    reason: r.reason ?? "",
    pending: r.pending,
  }))
}

const timestamp = (x) => x === null || (typeof x === "string" && Number.isFinite(Date.parse(x)))
const identifier = (x) => typeof x === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x)

// Validate the entire replacement before changing the edition's stored state.
export function readProtocol(data, doc, input) {
  const edition = doc.id
  if (
    input.basis !== doc.basis ||
    input.edition !== edition ||
    input.date !== doc.date ||
    !Array.isArray(input.records) ||
    !Array.isArray(input.previous) ||
    !Array.isArray(input.results) ||
    !identifier(input.clientId) ||
    !input.exportedAt ||
    !timestamp(input.exportedAt)
  )
    throw Error()
  const { plans, rows } = prepareChecks(doc, true)
  const { latest } = reviewEntries(data, doc, plans, rows, [])
  const expected = new Map(protocolResults(rows, latest).map((r) => [r.id, r]))
  const imported = new Map()
  for (const r of input.results) {
    const base = expected.get(r.id)
    const proof =
      ["H02", "S03"].includes(base?.rule) &&
      base.model !== "local" &&
      !r.pending &&
      plans
        .flatMap((p) => p.tasks)
        .find((t) => t.id === r.id)
        ?.parts?.some((p) => p.location === r.target)
    if (
      !base ||
      ["rule", "revision", "location"].some((k) => r[k] !== base[k]) ||
      (r.target !== base.target && !proof) ||
      typeof r.reason !== "string" ||
      !timestamp(r.checkedAt) ||
      typeof r.pending !== "boolean"
    )
      throw Error()
    expected.delete(r.id)
    if (base.model === "local") {
      if (r.model !== "local" || r.pending || r.resultClass !== base.resultClass) throw Error()
      imported.set(r.id, { ...base, checkedAt: r.checkedAt, reason: r.reason })
    } else if (r.pending) {
      if (r.resultClass !== null || r.model !== null || r.reason) throw Error()
    } else {
      if (
        typeof r.model !== "string" ||
        !r.model ||
        r.model === "local" ||
        !["finding", "clear", "technical", "failed"].includes(r.resultClass)
      )
        throw Error()
      const { id, rule, location, target, model, checkedAt, resultClass, reason } = r
      imported.set(id, { id, rule, location, target, model, checkedAt, resultClass, reason })
    }
  }
  if (expected.size) throw Error()
  const active = prepareChecks(doc, true, new Map(), imported)
  const { byId } = reviewEntries(data, doc, active.plans, active.rows, [])
  // An explicitly open decision takes precedence over an archived rating for the same task.
  const archived = new Set(input.previous.map((entry) => entry.finding.id))
  const records = [],
    seen = new Set()
  for (const [active, list] of [
    [true, input.records],
    [false, input.previous],
  ])
    for (const row of list) {
      const f = row.finding
      if (
        !f ||
        f.edition !== edition ||
        f.date !== doc.date ||
        typeof f.id !== "string" ||
        !f.id.startsWith(edition + "/") ||
        typeof f.rule !== "string" ||
        !Object.hasOwn(data.rules, f.rule) ||
        !f.id.startsWith(edition + "/" + f.rule + "/") ||
        f.resultClass !== "finding" ||
        typeof f.location !== "string" ||
        !["target", "reason", "revision", "description", "model"].every((k) => typeof f[k] === "string") ||
        !Array.isArray(f.sources) ||
        !f.sources.every((s) => typeof s.text === "string" && typeof s.location === "string") ||
        typeof row.comment !== "string" ||
        !Object.hasOwn(RATINGS, row.rating) ||
        typeof row.rating !== "string" ||
        !timestamp(row.updated) ||
        (row.clientId != null && !identifier(row.clientId))
      )
        throw Error()
      const normalized = {
        id: f.id,
        edition,
        date: f.date,
        rule: f.rule,
        revision: f.revision,
        description: f.description,
        location: f.location,
        target: f.target,
        resultClass: f.resultClass,
        reason: f.reason,
        model: f.model,
        sources: f.sources.map(({ location, text }) => ({ location, text })),
      }
      if (active && f.model === "local") {
        const result = imported.get(f.id)
        if (!result || result.reason !== f.reason) throw Error()
        normalized.reason = byId.get(f.id)?.finding.reason
      }
      const key = JSON.stringify(normalized)
      if (seen.has(key)) throw Error()
      seen.add(key)
      if (active) {
        if (JSON.stringify(byId.get(f.id)?.finding) !== key) throw Error()
        byId.delete(f.id)
      }
      if (row.updated || row.rating !== "open" || row.comment || (active && archived.has(f.id)))
        records.push({
          finding: normalized,
          rating: row.rating,
          comment: row.comment,
          updated: row.updated,
          clientId: row.clientId ?? null,
        })
    }
  if (byId.size) throw Error()
  return { records, imported }
}

// Human decisions change the queue, never the machine totals.
export function workList(doc, rows, { chapter, rule, status, group }, { byId, order }) {
  const scope = filterChecks(doc, rows, { chapter, rule })
  const matches = scope.filter((r) => matchesResult(r, status)).sort(order)
  const work = matches.filter((r) => byId.has(r.id))
  const open = work.filter((r) => byId.get(r.id).rating === "open")
  const visible = group ? matches : matches.filter((r) => !byId.has(r.id) || byId.get(r.id).rating === "open")
  const ids = open.map((r) => r.id)
  function next(id) {
    const i = ids.indexOf(id)
    return ids.length === 1 && i === 0 ? undefined : (ids[i + 1] ?? ids[0])
  }
  return { scope, counts: resultMetrics(scope), visible, total: work.length, ids, next }
}

// Keep the public module interface stable.
export { DIMENSIONS as dimensions, RULES as rules, RULE_MODES as ruleModes, RATINGS as ratings }
