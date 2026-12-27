import { mappedValue } from "./norm-values.js"
import { neededFacts } from "./shared.js"
import { count, quantity } from "./normalize.js"

export const RULES = {
  K06: {
    version: 2,
    mode: "local",
    name: "Grenzen bei Einzelplanung und Änderungsmitteilung",
    question:
      "Bleiben die genannten Instandhaltungsrechte und Mitteilungsfristen innerhalb der zulässigen Grenzen?",
    explanation:
      "CAO.A.020(a)(3) und CAO.A.105(b). Die Prüfung unterscheidet vollständige Motoren von Hubschraubern und prüft Mitteilungen sonstiger Änderungen ab Durchführung. Bei mehreren Fristen oder Ausnahmen bleibt der Vergleich offen.",
  },
}
let bounds
export function loadOperatingLimits(values) {
  bounds = values
}

export function compileOperatingLimits(basis) {
  function limit(id, fact, key, facts) {
    const value = count(mappedValue(basis, id, key))
    if (!value || !neededFacts(basis.requirements[id], facts).has(fact))
      throw Error("Grenzwert prüfen: " + id)
    return value
  }
  return {
    planners: plannerLimit(basis),
    inclusive: mappedValue(basis, "singlePlannerEngine", "powerOperator") === "höchstens",
    start: mappedValue(basis, "noticeDeadline", "noticeStart"),
    days: limit("noticeDeadline", "notificationPeriod", "notice"),
    engines: limit("singlePlannerHelicopter", "pistonEngineCount", "engines"),
    power: limit("singlePlannerEngine", "powerRating", "power", new Map([["pistonEngine", true]])),
  }
}
export function plannerLimit(basis) {
  const condition = basis.mappings
    ? mappedValue(basis, "singlePlannerAircraft", "planners")
    : basis.requirements.singlePlannerAircraft?.when
  const n = condition?.includes("einer einzigen Person")
    ? 1
    : count(condition?.match(/höchstens (\p{L}+|\d+) Personen/u)?.[1] ?? "")
  if (!n) throw Error("Personenzahl prüfen: singlePlannerAircraft")
  return n
}

export function plannerCount(text) {
  if (/(?:eine einzige person|eine person allein|nur eine person)\b/i.test(text)) return 1
  return count(text.match(/(?:nur|höchstens|genau) (\p{L}+|\d+) Personen\b/iu)?.[1] ?? "")
}

const blocked =
  /historisch|ausnahme|abweichend|außer|sofern|falls|jedoch|entwurf|beispiel|früher|statt |nicht |keine?|weder|geplant|beantragt|siehe|\?|\*/i
function notice(text, { days, start }) {
  if (
    start === "Genehmigung"
      ? !/(?:ab|nach) (?:der |ihrer )?Genehmigung/i.test(text)
      : !/(?:ab|nach) (?:der |ihrer )?(?:durchführung|umsetzung|dem tag, an dem die änderungen (?:vorgenommen|durchgeführt) wurden)/i.test(
          text,
        )
  )
    return
  const times = [
    ...text
      .replace(/ab dem tag,|nach dem tag,/gi, "")
      .matchAll(/\b(\d+|\p{L}+) (tage?n?|wochen?|stunden?)\b/giu),
  ]
  if (times.length !== 1 || !/binnen|innerhalb|spätestens|höchstens/i.test(text)) return
  const [, n, unit] = times[0]
  const amount = quantity(n, unit)
  if (!amount?.value) return
  return amount.value <= quantity(String(days), "Tage").value
}

function powerLimit(text, { power: limit, inclusive }) {
  if (/elektro|turbine|strahltriebwerk/i.test(text)) return
  const matches = [
    ...text.matchAll(
      /(?:(unter|weniger als|bis zu|bis|höchstens|maximal|mit|über|ab) )?(\d+(?:,\d+)?) PS\b/gi,
    ),
  ]
  if (matches.length !== 1 || !/kolben/i.test(text)) return
  const [, word, n] = matches[0]
  if (!word || /^(?:über|ab)$/i.test(word) || /[.\d]$/.test(text.slice(0, matches[0].index))) return
  const value = Number(n.replace(",", "."))
  return inclusive || /^(?:unter|weniger als)$/i.test(word) ? value <= limit : value < limit
}

