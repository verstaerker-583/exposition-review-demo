const NUMBER_WORDS = {
  ein: 1,
  eine: 1,
  einem: 1,
  einen: 1,
  einer: 1,
  zwei: 2,
  drei: 3,
  vier: 4,
  fünf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  elf: 11,
  zwölf: 12,
}
const UNIT_SCALES = {
  jahr: ["month", 12],
  monat: ["month", 1],
  woche: ["minute", 10080],
  tag: ["minute", 1440],
  stunde: ["minute", 60],
  minute: ["minute", 1],
  t: ["g", 1000000],
  "°c": ["°C", 1],
  kg: ["g", 1000],
  g: ["g", 1],
  mm: ["mm", 1],
  cm: ["mm", 10],
  m: ["mm", 1000],
  km: ["mm", 1000000],
  bar: ["bar", 1],
  "%": ["%", 1],
}
// Integer thousandths of the base unit. Calendar months have no fixed day count.
export function quantity(number, unit) {
  const key = unit
    .toLowerCase()
    .replace(/^(jahr|monat|tag)e[n]?$/u, "$1")
    .replace(/^(stunde|woche|minute|meter)n?$/u, "$1")
    .replace(/^meter$/u, "m")
  const scale = UNIT_SCALES[key]
  if (!Array.isArray(scale)) return
  const word = NUMBER_WORDS[number.toLowerCase()]
  if (
    !Number.isInteger(word) &&
    !/^(?:\d+|\d{1,3}(?:\.\d{3})+|\d{1,3}(?:\s\d{3})+)(?:,\d{1,3})?$/u.test(number)
  )
    return
  const [whole, fraction = ""] = number.replace(/[.\s]/gu, "").split(",")
  const value = (Number.isInteger(word) ? word * 1000 : Number(whole + fraction.padEnd(3, "0"))) * scale[1]
  if (Number.isSafeInteger(value)) return { dimension: scale[0], value }
}

// These expressions are equivalent only immediately before a measured quantity.
const RELATIONS = {
  "≤": ["bis einschließlich", "bis zu", "bis", "höchstens", "maximal", "nicht mehr als", "≤", "<="],
  "≥": ["mindestens", "minimal", "nicht weniger als", "ab", "≥", ">="],
  "<": ["unter", "weniger als", "kleiner als", "<"],
  ">": ["über", "mehr als", "größer als", ">"],
}
const operators = Object.keys(RELATIONS)
const NUMBER =
  /(?:\d{1,3}(?:[.\s]\d{3})+|\d+)(?:,\d{1,3})?|ein(?:e[mnr]?)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf/u
const UNIT =
  /jahr(?:en|e)?|monat(?:en|e)?|tag(?:en|e)?|stunden?|wochen?|minuten?|metern?|kg|g|t|mm|cm|km|m|bar|°C|%/u
const PREFIX = Object.values(RELATIONS)
  .map((words) => "(" + words.join("|").replaceAll(" ", "\\s+") + ")")
  .join("|")
const PATTERN = new RegExp(
  "(?<![\\p{L}\\d.,+−-])(?:(?:" +
    PREFIX +
    ")\\s*)?(" +
    NUMBER.source +
    ")\\s*(" +
    UNIT.source +
    ")(?![\\p{L}\\d²³/])",
  "giu",
)

function scan({ text, id, location }) {
  const amounts = [],
    limits = []
  for (const m of text.matchAll(PATTERN)) {
    const [number, unit] = m.slice(-2)
    if (!/^\d/u.test(number) && !/\s/u.test(m[0].at(-unit.length - 1))) continue
    const q = quantity(number, unit)
    if (!q) continue
    const offset = m[0].lastIndexOf(number)
    const amount = { ...q, number, unit, raw: m[0].slice(offset), index: m.index + offset }
    amounts.push(amount)
    const i = operators.findIndex((_, j) => m[j + 1] !== undefined)
    if (i < 0) continue
    const wording = m[i + 1]
    if (/(?:nicht|etwa|circa|ungefähr|rund)\s+$/iu.test(text.slice(0, m.index))) continue
    limits.push({ ...amount, operator: operators[i], wording, raw: m[0], index: m.index })
  }
  return { id, location, amounts, limits }
}

// Cache per source object, never on a document, exported plan or model payload.
export function normalizationProtocol() {
  const records = new WeakMap()
  return function normalized(source) {
    if (!records.has(source)) records.set(source, scan(source))
    return records.get(source)
  }
}
