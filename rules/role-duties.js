import { evidenceTasks } from "./evidence-tasks.js"
import { roleNumber } from "./role-names.js"
import { obsoleteChart } from "./management.js"

export const ROLE_DUTIES = {
  K34: {
    version: 1,
    mode: "local",
    aspect: "roles",
    name: "Zuständigkeiten im Verfahren",
    question: "Stimmen die benannten Zuständigkeiten mit der Aufgabenverteilung im Verfahren überein?",
    explanation:
      "Für jede Funktion die Benennung mit gesonderten Aufgabenbelegen vergleichen. Mitwirkung anderer Personen allein ist kein Widerspruch.",
  },
}
const terms = {
  pca: "roleDutiesMatchManagement",
  compliance: "roleDutiesMatchCompliance",
  safety: "roleDutiesMatchSafety",
}
export const dutyTerms = Object.values(terms)
const activities = {
  pca: /^(?:plant (?:die Instandhaltung|nach der zuerst erreichten)|überwacht die Lufttüchtigkeit|genehmigt das Instandhaltungsprogramm|plans? maintenance|manages? continuing airworthiness|approves? the maintenance programme|administers? (?:the )?written contract)\b/i,
  compliance:
    /^(?:prüft (?:die Einhaltung|nach Jahresplan)|überwacht die Compliance|führt unabhängige Audits durch|monitors? compliance|audits? all functions|checks? regulatory compliance|samples? every function)\b/i,
  safety:
    /^(?:bewertet die Sicherheitsrisiken|untersucht Ereignisse|führt das Risikoregister|erfasst Gefahren|investigates? (?:occurrences|causes)|assess(?:es)? safety risks|maintains? the risk register)\b/i,
}
function action(sentence) {
  const pair = /^(?:(Only|Ausschließlich) )?(\p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]+)?) (.+)$/u.exec(sentence)
  if (!pair) return
  const [, exclusive, name, body] = pair
  const negative = /^does not | nicht(?= durch$|$)/i.test(body)
  const task = body.replace(/^does not | nicht(?= durch$|$)/gi, "")
  if (/\b(?:never|no|not|unless|except|if|nur|nicht|kein\w*|wenn|außer)\b/i.test(task)) return
  const role = Object.keys(activities).find((k) => activities[k].test(task))
  if (role) return { role, name, negative, exclusive }
}
function assignment(actions, entry, appointments) {
  const { name, role, line } = entry
  const first = name.split(" ")[0]
  const unique = appointments.every((a) => a.name === name || !a.name.startsWith(first + " "))
  const facts = []
  for (const a of actions) {
    if (a.role !== role || a.line === line) continue
    const same = a.name === name || (unique && a.name === first)
    if (!same && (!a.exclusive || a.negative || a.name === first)) continue
    facts.push({
      term: terms[role],
      status: same && !a.negative ? "clear" : "finding",
      sources: [line, a.line],
    })
  }
  return facts
}
const functional = [
  [
    terms.pca,
    /^The PCA is responsible for determining what maintenance is required/i,
    /ensure that all maintenance is carried out on time.+the PCA has the following responsibilities/i,
  ],
  [
    terms.pca,
    /^The PCA is the nominated postholder, responsible for the management and supervision of continuing airworthiness/i,
    /^The PCA remains also responsible for all tasks performed/i,
  ],
  [
    terms.compliance,
    /^The CM is responsible to monitor compliance with/i,
    /independent monitoring function.+The CM is an independent person/i,
  ],
  [
    terms.compliance,
    /^Monitoring the continued compliance with/i,
    /^Monitoring and amending of the CAME/i,
    /^The Quality Manager is responsible for/,
  ],
]
function byFunction(lines) {
  const facts = []
  for (const [term, main, support, context] of functional) {
    const active = lines.filter((l) => (context ? context.test(l.context) : !l.context))
    for (const line of active.filter((l) => main.test(l.text))) {
      const other = active.find((l) => l.section === line.section && l !== line && support.test(l.text))
      if (other) facts.push({ term, status: "clear", sources: [line, other] })
    }
  }
  return facts
}
export function roleDuties({ document, lines, view }, regulations) {
  const current = lines.filter(
    (l) => !view.superseded.staffing.has(l.section) && !obsoleteChart(l.title) && !/:note\d+$/.test(l.id),
  )
  const actions = current
    .filter((l) => !l.context)
    .flatMap((line) =>
      line.text
        .split(/\.\s+|\.$/)
        .map(action)
        .filter(Boolean)
        .map((a) => ({ ...a, line })),
    )
  const facts = byFunction(current).filter((f) => !view.appointments.some((a) => terms[a.role] === f.term))
  for (const role of Object.keys(terms)) {
    const matches = view.appointments.filter((a) => a.role === role)
    if (matches.length !== 1) continue
    const assigned = assignment(actions, matches[0], view.appointments)
    if (assigned.length) facts.push(...assigned)
  }
  return evidenceTasks(document, regulations, facts, [
    {
      rule: "K34",
      terms: dutyTerms,
      applies: (req, term) =>
        req.text === "Zuständigkeit der benannten Person mit anderen Handbuchstellen abgleichen." &&
        roleNumber(
          Object.keys(terms).find((k) => terms[k] === term),
          req,
        ),
      messages: {
        clear: "Die Aufgabenbelege bestätigen die beschriebene Zuständigkeit.",
        finding: "Das Verfahren verneint die Aufgabe oder weist sie ausschließlich einer anderen Person zu.",
        open: "Die Aufgabenbelege erlauben keine eindeutige Zuordnung.",
      },
    },
  ])
}
