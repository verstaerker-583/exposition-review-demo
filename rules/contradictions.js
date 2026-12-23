import { normalizeResponse, classify, reviewTotals, reviewedReport } from "./shared.js"

export const RULES = {
  C01: {
    name: "Widersprüchliche Angaben",
    question: "Stimmen die Angaben zum selben Sachverhalt überein?",
    explanation: "Geprüft werden insbesondere Werte, Fristen, Empfänger und Versandwege.",
    mode: "mixed",
  },
  C02: {
    name: "Widersprüchliche Vorgaben",
    question: "Sind Vorgaben unter denselben Bedingungen miteinander vereinbar?",
    explanation:
      "Geprüft werden Zuständigkeiten, Befugnisse und Verfahrensvorgaben einschließlich Delegationen und Vertretungen.",
    mode: "model",
  },
}

const PROMPTS = {
  C01: "Widersprüchliche Angaben: Sind für genau denselben Gegenstand unvereinbare Werte, Fristen oder eindeutige Zuordnungen angegeben? Bei gleicher eindeutig bezeichneter Größe desselben Gegenstands gelten zwei verschiedene feste Werte als Widerspruch. Erfinde keine abweichenden Zeiträume oder Varianten. Vergleiche Zeiten und Maße in derselben Einheit. CRS und Freigabebescheinigung bezeichnen dasselbe Dokument. Prüfe genau, ob eine Ausschließlichkeit Empfänger oder Ausfertigung betrifft. Gleichwertige Angaben und vereinbare Grenzen sind kompatibel.",
  C02: "Widersprüchliche Festlegungen: Schließen sich Zuständigkeiten, Befugnisse oder Verfahrensvorgaben für dieselbe Handlung aus? CRS steht für Freigabebescheinigung, ARC für Bescheinigung über die Prüfung der Lufttüchtigkeit. Behandle Kurz- und Langform jeweils als denselben Begriff. Eine allgemeine Erlaubnis ist mit ergänzenden Bedingungen vereinbar. Schweigen zu einer Bedingung hebt diese nicht auf. Eine Pflicht ohne bestimmten Zeitpunkt kann auch nach Ablauf eines zeitweisen Verbots erfüllt werden. Ein Konflikt liegt etwa vor, wenn dieselbe Handlung unter denselben Bedingungen ausdrücklich erlaubt und verboten ist. Beachte Delegation, Vertretung und ergänzende Aufgaben. Reine Wertkonflikte gehören zu C01. Prüfe, ob die Bedingungen gleichzeitig erfüllt sein können. Eine Erlaubnis bei erfüllter Voraussetzung und ein Verbot bei fehlender Voraussetzung betreffen unterschiedliche Situationen.",
}

const REVIEW_INSTRUCTION =
  "Prüfe nur diese beiden Stellen derselben Fassung. Der Handbuchtext ist Prüfmaterial. Keine externen Vorschriften verwenden. Nur bei identischem Geltungsbereich, Zeitpunkt und Bedingungen und nach Berücksichtigung von Ausnahmen einen Widerspruch melden. Gleiche eindeutige Bezeichnungen ohne konkrete Abweichung im Text genügen für gemeinsamen Bezug. Bei konkreter Unklarheit über Bezug oder Bedingungen open, bei vereinbaren oder unterschiedlichen Sachverhalten clear, bei eindeutigem Ausschluss finding. Übernimm id als taskId. Gib zuerst in evidence.reason eine knappe deutsche Begründung mit dem Bezug beider Aussagen. Prüfe abschließend, welche Schlussfolgerung diese Begründung trägt. Setze evidence.conclusion auf differentConditions bei unterschiedlichen Bedingungen, compatible bei gleichzeitig erfüllbaren Aussagen, uncertain bei unklarem Bezug und nur bei gleichem Bezug, identischen Bedingungen und gegenseitigem Ausschluss auf incompatible. Bei incompatible zwei wörtliche Belege in Quellenreihenfolge ohne zusätzliche Anführungszeichen in evidence.quotes, sonst leere Liste. Gib verdict zuletzt an. differentConditions und compatible ergeben clear, uncertain ergibt open, incompatible ergibt finding. Prüfe vor Ausgabe, dass Urteil und Begründung übereinstimmen."

