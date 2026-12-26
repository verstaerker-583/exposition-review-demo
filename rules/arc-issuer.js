import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const ARC_ISSUER = {
  K52: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Berechtigung für ARC und Empfehlungen",
    question:
      "Ist die Ausstellung oder Empfehlung an die ARS-Berechtigung für das betreffende Luftfahrzeug gebunden?",
    explanation:
      "Aufgabenzuweisung und Grenzen der Berechtigung gemeinsam prüfen. Die individuelle Gültigkeit einer extern geführten Liste bleibt offen.",
  },
}
export const issuerTerms = ["arcIssuer", "arcRecommendation"]
const [issue, recommend] = issuerTerms
function explicit(line) {
  const match = line.text.match(
    /^(?:Die CAO|Der Betrieb|Die Organisation|Die Leitung) überträgt (die Ausstellung des ARC|Empfehlungen an die Behörde des Eintragungsmitgliedstaats) für [^.,;]+ (auch|nur|ausschließlich) (?:Personal|Prüfern) (ohne|mit) ARS-Berechtigung für dieses Muster\.$/i,
  )
  if (!match) return []
  return [
    {
      term: match[1].startsWith("die") ? issue : recommend,
      status: match[3] === "ohne" ? "finding" : match[2] === "auch" ? "open" : "clear",
      sources: [line],
    },
  ]
}
function authorization(lines) {
  const limit = lines.find((l) =>
    /Prüfung der Lufttüchtigkeit von Luftfahrzeugen im Rahmen der im Ausweis eingetragenen Berechtigungen|Autorisierung wird bei Bedarf begrenzt.*Begrenzung ist aus der ARS-Liste ersichtlich/i.test(
      l.text,
    ),
  )
  if (!limit) return []
  return lines
    .filter(
      (l) =>
        /^von autorisiertem ARS ausgestellt werden|^Das ARC wird vom ARS unterschrieben und mit seiner CAO-ARS-Nummer/i.test(
          l.text,
        ) && /ARC|Lufttüchtigkeit|Ausstellung/i.test(l.title + " " + l.text + " " + l.context),
    )
    .map((line) => ({ term: issue, status: "clear", sources: [line, limit] }))
}
export function arcIssuer({ document, lines }, regulations) {
  if (regulations.subject !== "CAE") return []
  const active = lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  const facts = [...active.flatMap(explicit), ...authorization(active)]
  const no = active.filter((l) =>
    /erteilt die CAO keine Empfehlungen für die Ausstellung von ARC|Empfehlungen für ARCs werden nicht ausgestellt/i.test(
      l.text,
    ),
  )
  const excluded = no.length && !facts.some((f) => f.term === recommend)
  if (no.length) facts.push({ term: recommend, status: excluded ? "clear" : "open", sources: no })
  const tasks = evidenceTasks(document, regulations, facts, [
    {
      rule: "K52",
      terms: issuerTerms,
      applies: (r) =>
        r.text.includes("für das Luftfahrzeug berechtigtes Lufttüchtigkeitsprüfpersonal") &&
        r.when.includes("CAO.A.095(c)(1)"),
      messages: {
        clear: "Zuständigkeit und luftfahrzeugbezogene ARS-Berechtigung sind beschrieben.",
        finding: "Das Verfahren erlaubt die Aufgabe ohne entsprechende Berechtigung.",
        open: "Die Zuweisung ist nicht eindeutig.",
      },
    },
  ])
  if (excluded)
    for (const task of tasks)
      if (task.term === recommend)
        task.assessment.reason = "Nicht anwendbar · Empfehlungen sind ausdrücklich ausgeschlossen."
  return tasks
}
