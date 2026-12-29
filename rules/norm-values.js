import { count, durations } from "./normalize.js"
import { mappingClause, provisionsFor, resolveMapping } from "./shared.js"

// Keep separate paragraphs for provisions that specify several different obligations.
function paragraphs(node) {
  if (typeof node === "string") return [node]
  if (Array.isArray(node)) return paragraphs(node[1])
  return node.text ? [node.text] : node.content.flatMap(paragraphs)
}

export function normTexts(basis, id, use = "statement") {
  const anchors = provisionsFor(basis, id, use)
  if (!anchors.length) throw Error("Normbezug fehlt: " + id)
  return anchors.map((anchor) => normLines(basis, anchor))
}

function normLines(basis, anchor) {
  const target = resolveMapping(basis, anchor)?.target
  if (!target) throw Error("Normbezug fehlt: " + anchor.section)
  return paragraphs(target)
}

// A projection is private to this loaded basis. Never rewrite a source or a quotation.
const resolvers = new WeakMap()
export function useNormResolver(basis, resolve) {
  resolvers.set(basis, resolve)
}

export function normMatch(basis, anchor, text, pattern) {
  const match = (input) => [...input.matchAll(pattern)]
  const hits = match(text)
  if (hits.length || !resolvers.has(basis)) return hits
  const { document, section, path } = anchor
  const source = basis.documents.find((d) => d.id === document)?.source
  const question = { source, document, section, path, text, pattern: pattern.source }
  const projection = resolvers.get(basis)(question)
  return projection ? match(projection) : []
}

// Parallel references may supply one shared value only when they agree.
function single(id, values) {
  if (new Set(values).size !== 1 || !values[0]) throw Error("Sollwert nicht eindeutig: " + id)
  return values[0]
}

export function normValue(basis, id, pattern, use = "statement", { document, point, child, convert } = {}) {
  const anchors = provisionsFor(basis, id, use).filter(
    (anchor) => (!document || anchor.document === document) && (!point || anchor.path?.at(-1) === point),
  )
  const parallel = [
    "arcExtensionLimit",
    "arcInitialValidity",
    "extensionStart",
    "reviewAdvance",
    "arcCopyDeadline",
    "reviewIncomplete",
    "occurrenceFollowUp",
  ]
  if (anchors.length > 1 && !parallel.includes(id)) throw Error("Normbezug nicht eindeutig: " + id)
  return single(
    id,
    anchors.map((mapping) => {
      const anchor = child ? { ...mapping, path: [...mapping.path, child] } : mapping
      const matches = normMatch(basis, anchor, normLines(basis, anchor).join(" "), pattern)
      if (matches.length !== 1) throw Error("Sollwert nicht eindeutig: " + id)
      return convert ? convert(matches[0][1]) : matches[0][1]
    }),
  )
}

const starts = {
  reviewStaffRetention: [/nachdem die betreffende Person die Organisation verlassen hat/, "Ausscheiden"],
  maintenanceRetention: [/für den Betrieb freigegeben hat/, "Freigabe"],
  transferRetention: [/übertragen wurde/, "Übertragung"],
  issuerRetention: [/ausgestellt bzw\. erteilt wurde/, "Ausstellung oder Erteilung"],
  permitRetention: [/(?<=an dem die Fluggenehmigung )erteilt wurde(?=,)/, "Erteilung"],
  personnelRetention: [/nachdem die Person die Organisation verlassen hat/, "Ausscheiden"],
}
const context = {
  transferRetention: /nachdem die (?:Führung|Verantwortung) /,
  issuerRetention: /Unterscheidet sich die Organisation/,
  permitRetention: /Kopie jeder erteilten Fluggenehmigung/,
}

