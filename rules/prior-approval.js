import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const PRIOR_APPROVAL = {
  K30: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Vorherige Genehmigung von Änderungen",
    question:
      "Ist die Genehmigung vor Änderungen an Umfang, benanntem Personal, Meldekette und Änderungsverfahren vorgeschrieben?",
    explanation:
      "Die vier Anlässe einzeln bewerten. Eine bloße Meldung oder Zustimmung nach Umsetzung genügt nicht. Nur ausdrücklich bezeichnete Fälle prüfen.",
  },
}
export const priorTerms = [
  "priorApproval",
  "priorPersonnelApproval",
  "priorReportingApproval",
  "priorProcedureApproval",
]
const [scope, people, reporting, procedure] = priorTerms
function explicit(text, ref) {
  const de =
    /^Änderungen (.+) (?:erfordern|benötigen) (keine )?vorherige Genehmigung durch das (LBA|LufABw)$/i.exec(
      text,
    )
  const en = /^Changes (.+?) (do not )?require (?:prior|advance) approval by (ACG|LufABw)$/i.exec(text)
  const match = de ?? en
  if (!match) return
  const topic = match[1]
  let term
  if (
    /^(?:des Geltungsbereichs oder des Genehmigungsumfangs|des Genehmigungsumfangs oder der Genehmigungsbedingungen|to the scope or terms of approval)$/i.test(
      topic,
    )
  )
    term = scope
  if (topic === "beim benannten Personal nach " + ref || topic === "of the nominated persons") term = people
  if (
    topic === "der Meldekette zwischen dem Personal nach " + ref + " und dem Accountable Manager" ||
    topic === "to the reporting lines from nominated persons to the accountable manager"
  )
    term = reporting
  if (
    /^(?:am Verfahren für Änderungen ohne Vorabgenehmigung|to the procedure for changes without prior approval)$/i.test(
      topic,
    )
  )
    term = procedure
  if (term) return { term, negative: !!match[2], authority: match[3] }
}
function priorList(line, add) {
  const { context, text } = line
  if (
    !/^The following changes require prior approval by ACG:|^When important changes are made .+ has to be informed prior to incorporating proposed changes so that approval can be granted\./i.test(
      context,
    )
  )
    return
  if (/^(?:Scope of work \/ Aircraft managed|additional aircraft types;)$/i.test(text)) add(scope)
  if (
    /^Staff that could affect the approval \(functions in Part |^changes to personnel listed in [\d., ]+ or airworthiness review staff listed in/i.test(
      text,
    )
  )
    add(people)
}
function bundled(line, ref, military, add, { lines, view }) {
  const { text } = line
  if (
    !military &&
    /\bobtains prior (?:ACG|LBA) approval for changes to scope, terms, nominated persons, their reporting lines and this change procedure\./i.test(
      text,
    ) &&
    !/\b(?:never|not|unless|except)\b/i.test(text)
  ) {
    for (const term of priorTerms) add(term)
    return
  }
  const match =
    /^Vorherige Genehmigung ist stets nötig für (.+?), benanntes Personal nach (.+?), dessen Meldewege zu (\p{Lu}\p{Ll}+) sowie das Verfahren ([\w.]+?) selbst\./u.exec(
      text,
    )
  if (!match) return
  if (
    match[1] ===
    (military ? "Genehmigungsumfang oder Genehmigungsbedingungen" : "Zulassungs- oder Genehmigungsumfang")
  )
    add(scope)
  const related = lines.find(
    (p) =>
      p.section === match[4] &&
      p.text.includes(military ? "vom LufABw " : "vom LBA ") &&
      /^Nur Rechtschreibung und Layout ohne sachliche Wirkung fallen unter dieses vom (?:LBA|LufABw) vorab zu genehmigende Verfahren\./.test(
        p.text,
      ),
  )
  if (related) add(procedure, "clear", related)
  const exception =
    !military &&
    ref?.startsWith(match[2] + " und ") &&
    lines.find(
      (p) =>
        p.text.includes("ohne Betriebsgenehmigung") &&
        p.text.includes("entfallen") &&
        p.text.includes("Einzelbenennung nach " + ref.split("(")[0] + ref.split(" und ")[1]),
    )
  if (ref !== match[2] && !exception) return
  const support = exception ? [exception] : []
  add(people, "clear", ...support)
  const managers = view.appointments.filter((p) => p.role === "am")
  if (managers.length === 1 && managers[0].name.startsWith(match[3] + " "))
    add(reporting, "clear", ...support, managers[0].line)
}
function evidence(lines, regulations, view) {
  const military = regulations.regime === "DEMAR"
  const ref = regulations.requirements.priorPersonnelApproval?.text.match(
    /nach ((?:DEMAR )?CAMO\.A\.\d+\([a-z]\)\(\d+\) bis \(\d+\)(?: und \([a-z]\)\(\d+\))?)/,
  )?.[1]
  const facts = []
  for (const line of lines) {
    if (obsoleteChart(line.title) || /:note\d+$/.test(line.id)) continue
    const add = (term, status = "clear", ...sources) =>
      facts.push({ term, status, sources: [line, ...sources] })
    if (line.context) {
      if (!military) priorList(line, add)
      continue
    }
    bundled(line, ref, military, add, { lines, view })
    for (const sentence of line.text.split(/\.\s+|\.$/)) {
      const item = explicit(sentence, ref)
      if (item && military === (item.authority === "LufABw"))
        add(item.term, item.negative ? "finding" : "clear")
    }
  }
  return facts
}
export function priorApproval({ document, lines, view }, regulations) {
  const facts = evidence(
    lines.filter((l) => !view.superseded.procedures.has(l.section)),
    regulations,
    view,
  )
  return evidenceTasks(document, regulations, facts, [
    {
      rule: "K30",
      terms: priorTerms,
      applies: (req) => req.text.includes("der vorherigen Genehmigung"),
      messages: {
        clear: "Das Verfahren verlangt die Vorabgenehmigung für den beschriebenen Fall.",
        finding: "Das Verfahren nimmt diesen Fall ausdrücklich aus.",
        open: "Die Genehmigungspflicht ist widersprüchlich geregelt.",
      },
    },
  ])
}
