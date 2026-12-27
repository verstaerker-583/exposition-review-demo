import { arcValues } from "./norm-values.js"
import { count } from "./normalize.js"
import { excludedArc } from "./extension-scope.js"
import { passageIndex } from "./shared.js"
import { extensionBasis } from "./came-limits.js"

export const CAME_CONDITIONS = {
  K10: {
    version: 3,
    mode: "local",
    aspect: "conditions",
    name: "Kontrollierte Umgebung",
    question: "Welche Bedingungen nennt das CAME für Führung und Instandhaltung bei der ARC-Verlängerung?",
    explanation:
      "Einzelne Bedingungen im englischen EASA-CAME einschließlich direkt verknüpfter Definitionen. Der vollständige Nachweis aller Voraussetzungen bleibt offen.",
  },
}

const transfer =
  /\b(?:even (?:if|after)|despite|regardless of) (?:a |the )?(?:change of CAMO|CAMO transfer|CAMO has changed|aircraft has changed CAMO)\b/i
const provider =
  /\b(?:maintained by|maintenance (?:performed|carried out) by) (?:an? )?(unapproved|approved) (?:EASA )?(?:Part[ -](?:145|CAO) |maintenance )organi[sz]ations?\b/i
const continuous =
  /\b(?:no change of CAMO|continuously managed by (?:the )?same CAMO|continuously managed by .{1,110} has not changed organi[sz]ations in the previous (\d+) months)\b/i

function decisions(text, months) {
  const change = transfer.test(text)
  const period = continuous.exec(text)
  const same = period && (!period[1] || Number(period[1]) === months)
  const terms = []
  if (change || same) terms.push(["arcControlPeriod", change && same ? undefined : same])
  const match = provider.exec(text)
  if (match)
    terms.push([
      "arcMaintenance",
      provider.test(text.slice(match.index + match[0].length))
        ? undefined
        : match[1].toLowerCase() === "approved",
    ])
  return terms
}

function linkedDefinition(line, byId) {
  const marker = line.text.match(/controlled environment([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/i)?.[1]
  if (!marker) return
  if (!line.id.endsWith(":1")) return
  const prefix = line.id.slice(0, -1) + "note"
  for (let i = 1; byId.has(prefix + i); i++) {
    const note = byId.get(prefix + i)
    if (
      note.location.endsWith(" · Fußnote " + marker.normalize("NFKC")) &&
      /controlled environment/i.test(note.text)
    )
      return note
  }
}

function ambiguous(text) {
  return /\b(?:DEMAR|draft|example|previously|formerly|history|obsolete|except|unless|or(?! ML?\.A\.\d{3}\()|never|cannot|prohibited|forbidden|without|may no longer|no longer|refuse|denied|barred|disallowed|must never|since transfer|before issuance|prior to issue|last month|past month|waived|optional|previous version|historical|superseded|only if not|not(?! left the controlled environment| changed organi[sz]ations))\b|\?|…|\.\.\./i.test(
    text,
  )
}

export function cameConditions({ document, lines, index = passageIndex(lines) }, regulations, scope) {
  if (regulations.regime !== "EASA" || regulations.subject !== "CAME") return []
  const reference = extensionBasis(lines, (id) => id.replace(/^Part /i, "").split(".")[0])
  const { byId } = index
  const months = 12 * count(arcValues(regulations).validity)
  const tasks = []
  for (const line of lines) {
    if (
      !/\b(?:extend(?:s|ed)? (?:an? |the )?(?:ARC|airworthiness review certificate)|ARC (?:may|will|can|shall) be extended)\b/i.test(
        line.text,
      )
    )
      continue
    const basis = reference(line.section)
    const note = linkedDefinition(line, byId)
    for (const source of [line, note].filter(Boolean)) {
      const context = [line.title, line.context, line.text, note?.text].join(" ")
      const uncertain =
        /\b(?:pilot|owner)\b/i.test(source.text.replace(/operator\/owner/gi, "")) ||
        /\.\s+[A-Z]/i.test(line.text) ||
        !basis ||
        ambiguous(context) ||
        !/\b(?:if|provided that|despite|even after|regardless of)\b/i.test(line.text)
      for (const [term, match] of decisions(source.text, months)) {
        const status = uncertain || match === undefined ? "open" : match ? "clear" : "finding"
        const reason =
          regulations.requirements[term].text +
          " " +
          {
            clear:
              term === "arcControlPeriod"
                ? "Die Teilangabe schließt einen Wechsel der betreuenden Organisation aus."
                : "Die Teilangabe verlangt einen genehmigten Betrieb. Genehmigungsumfang und Ausnahmen sind gesondert zu prüfen.",
            finding:
              term === "arcControlPeriod"
                ? "Die Verlängerung ist ausdrücklich trotz CAMO-Wechsel zulässig."
                : "Die Verlängerung lässt ausdrücklich einen nicht genehmigten Betrieb zu.",
            open: "Der Geltungsbereich oder die Bedingung bleibt offen.",
          }[status]
        tasks.push({
          id: [document.id, "K10", term, source.id].join("/"),
          rule: "K10",
          term,
          section: line.section,
          verdict: status,
          assessment: {
            rule: "K10",
            status,
            reason,
            sources: [...new Set([source, line, basis].filter(Boolean))],
          },
        })
      }
    }
  }
  return tasks.length
    ? tasks
    : (excludedArc(document, regulations, scope, "K10", ["arcControlPeriod", "arcMaintenance"]) ?? tasks)
}
