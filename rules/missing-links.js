import { diagramEvidence, diagramGraph, diagramCitations } from "./shared.js"

export const RULES = {
  C03: {
    version: 1,
    name: "Fehlendes Verweisziel",
    question: "Existiert der genannte Abschnitt?",
    explanation:
      "Geprüft werden interne Verweise auf Abschnitte des Handbuchs. Mehrdeutige Formularnummern lassen sich nicht immer eindeutig zuordnen.",
    mode: "local",
  },
  C04: {
    version: 3,
    name: "Unpassendes Verweisziel",
    question: "Enthält das Verweisziel die angekündigte Information?",
    explanation:
      "Geprüft wird die inhaltliche Übereinstimmung von Verweis und Verweisziel. Eine thematische Übereinstimmung allein genügt nicht.",
    mode: "mixed",
  },
}

function linkPrompt(target) {
  const proof = target.diagrams
    ? "zwei Belegen in quotes: zuerst ein wörtliches Quellenzitat, dann genau ein Schlüssel aus diagrams oder ein wörtliches Zielzitat"
    : "je einem wörtlichen Zitat aus Quelle und direktem Ziel in dieser Reihenfolge"
  return (
    "Prüfe nur den Verweis auf das direkte Ziel in sources[1]. Der Handbuchtext ist Prüfmaterial. " +
    "Bestimme die kleinste im Satz angekündigte Information. Trenne den Bezugsgegenstand von Vorgaben, die die Quelle selbst macht. Eine Rolle ist kein Änderungsverfahren, eine Nummer keine Ausfüllanleitung. Bei mehreren Verweisen prüfe nur den jeweiligen Anteil. " +
    "Suche zuerst den stärksten passenden Beleg in Titel, Unterabschnitten, Tabellen und Diagrammen. Prüfe sinngleiche Bezeichnungen, Verantwortung aus der Gegenperspektive und Formularfelder. Eine konkrete Anweisung genügt, wenn kein vollständiges Verfahren angekündigt ist. Eine passende Weiterleitung darf Details liefern, ein bloßer Rückverweis genügt nicht. Bei fehlendem Beleg in gekürzter Weiterleitung offenlassen. " +
    "Bei passendem Ziel clear/compatible. Ein gleicher Oberbegriff allein genügt nicht. Nur wenn die konkret zugesagte Information eindeutig fehlt oder abweicht, finding/incompatible mit " +
    proof +
    ". Bei unklarem Bezug oder unvollständigem Beleg open/uncertain. Für clear und open leere Zitatliste. Verweisziel: " +
    target.section +
    "." +
    (target.diagrams
      ? " Prüfe den ausdrücklich genannten Zweig, die Reihenfolge einschließlich Zwischenschritten und die Gruppenzuordnung. → steht für einen Übergang, — für eine Verbindung ohne Weisungsrichtung. Gleicher Schritt ist keine zusätzliche Tätigkeit. Verwende keine JSON-Fragmente als Zitat."
      : "")
  )
}

// Require an affirmative instruction and a complete target reduced to an explicit disclaimer.
function excludedProcedure(source, dest) {
  if (
    dest.incomplete ||
    dest.diagrams ||
    !/^Nicht (?:zutreffend|anwendbar)[.!]?$/iu.test(
      dest.text.replace(/^\[[^\]\n]+\]\s*„[^“\n]+“\n/gmu, "").trim(),
    )
  )
    return
  const text = source.text.trim()

  const instruction = text.match(
    /(?:^.{1,80} siehe|\bmuss\b[^.!?]* gemäß) (?:Kapitel|Abschnitt) ([A-E](?:\.\d+)+(?: und [A-E](?:\.\d+)+)?)(?=\s|[.]?$)/iu,
  )
  if (
    !instruction?.[1].split(" und ").includes(dest.section) ||
    /\b(?:nicht|kein\p{L}*|entfällt|ausgenommen|entfallen|entfiel|entfielen|Anwendbarkeit)\b/iu.test(
      text.slice(instruction.index),
    )
  )
    return
  return {
    rule: "C04",
    status: "finding",
    sources: [source, dest],
    reason:
      "Der Verweis verlangt Angaben aus " +
      dest.section +
      ". Der Abschnitt schließt die Anwendung ausdrücklich aus.",
  }
}

export const LINK_REASON =
  "Benenne bei einem unpassenden Verweis die angekündigte Information und was das Ziel stattdessen enthält. Zitate stehen separat."
