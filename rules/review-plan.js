import { prepareManual } from "./manual-view.js"
import { createCaeView } from "./cae-view.js"
import { expandDocument, resolveMapping, hasInaccessibleContent } from "./shared.js"
import { RULES as CONTRADICTIONS, comparisons } from "./contradictions.js"
import { RULES as LINKS, linkTasks } from "./missing-links.js"
import { RULES as GAPS, gapTasks } from "./gaps.js"
import { RULES as DISCONTINUITIES, transitionTasks } from "./discontinuities.js"
import { RULES as LANGUAGE, languageTasks, termTasks } from "./language.js"
import { RULES as FORMAT, formatTasks } from "./format.js"
import { CAE_RULES, caeTasks } from "./cae.js"
import { caeInputs, compileCae } from "./review-inputs.js"

export const dimensions = [
  ["consistency", "Konsistenz", "contradictions", "Widersprüche"],
  ["consistency", "Konsistenz", "missingLinks", "Fehlende Verknüpfungen"],
  ["coherence", "Kohärenz", "gaps", "Lücken"],
  ["coherence", "Kohärenz", "discontinuities", "Sprünge"],
  ["standardization", "Standardisierung", "language", "Sprache"],
  ["standardization", "Standardisierung", "format", "Format"],
  ["compliance", "Compliance"],
].map(([dimension, group, id = dimension, label]) => ({ dimension, group, id, label }))

export const reviewProfile = { basis: "CAE", documentType: "Combined Airworthiness Exposition" }

const modules = {
  compliance: {
    rules: CAE_RULES,
    tasks(input, plan, { regulations, defaults }) {
      if (!regulations) return caeTasks(input, plan.rules, defaults)
      const settings = compileCae(regulations, defaults?.links ?? regulations.requirements)
      return caeTasks({ ...input, view: createCaeView(input, regulations) }, plan.rules, settings)
    },
  },
  format: { rules: FORMAT, tasks: formatTasks },
  contradictions: {
    rules: CONTRADICTIONS,
    tasks(input, plan) {
      plan.quantities = {}
      return comparisons(input, plan.quantities)
    },
  },
  missingLinks: { rules: LINKS, tasks: linkTasks },
  gaps: { rules: GAPS, tasks: gapTasks },
  discontinuities: { rules: DISCONTINUITIES, tasks: transitionTasks },
  language: {
    rules: LANGUAGE,
    tasks(input, plan, { terminology }) {
      plan.exclusions = []
      const tasks = languageTasks(input, plan.exclusions, terminology)
      if (terminology?.discovery)
        tasks.push(...termTasks(input, { ...terminology, basis: mappedTerminology(terminology.basis) }))
      return tasks
    },
  },
}
const caeDefinitions = Object.fromEntries(
  dimensions.flatMap(({ dimension, id }) =>
    Object.entries(modules[id]?.rules ?? {}).map(([code, rule]) => [
      code,
      { ...rule, dimension, aspect: id },
    ]),
  ),
)
export let ruleDefinitions = caeDefinitions
export const ruleVersion = (code) => ruleDefinitions[code].version
export const ruleAspect = (code) => ruleDefinitions[code]?.aspect
export function rulesFor(id) {
  const codes = Object.keys(ruleDefinitions).filter((code) => ruleAspect(code) === id)
  return id === "compliance" ? codes.sort() : codes
}

// A question has one public identity across bases. Only its assigned method supplies cases.
export const catalogRules = Object.create(null)
const uniqueQuestions = new Map()
let subjects, assignments
export function isAssigned(rule, term) {
  const link = assignments?.[term]
  return link && (link.primary === rule || link.rule === rule || link.extra?.includes(rule))
}
export function loadCatalog(requirements, { links = requirements, mapping } = {}) {
  subjects = requirements
  assignments = links
  for (const code of Object.keys(catalogRules)) delete catalogRules[code]
  uniqueQuestions.clear()
  for (const [rule, definition] of Object.entries(ruleDefinitions)) {
    if (definition.dimension !== "compliance") catalogRules[definition.code] = { ...definition, rule }
  }
  const terms = Object.keys(links).sort((a, b) => requirements[a].order - requirements[b].order)
  for (const term of terms) {
    const { code, question, topic, order } = requirements[term]
    const rule = mapping?.[term]?.releasedRule ?? links[term].primary
    const { mode, version, explanation } = ruleDefinitions[rule] ?? {}
    const entry = {
      code,
      rule,
      term,
      question,
      topic,
      order,
      dimension: "compliance",
      aspect: "compliance",
      mode,
      version,
      explanation,
    }
    catalogRules[code] = entry
    if (rule) uniqueQuestions.set(rule, uniqueQuestions.has(rule) ? null : entry)
  }
}

export function unreleasedQuestions(released, mapping) {
  const disabled = new Set()
  for (const { code, rule, version, term } of Object.values(catalogRules)) {
    if (
      rule &&
      ((released[rule] ?? released[code]) !== version || (term && mapping[term]?.status !== "Abgenommen"))
    )
      disabled.add(code)
  }
  return disabled
}

