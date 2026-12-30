import { normTexts } from "./norm-values.js"
import { procedureTasks } from "./procedure-tasks.js"

export const PROGRAM_DUTIES = {
  checkProgramDuties: {
    title: "Instandhaltungsprogramm und Weitergabe",
    version: 7,
    mode: "local",
    explanation:
      "Für das CAE werden Kopie, Entwicklung, Genehmigung nach Teil-M und Teil-ML, Unterschrift und Aufbewahrung der Abweichungsbegründungen getrennt geprüft. Bei Teil-CAMO wird auch die Meldung bei Uneinigkeit über eine Programmanpassung geprüft.",
  },
  coordinateMaintenance: {
    title: "Koordination, Untervergabe und Instandhaltungsunterlagen",
    version: 7,
    mode: "local",
    explanation:
      "Die Regel prüft die Koordination der Instandhaltung, die Untervergabe von Führungsaufgaben und die Datenquellen für Änderungen und Reparaturen. Beim CAE führt eine ausdrücklich unzulässige Regelung auch dann zu einem Befund, wenn eine andere Stelle die allgemeine Pflicht nennt.",
  },
}

const program = /\b(?:AMP|IHP|(?:Luftfahrzeug-?)?Instandhaltungsprogramm|maintenance program(?:me)?)s?\b/i
const doubt =
  /\b(?:kann|können|optional|may|unless|außer|ausgenommen|gegebenenfalls|ggf|bei Bedarf|nur auf Anfrage|auf Wunsch|if requested)\b/i
const denied =
  /\b(?:kein\w*|nicht|nie|niemals|entfällt|never|not|no|without|ohne|cannot|neither|nor|forbidden|prohibited|verboten|untersagt|unzulässig|ausgeschlossen|verzichtet)\b/i
const owner = /\b(?:Eigentümer(?:in)?|owner)\b/i
const operator = /\b(?:Betreiber(?:in)?|operator|betreibende[nr]? Organisation|operating organi[sz]ation)\b/i

function result(status, reason, sources) {
  return { status, reason, ...(sources && { sources }) }
}

// Reuse the list lead, scope or other sources found by the field extractors.
// A field is a verbatim statement, never a truth value.
function evidenceIndex(input) {
  const index = new Map()
  const active = new Set(input.lines)
  for (const { field, sources } of input.view?.facts?.() ?? []) {
    if (!sources.every((s) => active.has(s))) continue
    const row = index.getOrInsertComputed(sources.at(-1), () => ({}))
    row[field] = sources
  }
  return index
}

function copyRecipient(text, basis) {
  if (basis.subject === "CAE") return owner.test(text) || /unter Ausschluss des Eigentümers/i.test(text)
  if (basis.regime === "DEMAR") return operator.test(text)
  return owner.test(text) || operator.test(text)
}

function sentences(text) {
  return text.split(/(?<=[.!?;])\s+(?=[A-ZÄÖÜ])/u)
}

function copyScope(text, basis) {
  if (/ML\.A\.302\([ef]\)/.test(text)) return false
  if (basis.subject === "CAE" && /ML\.A\.302\s+\([ef]\)/i.test(text)) return false
  if (basis.subject === "CAE" || basis.regime === "DEMAR") return true
  const carrier = basis.requirements.ampCopy.text.match(/Nr\. (\d+\/\d+)/)?.[1]
  return (
    !carrier ||
    !text.includes(carrier) ||
    !/zugelassen\w* Luftfahrtunternehmen|licensed (?:air )?carrier/i.test(text) ||
    /nicht (?:von |durch )?(?:ein )?nach|ohne (?:eine )?(?:Zulassung|Betriebsgenehmigung)|not (?:operated|licensed)/i.test(
      text,
    )
  )
}

// Distinguish a requirement on the managing organisation from instructions
// for the owner to supply records to somebody else.
const sender =
  /vom (?:Eigentümer|Betreiber)|from (?:the )?(?:owner|operator)|(?:Eigentümer|Betreiber)(?:in)? (?:übermittelt|sendet|übergibt|schickt)|(?:übermittelt|sendet|übergibt|schickt) (?:der|die) (?:verantwortliche )?(?:Eigentümer|Betreiber)(?:in)?\b|(?:owner|operator) (?:(?:does|shall|must|will|may) )?(?:(?:not|never) )?(?:send|provide|supply)s?/i

function currentProgram({ text }) {
  return (
    /single approved programme/i.test(text) &&
    /replaces (?:the )?(?:historical )?.{0,30}approval route/i.test(text) &&
    /supplies copies to the owner/i.test(text)
  )
}

const copyOfProgram =
  /(?:Kopie|Abschrift) (?:des |vom |der |eines |of )?(?:(?:aktuellen|genehmigten|gültigen) )?(?:AMP|IHP|(?:Luftfahrzeug-?)?Instandhaltungsprogramm)|(?:AMP|IHP|Instandhaltungsprogramm).{0,85}(?:Kopie|Abschrift)|cop(?:y|ies) of (?:the |our |an? )?(?:(?:approved|current|applicable) )?(?:AMP|IHP|(?:aircraft )?maintenance program|programmes?)|distribute the AMP|supplies copies to the owner/i
const give =
  /erhält|bekommt|über(?:gibt|mittelt|geben|mitteln)|aus(?:ge)?händig|stellt|Verfügung (?:ge)?stell|sendet|gesandt|versandt|geleitet|zugestellt|gibt |receiv|provid|suppl(?:y|ies|ied)|distribut|sends?|sent |deliver|furnish|give[ns]?|weitergegeben|überlassen|ausgegeben/i
const refuseCopy =
  /(?:erhält|bekommt|gibt|sendet|stellt|übermittelt).{0,55}(?:keine|nie eine|niemals eine) Kopie|(?:keine|keinerlei) Kopie .{0,90}(?:übergeben|ausgehändigt|zur Verfügung gestellt|zugesandt|übermittelt)|(?:nicht|nie|niemals|keinesfalls) (?:an |dem |der |ausgehändigt|übermittelt|zur Verfügung gestellt|übergeben|zugesandt)|(?:not |never |cannot )(?:be )?(?:receiv|distribut|provid|suppl|giv|send|sent|deliver)|(?:receives?|sends?|provides?) no (?:copy|copies)|no (?:copy|copies) .{0,75}(?:given|provided|sent|supplied)|keine Pflicht .{0,60}Kopie|not required to (?:provide|send|give)/i

