export const RULES = {
  K03: {
    version: 1,
    mode: "local",
    name: "Instandhaltung bei ARC-Verlängerung",
    question:
      "Erlaubt das CAE unabhängiges freigabeberechtigtes Personal bei der ARC-Verlängerung auch außerhalb der Piloten-/Eigentümerarbeiten?",
    explanation:
      "ML.A.902(b) beschränkt die Ausnahme auf Piloten-/Eigentümerarbeiten. Geprüft werden ausdrückliche Bedingungen nach Teil-ML. Unklare Ausnahmen bleiben offen.",
  },
}

const ml = /\b(?:ML\.A\.90[12]|Teil[ -]ML)\b/i
const partM = /\b(?:M\.A\.90[12]|Teil[ -]M)\b/i
const employee = /unabhängige[msn]? freigabeberechtigte[msn]? personal/i
const extension = /verlängerung (?:des |der )?ARC\b|ARC[- ]Verlängerung/i

// Resolve the applicable regime from the nearest section with a legal reference.
function regime(lines) {
  const scopes = new Map()
  for (const { section, text, title } of lines) {
    const scope = title + " " + text
    if (ml.test(scope) || partM.test(scope))
      scopes.set(section, !partM.test(scope) && scopes.get(section) !== false)
  }
  return (section) => {
    while (section) {
      if (scopes.has(section)) return scopes.get(section)
      section = section.split(".").slice(0, -1).join(".")
    }
    return false
  }
}

function decide({ title, context = "", text }) {
  if (
    /beispiel|entwurf|früher|historisch|aufgehoben|nicht |kein|sofern|falls|nur für|ausschließlich|beschränkt|ausgenommen|gilt nur|wenn |unzulässig|verboten|\?/i.test(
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

export function arcTasks({ document, lines }, regulations) {
  if (regulations && (regulations.subject !== "CAE" || regulations.regime !== "EASA")) return []
  const applies = regime(lines)
  const tasks = []
  for (const line of lines) {
    if (
      !employee.test(line.text) ||
      !extension.test([line.title, line.context, line.text].join(" ")) ||
      !applies(line.section)
    )
      continue
    const status = decide(line)
    const reason = {
      finding:
        "Die Bedingung lässt unabhängiges freigabeberechtigtes Personal auch für andere Arbeiten als Piloten-/Eigentümerarbeiten zu.",
      clear: "Die genannte Ausnahme bezieht sich auf Piloten-/Eigentümerarbeiten.",
      open: "Der Geltungsbereich der Ausnahme ist nicht eindeutig.",
    }[status]
    tasks.push({
      id: [document.id, "K03", line.id].join("/"),
      rule: "K03",
      section: line.section,
      term: "arcMaintenance",
      verdict: status,
      assessment: { rule: "K03", status, reason: "ML.A.902(b) · " + reason, sources: [line] },
    })
  }
  return tasks
}
