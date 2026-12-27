import { evidenceTasks } from "./evidence-tasks.js"

export const MAINTENANCE = {
  K35: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Vertragsverwaltung und Betriebsauswahl",
    question:
      "Ist bei Vertragspflicht die Schriftform mit Betreiberabsprache und die Auswahl eines für die Arbeiten genehmigten Betriebs geregelt?",
    explanation:
      "Allgemeine Auswahlregeln oder belegte Vertrags- und Vergabeverfahren prüfen. Abweichende militärische Genehmigungen setzen die Zulassungsstrategie des Musters voraus. Keine Genehmigung aus fehlenden Angaben ableiten.",
  },
}
export const maintenanceTerms = ["maintenanceProvider", "maintenanceContract"]
const [provider, contract] = maintenanceTerms
function explicit(text, military, add) {
  const body = text.replace(/^(?:Die CAMO|Die Leitung|Der PCA|The CAMO|The PCA|Our planning office) /i, "")
  if (body === text) return
  const assignment =
    /^(?:vergibt sämtliche Instandhaltung (nur an für den Auftrag genehmigte Betriebe|auch an Betriebe ohne Genehmigung) nach|assigns all maintenance (only to organisations approved for the work|even to unapproved organisations) under) (Part-145|Teil-145|DEMAR-145)\.$/i.exec(
      body,
    )
  if (assignment && military === /^DEMAR/i.test(assignment[3]))
    add(provider, /(?:ohne|unapproved)/i.test(body) ? "finding" : "clear")
  if (
    military &&
    /^vergibt alle Arbeiten an einen nach anderen behördlich vorgegebenen Regularien genehmigten Betrieb, (?:nur wenn die Zulassungsstrategie des Musters dies erfordert|obwohl die Zulassungsstrategie des Musters dies nicht erfordert)\.$/i.test(
      body,
    )
  )
    add(provider, body.includes("nicht") ? "finding" : "clear")
  if (
    /^(?:verwaltet (?:rein mündliche|schriftliche) Instandhaltungsverträge (?:ohne|in) Absprache mit (?:dem Betreiber|der betreibenden Organisation)|administers (?:oral|written) maintenance contracts (?:without consulting|in agreement with) the (?:operator|operating organisation))\.$/i.test(
      body,
    )
  )
    add(contract, /\b(?:mündliche|ohne|oral|without)\b/i.test(body) ? "finding" : "clear")
}
function civil(line, lines, add) {
  const { text, context } = line
  if (
    /^Before any contract is signed with a maintenance organisation .+ will verify that:/i.test(context) &&
    /^The maintenance organisation is appropriately approved\b/i.test(text)
  )
    add(provider)
  if (
    /^The PCA is responsible to initiate the contract/i.test(context) &&
    /^The organization must be appropriately approved under EASA Part 145/i.test(text)
  ) {
    const scope = lines.find(
      (l) =>
        l.section === line.section &&
        l.context === context &&
        /^The scope of work and the types of aircraft .+ must match the intended work scope/i.test(l.text),
    )
    if (scope) add(provider, "clear", scope)
  }
  if (/^The draft Maintenance Contract will be reviewed and agreed by both parties/i.test(text)) {
    const owner = lines.find(
      (l) => l.section === line.section && /in agreement with the aircraft owner\.$/i.test(l.text),
    )
    if (owner && !lines.some((l) => /administers written contract .+ in agreement with/i.test(l.text)))
      add(contract, "open", owner)
  }
  if (
    /even where base maintenance is ordered .+ there should be a written maintenance contract\./i.test(text)
  ) {
    const agreement = lines.find((l) =>
      /^Initiate and administrate maintenance contracts .+agree with the operator on the process to select/i.test(
        l.text,
      ),
    )
    if (agreement) add(contract, "open", agreement)
  }
  const written =
    /has no maintenance approval\. \p{Lu}\p{Ll}+ administers written contract \S+ with .+? in agreement with (\p{Lu}\p{L}+)\./u.exec(
      text,
    )
  if (written) {
    const operator = lines.find(
      (l) =>
        l.text.startsWith(written[1] + " ") &&
        /^[^,]+, (?:private owner and )?operator, entrusts all continuing airworthiness management/i.test(
          l.text,
        ),
    )
    if (operator) add(contract, "clear", operator)
  }
}
function award(line, view, lines, military, add) {
  const { text } = line
  if (
    !/Instandhaltungsvertrag .+ mit .+ (?:Teil|DEMAR)-145,/.test(text) ||
    !text.includes("hat keine eigene Instandhaltungsgenehmigung.")
  )
    return
  if (military !== text.includes("DEMAR-145,")) return
  if (/verwaltet ihn schriftlich in Absprache mit der (?:Betreiberin|betreibenden Organisation)\./.test(text))
    add(contract)
  if (!/weist der Werft alle planmäßigen und außerplanmäßigen Arbeiten/.test(text)) return
  const targets = new Set(Array.from(view.get(line.id).references.values(), (r) => r.target))
  const source = lines.find(
    (l) =>
      targets.has(l.section) &&
      /prüft vor Vertragsschluss und jedem Auftrag Gültigkeit, Standort, Muster, Arbeitsumfang.+anhand der Genehmigung.+Bei Lücken sperrt .+ den Auftrag\./.test(
        l.text,
      ),
  )
  if (source) add(provider, "clear", source)
}
export function maintenance({ document, lines, view }, regulations) {
  const military = regulations.regime === "DEMAR"
  const active = lines.filter(
    (l) =>
      !/\b(?:draft|former|historical|sample|example|obsolete|superseded|entwurf|veraltet|historisch|beispiel)\b/i.test(
        l.title,
      ) &&
      !view.superseded.procedures.has(l.section) &&
      !/:note\d+$/.test(l.id),
  )
  const facts = []
  for (const line of active) {
    const add = (term, status = "clear", ...support) =>
      facts.push({ term, status, sources: [line, ...support] })
    if (!military) civil(line, active, add)
    if (line.context) continue
    explicit(line.text, military, add)
    award(line, view, active, military, add)
  }
  return evidenceTasks(document, regulations, facts, [
    {
      rule: "K35",
      terms: maintenanceTerms,
      applies: (req, term) =>
        req.when?.includes(
          military ? "Vertragspflicht nach DEMAR M.A.201(g)(3)" : "Vertragspflicht nach CAMO.A.315(c)",
        ) &&
        req.when.includes("Ausnahmen nach CAMO.A.315(d)") &&
        (term === contract
          ? /^Schriftliche Instandhaltungsverträge .+in Absprache|^Schriftliche Instandhaltungsverträge in Absprache/.test(
              req.text,
            )
          : req.text.startsWith(
              "Die gesamte Instandhaltung muss letztlich ein ordnungsgemäß genehmigter Instandhaltungsbetrieb durchführen.",
            ) &&
            (!military || req.text.includes("Zulassungsstrategie des Musters dies erfordert"))),
      messages: {
        clear: "Die beschriebene Vergabe erfüllt die geprüfte Bedingung.",
        finding: "Die Verfahrensregel lässt eine unzulässige Vergabe zu.",
        open: "Die Belege reichen für ein eindeutiges Urteil über die gesamte Bedingung nicht aus.",
      },
    },
  ])
}