function copy(line, basis, facts, input) {
  if (!/\b(?:Kopie|Abschrift|cop(?:y|ies)|distribute)\b/i.test(line.text)) return
  const clauses = sentences(line.text).filter(
    (s) => copyOfProgram.test(s) || (facts.programCopy && /gibt .{0,40}Kopie/i.test(s)),
  )
  if (!clauses.length) return
  const sources = facts.programCopy ?? [line]
  const ambiguous = () =>
    result("open", "Die Weitergabe an die verantwortliche Stelle ist nicht eindeutig belegt.", sources)
  if (clauses.length > 1) return ambiguous()
  const [text] = clauses
  if (!copyScope(text, basis)) return
  if (sender.test(text)) return
  if (/for approval and provide a copy of the programmes/i.test(text) && input.lines.some(currentProgram))
    return
  if (/Kopie des (?:M?ARC|CRS|Prüfberichts)|copy of (?:the )?(?:M?ARC|CRS)/i.test(text)) return
  if (!give.test(text) && !refuseCopy.test(text)) return
  if (!program.test(text) && !facts.programCopy && !currentProgram(line)) return
  if (
    !/Eigentümer|Halter|Betreiber|betreibende|owner|operator|operating organi[sz]ation|nur |only |ausschließlich/i.test(
      text,
    )
  )
    return
  const restriction = copyRestriction(text, basis)
  if (restriction === "open") return ambiguous()
  return delivery(text, basis, sources, ambiguous, refuseCopy.test(text) || restriction === "excluded")
}

// Distinguish the document actually delivered from a copy mentioned only
// to describe its replacement or a different recipient.
function copyRestriction(text, basis) {
  if (!copyRecipient(text, basis)) return
  if (basis.subject === "CAE" && /\bHalter(?:in)?\b/i.test(text)) {
    if (/\b(?:nicht nur|nicht ausschließlich|nicht unter Ausschluss)\b/i.test(text)) return "open"
    if (/unter Ausschluss des Eigentümers/i.test(text)) return "excluded"
    if (
      /(?:nur|ausschließlich|allein) (?:der|dem|die|an den) Halter(?:in)?\b.+(?:nicht (?:der|dem|die|an den) Eigentümer(?:in)?|auch wenn (?:Halter und Eigentümer|Eigentümer und Halter) nicht identisch sind)\b/i.test(
        text,
      )
    )
      return "excluded"
    if (/Halter(?:in)? (?:erhält|bekommt) keine Kopie/i.test(text)) return "open"
  }
  const replacement =
    /(?:in place of|instead of|in lieu of|rather than) (?:an? |the )?copy|\b(?:an ?stelle|statt) (?:einer |der )?(?:(?:AMP|IHP|Instandhaltungsprogramm)[ -]?)?(?:Kopie|Abschrift)/i.test(
      text,
    )
  const exclusive =
    /(?:only|solely|exclusively) to |(?:nur|allein|ausschließlich) (?:für |an |dem |der )/i.exec(text)
  if (!replacement && !exclusive)
    return /\banstelle\b|\bstatt |instead of|in place of|rather than|in lieu of/i.test(text)
      ? "open"
      : undefined
  // Periods within M.A.201 and ML.A.201 are not sentence boundaries.
  const excluded = text.match(/\b(?:niemals|nie|never) (?:dem |der |an |to )((?:[^,;.]|\.(?=\w))+)/i)
  if (exclusive && excluded && copyRecipient(excluded[1], basis)) return "excluded"
  if (denied.test(text) || /not only|nicht nur/i.test(text)) return "open"
  if (replacement) return "excluded"
  const destination = text
    .slice(exclusive.index + exclusive[0].length)
    .split(/[,;.]|\b(?:even if|auch wenn|whereas|während)\b/i)[0]
  if (copyRecipient(destination, basis)) return
  if (
    /different (?:person|party)|nicht identisch|(?:erhält|bekommt) (?:nur|allein|lediglich) (?:ein|die)|receives only/i.test(
      text,
    )
  )
    return "excluded"
  return "open"
}

function delivery(text, basis, sources, ambiguous, rejection) {
  const recipient = copyRecipient(text, basis)
  const restricted = /(?:nur|ausschließlich) (?:an |dem |der |die )|only (?:to )?the/i.test(text)
  if (/nicht nur|not only|stattdessen|sondern|(?:owner|operator) or (?:another|any)/i.test(text))
    return ambiguous()
  if (
    doubt.test(text) ||
    (/\d+\/\d{4}/.test(text) &&
      !/nicht (?:von |durch )?(?:ein )?nach|ohne (?:eine )?Betriebsgenehmigung|not (?:operated|licensed)/i.test(
        text,
      ))
  )
    return ambiguous()
  if (/Eigentümer(?:in)? oder (?:den |dem )?Halter|Halter oder (?:den |dem )?Eigentümer/i.test(text))
    return ambiguous()
  if ((recipient && rejection) || (!recipient && restricted)) {
    if (/\bHalter\b/i.test(text) && !recipient) return ambiguous()
    if (
      basis.subject === "CAME" &&
      basis.regime !== "DEMAR" &&
      !/privat|nicht gewerblich|ohne (?:eine )?Betriebsgenehmigung|nicht (?:von |durch )?(?:ein )?nach|außerhalb .*AOC|non-commercial|not operated by .{0,80}(?:carrier|airline)|without (?:an? )?operating licen[cs]e/i.test(
        text,
      )
    )
      return ambiguous()
    return result(
      "finding",
      "Die Weitergabe der Programmkopie an den vorgeschriebenen Empfänger ist ausgeschlossen.",
      sources,
    )
  }
  if (!program.test(text) && /Fristenplan|Arbeitsauftrag|CRS|ARC/i.test(text)) return ambiguous()
  if (
    !recipient ||
    denied.test(
      text.replace(
        /including but not limited to|not contained on the AOC|nicht (?:von |durch )?(?:ein )?nach|ohne (?:eine )?Betriebsgenehmigung|not operated by/giu,
        "",
      ),
    )
  )
    return ambiguous()
  if (
    !/(?:Eigentümer|Betreiber|Organi[sz]ation|operator|owner)(?:in)? (?:erhält|bekommt|(?:shall |must |will )?(?:receive|(?:be|is) provided|(?:be|is) given))|(?:an |dem |der |to the |to |limited to the |provides? the ).{0,55}(?:Eigentümer|Betreiber|betreibende[nr]? Organisation|owner|operator|operating organi[sz]ation)/i.test(
      text,
    )
  )
    return ambiguous()
  return result(
    "clear",
    "Für den beschriebenen Fall ist die Weitergabe an den vorgesehenen Empfänger geregelt.",
    sources,
  )
}

