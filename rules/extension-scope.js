import { notApplicable } from "./evidence-tasks.js"
import { extensionNominee, extensionDuty } from "./extension-roles.js"
import { obsoleteChart } from "./management.js"

// Only the extension condition is shared. Other duties in the same provision still apply.
const provisions = [
  "extensionStaff",
  "roleTitleMatchExtension",
  "roleNameMatchExtension",
  "roleDutiesMatchExtension",
  "roleChartMatchExtension",
]
const arc =
  /^(?:Jährliche Neuprüfung statt ARC-Verlängerung|Wir verlängern keine ARCs?|No ARC extensions(?: or recommendations)? are issued|We do not extend ARCs?)$/i
const marc =
  /^Wir verlängern keine MARC des LufABw oder anderer CAMO nach DEMAR (CAMO\.A\.\d+\([a-z]\)\(\d+\))$/i

export function extensionEvidence(lines) {
  const claims = []
  for (const line of lines) {
    if (obsoleteChart(line.title)) continue
    for (const sentence of line.text.split(/\.\s+|\.$/)) {
      if (/\|\s*N\/A$/i.test(sentence) || /\bsupersedes\b.+\b(?:legacy|earlier|old)\b/i.test(sentence))
        continue
      const military = sentence.match(marc)
      if (military) claims.push({ line, certificate: "MARC", clause: military[1], excluded: true })
      else if (
        arc.test(sentence) ||
        (/^Annual full review replaces extension$/i.test(sentence) &&
          /\bissue the certificate ourselves\b/i.test(line.text))
      )
        claims.push({ line, certificate: "ARC", excluded: true })
      else if (/\bM?ARCs?\b/i.test(sentence) && /verlänger|extend|extension/i.test(sentence)) {
        for (const [, certificate] of sentence.toUpperCase().matchAll(/\b(M?ARC)S?\b/g))
          claims.push({
            line,
            certificate,
            excluded: false,
            nominee: extensionNominee(sentence),
            duty: extensionDuty(sentence),
          })
      }
    }
  }
  return claims
}

export function extensionScope(view, { regime, requirements }) {
  const military = regime === "DEMAR"
  const certificate = military ? "MARC" : "ARC"
  const claims = view.extensions.filter((c) => c.certificate === certificate)
  const conditions = new Map()
  for (const term of provisions) {
    const when = requirements[term]?.when
    const clause = when?.match(/CAMO\.A\.\d+\([a-z]\)\(\d+\)/)?.[0]
    if (
      !clause ||
      !claims.length ||
      !when.startsWith("Das CAME sieht ") ||
      military !== when.includes("DEMAR") ||
      !/Verlängerung/.test(when) ||
      (military && !/MARC des LufABw oder einer anderen CAMO/.test(when))
    )
      continue
    const excluded = claims.every((c) => c.excluded && (!military || c.clause === clause))
    conditions.set(term, {
      status: excluded ? "excluded" : "open",
      certificate,
      when,
      sources: [...new Set(claims.map((c) => c.line))],
    })
  }
  return conditions
}

export function excludedArc(document, regulations, scope, rule, terms) {
  const claim = scope?.get("extensionStaff")
  if (claim?.status !== "excluded" || claim.certificate !== "ARC" || regulations.regime !== "EASA") return
  const sources = claim.sources
  if (
    !terms.every(
      (term) =>
        /Verlängerung/.test(regulations.requirements[term]?.when) &&
        /Teil-M/.test(regulations.requirements[term].when),
    )
  )
    return
  return terms.map((term) => ({
    id: [document.id, rule, term].join("/"),
    rule,
    term,
    verdict: "clear",
    section: sources[0].section,
    assessment: {
      rule,
      status: "clear",
      sources,
      ...notApplicable("Das CAME schließt ARC-Verlängerungen ausdrücklich aus."),
    },
  }))
}
