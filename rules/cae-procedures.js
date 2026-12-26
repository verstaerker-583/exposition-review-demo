import { evidenceTasks } from "./evidence-tasks.js"

export const CAE_PROCEDURES = {
  V18: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Teilefertigung im eigenen Betrieb",
    question: "Ist die Fertigung auf laufende eigene Arbeiten mit zugelassenen Unterlagen begrenzt?",
    explanation:
      "Zweck, Umfang und Herstellungsunterlagen zusammen prüfen. Fremdvergabe einzelner Arbeitsschritte getrennt behandeln.",
  },
  V19: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Instandhaltung an anderen Orten",
    question: "Sind Anlass und Bedingungen für Arbeiten außerhalb der genehmigten Standorte beschrieben?",
    explanation:
      "Standorteignung und Einzelgenehmigung belegen allein weder fehlende Einsatzfähigkeit noch die Unterstützung gelegentlicher Instandhaltung.",
  },
}
const fab = "fabrication",
  away = "awayMaintenance"
function procedure(text, add) {
  const body = text.replace(
    /^(?:Die CAO|Der Betrieb|Unsere Organisation|The CAO|Our organisation|The workshop) /i,
    "",
  )
  if (body === text) return
  if (
    /^(?:fertigt (?:Teile|Bauteile|Buchsen|Hülsen) in begrenzter Anzahl in (?:der eigenen Werkstatt|eigenen Einrichtungen) (?:ohne Instandhaltungsunterlagen|nach gültigen Instandhaltungsunterlagen) (?:auf Vorrat|nur für laufende Arbeiten)|fabricates a limited number of (?:parts|bushings|components) (?:in our own facilities|at our workshop) (?:without maintenance data|using current maintenance data) (?:for stock|only for work in progress))\.$/i.test(
      body,
    )
  )
    add(fab, /\b(?:ohne|Vorrat|without|stock)\b/i.test(body) ? "finding" : "clear")
  if (
    /^(?:erlaubt Instandhaltung an anderen Orten (?:auch für planmäßigen Dauerbetrieb|nur bei fehlender Einsatzfähigkeit oder zur Unterstützung gelegentlicher Instandhaltung)\. Vorab prüft die Leitung Personal, Werkzeug und Standort|permits maintenance away from approved sites (?:also for permanent routine operations|only for grounded aircraft or to support occasional maintenance)\. Staff, tools and premises are checked before dispatch)\.$/i.test(
      body,
    )
  )
    add(away, /Dauerbetrieb|permanent/i.test(body) ? "finding" : "clear")
}
function fabrication(text, find, add) {
  if (
    /^Diese Anfertigung von Teilen für den eigenen Gebrauch .+in begrenzter Anzahl .+ möglich\./.test(text)
  ) {
    const own = find(
      /^Angefertigte Teile dürfen ausschließlich .+im eigenen Betrieb verwendet werden\. Die Bevorratung und Weitergabe sind nicht zulässig/,
    )
    const data = find(
      /^Die Anfertigung erfolgt ausschließlich unter Verwendung von Instandhaltungsunterlagen,.+genehmigt sind\./,
    )
    if (own && data) add(fab, "clear", own, data)
  }
  if (
    /^Die Anfertigung von Bauteilen kann nur in Zusammenhang mit einer Instandsetzung nach Kapitel .+ erfolgen und ist auf .+ beschränkt,/.test(
      text,
    )
  ) {
    const own = find(/^Die so hergestellten Teile .+können nicht an fremde Betriebe abgegeben werden\./)
    const data = find(/^Die Herstellungsunterlagen müssen von .+ freigegeben sein/)
    const facility = find(/Begehung der Betriebsstätten zur Beurteilung der Voraussetzungen/)
    if (own && data && facility) add(fab, "clear", own, data, facility)
  }
}
function offsite(text, find, add) {
  if (
    /In Einzelfällen ist .+ an beliebigen Orten zugelassen\..+nicht einsatzfähig ist.+oder bei gelegentlicher Instandhaltung\..+temporären Aufnahme/.test(
      text,
    )
  )
    add(away, "clear")
  if (
    /^Die CAO kann alle im Genehmigungsumfang enthaltenen Arbeiten an anderen Orten durchführen, sofern diese hierfür geeignet sind/.test(
      text,
    )
  ) {
    const approval = find(
      /^Die Genehmigung muss schriftlich erfolgen und gilt nur für das beschriebene Instandhaltungsereignis\./,
    )
    if (approval) add(away, "open", approval)
  }
}
export function caeProcedures({ document, lines }, regulations) {
  if (regulations.subject !== "CAE" || regulations.regime !== "EASA") return []
  const facts = []
  const current = lines.filter(
    (l) =>
      !/\b(?:draft|entwurf|example|beispiel|historisch|obsolete|glossar|muster|superseded)\b/i.test(
        l.title,
      ) && !/:note\d+$/.test(l.id),
  )
  for (const line of current) {
    if (line.context) continue
    const add = (term, status, ...support) => facts.push({ term, status, sources: [line, ...support] })
    const find = (pattern) => current.find((l) => l.section === line.section && pattern.test(l.text))
    procedure(line.text, add)
    fabrication(line.text, find, add)
    offsite(line.text, find, add)
  }
  return evidenceTasks(document, regulations, facts, [
    {
      rule: "V18",
      terms: [fab],
      applies: (req) =>
        req.when?.includes("eigene Teilefertigung nach CAO.A.020(c)") &&
        req.text ===
          "Begrenzte Teilefertigung nach Instandhaltungsunterlagen für laufende Arbeiten in eigenen Einrichtungen beschreiben.",
      messages: {
        clear: "Begrenzung, Eigenbedarf und freigegebene Unterlagen sind beschrieben.",
        finding: "Das Verfahren erlaubt Vorratsfertigung oder Fertigung ohne Instandhaltungsunterlagen.",
        open: "Die Aussagen zur Teilefertigung widersprechen sich.",
      },
    },
    {
      rule: "V19",
      terms: [away],
      applies: (req) =>
        req.when?.includes("Recht nach CAO.A.095(a)(3)") &&
        req.text.includes(
          "bei fehlender Einsatzfähigkeit oder zur Unterstützung gelegentlicher Instandhaltung",
        ),
      messages: {
        clear: "Anlass und Voraussetzungen für die auswärtige Arbeit sind benannt.",
        finding: "Der Dauerbetrieb ist als zulässiger Anlass genannt.",
        open: "Der zulässige Anlass ist nicht eindeutig belegt. Eine Einzelgenehmigung allein genügt dafür nicht.",
      },
    },
  ])
}
