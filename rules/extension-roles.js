import { evidenceTask } from "./evidence-tasks.js"
import { chartRole, validName } from "./management.js"

export const EXTENSION_ROLES = {
  K18: {
    version: 1,
    mode: "local",
    aspect: "roles",
    name: "Einzelbenennung zur Verlängerung",
    question: "Stimmen Name und Funktion der allein zur Verlängerung benannten Person überein?",
    explanation:
      "Nur ausdrückliche Einzelbenennungen im selben Geltungsbereich vergleichen. Keine Rückschlüsse auf Gruppen oder die Wirksamkeit der Berechtigung.",
  },
}
export const extensionTerms = ["roleNameMatchExtension", "roleTitleMatchExtension"]

// Match the issuer category before comparing names. Keep different privileges separate.
export function extensionNominee(sentence) {
  const match = sentence.match(
    /^(?:Allein zur Verlängerung von (.+?) benannt|Sole nominee for extension of (.+?)): (.+)$/i,
  )
  if (!match) return
  const certificate = match[1] ?? match[2]
  const issuer = extensionIssuer(certificate)
  if (
    !issuer ||
    /\b(?:for|für|nur|only|until|bis|ab|seit|from|when|wenn|bei|if|und|and|oder|or|except|außer)\b/i.test(
      match[3],
    )
  )
    return
  const { name, role } = chartRole(match[3])
  if (name && role) return { issuer, name: name.normalize("NFC").toLowerCase(), role }
}

export function extensionRoles(view, extension, regulations) {
  const tasks = []
  for (const term of extensionTerms) {
    const scope = extension.get(term)
    if (!scope) continue
    const excluded = scope.status === "excluded"
    const claims = view.extensions.filter((c) => c.certificate === scope.certificate)
    const nominations = claims.filter((c) => c.nominee)
    const sources = excluded ? scope.sources : [...new Set(nominations.map((c) => c.line))]
    if (!excluded && (sources.length < 2 || new Set(nominations.map((c) => c.nominee.issuer)).size !== 1))
      continue
    const same = (key) => new Set(nominations.map((c) => c.nominee[key])).size === 1
    const byName = term === extensionTerms[0]
    if (!excluded && !byName && !same("name")) continue
    for (const c of claims) if (c.excluded && !sources.includes(c.line)) sources.push(c.line)
    const status = excluded
      ? "clear"
      : claims.some((c) => c.excluded)
        ? "open"
        : same(byName ? "name" : "role")
          ? "clear"
          : "finding"
    const reason = excluded
      ? "Nicht anwendbar · Das Handbuch schließt die hier maßgeblichen " +
        scope.certificate +
        "-Verlängerungen ausdrücklich aus."
      : regulations.requirements[term].text +
        " " +
        {
          clear: "Die Einzelbenennungen stimmen in diesem Merkmal überein.",
          finding: "Die Einzelbenennungen weichen in diesem Merkmal voneinander ab.",
          open: "Der Ausschluss widerspricht der Einzelbenennung.",
        }[status]
    const rule = "K18"
    tasks.push(evidenceTask(view.documentId, term, { rule, status, reason, sources }))
  }
  return tasks
}

function extensionIssuer(certificate) {
  return /^ARC$/i.test(certificate)
    ? "ARC"
    : /^MARC (?:des LufABw|issued by the LufABw)$/i.test(certificate)
      ? "authority"
      : /^MARC (?:einer anderen CAMO|issued by another CAMO)$/i.test(certificate)
        ? "other"
        : null
}

export function extensionDuty(sentence) {
  const pair =
    sentence.match(/^Nur (.+?) darf (.+?) verlängern$/i) ?? sentence.match(/^Only (.+?) may extend (.+)$/i)
  if (!pair || !validName(pair[1])) return
  const issuer = extensionIssuer(pair[2])
  if (issuer) return { issuer, name: pair[1].normalize("NFC").toLowerCase() }
}