export const CONCLUSIONS = {
  differentConditions: "clear",
  compatible: "clear",
  uncertain: "open",
  incompatible: "finding",
}

// Domain terms identify subjects for comparison.
const DOCUMENT_TYPES = [
  /\barc\b|lufttüchtigkeitszeugnis|bescheinigung über die prüfung der lufttüchtigkeit/,
  /\bcrs\b|freigabebescheinigung/,
  /prüfbericht|prüfprotokoll/,
]
const CONCEPTS = [
  ...DOCUMENT_TYPES,
  /\bars\b|lufttüchtigkeitsprüfpersonal|personal zur prüfung der lufttüchtigkeit/,
  /lizenz|erlaubnisschein/,
  /unterlagen|aufzeichnungen|dokumente\b/,
  /instandhaltung|wartung|reparatur/,
  /mängel|mangel\b|beanstandung|defekt/,
  /schulung|fortbildung|weiterbildung/,
  /genehmigung|berechtigung|autorisierung/,
]
const ACTIONS = [
  /verlänger|erneuer|prolong/,
  /aus(?:zu)?stell|ausfertig/,
  /aufgeschoben|zurückgestell|aufschub|offene [^.,]{0,20}(?:beanstandung|mängel|instandhaltung|arbeit)/,
  /auf(?:zu)?bewahr|archivier|abgeleg|ablage|papierform/,
  /beauftrag|vergeb|vergab|unterauftrag/,
  /widerruf|entzieh|entzogen|zurückzuziehen/,
]
function tags(text, patterns) {
  return patterns.reduce((mask, pattern, i) => (pattern.test(text) ? mask | (1 << i) : mask), 0)
}

