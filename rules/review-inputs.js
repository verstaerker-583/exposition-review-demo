import { loadDeadlines } from "./arc-deadlines.js"
import { arcValues, mappedValue } from "./norm-values.js"
import { inChapter, mappingClause, mappedTarget, neededFacts, reviewIds, resolveMapping } from "./shared.js"
import { compileRetention, loadRetention } from "./retention.js"
import { loadRequirements } from "./required-content.js"
import { loadAssignmentLimits } from "./object-assignment.js"
import { quantity, count } from "./normalize.js"
import { compileOperatingLimits, loadOperatingLimits } from "./operating-limits.js"
import { bindValues } from "./bind-values.js"

// Guidance provides search hints only. Follow explicit references once, within this basis.
export function guidanceFor(mappings) {
  const hints = new Map()
  for (const mapping of mappings) {
    for (const link of mapping.links) {
      if (link.use !== "guidance") continue
      const clause = mappingClause(mapping).replace(/^(?:AMC|GM)\d* /u, "")
      const targets = link.hintFor ? [link.hintFor] : [clause, ...(link.via ?? []), ...(link.relatedTo ?? [])]
      for (const target of targets) hints.getOrInsertComputed(target, () => []).push(link)
    }
  }
  return (mapping, link, id) => {
    // A clause can cover several procedures. Keep their chapter groups separate.
    const groups = hints.get(mappingClause(mapping)) ?? []
    const split = mapping.links.filter((item) => item.requirementIds).length > 1
    return [
      ...(hints.get(id) ?? []),
      ...groups.filter((group) => !split || group.chapters.some((ch) => inChapter(link.chapters, ch))),
    ]
  }
}

export function requirementCatalog(reg) {
  const hints = guidanceFor(reg.mappings)
  const catalog = new Map()
  for (const mapping of reg.mappings) {
    const target = resolveMapping(reg, mapping)?.target
    if (!target) throw Error("Normstelle fehlt: " + mapping.section)
    for (const link of mapping.links) {
      for (const id of reviewIds(link, reg.mappingPolicy)) {
        const requirement = reg.requirements[id]
        if (!requirement) throw Error("Anforderung fehlt: " + id)
        const item = catalog.getOrInsertComputed(id, () => ({
          ...requirement,
          use: link.use,
          anchors: [],
          chapters: [],
          guidance: [],
        }))
        if (item.use !== link.use) throw Error("Widersprüchliche Zuordnung: " + id)
        item.chapters.push(...link.chapters)
        for (const hint of hints(mapping, link, id)) item.guidance.push(...hint.chapters)
        item.anchors.push(
          mapping.document +
            " " +
            mapping.section +
            " " +
            (mapping.path ?? []).join("/") +
            " → " +
            link.chapters.join(", "),
        )
      }
    }
  }
  if (catalog.size !== Object.keys(reg.requirements).length) throw Error("Zuordnung fehlt")

  for (const item of catalog.values()) {
    item.chapters = [...new Set(item.chapters)]
    item.guidance = [...new Set(item.guidance)].filter((ch) => !inChapter(item.chapters, ch))
    if (!item.guidance.length) delete item.guidance
  }
  return catalog
}

export function prepareRequirements(catalog) {
  // Unassigned mappings must not affect searches for other questions.
  const rows = catalog.filter((row) => row.rule)
  // Share search hints within a basis, never findings or applicability.
  const hints = new Map()
  const hint = (key, supplement, fact) => [key, supplement, fact].join("/")
  for (const row of rows)
    for (const fact of neededFacts(row)) {
      const chapters = hints.getOrInsertComputed(hint(row.key, row.supplement, fact), () => new Set())
      for (const chapter of row.chapters) chapters.add(chapter)
    }
  return rows
    .filter(
      (r) =>
        (r.key === "CAE" &&
          [
            "checkOrgChart",
            "requireCommitment",
            "verifySignature",
            "classifyScope",
            "checkSinglePlannerLimits",
          ].includes(r.rule)) ||
        [
          "findRequiredContent",
          "matchRequiredItems",
          "assessConditions",
          "assessAuthority",
          "defineTerms",
        ].includes(r.rule),
    )
    .map((row) => {
      const { key, rule, id, text, when, anchors, chapters, dependsOn, requires, use, supplement } = row
      const { guidance, reportingHours } = row
      const dependency = rows.find((r) => r.key === key && r.id === dependsOn)
      const shared = new Set(
        [...neededFacts({ requires })].flatMap((fact) => [...hints.get(hint(key, supplement, fact))]),
      )
      for (const chapter of guidance ?? []) shared.add(chapter)
      for (const chapter of chapters) shared.delete(chapter)
      return {
        key,
        rule,
        id,
        text,
        when,
        anchors,
        requires,
        ...(reportingHours && { reportingHours }),
        ...(supplement && { supplement }),
        ...(shared.size && { fallback: [...shared] }),
        use,
        chapters,
        related: dependency?.chapters ?? [],
        ...(dependency && { dependency: dependency.text }),
      }
    })
}

export let caeBasis
export function initializeEngine(cae, rows) {
  const operatingLimits = compileOperatingLimits(cae)

  const deadlines = arcValues(cae)

  const mass = (key) => quantity(mappedValue(cae, "aircraftType", key), "kg").value
  const occupants = count(mappedValue(cae, "aircraftType", "occupants"))
  if (!Number.isInteger(occupants)) throw Error("Insassenzahl fehlt")
  const ratings = mappedTarget(cae, "componentRating", "evidence")
    .content.filter(Array.isArray)
    .map(([, s]) => s.match(/^C\d+(?=:)/)[0])
  if (!ratings.length) throw Error("Berechtigungen fehlen")
  const assignmentLimits = {
    airplane: mass("airplane"),
    helicopter: mass("helicopter"),
    occupants,
    ratings,
  }

  const requirements = prepareRequirements(rows)
  const retention = compileRetention(cae)
  loadOperatingLimits(operatingLimits)
  loadDeadlines(deadlines)
  loadAssignmentLimits(assignmentLimits)
  caeBasis = cae
  loadRequirements(requirements)
  loadRetention(retention)
  return { operatingLimits, deadlines, assignmentLimits, requirements, retention }
}

export function initializeInputs(basis, key) {
  const { subject, regime } = basis
  if (
    !(key === "CAE" && subject === "CAE" && regime === "EASA") &&
    !(subject === "CAME" && ["EASA", "DEMAR"].includes(regime) && key === subject + "-" + regime)
  )
    throw Error("Prüfgrundlage stimmt nicht überein")
  bindValues(basis)
  const rows = Array.from(requirementCatalog(basis), ([id, item]) => ({ key, id, ...item }))
  return subject === "CAE"
    ? initializeEngine(basis, rows)
    : { regulations: basis, items: prepareRequirements(rows) }
}