function reliability({ text: paragraph }) {
  if (!program.test(paragraph)) return
  const text = sentences(paragraph).find((s) => /Zuverlässigkeitsprogramm|reliability program/i.test(s))
  if (!text) return
  if (
    !/enthält|beinhaltet|umfasst|enthalten|beinhalten|includes?|contains?|incorporat|vorgesehen|verzichtet|entfällt/i.test(
      text,
    )
  )
    return
  if (
    /(?:kein|(?:nie|niemals|keinesfalls) ein) (?:gesondertes )?Zuverlässigkeitsprogramm|(?:not|never) (?:include|contain|incorporate)|(?:includes?|contains?) no reliability|enthält kein|Zuverlässigkeitsprogramm .{0,35}(?:entfällt|nicht enthalten|verzichtet|nicht vorgesehen)|verzichtet .{0,35}Zuverlässigkeitsprogramm/i.test(
      text,
    )
  ) {
    if (
      /abweichend|Ausnahme|anderweitig|sofern|unless|except|befreit|LufABw.{0,30}(?:entfällt|verzichtet)/i.test(
        paragraph.replace(/ohne (?:eine )?Ausnahme des LufABw\b/gi, ""),
      )
    )
      return result("open", "Die Ausnahme des LufABw bleibt zu klären.")
    return result("finding", "Das Programm schließt das Zuverlässigkeitsprogramm aus.")
  }
  if (
    /sofern (?:das LufABw nichts anderes festlegt|nicht anderweitig durch das LufABw festgelegt)|unless otherwise specified by (?:the )?LufABw/i.test(
      text,
    ) ||
    (!/sofern|falls|unless|except|nicht|nur |\bif\b/i.test(text) && !doubt.test(text))
  )
    return result("clear", "Die Einbeziehung des Zuverlässigkeitsprogramms ist vorgesehen.")
  return result("open", "Die Bedingung für die Einbeziehung des Zuverlässigkeitsprogramms bleibt unklar.")
}

const partM = /\b(?:(?:Teil|Part)[ -]M\b|M\.A\.302\b)/i
const partML = /\b(?:(?:Teil|Part)[ -]ML\b|ML\.A\.302\b)/i
const exception = /ML\.A\.302\s*\([ef]\)|LuftGerPV/i

function development({ text }) {
  const results = sentences(text).map((sentence) => developmentClause(sentence, text))
  return results.find((r) => r?.status === "finding") ?? results.find(Boolean)
}

function developmentClause(text, paragraph) {
  if (!program.test(text) || exception.test(text) || doubt.test(text)) return
  if (
    !/\bCAO\b|geführte|managed aircraft|überwachte Umgebung/i.test(paragraph) &&
    !/AMP werden .{0,80}erstellt/i.test(text)
  )
    return
  if (
    /für .{0,55}geführte.{0,45}(?:kein (?:AMP|Instandhaltungsprogramm) (?:entwickeln|erstellen)|(?:AMP|Instandhaltungsprogramm) (?:nicht erforderlich|entfällt))|CAO (?:entwickelt|erstellt) (?:für .{0,55} )?kein (?:AMP|Instandhaltungsprogramm)|CAO (?:does not|shall not) develop (?:an?|the) AMP/i.test(
      text,
    )
  )
    return result("finding", "Die CAO schließt die Entwicklung des vorgeschriebenen AMP aus.")
  if (
    !denied.test(text) &&
    /AMP werden .{0,80}erstellt|CAO (?:entwickelt|erstellt) (?:für .{0,55} )?(?:ein|das) (?:AMP|Instandhaltungsprogramm)|muss ein Instandhaltungsprogramm \(AMP\) erarbeiten|CAO (?:shall )?develops? (?:an?|the) AMP/i.test(
      text,
    )
  )
    return result("clear", "Die Entwicklung des AMP ist vorgesehen.")
}

function approvalM({ text }) {
  if (
    !partM.test(text) ||
    partML.test(text) ||
    !program.test(text) ||
    exception.test(text) ||
    doubt.test(text)
  )
    return
  if (
    /ohne (?:jede |jegliche )?Genehmigung (?:angewendet|verwendet) werden|(?:benötigt|bedarf) (?:das AMP )?keiner? Genehmigung|weder (?:eine )?behördliche noch (?:eine )?indirekte Genehmigung|ohne (?:behördliche oder indirekte|behördliche und ohne indirekte) Genehmigung/i.test(
      text,
    )
  ) {
    if (/\b(?:nicht|nie|unzulässig|verboten|keinesfalls)\b/i.test(text)) return
    return result(
      "finding",
      "Das Teil-M-Verfahren lässt das AMP oder Änderungen ohne vorgeschriebene Genehmigung zu.",
    )
  }
  if (
    !denied.test(text) &&
    /(?:zuständige )?Behörde genehmigt|(?:der (?:zuständigen )?Behörde zur Genehmigung vorgelegt|von der (?:zuständigen )?Behörde genehmigt)|(?:gemäß|nach) M\.A\.302\(c\) indirekt genehmigt/i.test(
      text,
    )
  )
    return result("clear", "Das CAE nennt einen zulässigen Genehmigungsweg nach Teil-M.")
}

function mlEvidence(line, input, sources) {
  if (partM.test(line.text) || exception.test(line.text)) return
  if (partML.test(line.text)) return sources ?? [line]
  const scope = input.lines.find(
    (p) =>
      /(?:Tätigkeitsbereich|Geltungsumfang|Arbeitsumfang).{0,85}(?:beschränkt|ausschließlich|nur Luftfahrzeuge).{0,65}Teil[ -]ML\b/i.test(
        p.text,
      ) && !denied.test(p.text),
  )
  if (scope) return [scope, ...(sources ?? [line])]
}

