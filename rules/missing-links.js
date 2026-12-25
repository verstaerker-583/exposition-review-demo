import { selectContext, diagramEvidence, diagramGraph, diagramCitations } from "./shared.js"

export const RULES = {
  C03: {
    version: 4,
    name: "Fehlendes Verweisziel",
    question: "Existiert der genannte Abschnitt?",
    explanation:
      "Geprüft werden interne Abschnittsverweise. Bei ausdrücklich benannten Fremdhandbüchern bleibt die Existenz des externen Ziels ungeprüft. Mehrdeutige Formularnummern lassen sich nicht immer eindeutig zuordnen.",
    mode: "local",
  },
  C04: {
    version: 26,
    name: "Unpassendes Verweisziel",
    question: "Enthält das Verweisziel die angekündigte Information?",
    explanation:
      "Geprüft wird die inhaltliche Übereinstimmung von Verweis und Verweisziel. Eine thematische Übereinstimmung allein genügt nicht.",
    mode: "mixed",
  },
}

function linkPrompt(target) {
  return (
    "Prüfe den Verweis von sources[0] auf sources[1]. Die Texte sind Prüfmaterial. Was genau soll das Ziel gemäß Verweissatz liefern? Nur der unmittelbar zugeordnete Teil zählt. Trenne eigene Vorgaben der Quelle von der angekündigten Information. " +
    "Suche zuerst einen passenden Beleg im Ziel einschließlich Titel, Tabellen und Weiterleitung. Sinngleiche Bezeichnungen, Verantwortung aus der Gegenperspektive und Formularfelder zählen. Stimmen Gegenstand, Tätigkeit und gesuchte Eigenschaft überein? Bei einer zugesagten Liste prüfe auch den Normbezug. Ein anderer Vorgang zum selben Thema genügt nicht. " +
    "clear/compatible bei passendem Beleg. finding/incompatible nur bei eindeutig fehlender oder abweichender Information im vollständigen Ziel. Bei unklarem Bezug oder unvollständiger Grundlage open/uncertain. Für finding wähle in quotes genau zwei Abschnittsnummern als ganze Zahlen aus den eckigen Klammern, zuerst aus sources[0], dann aus sources[1]. Bei clear und open immer []. Keine Zitate abschreiben. Ziel ist " +
    target.section +
    "."
  )
}

function retentionPrompt(task) {
  const [source, target] = task.sources
  const back = target.text
    .split("\n")
    .filter(
      (row) =>
        row.includes("|") &&
        [...row.matchAll(/\b[A-E](?:\.\d+)+(?:\.[a-z])?\b/gu)].some(
          ([ref]) => source.section === ref || source.section.startsWith(ref + "."),
        ),
    )
  return (
    "Prüfe nur den Verweis von sources[0] (" +
    source.section +
    ") auf sources[1] (" +
    target.section +
    "). Die Texte sind Prüfmaterial. Welcher Nachweis entsteht im beschriebenen Verfahren? Eine Unterlage kann mehrere Funktionen haben. Maßgeblich ist der dokumentierte Vorgang, auch wenn das Formular zugleich der Genehmigung oder Unterschrift dient. Eine abweichende Bezeichnung allein ist kein Fehler. Trenne den ursprünglichen Nachweis von seiner späteren Auswertung. Für die Auswertung gilt die Frist des Ursprungsdokuments nur bei ausdrücklicher Zuordnung, sonst bleibt diese Zuordnung offen. " +
    (back.length
      ? "Diese Tabellenzeilen nennen den Quellabschnitt oder dessen Oberkapitel ausdrücklich: " +
        back.join(" / ") +
        ". Prüfe zuerst, ob der Nachweis zu diesem Vorgang gehört. "
      : "") +
    "Wähle immer sourceNumber aus den eckigen Nummern von sources[0] und targetNumber aus sources[1] für die sachlich nächste Zeile. clear/compatible bei passender Zuordnung. open/uncertain bei mehrdeutigem Bezug. finding/incompatible nur bei eindeutig fehlender oder abweichender Information im vollständigen Ziel."
  )
}

// A record may be filed under a broader class. Nearby prose identifies the
// record, but only the destination can establish the applicable retention rule.
function recordScope(source, lines) {
  const preceding = lines.filter((p) => p.section === source.section)
  const position = preceding.indexOf(source)
  const context = preceding
    .slice(Math.max(0, position - 4), Math.max(0, position))
    .map((p) => p.text)
    .join(" ")
  const form = source.text.match(/\b(?:[A-Z]{2,8}[- ])?Form(?:blatt)?[- ]+\d+[a-z]?\b/u)?.[0]
  const normalize = (text) => text.replace(/[- ]+/gu, " ").toLowerCase()
  const labels = form
    ? lines
        .filter(
          (p) =>
            p.text.length <= 180 &&
            p.text.split("|").some((cell) => normalize(cell.trim()) === normalize(form)) &&
            p.text.includes("|"),
        )
        .slice(0, 2)
        .map((p) => p.section + " " + p.text)
    : []
  return (
    " Prüfe die Aufbewahrung in zwei Schritten. Was dokumentiert die Unterlage laut Quelle? Welche Tabellenzeile umfasst diesen Nachweis nach Zweck und Geltungsbereich? Ein passender Sammelbegriff genügt auch ohne Formularnummer. Beachte Einschränkungen der Zeile und den Bezug zum Herkunftskapitel einschließlich seiner Unterpunkte. Ein Rückverweis allein genügt nicht. Bei plausibler, aber unbelegter Zuordnung open. Bei eindeutig anderem Geltungsbereich ohne passende Zeile finding. Begründe knapp in höchstens zwei Sätzen." +
    (labels.length
      ? " Formularzeilen aus dem Handbuch zur Identifikation: " + labels.join(" / ") + "."
      : "") +
    (context && context.length <= 900
      ? " Vorheriger Quelltext nur zur Einordnung der Unterlage: „" + context + "“."
      : "")
  )
}

