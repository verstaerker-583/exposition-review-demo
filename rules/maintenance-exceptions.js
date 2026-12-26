import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const MAINTENANCE_EXCEPTIONS = {
  V42: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Begrenzte Pilotenfreigabe",
    question: "Ist für jede genutzte Pilotenausnahme ein Verfahren beschrieben?",
    explanation:
      "Gewerblichen Einsatz, verantwortlichen Piloten, Lizenz und praktische Schulung prüfen. Bei Vorflugkontrollen ist die ausdrückliche Erlaubnis der Lufttüchtigkeitsanweisung erforderlich. Piloten-/Eigentümerarbeiten bleiben getrennt.",
  },
  V43: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Vergabe spezieller Leistungen",
    question: "Wie sichert die CAO Qualifikation und Kontrolle der beauftragten Betriebe?",
    explanation:
      "Verfahren und Nachweise je Leistungsart zusammenführen. Die tatsächliche Überwachung bleibt ungeprüft.",
  },
}
export const pilotTerms = ["pilotPreflight", "pilotRemote"]
function authorization(s, pre) {
  if (!/begrenzte Freigabeberechtigung|limited certification authori[sz]ation/i.test(s)) return
  if (
    !(
      pre
        ? /wiederholten? Vorflugkontroll|repetitive preflight/i
        : /fern (?:von )?eines?m? unterstützten Ort|remote unsupported/i
    ).test(s)
  )
    return
  if (
    !/gewerblichem Flugbetrieb|commercial operations/i.test(s) ||
    !/verantwortlichen (?:Piloten|Luftfahrzeugführer)|pilot in command/i.test(s)
  )
    return "open"
  if (
    /ohne Schulung|without training/i.test(s) ||
    (pre && /Verbot durch die LTA|AD prohibits crew action/i.test(s))
  )
    return "finding"
  if (
    pre &&
    !/ausdrücklicher Erlaubnis der LTA für die Flugbesatzung|AD expressly permits crew action/i.test(s)
  )
    return "open"
  return /erteilt|grants/i.test(s) &&
    /Flugbesatzungslizenz|flight crew licen[cs]e/i.test(s) &&
    /praktischer Schulung|practical training/i.test(s) &&
    !/kein|nicht|does not|without|ohne/i.test(s)
    ? "clear"
    : "open"
}
function pilots(groups, req, term, add) {
  const pre = term === pilotTerms[0]
  const clause = req.when?.match(/(CAO\.A\.\d+\(c\))\((\d)\)/)
  if (!clause || Number(clause[2]) !== (pre ? 1 : 2)) return
  const uses = []
  for (const lines of groups)
    for (const l of lines) {
      const status = authorization(l.text, pre)
      if (status) uses.push({ status, l })
    }
  for (const { status, l } of uses) add(term, status, l)
  for (const lines of groups) {
    const ref = lines.find(
      (l) =>
        /Begrenzte Freigabe/i.test(l.title) &&
        l.text.replaceAll(" ", "").includes(clause[1]) &&
        !/\(c\)\s*\(\d/.test(l.text),
    )
    const excluded = lines.find((l) =>
      /^(?:Nicht belegt|Solche Privilegien werden nicht genutzt|Wir nutzen keine dieser Ausnahmen)\.$/i.test(
        l.text,
      ),
    )
    if (ref && excluded && lines.length === 2) add(term, uses.length ? "open" : "clear", excluded, ref)
  }
}
function service(lines, clause, all, add) {
  const fact = (status, ...sources) => add("specialServices", status, ...sources)
  for (const l of lines) {
    const s = l.text
    if (!/vergibt .*?(?:Schweißarbeiten|Rissprüfungen|Kalibrierungen)|subcontracts welding/i.test(s)) continue
    if (/ohne Kontrolle durch die CAO|without any CAO oversight/i.test(s)) fact("finding", l)
    else if (
      /an qualifizierte Betriebe und prüft Zulassung und Arbeitsberichte|qualified providers, verifies their certificates and audits the work/i.test(
        s,
      )
    )
      fact("clear", l)
  }
  const ref = lines.find((l) => l.text.replaceAll(" ", "").includes(clause))
  if (!ref) return
  const find = (re) => lines.find((l) => re.test(l.text))
  const special = find(/speziellen Leistungen .*an andere[n]? Organisationen vergeben/)
  const monitor = find(/unter dem Qualitätssystem der CAO arbeiten und von ihr überwacht/)
  const certificate = all.find(
    (l) =>
      l.section.startsWith(ref.section + ".") &&
      /extern zu kalibrieren.*akkreditiert.*gültigen Zertifizierung.*Scope of Work/.test(l.text),
  )
  if (special && monitor && certificate) fact("clear", special, ref, monitor, certificate)
  const scope = find(/vergibt .*Schweißarbeiten .*ZfP .*Unterauftragnehmer/)
  const supervision = find(/Schweißerzeugnis.*Überwachung durch Schweißbericht/)
  const audit = find(/Betriebsgenehmigung nach EASA.*Andere Organisationen .*Audits zu bewerten/)
  const staff = find(/Personal .*Qualifikation für die beauftragten Arbeiten/)
  const repeat = find(/Wiederholungsaudits.*Auditplan/)
  if (scope && supervision && audit && staff && repeat)
    fact("clear", scope, ref, supervision, audit, staff, repeat)
}
export function maintenanceExceptions(input, regulations) {
  if (regulations.subject !== "CAE") return []
  const facts = [],
    add = (term, status, ...sources) => facts.push({ term, status, sources })
  const all = input.lines.filter(
    (l) =>
      !obsoleteChart(l.title) && !/:note\d+$/.test(l.id) && !/früher|stattdessen|Entwurf|draft/i.test(l.text),
  )
  const groups = Object.values(Object.groupBy(all, (l) => l.section))
  const req = regulations.requirements
  for (const term of pilotTerms) if (req[term]) pilots(groups, req[term], term, add)
  const clause = req.specialServices?.when?.match(/CAO\.A\.\d+\(a\)\(2\)/)?.[0]
  if (clause) for (const lines of groups) service(lines, clause, all, add)
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V42",
      terms: pilotTerms,
      applies: (r) => r.text.includes("begrenzte Freigabeberechtigung"),
      messages: {
        clear: "Das Verfahren ist beschrieben oder der zugehörige Ausnahmeabschnitt ausdrücklich ungenutzt.",
        finding: "Die Freigabe erlaubt einen Verstoß gegen die Schulungs- oder Durchführungsvoraussetzungen.",
        open: "Die Voraussetzungen sind unklar oder die Angaben widersprechen sich.",
      },
    },
    {
      rule: "V43",
      terms: ["specialServices"],
      applies: (r) => r.text.includes("qualifizierte Organisationen unter Kontrolle"),
      messages: {
        clear: "Qualifikationsnachweis und Kontrolle sind geregelt.",
        finding: "Die Vergabe schließt eine Kontrolle durch die CAO aus.",
        open: "Die Angaben zur Überwachung widersprechen sich.",
      },
    },
  ])
}
