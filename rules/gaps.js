import { blockLocation, passageId, cellText, imagePages, diagramEvidence } from "./shared.js"

export const DESCRIPTIONS = {
  H01: [
    "Unvollständige Listen, Tabellen und Diagramme",
    "Sind die angekündigten Inhalte vollständig vorhanden?",
    "Geprüft werden die Anzahl der Listeneinträge und Diagramme sowie die Belegung der angekündigten Tabellenfelder. Untergliederungen und verknüpfte Fortsetzungen werden berücksichtigt. Auch „N/Z“ zählt als Eintrag.",
  ],
  H02: [
    "Fehlende Zahlen- und Grenzwerte",
    "Fehlen erforderliche Zahlenwerte oder bleiben Grenzwerte ohne Zuordnung?",
    "Geprüft werden kurze Fallunterscheidungen, die als vollständig angekündigt sind. Zuständigkeiten sind ausgenommen.",
  ],
}

export const RULES = {
  H01: "Unvollständige angekündigte Inhalte. Prüfe die angekündigte Anzahl von Listeneinträgen oder Diagrammen und die Belegung ausdrücklich angekündigter Tabellenfelder.",
  H02: "Fehlende quantitative Festlegungen. Prüfe ausdrücklich benötigte Zahlenwerte und unzugeordnete Grenzwerte in ausdrücklich vollständigen Fallunterscheidungen.",
}
export const MODES = { H01: "local", H02: "mixed" }

export const GAP_CONCLUSIONS = { compatible: "clear", uncertain: "open", missing: "finding" }

const continuation = (block) => /\bFortsetzung\b/i.test(block.title)

function ambiguousDiagrams(document, units) {
  const { connections } = diagramEvidence(document)
  const seen = new Set()
  for (const [i, { block, page }] of units.entries()) {
    const content = [block.nodes, block.edges ?? []].map((parts) =>
      parts.map((p) => JSON.stringify(p)).sort(),
    )
    const key = JSON.stringify(content)
    if (seen.has(key)) return true
    seen.add(key)
    if (!continuation(block)) continue
    if (
      !i ||
      !connections.some(
        (link) =>
          (link.type === "sameStep" || link.type === "next") &&
          (link.fromChart ?? link.fromPage) === units[i - 1].page &&
          (link.toChart ?? link.toPage) === page,
      )
    )
      return true
  }
  return false
}

