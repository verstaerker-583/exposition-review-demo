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
  for (const { rule, terms, applies, messages } of groups) {
    for (const term of terms) {
      const req = regulations.requirements[term]
      if (!req || !applies(req, term)) continue
      const rows = facts.filter((f) => f.term === term)
      if (!rows.length) continue
      const sources = [...new Set(rows.flatMap((r) => r.sources))]
      const status = consensus(rows)
      const reason = req.text + " " + messages[status]
      tasks.push(evidenceTask(document.id, term, { rule, status, reason, sources }))
    }
  }
  return tasks
}
