import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const LOG_CHANGES = {
  K51: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Änderungen des Bordbuchsystems",
    question: "Ist für spätere Änderungen des Bordbuchsystems der richtige CAMO-Verfahrensweg angegeben?",
    explanation:
      "Erstausgabe und Änderung trennen. Nur ausdrücklich gewählte CAMO-Klauseln bei belegtem Regelwerk abgleichen.",
  },
}
const term = "logChanges"
export function changes(lines, military, target, cae = false) {
  const scope = lines.find(
    (l) =>
      /Bordbuchsystem|System für das Bord- und Wartungsbuch|technical log system|nutzt .*Bord- und Wartungsbuch/i.test(
        l.text,
      ) &&
      l.text.includes("M.A.306") &&
      military === l.text.includes("DEMAR M.A.306"),
  )
  if (!scope) return []
  const facts = []
  for (const l of lines) {
    const pattern =
      /(?:jede (?:spätere|nachfolgende) Änderung des Systems erfolgt nach|(?:all subsequent changes|later amendments) to the system follow) ((?:DEMAR )?CAMO\.A\.\d+\([a-z]\))\./gi
    const clause = cae ? new RegExp(pattern.source.replace("CAMO", "CAO"), pattern.flags) : pattern
    for (const m of l.text.matchAll(clause)) {
      const status = m[1].toUpperCase() === target.toUpperCase() ? "clear" : "finding"
      facts.push({ term, status, sources: [l, scope] })
    }
  }
  return facts
}
export function logChanges(input, regulations) {
  const target = regulations.requirements[term]?.text.match(/nach ((?:DEMAR )?CAMO\.A\.\d+\([a-z]\))/)?.[1]
  if (!target) return []
  const military = regulations.regime === "DEMAR"
  const lines = activeProcedure(input)
  const facts = [...Map.groupBy(lines, (l) => l.section).values()].flatMap((group) =>
    changes(group, military, target),
  )
  const ml =
    !military &&
    lines.find((l) =>
      /Teil-ML gilt.*entfallen Teil-M-Verfahren für das technische Bordbuch nach M\.A\.306 und dessen Änderungen|Part-ML excludes the Part-M technical log change route/i.test(
        l.text,
      ),
    )
  const excluded = ml && !facts.length
  if (ml) facts.push({ term, status: excluded ? "clear" : "open", sources: [ml] })
  const tasks = evidenceTasks(input.document, regulations, facts, [
    {
      rule: "K51",
      terms: [term],
      applies: () => true,
      messages: {
        clear: "Die Änderung folgt der angegebenen CAMO-Klausel.",
        finding: "Die für spätere Änderungen genannte CAMO-Klausel weicht ab.",
        open: "Die Angaben zum Änderungsweg widersprechen einander.",
      },
    },
  ])
  if (excluded)
    for (const task of tasks)
      task.assessment.reason = "Nicht anwendbar · Teil-ML schließt den Änderungsweg nach M.A.306 hier aus."
  return tasks
}