// H01 checks a bounded, explicitly announced unit. It never infers a norm.
function announcedUnits(document, lines) {
  const tasks = []
  const numbers = [
    "null",
    "eins",
    "zwei",
    "drei",
    "vier",
    "fünf",
    "sechs",
    "sieben",
    "acht",
    "neun",
    "zehn",
    "elf",
    "zwölf",
  ]
  const index = new Map(lines.map((p) => [p.id, p]))
  const cite = (section, location, quote) => ({ section, location, quote })
  function visit(s) {
    if (s.role || s.reviewStatus) return
    const cells = (s.content ?? []).flatMap((page) =>
      page.blocks.map((block, i) => ({
        block,
        page: page.pdfPage ?? s.id + ":" + (i + 1),
        location: blockLocation(s.id, page.pdfPage, page.blockNumbers?.[i] ?? i + 1),
        source: index.get(passageId(s.id, page.pdfPage, page.blockNumbers?.[i] ?? i + 1, 1)),
        unsafe:
          page.role ||
          page.reviewStatus ||
          block.role ||
          (block.reviewStatus && !(block.type === "flowchart" && block.reviewStatus === "sourceVerified")),
      })),
    )
    const marked = (document.source?.imageReview ?? []).filter((g) => g.section === s.id)
    const images = [
      ...new Set([
        ...marked.flatMap((g) => g.pages ?? [g.section]),
        ...(s.content ?? []).map((p) => p.pdfPage).filter((p) => imagePages(document).includes(p)),
      ]),
    ]
    for (const [i, cell] of cells.entries()) {
      if (!cell.source || cell.block.type !== "paragraph" || cell.unsafe) continue
      const { source } = cell,
        text = source.text.trim()
      if (
        /\b(?:beispielsweise|mindestens|höchstens|maximal|optional|etwa|bis zu|unter anderem|nicht(?!-)|keine|oder alternativ)\b|z\.\s?B\.|\?$/i.test(
          text,
        )
      )
        continue
      const task = { id: [document.id, "H01", source.id].join("/"), rule: "H01", section: s.id, source }
      const refs = [cite(s.id, source.location, source.text)]
      function finish(status, reason) {
        tasks.push({
          ...task,
          verdict: status === "technical" || status === "notice" ? "open" : status,
          assessment: { rule: "H01", status, title: s.id + " · " + s.title, reason, sources: refs },
        })
      }
      const rest = cells.slice(i + 1),
        next = rest[0]?.block
      if (images.length && /nachfolgend\w* .*?(?:Beispiel|Formblätter)/i.test(text)) {
        finish(
          "technical",
          images.includes(s.id)
            ? "Die angekündigten Beispiele sind nur als Bild erfasst und nicht maschinell prüfbar."
            : "Die angekündigten Beispiele sind nur als Bild erfasst. Inhalt auf PDF-Seite " +
                images.join(", ") +
                " nicht maschinell prüfbar.",
        )
        continue
      }
      const counts = [
        ...text.matchAll(
          /(?<![\p{L}.\d-])(\d{1,2}|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)\s+(?:\p{Ll}+\s+)?(\p{Lu}\p{L}+)/gu,
        ),
      ]
      const match = counts.at(-1)
      const diagram =
        match &&
        /^(?:(?:Flussdiagramme|Ablaufdiagramme|Diagramme|Schaubilder)n?)$/.test(match[2]) &&
        /nachfolgend|folgend|hierzu|untenstehend/i.test(text)
      const list =
        match &&
        /:\s*$/.test(text) &&
        /beschreibt|nennt|umfasst|besteht aus|folgend|gliedert|enthält|unterscheidet|führt|zeigt/i.test(text)
      const tableIndex = next?.type === "paragraph" && !/Tabelle|:$/.test(next.text) ? 1 : 0
      const tableCell = rest[tableIndex]
      const table = /(?:nachfolgend|folgend)\w* Tabelle\b/i.test(text) && tableCell?.block.type === "table"
      if (!diagram && !list && !table) continue
      const expected = match && (Number(match[1]) || numbers.indexOf(match[1]))
      if (list || diagram) {
        if (
          counts.length !== 1 ||
          expected < 2 ||
          /^(?:Tage|Jahre|Monate|Stunden|Personen|Minuten|Wochen)/.test(match[2])
        )
          continue
        const units = diagram ? rest.filter((c) => c.block.type === "flowchart") : rest.slice(0, 1)
        if (!diagram && next?.type !== "list") continue
        const items = diagram
          ? units.map((c) => c.block.title ?? s.title)
          : next.items.map((x) => (typeof x === "string" ? x : x.text))
        if (
          images.length ||
          rest.some(
            (c) => c.unsafe || (c.block.type === "flowchart" && c.block.reviewStatus !== "sourceVerified"),
          ) ||
          (diagram && units.some((c) => !c.block.nodes?.length)) ||
          (!diagram && /"role":|"reviewStatus":|\[field\]/.test(JSON.stringify(next)))
        ) {
          finish("technical", "Die angekündigte Einheit enthält nicht auswertbare oder ungeprüfte Inhalte.")
          continue
        }
        if (
          !items.length ||
          items.some((x) => !x?.trim()) ||
          (!diagram &&
            (next.start > 1 ||
              next.items.some((x) => x.children?.length) ||
              rest[1]?.block.type === "list")) ||
          (diagram && new Set(units.map((c) => c.page)).size !== units.length)
        ) {
          finish("notice", "Die Grenzen oder Gliederung der angekündigten Einheit sind nicht eindeutig.")
          continue
        }
        for (const [j, name] of items.entries())
          refs.push(cite(s.id, diagram ? units[j].location : units[0].location + " · Punkt " + (j + 1), name))
        const ambiguous =
          items.length > expected ||
          items.some((x) => /^(?:siehe|vgl\.)|\bweitere siehe\b/i.test(x)) ||
          (diagram
            ? ambiguousDiagrams(document, units)
            : new Set(items.map((x) => x.trim().toLowerCase())).size !== items.length ||
              items.some((x) => /\bFortsetzung\b/i.test(x))) ||
          (items.length < expected &&
            (s.children?.length ||
              rest.some((c) => !diagram && c.block !== next) ||
              (!diagram && (next.style !== "ordered" || items.some((x) => /\b(?:und|sowie)\b|;/.test(x))))))
        if (ambiguous || items.length !== expected) {
          finish(
            ambiguous ? "notice" : "finding",
            "Angekündigt sind " +
              expected +
              ", erfasst sind " +
              items.length +
              (diagram ? " Diagrammblöcke." : " Haupteinträge.") +
              (ambiguous ? " Die Zuordnung ist unklar." : ""),
          )
        } else if (diagram) {
          finish(
            "clear",
            "Wie angekündigt sind " +
              expected +
              " Diagramme vorhanden." +
              (units.some((c) => continuation(c.block))
                ? " Die Fortsetzungen sind mit dem jeweils vorherigen Diagramm verknüpft."
                : ""),
          )
        } else finish("clear", "Die Liste enthält wie angekündigt " + expected + " Haupteinträge.")
        continue
      }
      if (table) {
        const { columns, rows } = tableCell.block
        if (!columns?.length || !rows.length || /sofern|gegebenenfalls|falls zutreffend|ggf\./i.test(text))
          continue
        const words = text.toLowerCase().split(/[^\p{L}\d]+/u)
        const fields = columns.flatMap((name, j) =>
          j &&
          typeof name === "string" &&
          name.length >= 3 &&
          words.some((w) =>
            [name.toLowerCase(), name.toLowerCase() + "en", name.toLowerCase() + "n"].includes(w),
          )
            ? [j]
            : [],
        )
        if (!fields.length) continue
        if (new Set(columns).size !== columns.length) {
          finish("notice", "Die Spalten sind nicht eindeutig bezeichnet.")
          continue
        }
        if (
          tableCell.unsafe ||
          rest[0].unsafe ||
          images.length ||
          /"role":|"reviewStatus":|\[field\]/.test(JSON.stringify(rows))
        ) {
          finish("technical", "Die Tabelle enthält nicht auswertbare Felder oder Bildteile.")
          continue
        }
        const names = fields.map((j) => columns[j]).join(", ")
        const blanks = [],
          uncertain = []
        for (const [k, row] of rows.entries()) {
          if (
            !row[0]?.trim?.() ||
            row.length !== columns.length ||
            row.some((x) => x != null && typeof x !== "string")
          ) {
            uncertain.push(k)
            continue
          }
          for (const j of fields) {
            if (!row[j]?.trim()) blanks.push(k)
            else if (/^(?:[-–—]|N\.?N\.?|\?)$/i.test(row[j].trim())) uncertain.push(k)
          }
        }
        const affected = [...new Set([...blanks, ...uncertain])]
        for (const k of affected)
          refs.push(cite(s.id, tableCell.location + " · Zeile " + (k + 1), rows[k].map(cellText).join(" | ")))
        refs.push(cite(s.id, tableCell.location, columns.join(" | ")))
        if (
          uncertain.length ||
          (blanks.length &&
            (!/\b(?:je|jede\w*|alle\w*)\b/i.test(text) ||
              rest.length !== tableIndex + 1 ||
              s.children?.length))
        )
          finish("notice", "Zuordnung oder Ausnahme für " + names + " in den markierten Zeilen klären.")
        else if (blanks.length)
          finish("finding", "Für jede Zeile angekündigt, aber nicht durchgehend ausgefüllt: " + names + ".")
        else finish("clear", "In allen " + rows.length + " Zeilen ist „" + names + "“ ausgefüllt.")
        continue
      }
    }
    s.children?.forEach(visit)
  }
  document.sections.forEach(visit)
  return tasks
}

