import { activeProcedure, changeText } from "./change-evidence.js"
import { obsoleteChart } from "./management.js"
import { evidenceTasks } from "./evidence-tasks.js"

export const alternativeTerms = ["alternativeApproval", "alternativeNotification"]
export const ALTERNATIVE_MEANS = {
  V23: {
    version: 3,
    mode: "local",
    aspect: "completeness",
    name: "Verzeichnis alternativer Nachweisverfahren",
    question: "Sind aktuell zugelassene alternative Nachweisverfahren aufgeführt?",
    explanation:
      "Gültige Kennungen mit dem Verzeichnis vergleichen. Ein Antrag löst keine Listenpflicht aus.",
  },
  K44: {
    version: 2,
    mode: "local",
    aspect: "conditions",
    name: "Einsatz alternativer Nachweisverfahren",
    question: "Setzt die Anwendung Genehmigung und Eingang der Mitteilung voraus?",
    explanation:
      "Behörde und Benachrichtigung je Prüfgrundlage getrennt prüfen. Interne Freigaben genügen nicht.",
  },
}
const alternative = /\b(?:AltMoCs?|alternative[rns]? Nachweisverfahren|alternative means)\b/i
const register = "alternativeMeans"
function timing(text, object) {
  const m = /(erst nach|nur nach|vor|ohne|only after|following|upon|before|without) (.+)/i.exec(text)
  if (!m || !object.test(m[2])) return
  return /vor|ohne|before|without/i.test(m[1]) ? "finding" : "clear"
}
function prerequisites(lines, military, add) {
  for (const l of lines) {
    const paragraph = changeText(l, military)
    if (!alternative.test(paragraph)) continue
    for (const t of paragraph.split(/(?<=[.!?])\s+/)) {
      if (alternative.test(t) && /darf .+ einsetzen|may use |may implement /i.test(t)) {
        add("alternativeApproval", timing(t, /^(?:Genehmigung durch @|approval by @)(?: |[.])/i), l)
        add(
          "alternativeNotification",
          timing(
            t,
            /^(?:Eingang der (?:Benachrichtigung|Mitteilung)|receipt of (?:the )?notification) (?:nach|under) (?:DEMAR )?CAMO\.B\.120\b/i,
          ),
          l,
        )
      }
      if (
        /darf erst nach [^.]+vorheriger Genehmigung und Eingang der Mitteilung des @ nach (?:DEMAR )?CAMO\.B\.120 angewendet werden/i.test(
          t,
        ) ||
        /must [^.]+obtain prior @ approval and await notification before use/i.test(t)
      )
        for (const term of alternativeTerms) add(term, "clear", l)
      if (/requires approval by @ (?:prior|before) it can be implemented/i.test(t))
        add("alternativeApproval", "clear", l)
      if (/as soon as @ notifies .+approved and may be implemented.+procedures are implemented/i.test(t)) {
        const ref = lines.find(
          (r) =>
            r.section === l.section &&
            /submitted to @ for approval.+CAMO\.B\.120/i.test(changeText(r, military)),
        )
        if (ref) add("alternativeNotification", "clear", l, ref)
      }
    }
  }
}
function listedEntry(l, lines) {
  if (
    !/^AltMoC (?:#|ID|Nr)/i.test(l.context) ||
    !/^[^|]*\d *\| .+\| .+CAMO\.A\./i.test(l.text) ||
    /expired|abgelaufen|draft|beantragt/i.test(l.text)
  )
    return
  return lines.find(
    (r) =>
      /approved and may be implemented.+AltMoC is listed in section /i.test(r.text) &&
      r.text.endsWith(l.section + "."),
  )
}

function listStatus(approvals, listed) {
  const values = [...listed]
  if (values.length > 1 && values.some((id) => /^(?:keine|none)$/i.test(id))) return "open"
  if ([...approvals.keys()].every((id) => listed.has(id))) return "clear"
  return values.every((id) => /^(?:keine|none|[A-Z]+-\d+)$/i.test(id)) ? "finding" : "open"
}

function listings(lines, add) {
  const approvals = new Map(),
    empty = [],
    sources = [],
    listed = new Set()
  const current =
    /(?:derzeit zugelassenes|currently approved) (?:AltMoC|alternatives Nachweisverfahren|alternative means of compliance) ([\w-]+)/gi
  for (const l of lines) {
    for (const m of l.text.matchAll(current)) approvals.set(m[1], l)
    if (
      /Liste zugelassener alternativer Nachweisverfahren .+ist leer|None is approved or in use/i.test(
        l.text,
      ) &&
      alternative.test(l.text)
    )
      empty.push(l)
    const list = /^(?:Liste gültiger AltMoC|Register of current AltMoCs): (.+)\.$/i.exec(l.text)
    if (list) {
      sources.push(l)
      for (const id of list[1].split(/[,;]\s*/)) listed.add(id)
    }
    const ref = listedEntry(l, lines)
    if (ref) {
      sources.push(l, ref)
      listed.add(l.text.split(" | ")[0])
    }
  }
  if (sources.length && (approvals.size || sources.some((l) => l.context)))
    add(register, listStatus(approvals, listed), ...sources, ...approvals.values())
  return { empty, approvals }
}
export function alternativeMeans(input, regulations) {
  const lines = activeProcedure(input)
  const facts = []
  function add(term, status, ...sources) {
    if (status) facts.push({ term, status, sources })
  }
  const tables = input.lines.filter(
    (l) =>
      l.context &&
      !input.view.superseded.procedures.has(l.section) &&
      !obsoleteChart(l.title) &&
      /^AltMoC /i.test(l.context),
  )
  const { empty, approvals } = listings([...lines, ...tables], add)
  const excluded = empty.length && !approvals.size && !facts.length
  if (empty.length) add(register, excluded ? "clear" : "open", ...empty, ...approvals.values())
  const specs = {
    alternativeMeans: /zugelassene alternative Nachweisverfahren auflisten/,
    alternativeApproval: /erst nach vorheriger Genehmigung durch (?:das LufABw|die zuständige Behörde)/,
    alternativeNotification: /erst nach Eingang der gemäß CAMO\.B\.120/,
  }
  prerequisites(lines, /LufABw/.test(regulations.requirements.alternativeApproval?.text), add)
  const applies = (req, term) => specs[term].test(req.text)
  const messages = {
    clear: "Das Verfahren belegt diese Voraussetzung.",
    finding: "Das Verfahren erlaubt die Anwendung vor Erfüllung dieser Voraussetzung.",
    open: "Die Voraussetzungen widersprechen sich.",
  }
  const tasks = evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V23",
      terms: [register],
      applies,
      messages: {
        clear: "Alle erkannten gültigen Kennungen sind im Verzeichnis belegt.",
        finding: "Die zugelassene Kennung fehlt im Verzeichnis.",
        open: "Zulassungsstand oder Verzeichnis sind nicht eindeutig.",
      },
    },
    { rule: "K44", terms: alternativeTerms, applies, messages },
  ])
  if (excluded)
    for (const t of tasks)
      if (t.term === register)
        t.assessment.reason = "Nicht anwendbar · Es ist kein alternatives Nachweisverfahren zugelassen."
  return tasks
}
