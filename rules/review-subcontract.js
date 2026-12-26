import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const REVIEW_SUBCONTRACT = {
  K61: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Untervergabe der Lufttüchtigkeitsprüfung",
    question: "Bleibt die Prüfung nach Teil-ML bei der prüfenden Organisation?",
    explanation: "Die Untervergabe der Prüfung von Instandhaltung, Führung und Unterstützung trennen.",
  },
}
const term = "reviewSubcontract"
function decision(text) {
  if (
    !/(?:Lufttüchtigkeitsprüfung(?:en)?|Prüfung(?:en)? der Lufttüchtigkeit|airworthiness reviews?)\b/i.test(
      text,
    )
  )
    return
  if (!/untervergeben|Unterbeauftragung|Unterauftragnehmer|subcontract/i.test(text)) return
  if (
    /Teil-M(?!L)|Part-M(?!L)|Ausnahme|wenn|unless|except|sofern|\?|Unterstützung|assistance|Entwurf|früher/i.test(
      text,
    )
  )
    return
  if (/(?:Instandhaltung|maintenance) .*(?:untervergeben|subcontracted)/i.test(text)) return
  if (/nicht (?:ausgeschlossen|untersagt)|not prohibited/i.test(text)) return "finding"
  if (
    /(?:nicht|niemals) (?:an [^,.]+ )?untervergeben|ausgeschlossen|untersagt|nicht zulässig|must not be subcontracted|is prohibited/i.test(
      text,
    )
  )
    return "clear"
  if (
    /(?:wird|werden|darf|dürfen) (?:auch )?(?:an [^,.]+ )?untervergeben|ist .*?(?:zulässig|erlaubt)|(?:may|shall) be subcontracted|is permitted/i.test(
      text,
    )
  )
    return "finding"
}
export function reviewSubcontract({ document, lines }, regulations) {
  if (regulations.subject !== "CAE") return []
  const facts = []
  for (const l of lines) {
    if (obsoleteChart(l.title) || /:note\d+$/.test(l.id)) continue
    for (const s of l.text.split(/(?<=[.!?;])\s+/)) {
      const status = decision(s)
      if (status) facts.push({ term, status, sources: [l] })
    }
  }
  return evidenceTasks(document, regulations, facts, [
    {
      rule: "K61",
      terms: [term],
      applies: (r) =>
        r.when.includes("Teil-ML") && r.text.includes("darf nicht an Unterauftragnehmer vergeben werden"),
      messages: {
        clear: "Die Untervergabe ist ausgeschlossen.",
        finding: "Die Organisation lässt die Untervergabe der Prüfung zu.",
        open: "Die Angaben zur Untervergabe widersprechen sich.",
      },
    },
  ])
}