// H02: compare only explicit limits. Absence needs complete evidence.
function quantitativeRow(task, status, reason, proof) {
  const sources = [task.source, proof]
    .filter(Boolean)
    .map(({ section, location, text }) => ({ section, location, quote: text }))
  return { rule: "H02", status, title: task.section + " · " + task.source.title, reason, sources }
}

function quantitativeTasks(document, lines) {
  const tasks = []
  const inaccessible =
    imagePages(document).length > 0 ||
    /"reviewStatus":|"role":|"type":"flowchart"|\[field\]/.test(JSON.stringify(document.sections))
  const quantity =
    /(?:festgelegt|vorgegeben|definiert|vorgeschrieben|vereinbart|maßgeblich)\p{L}*\s+((?:\p{L}+\s+)?\p{L}*(?:frist|intervall(?:s|es)?|(?:grenz|schwellen|höchst|mindest)wert(?:es|s)?|obergrenze|untergrenze|toleranz|dauer|abstand(?:es|s)?))\b/iu
  const comparator =
    /(?<!\p{L})(weniger als|mehr als|höchstens|mindestens|unter|über|bis einschließlich|ab)\s+(\d+(?:[.,]\d+)?)\s*(Tag(?:e[n]?)?|Stunden?|Minuten?|Monaten?|Wochen?|Jahr(?:e[n]?)?|kg|mm|bar|°C|%)(?!\p{L})/giu
  for (const source of lines) {
    const text = source.text
    if (/(?:\?|z\.\s?B\.|beispielsweise|Beispiel:|siehe Abschnitt|gemäß Kapitel)/i.test(text)) continue
    const task = {
      id: [document.id, "H02", source.id].join("/"),
      rule: "H02",
      section: source.section,
      source,
    }
    function finish(status, reason, proof) {
      tasks.push({
        ...task,
        verdict: ["finding", "clear"].includes(status) ? status : "open",
        assessment: quantitativeRow(task, status, reason, proof),
      })
    }
    const limits = [...text.matchAll(comparator)]
    if (
      limits.length === 2 &&
      /(?:gilt|gelten|erfasst|deckt|umfasst|regelt)/i.test(text) &&
      /(?:alle|jede\p{L}*|sämtliche\p{L}*)\s+(?:\p{L}*(?:dauer|zeiten|werte|fälle|mengen|drücke|temperaturen|gewichte|fristen|längen|abstände|stufen|lasten))\b/iu.test(
        text,
      )
    ) {
      const [a, b] = limits
      const unit = (m) => m[3].toLowerCase().replace(/(?:en|e)$/, "")
      const low = (m) => /^(?:unter|weniger als|höchstens|bis einschließlich)$/i.test(m[1])
      if (low(a) === low(b) || a[2] !== b[2] || unit(a) !== unit(b)) continue
      const edge = a[2] + " " + a[3]
      const inclusive = limits.filter((m) => /^(?:höchstens|mindestens|bis einschließlich|ab)$/i.test(m[1]))
      if (/nicht |außer|ausgenommen|sonst|andernfalls|genau |je nach/i.test(text) || inclusive.length === 2)
        finish("notice", "Geltungsbereich am Grenzwert " + edge + " klären.")
      else if (inclusive.length) finish("clear", "Der Grenzwert ist durch „" + inclusive[0][0] + "“ erfasst.")
      else if (
        /\b(?:oder|zwischen|ausnahme|falls|sofern|abweichend|siehe|gemäß)\b/i.test(text) ||
        text.split(a[2]).length > 3
      )
        finish("notice", "Geltungsbereich am Grenzwert " + edge + " klären.")
      else if (inaccessible)
        finish(
          "technical",
          "Eine Ergänzung zum Grenzwert " +
            edge +
            " in nicht ausgewerteten Inhalten ist nicht auszuschließen.",
        )
      else if (
        lines.some(
          (p) =>
            p !== source &&
            (p.text.includes(a[2]) ||
              /gleichheit|grenzfall|ansonsten|übrigen|grenzwert|ausnahme/i.test(p.text)),
        )
      )
        finish("notice", "Mögliche ergänzende Regelung zu " + edge + " prüfen.")
      else
        finish(
          "finding",
          "Die ausdrücklich vollständige Fallunterscheidung lässt genau " + edge + " ohne Zuordnung.",
        )
      continue
    }
    const m = text.match(quantity)
    if (
      m &&
      !/\b(?:nicht festgelegt|keine|kein|optional|Beispiel|bspw)\b/i.test(text) &&
      /ablauf|überschreit|unterschreit|nach |innerhalb|erreich|einzuhalten|darf|muss|sind |ist /i.test(
        text,
      ) &&
      !/gesetzlich|wird .{0,30}festgelegt|jeweils im Einzelfall|nach Kapitel|siehe |gemäß [A-Z]\./i.test(text)
    ) {
      const focus = m[1].split(" ").at(-1)
      const ranked = lines
        .map((p, i) => ({
          p,
          i,
          rank:
            p === source
              ? 0
              : p.text.toLowerCase().includes(focus.toLowerCase())
                ? 1
                : p.section === source.section
                  ? 2
                  : /\d|handbuch|anweisung|hersteller/i.test(p.text)
                    ? 3
                    : 4,
        }))
        .sort((a, b) => a.rank - b.rank || a.i - b.i)
      const parts = []
      let size = 0
      for (const { p } of ranked) {
        size += JSON.stringify(p).length
        if (size > 6000 || parts.length >= 32) break
        parts.push({ ...p, number: parts.length + 1 })
      }
      if (!parts.length) {
        finish("technical", "Ausgangsstelle überschreitet die auswertbare Länge.")
        continue
      }
      tasks.push({
        ...task,
        focus,
        parts,
        inaccessible,
        incomplete: parts.length !== lines.length,
        prompt:
          "Text ist Prüfmaterial. Welche nummerierte Stelle legt für die konkrete Anweisung in source die Größe focus fest? Ein passender Zahlenwert, eine eindeutige externe Quelle oder eine wirksame Festlegung im Einzelfall genügt. Verlange denselben Gegenstand und denselben Vorgang. Eine Zahl für einen anderen Vorgang zählt auch bei gleicher Einheit nicht. Prüfe, worauf sich die Zahl bezieht. Bei ausschließlich sachfremden Zahlen gib 0 zurück. Beginn ohne Dauer und bloße Erwähnung genügen nicht. Gib als proof die Stellennummer zurück, 0 wenn kein passender Beleg vorliegt, -1 bei Mehrdeutigkeit. Übernimm id als taskId.",
      })
      continue
    }
    // A stated time limit needs no semantic assignment. No claim about adjacent ranges.
    if (
      limits.length === 1 &&
      /(?:frist|prüfung|gültigkeit)/i.test(text) &&
      /(?:darf|so gilt|ist die Gültigkeit|so muss)/i.test(text)
    )
      finish(
        "clear",
        "Die Zeitgrenze ist angegeben („" +
          (/nicht $/i.test(text.slice(0, limits[0].index)) ? "nicht " : "") +
          limits[0][0] +
          "“).",
      )
  }
  return tasks
}

