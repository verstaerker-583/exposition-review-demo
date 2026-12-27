import { evidenceTasks } from "./evidence-tasks.js"
export const permitTerms = {
  V20: ["permitProcedure", "flightConditions"],
  K40: ["permitRights", "permitAircraft"],
}
export const PERMITS = {
  V20: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Ausstellung von Fluggenehmigungen",
    question:
      "Sind Ausstellung und Bescheinigung der Übereinstimmung mit den genehmigten Flugbedingungen beschrieben?",
    explanation:
      "Eigene Ausstellung von Antrag und Vorbereitung für die Behörde unterscheiden. Eine Antragsform allein belegt kein Ausstellungsrecht.",
  },
  K40: {
    version: 2,
    mode: "local",
    aspect: "conditions",
    name: "Rechte für Fluggenehmigungen",
    question:
      "Setzt die Ausstellung die Rechte der Organisation und die Berechtigung für das betreffende Luftfahrzeug voraus?",
    explanation: "Nur den Regelfall beurteilen. Zusatzfälle und Personalberechtigungen getrennt prüfen.",
  },
}
const [procedure, conditions] = permitTerms.V20
const [rights, aircraft] = permitTerms.K40
const inactive =
  /\b(?:draft|former|historical|example|sample|obsolete|superseded|entwurf|beispiel|früher|historisch|veraltet|glossar)\b/i
