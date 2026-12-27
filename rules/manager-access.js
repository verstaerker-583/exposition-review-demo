import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
import { relevantCharts } from "./came-chart.js"
import { nameRequirements } from "./role-names.js"

export const MANAGER_ACCESS = {
  K33: {
    version: 3,
    mode: "local",
    aspect: "roles",
    name: "Direkter Zugang und Berichtswege",
    question:
      "Sind unmittelbarer Zugang zur Betriebsleitung und Rechenschaftspflicht der benannten Funktionen klar geregelt?",
    explanation:
      "Zugangsrecht und Berichtsweg getrennt prüfen. Das Organigramm belegt die Zuordnung der Personen, allein aber keine Berichtsrichtung. Einzelbelege gelten nur für die genannten Funktionen.",
  },
}
export const accessTerms = ["directAccess", "reportingLines"]
const [access, report] = accessTerms
const role =
  /^(?:Der Sicherheitsmanager|Die Sicherheitsmanagerin|Der Leiter Compliance-Überwachung|Der Leiter Lufttüchtigkeit|The Safety Manager|The Compliance Monitoring Manager|The PCA|The QM|The CM) (.+)\.$/i
function explicit(text, add) {
  const body = role.exec(text)?.[1]
  if (!body) return
  if (
    /^hat für Fragen der Einhaltung und Sicherheit (?:keinen )?direkten Zugang (?:zum Accountable Manager|zur verantwortlichen Betriebsleiterin|zum verantwortlichen Betriebsleiter)$|^has (?:no )?direct access to the (?:AM|Accountable Manager) for compliance and safety matters$/i.test(
      body,
    )
  )
    add(access, /\b(?:keinen|no)\b/i.test(body) ? "finding" : "clear")
  if (
    /^(?:may not|must not|cannot) contact the (?:AM|Accountable Manager) directly (?:on|for) (?:compliance(?: (?:and|or) safety)?|safety) matters$|^darf (?:den Accountable Manager|die Betriebsleitung) nicht direkt kontaktieren$/i.test(
      body,
    )
  )
    add(access, "finding")
  if (
    /^berichtet dem Accountable Manager und ist ihm rechenschaftspflichtig$|^reports to the (?:AM|Accountable Manager) and is accountable for the assigned duties$/i.test(
      body,
    )
  )
    add(report)
  if (
    /^hat keine Berichtslinie und ist niemandem rechenschaftspflichtig$|^has no reporting line and is accountable to nobody$/i.test(
      body,
    )
  )
    add(report, "finding")
}
function group(line, view, add) {
  const de =
    /^(.+?) benennt folgende Personen\. Jede berichtet ihr unmittelbar, ist ihr für die eigene Funktion rechenschaftspflichtig und kann sie jederzeit direkt erreichen\./.exec(
      line.text,
    )
  const en =
    /^(.+?) appoints .+\. Each reports directly to (\p{Lu}\p{Ll}+), has immediate access and is accountable to her\./u.exec(
      line.text,
    )
  const manager = de?.[1] ?? en?.[1]
  if (!manager || (en && !manager.startsWith(en[2] + " "))) return
  const charts = relevantCharts(view.organization)
  if (charts.length !== 1) return
  const nodes = charts[0].linked
  const leaders = nodes.filter((n) => n.role === "am")
  if (leaders.length !== 1 || leaders[0].name !== manager) return
  const support = [leaders[0].line]
  for (const key of Object.keys(nameRequirements)) {
    const assigned = view.appointments.filter((a) => a.role === key && a.line.section === line.section)
    const matches = nodes.filter((n) => n.role === key)
    if (assigned.length !== 1 || matches.length !== 1 || assigned[0].name !== matches[0].name) return
    support.push(assigned[0].line, matches[0].line)
  }
  add(access, "clear", ...support)
  add(report, "clear", ...support)
}
function statements({ view, lines }) {
  const facts = []
  const indirect = []
  for (const line of lines) {
    if (
      line.context ||
      obsoleteChart(line.title) ||
      view.superseded.staffing.has(line.section) ||
      /:note\d+$/.test(line.id)
    )
      continue
    const add = (term, status = "clear", ...sources) =>
      facts.push({ term, status, sources: [line, ...sources] })
    explicit(line.text, add)
    group(line, view, add)
    if (/reports directly to the (?:AM|Accountable Manager)\./i.test(line.text)) indirect.push(line)
    if (/(?:^|\. )The PCA and the QM have at all times direct access to the AM\./i.test(line.text))
      add(access)
  }
  if (indirect.length && !facts.some((f) => f.term === access))
    facts.push({ term: access, status: "open", sources: indirect })
  return facts
}
export function managerAccess(input, regulations) {
  return evidenceTasks(input.document, regulations, statements(input), [
    {
      rule: "K33",
      terms: accessTerms,
      applies: (req, term) => (term === access ? /^Direkten Zugang/ : /^Klare /).test(req.text),
      messages: {
        clear: "Für die ausdrücklich genannten Funktionen ist der Weg beschrieben.",
        finding: "Das Verfahren schließt den geforderten Weg ausdrücklich aus.",
        open: "Die Aussagen sind nicht eindeutig vereinbar.",
      },
    },
  ])
}
