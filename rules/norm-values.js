import { count, durations } from "./normalize.js"
import { provisionsFor, resolveMapping } from "./shared.js"

// Keep separate paragraphs for provisions that specify several different obligations.
function paragraphs(node) {
  if (typeof node === "string") return [node]
  if (Array.isArray(node)) return paragraphs(node[1])
  return node.text ? [node.text] : node.content.flatMap(paragraphs)
}

function normTexts(basis, id, use = "statement") {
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
      if (matches.length !== (id === "extensionStart" ? 2 : 1)) throw Error("Sollwert nicht eindeutig: " + id)
      return single(
        id,
        matches.map((m) => m[1]),
      )
    }),
  )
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
    .flatMap((line) => durations(line).map((d) => ({ ...d, minimum: /mindestens\s*$/i.test(d.before) })))
  if (hits.length !== 1 || hits[0].conflict) throw Error("Frist prüfen: " + id)
  return hits[0]
}

export function arcValues(basis) {
  const repetitions = normValue(basis, "arcExtensionLimit", /höchstens (\p{L}+|\d+)-?mal hintereinander/gu)
  const years = normValue(
    basis,
    "arcExtensionLimit",
    /um jeweils (\p{L}+|\d+) (?:weiteres? )?Jahre? verlängert/gu,
  )
  const days = normValue(basis, "extensionStart", /(?:innerhalb von|mehr als) (\d+) Tagen? vor/gu)
  const values = { repetitions, years, days }
  if (basis.subject === "CAME")
    values.validity = normValue(basis, "arcExtensionLimit", /Geltungsdauer von (\p{L}+|\d+) Jahre?/gu)
  if (basis.subject === "CAE") {
    values.advance = normValue(basis, "reviewAdvance", /bis zu (\d+) Tage vor/gu)
    values.copy = normValue(basis, "arcCopyDeadline", /innerhalb von (\p{L}+|\d+) Tagen nach/gu)
  }
  if (Object.values(values).some((v) => !count(v))) throw Error("ARC-Grenzwerte prüfen")
  return values
}

const patterns = {
  airplane: /Flugzeuge .*?mehr als ([\d ]+) kg/gu,
  helicopter: /Hubschrauber,? .*?mehr als ([\d ]+) kg/gu,
  occupants: /mehr als (\w+) Insassen/gu,
  engines: /Hubschraubern mit mehr als (\w+) Kolbentriebwerk/gu,
  power: /Kolbentriebwerken mit einer Ausgangsleistung von unter (\d+) PS/gu,
  notice: /innerhalb von (\w+) Tagen ab dem Tag, an dem die Änderungen vorgenommen wurden/gu,
  form: /EASA-Formblatt (\d+[a-z]?)/gu,
  mass: /Startmasse von mehr als ([\d ]+) kg/gu,
  licence: /Nr\. (\d+\/\d+) zugelassenen Luftfahrtunternehmen/gu,
  months: /alle (\p{L}+|\d+) Monate/gu,
  kg: /über (\d+) Kilogramm/gu,
}

export function mappedValue(basis, id, key) {
  const pattern = patterns[key]
  if (!pattern) throw Error("Unbekannter Sollwert: " + key)
  return normValue(basis, id, pattern, id === "aircraftType" ? "evidence" : "statement")
}