function excludes(text) {
  return /(?:^|\. )(?:\p{Lu}\p{L}* erteil(?:t|en) keine (?:militärischen )?Fluggenehmigungen|We do not issue permits to fly|No permit to fly privilege is requested under CAMO\.A\.125\(f\)(?=\..*There are no permit issuers\b)|.+? does (?:currently )?not hold the privilege to issue a permit to fly)\./u.test(
    text,
  )
}
function external(lines) {
  const title = lines.find(
    (l) =>
      /^(?:Erteilen der Fluggenehmigung|Herausgabe von Fluggenehmigungen)/i.test(l.title) &&
      /^Nicht (?:zutreffend|belegt)\.?$/i.test(l.text),
  )
  if (!title) return []
  const authority = lines.find((l) =>
    /Die Fluggenehmigung selbst wird immer vom LBA ausgestellt\./.test(l.text),
  )
  if (authority) return [title, authority]
  const vacant = lines.find((l) => /^Fluggenehmigung \(PtF\)/.test(l.title) && l.text === "Nicht belegt.")
  const application = lines.find((l) =>
    /die CAO muss ein PtF erwirken\..+Antrag auf Erteilung einer Fluggenehmigung/.test(l.text),
  )
  return vacant && application ? [title, vacant, application] : []
}
export function permitEvidence(lines) {
  const current = lines.filter((l) => !inactive.test(l.title) && !/:note\d+$/.test(l.id))
  const statements = current.filter((l) =>
    /Fluggenehmigung|permit[s]? to fly|Flugbedingungen|flight conditions|Ausstellungsrecht/i.test(l.text),
  )
  const denied = statements.filter((l) => excludes(l.text))
  const claims = statements.filter((l) =>
    /(?:^|\.\s)(?:Wir beanspruchen das Ausstellungsrecht nach|We hold the privilege to issue permits to fly under|(?:Die (?:CAO|CAMO)|Wir) erteil(?:t|en) (?:militärische )?Fluggenehmigungen|(?:We|The CAO|The CAMO) issues? permits to fly)\b/i.test(
      l.text,
    ),
  )
  return { statements, denied: denied.length ? denied : external(current), claims }
}
function procedureEvidence(text, add) {
  if (
    /(?:prüft den Antrag und die genehmigten Flugbedingungen, dokumentiert die Übereinstimmung und stellt die Fluggenehmigung aus|checks the application and approved flight conditions, records conformity and issues the permit to fly)\.$/i.test(
      text,
    )
  )
    add(procedure)
  if (
    /(?:erteilt Fluggenehmigungen ohne festgelegtes Verfahren|issues permits to fly without any defined procedure)\.$/i.test(
      text,
    )
  )
    add(procedure, "finding")
  if (
    /(?:vergleicht die Konfiguration mit den genehmigten Flugbedingungen und bescheinigt die Übereinstimmung vor Ausstellung schriftlich|compares the aircraft configuration with approved flight conditions and certifies conformity in writing before issue)\.$/i.test(
      text,
    )
  )
    add(conditions)
  if (
    /(?:verzichtet auf die Bescheinigung der Übereinstimmung mit den genehmigten Flugbedingungen|waives certification of conformity with the approved flight conditions)\.$/i.test(
      text,
    )
  )
    add(conditions, "finding")
}
function privileges(text, regulations, add) {
  const req = regulations.requirements.permitRights
  const prerequisite = req?.text.match(/((?:CAMO|CAO)\.A\.\d+\([a-z]\))(?:(\(\d+\)) und (\(\d+\)))?/)
  const claim =
    /(?:erteilt Fluggenehmigungen (?:auch ohne die Rechte|nur mit den Rechten|auch ohne das Recht|nur mit dem Recht) nach|issues permits to fly (?:even without|only with) the privileges? under) (.+)\.$/i.exec(
      text,
    )
  if (prerequisite && claim) {
    const [required, clause, first, second] = prerequisite
    const stated = claim[1].replace(" and (", " und (").replace(" or (", " oder (")
    if (stated === required) add(rights, /ohne|without/i.test(claim[0]) ? "finding" : "clear")
    // CAO.A.095(d) uses “und” in German and “or” in English.
    else if (first && [clause + first, clause + second, clause + first + " oder " + second].includes(stated))
      add(rights, "open")
  }
  const type = regulations.regime === "DEMAR" ? "MARC" : "ARC"
  const issue =
    /(?:erteilt im Regelfall Fluggenehmigungen (?:auch ohne|nur mit) Berechtigung zur Ausstellung des (M?ARC) für das betreffende Luftfahrzeug|issues permits to fly in the standard case (?:even without|only with) authority to issue the (M?ARC) for the aircraft concerned)\.$/i.exec(
      text,
    )
  if (issue && (issue[1] ?? issue[2]) === type)
    add(aircraft, /ohne|without/i.test(issue[0]) ? "finding" : "clear")
}
function applies(req, term, clause) {
  if (!clause || !req.when?.includes(clause)) return false
  return {
    [procedure]: /^Verfahren zur Ausstellung von Fluggenehmigungen/,
    [conditions]: /^Im Verfahren beschreiben, wie die Organisation die Übereinstimmung/,
    [rights]: /^Rechte der Organisation nach/,
    [aircraft]: /^Im Regelfall|^Die Organisation muss zur Ausstellung eines MARC/,
  }[term].test(req.text)
}
export function permits({ document, view }, regulations, rule) {
  const { denied, claims, statements } = view.permitEvidence()
  const terms = permitTerms[rule]
  const clause = regulations.requirements.permitProcedure?.when?.match(/CA(?:M)?O\.A\.\d+\([a-z]\)/)?.[0]
  const facts = []
  for (const line of statements) {
    if (
      line.context ||
      /\b(?:nicht|never|not|unless|if|wenn|falls|instead|statt|formerly|ehemals|kein\w*)\b/i.test(line.text)
    )
      continue
    const add = (term, status = "clear") => facts.push({ term, status, sources: [line] })
    procedureEvidence(line.text, add)
    privileges(line.text, regulations, add)
  }
  const excluded = denied.length && !claims.length && !facts.length
  if (denied.length)
    for (const term of terms)
      facts.push({ term, status: excluded ? "clear" : "open", sources: [...denied, ...claims] })
  const tasks = evidenceTasks(document, regulations, facts, [
    {
      rule,
      terms,
      applies: (req, term) => applies(req, term, clause),
      messages: {
        clear: "Die Bedingung ist im Verfahren beschrieben.",
        finding: "Das Verfahren schließt eine erforderliche Bedingung ausdrücklich aus.",
        open: "Die Angaben zur eigenen Ausstellung sind nicht eindeutig.",
      },
    },
  ])
  if (excluded)
    for (const task of tasks)
      task.assessment.reason =
        "Nicht anwendbar · Das Handbuch sieht keine eigene Ausstellung von Fluggenehmigungen nach " +
        clause +
        " vor."
  return tasks
}