function rotorLimit(text, limit) {
  const matches = [...text.matchAll(/\b(\d+|\p{L}+) (?:kolbenmotor(?:en)?|kolbentriebwerk(?:en)?)\b/giu)]
  if (matches.length !== 1 || /mehr als|weniger als|mindestens/i.test(text)) return
  const n = count(matches[0][1])
  if (n) return n <= limit
}

export function changeNotice(line) {
  const { title, text } = line
  const context = [title, line.context, text].join(" ")
  return (
    /sonstige[nr]? änderungen|änderungen.{0,75}(?:kapitel|abschnitt)|CAO\.A\.105\s*\(b\)/i.test(context) &&
    /mitteil|meld|unterricht|informier|information|erhält/i.test(text) &&
    /behörde|luftfahrt-bundesamt|LBA\b/i.test(text) &&
    /tage?|woche|stunde/i.test(text)
  )
}

export function operatingTasks({ document, lines, view }, basis = bounds) {
  if (!basis) return []
  const tasks = []
  for (const [index, line] of lines.entries()) {
    const { section, text, title } = line
    const prior = lines[index - 1]
    const context = [title, line.context, text].join(" ")
    function add(term, comparison, norm, sources = [line]) {
      const uncertain = sources.some((p) => blocked.test([p.title, p.context, p.text].join(" ")))
      const status = uncertain || comparison === undefined ? "open" : comparison ? "clear" : "finding"
      const reason =
        norm +
        " · " +
        {
          open: "Bezug, Ausnahme oder Wert unklar.",
          clear: "Die Angabe liegt innerhalb der Grenze.",
          finding: "Die Angabe überschreitet die zulässige Grenze.",
        }[status]
      tasks.push({
        id: [document.id, "K06", term, line.id].join("/"),
        rule: "K06",
        section,
        term,
        verdict: status,
        assessment: { rule: "K06", status, reason, sources },
      })
    }
    if (view.get(line.id).changeNotice) {
      add(
        "noticeDeadline",
        /sonstige[nr]? änderungen|CAO\.A\.105\s*\(b\)/i.test(context) ? notice(text, basis) : undefined,
        "CAO.A.105(b) · " + basis.days + " Tage ab " + basis.start,
      )
    }
    const single = (p) =>
      p?.section === section &&
      plannerCount(p.text) <= basis.planners &&
      /plan/i.test(p.text) &&
      /ausführ|führt.*aus/i.test(p.text) &&
      /(?:alle[rn]?|sämtliche[rn]?) instandhaltungsaufgaben/i.test(p.text)
    const source = single(line) ? line : single(prior) ? prior : null
    if (!source || !/berechtig|genehmigt|dürfen|recht zur/i.test(text) || !/instandhalt|warten/i.test(text))
      continue
    const sources = source === line ? [line] : [line, source]
    if (/hubschrauber/i.test(text))
      add(
        "singlePlannerHelicopter",
        rotorLimit(text, basis.engines),
        "CAO.A.020(a)(3)(b) · Höchstens " + basis.engines + " Kolbentriebwerk",
        sources,
      )
    else if (/vollständige\p{L}* (?:kolben)?(?:triebwerk|motor)/iu.test(text))
      add(
        "singlePlannerEngine",
        powerLimit(text, basis),
        "CAO.A.020(a)(3)(c) · " + (basis.inclusive ? "Höchstens " : "Unter ") + basis.power + " PS",
        sources,
      )
  }
  return tasks
}

loadOperatingLimits({"planners":1,"inclusive":false,"start":"Durchführung","days":15,"engines":1,"power":450})