function signatureML(line, basis, facts, input) {
  const { text } = line
  if (
    !/Unterschrift|unterzeich|unterschreib|unterschrieben|\bsign/i.test(text) ||
    !/\bCAO\b/i.test(text) ||
    !program.test([text, line.context].join(" "))
  )
    return
  const sources = mlEvidence(line, input, facts.programSignatory)
  if (!sources || doubt.test(text)) return
  if (
    /(?:CAO (?:unterzeichnet|unterschreibt)|(?:unterzeichnet|unterschreibt) die CAO) (?:das |ihr )?(?:AMP|Instandhaltungsprogramm) nicht\b(?! nur)|(?:Unterschrift|Unterzeichnung) (?:der CAO |durch die CAO )?(?:entfällt|ist nicht erforderlich)|nicht (?:von der|durch die) CAO (?:unterzeichnet|unterschrieben)|CAO (?:does not|shall not|never) sign|signature (?:is )?not required/i.test(
      text,
    )
  )
    return result("finding", "Das CAE verzichtet auf die Unterschrift der genehmigenden CAO.", sources)
  if (
    !denied.test(text) &&
    /Unterschrift der CAO|(?:CAO (?:unterzeichnet|unterschreibt)|(?:unterzeichnet|unterschreibt) die CAO) (?:das |ihr )?(?:AMP|Instandhaltungsprogramm)|CAO (?:must |shall )?signs? (?:the )?(?:AMP|maintenance program)/i.test(
      text,
    )
  )
    return result("clear", "Die Unterschrift der CAO ist vorgesehen.", sources)
}

function deviationRecordsML(line, basis, facts, input) {
  const { text } = line
  if (
    !/Begründung|justification/i.test(text) ||
    !/Abweichung|deviation/i.test(text) ||
    !/Empfehlung|recommendation/i.test(text) ||
    !/Entwurfsgenehmigung|Musterbetreuer|Musterzulassung|design approval holder|\bDAH\b/i.test(text) ||
    !/\bCAO\b/i.test(text) ||
    !program.test(text)
  )
    return
  const sources = mlEvidence(line, input, facts.deviationJustificationRecords)
  if (!sources || doubt.test(text)) return
  if (
    /Begründung(?:en)? .{0,100}nicht (?:aufbewahrt|archiviert)|(?:CAO (?:archiviert|speichert)|(?:archiviert|speichert) die CAO) keine Begründung|CAO bewahrt keine Begründung|CAO (?:does not|shall not) retain/i.test(
      text,
    )
  )
    return result("finding", "Das CAE schließt die Aufbewahrung der Abweichungsbegründungen aus.", sources)
  if (
    !denied.test(text) &&
    /archivierungspflichtig|aufzubewahren|archiviert|bewahrt .+ auf\b|CAO (?:shall )?retains?/i.test(text)
  )
    return result("clear", "Die CAO bewahrt die Begründungen für Programmabweichungen auf.", sources)
}

function approvalRoute({ text }, basis, facts) {
  if (exception.test(text) || partM.test(text)) return
  const approval = facts.mlApprovalStatement
  if (!approval && !(partML.test(text) && program.test(text))) return
  if (!/\bCA(?:\(M\))?O\b/i.test(text)) return
  if (!/genehmig|approv/i.test(text)) return
  if (
    !/nicht nur|nicht allein|nicht selbständig|nicht selbstständig/i.test(text) &&
    /CAO (?:does not|shall not|never) approve|(?:AMP|programme) (?:is|shall be) not approved|approval (?:is )?not required|Genehmigung (?:der CAO |durch die CAO )?(?:entfällt|ist nicht erforderlich)|nicht (?:von der|durch die) CAO genehmigt|CAO genehmigt (?:das |ihr )?(?:AMP|Instandhaltungsprogramm) nicht\b|nicht selbst genehmigt|genehmigt die CAO .{0,30}nicht selbst|Eigentümererklärung ersetzt die Genehmigung der CAO/i.test(
      text,
    )
  )
    return result(
      "finding",
      "Das CAE schließt die vorgeschriebene Genehmigung durch die führende CAO nach Teil-ML aus.",
      approval,
    )
  if (denied.test(text) || doubt.test(sentences(text).find((s) => program.test(s)) ?? text))
    return result(
      "open",
      "Die Genehmigung des Teil-ML-Programms durch die führende CAO ist nicht eindeutig.",
      approval,
    )
  if (
    approval ||
    /(?:CAO genehmigt|genehmigt die (?:führende )?CAO) (?:das |ihr )?(?:AMP|Instandhaltungsprogramm)|von der CAO genehmigt|CAO (?:must |shall )?approves? (?:the )?(?:AMP|maintenance program)|(?:AMP|programme) (?:is|must be|shall be) approved by (?:the )?(?:managing )?CAO/i.test(
      text,
    )
  )
    return result(
      "clear",
      "Die Genehmigung des Teil-ML-Programms durch die führende Organisation ist beschrieben.",
      approval,
    )
}

const dispute =
  /Uneinigkeit|Dissens|Meinungsverschiedenheit|keine Einigung|nicht einig|nicht einverstanden|disagree|lack of agreement|cannot agree|fail to agree/i
const notify =
  /meldet|unterricht|informier|benachrichtig|in Kenntnis|notif(?:y|ies|ied|ication)|informs?|Meldung|report(?:s|ed)? to/i
const registerAuthority =
  /Behörde des Eintragungs(?:mitglied)?staat|Behörde im Eintragungs(?:mitglied)?staat|authority (?:of|in) (?:the )?(?:member )?state of registr|registry authority/i
const reviewer =
  /prüfende (?:Person|Prüfer)|Person, die die (?:Über)?[Pp]rüfung durchführt|Prüfer(?:in)?\b|\bARS\b|reviewer|person (?:performing|conducting|carrying out) the review/i
const excludedNotice =
  /(?:ausschließlich|nur) (?:intern|(?:den |die )?(?:Halter|Eigentümer|Betriebsleiter))|keine Meldung an die Behörde|(?:nicht|nie) (?:unterrichtet|informiert|benachrichtigt)|(?:not |never |need not )(?:be )?(?:notify|informed|inform|report|notified)|only (?:the )?(?:owner|operator)|(?:Behörde|authority).{0,35}(?:entfällt|erfolgt nicht)/i

