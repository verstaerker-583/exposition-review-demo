import { evidenceTask } from "./evidence-tasks.js"
export const ROLE_NAMES = {
  K16: {
    version: 3,
    mode: "local",
    aspect: "roles",
    name: "Namensabgleich der Leitungsfunktionen",
    question: "Stimmen die Namen für dieselbe Funktion in Benennung, Personalblatt und Organigramm überein?",
    explanation:
      "Verglichen werden eindeutige Einzelzuordnungen. Gruppen, Stellvertretung und der Nachweis einer wirksamen Bestellung bleiben gesondert zu prüfen.",
  },
}

export const nameRequirements = {
  pca: "roleNameMatchManagement",
  compliance: "roleNameMatchCompliance",
  safety: "roleNameMatchSafety",
}
const conditions = {
  pca: /^Management der Lufttüchtigkeit nach /,
  compliance: /^Überwachung der Einhaltung nach /,
  safety: /^Sicherheitsmanagement nach /,
}
export function roleNumber(role, requirement) {
  const condition = requirement?.when
  if (!conditions[role].test(condition)) return
  const match = condition.match(/ CAMO\.A\.305\(a\)\((\d+)\)\.$/)
  if (match) return Number(match[1])
}
const canonical = (name) => name.normalize("NFC").toLowerCase().trim().replace(/\s+/gu, " ")

export function nameChecks(view, regulations) {
  const tasks = []
  const nodes = view.organization.flatMap(({ linked, unlinked }) => [...linked, ...unlinked])
  for (const [role, term] of Object.entries(nameRequirements)) {
    const requirement = regulations.requirements[term]
    if (!roleNumber(role, requirement)) continue
    const text = view.appointments.filter((entry) => entry.role === role)
    const chart = nodes.filter((entry) => entry.role === role && entry.name)
    const profiles = view.profiles.filter((e) => e.role === role)
    if (!text.length || (!chart.length && !profiles.length)) continue
    const unique = (entries) => new Set(entries.map((e) => canonical(e.name))).size === 1
    const status =
      !unique(text) || (chart.length && !unique(chart)) || (profiles.length && !unique(profiles))
        ? "open"
        : unique([...text, ...profiles, ...chart])
          ? "clear"
          : "finding"
    const rule = "K16"
    const reason =
      requirement.text +
      " " +
      {
        clear: "Die verglichenen Stellen nennen für dieselbe Funktion denselben Namen.",
        finding: "Die verglichenen Stellen nennen für dieselbe Funktion unterschiedliche Namen.",
        open: "Mehrere Namen für dieselbe Funktion lassen keinen eindeutigen Einzelvergleich zu.",
      }[status]
    const sources = [...text, ...profiles, ...chart].flatMap((e) => [...(e.context ?? []), e.line])
    tasks.push(evidenceTask(view.documentId, term, { rule, status, reason, sources }))
  }
  return tasks
}