export function retentionValue(basis, id) {
  const anchors = provisionsFor(basis, id, "statement")
  const hits = normTexts(basis, id)
    .flatMap((lines, i) => lines.map((line) => ({ line, anchor: anchors[i] })))
    .filter(({ line }) => !context[id] || context[id].test(line))
    .flatMap(({ line, anchor }) =>
      durations(line).map((d) => ({
        ...d,
        start:
          starts[id] &&
          normMatch(
            basis,
            anchor,
            id === "permitRetention" ? line.slice(d.before.length + d.raw.length).trim() : line,
            new RegExp(starts[id][0], "gu"),
          ).length === 1
            ? starts[id][1]
            : undefined,
        minimum: /mindestens(?: für die Dauer von)?\s*$/i.test(d.before),
      })),
    )
  if (hits.length !== 1 || hits[0].conflict) throw Error("Frist prüfen: " + id)
  const [hit] = hits
  if (basis.requirements[id].requires.includes("retentionStart") && !hit.start)
    throw Error("Fristbeginn prüfen: " + id)
  return hit
}

export function validityYears(basis) {
  const pattern =
    basis.regime === "DEMAR"
      ? /Gültigkeitsdauer von (\p{L}+|\d+) Jahre?/gu
      : /Geltungsdauer von (\p{L}+|\d+) Jahre?/gu
  return normValue(basis, "arcInitialValidity", pattern, "statement", { convert: count })
}

export function arcValues(basis) {
  const repetitions = normValue(
    basis,
    "arcExtensionLimit",
    /höchstens (\p{L}+|\d+)-?(?:mal) hintereinander/gu,
  )
  const years = normValue(
    basis,
    "arcExtensionLimit",
    /um jeweils (\p{L}+|\d+) (?:weiteres? )?Jahre? verlängert/gu,
  )
  const days = single("extensionStart", [
    normValue(basis, "extensionStart", /innerhalb von (\d+) Tagen (?:vor dem Ablaufdatum)/gu),
    normValue(basis, "extensionStart", /mehr als (\d+) Tage (?:vor Ablauf)/gu),
  ])
  const values = { repetitions, years, days }
  if (basis.subject === "CAME") values.validity = validityYears(basis)
  if (basis.subject === "CAE") {
    values.advance = mappedValue(basis, "reviewAdvance", "advance")
    values.copy = mappedValue(basis, "arcCopyDeadline", "copy")
  }
  if (Object.values(values).some((v) => !count(v))) throw Error("ARC-Grenzwerte prüfen")
  return values
}

// Keep the classification criteria together, including exceptions and alternative thresholds.
export function aircraftScopeValue(basis, id, key) {
  if (key === "carrierLaw")
    return normValue(
      basis,
      id,
      /Verordnung \(EG\) Nr\. (\d+\/\d+) zugelassenen Luftfahrtunternehmens/gu,
      "statement",
      { document: "Part-CAO" },
    )
  if (key === "turbopropMass")
    return normValue(
      basis,
      id,
      /Startmasse von (\d[\d ]*) kg oder darunter, die mit mehreren Turboprop-Triebwerken/gu,
      "statement",
      { point: "(7)" },
    )
  const ref = { complexAircraft: "Artikel 2(u)", mlScope: "Artikel 3(2)" }[key]
  const anchors = provisionsFor(basis, id, "statement").filter((m) => mappingClause(m) === ref)
  if (anchors.length !== 1) throw Error("Normbezug nicht eindeutig: " + id + "/" + key)
  return normLines(basis, anchors[0]).join(" ")
}

const patterns = {
  personalHours: /melden Ereignisse innerhalb von (\d+) Stunden/gu,
  legacyDate: /Verordnung zur Prüfung von Luftfahrtgerät vom (\d+\. \p{L}+ \d{4})/gu,
  legacyEdition: /in der am (\d+\. \p{L}+ \d{4}) geltenden Fassung/gu,
  recognitionEffects: /zuständigen Stelle als (eine [^.]+?) anerkannt werden/gu,
  approvalLaw: /Verordnung \(EU\) (\d+\/\d+)/gu,
  repairLaw: /geringfügigen Änderungen und Reparaturen im Sinne der Verordnung \(EU\) Nr\. (\d+\/\d+)/gu,
  preliminaryDays: /binnen (\p{L}+|\d+) Tagen ab dem Tag der Mitteilung/gu,
  finalMonths: /innerhalb von höchstens (\p{L}+|\d+) Monaten ab dem Tag der Meldung/gu,
  advance: /bis zu (\d+) Tage vor dem Ablaufdatum/gu,
  copy: /innerhalb von (\p{L}+|\d+) Tagen nach Ausstellung oder Verlängerung/gu,
  planners:
    /bei der (nur eine Person|höchstens (?:\d+|\p{L}+) Personen) sowohl für die Planung als auch für die Ausführung aller Instandhaltungsaufgaben/gu,
  powerOperator: /Kolbentriebwerken mit einer Ausgangsleistung von (unter|höchstens) \d+ PS/gu,
  noticeStart: /Tagen ab dem Tag, an dem die Änderungen (vorgenommen|genehmigt) wurden/gu,
  notification:
    /Eintragungsmitgliedstaats (so bald wie möglich|zum frühestmöglichen Zeitpunkt|unverzüglich) davon in Kenntnis setzen/gu,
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
  emptyKg: /Leermasse über (\d+) Kilogramm/gu,
  takeoffKg: /Startmasse über (\d+) Kilogramm/gu,
  kg: /über (\d+) Kilogramm/gu,
}

