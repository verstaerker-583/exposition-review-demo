import { evidenceTask } from "./evidence-tasks.js"
import { compareRetention, transferApplies } from "./retention.js"
import { obsoleteChart } from "./management.js"

export const TRANSFER_RETENTION = {
  K29: {
    version: 1,
    mode: "local",
    aspect: "limits",
    name: "Kopien bei Übertragung der Führung",
    question:
      "Bewahrt die bisherige Organisation die vorgeschriebenen Kopien ab der Übertragung für die vorgesehene Dauer auf?",
    explanation:
      "Fristbeginn, bisherige Verantwortung und Umfang der Kopien je Aussage prüfen. Vertragsende, Betriebseinstellung und Fristen des Empfängers getrennt behandeln.",
  },
}
const from = /^(?:ab|nach) (?:der )?Übertragung(?: auf)?$|^(?:from|after) (?:the )?transfer$/i
function evaluate(text, spec, normalized, reference) {
  if (!transferApplies(text, spec)) return
  const values = normalized.durations({ text })
  if (values.length !== 1) return
  const [value] = values
  const subject = value.before.trim()
  const action =
    /(?:archiviert|bewahrt) die (?:abgebende|bisherige) (?:CAMO|Organisation) (?:die )?Kopien nach (.+)$/i.exec(
      subject,
    ) ??
    /the (?:former|previous|transferring) (?:CAMO|organisation) (?:keeps|retains) copies under (.+) for$/i.exec(
      subject,
    )
  if (!action || action[1].replace(" to ", " bis ") !== reference) return
  const trigger = text.slice(value.before.length + value.raw.length).trim()
  return { status: compareRetention({ text }, spec, value, trigger, from), amount: value.raw }
}
export function transferRetention({ document, lines, normalized }, basis, regulations) {
  const term = "transferRetention",
    rule = "K29"
  const spec = basis.find((s) => s.id === term)
  const reference = regulations.requirements[term]?.text.match(
    /(?:DEMAR )?CAMO\.A\.\d+\([a-z]\)\(\d+\) bis \(\d+\)/,
  )?.[0]
  if (!spec || !reference) return []
  const entries = []
  for (const line of lines) {
    if (
      line.context ||
      obsoleteChart(line.title) ||
      /:note\d+$/.test(line.id) ||
      !/Kopien|copies/i.test(line.text)
    )
      continue
    for (const sentence of line.text.split(/\.\s+|\.$/)) {
      const result = evaluate(sentence, spec, normalized, reference)
      if (result) entries.push({ line, ...result })
    }
  }
  if (!entries.length) return []
  const short = entries.find((e) => e.status === "finding")
  const status = short ? "finding" : entries.every((e) => e.status === "clear") ? "clear" : "open"
  const sources = [...new Set([...(short ? [short.line] : []), ...entries.map((e) => e.line)])]
  const reason =
    spec.provision +
    " · Kopien ab Übertragung für " +
    spec.months +
    " Monate. " +
    (short
      ? "Die angegebene Frist ist kürzer (" + short.amount + ")."
      : status === "clear"
        ? "Die angegebene Frist stimmt überein."
        : "Dauer oder Fristbeginn bleiben offen.")
  return [evidenceTask(document.id, term, { rule, status, reason, sources })]
}
