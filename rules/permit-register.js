import { evidenceTasks } from "./evidence-tasks.js"
import { validName } from "./management.js"

export const PERMIT_REGISTER = {
  V21: {
    version: 2,
    mode: "local",
    aspect: "completeness",
    name: "Verzeichnis der Aussteller",
    question: "Ist das für Fluggenehmigungen zuständige Personal in der Liste erkennbar?",
    explanation:
      "Benannte Aussteller mit dem Verzeichnis abgleichen. Nur ausdrückliche Ausschlüsse oder Auslassungen beanstanden. Die Einzelberechtigung bleibt gesondert.",
  },
  K41: {
    version: 2,
    mode: "local",
    aspect: "roles",
    name: "Berechtigung für Fluggenehmigungen",
    question:
      "Stimmt die persönliche Zuordnung für Fluggenehmigungen mit dem Berechtigungsverzeichnis überein?",
    explanation:
      "Nur dieselbe Person, denselben Zeitraum und dasselbe Muster vergleichen. Schweigen und abweichende Geltungsbereiche ergeben keinen Widerspruch.",
  },
}
function assigned(line) {
  const de = /^(.+?) stellt im Jahr (\d{4}) (?:militärische )?Fluggenehmigungen für ([^.]+) aus\.$/i.exec(
    line.text,
  )
  const en = /^(.+?) issues permits to fly for ([^.]+) in (\d{4})\.$/i.exec(line.text)
  const name = de?.[1] ?? en?.[1]
  if (name && validName(name))
    return { line, term: "permitAssignment", name, year: de?.[2] ?? en[3], type: de?.[3] ?? en[2] }
}
function register(line) {
  if (!/Berechtigungsliste|Liste der Aussteller|Authorised issuers|Authorisation register/i.test(line.title))
    return
  const row =
    /^([^|]+) \| (\d{4}) \| ([^|]+) \| (?:Fluggenehmigungen|Permits to fly): ((?:nicht )?berechtigt|(?:not )?authorised)$/i.exec(
      line.text,
    )
  if (row && validName(row[1]))
    return { line, name: row[1], year: row[2], type: row[3], allowed: !/^(nicht|not) /i.test(row[4]) }
}
export function matchingAuthorizations(rows, person) {
  return rows.filter((r) => r.name === person.name && r.year === person.year && r.type === person.type)
}
function omission(lines, { name, year }) {
  return lines.find(({ text }) => {
    if (!text.startsWith(name + " ") || /\b(?:nicht|not|never|kein)\b/i.test(text)) return false
    if (/\b\d{4}\b/.test(text) && !text.includes(year)) return false
    return (
      /\b(?:berechtigt|authorised)\b/i.test(text) &&
      /fehlt (?:jedoch )?in (?:der|dem) (?:abschließenden )?(?:Liste|Verzeichnis)|omitted from the (?:final )?(?:register|list)/i.test(
        text,
      )
    )
  })
}
// Compare like scopes first. One valid entry cannot cover another person's assignment.
export function registerFacts(people, rows, list, missing, lines) {
  const facts = [],
    gaps = []
  for (const person of people) {
    const matches = matchingAuthorizations(rows, person)
    if (missing) facts.push({ term: list, status: "finding", sources: [missing, person.line] })
    if (!matches.length) {
      const omitted = omission(lines, person)
      if (omitted) facts.push({ term: list, status: "finding", sources: [omitted, person.line] })
      gaps.push(person)
      continue
    }
    const entries = matches.map((r) => r.line)
    const allowed = matches[0].allowed
    const status = matches.some((r) => r.allowed !== allowed) ? "open" : allowed ? "clear" : "finding"
    facts.push(
      { term: list, status: "clear", sources: [...entries, person.line] },
      { term: person.term, status, sources: [person.line, ...entries] },
    )
  }
  for (const person of gaps)
    for (const term of [list, person.term])
      if (facts.some((f) => f.term === term && f.status === "clear"))
        facts.push({ term, status: "open", sources: [person.line] })
  if (missing) return facts
  const failed = new Set(facts.filter((f) => f.status === "finding").map((f) => f.term))
  return facts.filter((f) => !failed.has(f.term) || f.status === "finding")
}
export function permitRegister({ view, document }, regulations, rule) {
  const { denied, claims, statements } = view.permitEvidence()
  const people = statements.map(assigned).filter(Boolean)
  const rows = statements.map(register).filter(Boolean)
  const missing = statements.find((l) =>
    /^(?:Wir führen keine Liste der Aussteller von Fluggenehmigungen|We do not keep a list of permit to fly issuers)\.$/i.test(
      l.text,
    ),
  )
  const list = regulations.subject === "CAE" ? "permitList" : "permitPersonnel"
  const term = rule === "K41" ? "permitAssignment" : list
  const facts = registerFacts(people, rows, list, missing, statements)
  const excluded = denied.length && !claims.length && !people.length
  if (denied.length)
    facts.push({
      term,
      status: excluded ? "clear" : "open",
      sources: [...denied, ...claims, ...people.map((p) => p.line)],
    })
  const tasks = evidenceTasks(document, regulations, facts, [
    {
      rule,
      terms: [term],
      applies: (req) =>
        /Fluggenehmigungen/.test(req.text) &&
        (term === "permitList" ? req.text.endsWith("auflisten.") : req.when?.includes("CAMO.A.125(f)")),
      messages: {
        clear: "Die Liste enthält die zugeordnete Person mit Zeitraum und Muster.",
        finding:
          rule === "K41"
            ? "Für dieselbe Person, dasselbe Muster und Jahr schließt die Liste die Ausstellung aus."
            : "Das Verzeichnis oder ein erforderlicher Eintrag fehlt ausdrücklich.",
        open: "Die Angaben lassen keine eindeutige Zuordnung zu.",
      },
    },
  ])
  if (excluded)
    for (const task of tasks)
      task.assessment.reason =
        "Nicht anwendbar · Ohne eigene Ausstellung entfällt die Zuordnung von Ausstellern."
  return tasks
}
