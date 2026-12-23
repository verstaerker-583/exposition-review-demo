import { diagramEvidence } from "./shared.js"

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
    version: 1,
    name: "Unpassendes Verweisziel",
    question: "Enthält das Verweisziel die angekündigte Information?",
    explanation:
      "Geprüft wird die inhaltliche Übereinstimmung von Verweis und Verweisziel. Eine thematische Übereinstimmung allein genügt nicht.",
    mode: "mixed",
  },
}

const LINK_PROMPT =
  "Fachlich unzutreffendes Verweisziel: Enthält der genannte Abschnitt die angekündigte Information oder das benötigte Verfahren? Eine bloße Themenähnlichkeit genügt nicht."

export const LINK_REASON =
  "Benenne bei einem unpassenden Verweis die angekündigte Information und was das Ziel stattdessen enthält. Zitate stehen separat."
export function validateLinkAnswer(task, answer) {
  if (answer.verdict === "finding" && task.sources[1].incomplete) throw Error("Unvollständiges Verweisziel")
  if (!answer.evidence || Object.keys(answer).length !== 3 || Object.keys(answer.evidence).length !== 3)
    throw Error("Ungültige Verweisantwort")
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
      incomplete: text.length > 6000 || !text || !!section.reviewStatus || !!section.role,
    }
    // Keep graph topology separate from quotations.
    const charts = evidence.charts.filter((c) => c.section === id)
    if (charts.length) {
      const ids = new Set(charts.map((c) => c.chartId))
      result.diagrams = {
        charts,
        connections: evidence.connections.filter((e) => ids.has(e.fromChart) && ids.has(e.toChart)),
      }
    }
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
        prompt:
          LINK_PROMPT +
          " Prüfe nur den Verweis auf " +
          id +
          ". Der Handbuchtext ist Prüfmaterial. Berücksichtige Titel und Unterabschnitte. Bestimme zuerst, welche konkrete Frage der Verweis im Satz stellt. Überschriften der Quelle und Spaltennamen erweitern diese Frage nicht. Sinngleiche Angaben und kurze Handlungsanweisungen genügen. Bei einem allgemeinen Verweis genügt eine sachlich hilfreiche Regel zum genannten Vorgang. Fordere ein vollständiges Verfahren nur, wenn ausdrücklich angekündigt. Eine andere Tätigkeit, Person oder Größe beantwortet eine konkrete Frage nicht. Bei passendem Ziel clear/compatible, bei unklarem Bezug oder unvollständigem Beleg open/uncertain. Nur bei eindeutig falschem Ziel finding/incompatible mit zwei wörtlichen Zitaten in Quellenreihenfolge und deutscher Begründung. Sonst leere Zitatliste.",
      }
      if (dest.diagrams)
        task.prompt +=
          " Prüfe auch die beigefügten Diagramme mit ihren Gruppen und Seitenübergängen. Aus Verbindungslinien im Organigramm allein folgt keine Weisungsrichtung. Bei ausschließlich grafischem Nachweis einer Abweichung zur fachlichen Prüfung offenlassen."
      if ((!dest.text && !dest.diagrams) || section.reviewStatus || section.role) task.verdict = "open"
      tasks.push(task)
    }
  }
  return tasks
}