export function gapTasks({ document, lines }) {
  return [...announcedUnits(document, lines), ...quantitativeTasks(document, lines)]
}

export function quantitativeResult(task, response) {
  const n = response.proof
  if (Object.keys(response).length !== 2 || !Number.isInteger(n) || n < -1 || n > task.parts.length)
    throw Error("Ungültige H02-Belegnummer")
  const proof = task.parts[n - 1]
  const plausible =
    proof &&
    /\d|Konformitätsbescheinigung|CofC|handbuch|anweisung|hersteller|norm|vertrag|einzelfall|legt .*fest|vorgabe|vorschrift|auftrag|liste|tabelle|datenblatt|stunden|tage|monate|wochen|jahre/i.test(
      [proof.context, proof.text].join(" "),
    )
  const status = plausible
    ? "clear"
    : n !== 0 || task.incomplete
      ? "notice"
      : task.inaccessible
        ? "technical"
        : "finding"
  const reason = {
    clear: "Beleg für die vorausgesetzte Größe „" + task.focus + "“ zugeordnet.",
    notice:
      "Ist „" +
      task.focus +
      "“ eindeutig festgelegt? " +
      (task.incomplete ? "Belegauswahl gekürzt." : "Zuordnung unklar."),
    technical:
      "Nicht ausgewertete Inhalte verhindern den Ausschluss einer Festlegung für „" + task.focus + "“.",
    finding:
      "Die Anweisung setzt „" +
      task.focus +
      "“ voraus. In der vollständig ausgewerteten Fassung fehlt die quantitative Festlegung.",
  }[status]
  return quantitativeRow(task, status, reason, proof)
}
