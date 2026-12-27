import { evidenceTask } from "./evidence-tasks.js"
import { compareRetention } from "./retention.js"
import { obsoleteChart } from "./management.js"

export const MANAGEMENT_RETENTION = {
  K19: {
    version: 1,
    mode: "local",
    aspect: "limits",
    name: "Management- und Vertragsakten",
    question:
      "Erreichen Managementaufzeichnungen und Verträge einschließlich Unteraufträgen die jeweilige Mindestfrist?",
    explanation:
      "Fristen je Aussage und Fristbeginn trennen. Nur ausdrücklich einbezogene Unteraufträge gemeinsam mit Verträgen beurteilen.",
  },
}
const records =
  /^(?:Managementsystem(?:aufzeichnungen|unterlagen)|Aufzeichnungen zum Managementsystem|Management system (?:records|documentation)|Records of the management system)\b/i
const contracts =
  /^(?:(?:(?:Alle|Sämtliche) )?Verträge nach CAMO\.A\.205 einschließlich Unteraufträgen|Verträge und Unteraufträge nach CAMO\.A\.205|(?:All )?(?:CAMO\.A\.205 contracts|contracts under CAMO\.A\.205) including subcontracts|Contracts and subcontracts under CAMO\.A\.205)\b/i

function periods(line, normalized, spec) {
  if (obsoleteChart(line.title) || line.context) return []
  const entries = []
  for (const text of line.text.split(/\.\s+|\.$/)) {
    const management = records.test(text)
    if (!management && !contracts.test(text)) continue
    const subject = management ? records : contracts
    const durations = normalized.durations({ text })
    if (durations.length !== 1) continue
    const [amount] = durations
    const action = amount.before.replace(subject, "").trim()
    if (
      !/^(?:werden(?: mindestens)?|(?:shall|will|must) be (?:kept|stored|retained) for(?: at least)?)$/i.test(
        action,
      )
    )
      continue
    const tail = text.slice(amount.before.length + amount.raw.length).trim()
    const trigger = management
      ? /^(?:ab Abschluss (?:archiviert|aufbewahrt)|from completion)$/i
      : /^(?:ab Vertragsende (?:archiviert|aufbewahrt)|after termination)$/i
    if (!trigger.test(tail)) continue
    entries.push({
      line,
      management,
      amount,
      status: compareRetention({ text }, spec, amount, tail, trigger),
    })
  }
  return entries
}
export function managementRetention({ document, lines, normalized }, basis) {
  const term = "managementRetention",
    rule = "K19"
  const spec = basis.find((s) => s.id === term)
  if (!spec?.minimum) return []
  const entries = lines.flatMap((line) => periods(line, normalized, spec))
  if (!entries.length) return []
  const short = entries.find((e) => e.status === "finding")
  const status = short
    ? "finding"
    : entries.every((e) => e.status === "clear") && new Set(entries.map((e) => e.management)).size === 2
      ? "clear"
      : "open"
  const reason =
    spec.provision +
    " · Mindestfrist " +
    spec.months +
    " Monate. " +
    (short
      ? (short.management ? "Managementaufzeichnungen" : "Verträge einschließlich Unteraufträgen") +
        ": " +
        short.amount.raw +
        "."
      : status === "clear"
        ? "Beide Fristen erreichen die Vorgabe."
        : "Beide Fristen sind noch nicht eindeutig belegt.")
  const sources = [...new Set([...(short ? [short.line] : []), ...entries.map((e) => e.line)])]
  return [evidenceTask(document.id, term, { rule, status, reason, sources })]
}