export function topicFor(row) {
  return subjects[row.term]?.topic ?? catalogRule(row)?.topic
}

export function catalogRule({ rule, term }) {
  const definition = ruleDefinitions[rule]
  if (!definition) return
  if (definition.dimension !== "compliance") return catalogRules[definition.code]
  if (!term) return uniqueQuestions.get(rule) ?? undefined
  const entry = catalogRules[subjects[term]?.code]
  if (entry?.rule === rule) return entry
}

let cameChecks
// One active basis per page. Switching basis reloads the document and its module state.
export async function activateCame({ regulations, items }) {
  const { cameDefinitions, camePlan, prepareCameBasis } = await import("./came.js")
  const basis = prepareCameBasis(regulations, items)
  const definitions = cameDefinitions(basis, caeDefinitions)
  const key = "CAME-" + regulations.regime
  cameChecks = (manual) => {
    const { tasks, sections } = camePlan(manual, basis)
    for (const task of tasks)
      if (!Object.hasOwn(definitions, task.rule)) throw Error("Fehlende Regel: " + task.rule)
    const plan = {
      documentId: manual.id,
      dimension: "compliance",
      aspect: "compliance",
      sections,
      rules: rulesFor("compliance"),
      tasks,
    }
    return { basis: key, plans: [plan], layout: {} }
  }
  ruleDefinitions = definitions
}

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
  return { ...data, referenceIndex: { ...ref, documents } }
}

// Limit terminology discovery to the same provisions as the manual review.
function mappedTerminology(basis) {
  if (!basis?.mappings) return basis
  const documents = basis.documents.map(({ id, language }) => {
    const sections = []
    for (const mapping of basis.mappings) {
      if (mapping.document !== id) continue
      const { section, target } = resolveMapping(basis, mapping)
      if (target === section) sections.push(section)
      else {
        const path = mapping.path.reduceRight((node, marker) => ({ content: [[marker, node]] }), target)
        sections.push({ id: section.id, ...path })
      }
    }
    return { id, language, sections }
  })
  return { ...basis, documents }
}

// Share the expanded source only within one review. Each plan owns its tasks.
export function prepareDocument(source, regulations = caeInputs?.regulations) {
  if (!source?.id || !source.sections?.length)
    throw new TypeError("Ungültige Prüfgrundlage oder ungültiger Prüfaspekt")
  const input = prepareManual(source)
  const { sections, document } = input
  if (new Set(sections).size !== sections.length || sections.some((id) => !id))
    throw new Error("Abschnittskennungen fehlen oder sind mehrdeutig")
  input.inaccessible = hasInaccessibleContent(document)
  input.view = createCaeView(input, regulations)
  return input
}

export function caeView(source, regulations) {
  return prepareDocument(source, regulations).view
}

export function prepareReview(document) {
  const defaults = caeInputs
  const input = prepareDocument(document)
  return {
    view: input.view,
    plan: ({ aspect, ...options }) =>
      planFor(
        input,
        dimensions.find((d) => d.id === aspect),
        options,
        defaults,
      ),
  }
}

export function generateTasks({ document, ...options }) {
  return prepareReview(document).plan(options)
}

function planFor(input, scope, { regulations, terminology, rules }, defaults = caeInputs) {
  if (
    !scope ||
    (regulations !== undefined &&
      (regulations?.subject !== "CAE" ||
        regulations.regime !== "EASA" ||
        !regulations.referenceIndex?.documents))
  )
    throw new TypeError("Ungültige Prüfgrundlage oder ungültiger Prüfaspekt")

  const { dimension, id: aspect } = scope
  const plan = {
    documentId: input.document.id,
    dimension,
    aspect,
    sections: input.sections.slice(),
    rules: rulesFor(aspect).filter((code) => !rules || rules.has(code)),
    tasks: [],
  }
  if (!plan.rules.length) return plan
  const tasks = modules[aspect].tasks(input, plan, { terminology, regulations, defaults })
  plan.tasks = rules ? tasks.filter((task) => rules.has(task.rule)) : tasks
  return plan
}

export function browserPlans(document) {
  const input = prepareDocument(document)
  const plans = dimensions
    .filter(
      ({ id }) =>
        modules[id] &&
        (id !== "compliance" || (document.authority ?? "EASA") === "EASA") &&
        (id !== "language" || (document.language ?? "de") === "de"),
    )
    .map((scope) => planFor(input, scope, {}))
    .filter((p) => p.tasks.length)
  const layout = {}
  const { lines } = input
  for (const plan of plans)
    for (const task of plan.tasks)
      for (const value of task.sources ?? (task.source ? [task.source] : [])) {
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
  return { plans, layout }
}

export function outline(sections) {
  return sections.map((s) => [s.id, s.title, outline(s.children ?? [])])
}

export function planDocument(manual) {
  return {
    id: manual.id,
    date: manual.versionDate,
    outline: outline(manual.sections),
    checks: cameChecks ? cameChecks(manual) : browserPlans(manual),
  }
}
