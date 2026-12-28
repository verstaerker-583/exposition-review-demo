import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const INVESTIGATION_COOPERATION = {
  K65: { title: "Partner bei Sicherheitsuntersuchungen", version: 3, mode: "local" },
}
const term = "investigationCooperation"
function cooperation(text) {
  if (
    !/Sicherheitsuntersuchung|Untersuchung(?:en)? (?:von |der )?sicherheitsrelevante|safety investigation|investigation(?:s)? (?:of|into) safety/i.test(
      text,
    )
  )
    return
  if (!/\b(?:Partner|Organi[sz]ation)\w*/i.test(text)) return
  if (
    !/sicherheits(?:relevant|kritisch)|(?:wesentlich|maßgeblich|relevant|kritisch)\w*.{0,40}Sicherheit|Sicherheit.{0,30}(?:wesentlich|maßgeblich|relevant|kritisch)|(?:essential|critical|relevant|significant) (?:to|for) safety|safety[- ](?:critical|relevant)/i.test(
      text,
    )
  )
    return
  // A partner named as the actor cannot establish the CAMO's own procedure.
  const declarative =
    /(?:^|, |investigations? )(?:(?:the|our) (?:CAMO|(?:safety )?manager)|(?:die|unsere) (?:CAMO|Leitung|Sicherheitsmanagerin)|der Sicherheitsmanager|we|wir) (.+)/i.exec(
      text,
    )
  const inverted =
    /(?:^| )(\p{L}+) (?:(?:die|unsere) (?:CAMO|Leitung|Sicherheitsmanagerin)|der Sicherheitsmanager|wir) (.+)/iu.exec(
      text,
    )
  const action = declarative?.[1] ?? (inverted && inverted[1] + " " + inverted[2])
  if (!action) return
  const denial =
    /^(?:verweiger\w* .*Zusammenarbeit|refuses? cooperation|vereinbar\w* .*keine Zusammenarbeit|(?:does |do )?not (?:cooperate|collaborate|involve)|arbeit\w* .*nicht zusammen)/i.test(
      action,
    )
  const joint =
    /^(?:vereinbar\w* .*Zusammenarbeit|(?:cooperate|collaborate)s? with|arbeit\w* .*zusammen|kooperier\w* mit|bezieh\w* .* ein\b|beteiligt .*an |involves? )/i.test(
      action,
    )
  if (!denial && !joint) return
  if (
    /\b(?:nur|teilweise|gelegentlich|only|sometimes|unless|except|außer|manchmal)\b|\?$|verweiger\w* .*\bnicht\b/i.test(
      action,
    )
  )
    return "open"
  if (denial) return "finding"
  return /\b(?:nicht|keine?|not|never|no)\b/i.test(action) ? "open" : "clear"
}
export function investigationCooperation(input, regulations, reports) {
  if (!regulations.requirements[term]) return []
  const facts = []
  const lines = input.view.evidence(regulations.requirements[term])
  for (const l of activeProcedure({ view: input.view, lines })) {
    for (const sentence of l.text.split(/(?<=[.!?])\s+/)) {
      const status = cooperation(sentence)
      if (status) facts.push({ term, status, sources: [l] })
    }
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
        open: "Die Zusammenarbeit mit allen relevanten Partnern ist unklar.",
      },
    },
  ])
}