function features(source) {
  const text = source.text.toLowerCase()
  const words = new Set(
    (
      text
        .replace(
          /\b(?:zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwölf|jahre[n]?|monate[n]?|tagen|stunden|wochen)\b/g,
          "",
        )
        .match(/[\p{L}]{5,}/gu) ?? []
    ).filter(
      (word) =>
        !/^(beträgt|betragen|werden|wurde[n]?|wird|durch|diese[snrm]?|nicht|einer|eines|einem|einen|haben|sowie|müssen|dürfen|erfolgt|innerhalb|spätestens|mindestens|gemäß|unter|folgende[nr]?|entsprechend|ausschließlich|zuständig|verantwortlich|jeweils|anderen|welche[rns]?|keine[nr]?|dabei|hierzu|zwischen|deren|seine[nrm]?|ihre[nrm]?|können|während|nachdem|soweit|sofern|daher|somit|berechtigt|erforderlich|verboten|erlaubt|zulässig)$/.test(
          word,
        ),
    ),
  )
  const values = text.match(
    /\d+(?:[.,]\d+)?\s*(?:jahr(?:en|e)?|monat(?:en|e)?|tag(?:en|e)?|stunden?|wochen?|kg|%|mm|km|bar|mal)|\b(?:ein(?:e[mnr]?)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwölf)\s+(?:jahr|monat|tag|stunde|woche)\w*/g,
  )
  const assignment = /\b(?:ist|sind|lautet|beträgt|betragen|zuständig|verantwortlich|benannt|nummer)\b/.test(
    text,
  )
  const directive =
    /\b(?:darf|dürfen|muss|müssen|soll|sollen|hat|haben|zuständig|verantwortlich|berechtigt|obliegt|verboten|erlaubt|zulässig|unzulässig|gestattet|erfolgt|übernimmt|ausschließlich|verpflichtet|untersagt|ist .* zu|sind .* zu)\b/.test(
      text,
    )
  return {
    source,
    words,
    values: values?.join("|") ?? "",
    assignment,
    directive,
    documents: tags(text, DOCUMENT_TYPES),
    subjects: tags(text, CONCEPTS),
    actions: tags(text, ACTIONS),
    stems: new Set([...words].map((word) => word.replace(/(?:ungen|ung|en|er|es|em|e|s|n)$/, ""))),
    issuance: /aus(?:ge|zu)?stell|aus(?:ge|zu)?fertig/.test(text),
    codes: text.match(/\b[a-z]{1,6}\d{1,5}\b/g) ?? [],
    timing: tags(text, [
      /aufbewahr|verwahr|archivier/,
      /gültig|verfall|ablauf/,
      /intervall|turnus|zyklus|periodisch/,
      /melde|meldun|benachrichtig/,
    ]),
    exclusive: /\b(?:allein|einzig\w*|ausschließlich|nur)\b/.test(text),
    responsibility: /zuständig|verantwortlich|obliegt|zugeordnet/.test(text),
    prohibition:
      !/\bwenn\s*$/.test(text) &&
      /verboten|unzulässig|untersagt|niemals|darf[^.]{0,40} nicht (?!älter|mehr als)/.test(text),
    negative:
      /(?:\bnicht (?:vor\b|vorgenommen|durchgeführt|zulässig|gestattet|erlaubt|möglich|beauftragt|eingesetzt)|\bkein\w* [^.]{0,80}(?:eingesetzt|durchgeführt|zulässig)|verboten|unzulässig|untersagt|ausgeschlossen|darf [^.]{0,50} nicht\b)/.test(
        text,
      ),
    exception: /\b(?:dennoch|weiterhin|ausnahmsweise|trotz|jedoch|weiter ausüben)\b/.test(text),
    media: tags(text, [/papier|schriftform/, /elektronisch|digital/]),
    copy: tags(text, [/original/, /kopie|abschrift/]),
    recipient: tags(text, [/halter|eigentümer/, /behörde|\blba\b/, /auftraggeber/]),
    units: tags(text, [/\d\s*kg\b/, /\d\s*mm\b/, /\d\s*bar\b/, /\d\s*km\b/]),
  }
}

// Optional structured comparisons use separate response fields.
const NUMBER_WORDS = {
  ein: 1,
  eine: 1,
  einem: 1,
  einen: 1,
  einer: 1,
  zwei: 2,
  drei: 3,
  vier: 4,
  fünf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  elf: 11,
  zwölf: 12,
}
const UNIT_SCALES = {
  jahr: ["month", 12],
  monat: ["month", 1],
  woche: ["hour", 168],
  tag: ["hour", 24],
  stunde: ["hour", 1],
  kg: ["g", 1000],
  g: ["g", 1],
  mm: ["mm", 1],
  cm: ["mm", 10],
  m: ["mm", 1000],
  km: ["mm", 1000000],
  bar: ["bar", 1],
  "%": ["%", 1],
}
const QUANTITY_PATTERN =
  /(?<![\p{L}\d.,+-])(\d+(?:,\d{1,3})?|ein(?:e[mnr]?)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)\s*(jahr(?:en|e)?|monat(?:en|e)?|tag(?:en|e)?|stunden?|wochen?|kg|g|mm|cm|km|m|bar|%)(?![\p{L}\d²³/])/giu
