import { arcForm } from "./cae-conditions.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { scopeRight } from "./cae-scope.js"
export const EVALUATION_RIGHTS = {
  verifyEvaluationRights: { title: "Prüfrechte als Grundlage für Prüfprogramme", version: 2, mode: "local" },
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
function explicit(active, refs, add) {
  const denied = new Map()
  for (const line of active) {
    const statement = /^(?:Die CAO besitzt|Unser Betrieb hat|Die Organisation besitzt) (.+)\.$/.exec(
      line.text,
    )?.[1]
    if (!statement) continue
    for (const ref of refs) {
      if (statement === "das Recht nach " + ref) add("clear", line)
      if (statement === "kein Recht nach " + ref || statement === "das Recht nach " + ref + " nicht")
        denied.set(ref, line)
      const other = refs.find((r) => r !== ref)
      if (statement === "weder das Recht nach " + ref + " noch das Recht nach " + other) add("finding", line)
    }
  }
  if (denied.size === 2) add("finding", ...denied.values())
}
function ownClaim(line) {
  return line && !/\b(?:nicht|kein\w*|weder)\b|\?/i.test(line.text)
}
export function evaluationRights(input, regulations) {
  const term = "evaluationRights",
    req = regulations.requirements[term]
  const refs = req?.text.match(/Mindestens eines der Rechte nach (CAO\.A\.095\(c\))(\(1\)) oder (\(2\))/)
  if (regulations.subject !== "CAE" || !refs || !req.when.includes("CAO.A.095(c)(3)")) return []
  const { active, claims, partial } = input.view.evaluationEvidence()
  const claim =
    claims.find((l) => ownClaim(l) && l.text.includes("CAO.A.095(c)(3)")) ??
    (ownClaim(partial)
      ? partial
      : active.find(
          (l) =>
            ownClaim(l) &&
            /^(?:Die CAO|Unser Betrieb|Die Organisation) (?:entwickelt Prüfprogramme|führt Untersuchungen) nach Teil[ -]21(?: Light)?(?: durch)?\.$/i.test(
              l.text,
            ),
        ))
  if (!claim) return []
  const facts = []
  const add = (status, ...sources) => facts.push({ term, status, sources: [claim, ...sources] })
  explicit(active, [refs[1] + refs[2], refs[1] + refs[3]], add)
  const matrix = input.view.scopeTasks.find((t) => t.rule === "checkAircraftRights")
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
      rule: "verifyEvaluationRights",
      terms: [term],
      applies: () => true,
      messages: {
        clear:
          "Ein Grundrecht ist ausgewiesen. Die Genehmigung für das einzelne Luftfahrzeug bleibt gesondert zu prüfen.",
        finding:
          "Das CAE beansprucht das Zusatzrecht, obwohl es beide Lufttüchtigkeitsprüfrechte ausschließt.",
        open: "Die Angaben lassen das Grundrecht nicht eindeutig erkennen.",
      },
    },
  ])
}
