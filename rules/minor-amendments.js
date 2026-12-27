import { evidenceTasks } from "./evidence-tasks.js"
import { activeProcedure, changeText } from "./change-evidence.js"

export const MINOR_AMENDMENTS = {
  V17: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Verfahren ohne Vorabgenehmigung",
    question:
      "Sind Umfang, interne Bearbeitung und Behördenmitteilung für Änderungen ohne Vorabgenehmigung beschrieben?",
    explanation:
      "Die drei Verfahrensbestandteile getrennt prüfen. Nur ausdrücklich fehlende Angaben als Befund werten.",
  },
  K31: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Anwendung des genehmigten Änderungsverfahrens",
    question:
      "Folgen Bearbeitung und Mitteilung der Änderungen ohne Vorabgenehmigung dem genehmigten Verfahren?",
    explanation:
      "Genehmigung des Verfahrens von der einzelnen Änderung unterscheiden. Eine behördliche Entscheidung im Einzelfall bleibt ungeprüft.",
  },
}
export const minorTerms = ["minorScope", "minorProcedure", "minorReporting"]
export const handlingTerms = ["minorHandling", "minorNotification"]
const [scope, process, report] = minorTerms
const [handling, notice] = handlingTerms
const explicit = [
  [
    scope,
    /^Nur (?:Rechtschreib|Layout|Tippfehler)korrekturen ohne sachliche Wirkung sind ohne vorherige Genehmigung zulässig$|^Only (?:spelling|layout|typographical) corrections without substantive effect are exempt from prior approval$/i,
    /^Der Umfang der Änderungen ohne vorherige Genehmigung ist nicht festgelegt$|^The scope of changes not requiring prior approval is undefined$/i,
  ],
  [
    process,
    /^(?:prüft und genehmigt Änderungen ohne vorherige Genehmigung intern vor der Verteilung|reviews and approves changes not requiring prior approval internally before distribution)$/i,
    /^Für Änderungen ohne vorherige Genehmigung gibt es kein internes Verfahren$|^There is no internal procedure for changes not requiring prior approval$/i,
  ],
  [
    report,
    /^(?:sendet die Revision bei Änderungen ohne vorherige Genehmigung vor Verteilung an das @|sends the revision to @ before distribution for changes not requiring prior approval)$/i,
    /^Für Änderungen ohne vorherige Genehmigung fehlt ein Mitteilungsverfahren$|^There is no notification procedure for changes not requiring prior approval$/i,
  ],
]
function statement(sentence, add) {
  const text = sentence.replace(
    /^(?:Die (?:CAMO|Organisation|Leitung)|Das Änderungsteam|The (?:CAMO|organisation|manager|revision team)) /i,
    "",
  )
  for (const [term, yes, no] of explicit) {
    if (yes.test(text)) add(term)
    if (no.test(text)) add(term, "finding")
  }
  if (
    /^behandelt Änderungen ohne vorherige Genehmigung nach dem vom @ (?:abgelehnten|genehmigten) Verfahren$|^handles changes not requiring prior approval under the procedure (?:rejected|approved) by @$/i.test(
      text,
    )
  )
    add(handling, /abgelehnten|rejected/i.test(text) ? "finding" : "clear")
  if (
    /^meldet Änderungen ohne vorherige Genehmigung dem @ gemäß dem genehmigten Verfahren(?: nicht)?$|^(?:notifies|does not notify) @ of changes not requiring prior approval under the approved procedure$/i.test(
      text,
    )
  )
    add(notice, / nicht$|does not notify/i.test(text) ? "finding" : "clear")
}
function procedure(text, add) {
  const german =
    /^Nur Rechtschreibung und Layout ohne sachliche Wirkung fallen unter dieses vom @ vorab zu genehmigende Verfahren\./.test(
      text,
    )
  const english =
    /^Only spelling, layout and contact corrections without changes in duties, scope or procedure follow the minor route\./.test(
      text,
    )
  if (!german && !english) return
  add(scope)
  const internal = german
    ? /\b\p{Lu}\p{Ll}+ dokumentiert die Einstufung\. \p{Lu}\p{Ll}+ gibt intern frei\./u.test(text)
    : /\b\w+ verifies classification, \w+ approves internally,/.test(text)
  const notified = german
    ? /übermittelt dem @ vor Inkrafttreten Neufassung und Änderungsverzeichnis zur Kenntnis\./.test(text)
    : /\bsends the revision and change log to @ for notification before distribution\./.test(text)
  if (internal) add(process)
  if (notified) add(report)
  const approved = german || text.includes("under the procedure approved by @")
  if (internal && approved) add(handling)
  if (notified && approved) add(notice)
}
function indirect(lines, record) {
  const sample = lines.find((l) =>
    /^If agreed by the competent authority minor amendments to the exposition \(changes which have no impact on the approval held\) may be approved through an indirect approval procedure\./i.test(
      l.text,
    ),
  )
  if (sample) {
    record(sample, scope)
    record(sample, process)
    record(sample, handling)
    const pages = lines.find((l) =>
      /^This approval procedure shall also be stated in the CAME and the related pages shall be forwarded to ACG for notification\./i.test(
        l.text,
      ),
    )
    if (pages) {
      record(pages, report, "clear", sample)
      record(pages, notice, "clear", sample)
    }
  }
  const boundary = lines.find((l) =>
    /^Changes not listed in section [\d.]+ do not require prior approval by ACG\./i.test(l.text),
  )
  if (!boundary) return
  record(boundary, scope)
  const review = lines.find((l) =>
    /^Instead of the approval by ACG, the revision is prepared and distributed to the CM and the SM for their review together with form [\d.]+/i.test(
      l.text,
    ),
  )
  if (!review) return
  record(review, process, "clear", boundary)
  record(review, handling, "clear", boundary)
  const sent = lines.find((l) =>
    /^Once Form [\d.]+ is signed by all parties, .+ sends the revision to ACG for information together with the completed form/i.test(
      l.text,
    ),
  )
  if (sent) {
    record(sent, report, "clear", review)
    record(sent, notice, "clear", review)
  }
}
function evidence({ lines, view }, military) {
  const facts = []
  const record = (line, term, status = "clear", ...support) =>
    facts.push({ term, status, sources: [line, ...support] })
  const current = activeProcedure({ lines, view })
  if (!military) for (const group of Map.groupBy(current, (l) => l.section).values()) indirect(group, record)
  for (const line of current) {
    const text = changeText(line, military)
    const add = (...args) => record(line, ...args)
    procedure(text, add)
    for (const sentence of text.split(/\.\s+|\.$/)) statement(sentence, add)
  }
  return facts
}
export function minorAmendments(input, regulations) {
  const facts = evidence(input, regulations.regime === "DEMAR")
  const messages = {
    clear: "Das Verfahren beschreibt diesen Schritt.",
    finding: "Das Verfahren schließt diesen Punkt ausdrücklich aus oder widerspricht ihm.",
    open: "Die Angaben widersprechen sich.",
  }
  return evidenceTasks(input.document, regulations, facts, [
    { rule: "V17", terms: minorTerms, applies: (req) => req.when === "always", messages },
    {
      rule: "K31",
      terms: handlingTerms,
      applies: (req) => req.when.includes("ohne vorherige Genehmigung"),
      messages,
    },
  ])
}
