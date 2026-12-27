import { consensus, evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const RECORD_CLOSURE = {
  K28: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Aktenübergabe bei Tätigkeitsende",
    question:
      "Ist die Übergabe sämtlicher aufbewahrter Aufzeichnungen bei Tätigkeitsende an die vorgeschriebene Stelle geregelt?",
    explanation:
      "Betriebseinstellung von einzelnen Vertragsenden und Wechseln der führenden Organisation unterscheiden. Abweichende behördliche Anordnungen gesondert beachten.",
  },
}

const german =
  /^(?:Bei Betriebseinstellung|Bei Einstellung des Betriebs|Bei Tätigkeitsende) übergibt (?:die CAMO|die Organisation|das Archivteam|die technische Leitung|das Büro|er|sie) (?:alle|sämtliche) aufbewahrten Aufzeichnungen (.+)$/i
const english =
  /^(?:On closure|When operations cease|When the organisation closes) (?:the (?:CAMO|operator|organisation|records office|maintenance planner) transfers|transfer) (?:all )?retained (?:records|files) (.+)$/i
function destination(text, military) {
  const match = german.exec(text) ?? english.exec(text)
  if (!match) {
    if (
      !military &&
      /^In the unlikely case that .+ goes out of business and .+ the aircraft records shall be handed over to the aircraft owner$/i.test(
        text,
      )
    )
      return "open"
    return
  }
  const [target, exception, ...rest] = match[1].split(", ")
  if (rest.length) return "open"
  if (military) {
    if (
      !/^(?:sofern das LufABw nichts anderes festlegt|unless otherwise directed by the LufABw)$/i.test(
        exception,
      )
    )
      return "open"
    if (
      /^(?:der betreibenden Organisation des Luftfahrzeugs|to the operating organisation of the aircraft)$/i.test(
        target,
      )
    )
      return "clear"
  } else {
    if (exception) return "open"
    if (/^(?:der Eigentümerin|dem Eigentümer des Luftfahrzeugs|to the (?:aircraft )?owner)$/i.test(target))
      return "clear"
  }
  if (
    /^(?:ausschließlich (?:dem Versicherer|der Werft|dem Archivdienst)|only to the (?:insurer|workshop|archive service))$/i.test(
      target,
    )
  )
    return "finding"
  return "open"
}

export function recordClosure({ document, lines }, regulations) {
  const term = "recordClosure",
    rule = "K28",
    req = regulations.requirements[term]
  if (!req?.when.includes("bei Tätigkeitsende")) return []
  const military = regulations.regime === "DEMAR"
  if (
    !(
      military
        ? /der betreibenden Organisation des Luftfahrzeugs übergeben, sofern das LufABw nichts anderes festlegt/
        : /dem Eigentümer des Luftfahrzeugs übergeben/
    ).test(req.text)
  )
    return []
  const facts = []
  for (const line of lines) {
    if (line.context || obsoleteChart(line.title) || /:note\d+$/.test(line.id)) continue
    for (const sentence of line.text.split(/\.\s+|\.$/)) {
      const status = destination(sentence, military)
      if (status) facts.push({ line, status })
    }
  }
  if (!facts.length) return []
  const status = consensus(facts)
  const sources = [...new Set(facts.map((f) => f.line))]
  const reason =
    req.text +
    " " +
    {
      clear: "Das Verfahren benennt den vorgeschriebenen Empfänger.",
      finding: "Das Verfahren benennt ausschließlich einen anderen Empfänger.",
      open: "Empfänger oder Ausnahmen sind nicht eindeutig belegt.",
    }[status]
  return [evidenceTask(document.id, term, { rule, status, reason, sources })]
}
