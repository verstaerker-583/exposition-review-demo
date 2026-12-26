export function evidenceTasks(document, regulations, facts, groups) {
  const tasks = []
  for (const { rule, terms, applies, messages } of groups) {
    for (const term of terms) {
      const req = regulations.requirements[term]
      if (!req || !applies(req, term)) continue
      const rows = facts.filter((f) => f.term === term)
      if (!rows.length) continue
      const sources = [...new Set(rows.flatMap((r) => r.sources))]
      const status = rows.every((r) => r.status === rows[0].status) ? rows[0].status : "open"
      const reason = req.text + " " + messages[status]
      tasks.push({
        id: [document.id, rule, term].join("/"),
        rule,
        term,
        verdict: status,
        section: sources[0].section,
        assessment: { rule, status, reason, sources },
      })
    }
  }
  return tasks
}