const qualificationPoints = {
  gliderExperience: "(1)",
  otherExperience: "(1)",
  gliderExtra: "(2)",
  otherExtra: "(2)",
}

function qualification(basis, id, key) {
  const pattern = key.startsWith("glider")
    ? /mindestens (\p{L}+|\d+) Jahr(?:en?)?(?: Erfahrung in der Aufrechterhaltung der Lufttüchtigkeit)? bei Segelflugzeugen und Ballonen/gu
    : /mindestens (\p{L}+|\d+) Jahr(?:en?)? bei allen anderen Luftfahrzeugen/gu
  const raw = normValue(basis, id, pattern, "statement", { point: "a)", child: qualificationPoints[key] })
  return experienceDuration(raw, id)
}

function experience(basis, id, extra) {
  const point = (extra ? "b" : "a") + (basis.regime === "DEMAR" ? "" : ")")
  const raw = normValue(
    basis,
    id,
    /(\p{L}+|\d+) Jahre? Erfahrung in der Aufrechterhaltung der Lufttüchtigkeit/gu,
    "statement",
    { point, child: extra ? undefined : "1" },
  )
  return experienceDuration(raw, id, extra)
}

function experienceDuration(raw, id, extra = false) {
  const years = count(raw)
  if (!years) throw Error("Ungültige Erfahrungsdauer: " + id)
  if (!extra) return years === 1 ? "ein Jahr" : raw + " Jahre"
  if (years === 1) return "Ein zusätzliches Jahr dieser Erfahrung kann"
  return raw[0].toUpperCase() + raw.slice(1) + " zusätzliche Jahre dieser Erfahrung können"
}

export function mappedValue(basis, id, key) {
  if (Object.hasOwn(qualificationPoints, key)) return qualification(basis, id, key)
  if (key === "applicableLaws") {
    const [anchor] = provisionsFor(basis, id, "statement")
    const [, ...acts] = normTexts(basis, id)[0]
    const numbers = acts.map((text) => {
      const refs = normMatch(basis, anchor, text, /^die Verordnung \(EU\) (?:Nr\. )?(\d+\/\d+)/giu)
      return single(
        id,
        refs.map((m) => m[1]),
      )
    })
    if (!numbers.length) throw Error("Normbezug fehlt: " + id)
    return new Intl.ListFormat("de").format(numbers)
  }
  if (key === "reviewExperience" || key === "additionalExperience")
    return experience(basis, id, key === "additionalExperience")
  if (key === "ampReviewInterval")
    return normValue(basis, id, /muss (mindestens [^.]+?) auf seine Wirksamkeit hin/gu, "statement", {
      document: "Part-ML",
      point: "(9)",
    })
  const pattern = patterns[key]
  if (!pattern) throw Error("Unbekannter Sollwert: " + key)
  if (key === "notification")
    return normValue(basis, id, pattern, "statement", {
      convert: (timing) => (timing === "zum frühestmöglichen Zeitpunkt" ? "so bald wie möglich" : timing),
    })
  const raw = normValue(basis, id, pattern, id === "aircraftType" ? "evidence" : "statement")
  if (key === "noticeStart") return raw === "vorgenommen" ? "Durchführung" : "Genehmigung"
  if (key === "defectTiming") return raw + "e"
  if (key === "planners" && raw === "nur eine Person") return "einer einzigen Person"
  return raw
}
