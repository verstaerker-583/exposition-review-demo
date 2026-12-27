import { passageIndex } from "./shared.js"
import { normalizationProtocol } from "./normalize.js"
import { compareRetention } from "./retention.js"

export const CAME_RETENTION = {
  K13: {
    version: 2,
    mode: "local",
    aspect: "limits",
    name: "Personalakten nach dem Ausscheiden",
    question: "Welche Aufbewahrungsfrist gilt für Personalakten ab Ausscheiden aus der Organisation?",
    explanation:
      "EASA- und DEMAR-CAME. Nur vollständige Personalakten oder ausdrücklich zugeordnete Akten des Prüfpersonals. Einzelne Schulungsnachweise und Laufzeiten der Berechtigung bleiben getrennt.",
  },
}
const file = /\b(?:personnel|staff|employee|personal) (?:files?|records?)\b/i
const staff = /\b(?:airworthiness review staff|ARS)\b/i
const leaving =
  /^(?:after|following|from) (?:the date )?(?:the )?(?:airworthiness review staff|ARS|staff member|employee|individual|person|employees|staff) (?:(?:has|have) )?(?:left|leaves?|leaving|departed) (?:the |our )?(?:organi[sz]ation|company|CAMO)\.?$|^(?:nach|ab) (?:dem )?(?:Ausscheiden|Austritt) aus der (?:Organisation|CAMO) (?:aufbewahrt|archiviert)\.?$/i
const excluded =
  /\b(?:training (?:recordings?|records?|certificates?)|copies of|validity|permit|licen[cs]e|authori[sz]ation|example|historical|superseded|draft|old version|formerly|previously|salary|payroll|Entwurf|früher|vormals|Beispiel|Historie|ersetzt|Gehaltsabrechnung|Schulungsnachweise)\b/i

function recordSources(line, group, index) {
  const { text } = line
  if (excluded.test([line.title, line.context, text].join(" "))) return
  if (
    /^Personal(?:akten|aufzeichnungen|unterlagen)(?: aller Funktionen| des Prüfpersonals)? werden (?:während der Tätigkeit und )?(?:mindestens |höchstens |nur )?(?:\d+|\p{L}+) (?:Jahr|Monat)/iu.test(
      text,
    )
  )
    return [line]
  if (!/\b(?:kept|retained|stored|keep|retain|store)\b/i.test(text)) return
  if (file.test(text)) {
    if (
      /\b(?:files?|records?) (?:shall be|must be|will be|are|is) (?:kept|retained|stored)\b|\b(?:keep|retain|store) (?:all |the )?(?:personnel|staff|employee|personal) (?:files?|records?)\b/i.test(
        text,
      )
    )
      return [line]
    return
  }
  if (!/^this (?:record|file) shall be (?:kept|retained|stored)/i.test(text) || !staff.test(text)) return
  const files = group
    .slice(0, index)
    .filter((p) => file.test(p.text) && staff.test(p.text) && !excluded.test(p.text))
  if (files.length !== 1) return
  const intervening = group.slice(group.indexOf(files[0]) + 1, index)
  if (!intervening.some((p) => /\b(?:a|another|separate) (?:file|record)\b/i.test(p.text)))
    return [line, files[0]]
}

export function cameRetention(
  { document, lines, index = passageIndex(lines), normalized = normalizationProtocol() },
  basis,
  regulations,
) {
  if (!["EASA", "DEMAR"].includes(regulations.regime) || regulations.subject !== "CAME") return []
  const term = "personnelRetention",
    rule = "K13"
  const spec = basis.find((s) => s.id === term)
  if (!spec) return []
  const tasks = []
  for (const [section, group] of index.bySection) {
    for (const [i, line] of group.entries()) {
      const comparison = {
        ...line,
        text: line.text.replace(
          /^(Personal(?:aufzeichnungen|akten|unterlagen)(?: aller Funktionen| des Prüfpersonals)?) mit (?:Qualifikation|Erfahrung|Schulungen|Berechtigungskopien)(?:(?:, | und )(?:Qualifikation|Erfahrung|Schulungen|Berechtigungskopien))*(?= werden )/i,
          "$1",
        ),
      }
      const sources = recordSources(comparison, group, i)
      if (sources) sources[0] = line
      if (!sources) continue
      const amounts = normalized.durations(line)
      if (!amounts.length) continue
      const [amount] = amounts
      const tail = line.text.slice(amount.before.length + amount.raw.length).trimStart()
      if (!leaving.test(tail)) continue
      const linked =
        !/[.?!]\s+|\b(?:unless|other than|excluding|approximately|normally|usually|may|should|only if|might|could|sometimes|up to)\b/i.test(
          line.text,
        )
      const status =
        amounts.length === 1 && linked ? compareRetention(comparison, spec, amount, tail, leaving) : "open"
      const reason =
        spec.provision +
        " · " +
        {
          finding: "Die angegebene Frist ab Ausscheiden unterschreitet die Vorgabe.",
          clear: "Die angegebene Frist ab Ausscheiden entspricht der Vorgabe.",
          open: "Dauer oder Fristbeginn bleiben offen.",
        }[status] +
        (status === "open"
          ? ""
          : " Angegeben sind " + amount.raw + ", vorgeschrieben sind " + spec.months + " Monate.")
      tasks.push({
        id: [document.id, rule, term, line.id].join("/"),
        rule,
        term,
        section,
        verdict: status,
        assessment: { rule, status, reason, sources },
      })
    }
  }
  return tasks
}
