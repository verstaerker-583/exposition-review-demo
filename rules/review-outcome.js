import { certificateValue } from "./bind-values.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
export const OUTCOME = {
  requireCorrectiveAction: {
    title: "Abhilfe vor der ARC-Ausstellung oder Empfehlung",
    version: 3,
    mode: "local",
    explanation:
      "Geprüft werden die ARC-Ausstellung nach Teil-M und Teil-ML sowie die Empfehlung nach Teil-M. Zulässig zurückgestellte Mängel zählen gesondert.",
  },
  verifyReviewReport: { title: "Inhalt des Lufttüchtigkeitsprüfberichts", version: 3, mode: "local" },
}
function closure(lines, add) {
  const find = (re) => lines.find((l) => re.test(l.text))
  const permit = find(/Bescheinigung über die Prüfung der Lufttüchtigkeit .*darf nur/)
  const issue = find(/von autorisiertem ARS ausgestellt werden, wenn/)
  const done = find(/alle Beanstandungen behoben wurden/)
  const scope = find(/Teil-ML?\b/)
  if (permit && issue && done && scope) add("clear", permit, issue, done, scope)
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
  if (/\?|\bnicht (?:ausgestellt|abgegeben|erteilt) werden/i.test(s)) return
  if (/Beanstandungen/i.test(s) && /ML?\.A\.403|zurückgestellt|fortgeschrieben/i.test(s)) return "open"
  if (
    /darf (?:ausgestellt|abgegeben|erteilt) werden, obwohl (?:noch )?(?:Abhilfemaßnahmen|Maßnahmen zur Beseitigung (?:festgestellter |der festgestellten )?Nichtkonformitäten) ausstehen/i.test(
      s,
    )
  )
    return "finding"
  if (/darf trotz (?:noch )?(?:ausstehender|offener) Abhilfemaßnahmen/i.test(s)) return "finding"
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
function issuance(lines, add, forms) {
  const partM = /\b(?:Teil-M\b|M\.A\.90[13]\b)/i
  const partML = /\b(?:Teil-ML\b|ML\.A\.90[13]\b)/i
  const scope = lines.find((l) => partM.test(l.text) || partML.test(l.text))
  if (!scope) return
  const section = lines.map((l) => l.text).join(" ")
  for (const l of lines) {
    const s = l.text
    const explicit = partM.test(s) || partML.test(s)
    const basis = explicit ? s : section
    const m = partM.test(basis),
      ml = partML.test(basis)
    const recommendation = /Empfehlung/i.test(s)
    if (recommendation) {
      if (
        !m ||
        ml ||
        !/Empfehlung(?: zur Ausstellung (?:des|eines) ARC)?(?: nach Teil-M)? darf .*?(?:ausgestellt|abgegeben|erteilt) werden/i.test(
          s,
        )
      )
        continue
    } else {
      const match =
        /\b(ARC|Prüfbescheinigung|Formblatt (\d+[a-z]?))(?: nach Teil-ML?)? darf .*?ausgestellt werden/i.exec(
          s,
        )
      if (!match || (match[2] && (m === ml || match[2].toLowerCase() !== (m ? forms?.m : forms?.ml))))
        continue
    }
    const status = completion(s)
    if (status) add(status, l, ...(explicit ? [] : [scope]))
  }
}
function reportStatement(lines, add) {
  const scope = lines.find(
    (l) =>
      /\bML?\.A\.903\b/i.test(l.text) ||
      (/Teil-ML?\b/i.test(l.text) && /Lufttüchtigkeitsprüfung|Prüfung der Lufttüchtigkeit/i.test(l.text)),
  )
  if (!scope) return
  const list = lines.find(
    (l) =>
      /(?:zugehörigen|beigefügten) (?:Prüf|Check)liste|(?:Prüf|Check)liste (?:des Prüfberichts|ist Bestandteil des Prüfberichts)/i.test(
        l.text,
      ) &&
      /Einzelheiten|Prüfschritte|Details/i.test(l.text) &&
      !/\b(?:nicht|keine|ohne)\b/i.test(l.text),
  )
  for (const l of lines) {
    const s = l.text
    if (/\?|\bnicht nur\b/i.test(s)) continue
    if (
      /^Im (?:Prüfbericht|Lufttüchtigkeitsprüfbericht|Bericht zur Lufttüchtigkeitsprüfung) (?:vermerkt|dokumentiert|erfasst)/i.test(
        s,
      )
    ) {
      if (/nur das (?:Prüf)?Ergebnis[.]?$/i.test(s) && list) {
        add("clear", l, list, scope)
      } else if (
        /nur das (?:Prüf)?Ergebnis(?:, keine (?:Details|Einzelheiten)| ohne (?:Details|Einzelheiten))?\.?$|nur die (?:Details|Einzelheiten|Prüfschritte)(?: ohne (?:Prüf)?Ergebnis)?\.?$|keine Details und kein Ergebnis\.?$|(?:Ergebnis|Einzelheiten|Prüfschritte|Details) (?:entfällt|entfallen|fehl(?:t|en)|wird nicht dokumentiert|werden nicht dokumentiert)\.?$/i.test(
          s,
        )
      )
        add("finding", l, scope)
      else if (!/\b(?:nicht|keine?|ohne)\b/i.test(s) && /Ergebnis/i.test(s)) {
        if (/Einzelheiten|Prüfschritte|Details/i.test(s)) add("clear", l, scope)
        else if (list) add("clear", l, list, scope)
      }
    } else if (
      /^Im (?:Lufttüchtigkeits)?Prüfbericht (?:darf das (?:Prüf)?Ergebnis|dürfen die (?:Einzelheiten|Details|Prüfschritte)) (?:fehlen|entfallen)\.?$/i.test(
        s,
      )
    )
      add("finding", l, scope)
  }
}
export function reviewOutcome(input, regulations, rule) {
  if (regulations.subject !== "CAE") return []
  const arc = rule === "requireCorrectiveAction",
    term = arc ? "arcClosure" : "reviewRecord",
    facts = []
  const add = (status, ...sources) => facts.push({ term, status, sources })
  const active = input.lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  const forms = arc &&
    regulations.requirements.arcForm && {
      m: certificateValue(regulations, "arcForm", "formM"),
      ml: certificateValue(regulations, "arcForm", "formML"),
    }
  if (!arc) record(active, add)
  for (const lines of Object.values(Object.groupBy(active, (l) => l.section))) {
    if (arc) {
      closure(lines, add)
      issuance(lines, add, forms)
    } else reportStatement(lines, add)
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
          ? "Vor der ARC-Ausstellung oder Empfehlung müssen alle Abhilfemaßnahmen abgeschlossen sein."
          : "Dokumentation und Ergebnisbestätigung sind beschrieben.",
        finding: arc
          ? "Das CAE erlaubt die ARC-Ausstellung oder Empfehlung trotz ausstehender Abhilfemaßnahmen."
          : "Der Bericht schließt einen vorgeschriebenen Bestandteil aus.",
        open: arc
          ? "Die Vorgaben zur Abhilfe sind unklar oder widersprüchlich."
          : "Die Verfahrensangaben widersprechen sich.",
      },
    },
  ])
}
