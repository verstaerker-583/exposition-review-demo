import { arcForm } from "./cae-conditions.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
const base = { version: 2, mode: "local", aspect: "conditions" }
export const OUTCOME = {
  K72: {
    ...base,
    name: "ARC nach Abhilfe",
    question: "Ist die Ausstellung vor Beseitigung der Nichtkonformitäten ausgeschlossen?",
    explanation:
      "Für Teil-ML den Abschluss und die Ausstellungsbedingungen verbinden. Zulässig zurückgestellte Mängel nach ML.A.403 getrennt behandeln.",
  },
  K73: {
    ...base,
    name: "Inhalt des Prüfberichts",
    question: "Hält der Prüfbericht Einzelheiten und Ergebnis fest?",
    explanation:
      "Prüfvermerke, Checkliste und Abschlussbestätigung zusammen auswerten. Die Ablage des ARC allein genügt nicht.",
  },
}
function closure(lines, add) {
  const find = (re) => lines.find((l) => re.test(l.text))
  const permit = find(/Bescheinigung über die Prüfung der Lufttüchtigkeit .*darf nur/)
  const issue = find(/von autorisiertem ARS ausgestellt werden, wenn/)
  const done = find(/alle Beanstandungen behoben wurden/)
  if (permit && issue && done && find(/Teil-ML/)) add("clear", permit, issue, done, find(/Teil-ML/))
  const ban = find(/ARC darf nicht ausgestellt werden, wenn/)
  const open = find(/Beanstandungen offen sind, die nicht gemäß ML\.A\.403 fortgeschrieben wurden/)
  const result = find(/alle notwendigen Prüfungen zur Zufriedenheit abgeschlossen/)
  if (ban && open && result) add("clear", ban, open, result)
}
function record(lines, add) {
  const find = (re) => lines.find((l) => re.test(l.text))
  const full = find(/Vollständigkeit und Aktualität.*Lufttüchtigkeitsprüfbericht.*dokumentiert/)
  const details = find(/Lufttüchtigkeitsprüfbericht .*zu verwenden.*Prüfdokumente.*bestätigt/)
  const outcome = find(/Erfüllung der Prüfpunkte .*auf den Prüflisten oder dem ARR dokumentiert/)
  if (full && details && outcome) add("clear", full, details, outcome)
  const list = find(/anhand der Checkliste des Prüfberichtes/)
  const check = find(/in den Prüfbericht bestätigt.*geprüft und für in Ordnung befunden/)
  const signed = find(/zur Zufriedenheit abgeschlossen.*Unterschrift des Prüfberichtes/)
  if (list && check && signed) add("clear", list, check, signed)
}
function completion(s) {
  if (
    /darf (?:trotz offener|vor Behebung aller|auch bei unbehobenen) (?:Nichtkonformitäten|Beanstandungen)/i.test(
      s,
    )
  )
    return "finding"
  if (
    !/darf (?:erst|nur) nach (?:Beseitigung|Behebung|Abschluss) (?:sämtlicher|aller) (?:Nichtkonformitäten|Beanstandungen|Abhilfemaßnahmen)/i.test(
      s,
    )
  )
    return
  const exception = /außer wenn|es sei denn|ausgenommen|sofern nichts anderes|dies gilt nicht/i.exec(s)
  if (!exception) return "clear"
  const condition = s.slice(exception.index)
  return /Behebung einer Nichtkonformität|offene Nichtkonformität/i.test(condition) ? "finding" : "open"
}
function statement(lines, arc, add, form) {
  const scope = lines.find(
    (l) => /Teil-ML/i.test(l.text) && /Lufttüchtigkeitsprüfung|Prüfung der Lufttüchtigkeit/i.test(l.text),
  )
  if (!scope) return
  for (const l of lines) {
    const s = form ? l.text.replace(new RegExp("Formblatt " + form + "\\b", "i"), "ARC") : l.text
    if (arc && /(?:ARC|Prüfbescheinigung) darf .*ausgestellt werden/i.test(s)) {
      const status = completion(s)
      if (status) add(status, l, scope)
    }
    if (
      !arc &&
      /^Im (?:Prüfbericht|Lufttüchtigkeitsprüfbericht|Bericht zur Lufttüchtigkeitsprüfung) (?:vermerkt|dokumentiert|erfasst)/i.test(
        s,
      )
    ) {
      if (
        /nur das Ergebnis, keine Einzelheiten|nur die Details ohne Prüfergebnis|(?:Ergebnis|Einzelheiten|Prüfschritte|Details) (?:entfällt|entfallen|fehl(?:t|en)|wird nicht|werden nicht)/i.test(
          s,
        )
      )
        add("finding", l, scope)
      else if (
        !/\b(?:nicht|keine?|ohne)\b/i.test(s) &&
        /Einzelheiten|Prüfschritte|Details/i.test(s) &&
        /Ergebnis/i.test(s)
      )
        add("clear", l, scope)
    }
  }
}
export function reviewOutcome(input, regulations, rule) {
  if (regulations.subject !== "CAE") return []
  const arc = rule === "K72",
    term = arc ? "arcClosure" : "reviewRecord",
    facts = []
  const add = (status, ...sources) => facts.push({ term, status, sources })
  const active = input.lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  if (!arc) record(active, add)
  for (const lines of Object.values(Object.groupBy(active, (l) => l.section))) {
    if (arc) closure(lines, add)
    statement(lines, arc, add, arc && arcForm(regulations))
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule,
      terms: [term],
      applies: (r) =>
        r.when.includes("Teil-ML") &&
        (arc
          ? r.text.includes("alle Maßnahmen zur Beseitigung")
          : r.text.includes("Einzelheiten und Ergebnis")),
      messages: {
        clear: arc
          ? "Die Ausstellung setzt den erfolgreichen Abschluss voraus."
          : "Dokumentation und Ergebnisbestätigung sind beschrieben.",
        finding: arc
          ? "Die Ausstellung ist trotz offener Nichtkonformitäten erlaubt."
          : "Der Bericht schließt einen vorgeschriebenen Bestandteil aus.",
        open: "Die Verfahrensangaben widersprechen sich.",
      },
    },
  ])
}
