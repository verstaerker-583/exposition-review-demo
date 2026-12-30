import { qualifiedAction, statements } from "./statements.js"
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
  const [prior] = caeChanges(input, reg, "notifyBeforeChange")
  if (prior?.verdict === "open") return add("open", ...prior.assessment.sources)
  if (prior?.verdict !== "clear") return
  const control = caeChanges(input, reg, "verifyChangeControl").find((t) => t.verdict === "clear")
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
  for (const sentence of s.split(/(?<=[.!?;])\s+/)) {
    if (
      !/(?:Lufttüchtigkeitsprüfung|Prüfung der Lufttüchtigkeit) nach Teil-ML? nicht abgeschlossen werden,/i.test(
        sentence,
      ) ||
      sentence.endsWith("?")
    )
      continue
    const action = sentence.split(/nicht abgeschlossen werden,\s*/i)[1].replace(/[.!;]$/, "")
    if (
      /^(?:informiert (?:der Prüfer|die CAO) (?:ausschließlich|nur) den Halter|verzichtet (?:der Prüfer|die CAO) auf die Meldung an die (?:zuständige )?Behörde)$/i.test(
        action,
      )
    ) {
      add("finding")
      continue
    }
    const match =
      /^informiert (?:der Prüfer|die CAO) die zuständige Behörde des Eintragungs(?:mitglied)?staats (.+)$/i.exec(
        action,
      )
    if (!match) continue
    const timing = /^(unverzüglich|so bald wie möglich)\b/i.exec(match[1])?.[1]
    const rest = match[1].slice(timing?.length ?? 0).trim()
    if (
      /^(?:,\s*)?(?:aber )?(?:(?:nur|erst) auf (?:ausdrückliche )?(?:Nachfrage|Anfrage|Aufforderung)|nur bei gefährlichen Mängeln|erst nach (?:Ablauf von )?\d+ (?:Stunden|Tagen)|nicht)$/i.test(
        rest,
      )
    )
      add("finding")
    else if (timing) {
      if (rest) add("open")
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
  /090\s*\(f\)|(?:CAO|CAMO|Zuständigkeits|Betreuer)-?wechsel|^(?=.*(?:Führung|Lufttüchtigkeit|Überwachungstätigkeit|zuständigkeit|CAMO))(?=.*(?:wechsel|übertr|transfer|übergang|abgabe|übern[ai]|geht .+ über|abgibt|betraut))/i
const closure =
  /090\s*\(g\)|Tätigkeitsende|Betriebs(?:ende|einstellung|aufgabe|schließung|stilllegung)|\b(?:beend|endet|Ende\b|Einstellung|eingestellt|stellt(?= .+ ein\b)|aufgabe|aufgegeben|gibt(?= .+ auf\b)|schließ|Stillleg|stillgelegt|auflös)[^,;]{0,40}\b(?:Tätigkeit|Betrieb)|\b(?:Tätigkeit|Betrieb|CAO)\b[^,;]{1,32}\b(?:beendet|endet|eingestellt|aufgegeben|stillgelegt|aufgelöst)|\b(?:Schließung|Stilllegung|Auflösung|Ende) der (?:Organisation|CAO)\b/i
const successor =
  /(?:(?:übernehmend|nachfolgend|ander|neu|künftig zuständig|neu zuständig|künftig verantwortlich)\w* (?:verantwortliche[nr]? )?(?:Person|Stelle|Organisation|Betrieb|CAO|CAMO)|Nachfolge(?:r(?:in)?|betrieb)|Rechtsnachfolger(?:in)?)\b/i
const owner = /(?:Luftfahrzeug|Flugzeug)?Eigentümer(?:in|n)?\b/i
const records =
  /\b(?:Lufttüchtigkeits)?(?:Aufzeichnungen|Akten|Unterlagen|Nachweise|dokumentation|dossiers?)\b|\(a\)\s*\(2\)/i
const delivery =
  /Übergabe|Herausgabe|Weitergabe|Aushändigung|Übermittlung|Übersendung|Überlassung|Zustellung|Aufzubewahren|Empfang|übergibt|übergeben|aus(?:zu|ge)?händig|übermittel|überlass|überlässt|mitgegeben|zu(?:zu)?leit|zu(?:zu)?stell|übereign|sende[nt]|schick|erhalten|erhält|bekommt|empfängt|gehen (?:.{1,55} )?an /i
const recordStorage =
  /\b(?:auf(?:zu)?bewahren|aufbewahrt|archivieren|archiviert|Aufbewahrung|Archivierung)\b/i
const closureDelivery = new RegExp(delivery.source + "|" + recordStorage.source, "i")
const withholding =
  /vorenthalt|vorenthält|zurück(?:zu)?halt|zurückbehalt|behalten .+ zurück|unzugänglich|gesperrt|vernicht|unter Verschluss|untersagt|verweig|ausschluss|entscheidet .+frei|frei\w* (?:Ermessen|entscheiden)|nach Belieben|freiwillig|ersatzlos/i
const receive = /\b(?:bekommt|erhält|erhalten|empfängt)\b/i
const complete =
  /\b(?:alle|sämtlich\w*|vollständige\w*|vorgeschrieben\w*) (?:(?:einschlägigen|aufbewahrten|geführten|vorgeschriebenen|zugehörigen) )?(?:Lufttüchtigkeits)?(?:Aufzeichnungen|Akten|Unterlagen|Nachweise)\b|\bvollständig\b|\(a\)\s*\(2\)\s*(?:bis|–|-)\s*\(5\)/i

// Resolve recipient and sender separately. An organisation receiving the
// management function is not necessarily the recipient of the records.
function recipient({ clause, party, verb, context }) {
  if (!party) return false
  if (party.input !== clause)
    return (
      !!context &&
      ((receive.test(verb[0]) && /^(?:Er|Sie)\b/i.test(clause)) ||
        /\b(?:ih[mr]|ihnen|an (?:ihn|sie|diese)|dieser)\b/i.test(clause))
    )
  const before = clause.slice(0, party.index)
  const after = clause.slice(party.index + party[0].length)
  if (receive.test(verb[0])) {
    if (/\b(?:von|vom|für|durch|an) (?:de[rmn] )?$/i.test(before)) return false
    const between =
      verb.index < party.index
        ? clause.slice(verb.index + verb[0].length, party.index)
        : after.slice(0, verb.index - party.index - party[0].length)
    return !records.test(between) && !/\b(?:Halter|Betreiber|Versicherer|CAO)\b/i.test(between)
  }
  if (/\ban (?:den|die|das|eine?) /i.test(after.split(/\b(?:statt|anstelle)\b/i)[0])) return false
  if (
    /\ban (?:die|den|eine) $/i.test(before) &&
    transfer.test(before) &&
    verb.index > party.index &&
    !records.test(before)
  )
    return false
  if (/\b(?:ih[mr]|ihnen|dieser|diese)\b/i.test(after)) return true
  const feminine = /(?:in|Organisation|CAO|CAMO|Person|Stelle)$/i.test(party[0])
  return (
    feminine
      ? /\b(?:an (?:die|eine)|der|einer) (?:jeweiligen )?$/i
      : /\b(?:an (?:den|die)|dem) (?:jeweiligen )?$/i
  ).test(before)
}

function recordScope({ clause, verb, negated, denied }) {
  const exclusive = /\b(?:nur|ausschließlich|allein|lediglich)\b/i.test(clause)
  // A reference to the legal range can also modify an index or a receipt.
  const index = clause.search(records)
  const indirect =
    index === -1 ||
    /(?:Auszug|Verzeichnis|Liste|Bericht|Zusammenfassung|Kopie|Bestätigung|Beleg|Quittung|Nachricht|Auskunft|Übersicht|Verweis)\b/i.test(
      clause.slice(0, index),
    )
  if (denied || withholding.test(clause) || negated || (exclusive && indirect)) return "finding"
  if (
    indirect ||
    exclusive ||
    /ung$|gabe$|empfang/i.test(verb[0]) ||
    !complete.test(clause) ||
    /\b(?:Teil|darf|kann|dürfen|können)\b/i.test(clause)
  )
    return "open"
  return "clear"
}

function closureException({ sentence, clause, negated, limited }, add) {
  if (/Instandhaltungsaufzeichnungen|\(a\)\s*\(1\)/i.test(sentence)) {
    if (/Lufttüchtigkeit|\(a\)\s*\(2\)/i.test(sentence)) add("open")
    return true
  }
  if (/\b(?:bereits|schon)\b|noch nicht (?:vorhanden|vorlieg|besitzt|hat)/i.test(clause)) {
    add("open")
    return true
  }
  if (recordStorage.test(clause)) {
    const replacement =
      /(?:übergeben|auszuhändigen) oder (?:[^,;]+ )?(?:aufzubewahren|aufbewahrt|zu archivieren|archiviert)|(?:statt|anstelle) (?:der Übergabe an den Eigentümer|sie dem Eigentümer zu übergeben)/i.test(
        clause,
      )
    const specific = /Lufttüchtigkeitsaufzeichnungen|\(a\)\s*\(2\) bis \(5\)/i.test(clause)
    add(
      specific && replacement && !negated && !limited && !/Kopien|zusätzlich/i.test(clause)
        ? "finding"
        : "open",
    )
    return true
  }
  return false
}

function handoverProfile(change) {
  return {
    scope: change ? transfer : closure,
    otherScope: change ? closure : transfer,
    role: change ? successor : owner,
    object: records,
    action: change ? delivery : closureDelivery,
    deny: withholding,
  }
}
function handover(text, all, add, requirement, term) {
  const change = term === "recordHandover"
  const profile = handoverProfile(change)
  if (!profile.role.test(requirement)) return
  for (const claim of statements(text, profile)) {
    if (!change && closureException(claim, add)) continue
    const { clause, negated, denied, limited, party } = claim
    const substitute = clause.search(/\b(?:anstelle|statt)\b/i)
    const otherRecipient =
      /\b(?:nur|ausschließlich|allein|lediglich) (?:an (?:die|den|das)|dem|der(?= (?:zuständigen )?(?:Aufsichts)?Behörde)|im) (?:bisherige[nr]? |zuständigen )?(?:Halter|LBA|Aufsichtsbehörde|Behörde|Instandhaltungsbetrieb|Archiv|Betriebsarchiv|Mieter|Betreiber|Versicherer)\b/i.test(
        clause,
      )
    const destination = recipient(claim)
    if (
      change &&
      /\b(?:bereits|schon) (?:vorhanden|vorlieg|im Besitz|im Original)|\bnoch nicht (?:vorhanden|vorlieg|besitzt|hat)/i.test(
        clause,
      )
    )
      add("open")
    else if (/\b(?:oder|optional)\b/i.test(clause) || (/aufzubewahren/i.test(clause) && !denied)) add("open")
    else if (limited) add("open")
    else if (otherRecipient && !negated && !destination) add("finding")
    else if (substitute >= 0) add(destination && substitute < party.index ? "finding" : "open")
    else if (!destination) add("open")
    else add(recordScope(claim))
  }
}
export function handoverGap(rule, answer, quote, source) {
  const obligation = checks[rule]
  if (obligation?.inspect !== handover) return
  const change = obligation.term === "recordHandover"
  const [scope, other] = change ? [transfer, closure] : [closure, transfer]
  if (other.test(quote) && !scope.test(source.text)) return "Das Zitat betrifft einen anderen Übergabeanlass."
  if (answer === "yes" && qualifiedAction(source.text, quote, delivery, records))
    return "Eine Einschränkung der vollständigen Übergabe bleibt ungeklärt."
}

function backup(s, all, add) {
  for (const sentence of s.split(/(?<=[.!?])\s+/))
    if (
      !sentence.endsWith("?") &&
      /(?:Sicherungshardware für|EDV-Hardware für die Sicherung von) Instandhaltungsaufzeichnungen/i.test(
        sentence,
      )
    )
      add(storageStatus(sentence))
}
const sameLocation =
  /(?:im (?:selben|gleichen) Raum|am (?:selben|gleichen) (?:Ort|Standort)) wie (?:die (?:Originale|gesicherten Unterlagen|Instandhaltungsaufzeichnungen)|der Primärserver)\b/i
function storageStatus(s) {
  // A denial of co-location alone proves neither a separate site nor suitable conditions.
  const storage = s.replace(new RegExp("\\bnicht " + sameLocation.source, "gi"), "")
  if (/\b(?:nicht|nie|keinesfalls|verboten|untersagt|unzulässig|ausgeschlossen|vermeiden)\b/i.test(storage))
    return "open"
  const same = sameLocation.test(storage),
    separate = /an einem anderen (?:Ort|Standort)\b/i.test(storage)
  const unsafe =
      /ungeschützt vor (?:Hitze und )?Feuchtigkeit|in ungeeigneter Umgebung|unter ungeeigneten Umgebungsbedingungen/i.test(
        storage,
      ),
    safe =
      /\bgeschützt vor Hitze und Feuchtigkeit|in geeigneter Umgebung|unter geeigneten Umgebungsbedingungen/i.test(
        storage,
      )
  if ((same && separate) || (unsafe && safe)) return "open"
  if (same || unsafe) return "finding"
  return separate && safe ? "clear" : "open"
}
const checks = {
  checkNdtScope: check(
    "ndt",
    { title: "Zerstörungsfreie Prüfungen im eigenen Betrieb", version: 1, mode: "local" },
    "selbst instand gehaltenen",
    ndt,
    "Verfahren und Personal sind beschrieben.",
    "Auf ein Verfahren wird ausdrücklich verzichtet.",
    "Die Ausnahme belegt kein eigenes Verfahren.",
  ),
  routeChangeNotices: check(
    "changeCategories",
    { title: "Meldeweg je Änderungsart", version: 3, mode: "local" },
    "CAO.A.105(b)",
    changes,
    "Vorabmitteilung und interne Kontrolle sind zugeordnet.",
    "Eine vorab zu meldende Änderung wird nur intern oder nachträglich behandelt.",
    "Die Zuordnung aller Genehmigungsbedingungen und einschlägigen Arbeitsumfangsänderungen ist nicht eindeutig.",
  ),
  approveReviewProcedure: check(
    "reviewProcedureApproval",
    { title: "Genehmigung des Prüfverfahrens", version: 2, mode: "local" },
    "genehmigten Verfahren",
    procedure,
    "Die Behörde genehmigt das Verfahren.",
    "Die behördliche Verfahrensgenehmigung wird ausgeschlossen.",
    "Die Aufsicht belegt die Verfahrensgenehmigung nicht.",
  ),
  recognizeReviewStaff: check(
    "reviewFormalRecognition",
    { title: "Förmliche Anerkennung als Prüfpersonal", version: 4, mode: "mixed" },
    "förmlich",
    recognition,
    "Die behördliche Anerkennung ist von der internen Bestellung getrennt.",
    "Die förmliche Anerkennung durch die Behörde ist ausgeschlossen.",
    "Die Prüfung der Voraussetzungen allein belegt keine förmliche Anerkennung.",
  ),
  reportIncompleteReview: check(
    "reviewIncomplete",
    {
      title: "Meldung bei unmöglichem Prüfabschluss",
      version: 3,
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
  handoverContinuingRecords: check(
    "recordHandover",
    { title: "Aktenübergabe bei Wechsel der Lufttüchtigkeitsführung", version: 12, mode: "mixed" },
    "(a)(2) bis (5)",
    handover,
    "Die übernehmende Stelle erhält die Aufzeichnungen.",
    "Die Regelung schließt die vollständige Übergabe an die übernehmende Stelle aus oder stellt sie frei.",
    "Empfänger oder Umfang der Übergabe bleiben unklar.",
  ),
  closeContinuingRecords: check(
    "recordClosure",
    { title: "Aktenübergabe bei Tätigkeitsende", version: 12, mode: "mixed" },
    "(a)(2) bis (5)",
    handover,
    "Der Eigentümer erhält die Aufzeichnungen.",
    "Das CAE erlaubt, dem Eigentümer Aufzeichnungen vorzuenthalten oder sie statt der Übergabe anderweitig aufzubewahren.",
    "Die Regelung zur Übergabe an den Eigentümer ist nicht eindeutig.",
  ),
  protectBackups: check(
    "backupLocation",
    { title: "Lagerort und Schutz der Sicherungshardware", version: 3, mode: "local" },
    "anderen Ort",
    backup,
    "Lagerort und Umgebung sind geeignet.",
    "Lagerort oder Umgebung widerspricht der Anforderung.",
    "Mindestens eine Lagerbedingung bleibt offen.",
  ),
}
export const OBLIGATIONS = Object.fromEntries(Object.entries(checks).map(([id, c]) => [id, c.definition]))
export function caeObligations(input, regulations, rule, ask) {
  const { term, guard, inspect, messages, definition } = checks[rule],
    facts = []
  if (regulations.subject !== "CAE" || !regulations.requirements[term]?.text.includes(guard)) return []
  const lines = inspect === handover ? input.view.evidence(regulations.requirements[term]) : input.lines
  const active = lines.filter((l) => !obsoleteChart(l.title) && !/:note\d+$/.test(l.id))
  if (rule === "routeChangeNotices")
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
    { rule, terms: [term], applies: () => true, messages, ask: definition.mode === "mixed" && ask },
  ])
}
