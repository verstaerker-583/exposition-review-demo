import { arcForm } from "./cae-conditions.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { scopeRight } from "./cae-scope.js"
export const EVALUATION_RIGHTS = {
  K84: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Grundrecht für Prüfprogramme",
    question: "Ist mindestens eines der erforderlichen Rechte zur Lufttüchtigkeitsprüfung ausgewiesen?",
    explanation:
      "Für die Organisation beide Zugangswege prüfen. Den Ausschluss nur eines Weges und die Genehmigung für ein bestimmtes Luftfahrzeug getrennt behandeln.",
  },
}
function rights(line) {
  const review = scopeRight(line, /^(?:Prüfung der Lufttüchtigkeit(?: \(AR\))?|AR|airworthiness review)$/i)
  if (review === false) return false
  if (!review) return
  const manage = scopeRight(
    line,
    /^(?:Führung der (?:Aufrechterhaltung der )?Lufttüchtigkeit(?: \(CAM\))?|CAM|continuing airworthiness management)$/i,
  )
  const maintain = scopeRight(line, /^(?:Instandhaltung|IH|Maintenance)$/i)
  if (maintain || manage) return true
}
function explicit(text, one, two) {
  if (!/^(?:Die CAO besitzt|Unser Betrieb hat) /.test(text)) return
  if (text.endsWith(" weder das Recht nach " + one + " noch das Recht nach " + two + ".")) return "finding"
  if (
    [one, two].some((ref) => text.endsWith(" das Recht nach " + ref + ".")) &&
    !/weder|nicht|kein|ohne|nur bei/i.test(text)
  )
    return "clear"
}
export function evaluationRights(input, regulations) {
  const term = "evaluationRights",
    req = regulations.requirements[term]
  const refs = req?.text.match(/Mindestens eines der Rechte nach (CAO\.A\.095\(c\))(\(1\)) oder (\(2\))/)
  if (regulations.subject !== "CAE" || !refs || !req.when.includes("CAO.A.095(c)(3)")) return []
  const { active, claims, partial } = input.view.evaluationEvidence()
  const claim = claims.find((l) => l.text.includes("CAO.A.095(c)(3)")) ?? partial
  if (!claim) return []
  const facts = []
  const add = (status, ...sources) => facts.push({ term, status, sources: [claim, ...sources] })
  for (const l of active) {
    const status = explicit(l.text, refs[1] + refs[2], refs[1] + refs[3])
    if (status) add(status, l)
  }
  const matrix = input.view.scopeTasks.find((t) => t.rule === "V01")
  if (matrix?.verdict === "clear") {
    const scope = matrix.assessment.sources
    const options = scope.filter((l) => l.context).map(rights)
    const form = arcForm(regulations)
    const issue =
      form &&
      active.find(
        (l) => l.text.match(/Das ARC gemäß EASA Form (\d+[a-z]?) .*wird wie folgt ausgestellt/)?.[1] === form,
      )
    if (options.includes(true) && issue) add("clear", ...scope, issue)
    else if (options.length && options.every((v) => v === false)) add("finding", ...scope)
    else add("open", ...scope)
  }
  if (!facts.length) add("open")
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "K84",
      terms: [term],
      applies: () => true,
      messages: {
        clear:
          "Ein Grundrecht ist ausgewiesen. Die Genehmigung für das einzelne Luftfahrzeug bleibt gesondert zu prüfen.",
        finding: "Beide Zugangswege sind ausgeschlossen.",
        open: "Die Angaben lassen das Grundrecht nicht eindeutig erkennen.",
      },
    },
  ])
}
