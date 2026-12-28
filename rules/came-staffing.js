import { count } from "./normalize.js"
import { passageIndex, hasInaccessibleContent } from "./shared.js"

export const CAME_STAFFING = {
  V12: {
    version: 3,
    mode: "local",
    aspect: "completeness",
    name: "Personalressourcen und Bedarfsplanung",
    question: "Sind die personellen Ressourcen und die Anpassung des Personalplans beschrieben?",
    explanation:
      "Allgemeine Zusagen, ausgefüllte Personalübersichten und anlassbezogene Planänderungen getrennt belegen. Die tatsächliche Personalstärke bleibt ungeprüft.",
  },
}

const title =
  /\b(?:manpower|staffing|staff resources|personnel resources|workforce|personaleinsatz|personalplanung|personalressourcen|verfügbarkeit und kompetenz|appointments.+resources)\b/i
const uncertain =
  /\b(?:history|draft|obsolete|example|former|formerly|previously|proposed|not|never|unless|except|withdrawn|superseded|no longer|might|could|optional|entwurf|beispiel|früher|historisch|ersetzt|nicht|niemals|könnte)\b|\?/i
const commitment =
  /\b(?:shall|will|must) (?:at (?:any time|all times) )?(?:employ|have|provide|maintain) sufficient (?:appropriately )?qualified (?:staff|personnel)\b/i
const overview = /\b(?:table|overview|summary)\b.+\b(?:manpower|staffing|personnel|staff) resources\b/i
const planning =
  /\b(?:(?:manpower|staffing|workforce) (?:resources )?(?:plan|analysis)|analysis (?:of|about) (?:the )?(?:current )?need (?:of|for) (?:manpower|staff))\b/i
const update = /\b(?:shall|must|should|will) (?:also )?be (?:updated|revised|adjusted)\b/i
const driver = /\b(?:aircraft|fleet size|workload|number of staff|staffing levels?)\b/i
const gaps = {
  staffResources:
    /^(?:this CAME|the exposition) (?:does not describe|contains no description of|omits) (?:the )?(?:available )?(?:manpower|staff|personnel) resources\.$|^(?:Dieses CAME|(?:Dieses|Das) Handbuch) (?:beschreibt|enthält) keine (?:Personalressourcen|Personalstärke|personellen Ressourcen)\.$/i,
  staffPlanning:
    /^(?:this CAME|the exposition) (?:does not describe|contains no description of|omits) (?:the )?(?:system for planning staff availability|manpower planning process|staffing procedure)\.$|^(?:Dieses CAME|(?:Dieses|Das) Handbuch) (?:beschreibt|enthält) kein(?: (?:System|Verfahren) zur Personalplanung|e Personalplanung)\.$/i,
}

// Passive exclusions identify the omitted topic before the handbook.
function excludedTopic(text) {
  const match =
    text.match(
      /^(.+?) (?:ist|sind) (?:in diesem|im) (?:Handbuch|CAME) nicht (?:beschrieben|dargestellt|dokumentiert)\.$/i,
    ) ??
    text.match(
      /^(.+?) (?:is|are) not (?:described|documented|covered) in (?:this|the) (?:exposition|CAME|manual)\.$/i,
    )
  if (!match) return
  if (
    /^(?:die (?:Personalstärke|Personalausstattung|personellen Ressourcen|Personalressourcen)|the (?:staff|personnel|manpower) resources)$/i.test(
      match[1],
    )
  )
    return "staffResources"
  if (
    /^(?:die Personalplanung|das (?:Verfahren|System) zur Personalplanung|the (?:system for planning staff availability|manpower planning process|staffing procedure))$/i.test(
      match[1],
    )
  )
    return "staffPlanning"
}

function tableRow(line, byId) {
  if (!overview.test(line.text)) return
  const block = Number(line.id.split(":").at(-2))
  const row = byId.get(line.section + ":" + (block + 1) + ":1")
  if (
    /^[^|]+\|\s*(?:employees|headcount|full time|staff count)\s*(?:\||$)/i.test(row?.context ?? "") &&
    /^[^|]+\|\s*\d+(?:[.,]\d+)?\**\s*(?:\||$)/.test(row.text)
  )
    return row
}

function plan(text) {
  if (!planning.test(text)) return false
  return text
    .split(/\.\s+/)
    .some(
      (sentence) =>
        (planning.test(sentence) || /^this (?:form|analysis|plan)\b/i.test(sentence)) &&
        update.test(sentence) &&
        driver.test(sentence) &&
        /\b(?:changes?|increas\w*|decreas\w*|varies)\b/i.test(sentence),
    )
}

