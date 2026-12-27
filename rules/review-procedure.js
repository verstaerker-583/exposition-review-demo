import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const REVIEW_PROCEDURE = {
  V35: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Ablauf der Lufttüchtigkeitsprüfung",
    question:
      "Sind Aktenprüfung, Untersuchung des Luftfahrzeugs und Abschluss sowie gegebenenfalls die beaufsichtigte Erstprüfung beschrieben?",
    explanation:
      "Prüfschritte im selben Verfahren verbinden. Verweise aus der Erstberechtigung bis zum beschriebenen Ablauf verfolgen.",
  },
}
export const procedureTerms = ["reviewProcedure", "supervision"]
const records =
  /prüft .*?(?:Betriebszeiten|Betriebsstunden).*?(?:Freigaben|Freigabebescheinigungen)|checks (?:the aircraft records|records and the aircraft).*?(?:hours|times).*?releases/i
const survey =
  /(?:am Flugzeug|am Luftfahrzeug).*Kennzeichen.*Konfiguration.*(?:Mängel|Schäden)|checks markings.*(?:visible defects|physical condition).*records/i
const outcome =
  /(?:dokumentiert|protokolliert).*(?:Ergebnis|Befund).*(?:sperrt|verweigert).*(?:M?ARC)|records the results and blocks M?ARC issue|unresolved discrepancy blocks issue/i
const refusal = /verzichten grundsätzlich auf die physische Prüfung|always omit the physical survey/i
function steps(lines) {
  const denied = lines.find((l) => refusal.test(l.text))
  const evidence = [records, survey, outcome].map((pattern) => lines.find((l) => pattern.test(l.text)))
  if (denied)
    return { status: evidence[1] ? "open" : "finding", sources: [denied, ...evidence.filter(Boolean)] }
  if (evidence.every(Boolean)) return { status: "clear", sources: evidence }
}
function supervised(line) {
  if (
    /kein Verfahren zur Prüfung unter Aufsicht|Verfahren zur Prüfung unter Aufsicht ist nicht vorgesehen|no procedure for a supervised airworthiness review/i.test(
      line.text,
    )
  )
    return "finding"
  if (
    /Vor Erstberechtigung prüft .*Akten und Flugzeug unter Aufsicht des LufABw.*dokumentiert die Bewertung.*erteilt .*nach Anerkennung durch das LufABw|Before initial authorisation .*checks the records and aircraft under LufABw supervision.*records the assessment.*issues .*after LufABw acceptance/i.test(
      line.text,
    )
  )
    return "clear"
}
export function reviewProcedure(input, regulations, approvals) {
  const sections = Object.groupBy(activeProcedure(input), (l) => l.section),
    facts = [],
    term = "reviewProcedure"
  const results = new Map()
  for (const [section, lines] of Object.entries(sections)) {
    if (
      !lines.some((l) =>
        /eigene Lufttüchtigkeitsprüfungen|own airworthiness reviews|prüft nach (?:DEMAR M\.A\.901|ML\.A\.903)|checks records and the aircraft under ML\.A\.903/i.test(
          l.text,
        ),
      )
    )
      continue
    const result = steps(lines)
    if (!result) continue
    results.set(section, result)
    facts.push({ term, ...result })
  }
  const req = regulations.requirements.supervision
  if (req) {
    const clause = req.when.match(/DEMAR CAMO\.A\.\d+\([a-z]\)/)?.[0]
    for (const lines of Object.values(sections)) {
      const issue = lines.find(
        (l) =>
          clause &&
          l.text.includes(clause) &&
          /erteilen selbst Berechtigungen|authorise our own staff/i.test(l.text),
      )
      if (!issue) continue
      for (const l of lines) {
        const status = supervised(l)
        if (status) facts.push({ term: "supervision", status, sources: [l, issue] })
      }
    }
    for (const task of approvals.filter((t) => t.term === "reviewSupervisedCheck" && t.verdict === "clear")) {
      for (const line of task.assessment.sources) {
        const ref = line.text.match(/vollständige Prüfung nach ([\d.]+) unter Aufsicht des LufABw/)?.[1]
        const procedure = results.get(ref)
        if (procedure && /erteilt .* die schriftliche Berechtigung/.test(line.text))
          facts.push({
            term: "supervision",
            status: procedure.status === "clear" ? "clear" : "open",
            sources: [line, ...procedure.sources],
          })
      }
    }
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V35",
      terms: procedureTerms,
      applies: (r) => /Verfahren zur Prüfung der Lufttüchtigkeit/.test(r.text),
      messages: {
        clear: "Die Prüfschritte sind beschrieben.",
        finding: "Ein erforderlicher Prüfschritt ist ausdrücklich ausgeschlossen.",
        open: "Die Angaben zu den Prüfschritten widersprechen sich oder bleiben unvollständig.",
      },
    },
  ])
}
