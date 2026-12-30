import { statements } from "./statements.js"
import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const INVESTIGATION_COOPERATION = {
  coordinateInvestigations: { title: "Partner bei Sicherheitsuntersuchungen", version: 8, mode: "mixed" },
}
const term = "investigationCooperation"
const cooperation = {
  scope:
    /Sicherheitsuntersuch|Untersuchung\w* (?:von |der )?sicherheitsrelevante|safety investigation|investigation\w* (?:of|into) safety/i,
  otherScope:
    /\b(?:during|for|on|bei|für) (?:audits?|procurement|contract negotiations|Vertragsverhandlungen|Einkauf)\b/i,
  role: /\b(?:wir|unsere|CAMO|[\p{L}]*leiter(?:in)?|Leitung|Untersuchungs\p{L}+|Fallführ\p{L}*|Sicherheitsmanager\p{L}*|we|our|investigat(?:or|ion lead)|manager|officer|team)\b/iu,
  object:
    /\b(?:Partner|Organisation|Organization|Contractor|Dienstleister|Anbieter|Provider|Service|Betrieb|Instandhaltungsbetrieb|Vertragsunternehmen|Unternehmen)/i,
  action:
    /Zusammenarbeit|Kooperation|Mitwirkung|Einbeziehung|Zusammenwirken|Austausch|gemeinsam|arbeit\w* .+zusammen|kooperier|beteilig|einbez|bezieh\w* .+ ein\b|bind\w* .+ ein\b|einbind|co-?operat|collaborat|involv|participat|joint|together|work\w* with|liais|exclud|ausschließ|schließ.+ aus\b/i,
  deny: /Kontaktverbot|fernzuhalten|unzulässig|untersagt/i,
}
const material =
  /sicherheits(?:relevant|kritisch)|wesentlich|maßgeblich|erheblich|entscheidend|zentral|relevant|kritisch|essential|critical|significant|material|major|vital|substantial|key |crucial|important/i
// A named activity or a passive mention of a partner alone is not a procedure.
const jointAction =
  /\b(?:vereinbar\w*|kooperier\w*|arbeit\w* .+zusammen|bezieh\w* .+ ein|bind\w* .+ ein|einbezogen|beteiligen|beteiligt|gemeinsam|co-?operates?|collaborates?|involves?|includes?|works? with|jointly|together)\b/i
function* participation(text) {
  for (const { clause, party, context, sentence, denied, negated, limited } of statements(
    text,
    cooperation,
  )) {
    if (!material.test(sentence + " " + context)) continue
    if (
      /\b(?:the|der|die) (?:supplier|provider|contractor|partner|Dienstleister|Auftragnehmer)\w* (?:cooperat|refus|verweiger|declin|will|shall|must)/i.test(
        clause,
      )
    )
      continue
    const passive =
      /\b(?:Kontaktverbot|is|are|wird|werden|ist|sind|shall be|must be|darf|dürfen|hat|unterbleibt)\b/i.test(
        clause,
      )
    if (!party && !passive) continue
    if (limited || /\b(?:nur|only|may|kann|können)\b/i.test(clause)) yield "open"
    else if (negated || denied) yield "finding"
    else if (
      party &&
      jointAction.test(clause) &&
      !/\b(?:prüft|erwägt|considers?|discusses?|bespricht)\b/i.test(clause)
    )
      yield "clear"
    else yield "open"
  }
}
export function investigationCooperation(input, regulations, reports, ask) {
  if (!regulations.requirements[term]) return []
  const facts = []
  const lines = input.view.evidence(regulations.requirements[term])
  for (const l of activeProcedure({ view: input.view, lines })) {
    for (const status of participation(l.text)) facts.push({ term, status, sources: [l] })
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
      rule: "coordinateInvestigations",
      ask,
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
