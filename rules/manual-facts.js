import { searchFacts } from "./shared.js"
import { germanScope } from "./required-content.js"
import { maintenanceFacts } from "./maintenance-facts.js"
import { programFacts } from "./program-facts.js"
import { reviewerFacts } from "./reviewer-facts.js"
import { submissionFacts } from "./submission-facts.js"

const nationalFields = new Set([
  "equipmentCategory",
  "certificateType",
  "issuingAuthorityStatement",
  "revocationConditions",
])

// Search all branches of requires, including conditions. Extraction does not resolve them.
function extract({ document, lines: all }, regulations, superseded, reviewed) {
  const lines = superseded?.procedures.size ? all.filter((l) => !superseded.procedures.has(l.section)) : all
  const { requirements, subject, regime } = regulations ?? {}
  const basis = subject === "CAME" ? subject + "-" + regime : subject
  const domestic =
    regime !== "DEMAR" &&
    lines.some(
      (line) =>
        germanScope(line) &&
        !/LuftGerPV [^.!?]{0,80}(?:\bnicht\b|does not apply|is not applicable)/i.test(line.text),
    )

  const fields =
    requirements &&
    new Set(
      Object.values(requirements)
        .filter((r) => !r.supplement || (r.supplement === "DE" && domestic))
        .flatMap((r) => [...searchFacts(r.requires)]),
    )
  const facts = []
  function add(field, evidence, value, provenance) {
    if ((fields && !fields.has(field)) || (!domestic && nationalFields.has(field))) return
    const sources = Array.isArray(evidence) ? evidence : [evidence]
    const quote = value ?? sources.at(-1).text
    if (!quote?.trim() || !sources.some((s) => s.text.includes(quote)))
      throw Error("Missing source for " + field)
    facts.push({
      documentId: document.id,
      ...(basis && { basis }),
      field,
      value: quote,
      sources,
      ...(provenance && { provenance }),
    })
  }
  programFacts(lines, add)
  reviewerFacts(lines, add)
  maintenanceFacts(lines, add)
  submissionFacts(lines, add)
  for (const { field, sources, value, provenance } of reviewed) {
    if (!fields?.has(field) || !sources.length || sources.some((s) => !lines.includes(s))) continue
    add(field, sources, value, provenance)
  }
  return { facts, domestic, basis }
}

// One lazy cache per edition and basis. Keep competing statements as separate records.
export function manualFacts(input, regulations, superseded, reviewed = []) {
  let cache
  return (query) => {
    const { facts: records, domestic, basis } = (cache ??= extract(input, regulations, superseded, reviewed))
    if (query === undefined) return records.slice()
    if (typeof query === "string") return records.filter((r) => r.field === query)
    if (query.key && basis && query.key !== basis) return []
    if (query.supplement === "DE" && !domestic) return []
    const fields = searchFacts(query.requires)
    return records.filter((r) => fields.has(r.field))
  }
}
