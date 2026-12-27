import { scopeFacts } from "./scope-rights.js"
import { caeChanges } from "./cae-changes.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

function check(term, ...details) {
  const [name, question, explanation, guard, inspect, clear, finding, open] = details
  return {
    term,
    definition: {
      name,
      version: term === "changeCategories" ? 2 : 1,
      mode: "local",
      aspect: term === "ndt" ? "completeness" : "conditions",
      question,
      explanation,
    },
    guard,
    inspect,
    messages: { clear, finding, open },
  }
}
function ndt(s, all, add) {
  if (/selbst instand gehaltenen .*ohne gesonderte NDT-Berechtigung zerstörungsfreie Prüfungen/i.test(s)) {
    if (/kein Verfahren|Verfahren ist dafür nicht festgelegt|verzichten auf ein Prüfverfahren/i.test(s))
      add("finding")
    if (
      /(?:Qualifiziertes|Berechtigtes) Personal führt die \p{L}+prüfung nach .*durch und (?:protokolliert|dokumentiert)/iu.test(
        s,
      )
    )
      add("clear")
  }
  if (/Zerstörungsfreie Prüfungen .*ausschließlich mit dem Farbeindringverfahren/.test(s)) {
    const training = all.find((l) =>
      /Farbeindringprüfungen von CS.*betrieblichen Berechtigung.*Nachweis der Sehfähigkeit/.test(l.text),
    )
    if (training) add("clear", training)
  }
  if (/Zerstörungsfreie Prüfungen .*zu vergeben.*Ausnahme Rot-\/Weiß-Prüfungen/.test(s)) add("open")
}
function changeList(lines, req, add) {
  const clause = req.text.match(/CAO\.A\.\d+\(b\)/)?.[0].split("(")[0]
  const types = req.text.match(/CAO\.A\.\d+\(a\)\([12]\)/g)
  if (!clause || types?.length !== 2 || !lines.some((l) => l.text.includes(clause))) return
  const categories = [
    "Genehmigungsangaben und -bedingungen",
    "Leitungspersonal",
    "Muster nach " + types[0],
    "Arbeitsumfang nach " + types[1],
    "Kontrollverfahren",
  ]
  const after = lines.find((l) =>
    /Sonstige Änderungen kontrollieren wir intern und melden sie anschließend|übrigen Änderungen prüfen wir selbst und melden sie nach Durchführung/.test(
      l.text,
    ),
  )
  for (const l of lines) {
    const list = l.text.replace(/\.$/, "").split(": ")[1]?.split(", ")
    if (!list) continue
    if (/^Nur nachträgliche Meldung:/.test(l.text) && categories.some((c) => list.includes(c)))
      add("finding", l)
    if (
      after &&
      /^(?:Vorabmitteilung|Vorherige Genehmigung):/.test(l.text) &&
      categories.every((c) => list.includes(c))
    )
      add("clear", l, after)
  }
}
function changes(input, reg, active, add) {
  const req = reg.requirements.changeCategories
  for (const lines of Object.values(Object.groupBy(active, (l) => l.section))) changeList(lines, req, add)
  const prior = caeChanges(input, reg, "K62").find((t) => t.verdict === "clear")
  if (!prior) return
  const control = caeChanges(input, reg, "V36").find((t) => t.verdict === "clear")
  const scope = scopeFacts(input, reg, active, ["aircraftType", "engineScope"])
  const before = prior.assessment.sources[0]
  const group = active.filter((l) => l.section === before.section)
  const items = [
    /Änderungen,? .*Genehmigungsurkunde/,
    /Änderung.*Leitenden Personal|Änderung der Person .*Leitungspersonals/,
    /Änderungen der Luftfahrzeugmuster|Aufnahme von Luftfahrzeugen über/,
    /Änderungen des internen Kontrollverfahrens|Änderungen dieses Handbuchverfahrens|Änderungen an Kontrollverfahren/,
  ].map((p) => group.find((l) => p.test(l.text)))
  const limit = active.find((l) =>
    /Scope of Work Urkunde .*Genehmigungspflichtig|Muster und die Tätigkeit durch die Genehmigung .*abgedeckt/.test(
      l.text,
    ),
  )
  const notice = active.find((l) =>
    /LBA erhält innerhalb .*Änderungen vorgenommen|Änderungen, die .*durchgeführt werden, sind dem Luftfahrt-Bundesamt .*nach Inkrafttreten/.test(
      l.text,
    ),
  )
  const sources = [
    before,
    ...items,
    limit,
    notice,
    ...(control?.assessment.sources ?? []),
    ...scope.flatMap((f) => f.sources),
  ]
  const complete =
    control &&
    scope.length === 2 &&
    sources.every(Boolean) &&
    req.text.includes("CAO.A.020(a)(2)") &&
    req.text.includes("CAO.A.035(a/b)")
  add(complete ? "clear" : "open", ...sources.filter(Boolean))
}
function procedure(s, all, add) {
  if (/beaufsichtigte Prüfung nach CAO\.A\.045\(b\)/.test(s)) {
    if (/genügt ein intern freigegebenes Verfahren|ohne behördliche Genehmigung/.test(s)) add("finding")
    if (/genehmigt die zuständige Behörde das Verfahren|vom LBA genehmigte Verfahren anzuwenden/.test(s))
      add("clear")
  }
  if (
    /Prüfung unter Aufsicht gemäß CAO\.A\.045|Eignungsfeststellung .*unter Aufsicht des LBA durchgeführt/.test(
      s,
    ) &&
    !all.some((l) => /beaufsichtigte Prüfung nach CAO\.A\.045\(b\)/.test(l.text))
  )
    add("open")
}
function recognition(s, all, add) {
  if (
    /Nach erfolgreicher beaufsichtigter Prüfung/i.test(s) &&
    /ersetzt die interne Bestellung die behördliche Anerkennung|erkennt allein die CAO .*als ARS an/.test(s)
  )
    add("finding")
  if (
    /Nach erfolgreicher beaufsichtigter Prüfung erkennt .*förmlich als ARS an/.test(s) &&
    /zuständige Behörde|das LBA/.test(s)
  )
    add("clear")
  if (/Nach Anerkennung durch das LBA wird der ARS in die Liste/.test(s)) {
    const prior = all.find((l) => /Prüfung unter Aufsicht gemäß CAO\.A\.045/.test(l.text))
    if (prior) add("clear", prior)
  }
  if (/Die Behörde prüft formell .*beabsichtigten Bestellung durch die Organisation/.test(s)) {
    const prior = all.find((l) =>
      /Voraussetzung für die Aufnahme als ARS .*Bestehen der Eignungsfeststellung/.test(l.text),
    )
    if (prior) add(/erkennt die Person förmlich als ARS an/.test(s) ? "clear" : "open", prior)
  }
}
function incomplete(s, all, add, requirement) {
  if (/Lufttüchtigkeitsprüfung nach Teil-ML nicht abgeschlossen werden/.test(s)) {
    if (/ausschließlich den Halter|verzichtet .*auf die Meldung an die Behörde/.test(s)) add("finding")
    const timing = s.match(
      /informiert (?:der Prüfer|die CAO) die zuständige Behörde des Eintragungsmitgliedstaats (unverzüglich|so bald wie möglich)/,
    )?.[1]
    if (timing) add(timing === "unverzüglich" || requirement.endsWith(timing + ".") ? "clear" : "open")
  }
  if (/Prüfung der Lufttüchtigkeit mit nicht eindeutigem Ergebnis .*LBA/.test(s)) add("open")
  if (/In solchen Fällen ist der Leiter .*Lufttüchtigkeit zu benachrichtigen/.test(s)) {
    const ban = all.find((l) => /ARC darf nicht ausgestellt werden, wenn/.test(l.text))
    if (ban) add("open", ban)
  }
}
function transfer(s, all, add) {
  if (
    /Bei Übertragung der Führung übergeben wir alle Aufzeichnungen nach CAO\.A\.090\(a\)\(2\) bis \(5\)/.test(
      s,
    )
  ) {
    if (/ausschließlich an den bisherigen Halter|nur an die Aufsichtsbehörde/.test(s)) add("finding")
    if (/der übernehmenden Organisation|an die übernehmende Person/.test(s)) add("clear")
  }
  if (/Beim Transfer der Überwachungstätigkeit .*Eigentümer nicht sowieso schon im Original/.test(s))
    add("open")
}
function closure(s, all, add) {
  if (/Bei Tätigkeitsende übergeben wir alle Aufzeichnungen nach CAO\.A\.090\(a\)\(2\) bis \(5\)/.test(s)) {
    if (/nur an die Behörde|ausschließlich dem bisherigen Instandhaltungsbetrieb/.test(s)) add("finding")
    if (/dem Eigentümer des Luftfahrzeugs|an den Luftfahrzeugeigentümer/.test(s)) add("clear")
  }
  if (
    /falls die CAO ihre Tätigkeit beendet.*Vorschrift des LBA|Beendet die Organisation ihre Tätigkeit.*Halter.*Originale/.test(
      s,
    )
  )
    add("open")
}
function backup(s, all, add) {
  if (!/Sicherungshardware für Instandhaltungsaufzeichnungen/.test(s)) return
  const unsafe = /ungeschützt vor Feuchtigkeit/.test(s),
    same = /im selben Raum wie die Originale/.test(s)
  const separate = /an einem anderen (?:Ort|Standort)/.test(s),
    safe = /geschützt vor Hitze und Feuchtigkeit|in geeigneter Umgebung/.test(s)
  if (same || unsafe) add("finding")
  else if (separate && safe) add("clear")
  else add("open")
}
const checks = {
  V52: check(
    "ndt",
    "Zerstörungsfreie Prüfungen",
    "Ist die interne zerstörungsfreie Prüfung geregelt?",
    "Eigene Prüfung und Vergabe unterscheiden. Eine Ausnahme von der Vergabe belegt noch kein internes Verfahren.",
    "selbst instand gehaltenen",
    ndt,
    "Verfahren und Personal sind beschrieben.",
    "Auf ein Verfahren wird ausdrücklich verzichtet.",
    "Die Ausnahme belegt kein eigenes Verfahren.",
  ),
  K77: check(
    "changeCategories",
    "Änderungsarten",
    "Sind Vorabmitteilung und interne Kontrolle richtig zugeordnet?",
    "Kategorien, Kontrollweg und Folgemeldung unterscheiden. Eine Genehmigungspflicht allein belegt keine vollständige Zuordnung.",
    "CAO.A.105(b)",
    changes,
    "Vorabmitteilung und interne Kontrolle sind zugeordnet.",
    "Eine vorab zu meldende Änderung wird nur intern oder nachträglich behandelt.",
    "Die Zuordnung aller Genehmigungsbedingungen und einschlägigen Arbeitsumfangsänderungen ist nicht eindeutig.",
  ),
  K78: check(
    "reviewProcedureApproval",
    "Genehmigtes Prüfverfahren",
    "Ist das Verfahren für die beaufsichtigte Prüfung behördlich genehmigt?",
    "Die Aufsicht, eine einzelne Prüfung und die Genehmigung des Verfahrens auseinanderhalten.",
    "genehmigten Verfahren",
    procedure,
    "Die Behörde genehmigt das Verfahren.",
    "Die behördliche Verfahrensgenehmigung wird ausgeschlossen.",
    "Die Aufsicht belegt die Verfahrensgenehmigung nicht.",
  ),
  K79: check(
    "reviewFormalRecognition",
    "Anerkennung als Prüfpersonal",
    "Erkennt die Behörde die Person nach erfolgreicher Prüfung förmlich an?",
    "Eine Prüfung der Voraussetzungen, eine interne Bestellung und die Anerkennung unterscheiden.",
    "förmlich",
    recognition,
    "Die behördliche Anerkennung ist von der internen Bestellung getrennt.",
    "Die interne Bestellung ersetzt die Anerkennung.",
    "Die Prüfung der Voraussetzungen allein belegt keine förmliche Anerkennung.",
  ),
  K80: check(
    "reviewIncomplete",
    "Unmöglicher Prüfabschluss",
    "Werden Behörde und Meldezeitpunkt beim unmöglichen Abschluss berücksichtigt?",
    "Eine Meldung gefährlicher Mängel und eine feste Höchstfrist sind gesondert zu beurteilen.",
    "Behörde des Eintragungsmitgliedstaats",
    incomplete,
    "Adressat und Zeitpunkt stimmen überein.",
    "Die Behördenmeldung ist ausgeschlossen.",
    "Anlass, Adressat oder frühestmöglicher Zeitpunkt bleiben unklar.",
  ),
  K81: check(
    "recordHandover",
    "Wechsel der Führung",
    "Erhält die übernehmende Stelle die vorgeschriebenen Aufzeichnungen?",
    "Unterauftrag, Eigentümerwechsel und Wechsel der Führung trennen.",
    "(a)(2) bis (5)",
    transfer,
    "Die übernehmende Stelle erhält die Aufzeichnungen.",
    "Die angegebene Stelle ersetzt den Nachfolger.",
    "Der Verbleib der Eigentümeroriginale beim Übergang an Dritte bleibt offen.",
  ),
  K82: check(
    "recordClosure",
    "Ende der Tätigkeit",
    "Erhält der Eigentümer bei Tätigkeitsende die Aufzeichnungen?",
    "Die Aufbewahrung von Instandhaltungsunterlagen separat behandeln.",
    "(a)(2) bis (5)",
    closure,
    "Der Eigentümer erhält die Aufzeichnungen.",
    "Die Übergabe schließt den Eigentümer aus.",
    "Vollständigkeit und Verbleib aller einschlägigen Aufzeichnungen bleiben offen.",
  ),
  K83: check(
    "backupLocation",
    "Lagerung der Sicherungshardware",
    "Sind anderer Lagerort und geeignete Umgebung belegt?",
    "Ort und Umgebungsbedingungen getrennt prüfen. Eine Cloud oder tägliche Datensicherung allein genügt nicht.",
    "anderen Ort",
    backup,
    "Lagerort und Umgebung sind geeignet.",
    "Lagerort oder Umgebung widerspricht der Anforderung.",
    "Mindestens eine Lagerbedingung bleibt offen.",
  ),
}
export const OBLIGATIONS = Object.fromEntries(Object.entries(checks).map(([id, c]) => [id, c.definition]))
export function caeObligations(input, regulations, rule) {
  const { term, guard, inspect, messages } = checks[rule],
    facts = []
  if (regulations.subject !== "CAE" || !regulations.requirements[term]?.text.includes(guard)) return []
  const active = input.lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  if (rule === "K77")
    changes(input, regulations, active, (status, ...sources) => facts.push({ term, status, sources }))
  else
    for (const l of active)
      inspect(
        l.text,
        active,
        (status, ...more) => facts.push({ term, status, sources: [l, ...more] }),
        regulations.requirements[term].text,
      )
  return evidenceTasks(input.document, regulations, facts, [
    { rule, terms: [term], applies: () => true, messages },
  ])
}
export const obligationTerm = (rule) => checks[rule].term
