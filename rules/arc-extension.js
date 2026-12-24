export const RULES = {
  K03: {
    version: 3,
    mode: "local",
    name: "Bedingungen der ARC-Verlängerung",
    question: "Widersprechen die Bedingungen der ARC-Verlängerung den Vorgaben aus ML.A.902(b)?",
    explanation:
      "Geprüft werden durchgehende Betreuung seit ARC-Ausstellung, die Ausnahme für Piloten-/Eigentümerarbeiten und der Ausschluss bei Hinweisen auf fehlende Lufttüchtigkeit. Eine Vertragsdauer allein bleibt offen.",
  },
}

const ml = /\b(?:ML\.A\.90[12]|Teil[ -]ML)\b/i
const partM = /\b(?:M\.A\.90[12]|Teil[ -]M)\b/i
const employee = /unabhängige[msn]? freigabeberechtigte[msn]? personal/i
const extension = /verlängerung (?:des |der )?ARC\b|ARC[- ]Verlängerung/i

// Resolve the applicable regime from the nearest section with a legal reference.
export function regime(lines, includeReview = false) {
  const scopes = new Map()
  for (const { section, text, title } of lines) {
    const scope = title + " " + text
    const excluded =
      includeReview &&
      /ausschließlich.{0,80}Teil-ML\b.{0,80}keine Empfehlungen.{0,60}M\.A\.901\b/i.test(scope)
    const other = !excluded && (partM.test(scope) || (includeReview && /\bM\.A\.90\d\b/i.test(scope)))
    if (ml.test(scope) || other || (includeReview && /\bML\.A\.90\d\b/i.test(scope)))
      scopes.set(section, !other && scopes.get(section) !== false)
  }
  return (section) => {
    while (section) {
      if (scopes.has(section)) return scopes.get(section)
      section = section.split(".").slice(0, -1).join(".")
    }
    return false
  }
}

function maintenance({ title, context = "", text }) {
  if (
    /nicht |kein|nur für|ausschließlich|beschränkt|ausgenommen|gilt nur|wenn |unzulässig|verboten|\?/i.test(
      [title, context, text].join(" "),
    )
  )
    return "open"
  const sentences = text.split(/(?<=\.)\s+(?=[A-ZÄÖÜ])/u).filter((s) => employee.test(s))
  if (sentences.length !== 1) return "open"
  const [statement] = sentences
  const subject = statement.split(/\s+(?:muss|müssen|kann|können|darf|dürfen)\s+/i)
  if (subject.length !== 2) return "open"
  const [work, predicate] = subject
  if (
    !/^(?:(?:in einem|durch einen) (?:genehmigten )?instandhaltungsbetrieb oder |auch )?durch unabhängiges freigabeberechtigtes personal (?:durchgeführt|erfolgt)(?: und freigegeben)? (?:werden|worden sein)\.?$/i.test(
      predicate,
    )
  )
    return "open"
  if (
    /^(?:die )?pilot(?:en)?\/(?:halter|eigentümer)[- ]instandhaltung$|^(?:die )?(?:instandhaltung|instandhaltungsarbeiten) durch den pilot(?:en)?\/(?:halter|eigentümer)$/i.test(
      work,
    ) &&
    /^(?:auch )?durch /i.test(predicate)
  )
    return "clear"
  const general = work.replace(
    /, außer (?:der |den )(?:durch das instandhaltungsprogramm festgelegten )?(?:instandhaltung|instandhaltungsarbeiten) durch den pilot(?:en)?\/(?:halter|eigentümer),$/i,
    "",
  )
  if (
    /^(?:(?:jede|jegliche|die gesamte) (?:instandsetzung|instandhaltung)|(?:alle|sämtliche) (?:instandhaltungsarbeiten|instandsetzungen|reparaturen))$/i.test(
      general,
    )
  )
    return "finding"
  return "open"
}

const control =
  /vertraglich.{0,60}gebunden|(?:betreuung|führung|betreut|geführt).{0,80}(?:ausstellung|unterbrech|kontinuierlich|durchgehend|lückenlos)|(?:seit|ab) (?:der )?(?:ARC-)?Ausstellung.{0,100}(?:betreu|führ)|unterbrechung der (?:betreuung|führung)/i
const airworthiness =
  /nicht lufttüchtig|fehlende[rn]? lufttüchtigkeit|zweifeln? an der lufttüchtigkeit|luftuntüchtigkeit/i
const exclusion =
  /beispiel|entwurf|früher|historisch|aufgehoben|sofern|falls|\?|ausgenommen|wenn |ehemalig|entfällt|veraltet/i

