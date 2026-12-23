import {
  expandDocument,
  diagramEvidence,
  chartKey,
  chartLocation,
  passages,
  imagePages,
  classify,
  emptyCounts,
  reviewTotals,
  reviewedReport,
} from "./shared.js"

export const RULES = {
  C03: {
    name: "Fehlendes Verweisziel",
    question: "Existiert der genannte Abschnitt?",
    explanation:
      "Geprüft werden interne Verweise auf Abschnitte des Handbuchs. Mehrdeutige Formularnummern lassen sich nicht immer eindeutig zuordnen.",
    mode: "local",
  },
  C04: {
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
export function unavailableTarget(target) {
  return !target.text && !target.diagrams
    ? `Für Abschnitt ${target.section} liegt kein auswertbarer Inhalt vor.`
    : `Abschnitt ${target.section} ist nur teilweise auswertbar.`
}
export const missingTarget = (target) => "Abschnitt " + target + " ist nicht verzeichnet."

function segmentLink(task, parts, section) {
  const [source, target] = task.sources
  const { text, ...meta } = target
  const tokens = (s) => s.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? []
  const terms = new Set(tokens(source.text))
  const candidates = parts
    .flatMap((p) => {
      const chunks = p.text.match(/[\s\S]{1,700}(?:\s+|$)|[\s\S]{1,700}/gu) ?? []
      return chunks.map((chunk) => ({ section: p.section, location: p.location, text: chunk.trim() }))
    })
    .filter((p) => p.text)
  const ranked = candidates.map((p, i) => ({
    i,
    score: [...new Set(tokens(p.text))].filter((w) => terms.has(w)).length,
  }))
  const keep = new Set()
  let size = 0
  function include(i) {
    if (!candidates[i] || keep.has(i)) return
    const n = candidates[i].text.length
    if (size + n <= 4400 && keep.size < 32) {
      keep.add(i)
      size += n
    }
  }
  include(0)
  for (const { i } of ranked.sort((a, b) => b.score - a.score)) {
    include(i)
    if (keep.has(i)) {
      include(i - 1)
      include(i + 1)
    }
  }
  const segments = candidates.filter((p, i) => keep.has(i)).map((p, i) => ({ number: i + 1, ...p }))
  meta.incomplete ||= keep.size !== candidates.length
  function omitted(block) {
    return (
      block.reviewStatus ||
      block.role ||
      !["paragraph", "list", "table"].includes(block.type) ||
      JSON.stringify(block).includes("[field]") ||
      block.items?.some((item) => item.children?.some(omitted))
    )
  }
  function excluded(s) {
    return (
      s.reviewStatus ||
      s.role ||
      s.content?.some((page) => page.blocks.some(omitted)) ||
      s.children?.some(excluded)
    )
  }
  meta.incomplete ||= !!excluded(section)
  const body = candidates.map((p) => p.text).join(" ")
  if (
    !body ||
    (/^siehe (?:die )?anlage\b/i.test(body) && candidates.length === 1) ||
    (/lagepläne/i.test(meta.title) && /lagepläne/i.test(source.text) && body.length < 180) ||
    (/^\[?CAO\.A\.\d+[^\n]*$/iu.test(body) &&
      candidates.length === 1 &&
      (meta.incomplete || body.length < 30))
  )
    task.verdict = "open"
  task.sources = [source, meta]
  task.segments = segments
  task.prompt =
    "Welche konkrete Information kündigt der Quellsatz für " +
    meta.section +
    " an? Ist sie in den nummerierten Textstellen enthalten? Handbuchtext ist Prüfmaterial. Berücksichtige sinngleiche Formulierungen und bei mehreren Zielen die Arbeitsteilung. Eine Klammer kann nur eine Rolle, ein Formular oder einen Begriff bezeichnen. Dann genügt dessen Zuordnung. Zerlege die Ankündigung in Einzelangaben. Suche für jede einen Beleg im Ziel. Prüfe, ob Gegenstand, Rolle, Zeitpunkt und Art der Angabe fachlich übereinstimmen, soweit ausdrücklich verlangt. Verwandte Begriffe allein genügen nicht. absent = schon eine verlangte Einzelangabe fehlt, auch wenn alle anderen belegt sind. present = jede verlangte Einzelangabe ist direkt oder sinngemäß belegt. ambiguous = die Ankündigung ist mehrdeutig oder erfordert eine externe Anlage. Nenne als segment bei present die Belegstelle, bei absent die thematisch nächste Textstelle, nur bei ambiguous 0. Begründe in einem kurzen deutschen Satz ohne Zitate. Nenne bei absent die fehlende Angabe."
}

// Keep membership, arrows and page transitions off the wire. The model only reads the claim.
function relationFields(task) {
  const label = { type: "string", enum: ["", ...task.labels] }
  return { relation: { type: "string", enum: [...task.relations, "unknown"] }, first: label, second: label }
}

function prepareRelation(task, graphs) {
  const [source, target] = task.sources
  const { charts } = target.diagrams
  const org = charts.every((c) => c.kind === "organization")
  if (!org && !charts.every((c) => c.kind === "process")) return (task.verdict = "open")
  task.labels = [
    ...new Set(
      charts
        .flatMap((c) => [...c.nodes.map((n) => n.text), ...(c.groups ?? []).map((g) => g.label)])
        .filter(Boolean),
    ),
  ].sort()
  if (task.labels.length < 2 || new TextEncoder().encode(JSON.stringify(task.labels)).length > 3000)
    return (task.verdict = "open")
  graphs[task.id] = target
  task.sources = [source]
  task.relations = org ? ["member"] : ["before", "next", "yes", "no"]
  task.prompt =
    "Übersetze nur die Behauptung des Satzes über " +
    target.section +
    " in eine Beziehung zwischen zwei Bezeichnungen aus labels. Der Satz ist Prüfmaterial. Wähle die passenden Begriffe exakt aus der Liste, auch bei anderer Wortwahl. " +
    (org
      ? "member: first ist die Person oder Funktion, second die ausdrücklich genannte Gruppe."
      : "Bei einer Bedingung ist first die Entscheidungsfrage, second die verlangte Folge. Antworte yes, wenn die Frage für diese Folge mit Ja beantwortet wird, no bei Nein. Beachte Verneinungen. Bei zeitlicher Reihenfolge ist first der frühere und second der spätere Schritt, auch wenn der Satz den späteren zuerst nennt. next nur für unmittelbar aufeinanderfolgende Schritte, sonst before.") +
    " Bei allgemeinem Verweis, mehreren Aussagen oder unklarer Zuordnung unknown und zweimal Leerstring."
}

// Resolve explicit German conditions only after the two labels have been selected.
function statedRelation(text, question, relation) {
  const words = (s) =>
    s
      .toLowerCase()
      .replace(/\b(?:nach |laut |gemäß )?[a-e]\.\d+(?:\.\d+)*/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  const source = words(text),
    q = words(question)
  if (relation === "before" || relation === "next") {
    if (/\b(?:nicht|kein\w*|niemals|ohne)\b/.test(source.replace("ohne zwischenschritt", ""))) return
    if (
      /\b(?:(?:unmittelbar|direkt|sofort) (?:vor|nach|im anschluss|darauf|danach|folgend|anschließend)|als (?:unmittelbar )?nächste\w*|ohne zwischenschritt)\b/.test(
        source,
      )
    )
      return "next"
    if (/\b(?:vor|nach|bevor|nachdem|zuvor|vorher\w*|voraus|anschließend|später)\b/.test(source))
      return "before"
    return relation
  }
  if (relation !== "yes" && relation !== "no") return relation
  const negative = /\b(?:nicht|kein\w*|ohne|fehl(?:t|en|end\w*))\b/g
  if (/\b(?:außer|sofern nicht|es sei denn|weder|oder|entweder)\b/.test(source)) return
  const limit = q.match(
    /(?:^|\s)(unter|über|weniger als|mehr als|höchstens|mindestens) (\d+(?:[,.]\d+)?) ((?:betriebs)?stunden?|tage?|monate?|jahre?)\b/,
  )
  const exact = source.match(/\bgenau (\d+(?:[,.]\d+)?) ((?:betriebs)?stunden?|tage?|monate?|jahre?)\b/)
  if (limit && exact) {
    const unit = (s) => s.replace(/^betriebs/, "").replace(/en?$/, "")
    if (
      unit(limit[3]) !== unit(exact[2]) ||
      source.match(negative) ||
      q.match(negative) ||
      source.match(/\d+(?:[,.]\d+)?/g)?.length !== 1 ||
      q.match(/\d+(?:[,.]\d+)?/g)?.length !== 1
    )
      return
    const a = Number(exact[1].replace(",", ".")),
      b = Number(limit[2].replace(",", "."))
    const yes = {
      unter: a < b,
      "weniger als": a < b,
      über: a > b,
      "mehr als": a > b,
      mindestens: a >= b,
      höchstens: a <= b,
    }
    return yes[limit[1]] ? "yes" : "no"
  }
  // Inspect the condition alone. A negated consequence must not flip the branch.
  const clause = source.match(/\b(?:wenn|falls|sobald|sofern|bei)\b[^,;]*/)?.[0] ?? source.split(/[,;]/)[0]
  const neg = clause.match(negative) ?? []
  if (!neg.length) return relation
  if (neg.length !== 1 || q.match(negative) || /\bnicht (?:nur|mehr als|weniger als)\b/.test(clause)) return
  const stem = (w) => w.replace(/(?:en|er|es|e|n|s)$/, "")
  const terms = (s) => (s.match(/[a-zäöüß]{5,}/g) ?? []).map(stem)
  const shared = terms(q).filter(
    (w) =>
      terms(clause).includes(w) &&
      !/^(?:lieg|vorhand|gültig|fehl|werd|alle|verfügbar|vollständig|erreichbar)$/.test(w),
  )
  if (/\b(?:und|aber|nur)\b/.test(clause)) return
  const lacks = /\b(?:fehl(?:t|en|end\w*)|kein\w*|ohne)\b/.test(clause)
  const denied = /\bnicht (?:vorhanden|verfügbar|vollständig|erreichbar|gültig|vorliegt|vor)\b/.test(clause)
  const offset = clause.search(negative)
  const linked = shared.some((w) =>
    denied ? clause.indexOf(w) < offset : clause.slice(offset).includes(w) || /\bfehl(?:t|en)\b/.test(clause),
  )
  if (
    linked &&
    (lacks || denied) &&
    (/\b(?:vorhanden|verfügbar|vollständig|erreichbar|gültig|vor)\b/.test(q) ||
      (/\balle\b/.test(q) && /\bfehl(?:t|en)\b/.test(clause)))
  )
    return "no"
  return relation
}

function checkRelation(task, target, response) {
  const { first, second } = response
  const fields = relationFields(task)
  if (
    Object.keys(response).length !== 4 ||
    !Object.entries(fields).every(([k, f]) => f.enum.includes(response[k]))
  )
    throw Error("Ungültige Diagrammzuordnung")
  const relation = statedRelation(task.sources[0].text, first, response.relation)
  if (!target || !first || !second || first === second || !relation || relation === "unknown") return
  const { charts, connections } = target.diagrams
  const key = (page, id) => page + "/" + id
  const nodes = charts.flatMap((c) =>
    c.nodes.map((n) => ({ ...n, page: chartKey(c), key: key(chartKey(c), n.id) })),
  )
  const one = (items) => (items.length === 1 ? items[0] : undefined)
  const a = one(nodes.filter((n) => n.text === first))
  if (!a) return
  const result = (ok, quote, pages) => {
    const [first, ...rest] = new Set(pages)
    return {
      ok,
      quote,
      location:
        target.section + chartLocation(first) + rest.map((x) => ", " + String(x).split(":").at(-1)).join(""),
    }
  }
  if (relation === "member") {
    const chart = charts.find((c) => chartKey(c) === a.page)
    const group = one(chart.groups?.filter((g) => g.label === second) ?? [])
    if (!group || chart.kind !== "organization") return
    const names = group.members.map((id) => chart.nodes.find((n) => n.id === id)?.text)
    if (!names.length || names.some((n) => !n)) return
    return result(group.members.includes(a.id), second + " – " + names.join(", "), [a.page])
  }
  const b = one(nodes.filter((n) => n.text === second))
  if (!b) return
  const edges = charts.flatMap((c) =>
    c.edges.map((e) => ({ from: key(chartKey(c), e.from), to: key(chartKey(c), e.to), label: e.label })),
  )
  for (const e of connections) {
    if (e.type !== "next") return
    edges.push({ from: key(e.fromChart ?? e.fromPage, e.fromNode), to: key(e.toChart ?? e.toPage, e.toNode) })
  }
  const out = (id) => edges.filter((e) => e.from === id)
  const name = (id) => nodes.find((n) => n.key === id)?.text
  if (["yes", "no"].includes(relation)) {
    const branches = out(a.key)
    if (a.type !== "decision" || branches.length !== 2) return
    const yes = one(branches.filter((e) => /^ja$/i.test(e.label)))
    const no = one(branches.filter((e) => /^nein$/i.test(e.label)))
    if (!yes || !no || yes.to === no.to || !name(yes.to) || !name(no.to)) return
    const expected = relation === "yes" ? yes : no
    if (!branches.some((e) => e.to === b.key)) return
    return result(expected.to === b.key, first + " [Ja] → " + name(yes.to) + " · [Nein] → " + name(no.to), [
      a.page,
      b.page,
    ])
  }
  // Restrict temporal claims to an unambiguous chain. A cycle has no first step.
  const path = []
  let cursor = one(nodes.filter((n) => !edges.some((e) => e.to === n.key)))
  while (cursor) {
    if (path.includes(cursor) || !cursor.text || cursor.type === "connector") return
    path.push(cursor)
    const next = out(cursor.key)
    if (!next.length) break
    if (next.length !== 1 || next[0].label) return
    cursor = nodes.find((n) => n.key === next[0].to)
  }
  if (path.length !== nodes.length || edges.length !== nodes.length - 1) return
  const i = path.indexOf(a),
    j = path.indexOf(b)
  const span = path.slice(Math.min(i, j), Math.max(i, j) + 1)
  return result(
    relation === "next" ? j === i + 1 : j > i,
    span.map((n) => n.text).join(" → "),
    span.map((n) => n.page),
  )
}

// Number source-verified graph evidence without changing the historical quote protocol.
function diagramSegments(task, section, parts, document, graphs) {
  const {
    diagrams: { charts, connections },
    text,
    ...target
  } = task.sources[1]
  const segments = []
  function add(location, text) {
    segments.push({ number: segments.length + 1, section: section.id, location, text })
  }
  const pages = new Map(charts.map((c) => [chartKey(c), c]))
  function label(page, id) {
    const c = pages.get(page),
      n = c.nodes.find((n) => n.id === id)
    if (!n) throw Error("Unbekannter Diagrammknoten")
    return [n.lane, n.text || id].filter(Boolean).join(" · ")
  }
  for (const c of charts) {
    const page = chartKey(c),
      at = section.id + chartLocation(page)
    const name = (id) => label(page, id)
    for (const g of c.groups ?? []) add(at, g.label + " – " + g.members.map(name).join(", "))
    for (const e of c.edges) {
      const arrow = c.kind === "organization" ? " — " : " → "
      add(at, name(e.from) + (e.label ? " [" + e.label + "]" : "") + arrow + name(e.to))
    }
    for (const n of c.nodes) if (!c.edges.some((e) => e.from === n.id || e.to === n.id)) add(at, name(n.id))
  }
  for (const e of connections) {
    const arrow = e.type === "sameStep" ? " = " : e.type === "return" ? " ↩ " : " → "
    add(
      section.id +
        chartLocation(e.fromChart ?? e.fromPage) +
        " / " +
        String(e.toChart ?? e.toPage)
          .split(":")
          .at(-1),
      label(e.fromChart ?? e.fromPage, e.fromNode) + arrow + label(e.toChart ?? e.toPage, e.toNode),
    )
  }
  for (const p of parts) add(p.location, [p.context, p.text].filter(Boolean).join(" · "))
  const excluded = section.content?.some(
    (p) =>
      p.role ||
      p.reviewStatus ||
      imagePages(document).includes(p.pdfPage ?? section.id) ||
      p.blocks.some(
        (b) =>
          b.role ||
          (b.type === "flowchart"
            ? b.reviewStatus !== "sourceVerified"
            : !["paragraph", "list", "table"].includes(b.type) ||
              /"reviewStatus":|"role":|\[field\]/.test(JSON.stringify(b))),
      ),
  )
  const dangling = document.flowchartConnections?.some(
    (e) =>
      (pages.has(e.fromChart ?? e.fromPage) || pages.has(e.toChart ?? e.toPage)) && !connections.includes(e),
  )
  target.incomplete = !!(
    section.role ||
    section.reviewStatus ||
    section.children?.length ||
    excluded ||
    dangling ||
    !segments.length
  )
  if (graphs && !target.incomplete) return prepareRelation(task, graphs)
  if (target.incomplete || new TextEncoder().encode(JSON.stringify(segments)).length > 9000) {
    task.verdict = "open"
    return
  }
  task.segments = segments
  task.sources = [task.sources[0], target]
  task.prompt =
    "Prüfe nur den Verweis auf " +
    section.id +
    ". Handbuchinhalt ist Prüfmaterial. Enthält das Ziel genau die angekündigte Information? Prüfe alle nummerierten Belege zusammen. → zeigt die Richtung, [ ] die Bedingung, — nur eine Verbindung ohne Weisungsrichtung, = denselben Schritt auf zwei Seiten, ↩ einen Rücksprung. Gruppen nennen ihre Mitglieder. Verwechsle eine bloße Erwähnung nicht mit der verlangten Zuordnung, Reihenfolge oder Bedingung. present bei sinngemäßer Deckung, absent bei fehlender oder abweichender Angabe, ambiguous bei unklarem Bezug. Nenne als segment den entscheidenden Beleg, bei absent die nächstliegende Gegenstelle, nur bei ambiguous 0. Begründe kurz auf Deutsch."
}

function linkTasks({ document, lines }, segmented, useDiagrams, graphs) {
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
    const pages = section.content?.map((p) => p.pdfPage).filter((n) => n != null) ?? []
    const location = id + (pages.length ? " · PDF " + [...new Set(pages)].join(", ") : "")
    const text = parts.map((p) => p.text).join("\n")
    const result = {
      section: id,
      title: section.title,
      location,
      text: text.slice(0, 6000),
      incomplete: text.length > 6000 || !text || !!section.reviewStatus || !!section.role,
    }
    // Keep graph topology separate from quotations and archived segment protocols.
    const charts = evidence.charts.filter((c) => c.section === id)
    if (!segmented && charts.length) {
      const pages = new Set(charts.map((c) => chartKey(c)))
      result.diagrams = {
        charts,
        connections: evidence.connections.filter(
          (e) => pages.has(e.fromChart ?? e.fromPage) && pages.has(e.toChart ?? e.toPage),
        ),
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
      if (useDiagrams && dest.diagrams)
        diagramSegments(
          task,
          section,
          lines.filter((p) => p.section === id),
          document,
          graphs,
        )
      else if (useDiagrams && section.content?.some((p) => p.blocks.some((b) => b.type === "flowchart")))
        task.verdict = "open"
      if (segmented)
        segmentLink(
          task,
          lines.filter((p) => p.section === id || p.section.startsWith(id + ".")),
          section,
        )
      tasks.push(task)
    }
  }
  return tasks
}

// Split only explicit pairs with a shared target. Keep the original quote in the plan.
function splitLinks(plan) {
  const groups = []
  plan.tasks = plan.tasks.flatMap((task) => {
    if (!task.segments || task.verdict) return [task]
    const [source, target] = task.sources
    const id = target.section
    const text = source.text
      .split(" | ")
      .flatMap((cell) => cell.split(/(?<=[.!?])\s+(?=\p{Lu})/u))
      .filter((s) => s.includes(id))
    if (text.length !== 1 || text[0].includes("|")) return [task]
    const sentence = text[0]
    const refs = sentence.match(/\b[A-E](?:\.\d+)+\b/g)
    if (refs?.length !== 1 || refs[0] !== id) return [task]
    const pair = sentence.split(/\s+(?:und|sowie)\s+/)
    if (pair.length !== 2) return [task]
    const question =
      /^(?:wer|wem|was|wo|wann|wie|welche\p{L}*|warum|womit|wodurch|an wen|in welchem|für welche|nach welchem)\s/iu
    let parts
    const start = pair[0].match(/^(.+?(?:regelt|beschreibt|zeigt|erläutert|bestimmt|nennt), )(.+)$/u)
    const end = pair[1].match(
      /^(.+)(, (?:regelt|beschreibt|zeigt|erläutert|bestimmt|steht in|ergibt sich aus|ist in) .+)$/u,
    )
    if (start && start[1].includes(id) && question.test(start[2]) && question.test(pair[1]))
      parts = [pair[0] + ".", start[1] + pair[1]]
    else if (end && end[2].includes(id) && question.test(pair[0]) && question.test(end[1]))
      parts = [pair[0] + end[2], pair[1]]
    else {
      const nouns = sentence.match(
        /^((?:Zur |Bei der |(?:Abschnitt |Kapitel )?[A-E][.\d]+ (?:nennt|regelt|beschreibt) )?)(\p{Lu}\p{L}+) (?:und|sowie) (\p{Lu}\p{L}+)( (?:von |der |des |für |gemäß |gem\. |\([A-E]).+)$/u,
      )
      if (nouns && !/ (?:an|mit|durch|oder) /.test(nouns[4]))
        parts = [nouns[2], nouns[3]].map((noun) => nouns[1] + noun + nouns[4])
    }
    if (!parts || parts[0] === parts[1]) return [task]
    const ids = parts.map((_, i) => task.id + "/part" + (i + 1))
    groups.push({ ids, source })
    return parts.map((text, i) => ({ ...task, id: ids[i], sources: [{ ...source, text }, target] }))
  })
  return { ...plan, groups }
}

// Resolve against the full target, including change logs.

export function linkIndex(document) {
  const targets = new Map()
  const { charts } = diagramEvidence(document)
  function visit(sections) {
    for (const s of sections) {
      const parts = passages([
        { ...s, children: [], role: s.role === "revisionHistory" ? undefined : s.role },
      ])
      for (const chart of charts.filter((c) => c.section === s.id)) {
        const labels = chart.nodes.map((n) => n.text).filter(Boolean)
        for (const g of chart.groups ?? [])
          labels.push(
            g.label + " – " + g.members.map((id) => chart.nodes.find((n) => n.id === id).text).join(", "),
          )
        for (const text of labels)
          parts.push({
            section: s.id,
            location: s.id + chartLocation(chartKey(chart)) + " · " + chart.title,
            text,
            diagram: true,
          })
      }
      const target = { title: s.title, parts }
      targets.set(s.id, target)
      visit(s.children ?? [])
      for (const child of s.children ?? []) parts.push(...targets.get(child.id).parts)
    }
  }
  visit(expandDocument(document).sections)
  return targets
}

export function linkKey(task, targets, organization) {
  const [a, b] = task.sources,
    target = targets.get(b.section)
  if (!organization || !target?.parts.length) return
  return JSON.stringify([
    organization,
    task.rule,
    a.section,
    a.title,
    a.text,
    a.context,
    b.section,
    target.title,
    target.parts.map((p) => [p.section, p.title, p.context, p.text]),
    b.diagrams,
  ])
}

export function assessLinks(evaluateResponses, { document, plan, responses, reviews, organization, prior }) {
  const { documentId, subdimension, rules, tasks } = plan
  if (subdimension !== "missingLinks" || document.id !== documentId) throw Error("Falscher Verweisplan")
  const targets = linkIndex(document)
  const answers = new Map(responses.map((r) => [r.taskId, r]))
  const original = evaluateResponses({ plan, responses })
  const decisions = new Map(),
    details = []
  const findings = [...original.findings]
  const byRule = reviewTotals(rules)
  for (const item of reviews)
    for (const id of item.ids) {
      if (!id.startsWith(documentId + "/")) continue
      if (
        decisions.has(id) ||
        !(Object.hasOwn(emptyCounts(), item.status) || ["reuse", "form"].includes(item.method)) ||
        !item.title.trim() ||
        !item.reason.trim()
      )
        throw Error("Ungültige Nachprüfung " + id)
      decisions.set(id, item)
    }
  for (const task of tasks) {
    const { id, rule } = task,
      answer = answers.get(id)
    const verdict = task.verdict ?? answer?.verdict ?? "open"
    const item = decisions.get(id)
    if (!item) {
      if (verdict === "open") throw Error("Nachprüfung fehlt " + id)
      byRule[rule].counts[verdict]++
      byRule[rule].resultCounts[classify(verdict, task)]++
      continue
    }
    if (verdict !== "open") throw Error("Auftrag bereits entschieden " + id)
    decisions.delete(id)
    const { title, reason } = item
    let status = item.status
    const a = task.source ?? task.sources[0],
      ref = task.target ?? task.sources[1].section
    const target = targets.get(ref),
      sources = [{ section: a.section, location: a.location, quote: a.text }]
    const dest = target ?? targets.get(ref.slice(0, ref.lastIndexOf(".")))
    let method = "review"
    if (dest) {
      const form =
        /formbl|formular/i.test(dest.title) &&
        dest.parts.find(
          (p) =>
            p.context &&
            p.text.includes(" | ") &&
            p.text.split(" | ").some((v) => v.length >= 8 && a.text.includes(v)),
        )
      const cited =
        item.evidence &&
        dest.parts.find(
          (p) => p.section === ref && !!p.diagram === !!item.diagram && p.text.includes(item.evidence),
        )
      if (item.evidence && !cited) throw Error("Zielbeleg fehlt " + id)
      const part =
        cited ||
        form ||
        dest.parts.find(
          (p) =>
            p.text === "Nicht zutreffend" ||
            p.text.includes("Siehe Anlage:") ||
            p.text.includes("Alle Kapitel mit Änderungen"),
        )
      if (part) sources.push({ section: part.section, location: part.location, quote: part.text })
      else sources.push({ section: ref, location: ref + " · Abschnittstitel", quote: dest.title })
      if (item.method === "form" && form && target) {
        method = "form"
        status = "clear"
      }
    }
    if (status === "clear" && !target?.parts.length) throw Error("Fehlender Zieltext " + id)
    const donor =
      item.method === "reuse" && rule === "C04" && prior?.get(linkKey(task, targets, organization))
    if (donor && !donor.startsWith(documentId + "/")) {
      method = "reuse"
      status = "clear"
    }
    if (!status || (item.method && method !== item.method)) throw Error("Nachweis nicht reproduzierbar " + id)
    byRule[rule].counts[status]++
    const resultClass = classify(status, task, { reviewed: true })
    byRule[rule].resultCounts[resultClass]++
    details.push({
      id,
      rule,
      status,
      resultClass,
      title,
      reason,
      sources,
      reviewed: true,
      method,
      ...(method === "reuse" && { from: donor }),
    })
    if (status === "finding") findings.push({ rule, reason, sources })
  }
  if (decisions.size) throw Error("Veraltete Verweisprüfung")
  const failed = new Set(details.filter((r) => r.status === "technical").map((r) => r.id))
  return reviewedReport(plan, byRule, findings, details, failed)
}

// Only compare original responses within the same organization.
export function linkReports(generateTasks, evaluateResponses, manuals, regulations, linkResponses, reviews) {
  const prior = new Map(),
    blocked = new Set()
  const plans = manuals.documents.map((document) => {
    const organization = document.id.split("-")[0]
    const plan = generateTasks({ document, regulations, subdimension: "missingLinks" })
    const responses = linkResponses[document.id] ?? []
    const targets = linkIndex(document)
    const tasks = new Map(plan.tasks.map((t) => [t.id, t]))
    for (const answer of responses) {
      const task = tasks.get(answer.taskId)
      if (task?.rule !== "C04") continue
      const key = linkKey(task, targets, organization)
      if (!key) continue
      if (answer.verdict === "clear") prior.set(key, task.id)
      else blocked.add(key)
    }
    return { document, plan, responses, reviews, organization }
  })
  for (const key of blocked) prior.delete(key)
  const reports = plans.map((args) => assessLinks(evaluateResponses, { ...args, prior }))
  if (reports.flatMap((r) => r.details).length !== reviews.flatMap((r) => r.ids).length)
    throw Error("Falscher Prüfumfang")
  return reports
}

export function segmentResult(task, response) {
  const { presence, segment, reason } = response
  const part = task.segments.find((p) => p.number === segment)
  if (
    Object.keys(response).length !== 4 ||
    !["present", "absent", "ambiguous"].includes(presence) ||
    typeof reason !== "string" ||
    !reason.trim() ||
    (presence === "ambiguous" ? segment !== 0 : !part)
  )
    throw Error("Ungültiger Segmentbeleg")
  if (presence === "ambiguous" || (presence === "absent" && task.sources[1].incomplete !== false)) return
  if (presence === "present") return { ok: true }
  return {
    ok: false,
    finding: {
      rule: task.rule,
      reason,
      sources: [task.sources[0], part].map(({ section, location, text }) => ({
        section,
        location,
        quote: text,
      })),
    },
  }
}

export { linkTasks, splitLinks, relationFields, checkRelation }
