import { activeProcedure, changeText } from "./change-evidence.js"
import { obsoleteChart } from "./management.js"
import { evidenceTasks } from "./evidence-tasks.js"

export const alternativeTerms = ["alternativeApproval", "alternativeNotification"]
export const ALTERNATIVE_MEANS = {
  V23: {
    version: 2,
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
function listings(lines, add) {
  const approvals = new Map(),
    empty = []
  for (const l of lines) {
    const m =
      /(?:derzeit zugelassenes|currently approved) (?:AltMoC|alternatives Nachweisverfahren|alternative means of compliance) ([\w-]+)/i.exec(
        l.text,
      )
    if (m) approvals.set(m[1], l)
    if (
      /Liste zugelassener alternativer Nachweisverfahren .+ist leer|None is approved or in use/i.test(
        l.text,
      ) &&
      alternative.test(l.text)
    )
      empty.push(l)
  }
  for (const l of lines) {
    const list = /^(?:Liste gültiger AltMoC|Register of current AltMoCs): (.+)\.$/i.exec(l.text)
    if (list)
      for (const [id, source] of approvals) {
        if (list[1].split(/[,;]\s*/).includes(id)) add(register, "clear", l, source)
        else if (/^(?:keine|none|[A-Z]+-\d+(?:[,;] *[A-Z]+-\d+)*)$/i.test(list[1]))
          add(register, "finding", l, source)
      }
    if (
      /^AltMoC (?:#|ID|Nr)/i.test(l.context) &&
      /^[^|]*\d *\| .+\| .+CAMO\.A\./i.test(l.text) &&
      !/(?:expired|abgelaufen|draft|beantragt)/i.test(l.text)
    ) {
      const ref = lines.find(
        (r) =>
          /approved and may be implemented.+AltMoC is listed in section /i.test(r.text) &&
          r.text.endsWith(l.section + "."),
      )
      if (ref) add(register, "clear", l, ref)
    }
  }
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
        clear: "Die Kennung ist im Verzeichnis belegt.",
        finding: "Die zugelassene Kennung fehlt im Verzeichnis.",
        open: "Der Zulassungsstand ist widersprüchlich.",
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