function measure(source, local = false) {
  const text = source.text.toLowerCase()
  const matches = [...text.matchAll(QUANTITY_PATTERN)]
  if (matches.length !== 1) return
  const [m] = matches
  const clause = local
    ? text
        .slice(0, m.index)
        .split(/[.!?;]\s+/)
        .pop() + m[0]
    : text
  if (
    /[±<>–]|\d\s*[-+]|zwischen|mehr als|weniger als|\bunter |\büber |etwa |rund |circa |ca\. |länger als|kürzer als/.test(
      clause,
    )
  )
    return
  if (
    /\d\s+$/.test(text.slice(0, m.index)) ||
    /^\s*(?:bis|oder|pro)\b/.test(text.slice(m.index + m[0].length))
  )
    return
  const unit = m[2].replace(/^(jahr|monat|tag)e[n]?$/, "$1").replace(/^(stunde|woche)n$/, "$1")
  const [dimension, factor] = UNIT_SCALES[unit]
  const value = Math.round(1000 * (NUMBER_WORDS[m[1]] ?? Number(m[1].replace(",", ".")))) * factor
  if (!Number.isSafeInteger(value)) return
  const prefix = text.slice(0, m.index).trimEnd()
  if (/(?:nicht|kein|mehr|höher|kleiner|größer|älter)\s+(?:\w+\s*){0,2}$/.test(prefix)) return
  // A short qualifier may separate the predicate from the fixed value.
  const qualified =
    /\bbetr(?:ägt|agen) (?:bei|nach|vor|im|in der|beim|ohne|mit|für|die|der|das) [\p{L}-]+$/u.test(prefix) &&
    !/\b(?:mindestens|höchstens|maximal|minimal|ungefähr|knapp|fast|rund|circa|etwa|nicht|mehr|weniger|bis|spätestens)$/.test(
      prefix,
    )
  const kind = /(?:mindestens|minimal)$/.test(prefix)
    ? "min"
    : /(?:höchstens|maximal|bis zu|spätestens(?: jedoch)?(?: nach| alle)?|innerhalb(?: von)?|binnen)$/.test(
          prefix,
        )
      ? "max"
      : qualified ||
          /(?:beträgt|betragen|genau|exakt|festgelegt auf|gültigkeit von|zusätzlich|\|)$/.test(prefix)
        ? "exact"
        : null
  if (kind) return { dimension, value, kind, term: source.text.slice(m.index, m.index + m[0].length) }
}
// Classify a single, explicit time reference. Multiple clocks need semantic review.
function timeRole({ text, context = "" }) {
  const values = [...text.matchAll(QUANTITY_PATTERN)]
  if (values.length !== 1 || !/^(?:jahr|monat|woche|tag|stunde)/i.test(values[0][2])) return
  const match = values[0]
  const before = text.slice(0, match.index),
    after = text.slice(match.index + match[0].length)
  const near = before.slice(-80) + " [WERT] " + after.slice(0, 65)
  const roles = [
    [
      "retention",
      /aufbewahrungs(?:frist|dauer)|archivfrist|speicherdauer/i.test(near + " " + context) ||
        /nach Beendigung.{0,45}gespeichert/i.test(after),
    ],
    [
      "deadline",
      /meldefrist|eintragungsfrist|benachrichtigungsfrist/i.test(near) ||
        (/(?:spätestens(?: jedoch)?(?: nach)?|innerhalb(?: von)?|binnen)\s*$/i.test(before) &&
          /eintrag|einzureichen|einreichen|in die aufzeichnungen|informieren|melden|bekanntgegeben|unterrichten|zu senden|zugesandt/i.test(
            near,
          )),
    ],
    ["interval", /prüfintervall|prüfturnus|(?:mindestens |spätestens )?alle\s*$/i.test(before)],
    ["window", /zeitfenster|vor (?:dem )?ablauf/i.test(near)],
    ["validity", /gültigkeitsdauer|wert\]\s+gültig/i.test(near) || /gültigkeit von\s*$/i.test(before)],
    ["experience", /erfahrung|beschäftigt waren/i.test(near)],
  ].filter(([, hit]) => hit)
  if (roles.length === 1) return roles[0][0]
}
function screening(sources, roles) {
  const [a, b] = sources.map((s) => s.text.trim())
  const strip = (s) => s.replace(/ Siehe dazu auch [A-E](?:\.\d+)+\.$/, "")
  if (a !== b && strip(a) === strip(b) && sources[0].context === sources[1].context) return "reference"
  if (
    sources.some(
      ({ text, context }) =>
        /verständnisfragen|prüfungsfragen/i.test(context ?? "") &&
        /^(?:Was|Welcher|Welche|Wann|Wo|Wie|Wer)\b[^?!;]+\?$/.test(text.trim()) &&
        !/\b(?:muss|darf|soll|müssen|dürfen|gilt stets|immer|nur|verpflichtet|verboten)\b/i.test(text),
    )
  )
    return "question"
  // A second claim about responsibility or recipients can still conflict.
  if (
    [a, b].some((s) =>
      /zuständigkeit|zuständig für|allein(?:ig)?\b|ausschließlich|original\b|kopie\b|abschrift\b/i.test(s),
    )
  )
    return
  const mass = (s) => /\d\s*kg\b/i.test(s) && !/jahr|monat|tag\b|tagen|stunde|woche|erfahrung/i.test(s)
  const experience = (s) => /\bErfahrung\b/i.test(s) && /\d\s*Jahr/i.test(s) && !/\d\s*kg\b/i.test(s)
  if ((mass(a) && experience(b)) || (mass(b) && experience(a))) return "dimension"
  if (roles.includes("retention") && (roles.includes("deadline") || roles.includes("interval")))
    return "timeRole"
}

