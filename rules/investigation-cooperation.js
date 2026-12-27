import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const INVESTIGATION_COOPERATION = {
  K65: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Zusammenarbeit bei Sicherheitsuntersuchungen",
    question: "Bezieht die CAMO sicherheitsrelevante Partner in die Untersuchung ein?",
    explanation:
      "Gemeinsame Ursachenanalyse und allgemeine Kooperationsregeln auswerten. Meldung an die Behörde allein genügt nicht.",
  },
}
const term = "investigationCooperation"
function cooperation(s) {
  if (!/Sicherheitsuntersuchungen|safety investigations/i.test(s)) return
  if (!/für die Sicherheit wesentlichen Partnerorganisationen|all organisations essential to safety/i.test(s))
    return
  if (/verweigert .*Zusammenarbeit|refuses cooperation/i.test(s)) return "finding"
  if (/vereinbart .*Zusammenarbeit|cooperates with/i.test(s)) return "clear"
}
export function investigationCooperation(input, regulations, reports) {
  if (!regulations.requirements[term]) return []
  const facts = []
  for (const l of activeProcedure(input)) {
    const status = cooperation(l.text)
    if (status) facts.push({ term, status, sources: [l] })
  }
  for (const cause of reports.filter((t) => t.term === "causes" && t.verdict === "clear")) {
    const sources = cause.assessment.sources
    const partners = sources.find((l) =>
      /wertet .*mit Betreiberin, Werft und nötigenfalls Hersteller aus.*untersucht Ursachen|investigates causes .*with the operator and workshop/i.test(
        l.text,
      ),
    )
    if (partners) facts.push({ term, status: "clear", sources: [partners, ...sources] })
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "K65",
      terms: [term],
      applies: (r) => r.when.includes("CAMO.A.202(e)") && r.text.includes("Zusammenarbeit"),
      messages: {
        clear: "Die CAMO bezieht Partner in die Untersuchung ein.",
        finding: "Die CAMO lehnt die Zusammenarbeit ab.",
        open: "Die Angaben zur Zusammenarbeit widersprechen sich.",
      },
    },
  ])
}
