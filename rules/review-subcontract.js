import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const REVIEW_SUBCONTRACT = {
  subcontractReviews: { title: "Untervergabe der Lufttüchtigkeitsprüfung", version: 5, mode: "local" },
}
const term = "reviewSubcontract"
function decision(text) {
  if (
    !/(?:Lufttüchtigkeitsprüfung(?:en)?|Prüfung(?:en)? der Lufttüchtigkeit|airworthiness reviews?)\b/i.test(
      text,
    )
  )
    return
  if (!/untervergeben|Untervergabe|Unterbeauftragung|Unterauftrag|subcontract/i.test(text)) return
  if (/Verbot der Untervergabe/i.test(text) && !/nicht|kein|außer|aufgehoben|Ausnahme/i.test(text))
    return "clear"
  if (/\?|Unterstützung|Fachhilfe|Hilfstätigkeit|assistance|Entwurf|früher/i.test(text)) return
  if (/\bHalter\b/i.test(text) && /\b(?:direkt|unmittelbar)\b/i.test(text)) return
  if (/(?:Instandhaltung|maintenance) .*(?:untervergeben|subcontracted)/i.test(text)) return
  return delegation(text)
}
function delegation(text) {
  const limited = /\b(?:Ausnahmen?|wenn|sofern|falls|außer|ausgenommen|es sei denn|unless|except)\b/i.test(
    text,
  )
  // A condition can negate the availability of staff, not the permission to delegate.
  const [claim] = text.split(/, (?:wenn|sofern|falls|unless|if)\b/i)
  const negated = /\b(?:nicht|nie|niemals|keinesfalls|keineswegs|kein(?:e[nrms]?)?|weder|not|never)\b/i.test(
    claim,
  )
  if (/nicht (?:untersagt|unzulässig|verboten)|not prohibited/i.test(claim)) return "finding"
  if (/\b(?:ausgeschlossen|untersagt|unzulässig|verboten|prohibited)\b|schließ(?:t|en) .+ aus\b/i.test(claim))
    return limited || negated ? "open" : "clear"
  if (/nicht (?:immer|nur|generell|grundsätzlich|ohne)|nicht mehr als/i.test(claim)) return "open"
  const permission =
    /\b(?:ist|sind|is|are) .*(?:zulässig|erlaubt|gestattet|möglich|beschränkt|permitted)\b|kommt .*(?:in Betracht|infrage)/i
  const award =
    /\b(?:wird|werden|darf|dürfen|kann|können) .*(?:untervergeben|Unterauftragnehmer vergeben|als Unterauftrag .*vergeben)\b|\b(?:vergibt|vergeben) .*im Unterauftrag|(?:may|shall|must) (?:not |never )?be subcontracted/i
  const delegate =
    /\b(?:dürfen|darf|kann|können|wird|werden|ist|sind)\b.+(?:Unterauftrag(?:nehmer\w*)?\b.+(?:erteil|verg[ei]b|einsetz|beauftrag|durchführ|übertrag|heranzieh|übernehm)|im Unterauftrag\b)|\b(?:erteilt|erteilen|überträgt|übertragen|beauftragt|beauftragen)\b.+\bUnterauftrag(?:nehmer\w*)?\b/i
  if (!permission.test(claim) && !award.test(claim) && !delegate.test(claim)) return
  if (negated) return limited ? "open" : "clear"
  return "finding"
}
export function reviewSubcontract({ document, lines }, regulations) {
  if (regulations.subject !== "CAE") return []
  const facts = []
  for (const l of lines) {
    if (obsoleteChart(l.title) || /:note\d+$/.test(l.id)) continue
    for (const s of l.text.split(/(?<=[.!?;])\s+/)) {
      const status = decision(s)
      if (status) facts.push({ term, status, sources: [l], mixed: /Führung der|management of/i.test(s) })
    }
  }
  // A general ban elsewhere cannot cancel express permission in a procedure.
  const conflicts = new Set(facts.filter((f) => f.status === "finding").map((f) => f.sources[0].section))
  const relevant = conflicts.size ? facts.filter((f) => conflicts.has(f.sources[0].section)) : facts
  // Cite the review procedure before a statement covering several privileges.
  relevant.sort((a, b) => Number(a.mixed) - Number(b.mixed))
  return evidenceTasks(document, regulations, relevant, [
    {
      rule: "subcontractReviews",
      terms: [term],
      applies: (r) =>
        /Teil-ML?\b/.test(r.when) && r.text.includes("darf nicht an Unterauftragnehmer vergeben werden"),
      messages: {
        clear: "Die Untervergabe ist ausgeschlossen.",
        finding: "Die Organisation lässt die Untervergabe der Prüfung zu.",
        open: "Die Angaben zur Untervergabe sind unklar oder widersprüchlich.",
      },
    },
  ])
}