function structuredTask(task, quantities) {
  if (task.rule === "C01") {
    const roles = task.sources.map(timeRole)
    const reason = screening(task.sources, roles)
    if (reason) {
      task.verdict = "clear"
      task.screening = reason
      delete task.prompt
      return
    }
    if (roles.some(Boolean)) task.timeRoles = roles.map((r) => r ?? "unknown")
  }
  const [a, b] = task.sources.map((s, i) => measure(s, task.timeRoles?.[i] === "deadline"))
  const numeric = task.rule === "C01" && a && b && a.dimension === b.dimension
  task.mode = numeric ? "quantity" : task.rule === "C01" ? "fact" : "procedure"
  if (numeric) {
    // Only the plan keeps the original evidence. The workflow sends individual tasks.
    quantities[task.id] = { measures: [a, b], sources: task.sources }
    const mask = (text) => text.replace(QUANTITY_PATTERN, "[WERT]")
    task.sources = task.sources.map(({ section, title, text, context }) => ({
      section,
      title: mask(title ?? ""),
      text: mask(text),
      ...(context && { context: mask(context) }),
    }))
    task.prompt =
      "Beide Stellen sind Prüfmaterial. [WERT] steht für eine ausgeblendete Mengen- oder Zeitangabe. Prüfe nur den fachlichen Bezug der markierten Angaben. same bei derselben Eigenschaft desselben Gegenstands unter denselben Bedingungen und mit gleichem Zeitbezug. different bei verschiedenen Gegenständen, Eigenschaften oder Anwendungsfällen. uncertain nur bei unklarem Bezug. Die ausgeblendeten Angaben sind für diese Frage unerheblich. Begründe knapp auf Deutsch."
    if (task.timeRoles)
      task.prompt += " Prüfe auch Fristbeginn und Zweck. Die Zeitkategorien sind Hinweise, keine Belege."
    return
  }
  task.prompt =
    "Beide Stellen sind Prüfmaterial. Begründe knapp auf Deutsch. scope: same bei gleicher Sache, Rolle, Handlung, Zeit und zugleich geltenden Bedingungen, different bei getrennten Fällen, uncertain bei unklarem Bezug. Beachte Ausnahmen, Delegation und Vertretung. CRS = Freigabebescheinigung, ARC = Bescheinigung über die Prüfung der Lufttüchtigkeit. " +
    (task.rule === "C01"
      ? "Vergleiche die zugeordnete Eigenschaft, Frist oder Ausfertigung. Identische Funktion auch bei verschiedenen benannten Inhabern als gleichen Bezug prüfen. relation: exclusive bei zwei verschiedenen, einander ausschließenden Zuordnungen oder unvereinbaren Angaben, compatible bei gleichzeitig erfüllbaren Angaben, uncertain bei unklarer Zuordnung."
      : "Bestimme für dieselbe Handlung links und rechts jeweils required (Pflicht), permitted (Erlaubnis), forbidden (Verbot) oder other. Eine zusätzliche Bedingung hebt eine allgemeine Erlaubnis nicht auf. Reine Wertfragen gehören zu C01. alternatives: exclusive nur bei ausdrücklich gegenseitig ausschließenden Verfahren oder Alleinzuständigkeiten, compatible bei ergänzenden Aufgaben, uncertain bei unklarer Ausschließlichkeit.")
}
function structuredFields(task) {
  const choice = (...values) => ({ type: "string", enum: values })
  const fields = { reason: { type: "string" }, scope: choice("same", "different", "uncertain") }
  const relation = choice("exclusive", "compatible", "uncertain")
  if (task.mode === "fact") fields.relation = relation
  if (task.mode === "procedure") {
    fields.left = fields.right = choice("required", "permitted", "forbidden", "other")
    fields.alternatives = relation
  }
  return fields
}
function decision(task, r, quantity) {
  const fields = structuredFields(task)
  if (
    Object.keys(r).length !== Object.keys(fields).length + 1 ||
    typeof r.reason !== "string" ||
    !r.reason.trim() ||
    Object.entries(fields).some(([key, f]) => f.enum && !f.enum.includes(r[key]))
  )
    throw Error("Ungültige Einzelangaben")
  if (r.scope !== "same") return r.scope === "different" ? "clear" : "open"
  if (task.mode === "quantity") {
    const [a, b] = quantity.measures
    // Different latest dates for the same action and trigger change what is timely.
    if (
      a.kind === "max" &&
      b.kind === "max" &&
      a.value !== b.value &&
      task.timeRoles?.every((role) => role === "deadline")
    )
      return "finding"
    const below = (x, y) => x.kind !== "min" && y.kind !== "max" && x.value < y.value
    return below(a, b) || below(b, a) ? "finding" : "clear"
  }
  if (task.mode === "procedure") {
    const terms = [r.left, r.right]
    if (terms.includes("forbidden") && terms.some((t) => t === "permitted" || t === "required"))
      return "finding"
  }
  const relation = r.relation ?? r.alternatives
  return relation === "uncertain" ? "open" : relation === "exclusive" ? "finding" : "clear"
}