function monitoring(line, basis, facts) {
  if (!dispute.test(line.text) || /indirect approval/i.test(line.text)) return
  const parts = sentences(line.text)
  const i = parts.findIndex((s) => dispute.test(s))
  const text = notify.test(parts[i]) ? parts[i] : [parts[i], parts[i + 1]].join(" ")
  if (
    !notify.test(text) ||
    !/Änderung|Anpassung|Korrektur|amend|revis|chang/i.test(text) ||
    !(program.test(text) || program.test(line.title) || facts.disagreementNotification)
  )
    return
  const sources = facts.disagreementNotification
  const actor =
    reviewer.test(text) &&
    !/unterrichtet (?:der )?Eigentümer|(?:owner|operator) (?:shall )?notif|informiert (?:die )?Betriebsleitung/i.test(
      text,
    )
  if (actor && excludedNotice.test(text) && !/nicht nur|not only/i.test(text))
    return result(
      "finding",
      "Das Verfahren schließt die Behördenmeldung bei Uneinigkeit über die Programmanpassung aus.",
      sources,
    )
  if (
    actor &&
    registerAuthority.test(text) &&
    !doubt.test(text) &&
    !denied.test(text.replace(dispute, "")) &&
    !/auf Anfrage|auf Wunsch|nur wenn|only if/i.test(text)
  )
    return result(
      "clear",
      "Bei Uneinigkeit unterrichtet die prüfende Person die Behörde des Eintragungsstaats.",
      sources,
    )
  return result(
    "open",
    "Die Zuordnung der Meldung zur prüfenden Person und zur Behörde des Eintragungsstaats bleibt offen.",
    sources,
  )
}

const coordinate =
  /koordinier|Koordination|co-?ordinat|stimmt .{0,40}(?:Entscheidungen|Instandhaltung)|Entscheidungen abstimmen/i
const otherWork =
  /(?:sonstige|übrige|außerplanmäßige) Instandhaltung|(?:other|unscheduled|remaining) maintenance/i
const order =
  /beauftragt?|in Auftrag|Auftrag .{0,35}erteilt|work ?orders?|orders?|commissions?|arrang(?:es|ed)|contracts? (?:out )?/i
const noCoordination =
  /(?:nicht|nie|niemals|keinesfalls) (?:durch die CAO |mehr )?koordiniert|(?:koordiniert|koordinieren) (?:keine|nie|niemals|nicht)\b|(?:koordiniert|koordinieren) .{0,180}nicht(?:[.,;]|$)|keine Koordination|(?:not|never|cannot|need not) (?:be )?co-?ordinat|no co-?ordination|Koordination .{0,60}entfällt|(?:verzichtet|verzichten) auf .{0,30}Koordination/i
const contrast = /nicht nur|nicht allein|not only|not just|nicht ohne|not without|weder.{0,70}noch nicht/i

function coordination(line, basis, facts, input, i) {
  if (!coordinate.test(line.text)) return
  const parts = sentences(line.text)
  const idx = parts.findIndex((s) => coordinate.test(s))
  let text = parts[idx]
  if (basis.subject === "CAME" && idx && otherWork.test(parts[idx - 1])) text = parts[idx - 1] + " " + text
  if (basis.subject === "CAE") {
    let sources = facts.maintenanceCoordination ?? [line]
    if (line.context && /Vertrag/.test(line.title)) {
      const transfer = input.lines
        .slice(0, i)
        .findLast(
          (p) =>
            p.section === line.section &&
            /betraut das Unternehmen mit der Führung der Aufrechterhaltung der Lufttüchtigkeit/.test(p.text),
        )
      if (transfer) sources = [transfer, ...sources]
    }
    const rows = parts.filter((s) => coordinate.test(s)).map((s) => coordinationCAE(s, line, sources))
    return rows.find((r) => r?.status === "finding") ?? rows.find(Boolean)
  }
  if (!/Instandhaltung|maintenance/i.test(text)) return
  return coordinationCAMO(text, line, input, i)
}

function voluntary(text) {
  return (
    !denied.test(text) && /(?:ist (?:für (?:die |unsere )?(?:führende )?CAO )?|als )freiwillig\b/i.test(text)
  )
}

const coordinatedWork = [
  /\bplanmäßige[nrs]? Instandhaltung|\b(?:scheduled|planned) maintenance/i,
  /Lufttüchtigkeitsanweisung|\bLTAs?\b|\bADs?\b|airworthiness directives?/i,
  /(?:Austausch|Wechsel|Ersatz) .{0,30}(?:lebensdauerbegrenzt|begrenzter Lebensdauer)|replacement of life[- ]limited (?:parts|components)|LLP replacement/i,
  /Inspektion(?:en)? (?:der |von )?Komponenten|Komponenteninspektion|component inspections?|inspection of components/i,
]

function coordinationCAE(text, line, sources) {
  const count = coordinatedWork.filter((pattern) => pattern.test(text)).length
  if (!count || /nicht (?:von (?:der |dieser )?CAO )?geführte|not managed by|unmanaged aircraft/i.test(text))
    return
  if (
    !/\b(?:CAO|wir|unsere|geführte|we|our|managed)\b/i.test(text + " " + line.context) &&
    !sources.some((s) => /betraut das Unternehmen mit der Führung/.test(s.text))
  )
    return
  if (/Koordination/i.test(text) && voluntary(text))
    return result(
      "finding",
      "Die CAO stellt die Koordination der genannten Instandhaltungsarbeiten frei.",
      sources,
    )
  if (
    !contrast.test(text) &&
    !/nicht (?:selbst|allein|direkt|ausschließlich|anwendbar|zutreffend|fällig|betroffen)|nicht erforderlich, wenn|nicht verzichten|darf nicht entfallen|nicht auf .{0,60}Koordination/i.test(
      text,
    ) &&
    (noCoordination.test(text) ||
      /Koordination .{0,150}(?:ist nicht erforderlich|entfällt)|nicht (?:zu )?koordinieren\b/i.test(text))
  )
    return result(
      "finding",
      "Die CAO schließt die Koordination der genannten Instandhaltungsarbeiten aus.",
      sources,
    )
  if (count < coordinatedWork.length) return
  if (!doubt.test(text) && !denied.test(text) && !/freiwillig/i.test(text))
    return result(
      "clear",
      "Die CAO koordiniert alle vier genannten Arbeitsarten für die geführten Luftfahrzeuge.",
      sources,
    )
  return result("open", "Die Koordination aller vier Arbeitsarten durch die CAO bleibt unklar.", sources)
}

