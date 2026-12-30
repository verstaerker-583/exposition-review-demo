import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const REVIEW_SUBCONTRACT = {
  subcontractReviews: { title: "Untervergabe der Lufttüchtigkeitsprüfung", version: 2, mode: "local" },
}
const term = "reviewSubcontract"
function decision(text) {
  if (
    !/(?:Lufttüchtigkeitsprüfung(?:en)?|Prüfung(?:en)? der Lufttüchtigkeit|airworthiness reviews?)\b/i.test(
      text,
    )
  )
    return
  if (!/untervergeben|Untervergabe|Unterbeauftragung|Unterauftragnehmer|subcontract/i.test(text)) return
  if (/Ausnahme|wenn|unless|except|sofern|\?|Unterstützung|assistance|Entwurf|früher/i.test(text)) return
  if (/(?:Instandhaltung|maintenance) .*(?:untervergeben|subcontracted)/i.test(text)) return
  const award = /\b(?:darf|dürfen|wird|werden) (nicht |niemals )?an Unterauftragnehmer vergeben\b/i.exec(text)
  if (award) return award[1] ? "clear" : "finding"
  if (/nicht (?:ausgeschlossen|untersagt|unzulässig)|not prohibited/i.test(text)) return "finding"
  if (
    /(?:nicht|niemals) (?:an [^,.]+ )?untervergeben|ausgeschlossen|untersagt|unzulässig|nicht (?:zulässig|erlaubt)|must not be subcontracted|is prohibited/i.test(
      text,
    )
  )
    return "clear"
  if (
    /(?:wird|werden|darf|dürfen) (?:auch )?(?:an [^,.]+ )?untervergeben|ist .*?\b(?:zulässig|erlaubt)|(?:may|shall) be subcontracted|is permitted/i.test(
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
      rule: "subcontractReviews",
      terms: [term],
      applies: (r) =>
        /Teil-ML?\b/.test(r.when) && r.text.includes("darf nicht an Unterauftragnehmer vergeben werden"),
      messages: {
        clear: "Die Untervergabe ist ausgeschlossen.",
        finding: "Die Organisation lässt die Untervergabe der Prüfung zu.",
        open: "Die Angaben zur Untervergabe widersprechen sich.",
      },
    },
  ])
}
