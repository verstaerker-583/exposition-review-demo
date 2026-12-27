import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"

const procedure = "subcontractProcedure"
export const subcontractTerms = ["subcontractControl", "authorityAccess", "reportingAccess"]
export const SUBCONTRACTING = {
  V22: {
    version: 3,
    mode: "local",
    aspect: "completeness",
    name: "Unterauftragskontrolle",
    question: "Wie überwacht die CAMO untervergebene Aufgaben?",
    explanation:
      "Prüfhandlung und Anlass oder Turnus gemeinsam belegen. Eigene Instandhaltungsgenehmigungen der Werft getrennt behandeln.",
  },
  K43: {
    version: 3,
    mode: "local",
    aspect: "conditions",
    name: "Unteraufträge und Zugang",
    question: "Welche Aufgaben darf die CAMO vergeben und wem muss sie Zugang gewähren?",
    explanation:
      "Den allgemeinen Behördenzugang auch ohne Unteraufträge prüfen. Genehmigung, Umfang der Vergabe und Zugang zum internen Meldesystem getrennt betrachten.",
  },
}

const patterns = [
  [
    procedure,
    /(?:Niemand )?(?:prüft|kontrolliert) die (?:Arbeiten|Tätigkeiten) der Unterauftragnehmer (?:nie|nicht|monatlich|vor Freigabe|quartalsweise)|(?:(?:never|nobody) )?(?:reviews|checks) subcontracted tasks(?: each quarter| before release| monthly)?/i,
    /nie|nicht|never|nobody/i,
  ],
  [
    "subcontractControl",
    /^(?:(?:Alle|Unsere|Sämtliche) Unterauftragnehmer arbeiten (?:nicht )?(?:unter der Genehmigung der CAMO|(?:unter|im Rahmen) unserer CAMO-Genehmigung)|(?:Every|Each) (?:CAMO )?subcontractor (?:operates|works) (?:outside|under) (?:the|our) CAMO approval)[.]/i,
    /nicht|outside/i,
  ],
  [
    "reportingAccess",
    /^(?:(?:Alle|Unsere|Sämtliche) Unterauftragnehmer haben (?:keinen|freien) Zugang zum internen Sicherheitsmeldesystem|(?:Each|Every) (?:CAMO )?subcontractor (?:is denied|has) access to our internal safety reporting system|Access to the internal safety reporting (?:system|scheme) is (?:open|denied) to every subcontractor)[.]/i,
    /keinen|denied/i,
  ],
]
function access(text, military) {
  const match =
    /^(?:(?:Die |Das )?(.+?) (?:erhält|hat) (?:keinen|vollen|unbeschränkten) (?:Zugang|Zutritt) zu (?:allen Unterauftragnehmern|den Räumen der Unterauftragnehmer)|(?:All subcontractors|(?:Every|Each) (?:CAMO )?subcontractor must) (?:deny|grant|provide) (?:unrestricted )?access to the (.+?))[.]/i.exec(
      text,
    )
  if (!match) return
  const authority = match[1] || match[2]
  if ((military ? /^LufABw$/ : /^(?:LBA|ACG|zuständige Behörde|competent authority)$/i).test(authority))
    return /keinen|deny/i.test(match[0]) ? "finding" : "clear"
}
const deniedAccess =
  /(?:kein(?:en)?|niemals|nur nach (?:Voranmeldung|Genehmigung)|nie) (?:Zugang|Zutritt)|(?:Zutritt|Zugang) (?:nur nach|wird verweigert)|(?:denied|no) access|access (?:only after|is denied)/i
const grantedAccess =
  /(?:jederzeit|uneingeschränkten) (?:Zugang|Zutritt) zu |(?:unrestricted access|access at all times) to /i