function coordinationCAMO(text, line, input, i) {
  if (!/Entscheidungen|decisions/i.test(text)) return
  // A preceding work order for scheduled maintenance alone does not establish
  // the obligation for other work. Resolve an explicit list reference locally.
  const ordered = (s) => otherWork.test(s) && order.test(s)
  const earlier =
    /above listed/.test(text) &&
    line.context &&
    input.lines
      .slice(0, i)
      .findLast((p) => p.section === line.section && p.context === line.context && ordered(p.text))
  const rows = earlier ? [earlier, line] : [line]
  if (!earlier && !ordered(text)) return
  if (
    !contrast.test(text) &&
    (noCoordination.test(text) ||
      /überwacht .{0,35}nicht\b|nicht überwacht|keine (?:Freigabe|Überwachung)|ohne (?:Freigabe|Überwachung)|verzichtet auf (?:die )?(?:Freigabe|Überwachung)|without (?:release|supervision)|(?:not|never) (?:be )?(?:supervis|monitor|releas)|release is (?:not required|optional)/i.test(
        text,
      ))
  )
    return result(
      "finding",
      "Die CAMO schließt eine erforderliche Überwachung, Koordination oder Freigabe aus.",
      rows,
    )
  if (
    /überwach|supervis|monitors?|overs(?:ees?|ight)/i.test(text) &&
    /Freigabe|freigegeben|release/i.test(text) &&
    rows.every((p) => !denied.test(p.text) && !doubt.test(p.text))
  )
    return result(
      "clear",
      "Auftrag, Überwachung, Entscheidungsabstimmung und Freigabe sind miteinander verknüpft.",
      rows,
    )
  return result(
    "open",
    "Die Überwachung und Freigabe der beauftragten Arbeiten sind nicht eindeutig geregelt.",
    rows,
  )
}

// Distinguish the lack of oversight from a prohibition on delegating work.
// A modal elsewhere in the paragraph cannot grant permission.
const management =
  /Führungsaufgaben|(?:Führung der |Aufgaben zur )(?:Aufrechterhaltung der )?Lufttüchtigkeit|continuing airworthiness (?:management )?(?:tasks|activities)/i
const delegation = /Untervergabe|unterverg[ei]b|Unterauftrag|sub-?contract/i
const replacedSystem =
  /(?:ersetz|Ersatz des|anstelle).{0,85}(?:Qualitätssicherungssystem|innerbetriebliche)|Qualitätssicherungssystem.{0,100}ersetz|(?:replace|instead of).{0,55}quality (?:assurance )?system/i
const noOversight =
  /ohne (?:ein |ein eigenes |eigenes |eigene )?Qualitätssicherung|ohne (?:die )?(?:Kontrolle|Überwachung|Aufsicht).{0,45}Qualitätssicherung|(?:ohne|trotz fehlender) Qualitätskontrolle|kein(?:em)? (?:eigenes )?Qualitätssicherungssystem|without .{0,38}quality (?:assurance )?system|trotz .{0,30}innerbetrieblicher Prüfungen/i
const prohibition =
  /\b(?:verboten|ausgeschlossen|unzulässig|untersagt|prohibited|forbidden)\b|nicht (?:mehr )?(?:erlaubt|möglich|gestattet|zulässig)|(?:nicht|nie|niemals|keinesfalls) (?:.{1,95} )?(?:untervergeben|im Unterauftrag vergeben)|(?:keine|keinerlei) (?:Untervergabe|Führungsaufgaben|Aufgaben der Führung)|besteht .{0,48}nicht, da|(?:not|never|cannot) (?:be )?sub-?contract|no sub-?contracting|not (?:permitted|allowed)/i
const permission =
  /\b(?:darf|dürfen|erlaubt|zulässig|gestattet|kann|können|may|shall|can|permitted|allowed)\b|(?:wird|werden).{0,100}untervergeben|(?:are|is) sub-?contracted/i

function reviewReplacesSystem(sentence, previous) {
  const review = /innerbetriebliche|internal (?:reviews|audits)/i
  if (review.test(sentence) && replacedSystem.test(sentence)) return true
  return (
    review.test(previous) &&
    replacedSystem.test(previous) &&
    !denied.test(previous) &&
    /damit|dann|in diesem Fall|in that case|therefore/i.test(sentence)
  )
}

function subcontractStatus(sentence, previous) {
  if (!management.test(sentence) || !delegation.test(sentence)) return
  if (
    /nicht (?:ausgeschlossen|unzulässig|verboten|nur)|außer |es sei denn|unless|not (?:prohibited|only)|keineswegs ausgeschlossen/i.test(
      sentence,
    )
  )
    return "open"
  // Excluding the task from the approval is distinct from forbidding
  // delegation of the task. Do not treat the former as a prohibition.
  if (
    /(?:Genehmigungsbescheinigung|Genehmigungsumfang|Genehmigung).{0,55}ausgeschlossen|(?:Aufgaben|Tätigkeiten).{0,100}außerhalb .{0,35}Genehmigung|(?:tasks|activities).{0,100}(?:outside|excluded from) .{0,35}approval/i.test(
      sentence,
    )
  ) {
    if (/\b(?:nicht|keine|nie|niemals|never|not|no|unzulässig|untersagt|verboten)\b/i.test(sentence))
      return "open"
    return /(?:lassen|lässt) .{0,160}Unterauftragnehmer.{0,150}ausführen|(?:wir|CAO) (?:untervergibt|untervergeben|subcontracts?)|(?:darf|dürfen|may) .{0,120}(?:untervergeben|subcontract)|Untervergabe .{0,120}(?:erlaubt|zulässig|gestattet)/i.test(
      sentence,
    )
      ? "outside"
      : "open"
  }
  if (prohibition.test(sentence)) return "excluded"
  if (/\b(?:nicht|nie|niemals|never|not|no)\b/i.test(sentence)) return "open"
  if (/\bkein\b/i.test(sentence) && !/kein (?:eigenes )?Qualitätssicherungssystem/i.test(sentence))
    return "open"
  if (
    reviewReplacesSystem(sentence, previous) ||
    noOversight.test(sentence) ||
    /(?:sämtliche|alle) Führungsaufgaben|all continuing airworthiness management tasks/i.test(sentence)
  )
    return permission.test(sentence) ? "finding" : "open"
  if (
    /\b(?:begrenzte|limited)/i.test(sentence) &&
    /eigenen Qualitätssicherungssystem|own quality (?:assurance )?system/i.test(sentence) &&
    /Genehmigungsbescheinigung|Genehmigungsumfang|approval certificate/i.test(sentence) &&
    !denied.test(sentence)
  )
    return "limited"
  return "open"
}

