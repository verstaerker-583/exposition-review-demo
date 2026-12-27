import { evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const EXTENSION_STAFF = {
  K17: {
    version: 1,
    mode: "local",
    aspect: "roles",
    name: "Benennung zur Verlängerung",
    question: "Ist die Verlängerung den hierfür benannten Personen vorbehalten?",
    explanation:
      "Benennung und ausdrückliche Ausnahmen prüfen. Namen, Titel, Qualifikation und einzelne Verlängerungen gesondert beurteilen.",
  },
}

// Preserve issuer scope. An organization's own certificates alone cannot establish DEMAR applicability.
function normalize(text, certificate) {
  if (certificate === "MARC") {
    if (!/\bMARC (?:des LufABw|einer anderen CAMO|issued by (?:the LufABw|another CAMO))\b/i.test(text))
      return
    return text.replace(
      /\bMARC (?:des LufABw|einer anderen CAMO|issued by (?:the LufABw|another CAMO))\b/i,
      "certificate",
    )
  }
  if (!/\bARCs?\b/i.test(text) || /\bMARC\b/i.test(text)) return
  return text.replace(/\b(?:an )?ARCs?[⁰¹²³⁴⁵⁶⁷⁸⁹]*/i, "certificate")
}

const waived = [
  /^alle (?:Beschäftigten|Mitarbeiter|Fachkräfte|Prüfer) dürfen certificate ohne Benennung verlängern$/i,
  /^wir gestatten die Verlängerung von certificate ohne Benennung$/i,
  /^eine Benennung zur Verlängerung von certificate ist nicht erforderlich$/i,
  /^all (?:reviewers|employees|engineers|staff members) may extend certificate without (?:nomination|designation)$/i,
  /^no (?:nomination|designation) is required to extend certificate$/i,
  /^we permit extension of certificate without (?:nomination|designation)$/i,
]
const required = [
  /^nur (?:(?:ausdrücklich|durch die CAMO) )?benannte (?:Beschäftigten?|Mitarbeiter|Fachkräfte|Prüfer) dürfen certificate verlängern$/i,
  /^eine Benennung zur Verlängerung von certificate ist erforderlich$/i,
  /^only (?:(?:formally|individually) )?(?:nominated|designated) (?:reviewers|employees|engineers|staff members) may extend certificate$/i,
  /^(?:nomination|designation) is required to extend certificate$/i,
  /^(?:the )?following persons are authori[sz]ed(?: by [^:;]+)? to extend certificate:$/i,
  /^the (?:below|following) table shows the staff currently approved to extend certificate$/i,
]
function statements(scope) {
  const rows = []
  for (const line of scope.sources) {
    if (obsoleteChart(line.title)) continue
    for (const sentence of line.text.split(/\.\s+|\.$/u)) {
      const text = normalize(sentence, scope.certificate)
      if (!text) continue
      if (waived.some((r) => r.test(text))) rows.push({ line, status: "finding" })
      if (required.some((r) => r.test(text))) rows.push({ line, status: "clear" })
    }
  }
  return rows
}

export function extensionStaff(view, extension, regulations) {
  const term = "extensionStaff",
    rule = "K17"
  const scope = extension.get(term)
  if (!scope || !regulations.requirements[term].requires.includes("authorizedPersonnel")) return []
  const rows = statements(scope)
  if (!rows.length && scope.status !== "excluded") return []
  const exclusions = view.extensions.filter((c) => c.certificate === scope.certificate && c.excluded)
  const sources = [...new Set([...rows, ...exclusions].map((r) => r.line))]
  const status = !rows.length
    ? "clear"
    : exclusions.length || rows.some((r) => r.status !== rows[0].status)
      ? "open"
      : rows[0].status
  const reason = !rows.length
    ? "Nicht anwendbar · Das Handbuch schließt die hier maßgeblichen " +
      scope.certificate +
      "-Verlängerungen ausdrücklich aus."
    : regulations.requirements[term].text +
      " " +
      {
        clear:
          "Das Verfahren setzt eine Benennung voraus oder weist die Berechtigung ausdrücklich einer Personengruppe zu.",
        finding: "Das Verfahren lässt eine Verlängerung ausdrücklich ohne Benennung zu.",
        open: "Die Angaben zu Benennung oder Geltungsbereich widersprechen sich.",
      }[status]
  return [evidenceTask(view.documentId, term, { rule, status, reason, sources })]
}
