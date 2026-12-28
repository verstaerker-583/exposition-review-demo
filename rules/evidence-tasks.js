// Keep applicability independent of the wording shown to the reviewer.
export function notApplicable(reason) {
  return { applicable: false, reason: "Nicht anwendbar · " + reason }
}

export function excludeTask(task, reason) {
  Object.assign(task.assessment, notApplicable(reason))
}

// A direct check covers exactly these mandatory facts, independent of order or display text.
export function requiresOnly(requirement, ...fields) {
  const needs = requirement?.requires
  return needs?.length === fields.length && fields.every((field) => needs.includes(field))
}

// Only unanimous evidence settles the question. Some rules prioritize a finding instead.
export function consensus(rows) {
  return rows.length && rows.every((r) => r.status === rows[0].status) ? rows[0].status : "open"
}

export function evidenceTask(documentId, term, assessment, section = assessment.sources[0].section) {
  const { rule, status } = assessment
  return {
    id: [documentId, rule, term].join("/"),
    rule,
    term,
    verdict: status,
    section,
    assessment,
  }
}

export function evidenceTasks(document, regulations, facts, groups) {
  const tasks = []
  for (const { rule, terms, applies, messages, ask } of groups) {
    for (const term of terms) {
      const req = regulations.requirements[term]
      if (!req || !applies(req, term)) continue
      const rows = facts.filter((f) => f.term === term)
      // Never let one model answer overrule conflicting local proofs.
      if (ask && rows.every((r) => r.status === "open")) ask(rule, term)
      if (!rows.length) continue
      const sources = [...new Set(rows.flatMap((r) => r.sources))]
      const status = consensus(rows)
      const reason = messages[status]
      const detail = typeof reason === "string" ? { reason } : reason
      tasks.push(evidenceTask(document.id, term, { rule, status, ...detail, sources }))
    }
  }
  return tasks
}
