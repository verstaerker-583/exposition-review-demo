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
export function count(text) {
  return /^\d+$/.test(text) ? Number(text) : NUMBER_WORDS[text.toLowerCase()]
}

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

const units = { day: "Tag", hour: "Stunde", week: "Woche", month: "Monat", year: "Jahr", minute: "Minute" }
const numbers = "zero one two three four five six seven eight nine ten eleven twelve".split(" ")
function timeNumber(raw) {
  const i = numbers.indexOf(raw.toLowerCase())
  return i < 0 ? raw : String(i)
}
function timeUnit(raw) {
  return units[raw.toLowerCase().replace(/s$/, "")] ?? raw
}

// Retention also needs the trigger context and conflicting parenthetical figures.
export function durations(text) {
  const hits = []
  for (const m of text.matchAll(
    /(?<![\p{L}\d.,-])(\d+|\p{L}+)(?:\s*\((\d+)\))?\s*(Jahr(?:e[n]?)?|Monat(?:e[n]?)?|years?|months?)\b/giu,
  )) {
    const unit = timeUnit(m[3])
    const q = quantity(timeNumber(m[1]), unit)
    if (q)
      hits.push({
        months: q.value / 1000,
        before: text.slice(0, m.index),
        raw: m[0],
        conflict: m[2] !== undefined && quantity(m[2], unit)?.value !== q.value,
      })
  }
  return hits
}

const periodNumbers = new Map()
for (const words of [
  "dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn zwanzig",
  "thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty",
])
  words.split(" ").forEach((word, i) => periodNumbers.set(word, i + 13))

function periodCount(word) {
  const key = word.toLowerCase()
  if (/^halb(?:e[mnrs]?)?$/.test(key)) return 0.5
  if (key === "anderthalb" || key === "eineinhalb") return 1.5
  const parts = key.split("und")
  const tens = [
    "zwanzig",
    "dreißig",
    "vierzig",
    "fünfzig",
    "sechzig",
    "siebzig",
    "achtzig",
    "neunzig",
  ].indexOf(parts.at(-1))
  if (tens >= 0) {
    const ones = parts.length === 1 ? 0 : count(parts[0])
    if (parts.length <= 2 && ones >= 0 && ones < 10) return (tens + 2) * 10 + ones
    return
  }
  return periodNumbers.get(key) ?? count(timeNumber(key))
}

// Written calendar terms and compounds, e.g. "halbjährig" or "two-year".
const calendarPeriod =
  /(?<![\p{L}\d.,-])(\d+|\p{L}+?)(?:[- ](?:volle[nr]? )?)?(jährig\w*|monatig\w*|Jahre?n?|Monate?n?|Quartale?n?|years?|months?)\b/giu
// Keep the richer duration (including any conflicting figures) where the two scans overlap.
export function timePeriods(entry) {
  const values = [...entry.durations]
  for (const { dimension, value, raw, index } of entry.quantities.amounts) {
    if (dimension !== "minute" && dimension !== "month") continue
    if (values.some((d) => d.before.length === index)) continue
    const unit = dimension === "minute" ? { days: value / (1000 * 60 * 24) } : { months: value / 1000 }
    values.push({ before: entry.source.text.slice(0, index), raw, ...unit })
  }
  const { text } = entry.source
  for (const match of text.matchAll(calendarPeriod)) {
    if (values.some((d) => d.before.length === match.index)) continue
    const n = periodCount(match[1])
    if (!n) continue
    const factor = /^(?:j|y)/i.test(match[2]) ? 12 : /^quartal/i.test(match[2]) ? 3 : 1
    values.push({ before: text.slice(0, match.index), raw: match[0], months: n * factor })
  }
  return values
}

// Day counts can prove an inequality, never a calendar anniversary without dates.
export function compareMonths(period, months) {
  if (period.months !== undefined) return Math.sign(period.months - months)
  if (months % 12) return
  const years = months / 12
  if (period.days < 365 * years) return -1
  if (period.days > 365 * years + Math.ceil(years / 4)) return 1
}

function bilingualScan(source) {
  const record = scan(source)
  for (const m of source.text.matchAll(
    /(?<![\p{L}\d.,-])(\d+|[a-z]+)\s+((?:day|hour|week|month|year|minute)s?)\b/giu,
  )) {
    const number = timeNumber(m[1])
    if (!/^\d+$/.test(number)) continue
    const amount = quantity(number, timeUnit(m[2]))
    if (amount) record.amounts.push({ ...amount, number: m[1], unit: m[2], raw: m[0], index: m.index })
  }
  record.amounts.sort((a, b) => a.index - b.index)
  return record
}