const limits = /nur (?:zu|nach|an)|only (?:to|after|on)|except for|ausgenommen/i
function generalAccess(line, military) {
  const civil = /\b(?:LBA|ACG|zuständige Behörde|competent authority)\b/i
  const authority = military ? /\bLufABw\b/i : civil
  const facts = []
  for (const sentence of line.text.split(/(?<=[.!?])\s+/)) {
    if (!authority.test(sentence)) continue
    if (/sub[- ]?contractor|Unterauftragnehmer/i.test(sentence)) continue
    if (!/\b(?:Zutritt|Zugang|access)\b/i.test(sentence)) continue
    const denied = deniedAccess.test(sentence)
    const granted = grantedAccess.test(sentence)
    if (!denied && !granted) continue
    const limited = limits.test(sentence)
    const status = denied ? "finding" : limited ? "open" : "clear"
    facts.push({ term: "authorityAccess", status, sources: [line] })
  }
  return facts
}
function statements(line, military, add) {
  for (const sentence of line.text.split(/(?<=[.!?])\s+/)) {
    for (const [term, pattern, negative] of patterns) {
      const match = pattern.exec(sentence)
      if (!match || /\b(?:not|kein|never|nicht)\b/i.test(sentence.slice(0, match.index))) continue
      if (
        term === procedure &&
        !negative.test(match[0]) &&
        !/monthly|each quarter|before release|monatlich|vor Freigabe|quartalsweise/i.test(match[0])
      )
        continue
      add(term, negative.test(match[0]) ? "finding" : "clear", line)
    }
    const status = access(sentence, military)
    if (status) add("authorityAccess", status, line)
  }
}
function collect(lines, military) {
  const facts = []
  function add(term, status, ...sources) {
    facts.push({ term, status, sources })
  }
  for (const line of lines) {
    const { text } = line
    statements(line, military, add)
    if (
      /Reports can be made by .+subcontractors,.+ via https?:/i.test(text) &&
      /report|meld/i.test(line.title)
    )
      add("reportingAccess", "clear", line)
    if (
      /tasks performed by subcontractors.+meetings.+bi-weekly report/i.test(text) &&
      /report shall be reviewed by/i.test(text)
    )
      add(procedure, "clear", line)
    if (
      !military &&
      /only sub-contract to organisations which are specified by .+ current EASA Form 14/i.test(text)
    ) {
      const instruction = lines.find(
        (l) =>
          l.section === line.section &&
          /All subcontractors have to follow the procedures described in this exposition/i.test(l.text),
      )
      if (instruction) add("subcontractControl", "clear", line, instruction)
    }
  }
  const blanket =
    /vergibt (?:sämtliche|alle) Führungsaufgaben (?:unbeschränkt )?im Unterauftrag|subcontracts all continuing airworthiness management tasks/i
  const unrestricted = lines.filter((l) => blanket.test(l.text))
  if (!unrestricted.length) return facts
  add("subcontractControl", "finding", ...unrestricted)
  return facts.filter((f) => f.term !== "subcontractControl" || f.status !== "clear")
}
const specs = {
  subcontractProcedure: /Kontrolle der an Unterauftragnehmer vergebenen Tätigkeiten/,
  subcontractControl: /im Rahmen der Genehmigung der CAMO/,
  authorityAccess: /Zugang (?:der zuständigen Behörde|des LufABw) zur unterbeauftragten Organisation/,
  reportingAccess: /Jedem Unterauftragnehmer Zugang zum internen Sicherheitsmeldesystem/,
}
export function subcontracting(input, regulations) {
  const active = activeProcedure(input)
  const lines = active.filter((l) => /sub[- ]?contract|Unterauftr/i.test(l.text))
  const accessRule = regulations.requirements.authorityAccess?.text
  const military = /LufABw/.test(accessRule)
  const facts = collect(lines, military)
  const appliesAccess = /CAMO\.A\.140/.test(accessRule)
  const general = appliesAccess ? active.flatMap((l) => generalAccess(l, military)) : []
  const excluded = lines.filter((l) =>
    /Keine Unterauftragnehmer[.] Alle CAMO-Aufgaben werden intern ausgeführt|perform every CAMO task internally.+no CAMO subcontract/i.test(
      l.text,
    ),
  )
  const conflict =
    facts.length ||
    lines.some((l) =>
      /vergibt .+im Unterauftrag|we subcontract |we have subcontracted|CAMO-Aufgaben werden (?:teilweise )?untervergeben/i.test(
        l.text,
      ),
    )
  if (excluded.length) {
    for (const term of Object.keys(specs)) {
      if (term === "authorityAccess" && general.length && !conflict) continue
      facts.push({
        term,
        status: conflict || term === "authorityAccess" ? "open" : "clear",
        sources: excluded.concat(lines.filter((l) => !excluded.includes(l) && conflict)),
      })
    }
  }
  facts.push(...general)
  const messages = {
    clear: "Das Verfahren belegt diese Vorgabe.",
    finding: "Das Verfahren widerspricht der Vorgabe ausdrücklich.",
    open: "Die Angaben belegen Zugang oder Untervergabe nicht eindeutig.",
  }
  const applies = (req, term) => specs[term].test(req.text)
  const tasks = evidenceTasks(input.document, regulations, facts, [
    { rule: "K43", terms: subcontractTerms, applies, messages },
    { rule: "V22", terms: [procedure], applies, messages },
  ])
  if (excluded.length && !conflict) {
    for (const task of tasks) {
      if (task.term === "authorityAccess") continue
      task.assessment.reason =
        "Nicht anwendbar · Die CAMO erledigt alle Aufgaben selbst. Es bestehen keine CAMO-Unteraufträge."
    }
  }
  return tasks
}
