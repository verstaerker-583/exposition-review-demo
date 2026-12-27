import { mandatory } from "./role-coverage.js"
import { roleNumber, nameRequirements } from "./role-names.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const ROLE_MANDATES = {
  V40: {
    version: 2,
    mode: "local",
    aspect: "completeness",
    name: "Rollenprofile",
    question: "Sind Pflichten, Zuständigkeiten, Rechenschaft und Befugnisse je Funktion beschrieben?",
    explanation:
      "Vollständig abgegrenzte Register je Spalte auswerten. Sonst die Besetzung und die anwendbaren Zusatzrollen anhand der beanspruchten Rechte klären.",
  },
}
export const mandateTerms = ["duties", "responsibilities", "accountability", "authority"]
function column(value) {
  if (/\b(?:in (?:a |the )?future|pending approval|subject to future approval)\b/i.test(value)) return
  if (/^(?:may|can|is authori[sz]ed to) (?!not\b)\w+/i.test(value)) return "authority"
  if (/^(?:reports (?:directly )?to|is accountable to|answers to) /i.test(value)) return "accountability"
  if (/^is (?:responsible|accountable) for /i.test(value)) return "responsibilities"
  if (
    /^(?:checks|plans|organises|organizes|conducts|monitors|assesses|investigates|analyses|reviews|performs|controls|audits|maintains|manages) /i.test(
      value,
    )
  )
    return "duties"
}
function registers(input, requirements, facts) {
  for (const { header, numbers, rows } of input.view.profileRegisters) {
    const gap = rows.filter(
      (r) =>
        r.vacant ||
        /currently unspecified|no current authority|authority (?:not yet granted|pending)/i.test(r.value),
    )
    const assigned = rows.filter((r) => !gap.includes(r))
    const fields = new Set(assigned.map((r) => column(r.value)))
    const [term] = fields
    if (fields.size !== 1 || !term) continue
    const roles = mandatory(requirements, term)
    if (
      roles.length !== numbers.length ||
      !roles.every(
        (role) =>
          numbers.includes(roleNumber(role, requirements[nameRequirements[role]])) &&
          rows.some((r) => r.role === role),
      )
    )
      continue
    if (rows.length !== roles.length) continue
    facts.push({
      term,
      status: gap.length ? "finding" : "clear",
      sources: [...gap.map((r) => r.line), header, ...assigned.map((r) => r.line)],
    })
  }
}
function additional(tasks, military) {
  const exclusions = [
    "extensionStaff",
    "recommendationAssignment",
    "permitRights",
    ...(military ? [] : ["responsibleIndividual"]),
  ]
  const evidence = []
  for (const term of exclusions) {
    const task = tasks.find(
      (t) => t.term === term && t.verdict === "clear" && t.assessment.reason.startsWith("Nicht anwendbar · "),
    )
    if (!task) return
    evidence.push(...task.assessment.sources)
  }
  const ars = tasks.find((t) => t.term === "reviewAssignment" && t.verdict === "clear")
  if (ars) return [...evidence, ...ars.assessment.sources]
}
const descriptions = {
  pca: /führt und überwacht die Aufrechterhaltung der Lufttüchtigkeit.*beauftragt .*sperrt|directs planning, contracts and grounding/i,
  compliance:
    /kontrolliert unabhängig die Einhaltung.*verlangt Abhilfe|has unrestricted access and requires corrective action/i,
  safety:
    /entwickelt.*überprüft die Sicherheitsverfahren.*ordnet Sofortmaßnahmen an|owns risk assessment and safety reporting/i,
  ars: /entscheidet unabhängig .*Ausstellung.*darf .*verweigern|decides on the ARC independently/i,
}
function profiles(input, regulations, tasks, facts) {
  const scope = additional(tasks, regulations.regime === "DEMAR")
  if (!scope) return
  const people = input.view.appointments
  for (const term of mandateTerms) {
    const mandatoryRoles = mandatory(regulations.requirements, term)
    if (!mandatoryRoles.length) continue
    const roles = [...mandatoryRoles, "ars"]
    const postings = roles.map((role) => people.filter((p) => p.role === role))
    if (!postings.every((p) => p.length === 1)) continue
    const sources = postings.flat().map((p) => p.line)
    const section = sources[0].section
    if (!sources.every((l) => l.section === section)) continue
    if (term === "accountability") {
      const chain = input.lines.find(
        (l) =>
          l.section === section &&
          /Jede berichtet .*rechenschaftspflichtig|Each reports directly .*is accountable to/i.test(l.text),
      )
      if (!chain) continue
      sources.unshift(chain)
    } else if (!postings.flat().every((p) => descriptions[p.role]?.test(p.line.text))) continue
    if (
      term === "authority" &&
      sources.some((l) => /owns risk assessment/i.test(l.text)) &&
      !sources.some((l) => /may stop unsafe work/i.test(l.text))
    )
      continue
    facts.push({ term, status: "clear", sources: [...sources, ...scope] })
  }
}
export function roleMandates(input, regulations, tasks) {
  const facts = []
  registers(input, regulations.requirements, facts)
  profiles(input, regulations, tasks, facts)
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V40",
      terms: mandateTerms,
      applies: (req) => req.text.includes("je einschlägiger Rolle"),
      messages: {
        clear: "Die erfassten Funktionen haben zugeordnete Angaben.",
        finding: "Im abschließenden Register fehlt der Eintrag für die markierte Funktion.",
        open: "Die Rollenangaben widersprechen sich.",
      },
    },
  ])
}