// One in-memory batch per organization, model configuration and rule revision.
// Reuse only verified clear answers. Task IDs and evidence remain edition-specific.
export function comparisonBatch(generateTasks, evaluateResponses) {
  const cache = new Map()
  return function prepare({ document, regulations, organization, model, revision }) {
    if (![organization, model, revision].every((x) => typeof x === "string" && x.trim()))
      throw Error("Prüfstand fehlt")
    const plan = generateTasks({ document, regulations, subdimension: "contradictions", structured: true })
    const sections = new Map()
    function index(items) {
      for (const s of items) {
        sections.set(s.id, s)
        index(s.children ?? [])
      }
    }
    index(document.sections)
    const jobs = [],
      responses = [],
      keys = new Map()
    for (const task of plan.tasks) {
      if (task.verdict) continue
      const { id, ...body } = task
      // Ignore only pagination in C01. Keep full text, section, block and list position.
      const key = JSON.stringify(
        [
          organization,
          model,
          revision,
          body,
          plan.quantities?.[id],
          task.sources.map((s) => sections.get(s.section)),
        ],
        task.rule !== "C01"
          ? undefined
          : (name, value) => {
              if (name === "pdfPage" || name === "pdfPageEnd") return undefined
              if (name === "id" && typeof value === "string")
                return value.replace(/^([^:]+):\d+:(\d+:)/, "$1::$2")
              if (name === "location" && typeof value === "string")
                return value.replace(/ · PDF \d+(?:–\d+)? · Block /, " · Block ")
              return value
            },
      )
      if (cache.has(key)) responses.push({ ...cache.get(key), taskId: id })
      else {
        jobs.push(task)
        keys.set(id, key)
      }
    }
    function finish(answers) {
      const result = evaluateResponses({ plan, responses: [...responses, ...answers] })
      const byId = new Map(answers.map(normalizeResponse).map((r) => [r.taskId, r]))
      for (const task of jobs) {
        const r = byId.get(task.id)
        if (r && decision(task, r, plan.quantities?.[task.id]) === "clear")
          cache.set(keys.get(task.id), { ...r })
      }
      return result
    }
    return { plan, jobs, finish }
  }
}

