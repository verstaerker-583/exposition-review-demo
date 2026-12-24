import { quantity } from "./normalize.js"

export const RULES = {
  K01: {
    version: 1,
    name: "Aufbewahrungsfristen",
    mode: "local",
    question: "Unterschreitet eine ausdrücklich angegebene Aufbewahrungsdauer die einschlägige Frist?",
    explanation:
      "Verglichen werden Jahre und Monate für Instandhaltungsunterlagen, Fluggenehmigungen, Managementsystem und Personal nach der jeweiligen Prüfgrundlage. Fehlende Angaben, abweichende Fristbeginne und längere Fristen ohne eindeutige Mindestvorgabe werden nicht als Verstoß gewertet.",
  },
}

const english = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
]
function durations(text) {
  const hits = []
  for (const m of text.matchAll(
    /(?<![\p{L}\d.,-])(\d+|\p{L}+)(?:\s*\((\d+)\))?\s*(Jahr(?:e[n]?)?|Monat(?:e[n]?)?|years?|months?)\b/giu,
  )) {
    const word = english.indexOf(m[1].toLowerCase())
    const n = word < 0 ? m[1] : String(word)
    const unit = /^year/i.test(m[3]) ? "Jahr" : /^month/i.test(m[3]) ? "Monat" : m[3]
    const q = quantity(n, unit)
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
const topics = {
  maintenanceRetention: {
    subject:
      /instandhaltungs(?:aufzeichnungen|unterlagen|nachweise)|maintenance (?:records|documents|documentation)/i,
    when: /Freigabe/,
    trigger:
      /\b(?:ab|nach|seit) (?:dem Datum |dem Tag )?(?:der )?Freigabe|(?:from|after|following) (?:the )?(?:date of )?release|CAO\.A\.090\s*\(b\)/i,
  },
  permitRetention: {
    subject: /fluggenehmigung|permits? to fly/i,
    when: /erteilter Fluggenehmigungen/,
    trigger:
      /(?:ab|nach|seit) (?:dem Datum )?(?:der )?(?:Erteilung|Ausstellung)|(?:from|after|following) (?:the )?(?:date of )?(?:issue|issuance)/i,
  },
  managementRetention: {
    subject:
      /managementsystem(?:aufzeichnungen|unterlagen)|aufzeichnungen (?:zum|zum internen|des|über das) managementsystem|management activities.{0,60}records|management system (?:records|documentation)|records (?:of|for) the management system|(?:verträge|contracts|unteraufträge|subcontracts).{0,55}CAMO\.A\.205/i,
    when: /Managementsystemaufzeichnungen/,
  },
  personnelRetention: {
    subject:
      /personal(?:akten?|aufzeichnungen|unterlagen)|personalbezogenen? aufzeichnungen|(?:personnel|staff|employee) (?:files?|records?)|personal files?|records?.{0,90}(?:review staff|employees?) (?:have )?left/i,
    when: /Personalaufzeichnungen/,
    trigger:
      /(?:ab|nach|seit) (?:dem |ihrem |seinem )?(?:Ausscheiden|Austritt|Ende (?:der Beschäftigung|des Arbeitsverhältnisses))|(?:after|following|from) (?:the )?(?:(?:person|employee|individual|staff member) (?:has )?(?:left|leaves)|leaving|departure|termination of employment|end of employment)/i,
  },
}

// Compile only mapped statement requirements. A missing duration never inherits one from another regime.
export function compileRetention(regulations, resolve) {
  const { subject, regime, requirements, mappings } = regulations
  if (
    !((subject === "CAE" && regime === "EASA") || (subject === "CAME" && ["EASA", "DEMAR"].includes(regime)))
  )
    throw new TypeError("Unbekannte Prüfgrundlage")
  const result = []
  for (const [id, topic] of Object.entries(topics)) {
    const req = requirements[id]
    if (!req) continue
    if (!topic.when.test(req.when)) {
      if (id === "permitRetention" && regime === "DEMAR" && !durations(req.text).length) continue
      throw new Error("Anwendungsbedingung prüfen: " + id)
    }
    const amounts = durations(req.text)
    if (amounts.length !== 1 || amounts[0].conflict) throw new Error("Frist prüfen: " + id)
    const anchors = mappings.filter((m) =>
      m.links.some((l) => l.use === "statement" && l.requirementIds.includes(id)),
    )
    if (!anchors.length || anchors.some((m) => !resolve(regulations, m)?.target))
      throw new Error("Normbezug fehlt: " + id)
    const provision = anchors
      .map((m) => m.section + m.path.map((x) => "(" + x.replace(/[.)]$/, "") + ")").join(""))
      .join(", ")
    result.push({
      id,
      months: amounts[0].months,
      minimum: /mindestens/i.test(req.text),
      provision: regime + " " + provision,
    })
  }
  return result
}

let civil
export function loadRetention(basis) {
  civil = basis
}

function compare(line, spec, amount) {
  const { text } = line
  const topic = topics[spec.id]
  if (
    /(?:\d+\s*(?:to|bis)\s*\d+|valid for|gültig für|validity|erfahrung|experience|training recordings|\bformerly\b|\bprevious\b|\bprior to\b|\bvor dem\b|\bvor der\b|\bunless\b|\bfrühestens\b|\bfrom receipt\b)/i.test(
      text,
    ) ||
    amount.conflict ||
    (topic.trigger && !topic.trigger.test(text)) ||
    /\b(?:nicht|kein\p{L}*|oder|or|not|except|unless|if|sofern|falls|beispiel|example|previously|früher|entwurf|draft|bisher|etwa|ca\.|approximately|between|zwischen|alternativ|wahlweise)\b|[?]|\d\s*[-–/]\s*\d/iu.test(
      text,
    )
  )
    return "open"
  const prefix = amount.before.trimEnd()
  if (/(?:mehr als|länger als|more than|longer than|over|>|exceeding)$/i.test(prefix)) return "open"
  if (/(?:unter|weniger als|less than|<)$/i.test(prefix))
    return amount.months <= spec.months ? "finding" : "open"
  if (/(?:bis zu|höchstens|maximal|at most|up to|maximum of|≤|<=)$/i.test(prefix))
    return amount.months < spec.months ? "finding" : "open"
  if (amount.months < spec.months) return "finding"
  if (amount.months > spec.months && !spec.minimum) return "open"
  return "clear"
}
export function retentionTasks({ document, lines }, basis = civil) {
  if (!basis) throw new Error("Prüfgrundlage für Aufbewahrungsfristen fehlt")
  const tasks = []
  for (const line of lines) {
    const text = line.text
    if (
      /(?:valid for|gültig für)\s+(?:\d+|\p{L}+)\s+(?:years?|Jahre?|months?|Monate?)/iu.test(text) &&
      durations(text).length === 1
    )
      continue
    if (
      !/aufbewahr|bewahrt?.{0,90}\bauf\b|archivier|gespeichert|\b(?:retain(?:s|ed)?|retention|keep|kept|stored?|preserved?)\b/i.test(
        text + " " + (line.context ?? ""),
      )
    )
      continue
    const matches = basis.filter((s) => topics[s.id].subject.test(text))
    const amounts = durations(text)
    if (!amounts.length || !matches.length) continue
    for (const spec of matches) {
      const status = matches.length === 1 && amounts.length === 1 ? compare(line, spec, amounts[0]) : "open"
      const reason =
        spec.provision +
        " · " +
        (status === "open"
          ? "Dauer oder Bezug der Frist nicht eindeutig vergleichbar."
          : "Angegeben sind " +
            amounts[0].raw +
            ". " +
            (status === "finding" ? "Die Frist ist kürzer als vorgeschrieben." : "Keine Unterschreitung.") +
            " Vorgabe " +
            (spec.minimum ? "mindestens " : "") +
            spec.months +
            " Monate.")
      tasks.push({
        id: [document.id, "K01", line.id, spec.id].join("/"),
        rule: "K01",
        term: spec.id,
        section: line.section,
        verdict: status,
        assessment: { rule: "K01", status, reason, sources: [line] },
      })
    }
  }
  return tasks
}

loadRetention([{"id":"maintenanceRetention","months":36,"minimum":false,"provision":"EASA CAO.A.090(b), CAO.A.090(a)(1)"},{"id":"permitRetention","months":60,"minimum":false,"provision":"EASA CAO.A.090(a)(3)"}])
