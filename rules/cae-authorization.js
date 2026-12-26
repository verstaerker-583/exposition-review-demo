import { maintenanceCategory } from "./cae-scope.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

function definition(aspect, name, question, explanation) {
  return { version: 1, mode: "local", aspect, name, question, explanation }
}
export const AUTHORIZATION = {
  V50: definition(
    "completeness",
    "Alternative Werkzeuge",
    "Sind ausdrücklich vorgesehene gleichwertige Alternativen für Routinearbeiten benannt?",
    "Ausleihe, Einkauf und Vollständigkeitskontrolle allein sind keine Werkzeugsubstitution. Die technische Gleichwertigkeit bleibt ungeprüft.",
  ),
  V51: definition(
    "completeness",
    "Übernommene Rechte",
    "Grenzt das CAE die übernommenen Rechte bei einer Überleitung ab?",
    "Nur ausdrückliche Überleitungen nach der genannten Vorschrift prüfen. Eine frühere Genehmigung oder die Umstellung des AMP genügt nicht.",
  ),
  K74: {
    ...definition(
      "conditions",
      "Erstgenehmigung",
      "Genehmigt die zuständige Behörde die Erstausgabe?",
      "Nur Aussagen zur erstmaligen Ausgabe auswerten. Titelblatt, Änderungsdienst und interne Freigabe späterer Ausgaben bleiben getrennt.",
    ),
    version: 2,
  },
  K75: {
    ...definition(
      "roles",
      "Kategorien des Arbeitsumfangs",
      "Bleiben die genannten Instandhaltungsarbeiten innerhalb der ausgewiesenen Kategorien?",
      "Angaben zur Genehmigung mit dem Arbeitsumfang und der Rechtematrix abgleichen. Separate Urkunden und Musterlisten werden nicht vorausgesetzt.",
    ),
    version: 3,
  },
  K76: definition(
    "conditions",
    "Qualifikation des Personals",
    "Sind Bewertung und Dokumentation der Qualifikation für das gesamte Personal geregelt?",
    "Personalakte, Kompetenznachweise und benannte Personengruppen zusammenführen. Nachweise einzelner Lizenzinhaber allein reichen nicht.",
  ),
}
function tools(lines, add) {
  const applies = lines.find((l) =>
    /für die Routine-Instandhaltung gleichwertige Alternativwerkzeuge ein|gleichwertige Ersatzwerkzeuge für die Routine-Instandhaltung zulässig/i.test(
      l.text,
    ),
  )
  if (!applies) return
  for (const l of lines) {
    if (/Werkzeuge bleiben unbenannt|Benennung der Alternativen entfällt/i.test(l.text))
      add("finding", l, applies)
    if (
      /^(?:Als Alternative verwenden wir|Ersatz für das vorgeschriebene Werkzeug ist) [\p{L}-]+ [A-Z]{2,}-?\d+\.$/u.test(
        l.text,
      )
    )
      add("clear", l, applies)
  }
}
function inherited(lines, add, request) {
  const ref = request.when.match(/Artikel \d+ Absatz \d+/)?.[0]
  const grant =
    ref &&
    lines.find((l) => l.text.includes(ref) && /übernimmt Rechte .*aus der früheren Genehmigung/.test(l.text))
  if (!grant) return
  for (const l of lines) {
    if (
      /übernommene Arbeitsumfang bleibt unbegrenzt|übernehmen sämtliche Rechte ohne Abgrenzung/i.test(l.text)
    )
      add("finding", l, grant)
    if (
      /(?:Übernommene Rechte beschränken sich auf|übernommene Arbeitsumfang umfasst nur) (?:Instandhaltung|Prüfung der Lufttüchtigkeit) für \p{L}+\./iu.test(
        l.text,
      )
    )
      add("clear", l, grant)
  }
}
function initial(lines, add) {
  for (const l of lines) {
    const phrase =
      /^Die (?:Erstausgabe|erste Ausgabe|erstmalige Ausgabe) (?:des CAE|dieses Handbuchs) (.+?)\.$/i.exec(
        l.text,
      )?.[1]
    if (!phrase) continue
    if (
      /^(?:genehmigt (?:allein|nur|ausschließlich) (?:der Betriebsleiter|die CAO|die Geschäftsführung)|bedarf keiner behördlichen Genehmigung|wird ausschließlich intern genehmigt)$/i.test(
        phrase,
      )
    )
      add("finding", l)
    else if (
      /^(?:muss vom LBA genehmigt werden|(?:genehmigt|bedarf der Genehmigung durch) (?:die zuständige Behörde|das LBA|die Genehmigungsbehörde))$/i.test(
        phrase,
      )
    )
      add("clear", l)
    else {
      const passive =
        /^w(?:ird|urde) (?:gemäß CAO\.A\.025\(b\) )?(nicht )?durch (?:die zuständige Behörde|das LBA|die Genehmigungsbehörde) genehmigt$/i.exec(
          phrase,
        )
      if (passive) add(passive[1] ? "finding" : "clear", l)
    }
  }
}
function namedScope(lines, add) {
  const granted = lines.filter((l) =>
    /^(?:Behördlich zugelassene Kategorien|Genehmigung des LBA für Instandhaltung): /i.test(l.text),
  )
  if (granted.length !== 1) return
  const allowed = granted[0].text
    .split(": ")[1]
    .replace(/\.$/, "")
    .toLowerCase()
    .split(/, | und /)
  for (const l of lines) {
    const work = /^(?:Unser Arbeitsumfang|Der Scope of Work): Instandhaltung für (\p{L}+)\.$/iu.exec(l.text)
    if (!work || !allowed.every((s) => /^\p{L}+$/u.test(s))) continue
    add(allowed.includes(work[1].toLowerCase()) ? "clear" : "finding", l, granted[0])
  }
}
function matrixScope(input, active, add) {
  const matrix = input.view?.scopeTasks?.find((t) => t.rule === "V01")
  const scope = matrix?.assessment.sources
  if (!scope) return
  const rows = scope.map(maintenanceCategory).filter(Boolean)

  for (const l of active) {
    const claim =
      /dürfen (.+?) aller Hersteller instand gehalten werden|Instandhaltung von (Flugzeugen) mit|(?:Elektromotoren|Turbinen) werden nur in (Motorseglern)/i.exec(
        l.text,
      )
    if (!claim) continue
    if (matrix.verdict !== "clear" || !rows.length) {
      add("open", ...scope, l)
      continue
    }
    const categories = (claim[1] ?? claim[2] ?? claim[3])
      .split(/ sowie | und /)
      .map((s) => s.split(" ")[0].replace(/n$/, "").toLowerCase())
    const grants = categories.map((s) =>
      rows.filter((r) =>
        r.category
          .toLowerCase()
          .split(/[^\p{L}]+/u)
          .includes(s),
      ),
    )
    const status = grants.some((g) => g.length && g.every((r) => !r.allowed))
      ? "finding"
      : grants.every((g) => g.length && g.every((r) => r.allowed))
        ? "clear"
        : "open"
    add(status, ...scope, l)
  }
}
function qualifications(lines, add) {
  for (const l of lines) {
    if (
      /bewertet die Qualifikation aller Beschäftigten ohne Dokumentation|dokumentiert die Qualifikation nur für Führungskräfte|verzichtet auf die Bewertung der Personalqualifikation/.test(
        l.text,
      )
    )
      add("finding", l)
    if (
      /bewertet und dokumentiert die Qualifikation aller Beschäftigten|prüft die Qualifikation des gesamten Personals und dokumentiert das Ergebnis/.test(
        l.text,
      )
    )
      add("clear", l)
  }
  const find = (re) => lines.find((l) => re.test(l.text))
  const files = find(/führt eine geeignete Personalmappe/)
  const evaluation = find(/Kompetenznachweise durch .*Evaluierung/)
  const managers = find(/Qualifikation des Leitungspersonals .*bewertet/)
  if (files && evaluation && managers) add("clear", files, evaluation, managers)
  const list = find(/führt Aufzeichnungen über Lizenzen und zutreffende Qualifikationen/)
  const check = find(/prüft die Gültigkeit der Lizenz und das Vorliegen der notwendigen Erfahrung/)
  if (list && check) add("open", list, check)
}
const controls = {
  V50: [
    "alternativeTools",
    tools,
    "Alternative Ausrüstung",
    "Die Alternative ist identifiziert.",
    "Die Benennung entfällt ausdrücklich.",
  ],
  V51: [
    "legacyScope",
    inherited,
    "Übernommene Rechte",
    "Die übernommenen Rechte sind abgegrenzt.",
    "Die Abgrenzung wird ausdrücklich ausgeschlossen.",
  ],
  K74: [
    "initialApproval",
    initial,
    "Genehmigung der zuständigen Behörde",
    "Die Behörde genehmigt die Erstausgabe.",
    "Die Erstgenehmigung wird allein intern erteilt.",
  ],
  K75: [
    "scopeConsistency",
    namedScope,
    "Klassen und Kategorien",
    "Die genannte Instandhaltung entspricht den ausgewiesenen Kategorien.",
    "Die genannte Kategorie liegt außerhalb der angegebenen Genehmigung.",
  ],
  K76: [
    "staffQualification",
    qualifications,
    "des gesamten Personals",
    "Bewertung und Dokumentation sind für das Personal beschrieben.",
    "Bewertung oder Dokumentation ist ausdrücklich eingeschränkt.",
  ],
}
export function caeAuthorization(input, regulations, rule) {
  if (regulations.subject !== "CAE") return []
  const [term, inspect, expected, clear, finding] = controls[rule],
    facts = []
  const req = regulations.requirements[term]
  if (!req?.text.includes(expected)) return []
  const active = input.lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  const add = (status, ...sources) => facts.push({ term, status, sources })
  if (rule === "K75") matrixScope(input, active, add)
  if (rule === "K76") inspect(active, add)
  else for (const lines of Object.values(Object.groupBy(active, (l) => l.section))) inspect(lines, add, req)
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule,
      terms: [term],
      applies: () => true,
      messages: {
        clear,
        finding,
        open: "Die Angaben sind widersprüchlich oder decken nur einen Teil des Anwendungsbereichs ab.",
      },
    },
  ])
}