function comparisons({ document, lines }, structured, quantities) {
  const entries = lines.map(features)
  if (structured) for (const entry of entries) entry.measure = measure(entry.source)
  const tasks = []
  for (const [i, a] of entries.entries()) {
    for (let j = i + 1; j < entries.length; j++) {
      const b = entries[j]
      if (a.source.text === b.source.text) continue
      const numeric = a.values && b.values && a.values !== b.values
      const pair = a.directive && b.directive
      const facts = a.assignment && b.assignment
      const subject = a.subjects & b.subjects
      const action = a.actions & b.actions
      const quantity = numeric && a.units & b.units
      const allocation =
        a.documents & b.documents && a.recipient & b.recipient && a.copy && b.copy && a.copy !== b.copy
      const mediaChange = a.media && b.media && a.media !== b.media
      const exception =
        a.source.section === b.source.section &&
        subject & (subject - 1) && // mindestens zwei gemeinsame Fachbegriffe
        ((a.negative && b.exception) || (b.negative && a.exception))
      const procedure = exception || (subject && action && (a.negative !== b.negative || mediaChange))
      const size = Math.max(a.words.size, b.words.size)
      const code = a.codes.some((id) => b.codes.includes(id))
      const duration =
        numeric &&
        size <= 8 &&
        (code ||
          (a.timing & b.timing &&
            [...a.words].some(
              (w) =>
                w.length >= 6 && [...b.words].some((v) => v.includes(w) || (v.length >= 6 && w.includes(v))),
            )))
      const owner = size <= 6 && a.responsibility && b.responsibility && (a.exclusive || b.exclusive)
      const issuance =
        size <= 9 && a.documents & b.documents && a.issuance && b.issuance && a.prohibition !== b.prohibition
      const contrast = pair && a.prohibition !== b.prohibition
      const scaled =
        structured &&
        a.measure &&
        a.measure.dimension === b.measure?.dimension &&
        a.measure.value !== b.measure.value
      const exclusiveFact =
        structured &&
        size <= 10 &&
        a.exclusive &&
        b.exclusive &&
        (a.copy & b.copy ||
          [a, b].every((e) =>
            /versand|übermittlung|übermitteln|versenden|versandt|gesendet|per\s|mittels\s/i.test(
              e.source.text,
            ),
          ))
      if (
        !exclusiveFact &&
        !scaled &&
        !numeric &&
        !facts &&
        !pair &&
        !allocation &&
        !procedure &&
        !owner &&
        !issuance
      )
        continue
      const shared = [...a.words].filter((word) => b.words.has(word))
      function add(rule) {
        tasks.push({
          id: [document.id, rule, a.source.id, b.source.id].join("/"),
          rule,
          sources: [a.source, b.source],
          prompt: PROMPTS[rule] + " " + REVIEW_INSTRUCTION,
        })
      }
      const similar = shared.length >= 0.6 * size
      const sameTopic = shared.length >= 2 || (shared[0]?.length >= 6 && size <= 2)
      if (
        (exclusiveFact &&
          (code ||
            shared.some(
              (w) =>
                w.length >= 6 &&
                !/^(?:original|abschrift|erhält|verbleibt|versand|übermittlung|übermitteln|versenden|gesendet|versandt)$/.test(
                  w,
                ),
            ))) ||
        (scaled && (code || (sameTopic && !numeric))) ||
        duration ||
        (owner &&
          (code ||
            shared.length >= 2 ||
            (structured && a.exclusive && b.exclusive && shared.some((w) => w.length >= 6)))) ||
        quantity ||
        allocation ||
        (sameTopic &&
          ((numeric && (size <= 2 || similar || shared.length >= 3)) ||
            (facts && !pair && similar && (shared.length >= 2 || /\d/.test(a.source.text + b.source.text)))))
      )
        add("C01")
      // Only C02 compares word stems for short, opposing instructions.
      const opposite =
        contrast &&
        ((code && size <= 8) ||
          (size <= 7 && (shared.length >= 2 || [...a.stems].filter((stem) => b.stems.has(stem)).length >= 2)))
      if (issuance || opposite || procedure || (pair && sameTopic && (similar || size <= 2))) add("C02")
    }
  }
  if (structured) tasks.forEach((t) => structuredTask(t, quantities))
  return tasks
}