function headcount(text) {
  const match = text.match(/^(\S+) (?:Teilzeitkräfte|Vollzeitkräfte|Beschäftigte|Mitarbeiter)\.(?: |$)/iu)
  return match && Number.isFinite(count(match[1]))
}
function capacity(text) {
  return text
    .split(/\.\s+/)
    .some(
      (sentence) =>
        !uncertain.test(sentence) &&
        (/(?:^|\s)(?:aktualisiert|ändert|überarbeitet) den (?:Personalplan|Einsatzplan|Kapazitätsplan) bei Änderungen (?:im|am) (?:Personalbedarf|Arbeitsaufwand|Flottenumfang|Auftragsvolumen)\b/iu.test(
          sentence,
        ) ||
          /\bplant (?:monatlich|wöchentlich|jährlich)\b.+\bSollstunden\b.+\bgegen verfügbare Stunden\b/iu.test(
            sentence,
          ) ||
          /\b(?:each|every) (?:month|week|year)\b.+\bcompares? forecast hours\b.+\bwith qualified availability\b/i.test(
            sentence,
          )),
    )
}

function replacedPlans(lines) {
  const previous = new Map()
  for (const line of lines) {
    if (uncertain.test(line.title)) continue
    const target = line.text.match(
      /^This (?:annual |monthly )?capacity plan replaces the (?:\d{4} )?allocation in ([\w.-]+?)\.(?: |$)/i,
    )
    if (target) previous.set(target[1], line)
  }
  return previous
}

function active(line) {
  return title.test(line.title) && !uncertain.test(line.title)
}
function evidence(lines, byId) {
  const found = { staffPlanning: [], staffResources: [] }
  for (const line of lines) {
    if (!active(line)) continue
    if (line.context) {
      if (
        /^Function \| Person \| Annual hours$/i.test(line.context) &&
        /^Total \| \d+ (?:people|staff) \| \d+$/i.test(line.text)
      )
        found.staffResources.push(line)
      continue
    }
    if (!line.id.endsWith(":1")) continue
    const periodic = capacity(line.text)
    if (periodic || (!uncertain.test(line.text) && plan(line.text))) found.staffPlanning.push(line)
    if (uncertain.test(line.text)) continue
    const row = tableRow(line, byId)
    if (row) found.staffResources.unshift(line, row)
    else if (
      headcount(line.text) ||
      (commitment.test(line.text) && /\b(?:work|tasks|duties|workload)\b/i.test(line.text))
    )
      found.staffResources.push(line)
  }
  return found
}

export function staffingEvidence({ lines, index = passageIndex(lines) }) {
  const superseded = replacedPlans(lines)
  const current = lines.filter((line) => !superseded.has(line.section))
  const found = evidence(current, index.byId)
  const qualified = found.staffResources.filter((line) => commitment.test(line.text))
  for (const line of found.staffPlanning) {
    if (
      line.text
        .split(/\.\s+/)
        .some(
          (sentence) =>
            capacity(sentence) &&
            (/\bje Aufgabe und Qualifikation\b.+\bSollstunden\b/.test(sentence) ||
              /\bforecast hours for all activities\b.+\bwith qualified availability\b/i.test(sentence)),
        )
    )
      qualified.push(line)
  }
  return { current, found, qualified, active, superseded }
}

export function cameStaffing(input, regulations, staffing = staffingEvidence(input)) {
  const { source, document, lines } = input
  if (!["EASA", "DEMAR"].includes(regulations.regime) || regulations.subject !== "CAME") return []
  const { current, found } = staffing
  const tasks = []
  for (const [term, gap] of Object.entries(gaps)) {
    if (regulations.requirements[term]?.when !== "always") continue
    const missing = current.filter(
      (line) =>
        !line.context &&
        line.id.endsWith(":1") &&
        title.test(line.title) &&
        !uncertain.test(line.title) &&
        (gap.test(line.text) || excludedTopic(line.text) === term),
    )
    const sources = [...found[term], ...missing]
    if (!sources.length) continue
    const first = source.sections[0]?.blocks?.[0]
    const closed =
      (typeof first === "string" || first?.type === "paragraph") &&
      lines.length === 1 &&
      document.sections.length === 1 &&
      document.sections[0].blocks.length === 1 &&
      !hasInaccessibleContent(source)
    const status = !missing.length ? "clear" : closed && !found[term].length ? "finding" : "open"
    const reason =
      regulations.requirements[term].text +
      " " +
      {
        clear:
          term === "staffPlanning"
            ? "Ein Turnus oder Änderungsanlass für die Personalplanung ist beschrieben."
            : "Eine allgemeine Ressourcenangabe liegt vor. Die tatsächliche Besetzung bleibt ungeprüft.",
        finding: "Das Handbuch schließt diese Beschreibung ausdrücklich aus.",
        open: "Der Umfang der fehlenden Angaben bleibt offen.",
      }[status]
    tasks.push({
      id: [document.id, "V12", term].join("/"),
      rule: "V12",
      term,
      section: sources[0].section,
      verdict: status,
      assessment: { rule: "V12", status, reason, sources },
    })
  }
  return tasks
}