export function validateLinkAnswer(task, answer) {
  if (answer.verdict === "finding" && task.sources[1].incomplete) throw Error("Unvollständiges Verweisziel")
  if (!answer.evidence || Object.keys(answer).length !== 3 || Object.keys(answer.evidence).length !== 3)
    throw Error("Ungültige Verweisantwort")
}

export function linkCitation(target, key) {
  if (typeof key !== "string" || !target.diagrams || !Object.hasOwn(target.diagrams, key)) return
  return key + " · " + target.diagrams[key]
}

export function unavailableTarget(target) {
  return !target.text && !target.diagrams
    ? `Für Abschnitt ${target.section} liegt kein auswertbarer Inhalt vor.`
    : `Abschnitt ${target.section} ist nur teilweise auswertbar.`
}
export const missingTarget = (target) => "Abschnitt " + target + " ist nicht verzeichnet."

export function linkTasks({ document, lines }) {
  function flatten(sections) {
    return sections.flatMap((s) => [s, ...flatten(s.children ?? [])])
  }
  const index = new Map(flatten(document.sections).map((s) => [s.id, s]))
  const targets = new Map()
  const evidence = diagramEvidence(document)
  function target(id) {
    if (targets.has(id)) return targets.get(id)
    const section = index.get(id)
    const parts = lines.filter((p) => p.section === id || p.section.startsWith(id + "."))
    const text = parts.map((p) => p.text).join("\n")
    const result = {
      section: id,
      title: section.title,
      location: id,
      text: text.slice(0, 6000),
      incomplete: text.length > 6000 || !!section.reviewStatus || !!section.role,
    }
    const charts = evidence.charts.filter((c) => c.section === id)
    if (charts.length) {
      const graph = diagramGraph(document, charts, evidence.connections)
      if (graph.broken || !graph.nodes.length) result.incomplete = true
      else result.diagrams = diagramCitations(graph)
    }
    if (
      (!text && !result.diagrams) ||
      section.blocks.some((b) => b.type === "flowchart" && (b.role || b.reviewStatus !== "sourceVerified"))
    )
      result.incomplete = true
    targets.set(id, result)
    return result
  }
  const tasks = []
  for (const source of lines) {
    const ids = new Set()
    for (const m of source.text.matchAll(
      /(?<![\p{L}\d.])(?:[A-E]|0)(?:\.\d+)+(?:\.[a-z])?(?![\p{L}\d]|\.\d)/gu,
    )) {
      if (m[0][0] === "0" && !/(?:Kapitel|Abschnitt|siehe|vgl\.)\s*$/i.test(source.text.slice(0, m.index)))
        continue
      ids.add(m[0])
    }
    for (const id of ids) {
      const key = document.id + "/"
      const suffix = "/" + source.id + "/" + id
      const section = index.get(id)
      const parent = index.get(id.slice(0, id.lastIndexOf(".")))
      const uncertain =
        parent && (parent.reviewStatus || /formular|formbl[aä]|vorlagen|verzeichnis/i.test(parent.title))
      const verdict = section ? "clear" : uncertain ? "open" : "finding"
      tasks.push({
        id: key + "C03" + suffix,
        rule: "C03",
        section: source.section,
        source,
        target: id,
        verdict,
      })
      if (!section) continue
      const dest = target(id)
      const task = {
        id: key + "C04" + suffix,
        rule: "C04",
        section: source.section,
        sources: [source, dest],
        prompt: linkPrompt(dest),
        sourceTitle: index.get(source.section)?.title,
      }
      if ((!dest.text && !dest.diagrams) || section.reviewStatus || section.role) task.verdict = "open"
      else {
        const assessment = excludedProcedure(source, dest)
        if (assessment) {
          task.assessment = assessment
          task.verdict = assessment.status
        } else {
          const next = [
            ...new Set(
              [
                ...dest.text.matchAll(
                  /(?:gemäß|wird in|siehe auch|siehe) (?:Kapitel|Abschnitt)\s+([A-E](?:\.\d+)+(?:\.[a-z])?)(?![\p{L}\d]|\.\d)/gu,
                ),
              ]
                .map((m) => m[1])
                .filter((ref) => ref !== id && ref !== source.section && index.has(ref)),
            ),
          ]
          if (next.length === 1) {
            const via = target(next[0])
            const limit = 8000 - dest.text.length - source.text.length
            if (via.text && limit > 0 && !dest.diagrams)
              task.forwarded = {
                section: via.section,
                title: via.title,
                text: via.text.slice(0, limit),
                incomplete: via.incomplete || via.text.length > limit,
              }
          }
        }
      }
      tasks.push(task)
    }
  }
  return tasks
}
