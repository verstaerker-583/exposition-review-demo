import { certificateValue } from "./bind-values.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
export const OUTCOME = {
  requireCorrectiveAction: {
    title: "Abhilfe vor der ARC-Ausstellung oder Empfehlung",
    version: 6,
    mode: "local",
    explanation:
      "Geprüft werden die ARC-Ausstellung nach Teil-M und Teil-ML sowie die Empfehlung nach Teil-M. Zulässig zurückgestellte Mängel zählen gesondert.",
  },
  verifyReviewReport: { title: "Inhalt des Lufttüchtigkeitsprüfberichts", version: 6, mode: "local" },
}
// Read the action and its conditions as one statement, including dependent list items.
function followingBlock(lines, index) {
  const next = Number(lines[index].id.split(":")[1]) + 1
  const items = []
  for (const item of lines.slice(index + 1)) {
    if (Number(item.id.split(":")[1]) !== next) break
    items.push(item)
  }
  return items
}
function* statements(lines) {
  for (const [i, l] of lines.entries()) {
    const clauses = l.text.split(
      /(?<=[.!?;])\s+(?!(?:Dies gilt nicht|Ausnahme|Es sei denn|Ausgenommen|Außer)\b)(?=\p{Lu})/u,
    )
    for (let s of clauses) {
      if (/\?|Entwurf|früher|vormals/i.test(s)) continue
      const sources = [l]
      // An exception inside a list still belongs to the introductory condition.
      if (l.context && l.location.includes(" · Punkt ")) {
        const intro = lines.slice(0, i).findLast((p) => p.text === l.context)
        if (intro && /(?:darf nur|wenn|sofern|falls)$/i.test(intro.text)) sources.unshift(intro)
      }
      if (/(?:darf nur|wenn|sofern|falls|Voraussetzungen:|Bedingungen:)$/i.test(s)) {
        for (const item of followingBlock(lines, i)) {
          s += " " + item.text.split(/(?<=[.!?;])\s+(?=\p{Lu})/u)[0]
          sources.push(item)
        }
      }
      yield { s, sources }
    }
  }
}
function afterRemedy(s) {
  const exception =
    /\b(?:außer|es sei denn|ausgenommen|sofern nichts anderes|dies gilt nicht|Ausnahmen?|auch wenn)\b/i.exec(
      s,
    )
  if (!exception) return "clear"
  const condition = s.slice(exception.index)
  if (/ML?\.A\.403|zurückgestellt|fortgeschrieben|technische[nr]? Mängel/i.test(condition)) return "open"
  return /^(?:außer|ausgenommen) (?:bei|aus|für)\b|(?:Behebung|Beseitigung) einer Nichtkonformität|offene Nichtkonformität/i.test(
    condition,
  )
    ? "finding"
    : "open"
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
const remedy = /Nichtkonformität|Beanstandung|Abhilfemaßnahme|Korrektur(?:maßnahme|en)?|Behebung|Beseitigung/i
function completion(s) {
  const deferred = /ML?\.A\.403|zurückgestellt|fortgeschrieben/i.test(s)
  if (
    /nicht ausgestellt werden, wenn/i.test(s) &&
    /offen sind, die nicht gemäß ML?\.A\.403 fortgeschrieben wurden/i.test(s)
  )
    return "deferred"
  if (deferred) return "open"
  if (
    /nicht ausgestellt werden, wenn/i.test(s) &&
    /(?:Nichtkonformität|Beanstandung|Abhilfemaßnahme).{0,85}(?:besteht|offen|aussteh|noch nicht|nicht abgeschlossen)/i.test(
      s,
    )
  )
    return "clear"
  if (/\b(?:darf|kann|wird)\b.{1,30}\bnicht\b.{1,32}\baus(?:ge)?stellt?\b|\bnicht ausstellen\b/i.test(s))
    return
  if (
    /\b(?:nie|niemals|keinesfalls|keineswegs|in keinem Fall|auf keinen Fall|unter keinen Umständen|weder)\b|nicht (?:vorzeitig |vorab )?(?:ausgestellt|abgegeben|erteilt|zulässig|erlaubt)|unzulässig|untersagt|verboten|ausgeschlossen/i.test(
      s,
    )
  )
    return
  // Only completion counts. A plan, assignment or promise to act is not a remedy.
  const final =
    /(?:alle|sämtliche) (?:festgestellten? )?(?:Nichtkonformitäten|Beanstandungen|(?:Abhilfe|Korrektur)?Maßnahmen)(?: zur (?:Behebung|Beseitigung) (?:festgestellter |der )?(?:Nichtkonformitäten|Beanstandungen))? (?:nachweislich |erfolgreich )?(?:behoben|beseitigt|abgeschlossen|erledigt|durchgeführt|zu beheben)|keine (?:Nichtkonformitäten|Beanstandungen) (?:mehr )?offen|(?:Behebung|Beseitigung|Abschluss) (?:aller|sämtlicher) (?:festgestellter )?(?:Nichtkonformitäten|Beanstandungen|Abhilfemaßnahmen)/i
  const pending =
    /(?:offen|unbehoben|ausstehend)(?:e[nr]?)? (?:Abhilfemaßnahmen|Beanstandungen|Nichtkonformitäten)|(?:Abhilfemaßnahmen|Beanstandungen|Nichtkonformitäten) (?:noch )?(?:ausstehen|offen|unbehoben|nicht behoben)/i
  const early =
    /\bvor (?:der |dem |deren )?(?:Behebung|Beseitigung|Abschluss (?:der |aller |sämtlicher )?(?:Abhilfe|Korrektur)maßnahmen)|(?:Behebung|Beseitigung|Maßnahmen).{0,90}(?:eingeleitet|geplant|zugesagt|vereinbart)|(?:Maßnahmen|Abhilfe)plan/i
  const unfinished =
    /\b(?:offen|ausstehend|unerledigt|unbehoben)\w* (?:\w+ )?(?:Nichtkonformität|Beanstandung|Abhilfemaßnahme|Korrektur)|\b(?:Beanstandungen|Nichtkonformitäten|Abhilfemaßnahmen) (?:noch )?nicht (?:vollständig )?(?:ausgeführt|erledigt|beseitigt|abgeschlossen)|\bvor (?:der |ihrer |deren )?(?:Umsetzung|Behebung|Erledigung|Beseitigung|Abschluss der Maßnahmen)|nachträgliche\w* (?:Behebung|Beseitigung)/i
  if (final.test(s) && (!early.test(s) || /(?:erst|nur) nach|erst .+ nachdem/i.test(s))) return afterRemedy(s)
  if (
    (pending.test(s) || early.test(s) || unfinished.test(s)) &&
    /\b(?:darf|kann|wird|zulässig|gestattet|erlaubt)\b/i.test(s)
  )
    return "finding"
}
const partM = /\b(?:Teil-M\b|M\.A\.90[13]\b)/i
const partML = /\b(?:Teil-ML\b|ML\.A\.90[13]\b)/i
function concernsIssue(s, basis, forms) {
  const m = partM.test(basis),
    ml = partML.test(basis)
  if (/Empfehlung/i.test(s))
    return (
      m &&
      !ml &&
      /Empfehlung(?: zur Ausstellung (?:des|eines) ARC)?(?: nach Teil-M)? (?:darf|wird|kann) .*(?:ausgestellt|abgegeben|erteilt)/i.test(
        s,
      )
    )
  if (!/ausgestellt|ausstellen|stellt .{0,55} aus\b|Ausstellung (?:des|eines) ARC|ARC-Ausstellung/i.test(s))
    return false
  if (/\b(?:ARC|Prüfbescheinigung|Bescheinigung über die Prüfung der Lufttüchtigkeit)\b/i.test(s)) return true
  const form = /\bFormblatt (\d+[a-z]?)\b/i.exec(s)
  return form && m !== ml && form[1].toLowerCase() === (m ? forms?.m : forms?.ml)
}
function issuance(lines, add, forms) {
  const scope = lines.find((l) => partM.test(l.text) || partML.test(l.text))
  if (!scope) return
  const section = lines.map((l) => l.text).join(" ")
  let standard
  const explicitClaims = []
  for (const { s, sources } of statements(lines)) {
    if (!remedy.test(s)) continue
    const explicit = partM.test(s) || partML.test(s)
    if (!concernsIssue(s, explicit ? s : section, forms)) continue
    const status = completion(s)
    if (!status) continue
    if (!explicit) sources.push(scope)
    if (status === "deferred") standard = sources
    else explicitClaims.push({ status, sources })
  }
  if (standard && !explicitClaims.length) add("clear", ...standard)
  for (const { status, sources } of explicitClaims) {
    if (
      status !== "finding" &&
      explicitClaims.some((c) => c.status === "finding" && c.sources[0] === sources[0])
    )
      continue
    add(status, ...sources)
  }
}
const reportScope = (l) =>
  /\bML?\.A\.903\b/i.test(l.text) ||
  (/Teil-ML?\b/i.test(l.text) && /Lufttüchtigkeitsprüfung|Prüfung der Lufttüchtigkeit/i.test(l.text))
const optional =
  /\b(?:optional|fakultativ|freiwillig|entbehrlich|freigestellt|nur (?:bei Bedarf|auf (?:Wunsch|Verlangen|Anfrage))|nicht (?:erforderlich|notwendig|verpflichtend|vorgeschrieben|enthalten))\b/i
const details = /\b(?:Einzelheiten|Prüfschritte(?:n)?|(?:Prüf)?Details)\b/i
const outcome = /\b(?:Prüf(?:ungs)?)?Ergebnis(?:ses|vermerk)?\b/i
const report =
  /\b(?:(?:Lufttüchtigkeits)?Prüfbericht(?:e?s)?|Bericht (?:zur|über die) (?:Lufttüchtigkeitsprüfung|Prüfung der Lufttüchtigkeit))\b/i
// Keep an optional attachment separate from an optional result or review detail.
function omission(clause) {
  if (!details.test(clause) && !outcome.test(clause)) return false
  return (
    optional.test(clause) ||
    /(?:ohne|keine?) (?:Angabe (?:des |der )?)?(?:Einzelheiten|Prüfschritte|Details|(?:Prüf)?Ergebnis)|(?:Einzelheiten|Prüfschritte|Details|Ergebnis) (?:entfällt|entfallen|fehl(?:t|en)|wird nicht dokumentiert|werden nicht dokumentiert)|(?:kann|darf|können|dürfen) .*(?:entfallen|verzichtet werden|verzichten)/i.test(
      clause,
    )
  )
}
function reportDecision(s, list) {
  const hasDetails = details.test(s),
    hasResult = outcome.test(s)
  if (
    /\b(?:nicht|nie|niemals|keinesfalls|weder) (?:nur|optional|fakultativ|freiwillig|entbehrlich|freigestellt|fehlen|entfallen|auf|verzicht|beschränkt|reduziert)/i.test(
      s,
    )
  )
    return
  if (!hasDetails && !hasResult) {
    // An attachment alone does not establish whether the details are recorded elsewhere.
    if (/(?:Prüf|Check)listen?/i.test(s) && /(?:kann|darf) .*(?:verzichtet werden|entfallen)/i.test(s))
      return "open"
    return
  }
  const choice =
    /(?:Einzelheiten|Prüfschritte|Details) oder (?:das )?(?:Prüf)?Ergebnis|(?:Prüf)?Ergebnis oder (?:die )?(?:Einzelheiten|Prüfschritte|Details)/i
  if (choice.test(s)) return "finding"
  if (
    /\b(?:kann|darf|dürfen|können)\b.+(?:weglassen|unberücksichtigt lassen|verzichten)|\b(?:brauchen|müssen|muss|braucht)\b.+\bnicht (?:dokumentiert|festgehalten|angegeben|vermerkt|erfasst|aufgeführt)|ohne (?:abschließendes |Angaben zu den (?:einzelnen )?)?(?:Prüf(?:ergebnis|schritten)|Angabe des Ergebnisses)|weder im .*bericht noch .*liste/i.test(
      s,
    )
  )
    return "finding"
  if (s.split(/[,;.]|\b(?:aber|und|sowie)\b/i).some(omission)) return "finding"
  const only =
    /(?:nur|ausschließlich|lediglich|beschränkt auf) (?:die |das )?(?:Angabe (?:des |der )?)?(?:Einzelheiten|Prüfschritte|Details|(?:Prüf)?Ergebnis)|auf (?:die |das )?(?:Einzelheiten|Prüfschritte|Details|(?:Prüf)?Ergebnis) .*(?:beschränkt|reduziert)/i
  if (only.test(s) && hasDetails !== hasResult) return hasResult && list ? "list" : "finding"
  if (!hasResult || /\b(?:nicht|keine?|oder|darf|dürfen)\b/i.test(s)) return
  if (/vermerk|dokumentier|erfass|enthält|umfasst|Bestandteil|festgehalten|hält .* fest/i.test(s)) {
    if (hasDetails) return "clear"
    if (list) return "list"
  }
}
function reportStatement(lines, add, scope) {
  if (!scope) return
  const list = lines.find(
    (l) =>
      /(?:zugehörigen|beigefügten) (?:Prüf|Check)liste|(?:Prüf|Check)liste (?:des Prüfberichts|ist Bestandteil des Prüfberichts)/i.test(
        l.text,
      ) &&
      details.test(l.text) &&
      !/\b(?:nicht|keine|ohne)\b/i.test(l.text) &&
      !optional.test(l.text),
  )
  for (const { s, sources } of statements(lines)) {
    if (
      !report.test(s) &&
      !(report.test(sources[0].text) && /\b(?:Bericht|Prüfliste|Checkliste|Prüflisten)\b/i.test(s))
    )
      continue
    const status = reportDecision(s, list)
    if (status === "list") add("clear", ...sources, list, scope)
    else if (status) add(status, ...sources, scope)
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
  const sections = Object.groupBy(active, (l) => l.section)
  for (const [section, lines] of Object.entries(sections)) {
    if (arc) {
      issuance(lines, add, forms)
    } else {
      const parent = section.includes(".") && sections[section.slice(0, section.lastIndexOf("."))]
      reportStatement(lines, add, lines.find(reportScope) ?? (parent && parent.find(reportScope)))
    }
  }
  if (!arc && !facts.length) record(active, add)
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
          : "Das CAE erlaubt einen Prüfbericht ohne Einzelheiten oder Ergebnis.",
        open: arc
          ? "Die Vorgaben zur Abhilfe sind unklar oder widersprüchlich."
          : "Die Verfahrensangaben sind unklar oder widersprüchlich.",
      },
    },
  ])
}