function continuity(text) {
  // A minimum contract duration alone says nothing about uninterrupted management.
  const interruption = text.match(
    /^(?:eine )?unterbrechung(?:en)? der (?:betreuung|führung)(?: durch (?:die verlängernde|diese) (?:CAO|Organisation))? seit (?:der )?(?:ARC-Ausstellung|Ausstellung des ARC) (?:ist|sind) (zulässig|erlaubt|unschädlich|unzulässig|ausgeschlossen|nicht zulässig|nicht erlaubt)\.?$/i,
  )
  if (interruption) return /^(zulässig|erlaubt|unschädlich)$/i.test(interruption[1]) ? "finding" : "clear"
  const management = text.match(
    /^das luftfahrzeug muss seit (?:der )?(?:ARC-Ausstellung|Ausstellung des ARC) (durchgehend|ununterbrochen|lückenlos|kontinuierlich|auch mit unterbrechungen) (?:durch|von) (die verlängernde|der verlängernden|diese|dieser|eine andere|einer anderen) (?:CAO|Organisation) betreut worden sein\.?$/i,
  )
  if (!management) return "open"
  return /andere|unterbrechungen/i.test(management[0]) ? "finding" : "clear"
}

function flightCondition(text) {
  if (
    /^der (?:CAO|organisation|verlängernden CAO) liegen (?:keine nachweise oder gründe|weder nachweise noch gründe) für die annahme vor, dass das luftfahrzeug nicht lufttüchtig ist\.?$/i.test(
      text,
    )
  )
    return "clear"
  const exception = text.match(
    /^(?:das ARC darf|die verlängerung des ARC darf) (?:auch )?(?:bei|trotz) (?:begründeten zweifeln an der lufttüchtigkeit|begründeter zweifel an der lufttüchtigkeit|nachweisen fehlender lufttüchtigkeit|nachgewiesener luftuntüchtigkeit|nachgewiesener fehlender lufttüchtigkeit)(?: des luftfahrzeugs)? (nicht )?(?:verlängert werden|erfolgen)\.?$/i,
  )
  if (exception) return exception[1] ? "clear" : "finding"
  const barrier = text.match(
    /^(?:begründete zweifel an der lufttüchtigkeit|nachweise fehlender lufttüchtigkeit|gründe für die annahme fehlender lufttüchtigkeit)(?: des luftfahrzeugs)? schließen (?:die |eine )?(?:ARC-Verlängerung|Verlängerung des ARC) (nicht )?aus\.?$/i,
  )
  return barrier ? (barrier[1] ? "finding" : "clear") : "open"
}

const conditions = [
  {
    term: "arcControlPeriod",
    pattern: control,
    assess: ({ text }) => continuity(text),
    finding:
      "Die Bedingung lässt eine Unterbrechung oder die Betreuung durch eine andere Organisation seit ARC-Ausstellung zu.",
    clear: "Die Aussage zur durchgehenden Betreuung ist mit der Vorgabe vereinbar.",
    open: "Ob die verlängernde Organisation das Luftfahrzeug seit ARC-Ausstellung durchgehend betreut hat, bleibt offen.",
  },
  {
    term: "arcMaintenance",
    pattern: employee,
    assess: maintenance,
    finding:
      "Die Bedingung lässt unabhängiges freigabeberechtigtes Personal auch für andere Arbeiten als Piloten-/Eigentümerarbeiten zu.",
    clear: "Die genannte Ausnahme bezieht sich auf Piloten-/Eigentümerarbeiten.",
    open: "Der Geltungsbereich der Ausnahme ist nicht eindeutig.",
  },
  {
    term: "arcAirworthiness",
    pattern: airworthiness,
    assess: ({ text }) => flightCondition(text),
    finding:
      "Die Aussage lässt eine Verlängerung trotz Nachweisen oder begründeter Zweifel an der Lufttüchtigkeit zu.",
    clear: "Die Aussage zum Ausschluss bei fehlender Lufttüchtigkeit ist mit der Vorgabe vereinbar.",
    open: "Die Folge möglicher Zweifel an der Lufttüchtigkeit bleibt unklar.",
  },
]

export function arcTasks({ document, lines }, regulations) {
  if (regulations && (regulations.subject !== "CAE" || regulations.regime !== "EASA")) return []
  const applies = regime(lines)
  const tasks = []
  for (const line of lines) {
    const scope = [line.title, line.context, line.text].join(" ")
    if (!extension.test(scope) || !applies(line.section)) continue
    const relevant = conditions.filter((c) => c.pattern.test(line.text))
    for (const condition of relevant) {
      const status =
        exclusion.test(scope) ||
        /nicht |unzulässig|untersagt|verboten|unzutreffend|kein |keine /i.test(
          [line.context, line.title].join(" "),
        ) ||
        relevant.length > 1
          ? "open"
          : condition.assess(line)
      const id = [document.id, "K03", line.id]
      if (condition.term !== "arcMaintenance") id.push(condition.term)
      tasks.push({
        id: id.join("/"),
        rule: "K03",
        section: line.section,
        term: condition.term,
        verdict: status,
        assessment: { rule: "K03", status, reason: "ML.A.902(b) · " + condition[status], sources: [line] },
      })
    }
  }
  return tasks
}
