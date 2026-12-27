import { evidenceTask } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"
import { selfContainedText, relevantCharts } from "./came-chart.js"
import { nameRequirements, roleNumber } from "./role-names.js"

export const coreTerms = ["roleTitle", "roleName", "orgLinks"]
export const ROLE_COVERAGE = {
  V16: {
    version: 4,
    mode: "local",
    aspect: "completeness",
    name: "Ständige Leitungsfunktionen",
    question: "Sind für die stets geforderten Funktionen Titel, Namen und Verbindungen zur Leitung belegt?",
    explanation:
      "Die Teilprüfung erfasst nur den unbedingt geforderten Personenkreis. Zusatzrollen, Gruppenbesetzung und Berichtsrichtung bleiben gesondert zu prüfen.",
  },
}

// Resolve the live mandatory range against the individual role provisions.
export function mandatory(requirements, term) {
  const range = requirements[term]?.when?.match(
    /^(?:DEMAR )?CAMO\.A\.305\(a\)\((\d+)\) bis \((\d+)\) immer prüfen\./,
  )
  if (!range) return []
  const first = Number(range[1]),
    last = Number(range[2])
  const mapped = new Map()
  for (const [role, id] of Object.entries(nameRequirements)) {
    const number = roleNumber(role, requirements[id])
    if (number >= first && number <= last) {
      if (mapped.has(number)) return []
      mapped.set(number, role)
    }
  }
  return mapped.size === last - first + 1 ? [...mapped.values()] : []
}

function evidence(view, term, roles) {
  const relevant = relevantCharts(view.organization)
  const charts = relevant.map((c) => c.linked.filter((e) => roles.includes(e.role)))
  if (term === "orgLinks") {
    const index = charts.findIndex((entries) =>
      roles.every((role) => entries.filter((e) => e.role === role).length === 1),
    )
    return index < 0 ? [] : relevant[index].pathsTo(charts[index])
  }
  const candidates = [...view.appointments, ...charts.flat()]
  const selected = []
  for (const role of roles) {
    const entries = candidates.filter((e) => e.role === role && e.name)
    if (new Set(entries.map((e) => e.name.toLowerCase())).size !== 1) return []
    selected.push(entries[0])
  }
  return selected
}

// A disconnected component is a gap only in an explicitly complete standalone chart.
function isolatedRoles({ view, source }, roles) {
  if (view.organization.length !== 1 || source.sections.length !== 1 || source.flowchartConnections?.length)
    return []
  const [section] = source.sections
  const [chart] = view.organization
  if (
    section.children?.length ||
    section.references ||
    section.blocks.length !== 1 ||
    obsoleteChart(section.title)
  )
    return []
  if (
    !/^(?:vollständiges (?:CAMO[- ])?Organigramm|complete (?:CAMO )?organi[sz]ation(?:al)? chart)$/i.test(
      chart.title,
    )
  )
    return []
  const all = [...chart.linked, ...chart.unlinked]
  if (!roles.every((role) => all.filter((e) => e.role === role).length === 1)) return []
  return chart.unlinked.filter((e) => roles.includes(e.role))
}

const omission = {
  roleTitle:
    /^(?:Dieses CAME nennt keine Funktionstitel der benannten Personen|This CAME omits the titles of (?:the )?nominated persons)\.?$/i,
  roleName:
    /^(?:Dieses CAME nennt keine Namen der benannten Personen|This CAME omits the names of (?:the )?nominated persons)\.?$/i,
  orgLinks:
    /^(?:Das Organigramm in diesem CAME zeigt keine Verbindungen zwischen den Zuständigkeitsbereichen|The organisation chart in this CAME shows no links between areas of responsibility)\.?$/i,
}
export function roleCoverage({ view, source }, { requirements }) {
  const tasks = []
  for (const term of coreTerms) {
    const roles = mandatory(requirements, term)
    if (!roles.length) continue
    const entries = evidence(view, term, roles)
    const gaps = view
      .find(({ source: s }) => !obsoleteChart(s.title) && omission[term].test(s.text))
      .map((p) => p.source)
    const isolated = term === "orgLinks" ? isolatedRoles({ source, view }, roles) : []
    if (!entries.length && !gaps.length && !isolated.length) {
      if (view.registers.length === 1 && source.sections.length === 1 && selfContainedText(source, view)) {
        const registered = registerCheck(view, requirements, roles, term)
        if (registered) tasks.push(registered)
      }
      continue
    }
    const sources = isolated.length
      ? [...isolated.map((e) => e.line), view.organization[0].linked[0].line]
      : [...new Set([...entries.map((e) => e.line), ...gaps])]
    const status = isolated.length
      ? "finding"
      : !gaps.length
        ? "clear"
        : !entries.length && selfContainedText(source, view)
          ? "finding"
          : "open"
    const rule = "V16"
    const focus = { roleName: "Namen", roleTitle: "Funktionstitel", orgLinks: "Verbindungen zur Leitung" }
    const reason = isolated.length
      ? "Im vollständigen Organigramm fehlt die Verbindung zur Leitung für " +
        isolated.map((e) => e.title).join(", ") +
        "."
      : status === "finding"
        ? requirements[term].text + " Das Handbuch schließt diese Angabe ausdrücklich aus."
        : status === "open"
          ? "Die Ausschlussangabe lässt sich nicht abschließend bestätigen."
          : focus[term] +
            " sind für die stets geforderten Funktionen belegt (" +
            entries
              .filter((e) => roles.includes(e.role))
              .map((e) => e.title)
              .join(", ") +
            "). Zusatzrollen und Gruppenbesetzung sind nicht Teil dieses Urteils."
    tasks.push(evidenceTask(view.documentId, term, { rule, status, reason, sources }))
  }
  return tasks
}

function registerCheck(view, requirements, roles, term) {
  const registers = view.registers.filter((r) => r.rows[0].term === term)
  if (registers.length !== 1) return
  const { header, numbers, rows } = registers[0]
  if (
    roles.length !== numbers.length ||
    !roles.every((role) => numbers.includes(roleNumber(role, requirements[nameRequirements[role]])))
  )
    return
  const known = rows.filter((r) => r.role)
  if (known.some((r) => !roles.includes(r.role)) || new Set(known.map((r) => r.role)).size !== known.length)
    return
  const gaps = rows.filter((r) => r.vacant)
  const status = gaps.length ? "finding" : "clear"
  const reason =
    requirements[term].text +
    " " +
    (gaps.length
      ? "Im vollständigen Register fehlt die Angabe für " + gaps.map((r) => r.subject).join(", ") + "."
      : "Das vollständige Register ordnet jeder aufgeführten Position die geforderte Angabe zu.")
  const sources = [...gaps.map((r) => r.line), header, ...rows.filter((r) => !r.vacant).map((r) => r.line)]
  const rule = "V16"
  return evidenceTask(view.documentId, term, { rule, status, reason, sources }, header.section)
}