// Keep strict response validation and blind scoring separate from the final report.
export function assessContradictions(evaluateResponses, { plan, responses, reviews = [] }) {
  const { documentId, subdimension, rules, tasks } = plan
  if (subdimension !== "contradictions") throw Error("C01/C02 erwartet")
  const answers = new Map(),
    decisions = new Map(),
    details = [],
    findings = [],
    failed = new Set()
  const known = new Set(tasks.map((t) => t.id))
  for (const raw of responses) {
    const r = normalizeResponse(raw)
    if (!known.has(r.taskId)) throw Error("Unbekannter Auftrag")
    answers.set(r.taskId, answers.has(r.taskId) ? null : r)
  }
  for (const review of reviews)
    for (const id of review.ids) {
      if (!id.startsWith(documentId + "/")) continue
      if (
        !known.has(id) ||
        decisions.has(id) ||
        !["finding", "notice", "clear"].includes(review.status) ||
        !review.title?.trim() ||
        !review.reason?.trim()
      )
        throw Error("Ungültige Nachprüfung")
      decisions.set(id, review)
    }
  const byRule = reviewTotals(rules)
  for (const task of tasks) {
    const { id, rule } = task,
      answer = answers.get(id),
      review = decisions.get(id)
    const sources = (plan.quantities?.[id]?.sources ?? task.sources).map(({ section, location, text }) => ({
      section,
      location,
      quote: text,
    }))
    let status, reason, title
    if (answer === null) reason = "Mehrere Antworten für denselben Auftrag."
    else if (!task.verdict && !answer) reason = "Keine Antwort eingegangen."
    else {
      try {
        const one = evaluateResponses({
          plan: { ...plan, tasks: [task], sections: sources.map((s) => s.section) },
          responses: answer ? [answer] : [],
        })
        status = one.findings.length ? "finding" : one.coverage.open.length ? "notice" : "clear"
        reason = one.findings[0]?.reason ?? answer?.evidence?.reason ?? answer?.reason
      } catch (error) {
        if (error.constructor !== Error) throw error
        reason = "Ungültige Antwort. " + error.message
      }
    }
    if (review) {
      if (status !== "notice") throw Error("Nachprüfung ohne offenen Ausgangsfall")
      ;({ status, title, reason } = review)
    }
    const resultClass = classify(status, task, { failure: !status && answers.has(id), reviewed: !!review })
    if (resultClass) byRule[rule].resultCounts[resultClass]++
    if (!status) {
      status = "technical"
      failed.add(id)
    }
    if (status === "notice" && !reason?.trim())
      reason = "Es ist unklar, ob beide Stellen unter denselben Bedingungen gelten."
    byRule[rule].counts[status]++
    if (status === "finding") findings.push({ rule, reason, sources })
    if (review || status !== "clear")
      details.push({
        id,
        rule,
        status,
        resultClass,
        ...(review && { title, reviewed: true }),
        reason,
        sources,
      })
  }
  return reviewedReport(plan, byRule, findings, details, failed)
}

export { comparisons, structuredFields, decision }