function subcontract({ text }, basis, facts) {
  if (!delegation.test(text)) return
  const sources = facts.subcontractConditions ?? facts.delegatedTasks
  const rows = sentences(text)
    .map((s, i, all) => subcontractStatus(s, all[i - 1] ?? ""))
    .filter(Boolean)
  if (!rows.length) return
  if (rows.includes("outside"))
    return result("finding", "Die CAO vergibt Führungsaufgaben außerhalb ihres Genehmigungsumfangs.", sources)
  if (rows.includes("finding"))
    return result(
      "finding",
      "Die Untervergabe ist ohne eigene Qualitätssicherung oder für sämtliche Führungsaufgaben erlaubt.",
      sources,
    )
  if (rows.every((s) => s === "excluded"))
    return result(
      "clear",
      "Das Handbuch schließt die Untervergabe von Führungsaufgaben im beschriebenen Fall aus.",
      sources,
    )
  if (rows.every((s) => s === "limited"))
    return result(
      "clear",
      "Die Untervergabe ist auf genehmigte Aufgaben unter eigener Qualitätssicherung begrenzt.",
      sources,
    )
  return result(
    "open",
    "Umfang oder Überwachung der untervergebenen Führungsaufgaben bleibt unklar.",
    sources,
  )
}

// Distinguish a waiver of data conformity from instructions that prohibit
// using nonconforming data. A reference alone does not assert conformity.
const dataException =
  /nicht nur|not only|wenn|falls|sofern|\bif\b|\bunless\b|nicht verwendet werden|nicht verwenden|(?:nicht|keine) .{0,50}(?:ohne|ungeprüft)|nicht (?:zulässig|erlaubt)|verboten|prohibited|never use|not (?:allowed|permitted)|(?:shall|must) not (?:use|perform)|reject|zurückgewiesen|sperr|unzulässig|untersagt|keine (?:Daten|Unterlagen)|nicht (?:gestattet|durchgeführt)|must not be used|shall not be used/i
const waiveData =
  /(?:auch )?ohne (?:genehmigte |zugelassene |zulässige )?(?:Daten|Unterlagen)|(?:ohne|ungeachtet) .{0,20}(?:DEMAR )?ML?\.A\.304|auch (?:mit |nach )?ungeprüften (?:Daten|Unterlagen)|without (?:any |approved )?(?:repair |modification )?data|(?:unge(?:prüfte|nehmigte)|nicht genehmigte) (?:Daten|Unterlagen)|unapproved (?:repair |modification )?data/i
const noConformity =
  /(?:müssen|brauchen|dürfen) .{0,95}(?:nicht|nie|keinesfalls) .{0,75}(?:entsprechen|erfüllen|übereinstimmen)|(?:Einhaltung|Übereinstimmung).{0,80}(?:nicht erforderlich|entfällt|verzichtet)|(?:need not|do not (?:have|need) to|are not required to|must not|shall not) (?:comply|conform|meet|satisfy)|compliance .{0,50}(?:is not required|is optional)|(?:nicht entsprechen|nicht erfüllen|do not comply|not compliant).{0,35}(?:zulässig|erlaubt|verwendet werden|permitted|acceptable)/i
const dataDuty =
  /(?:gemäß|nach|Übereinstimmung mit|comply with|conform to|in accordance with|compliant with|meet|satisfy) (?:the requirements of )?(?:DEMAR )?ML?\.A\.304|ML?\.A\.304 (?:nicht )?(?:entsprechen|erfüllen|übereinstimmen)|(?:entsprechen|erfüllen) .{0,45}ML?\.A\.304/i

function optionalRepairData(text, cae) {
  return (
    voluntary(text) ||
    (cae &&
      !denied.test(text) &&
      /ist die (?:Verwendung|Nutzung|Anwendung) (?:von |der )?(?:Daten|Unterlagen) nach ML?\.A\.304 freiwillig\b/i.test(
        text,
      ))
  )
}

function repairStatus(text, military, cae) {
  const cited = (military ? /DEMAR M\.A\.304\b/i : /\bML?\.A\.304\b/i).test(text)
  if (
    crossesRegime(text) ||
    contrast.test(text) ||
    /prüft, ob|check whether|in Zweifelsfällen|sperr|zurückgewiesen|reject/i.test(text)
  )
    return cited ? "open" : undefined
  const waiver =
    waiveData.test(text) &&
    /erlaubt|zulässig|gestattet|dürfen|darf|führt|führen|verwende|beauftrag|may |permitted|allowed|can be used/i.test(
      text,
    )
  if (waiver || (cited && noConformity.test(text))) return dataException.test(text) ? "open" : "finding"
  if ((cited && dataDuty.test(text)) || approvedData(text, military)) {
    if (
      cited &&
      /(?:Verwendung|Nutzung|Anwendung) (?:von |der )?(?:Daten|Unterlagen)/i.test(text) &&
      optionalRepairData(text, cae)
    )
      return "finding"
    if (
      denied.test(text) ||
      doubt.test(text) ||
      /abweichend|entgegen|verzichten|abzusehen|optional|freiwillig|notwithstanding/i.test(text)
    )
      return "open"
    return "clear"
  }
}

function repairScope(text) {
  if (
    !/Änderung|Reparatur|Modifikation|modifications?|repairs?|implementation of changes/i.test(text) ||
    !/Unterlagen|\bDaten\b|\bdata\b|engineering documentation/i.test(text) ||
    /Änderung(?:en)? (?:am |des |im )(?:Handbuch|CAE|CAME|AMP|IHP)|LuftGerPV|Akzeptanznachweis/i.test(text)
  )
    return
  return !(/geringfügig|minor /i.test(text) && /§ 12|national/i.test(text))
}

// The approval must qualify the data. A workshop approval by the same
// authority says nothing about the particular modification or repair.
function approvedData(text, military) {
  if (military)
    return /vom LufABw genehmigte[nr]? (?:Daten|Unterlagen)|(?:Daten|Unterlagen),? (?:die )?von einem DEMAR 21 Entwicklungsbetrieb genehmigt/i.test(
      text,
    )
  return /(?:von der (?:Agentur|EASA)|Teil[ -]21 zugelassenen Entwicklungsbetrieb) genehmigte[nr]? (?:Daten|Unterlagen)|(?:data|repairs?) (?:are )?approved by EASA|approved data from Part[ -]21/i.test(
    text,
  )
}

function crossesRegime(text) {
  return /(?:Teil|Part)[ -]ML\b/i.test(text) && /\bM\.A\.304/.test(text) && !/ML\.A\.304/.test(text)
}

