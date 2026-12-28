import { scopeFacts } from "./scope-rights.js"
import { caeChanges } from "./cae-changes.js"
import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

function check(term, definition, guard, inspect, ...messages) {
  const [clear, finding, open] = messages
  return {
    term,
    definition,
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
  const [prior] = caeChanges(input, reg, "K62")
  if (prior?.verdict === "open") return add("open", ...prior.assessment.sources)
  if (prior?.verdict !== "clear") return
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
  if (/beaufsichtigte Prüfung nach CAO\.A\.045\(b\)/i.test(s)) {
    if (/genügt ein intern freigegebenes Verfahren|ohne behördliche Genehmigung/.test(s)) add("finding")
    for (const [, rest] of s.matchAll(/genehmigt die zuständige Behörde das Verfahren\b([^.!?;]*)/gi))
      add(!rest ? "clear" : /^ nicht$/i.test(rest) ? "finding" : "open")
    if (/vom LBA genehmigte Verfahren anzuwenden(?=\.|$)/i.test(s))
      add(/\bnicht\b/i.test(s) ? "open" : "clear")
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
  for (const [, person, rest] of s.matchAll(
    /Nach erfolgreicher beaufsichtigter Prüfung erkennt (?:die zuständige Behörde|das LBA) ([^.!?;]+?) förmlich als ARS an\b([^.!?;]*)/gi,
  )) {
    if (rest || /\b(?:nur|keine?|teilweise)\b/i.test(person)) add("open")
    else if (/ nicht$/i.test(person)) add("finding")
    else add(/\bnicht\b/i.test(person) ? "open" : "clear")
  }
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
  if (/Lufttüchtigkeitsprüfung nach Teil-ML nicht abgeschlossen werden/i.test(s)) {
    if (/ausschließlich den Halter|verzichtet .*auf die Meldung an die Behörde/.test(s)) add("finding")
    for (const [, timing, rest] of s.matchAll(
      /informiert (?:der Prüfer|die CAO) die zuständige Behörde des Eintragungsmitgliedstaats (unverzüglich|so bald wie möglich)\b([^.!?;]*)/gi,
    )) {
      if (/^,? (?:aber )?nur auf (?:ausdrückliche )?(?:Nachfrage|Anfrage|Aufforderung)$/i.test(rest))
        add("finding")
      else if (rest) add("open")
      else if (/unverzüglich/i.test(timing) || requirement.endsWith(timing.toLowerCase() + ".")) add("clear")
      else add("open")
    }
  }
  if (/Prüfung der Lufttüchtigkeit mit nicht eindeutigem Ergebnis .*LBA/.test(s)) add("open")
  if (/In solchen Fällen ist der Leiter .*Lufttüchtigkeit zu benachrichtigen/.test(s)) {
    const ban = all.find((l) => /ARC darf nicht ausgestellt werden, wenn/.test(l.text))
    if (ban) add("open", ban)
  }
}
const transfer =
  /(?:Übertragung|Transfer|Wechsel|Übergang|Abgabe) (?:der |des )?(?:Lufttüchtigkeitsführung|Führung|Aufrechterhaltung der Lufttüchtigkeit|Überwachungstätigkeit|Verantwortung für die Lufttüchtigkeit)|(?:CAO|CAMO)-Wechsel|(?:Lufttüchtigkeitsführung|Führung der Lufttüchtigkeit|Aufrechterhaltung der Lufttüchtigkeit).{0,55}(?:übertragen|übergeht|wechselt)/i
const closure =
  /Tätigkeitsende|endet die (?:gesamte )?Tätigkeit (?:der CAO|des Betriebs)|Betriebs(?:einstellung|aufgabe|schließung)|(?:Beendigung|Einstellung|Aufgabe|Ende) (?:der |des |unserer? )?(?:Geschäfts)?(?:Tätigkeit|Betrieb)|beendet .{0,40}(?:ihre |die )?Tätigkeit|(?:Tätigkeit|Betrieb) (?:dauerhaft |endgültig )?(?:eingestellt|beendet|ein)\b/i
const successor =
  /(?:übernehmende[nr]?|neue[nr]?|künftig zuständige[nr]?) (?:Person|Stelle|Organisation|CAO|CAMO)|Nachfolger(?:in)?\b/i
const owner = /(?:Luftfahrzeug|Flugzeug)?Eigentümer(?:in)?\b/i
const records = /\b(?:Lufttüchtigkeits)?(?:Aufzeichnungen|Akten|Unterlagen|Nachweise)\b/i

const handoverNoun = /(?:Übergabe|Weitergabe|Herausgabe)\b/i
const delivery =
  /übergibt|übergeben|aus(?:zu)?händig|ausgehändigt|übermittel[nt]|erhält|bekommt|empfängt|gehen (?:.{1,55} )?an /i

// Keep the event, records and recipient in the same statement. An actor is not a recipient.
function destination(s, party) {
  const match = party.exec(s)
  if (!match) return
  const before = s.slice(0, match.index)
  const after = s.slice(match.index + match[0].length)
  if (
    /(?:erhält|bekommt|empfängt) (?:die|der) $/i.test(before) ||
    /^(?: des Luftfahrzeuge?s)? (?:erhält|bekommt|empfängt)\b/i.test(after)
  )
    return "received"
  if (
    /an (?:die|den) $/i.test(before) &&
    transfer.test(before) &&
    !records.test(before) &&
    !delivery.test(before) &&
    !handoverNoun.test(before)
  )
    return
  const feminine = /(?:in|Organisation|CAO|CAMO|Person|Stelle)$/i.test(match[0])
  if ((feminine ? /(?:an die|der) $/i : /(?:an den|dem) $/i).test(before))
    return /nicht (?:an (?:die|den)|dem|der) $/i.test(before) ? "denied" : "to"
}
function recordStatus(s, party) {
  const target = destination(s, party)
  // Naming a transfer, even with its correct recipient, does not impose it.
  if (handoverNoun.test(s)) {
    if (!target || /\b(?:nicht|kein\w*|sofern|soweit|außer)\b/i.test(s)) return "open"
    if (
      /schließ(?:t|en) [^,;]*?(?:jede|die) (?:Übergabe|Herausgabe|Weitergabe) .+ aus(?=[,.;!]|$)|\b(?:ist|wird) (?:verboten|ausgeschlossen|untersagt)|freien? Ermessen|nach Belieben|darf (?:dauerhaft |endgültig )?verweigert werden/i.test(
        s,
      )
    )
      return "finding"
    if (!delivery.test(s)) return "open"
  }
  if (
    /nicht (?:nur|immer)|\b(?:oder|sofern|soweit|ausgenommen|außer|optional|freiwillig|Ermessen|verweigern|kann|können|dürfen|darf|ohne)\b|auf (?:Anfrage|Verlangen|Antrag)/i.test(
      s,
    )
  )
    return "open"
  if (
    target === "denied" ||
    (target &&
      /(?:nicht|niemals|nie) (?:übergeben|ausgehändigt|übermittelt)\b|keine (?:Lufttüchtigkeits)?(?:Aufzeichnungen|Akten|Unterlagen)/i.test(
        s,
      ))
  )
    return "finding"
  if (/\b(?:nicht|keine[nr]?|nie|niemals|keinesfalls)\b/i.test(s)) return "open"
  if (
    /(?:ausschließlich|nur) (?:an )?(?:den|die|dem|der|das) (?:bisherige[nr]? )?(?:Halter|LBA|Aufsichtsbehörde|Behörde|Instandhaltungsbetrieb|Archiv)\b/i.test(
      s,
    )
  )
    return "finding"
  if (!target || /\b(?:nur|statt|anstelle|teilweise|einige|ausgewählte|Teil)\b/i.test(s)) return "open"
  const complete =
    /(?:alle|sämtliche|vollständigen?|vorgeschriebenen?) (?:(?:einschlägigen|aufbewahrten|vorgeschriebenen|geführten) )?(?:Aufzeichnungen|Lufttüchtigkeits(?:aufzeichnungen|akten|unterlagen|nachweise))\b/iu.test(
      s,
    ) || /CAO\.A\.090\s*\(a\)\s*\(2\)\s*(?:bis|–|-)\s*\(5\)/i.test(s)
  return complete ? "clear" : "open"
}
function handover(text, all, add, requirement, term) {
  const change = term === "recordHandover"
  const party = change ? successor : owner
  if (!party.test(requirement)) return
  for (const s of text.split(/(?<=[.!?;])\s+(?=\p{Lu})/u)) {
    if (!(change ? transfer : closure).test(s) || !records.test(s)) continue
    if ((change ? closure : transfer).test(s) || /aufzubewahren/i.test(s)) add("open")
    else if (delivery.test(s) || handoverNoun.test(s)) add(recordStatus(s, party))
  }
}
function backup(s, all, add) {
  for (const sentence of s.split(/(?<=[.!?])\s+/))
    if (/Sicherungshardware für Instandhaltungsaufzeichnungen/i.test(sentence)) add(storageStatus(sentence))
}
function storageStatus(s) {
  // A denial of co-location alone proves neither a separate site nor suitable conditions.
  const storage = s.replace(/\bnicht im selben Raum wie die Originale\b/gi, "")
  if (/\bnicht\b/i.test(storage)) return "open"
  const same = /im selben Raum wie die Originale/i.test(storage),
    separate = /an einem anderen (?:Ort|Standort)\b/i.test(storage)
  const unsafe = /ungeschützt vor (?:Hitze und )?Feuchtigkeit/i.test(storage),
    safe = /\bgeschützt vor Hitze und Feuchtigkeit|in geeigneter Umgebung/i.test(storage)
  if ((same && separate) || (unsafe && safe)) return "open"
  if (same || unsafe) return "finding"
  return separate && safe ? "clear" : "open"
}
const checks = {
  V52: check(
    "ndt",
    { title: "Zerstörungsfreie Prüfungen im eigenen Betrieb", version: 1, mode: "local" },
    "selbst instand gehaltenen",
    ndt,
    "Verfahren und Personal sind beschrieben.",
    "Auf ein Verfahren wird ausdrücklich verzichtet.",
    "Die Ausnahme belegt kein eigenes Verfahren.",
  ),
  K77: check(
    "changeCategories",
    { title: "Meldeweg je Änderungsart", version: 3, mode: "local" },
    "CAO.A.105(b)",
    changes,
    "Vorabmitteilung und interne Kontrolle sind zugeordnet.",
    "Eine vorab zu meldende Änderung wird nur intern oder nachträglich behandelt.",
    "Die Zuordnung aller Genehmigungsbedingungen und einschlägigen Arbeitsumfangsänderungen ist nicht eindeutig.",
  ),
  K78: check(
    "reviewProcedureApproval",
    { title: "Genehmigung des Prüfverfahrens", version: 2, mode: "local" },
    "genehmigten Verfahren",
    procedure,
    "Die Behörde genehmigt das Verfahren.",
    "Die behördliche Verfahrensgenehmigung wird ausgeschlossen.",
    "Die Aufsicht belegt die Verfahrensgenehmigung nicht.",
  ),
  K79: check(
    "reviewFormalRecognition",
    { title: "Förmliche Anerkennung als Prüfpersonal", version: 2, mode: "local" },
    "förmlich",
    recognition,
    "Die behördliche Anerkennung ist von der internen Bestellung getrennt.",
    "Die förmliche Anerkennung durch die Behörde ist ausgeschlossen.",
    "Die Prüfung der Voraussetzungen allein belegt keine förmliche Anerkennung.",
  ),
  K80: check(
    "reviewIncomplete",
    {
      title: "Meldung bei unmöglichem Prüfabschluss",
      version: 2,
      mode: "local",
      explanation:
        "Gefährliche Mängel sind ein eigener Meldeanlass. Eine Höchstfrist allein belegt keine schnellstmögliche Meldung.",
    },
    "Behörde des Eintragungsmitgliedstaats",
    incomplete,
    "Adressat und Zeitpunkt stimmen überein.",
    "Die Behördenmeldung ist ausgeschlossen oder an eine zusätzliche Bedingung geknüpft.",
    "Anlass, Adressat oder frühestmöglicher Zeitpunkt bleiben unklar.",
  ),
  K81: check(
    "recordHandover",
    { title: "Aktenübergabe bei Wechsel der Lufttüchtigkeitsführung", version: 4, mode: "local" },
    "(a)(2) bis (5)",
    handover,
    "Die übernehmende Stelle erhält die Aufzeichnungen.",
    "Die vollständige Übergabe an die übernehmende Stelle ist nicht vorgeschrieben.",
    "Empfänger oder Umfang der Übergabe bleiben unklar.",
  ),
  K82: check(
    "recordClosure",
    { title: "Aktenübergabe bei Tätigkeitsende", version: 4, mode: "local" },
    "(a)(2) bis (5)",
    handover,
    "Der Eigentümer erhält die Aufzeichnungen.",
    "Die vollständige Übergabe an den Eigentümer ist nicht vorgeschrieben.",
    "Vollständigkeit und Verbleib aller einschlägigen Aufzeichnungen bleiben offen.",
  ),
  K83: check(
    "backupLocation",
    { title: "Lagerort und Schutz der Sicherungshardware", version: 2, mode: "local" },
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
  const lines = inspect === handover ? input.view.evidence(regulations.requirements[term]) : input.lines
  const active = lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  if (rule === "K77")
    changes(input, regulations, active, (status, ...sources) => facts.push({ term, status, sources }))
  else
    for (const l of active)
      inspect(
        l.text,
        active,
        (status, ...more) => facts.push({ term, status, sources: [l, ...more] }),
        regulations.requirements[term].text,
        term,
      )
  return evidenceTasks(input.document, regulations, facts, [
    { rule, terms: [term], applies: () => true, messages },
  ])
}
