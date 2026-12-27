import { count, durations } from "./normalize.js"
import { provisionsFor, resolveMapping } from "./shared.js"

// Keep separate paragraphs for provisions that specify several different obligations.
function paragraphs(node) {
  if (typeof node === "string") return [node]
  if (Array.isArray(node)) return paragraphs(node[1])
  return node.text ? [node.text] : node.content.flatMap(paragraphs)
}

export function normTexts(basis, id, use = "statement") {
  const anchors = provisionsFor(basis, id, use)
  if (!anchors.length) throw Error("Normbezug fehlt: " + id)
  return anchors.map((m) => {
    const target = resolveMapping(basis, m)?.target
    if (!target) throw Error("Normbezug fehlt: " + id)
    return paragraphs(target)
  })
}

// Parallel references may supply one shared value only when they agree.
function single(id, values) {
  if (new Set(values).size !== 1 || !values[0]) throw Error("Sollwert nicht eindeutig: " + id)
  return values[0]
}

function normValue(basis, id, pattern, use) {
  const texts = normTexts(basis, id, use)
  if (texts.length > 1 && !["arcExtensionLimit", "extensionStart"].includes(id))
    throw Error("Normbezug nicht eindeutig: " + id)
  return single(
    id,
    texts.map((lines) => {
      const matches = [...lines.join(" ").matchAll(pattern)]
      if (matches.length !== 1) throw Error("Sollwert nicht eindeutig: " + id)
      return single(
        id,
        matches.map((m) => m[1]),
      )
    }),
  )
}

const starts = {
  maintenanceRetention: [/für den Betrieb freigegeben hat/, "Freigabe"],
  transferRetention: [/übertragen wurde/, "Übertragung"],
  issuerRetention: [/ausgestellt bzw\. erteilt wurde/, "Ausstellung oder Erteilung"],
  permitRetention: [/Fluggenehmigung erteilt wurde/, "Erteilung"],
  personnelRetention: [/nachdem die Person die Organisation verlassen hat/, "Ausscheiden"],
}
const context = {
  transferRetention: /übertragen wurde/,
  issuerRetention: /Unterscheidet sich die Organisation/,
  permitRetention: /Kopie jeder erteilten Fluggenehmigung/,
}

export function retentionValue(basis, id) {
  const hits = normTexts(basis, id)
    .flat()
    .filter((line) => !context[id] || context[id].test(line))
    .flatMap((line) =>
      durations(line).map((d) => ({
        ...d,
        start: starts[id]?.[0].test(line) ? starts[id][1] : undefined,
        minimum: /mindestens\s*$/i.test(d.before),
      })),
    )
  if (hits.length !== 1 || hits[0].conflict) throw Error("Frist prüfen: " + id)
  const [hit] = hits
  if (basis.requirements[id].requires.includes("retentionStart") && !hit.start)
    throw Error("Fristbeginn prüfen: " + id)
  return hit
}

export function arcValues(basis) {
  const repetitions = normValue(basis, "arcExtensionLimit", /höchstens (\p{L}+|\d+)-?mal hintereinander/gu)
  const years = normValue(
    basis,
    "arcExtensionLimit",
    /um jeweils (\p{L}+|\d+) (?:weiteres? )?Jahre? verlängert/gu,
  )
  const days = single("extensionStart", [
    normValue(basis, "extensionStart", /innerhalb von (\d+) Tagen vor dem Ablaufdatum/gu),
    normValue(basis, "extensionStart", /mehr als (\d+) Tage vor Ablauf/gu),
  ])
  const values = { repetitions, years, days }
  if (basis.subject === "CAME")
    values.validity = normValue(basis, "arcExtensionLimit", /Geltungsdauer von (\p{L}+|\d+) Jahre?/gu)
  if (basis.subject === "CAE") {
    values.advance = normValue(basis, "reviewAdvance", /bis zu (\d+) Tage vor dem Ablaufdatum/gu)
    values.copy = normValue(
      basis,
      "arcCopyDeadline",
      /innerhalb von (\p{L}+|\d+) Tagen nach Ausstellung oder Verlängerung/gu,
    )
  }
  if (Object.values(values).some((v) => !count(v))) throw Error("ARC-Grenzwerte prüfen")
  return values
}

const patterns = {
  planners:
    /bei der (nur eine Person|höchstens (?:\d+|\p{L}+) Personen) sowohl für die Planung als auch für die Ausführung aller Instandhaltungsaufgaben/gu,
  powerOperator: /Kolbentriebwerken mit einer Ausgangsleistung von (unter|höchstens) \d+ PS/gu,
  noticeStart: /Tagen ab dem Tag, an dem die Änderungen (vorgenommen|genehmigt) wurden/gu,
  notification: /Eintragungsmitgliedstaats (so bald wie möglich|unverzüglich) davon in Kenntnis setzen/gu,
  defectTiming: /Prüfanweisungen (unverzüglich|umgehend) zu melden/gu,
  firstFlight: /Nachprüfung ((?:vor|nach) dem ersten Flug)/gu,
  airplane: /Flugzeuge .*?mehr als ([\d ]+) kg/gu,
  helicopter: /Hubschrauber,? .*?mehr als ([\d ]+) kg/gu,
  occupants: /mehr als (\w+) Insassen/gu,
  engines: /Hubschraubern mit mehr als (\w+) Kolbentriebwerk/gu,
  power: /Kolbentriebwerken mit einer Ausgangsleistung von (?:unter|höchstens) (\d+) PS/gu,
  notice: /innerhalb von (\w+) Tagen ab dem Tag, an dem die Änderungen (?:vorgenommen|genehmigt) wurden/gu,
  form: /EASA-Formblatt (\d+[a-z]?)/gu,
  mass: /Startmasse von mehr als ([\d ]+) kg/gu,
  licence: /Nr\. (\d+\/\d+) zugelassenen Luftfahrtunternehmen/gu,
  months: /alle (\p{L}+|\d+) Monate/gu,
  kg: /über (\d+) Kilogramm/gu,
}

export function mappedValue(basis, id, key) {
  const pattern = patterns[key]
  if (!pattern) throw Error("Unbekannter Sollwert: " + key)
  const raw = normValue(basis, id, pattern, id === "aircraftType" ? "evidence" : "statement")
  if (key === "noticeStart") return raw === "vorgenommen" ? "Durchführung" : "Genehmigung"
  if (key === "defectTiming") return raw + "e"
  if (key === "planners" && raw === "nur eine Person") return "einer einzigen Person"
  return raw
}