// Cache per source object, never on a document, exported plan or model payload.
export function normalizationProtocol(lines = [], { englishTime = false } = {}) {
  const records = new WeakMap()
  const periods = new WeakMap()
  const parse = englishTime ? bilingualScan : scan
  const normalized = (source) => records.getOrInsertComputed(source, parse)
  normalized.durations = (source) => periods.getOrInsertComputed(source, (line) => durations(line.text))
  let styles
  Object.defineProperty(normalized, "indicators", { get: () => (styles ??= indicators(lines, normalized)) })

  return normalized
}

// Additional wording is evidence for style only. It never changes rule inputs.
const STYLE_RELATIONS = {
  "≤": [
    "kleiner oder gleich",
    "kleiner gleich",
    "nicht größer als",
    "spätestens nach",
    "innerhalb von",
    "innerhalb",
    "binnen",
  ],
  "≥": ["größer oder gleich", "größer gleich", "nicht kleiner als"],
}
const ENGLISH = {
  "≤": ["at most", "not more than", "no more than", "not exceeding", "up to", "within", "maximum of"],
  "≥": ["at least", "no less than", "not less than", "minimum of", "greater than or equal to"],
  "<": ["below", "under", "less than"],
  ">": ["above", "over", "more than", "greater than", "exceeding"],
}

function stylePattern(groups, number, unit) {
  const words = Object.values(groups)
    .map((list) => "(" + list.join("|").replaceAll(" ", "\\s+") + ")")
    .join("|")
  return new RegExp(
    "(?<![\\p{L}\\d])(?:" + words + ")\\s+(?:" + number + ")\\s*(" + unit + ")(?![\\p{L}\\d/²³])",
    "giu",
  )
}
const german = stylePattern(STYLE_RELATIONS, NUMBER.source + "|eines", UNIT.source + "|jahres|monats|tages")
const english = stylePattern(
  ENGLISH,
  "\\d+(?:[.,]\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve",
  "years?|months?|weeks?|days?|hours?|minutes?|kg|mm|cm|m|g|%|bar",
)

function indicators(lines, normalized) {
  const groups = new Map()
  function add(source, index, raw, group) {
    const key = JSON.stringify(group)
    const { variants } = groups.getOrInsertComputed(key, () => ({ ...group, variants: new Map() }))
    const form = raw.toLowerCase().replace(/\s+/gu, " ")
    const { occurrences } = variants.getOrInsertComputed(form, () => ({ form, occurrences: [] }))
    occurrences.push({ id: source.id, location: source.location, index, raw })
  }
  for (const source of lines) {
    const { limits, amounts } = normalized(source)
    for (const a of amounts) {
      if (/^\d/u.test(a.number))
        add(source, a.index, a.raw, {
          kind: "format",
          dimension: a.dimension,
          value: a.value,
          unit: a.unit.toLowerCase(),
        })
    }
    for (const a of limits)
      add(source, a.index, a.wording, {
        kind: "relation",
        language: "de",
        dimension: a.dimension,
        operator: a.operator,
      })
    for (const [language, pattern, relations] of [
      ["de", german, STYLE_RELATIONS],
      ["en", english, ENGLISH],
    ]) {
      for (const m of source.text.matchAll(pattern)) {
        if (/(?:nicht|etwa|circa|ungefähr|rund|not|approximately)\s+$/iu.test(source.text.slice(0, m.index)))
          continue
        const keys = Object.keys(relations)
        const i = keys.findIndex((_, j) => m[j + 1] !== undefined)
        const unit = m.at(-1).toLowerCase()
        const dimension = /^(year|month|jahr|monat)/u.test(unit)
          ? "month"
          : /^(week|day|hour|minute|woche|tag|stunde)/u.test(unit)
            ? "minute"
            : quantity("1", unit)?.dimension
        if (
          !dimension ||
          (!["minute", "month"].includes(dimension) && /^(innerhalb|binnen|spätestens|within)/iu.test(m[0]))
        )
          continue
        add(source, m.index, m[i + 1], { kind: "relation", language, dimension, operator: keys[i] })
      }
    }
  }
  return [...groups.values()]
    .filter((g) => g.variants.size >= 3)
    .map((g) => ({ ...g, variants: [...g.variants.values()] }))
}
