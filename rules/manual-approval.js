import { evidenceTasks } from "./evidence-tasks.js"
import { activeProcedure, changeText } from "./change-evidence.js"

export const MANUAL_APPROVAL = {
  K32: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Genehmigung und Aktualität des Handbuchs",
    question:
      "Sind Erstausgabe, genehmigungspflichtige Änderungen und Aktualisierung der Organisationsbeschreibung geregelt?",
    explanation:
      "Vorgaben im Verfahren prüfen. Keine Genehmigungsbescheide anfordern. Die tatsächlichen Organisationsverhältnisse bleiben ungeprüft.",
  },
}
export const manualTerms = ["manualCurrency", "initialApproval", "manualApproval"]
const [currency, initial, amendment] = manualTerms
const direct = [
  [
    currency,
    /^(?:Die (?:CAMO|Organisation|Leitung)|Das Änderungsteam) aktualisiert das CAME bei Änderungen (?:der Organisation|des Organisationsaufbaus|der Organisationsstruktur)(?: nicht)?$|^The (?:CAMO|organisation|manager|revision team) (?:does not update|updates) the CAME whenever (?:the organisation changes|the organisational structure changes|the organisation is restructured)$/i,
  ],
  [
    initial,
    /^(?:Die Erstausgabe des CAME|Die erste Ausgabe des CAME|Das erste CAME) (?:benötigt|erfordert) (?:keine )?Genehmigung durch das @$|^The (?:initial CAME|first issue of the CAME|initial issue of the CAME) (?:does not require|requires) approval by @$/i,
  ],
  [
    amendment,
    /^(?:CAME-Änderungen|Änderungen am CAME) außerhalb des genehmigten indirekten Verfahrens erfordern (?:keine )?vorherige Genehmigung durch das @$|^(?:CAME amendments|Changes to the CAME) outside the approved indirect procedure (?:do not )?require prior approval by @$/i,
  ],
]
function explicit(sentence, add) {
  for (const [term, re] of direct)
    if (re.test(sentence)) add(term, /\b(?:keine|nicht|not)\b/i.test(sentence) ? "finding" : "clear")
}
function procedure(text, lines, add) {
  if (
    /\bprüft Rechtsstand und Organisation monatlich und bei Änderungen\. (?:Er|Sie) aktualisiert CAME, OMM, Listen und Formulare/.test(
      text,
    ) ||
    /\bmonitors regulatory and organisational changes .+ and updates the CAME whenever necessary\./i.test(
      text,
    )
  )
    add(currency)
  const de =
    /beantragt beim @ die Genehmigung der Erstausgabe und aller Änderungen außer den in ([\d.]+) genannten\..+setzt erst nach Genehmigung um\./.exec(
      text,
    )
  if (de) {
    add(initial)
    const exception = lines.find(
      (l) => l.section === de[1] && /^Nur Rechtschreibung und Layout ohne sachliche Wirkung/.test(l.text),
    )
    if (exception) add(amendment, "clear", exception)
  }
  if (/^\w+ submits the initial CAME and attachments to @ for approval before use\./.test(text)) add(initial)
}
function original(line, lines, add) {
  const { text } = line
  if (
    /^The changes must be recorded in the CAME and handed over to Austro Control GmbH for approval\. The last approved issue of the CAME is valid until the amendments have been approved\./.test(
      text,
    )
  )
    add(amendment)
  if (/^The following changes require prior approval by ACG:/.test(text)) {
    const intro = lines.find(
      (l) =>
        l.section === line.section && /^Amendments to this exposition are distinguished between/.test(l.text),
    )
    if (intro) add(amendment, "clear", intro)
  }
  if (/^The QM is responsible for any amendments and revisions of the CAME/.test(text)) {
    const update = lines.find((l) => /^The changes must be recorded in the CAME and handed over/.test(l.text))
    if (update) add(currency, "clear", update)
  }
  if (
    /^The PCA is responsible to continuously monitor the regulatory environment .+ incorporate any regulatory changes into the Came .+ fleet changes, personnel changes/i.test(
      text,
    )
  )
    add(currency)
}
export function manualApproval(input, regulations) {
  const lines = activeProcedure(input)
  const facts = []
  const military = regulations.regime === "DEMAR"
  for (const line of lines) {
    const add = (term, status = "clear", ...support) =>
      facts.push({ term, status, sources: [line, ...support] })
    const text = changeText(line, military)
    for (const sentence of text.split(/\.\s+|\.$/)) explicit(sentence, add)
    procedure(text, lines, add)
    if (!military) original(line, lines, add)
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "K32",
      terms: manualTerms,
      applies: (req, term) =>
        term === currency
          ? req.text.includes("aktuell beschreibt")
          : req.text.includes(military ? "Genehmigung des LufABw" : "Genehmigung der zuständigen Behörde"),
      messages: {
        clear: "Die Verfahrensvorgabe ist belegt.",
        finding: "Das Verfahren schließt die Vorgabe ausdrücklich aus.",
        open: "Die Verfahrensaussagen widersprechen sich.",
      },
    },
  ])
}