// A catalog entry proves the name of the referenced object, not its contents.
function namedEntry(source, dest) {
  if (dest.incomplete || dest.diagrams || !/Formbl|Vorlagen|Muster|Dokument|Verzeichnis/iu.test(dest.title))
    return false
  const cells = dest.text
    .split("\n")
    .filter((line) => line.includes("|"))
    .flatMap((line) => line.split("|").map((cell) => cell.trim()))
  const ref = dest.section
  for (const match of source.text.matchAll(
    /(?:Formblatt(?:s|es)?|Beispieldokument|Mustervorlage) „([^“]+)“ (?:\(([A-E](?:\.\d+)+)\)|in ([A-E](?:\.\d+)+)\))/gu,
  )) {
    if ((match[2] ?? match[3]) !== ref || !cells.includes(match[1])) continue
    const prefix = source.text.slice(0, match.index)
    if (
      match[3]
        ? /\(siehe $/iu.test(prefix)
        : /^(?:Die (?:Vorder|Rück)seite des |(?:Das |das )?|Verwenden Sie das )$/u.test(prefix)
    )
      return true
  }
  return false
}

// A supplementary pointer can confirm where an authorization is listed.
// Require an affirmative statement about the same register, role and attribute.
function confirmsRegister(source, dest) {
  if (dest.incomplete || dest.diagrams) return false
  for (const sentence of source.text.split(/(?<=[.!?])\s+(?=\p{Lu})/u)) {
    if (
      !sentence.includes("(siehe auch " + dest.section + ")") ||
      /\b(?:nicht|keine?\w*|nur|außer)\b/iu.test(sentence)
    )
      continue
    const register = sentence.match(
      /\bin ([A-E](?:\.\d+)+) mit [^,;()]*\bBerechtigung (?:aufgelistet|eingetragen) (?:ist|sind) \(siehe auch /u,
    )
    if (!register) continue
    for (const line of dest.text.split("\n")) {
      const entry = line.match(
        /^Tabelle ([A-E](?:\.\d+)+) listet (?:das|die|den) ([A-Z]{2,8})\b[^,;.!?]* einschließlich [^,;.!?]*\bBerechtigungen auf\.$/u,
      )
      if (
        entry &&
        entry[1] === register[1] &&
        !/\b(?:nicht|keine?\w*|außer)\b/iu.test(line) &&
        sentence
          .slice(0, register.index)
          .match(/\b[A-Z]{2,8}\b/gu)
          ?.at(-1) === entry[2]
      )
        return true
    }
  }
  return false
}

// A separate list may be defined by a different section of the same manual.
function registerContext(source, dest, lines) {
  if (!/^Siehe Anlage\b/iu.test(dest.text)) return ""
  const description = lines.find(
    (p) =>
      p.section !== source.section &&
      p.section !== dest.section &&
      p.text.startsWith("Tabelle " + dest.section + " listet ") &&
      p.text.length < 300,
  )
  return description
    ? " Das Handbuch beschreibt den Inhalt der externen Liste in " +
        description.section +
        " ausdrücklich: „" +
        description.text +
        "“. Nutze diese Angabe für die Zuordnung zum Register. Die Einträge selbst sind ausgelagert."
    : ""
}

// Rank complete rows, without turning a matching phrase or a backlink into a verdict.
function tableHint(phrase, source, dest) {
  const rows = dest.text.split("\n").filter((row) => row.includes("|"))
  if (rows.length < 3) return
  const tokens = (text) => new Set(text.toLowerCase().match(/\p{L}{5,}/gu))
  const terms = tokens(phrase)
  const ranked = rows
    .map((row) => {
      const words = tokens(row)
      const common = terms.intersection(words).size
      const back = row.match(/[A-E](?:\.\d+)+(?:\.[a-z])?/gu)?.includes(source.section)
      return { row, common, score: common + (back ? 1 : 0) }
    })
    .sort((a, b) => b.score - a.score)
  const [best, second] = ranked
  if (best.common < 2 || best.score < 4 || best.score === second.score || best.row.length > 900) return
  return (
    "Prüfe besonders diese Tabellenzeile im Ziel: „" +
    best.row +
    "“. Entscheidend ist der konkrete Inhalt, nicht die bloße Wortübereinstimmung oder ein Rückverweis. Berücksichtige auch die übrigen Zeilen."
  )
}

// Bind the occurrence to its own phrase before comparing it with the destination.
// Leave the complete original passages intact for citation and contradiction checks.
function linkScope(source, dest, index, lines) {
  const { text } = source
  const id = dest.section
  const notes = []
  for (const match of text.matchAll(/\b([A-E](?:\.\d+)+)\s+([a-z])\)/gu)) {
    if (match[1] !== id) continue
    const sub = id + "." + match[2]
    if (!index.has(sub)) continue
    const parts = lines.filter((p) => p.section === sub && p.text && dest.text.includes(p.text))
    if (parts.length)
      notes.push(
        "Die Gliederung bestätigt " +
          match[0] +
          " als " +
          sub +
          " „" +
          index.get(sub).title +
          "“. Eckige Nummern sind nur Zitatmarken. Prüfe den Inhalt des Unterpunkts: " +
          parts
            .map((p) => p.text)
            .join(" ")
            .slice(0, 1600),
      )
  }
  for (const name of text.matchAll(/(?:Vorlage|Formblatt|Muster) „([^“]+)“/gu)) {
    const row = dest.text
      .split("\n")
      .find(
        (line) =>
          line.includes("|") && line.split("|").some((cell) => cell.trim().split(" (")[0] === name[1]),
      )
    if (row && row.length <= 500)
      notes.push(
        "Katalogzeile: „" +
          row +
          "“. Bei einem Verweis auf die Verfügbarkeit einer Vorlage genügt ihr Eintrag im Verzeichnis. Prüfe auch Titelzusätze und etwaige ausdrücklich zugesagte Inhalte.",
      )
  }
  for (const match of text.matchAll(/\(([^()]+)\)/gu)) {
    if (!match[1].match(/(?:[A-E]|0)(?:\.\d+)+(?:\.[a-z])?/gu)?.includes(id)) continue
    const before = text
      .slice(0, match.index)
      .split(/[;|\n]|[.!?]\s+/u)
      .at(-1)
      .trim()
      .split(/\s+/u)
      .slice(-9)
      .join(" ")
    if (/\bin (?:der|dem) \p{L}+(?:akte|buch|register|verzeichnis)$/iu.test(before))
      notes.push(
        "Die Klammer bezeichnet den Ablageort. Prüfe, ob das Ziel das passende Register für diese Art von Nachweis beschreibt. Die Ablagepflicht steht schon im Quellsatz. Ein Oberbegriff im Register genügt, sofern er den Nachweis umfasst. Beachte ausdrückliche Ausschlüsse.",
      )
    const hint = tableHint(before, source, dest)
    if (hint) notes.push(hint)
    // Distinguish a decision about an activity from a request for its procedure.
    const after = text.slice(match.index + match[0].length)
    const activity = before.match(
      /\b(?:Durchführung|Teilnahme an|Anordnung|Wiederholung) (?:einer?|des|der|eines) (.+)$/iu,
    )?.[1]
    if (activity && /^\s*(?:entscheidet|bestimmt|verfügt|beschließt)\b/iu.test(after)) {
      const quote = dest.text
        .split("\n")
        .find((line) => line.toLowerCase().includes(activity.toLowerCase()) && line.length <= 500)
      if (quote)
        notes.push(
          "Die Entscheidung selbst ist im Quellsatz geregelt. Suche die Tätigkeit „" +
            activity +
            "“ im Kontext der Quellüberschrift. Als Beleg kommt in Betracht: „" +
            quote +
            "“. Prüfe, ob die Tätigkeit dort tatsächlich Teil desselben Vorgangs ist. Dann genügt diese Zuordnung auch ohne vollständige Verfahrensanweisung. Eine bloße Erwähnung in anderem Zusammenhang genügt nicht.",
        )
    }
    if (/^siehe auch\b/iu.test(match[1]))
      notes.push(
        "Ergänzender Verweis: Prüfe anhand von sourceTitle und Normbezug, ob das Ziel die genannte Sache sinnvoll ergänzt. Eine eigenständige Anweisung der Quelle muss dort nicht wiederholt sein.",
      )
    if (/^siehe Kapitel\b/iu.test(match[1]))
      notes.push(
        "Verlangt der Satz die Entscheidung über eine Tätigkeit, genügt bei der Klammer direkt an der Tätigkeit deren Beschreibung. Bei ausdrücklich ausgelagerten Genehmigungsdetails zählt der Verweis auf den Umfang der Genehmigung.",
      )
    if (
      /\bAnlage [IVX]+\b/u.test(before) ||
      /\bAnlage [IVX]+ zu Teil-\p{L}+$/u.test(text.slice(0, match.index).trim())
    )
      notes.push(
        "Vergleiche die Nummer der Anlage mit dem Zieltitel. Ein anderer Ausdruck für denselben Vorgang in der Übersetzung ist kein Widerspruch.",
      )
    if (/\b(?:gemäß|nach) (?:dem |der )?in\b/iu.test(text.slice(match.index + match[0].length)))
      notes.push(
        "Ein separates Verfahren im nachfolgenden Satzteil hat sein eigenes Ziel. Prüfe nur den direkt vor der Klammer genannten Gegenstand.",
      )
    const subject = before.match(
      /(?:^|\b(?:vom|durch|vom zuständigen|durch den|durch das|der zuständige|die zuständige) )((?:[Dd]as |[Dd]er |[Dd]ie )?[A-ZÄÖÜ]{2,8}|[\p{Lu}][\p{Ll}]+(?:es|er|e|en) [\p{Lu}][\p{Ll}]+)$/u,
    )
    if (subject && match[1] === id)
      notes.push(
        "Bezugsbegriff: „" +
          subject[1] +
          "“. Prüfe, ob das Ziel diesen Begriff selbst identifiziert oder beschreibt. Eine bloße Tätigkeit des genannten Personals oder ein von ihm bearbeitetes Dokument ohne Beleg für die Person ist kein Treffer.",
      )
    notes.push(
      "Klammerbezug: „" +
        before +
        " " +
        match[0] +
        "“. Bestimme die unmittelbar bezeichnete Sache. Bei einem Verweis am Begriff genügt dessen Identifikation als Rolle, Tätigkeit, Dokument oder Register. Verlange weder Anforderungen an die Rolle noch Arbeitsschritte oder Pflichten des Quellsatzes im Verzeichnis. Kündigt der Verweis aber eine bestimmte Eigenschaft, Frist oder ein Verfahren an, muss genau diese Information belegt sein.",
    )
  }
  for (const group of text.matchAll(/[A-E0](?:\.\d+)+(?:\s*(?:,|und|bzw\.|oder)\s*[A-E0](?:\.\d+)+)+/gu)) {
    const ids = group[0].match(/[A-E0](?:\.\d+)+/gu)
    if (!ids.includes(id)) continue
    const headings = ids.filter((k) => index.has(k)).map((k) => k + " " + index.get(k).title)
    notes.push(
      "Mehrfachverweis: " +
        headings.join(" / ") +
        ". Bei gemeinsam dokumentierten Angaben genügt der zu diesem Ziel gehörige Teil. Bei alternativen Verfahren prüfe jedes Ziel für sich: Passt sein Auslöser zum Ausgangsfall? Ein anderes passendes Ziel oder eine Weiterleitung erst nach einem anderen Auslöser genügt nicht.",
    )
  }
  if (/^Siehe Anlage\b/iu.test(dest.text))
    notes.push(
      "Prüfe bei einer ausdrücklich ausgelagerten Liste, ob die benannte Anlage das passende Register für Person und Eintrag ist. Für diesen Verweis zählt die Zuständigkeit des Registers. Die konkreten Einträge, Berechtigungen und Sperren in der externen Datei sind nicht Gegenstand der Prüfung.",
    )
  if (
    text
      .split(id)
      .slice(0, -1)
      .some((part) => /\b(?:Liste|entsprechend|Näheres siehe Kapitel)\s+$/iu.test(part))
  )
    notes.push(
      "Trenne den in der Quelle definierten Anlass vom verwiesenen Ablauf oder Verzeichnis. Auch eine leere Liste kann das richtige Register sein. Verlange einen positiven Beleg für genau den Vorgang bzw. die Art der Einträge. Vorbereitende oder nachfolgende Tätigkeiten allein reichen nicht. Verschiedene Register sind auch dann verschieden, wenn beide Listen sind.",
    )
  return notes.join(" ")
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
// Number both texts together so a swapped citation cannot resolve on the other side.
function passages(task) {
  let number = 0
  return task.sources.map(({ text }) =>
    text
      .split(/\n+|(?<=[.!?])\s+(?=\p{Lu})/u)
      .filter((part) => part.trim())
      .map((part) => ({ number: ++number, text: part })),
  )
}

function incompleteLink(task) {
  return task.sources[1].incomplete || !!task.forwarded?.incomplete
}

// A long comparison needs a distinct, bounded choice for each side.
function pairedEvidence(task) {
  return task.sources[1].text.length > 6000 && !incompleteLink(task)
}

export function linkFormat(task, evidence) {
  if (pairedEvidence(task)) {
    const [sourceNumber, targetNumber] = passages(task).map((side) => ({
      type: "integer",
      enum: side.map((p) => p.number),
    }))
    const { reason, conclusion } = evidence.properties
    evidence.properties = { reason, sourceNumber, targetNumber, conclusion }
    evidence.required = Object.keys(evidence.properties)
  }
}

export function linkJob(task) {
  const parts = passages(task)
  return {
    ...task,
    ...(task.forwarded && {
      prompt:
        task.prompt +
        " Lies auch forwarded. Verweist das Ziel für den gesuchten Vorgang ausdrücklich weiter, zählt ein passender Beleg dort als Erfüllung. Verlange keine Wiederholung im Zwischenziel. Bei unvollständiger Weiterleitung ohne Beleg open. Belege für finding nur aus sources wählen. Begründe knapp in höchstens zwei Sätzen." +
        (task.forwarded.incomplete
          ? " Der Zusatztext ist gekürzt. Prüfe zuerst das direkte Ziel. Bezieht sich der Verweis auf eine Person, Unterlage oder Leistung, genügt deren Zuordnung dort. Eigenständige Anweisungen oder Fristen des Quellsatzes müssen dort nicht stehen. Ist der Bezug nicht belegbar, verwende open/uncertain, niemals finding."
          : ""),
    }),
    sources: task.sources.map((source, i) => ({
      ...source,
      text: parts[i].map((p) => "[" + p.number + "] " + p.text).join("\n"),
    })),
  }
}

export function linkEvidence(task, answer) {
  if (answer.verdict === "finding" && incompleteLink(task)) throw Error("Unvollständiges Verweisziel")
  if (pairedEvidence(task)) {
    const { sourceNumber, targetNumber, reason, conclusion } = answer.evidence ?? {}
    const numbers = [sourceNumber, targetNumber]
    if (
      Object.keys(answer.evidence ?? {}).length !== 4 ||
      !passages(task).every((side, i) => side.some((p) => p.number === numbers[i]))
    )
      throw Error("Ungültiges Belegpaar")
    answer = {
      ...answer,
      evidence: { reason, conclusion, quotes: answer.verdict === "finding" ? numbers : [] },
    }
  }
  if (!answer.evidence || Object.keys(answer).length !== 3 || Object.keys(answer.evidence).length !== 3)
    throw Error("Ungültige Verweisantwort")
  const { quotes } = answer.evidence
  // A complete short target is better evidence of absence than one isolated sentence.
  const sides = passages(task)
  const [source, target] = task.sources
  // Cite the whole comparison when a short source names both procedures
  // and the direct destination also delegates to that same alternative.
  const alternatives =
    task.forwarded &&
    source.text.length <= 400 &&
    target.text.length <= 1000 &&
    [
      ...source.text.matchAll(
        /(?<![\p{L}\d.])([A-E](?:\.\d+)+)\s+(?:bzw\.|oder)\s+([A-E](?:\.\d+)+)(?![\p{L}\d]|\.[\p{L}\d])/gu,
      ),
    ].some(([, first, second]) => first === target.section && second === task.forwarded.section)
  if (
    answer.verdict === "finding" &&
    Array.isArray(quotes) &&
    !quotes.length &&
    task.sources.every((s) => !s.incomplete && !s.diagrams) &&
    sides[1].length > 0 &&
    (alternatives ||
      (!task.forwarded && sides[0].length === 1 && (sides[1].length === 1 || target.text.length <= 400)))
  )
    return { ...answer.evidence, quotes: task.sources.map((s) => s.text) }
  if (
    answer.verdict === "clear" &&
    Array.isArray(quotes) &&
    quotes.length === 2 &&
    sides.every((parts, i) => parts.some((p) => p.number === quotes[i]))
  )
    return { ...answer.evidence, quotes: [] }
  if (!Array.isArray(quotes) || quotes.length !== (answer.verdict === "finding" ? 2 : 0))
    throw Error("Ungültige Belegauswahl")
  if (!quotes.length) return answer.evidence
  const originals = sides.map((parts, i) => {
    const part = parts.find((p) => p.number === quotes[i])
    if (!part) throw Error("Unbekannte Belegnummer")
    // Keep a standalone regulatory heading with its immediately following provision.
    if (i === 1 && /^(?:[A-Z]{1,6}\.)?[A-Z]\.\d{2,4}(?:\([a-z0-9]+\))*$/u.test(part.text)) {
      const next = parts[parts.indexOf(part) + 1]
      if (next && /\p{L}{4}/u.test(next.text)) {
        const excerpt = part.text + "\n" + next.text
        if (task.sources[i].text.includes(excerpt)) return excerpt
      }
    }
    return part.text
  })
  return { ...answer.evidence, quotes: originals }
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

// Bind an owner only to the adjoining citation. Never carry it across a sentence or a table cell.
const foreignBook = String.raw`(?:OM[\s‑–-]?[A-D]|OMM|AMM|CMM|GMM|SRM|AFM|FCOM|MEL|MOE|operations manual(?: part [A-D])?|betriebshandbuch(?: teil [A-D])?|(?:(?:aircraft|component|general|structural) )?maintenance manual|(?:wartungs|instandhaltungs|flug)handbuch)`
const locator = String.raw`(?:chapters?|sections?|paragraphs?|parts?|kapitel|abschnitte?|teil|ziffer|§)`
const separator = String.raw`\s*(?:[,:–-]\s*)?`
const appendix = String.raw`(?:(?:appendix|annex|anhang|anlage)\s+[A-Z\d]+${separator})?`
const foreignBefore = new RegExp(
  String.raw`\b(${foreignBook})\b(?: des Herstellers)?${separator}${appendix}(?:${locator}\s+)?$`,
  "iu",
)
const foreignAfter = new RegExp(
  String.raw`^\s*(?:(?:of|in|aus|im|des)\s+(?:(?:the|dem)\s+)?${appendix}|\(\s*)(${foreignBook})(?:s\b|\b)`,
  "iu",
)
const moreTargets = /^(?:(?:\s*[,]\s*|\s+(?:and|und|or|oder)\s+)(?:[A-E]|\d+)(?:\.\d+)+(?:\.[a-z])?)+/u
const ownAfter =
  /^\s*(?:of this (?:exposition|manual|CAME|CAE)|dieses (?:Handbuchs|Handbuches|CAE|CAME)|im vorliegenden Handbuch)\b/iu
const ownBefore =
  /\b(?:CAE|CAME|this (?:exposition|manual)|dieses Handbuch)\s*(?:[:,]\s*)?(?:(?:chapters?|sections?|parts?|kapitel|abschnitte?)\s*)?$/iu
const explicitNumber = new RegExp(String.raw`\b${locator}\s+$`, "iu")

function referencesIn(text, numericOutline) {
  const refs = new Map()
  let prior
  for (const m of text.matchAll(/(?<![\p{L}\d.])(?:[A-E]|\d+)(?:\.\d+)+(?:\.[a-z])?(?![\p{L}\d]|\.\d)/gu)) {
    const id = m[0],
      end = m.index + id.length
    const left = text.slice(Math.max(0, m.index - 140), m.index),
      right = text.slice(end, end + 120)
    // Do not silently shorten a nested numeric reference such as 1.3.(b).2.
    if (/^\d/.test(id) && /^(?:\.?\s*\([a-z0-9]+\)|-\d|\s+[a-z]\))/iu.test(right)) continue
    const rest = /(?:sections|chapters|Abschnitte|Kapitel)\s+$/iu.test(left)
      ? right.replace(moreTargets, "")
      : right
    const own = ownBefore.test(left) || ownAfter.test(rest)
    const continued =
      prior && /^(?:\s*[,/&]\s*|\s+(?:and|und|or|oder|bis|to)\s+)$/iu.test(text.slice(prior.end, m.index))
    const book = own
      ? undefined
      : (foreignBefore.exec(left)?.[1] ??
        foreignAfter.exec(rest)?.[1] ??
        (continued ? prior.book : undefined))
    const internalNumber =
      (numericOutline &&
        !book &&
        /\b(?:chapters?|sections?|kapitel|abschnitte?)\s+$/iu.test(left) &&
        !/^\s+(?:of|des)\s+/iu.test(rest)) ||
      (own && (explicitNumber.test(left) || ownBefore.test(left))) ||
      (continued && prior.internalNumber && !book)
    prior = { end, book, internalNumber }
    const numeric = /^\d/.test(id)
    const contentCheck = !numeric || (/^0\./.test(id) && /(?:Kapitel|Abschnitt|siehe|vgl\.)\s*$/i.test(left))
    if (!contentCheck && !book && !internalNumber) continue
    // One task per source and target. An internal use always needs its own existence check.
    const indirect = numeric && !!continued && !own
    if (!refs.has(id) || (!book && (refs.get(id).book || !indirect)))
      refs.set(id, { book, contentCheck, indirect })
  }
  return refs
}

export function linkTasks({ document, lines, normalized }) {
  function flatten(sections) {
    return sections.flatMap((s) => [s, ...flatten(s.children ?? [])])
  }
  const index = new Map(flatten(document.sections).map((s) => [s.id, s]))
  const targets = new Map(),
    graphs = new Map()
  const forms = new Map()
  for (const p of lines) {
    if (!/\b(?:Form Description|Formularbezeichnung)\b/iu.test(p.context ?? "")) continue
    const code = p.text.split(" | ")[0]
    if (/^\d+(?:\.\d+)+$/u.test(code) && code.startsWith(p.section + ".")) forms.set(code, p)
  }
  const numericOutline = index.keys().some((id) => /^\d+\.\d+/.test(id))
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
      text,
      incomplete: !!section.reviewStatus || !!section.role,
    }
    const charts = evidence.charts.filter((c) => c.section === id)
    if (charts.length) {
      const graph = diagramGraph(document, charts, evidence.connections)
      if (graph.broken || !graph.nodes.length) result.incomplete = true
      else {
        result.diagrams = diagramCitations(graph)
        graphs.set(id, claimGraph(graph))
      }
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
  const key = document.id + "/"
  function existence(source, id, section, suffix, { book, indirect }) {
    const parent = index.get(id.slice(0, id.lastIndexOf(".")))
    const uncertain =
      parent && (parent.reviewStatus || /formular|formbl[aä]|vorlagen|verzeichnis/i.test(parent.title))
    const form = !book && !section && indirect && forms.get(id)
    const verdict = form || book || section ? "clear" : uncertain ? "open" : "finding"
    tasks.push({
      id: key + "C03" + suffix,
      rule: "C03",
      section: source.section,
      source,
      target: id,
      verdict,
      ...(form && {
        assessment: {
          rule: "C03",
          status: verdict,
          reason: "Die mitgenannte Nummer " + id + " ist im Formularverzeichnis erfasst.",
          sources: [source, form],
        },
      }),
      ...(book && {
        assessment: {
          rule: "C03",
          status: verdict,
          reason:
            "Externer Verweis auf " +
            book +
            " · " +
            id +
            ". Die Existenz des externen Ziels wurde nicht geprüft.",
          sources: [source],
        },
      }),
    })
  }
  function checkText(task, source, id, dest) {
    const assessment = excludedProcedure(source, dest)
    if (assessment) {
      task.assessment = assessment
      task.verdict = assessment.status
      return
    }
    if (document.source?.imageReview?.some((g) => g.section === id && g.kind === "facilityPlan"))
      task.prompt +=
        " Die Bildprüfung bestätigt einen Lageplan im Ziel. Einzelheiten des Plans sind nicht im Text belegt."
    const scope = linkScope(source, dest, index, lines) + registerContext(source, dest, lines)
    if (scope) task.prompt += " " + scope
    forward(task, source, id, dest)
  }
  function forward(task, source, id, dest) {
    const next = new Set()
    for (const [, ref] of dest.text.matchAll(
      /(?:gemäß|wird in|siehe auch|siehe) (?:Kapitel|Abschnitt)\s+([A-E](?:\.\d+)+(?:\.[a-z])?)(?![\p{L}\d]|\.\d)/gu,
    )) {
      if (ref !== id && ref !== source.section && index.has(ref)) next.add(ref)
    }
    if (next.size !== 1 || dest.diagrams) return
    const [ref] = next
    const via = target(ref)
    const limit = Math.min(6000, 8000 - dest.text.length - source.text.length)
    if (via.text && limit > 0)
      task.forwarded = {
        section: ref,
        title: via.title,
        text: via.text.slice(0, limit),
        incomplete: via.incomplete || via.text.length > limit,
      }
  }
  function content(source, id, section, suffix) {
    const original = target(id)
    const records =
      original.text.includes("|") && /aufbewahrung|archivierung|retention/iu.test(original.title)
    const dest = selectContext(original, 6000, records ? 8000 : 6000)
    const task = {
      id: key + "C04" + suffix,
      rule: "C04",
      section: source.section,
      sources: [source, dest],
      ...(dest.diagrams ? { graph: graphs.get(id) } : { prompt: "" }),
      sourceTitle: index.get(source.section)?.title,
    }
    if ((!dest.text && !dest.diagrams) || section.reviewStatus || section.role) task.verdict = "open"
    else if (namedEntry(source, dest) || confirmsRegister(source, dest)) task.verdict = "clear"
    else if (task.graph) {
      const branch = exactBranch(task, normalized)
      if (branch) task.branch = branch
      else if (!conditionalClaim(task)) {
        const order = sequenceClaim(task)
        if (order) task.order = order
      }
    } else {
      checkText(task, source, id, dest)
      if (records && !task.verdict && !dest.incomplete) task.prompt += recordScope(source, lines)
    }
    if (!task.graph)
      task.prompt = (pairedEvidence(task) ? retentionPrompt(task) : linkPrompt(dest)) + task.prompt
    tasks.push(task)
  }
  for (const source of lines) {
    for (const [id, reference] of referencesIn(source.text, numericOutline)) {
      const suffix = "/" + source.id + "/" + id
      const section = index.get(id)
      existence(source, id, section, suffix, reference)
      if (!reference.book && reference.contentCheck && section) content(source, id, section, suffix)
    }
  }
  return tasks
}

// Only labels and the source claim go to the model. Edges and memberships stay local.
function claimGraph(graph) {
  const ids = new Map(graph.nodes.map((n, i) => [n, i + 1]))
  return graph.nodes.map((n) => ({
    number: ids.get(n),
    text: n.text,
    kind: n.kind,
    type: n.type,
    groups: n.groups,
    key: n.key,
    links: n.next.map((e) => ({ to: ids.get(e.to), label: e.label, transition: e.transition })),
  }))
}

function choices(task) {
  const nodes = task.graph.map(({ number, text }) => ({ number, text }))
  const groups = [...new Set(task.graph.flatMap((n) => n.groups))].sort()
  return [...nodes, ...groups.map((text, i) => ({ number: nodes.length + i + 1, text, group: true }))]
}

const relations = ["before", "next", "yes", "no", "member", "mention", "unknown"]
// Select the extraction task from the wording and node types, never from edges or their labels.
function conditionalClaim(task) {
  const decisions = task.graph.filter((n) => n.type === "decision")
  if (!decisions.length) return
  const text = task.sources[0].text
  if (!/\b(?:wenn|falls|sofern|sobald|bei|ohne)\b|^(?:liegt|fehlt|ist)\s[^,]+,/iu.test(text)) return
  return decisions.map((n) => n.number)
}
// A fronted temporal phrase can name the later step first.
function sequenceClaim(task) {
  if (!task.graph.every((n) => n.kind === "process")) return
  const text = task.sources[0].text
  const parts = text.match(
    /^(?:(direkt|unmittelbar)\s+)?(vor|nach)\s+(?:dem|der)\s+([^\s,;:!?](?:[^,;:!?]*?[^\s,;:!?])?)\s+(?:ist|sind|muss|müssen|wird|werden|folgt)\s+(\S.*)$/iu,
  )
  if (!parts || /\b(?:nicht|kein\p{L}*|oder|falls|sofern|wenn|erst|spätestens|frühestens)\b/iu.test(text))
    return
  const [, direct, preposition, object, action] = parts
  if (
    !direct &&
    /^nach$/iu.test(preposition) &&
    /\b(?:Handbuch|Vorschrift|Anweisung|Regelung|Norm)\b/iu.test(object)
  )
    return
  const [first, second] = preposition.toLowerCase() === "vor" ? [action, object] : [object, action]
  return { first, second, relation: direct ? "next" : "before" }
}

export function claimFields(task) {
  const decisions = conditionalClaim(task)
  const fixed = task.order?.relation ?? task.branch
  const number = (values) => ({ type: "integer", enum: [0, ...values] })
  const all = number(choices(task).map((c) => c.number))
  return {
    relation: {
      type: "string",
      enum: fixed ? [fixed, "unknown"] : decisions ? ["yes", "no", "unknown"] : relations,
    },
    first: decisions ? number(decisions) : all,
    second: decisions
      ? number(task.graph.filter((n) => !decisions.includes(n.number)).map((n) => n.number))
      : all,
  }
}

export function claimJob(task) {
  return {
    id: task.id,
    rule: task.rule,
    source: task.sources[0].text,
    target: task.sources[1].section,
    choices: choices(task),
    prompt: task.order
      ? "Ordne den beiden Schritten die Nummern sinngleicher Einträge zu. first = „" +
        task.order.first +
        "“, second = „" +
        task.order.second +
        "“. Verwende relation " +
        task.order.relation +
        ". Bei unklarer Zuordnung oder fehlender zeitlicher Aussage unknown und zweimal 0. Bewerte das Diagramm nicht."
      : task.branch
        ? "Die Bedingung wurde bereits ausgewertet. Die Antwort auf die Entscheidungsfrage lautet " +
          task.branch +
          ". Ordne nur die im Quelltext für diesen Fall genannte Handlung zu. Setze first auf die Nummer der Frage, second auf die Nummer der Handlung und relation auf " +
          task.branch +
          ". Bei unklarem Bezug unknown und zweimal 0."
        : conditionalClaim(task)
          ? "Ordne die Aussage im Quelltext einer Entscheidungsfrage (first) und der für diesen Fall genannten Handlung (second) zu. Verwende deren Nummern. Antworte mit yes, wenn die Bedingung die Frage bejaht, und no, wenn sie sie verneint. Beachte die Frageform selbst. Fehlt etwas, lautet die Antwort auf „Fehlt es?“ yes und auf „Liegt es vor?“ no. Eine Verneinung in der Handlung ändert die Bedingung nicht. Bei fehlender eindeutiger Zuordnung unknown und zweimal 0. Bewerte das Diagramm nicht."
          : "Extrahiere ausschließlich die im Quelltext behauptete Beziehung für das genannte Ziel. Die Liste ist ungeordnet. Verwende die Nummern sinngleicher Einträge. before: first geschieht vor second, unabhängig von der Satzreihenfolge. next: first unmittelbar vor second, ohne Zwischenschritt. Auch direkt vor oder direkt nach verlangt next. Bei einer Bedingung ist first die Entscheidungsfrage, second die behauptete Handlung. yes wenn die Bedingung die Frage bejaht, no wenn sie sie verneint (auch bei fehlender Voraussetzung). Beachte genaue Grenzwerte. member: first ist die Funktion, second die ausdrücklich genannte Gruppe. mention nur bei reinem Verweis auf eine benannte Rolle oder einen Schritt, first ist deren Nummer, second ist 0. Bei unklarer Zuordnung unknown und zweimal 0. Keine Bewertung des Diagramms.",
  }
}

// A unit alone does not distinguish, for example, flight time from storage time.
function exactBranch(task, normalized) {
  const decisions = conditionalClaim(task)
  if (decisions?.length !== 1) return
  const source = task.sources[0]
  const question = task.graph[decisions[0] - 1]
  // Compare only a single explicit condition and the same named subject.
  const condition = source.text.match(
    /^Bei (fehlend|vorhanden)(?:em|er|en) ([\p{L}-]+) (?:wird|werden|ist|sind|muss|müssen)\b/iu,
  )
  const state = question.text.match(/^([\p{L}-]+) (fehlt|fehlen|vorhanden|nicht vorhanden)\?$/iu)
  if (condition && state && condition[2].toLowerCase() === state[1].toLowerCase()) {
    const absent = condition[1].toLowerCase() === "fehlend"
    return absent === (state[2].toLowerCase() !== "vorhanden") ? "yes" : "no"
  }
  const { amounts } = normalized(source)
  const target = normalized(question)
  if (amounts.length !== 1 || target.amounts.length !== 1 || target.limits.length !== 1) return
  const [amount] = amounts,
    [limit] = target.limits
  if (amount.dimension !== limit.dimension) return
  const subject = question.text.slice(0, limit.index).trim()
  if (!/^\p{L}+$/u.test(subject) || !/^\s*\?$/u.test(question.text.slice(limit.index + limit.raw.length)))
    return
  const prefix = source.text.slice(0, amount.index)
  const suffix = source.text.slice(amount.index + amount.raw.length)
  if (
    !/\bbei\s+(?:genau|exakt)\s+$/iu.test(prefix) ||
    /\b(?:nicht|außer|ausgenommen|nur|keinesfalls)\b/iu.test(prefix) ||
    suffix.match(/^\s+(\p{L}+)(?=[\s,.;:]|$)/u)?.[1].toLowerCase() !== subject.toLowerCase()
  )
    return
  const x = amount.value,
    { operator, value } = limit
  return { "<": x < value, ">": x > value, "≤": x <= value, "≥": x >= value }[operator] ? "yes" : "no"
}

export function evaluateClaim(task, answer) {
  const { relation, first, second } = answer
  const graph = task.graph,
    [source, target] = task.sources
  const a = graph[first - 1],
    b = graph[second - 1]
  const group = choices(task)[second - 1]
  const fields = claimFields(task)
  if (
    Object.keys(answer).length !== 4 ||
    !fields.relation.enum.includes(relation) ||
    !fields.first.enum.includes(first) ||
    !fields.second.enum.includes(second) ||
    !(relation === "unknown"
      ? first === 0 && second === 0
      : a && (relation === "mention" ? second === 0 : relation === "member" ? group?.group : b && a !== b))
  )
    throw Error("Ungültige Diagrammzuordnung")
  function result(status, reason) {
    return { rule: task.rule, status, reason, sources: [source, target] }
  }
  const uncertain = () =>
    result("technical", "Die behauptete Beziehung ist im Diagramm nicht eindeutig prüfbar.")
  if (target.incomplete || relation === "unknown") return uncertain()
  if (relation === "mention") return result("clear", "Im Diagramm steht „" + a.text + "“.")
  const judge = (ok, reason) => result(ok ? "clear" : "finding", reason)
  if (relation === "member") {
    if (a.kind !== "organization" || a.groups.length !== 1) return uncertain()
    return judge(
      a.groups.includes(group.text),
      "„" +
        a.text +
        "“ gehört im Organigramm zur Gruppe „" +
        a.groups[0] +
        "“. Der Verweis nennt „" +
        group.text +
        "“.",
    )
  }
  if (a.kind !== "process" || b.kind !== "process") return uncertain()
  if (relation === "yes" || relation === "no") {
    if (a.type !== "decision" || a.links.length !== 2) return uncertain()
    const yes = a.links.find((e) => /^ja$/iu.test(e.label)),
      no = a.links.find((e) => /^nein$/iu.test(e.label))
    if (!yes || !no || yes.to === no.to || ![yes.to, no.to].includes(second)) return uncertain()
    const edge = relation === "yes" ? yes : no
    return judge(
      edge.to === second,
      "Bei „" +
        a.text +
        "“ führt „" +
        edge.label +
        "“ zu „" +
        graph[edge.to - 1].text +
        "“. Der Verweis nennt „" +
        b.text +
        "“.",
    )
  }
  // A single, acyclic sequence is required. Never infer precedence across alternatives.
  function path(from, to) {
    const seen = new Set(),
      steps = []
    let n = from
    while (n !== to) {
      if (seen.has(n) || n.links.length !== 1) return
      seen.add(n)
      const edge = n.links[0]
      if (edge.transition === "return") return
      n = graph[edge.to - 1]
      if (edge.transition !== "sameStep") steps.push(n)
    }
    return steps
  }
  const forward = path(a, b),
    reverse = path(b, a)
  if (!!forward === !!reverse) return uncertain()
  if (reverse?.length)
    return judge(
      false,
      "Im Diagramm steht „" +
        b.text +
        "“ vor „" +
        a.text +
        "“. Der Verweis nennt die umgekehrte Reihenfolge.",
    )
  if (!forward?.length) return uncertain()
  const direct = relation === "next"
  return judge(
    !direct || forward.length === 1,
    "Auf „" +
      a.text +
      "“ folgt „" +
      b.text +
      "“" +
      (forward.length > 1 ? " erst nach „" + forward[0].text + "“" : " unmittelbar") +
      ".",
  )
}