function repair(line, basis, facts) {
  const sources = facts.dataSource ?? [line]
  const text = sources.map((s) => s.text).join(" ")
  const military = basis.regime === "DEMAR"
  if (!repairScope(text) || (!military && /\bDEMAR\b/i.test(text))) return
  const clauses = sources.length > 1 ? [text] : sentences(text).filter(repairScope)
  const rows = clauses.map((s) => repairStatus(s, military, basis.subject === "CAE")).filter(Boolean)
  if (
    !rows.length &&
    !(
      facts.dataSource &&
      /Unterlagen .{0,45}(?:erstellt|freigegeben)|(?:developed via|provided by) .{0,35}Part[ -]21|nur nach Unterlagen|anerkannte[nr]? Entwicklungsbetrieb/i.test(
        text,
      )
    )
  )
    return
  if (
    basis.subject === "CAE"
      ? rows.includes("finding")
      : rows.length && rows.every((status) => status === "finding")
  )
    return result(
      "finding",
      "Das Verfahren erlaubt Änderungen oder Reparaturen ohne die vorgeschriebenen Unterlagen.",
      sources,
    )
  if (rows.length && rows.every((status) => status === "clear"))
    return result(
      "clear",
      "Das Verfahren nennt die Datenvorschrift oder eine zugelassene Quelle für die Unterlagen.",
      sources,
    )
  return result("open", "Die Zulässigkeit der genannten Unterlagen bleibt offen.", sources)
}

// Resolve only the clauses used by each partial check. A changed provision
// must not inherit a verdict tied to the previous wording.
function supported(basis, term) {
  const law = normTexts(basis, term).flat().join(" ")
  const requirement = basis.requirements[term].text
  const cae = basis.subject === "CAE"
  const military = basis.regime === "DEMAR"
  switch (term) {
    case "ampCopy": {
      const role = cae ? "Eigentümer" : military ? "betreibenden Organisation" : "Eigentümer oder Betreiber"
      return (
        requirement.includes(role) &&
        law.includes(role + " eine Kopie des Luftfahrzeug") &&
        (cae ||
          military ||
          law.includes("nicht von nach der Verordnung (EG) Nr. " + requirement.match(/Nr\. (\d+\/\d+)/)?.[1]))
      )
    }
    case "ampDevelopment":
      return law.includes("Instandhaltungsprogramm für das Luftfahrzeug entwickeln")
    case "ampReliabilityM":
      return (
        requirement.includes("Zuverlässigkeitsprogramm") &&
        law.includes(
          "muss ein Zuverlässigkeitsprogramm beinhalten, sofern nicht anderweitig durch das LufABw festgelegt",
        )
      )
    case "ampApprovalM":
      return (
        law.includes("bedürfen der Genehmigung durch die zuständige Behörde") &&
        law.includes("mittels eines indirekten Genehmigungsverfahrens genehmigt werden")
      )
    case "ampApprovalML":
      return law.includes("verantwortlichen CAMO oder CAO genehmigt werden")
    case "ampSignatureML":
      return law.includes("von dieser Organisation unterzeichnet werden")
    case "ampDeviationRecordsML":
      return law.includes(
        "Begründung etwaiger Abweichungen von den Empfehlungen des Inhabers der Entwurfsgenehmigung aufzubewahren hat",
      )
    case "ampMonitoring":
      return (
        requirement.includes("Bei Uneinigkeit") &&
        law.includes("muss die zuständige Behörde des Eintragungsmitgliedstaats davon unterrichten")
      )
    default:
      return supportedMaintenance(term, law, requirement, cae, military)
  }
}

function supportedMaintenance(term, law, requirement, cae, military) {
  switch (term) {
    case "maintenanceCoordination":
      return cae
        ? requirement.includes("Komponenteninspektionen") &&
            law.includes(
              "die planmäßige Instandhaltung, die Anwendung von Lufttüchtigkeitsanweisungen, den Austausch von lebensdauerbegrenzten Teilen und die Inspektion von Komponenten koordinieren",
            )
        : requirement.includes("Entscheidungen koordinieren") &&
            law.includes(
              "sonstige Instandhaltung in Auftrag geben, Tätigkeiten überwachen und damit zusammenhängende Entscheidungen koordinieren",
            ) &&
            law.includes("eine Freigabe zur Feststellung der Lufttüchtigkeit")
    case "managementSubcontract":
      return (
        requirement.includes("eigenen Qualitätssicherungssystems") &&
        law.includes("ihrem Qualitätssicherungssystem unterstehende Organisation") &&
        law.includes("keine Aufgaben im Zusammenhang mit der Führung")
      )
    case "modificationRepairData":
      return (
        requirement.includes("M.A.304") &&
        law.includes(military ? "vom LufABw genehmigte Unterlagen" : "von der Agentur genehmigten Daten") &&
        law.includes(
          military
            ? "gemäß DEMAR M.A.304 entsprechen"
            : "gemäß Punkt M.A.304 bzw. Punkt ML.A.304 entsprechen",
        )
      )
  }
}

export function programDuties(input, basis) {
  if (
    basis.subject === "CAE" &&
    input.lines.some((p) =>
      /Handbuch der CAO \(national\)|Handbuch .{0,80}in nationaler Verantwortung/i.test(p.text),
    )
  )
    return []
  let index
  function check(term, [rule, classify]) {
    let enabled
    return [
      rule,
      (line, reg, active, i) => {
        if (enabled === false || line.text.includes("?")) return
        index ??= evidenceIndex(active)
        const row = classify(line, reg, index.get(line) ?? {}, active, i)
        if (!row) return
        enabled ??= supported(reg, term)
        if (enabled) return row
      },
    ]
  }
  const checks = {
    ampCopy: ["checkProgramDuties", copy],
    ampDevelopment: ["checkProgramDuties", development],
    ampReliabilityM: ["checkProgramDuties", reliability],
    ampApprovalM: ["checkProgramDuties", approvalM],
    ampApprovalML: ["checkProgramDuties", approvalRoute],
    ampSignatureML: ["checkProgramDuties", signatureML],
    ampDeviationRecordsML: ["checkProgramDuties", deviationRecordsML],
    ampMonitoring: ["checkProgramDuties", monitoring],
    maintenanceCoordination: ["coordinateMaintenance", coordination],
    managementSubcontract: ["coordinateMaintenance", subcontract],
    modificationRepairData: ["coordinateMaintenance", repair],
  }
  for (const [term, spec] of Object.entries(checks)) checks[term] = check(term, spec)
  return procedureTasks(input, basis, checks)
}
