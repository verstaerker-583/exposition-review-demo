import { validName } from "./management.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { commitment } from "./commitment.js"

export const SIGNATURES = {
  V26: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Zeichnung der Erklärung",
    question: "Ist die Zeichnung des verantwortlichen Betriebsleiters erkennbar?",
    explanation:
      "Sichtprüfung am Original oder ausdrücklicher Zeichnungsvermerk im selben Erklärungsabschnitt. Name, Funktion und Datum allein genügen nicht. Keine Echtheitsprüfung.",
  },
  V27: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Gegenzeichnung der Erklärung",
    question: "Hat eine gesonderte Leitung die Erklärung gegengezeichnet?",
    explanation:
      "Verschiedene Personen und dieselbe Erklärung belegen. Eine Personalunion nur bei ausdrücklicher Angabe berücksichtigen.",
  },
}
function role(text, military) {
  if (
    /^(?:Verantwortlich(?:er|e) Betriebsleiter(?:in)?(?: der CAO)?|Accountable Manager(?: \(AM\))?)$/i.test(
      text,
    )
  )
    return "signature"
  if (
    /^(?:Chief Executive Officer|Hauptgeschäftsführer(?:in)?)$/i.test(text) ||
    (military && /^(?:Höchste militärische Führungsperson|Military Commander)$/i.test(text))
  )
    return "countersignature"
}
function person(line, military) {
  const record = line.signature
  if (record)
    return {
      term: role(record.role, military),
      name: record.name,
      status: record.mark === "visible" ? "clear" : "finding",
      line,
    }
  const m = /^(Gez\.|Signed by|Zeichnung ausstehend:|Not signed:) (.+?) [–-] (.+?)\.?$/i.exec(line.text)
  if (m)
    return {
      term: role(m[3], military),
      name: m[2],
      status: /ausstehend|Not signed/i.test(m[1]) ? "finding" : "clear",
      line,
    }
  const de =
    /^Gez\. (.+?), verantwortliche Betriebsleiterin und alleinige Geschäftsführerin, \d{2}\.\d{2}\.\d{4}\. Wegen der Personalunion entfällt die Gegenzeichnung\./i.exec(
      line.text,
    )
  const en =
    /^I, (.+?), sole managing director and Accountable Manager,.+No separate CEO countersignature is required as I hold both offices\. Signed (.+?), \d+ \p{L}+ \d{4}/iu.exec(
      line.text,
    )
  if (de || (en && en[1] === en[2]))
    return { term: "signature", name: (de ?? en)[1], status: "clear", union: true, line }
}
function signed(input, regulations, statement) {
  const military = regulations.regime === "DEMAR"
  const sections = new Set(statement.assessment.sources.map((s) => s.section))
  const people = input.lines
    .filter((l) => sections.has(l.section) && !l.context)
    .map((l) => person(l, military))
    .filter(
      (p) =>
        p?.term && validName(p.name) && !/^(?:Max Mustermann|Vorname Nachname|First Last)$/i.test(p.name),
    )
  const managers = people.filter((p) => p.term === "signature")
  const others = people.filter((p) => p.term === "countersignature")
  const facts = []
  function add(term, status, ...lines) {
    facts.push({ term, status, sources: [...lines, ...statement.assessment.sources] })
  }
  for (const p of managers) add("signature", p.status, p.line)
  const [manager] = managers
  const union = managers.length === 1 && manager.union && !others.length
  if (union) add("countersignature", "clear", manager.line)
  else if (managers.length === 1)
    for (const p of others)
      if (p.name !== manager.name)
        add("countersignature", manager.union ? "open" : p.status, p.line, manager.line)
  const messages = {
    clear:
      "Ein Zeichnungsvermerk oder eine sichtbare Zeichnung ist der Funktion zugeordnet. Echtheit ungeprüft.",
    finding: "Das Feld ist im geprüften Exemplar leer oder die Zeichnung ausdrücklich ausstehend.",
    open: "Die Zeichnungsvermerke widersprechen einander.",
  }
  const tasks = evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V26",
      terms: ["signature"],
      applies: (req) => /Erkennbare Zeichnung der Erklärung/.test(req.text),
      messages,
    },
    {
      rule: "V27",
      terms: ["countersignature"],
      applies: (req) =>
        /Gegenzeichnung der Erklärung/.test(req.text) && /verschiedene Personen/.test(req.when),
      messages,
    },
  ])
  if (union)
    for (const t of tasks)
      if (t.rule === "V27")
        t.assessment.reason =
          "Nicht anwendbar · Dieselbe Person ist für den Betrieb verantwortlich und führt allein die Geschäfte."
  return tasks
}
export function statements(input, regulations) {
  const checks = commitment(input, regulations)
  if (checks[0]?.verdict === "clear") checks.push(...signed(input, regulations, checks[0]))
  return checks
}
