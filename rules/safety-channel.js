import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const SAFETY_CHANNEL = {
  V24: {
    version: 3,
    mode: "local",
    aspect: "completeness",
    name: "Interner Meldeweg",
    question: "Ist ein interner Meldeweg für Sicherheitsereignisse beschrieben?",
    explanation:
      "Gegenstand und internen Meldeweg verbinden. Externe Pflichtmeldungen allein reichen nicht aus.",
  },
}
const term = "safetyReporting"
const hazard =
  /Fehler|Gefahr|Beinahe|Sicherheitsereignis|safety (?:issues|occurrences)|maintenance occurrences|mistakes|errors|hazards|near misses/i
const route =
  /(?:(?:^|\s)(?:an|to|via|über|through)\b.{0,58}(?:manager|beauftragte|@|box|briefkasten|portal|e-?mail|formular|form\b|https?:|meldestelle|officer))/i
const explicit =
  /kein internes (?:Sicherheits)?meldesystem|no internal (?:safety |occurrence )?reporting (?:scheme|system)|internal (?:safety |occurrence )?reporting (?:is prohibited|is forbidden)|description of (?:our |the )?internal (?:safety |occurrence )?reporting (?:scheme|system)[^.]* is missing|Beschreibung des internen (?:Sicherheits)?meldesystems[^.]* fehlt/i
const outside =
  /exclusively|ausschließlich|external|externes|externen|Behörde|LufABw|authority|do not report|dürfen nicht melden|keine Meldung/i
function inside(l) {
  return (
    route.test(l.text) &&
    /meld|report/i.test(l.text) &&
    !outside.test(l.text) &&
    !explicit.test(l.text) &&
    /internal|intern|safety (?:manager|officer|portal)|Sicherheitsportal|sicherheit@|anonyme Meldungen|reports can be made by any member/i.test(
      l.text,
    )
  )
}
export function safetyChannel(input, regulations) {
  const facts = []
  const active = activeProcedure(input)
  for (const lines of Object.values(Object.groupBy(active, (l) => l.section))) {
    const channel = lines.find(inside)
    for (const l of lines) {
      if (explicit.test(l.text)) facts.push({ term, status: "finding", sources: [l] })
      else if (
        channel &&
        !outside.test(l.text) &&
        hazard.test(l.text) &&
        /meld|report/i.test(l.text) &&
        /employee|member|personal|mitarbeiter|crew|staff|beschäftigte/i.test(l.text)
      )
        facts.push({ term, status: "clear", sources: [l, channel] })
    }
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V24",
      terms: [term],
      applies: (req) =>
        req.requires.includes("internalReportingChannel") &&
        /internes Sicherheitsmeldesystem/iu.test(req.text),
      messages: {
        clear: "Die Beschreibung verbindet Sicherheitsereignisse mit dem internen Meldeweg.",
        finding:
          "Das Handbuch schließt den internen Meldeweg aus oder benennt ausdrücklich die fehlende Beschreibung.",
        open: "Die Angaben zum internen Meldeweg widersprechen sich.",
      },
    },
  ])
}
