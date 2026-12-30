import { germanScope } from "./required-content.js"
import { normTexts } from "./norm-values.js"
import { compareMonths, durations, timePeriods } from "./normalize.js"
import { dutyScope, procedureTasks } from "./procedure-tasks.js"

export const NATIONAL_DUTIES = {
  checkNationalProcedures: { title: "Nationale Verfahren nach LuftGerPV", version: 9, mode: "local" },
}

const unclear = { status: "open", reason: "Geltungsbereich oder Festlegung nach LuftGerPV bleibt offen." }
function result(match, reason) {
  return { status: match ? "clear" : "finding", reason }
}

// Do not infer the aircraft's national status from its registration or location.
function domestic(line) {
  return (
    germanScope(line) &&
    !/LuftGerPV (?:gilt nicht|ist nicht (?:anwendbar|anzuwenden))|ausgenommen|[?]|nicht nach (?:der )?LuftGerPV/i.test(
      line.text,
    )
  )
}

export function approvalLimitStatement(text) {
  return (
    /Genehmigung/i.test(text) &&
    !/Anerkennung/i.test(text) &&
    /Einschränkung|Beschränkung|Auflage|Befristung/i.test(text) &&
    /beacht|einzuhalten|eingehalten|einhalten|bindend|verbindlich|ignorier|missacht|außer Acht|hinwegsetz/i.test(
      text,
    ) &&
    !/(?:widerruf|widerrüf)/i.test(text.replace(/bis zum Widerruf/gi, ""))
  )
}

function limits(text, norm) {
  if (
    !approvalLimitStatement(text) ||
    !/eingeschränkt, mit Auflagen verbunden oder befristet werden/.test(norm)
  )
    return
  const reason =
    "Die Organisation muss bestehende Auflagen, Einschränkungen und Befristungen der Genehmigung beachten."
  if (
    /(?:nicht|niemals|keinesfalls) (?:ignorier|missacht|außer Acht)|(?:darf|dürfen|kann|können) nicht .{0,120}(?:ignorier|missacht|außer Acht)|nicht (?:erlaubt|gestattet|zulässig)|nicht .{0,25}hinwegsetz|nicht unverbindlich|nicht nur|nicht als unverbindlich|keine .{0,55}(?:ignorier|missacht|außer Acht)|weder|verboten|unzulässig/i.test(
      text,
    )
  )
    return
  if (
    /unverbindlich|nicht (?:einzuhalten|zu beachten|bindend|verbindlich)|(?:dürfen|darf|kann|können|erlaubt|zulässig|gestattet).{0,140}(?:ignorier|missacht|außer Acht|hinwegsetz)|(?:brauchen|müssen|muss|braucht).{0,100}nicht (?:beachtet|eingehalten|beachten|einhalten)|(?:missachten|ignorieren|außer Acht zu lassen).{0,25}(?:zulässig|erlaubt)/i.test(
      text,
    )
  )
    return result(false, reason)
  if (
    /beachten|einzuhalten|bindend|verbindlich|müssen .{0,80}eingehalten werden/i.test(text) &&
    !/nicht|kein/i.test(text)
  )
    return result(true, reason)
}

function scope(text, norm) {
  if (
    !/Lufttüchtigkeit/i.test(text) ||
    !/Umfang|Grenzen/i.test(text) ||
    !/Genehmigung|genehmigt/i.test(text) ||
    !/Organisation|\bCAO\b|Betrieb|unsere[rnsm]? (?:Genehmigung|genehmigt)|\bwir\b/i.test(text) ||
    !/prüf|bescheinig|sicherstell|Aufgaben|Tätigkeiten|durchführ/i.test(text)
  )
    return
  if (!/gemäß dem in der Genehmigung oder Erlaubnis festgelegten Umfang durchzuführen/.test(norm))
    return unclear
  const reason = "Die CAO ist bei diesen Aufgaben an den Umfang ihrer nationalen Genehmigung gebunden."
  if (
    /nicht nur|nicht allein|nicht ausgeschlossen|sofern|es sei denn|nach Erweiterung|nach Genehmigung der Erweiterung/i.test(
      text,
    )
  )
    return
  const outside =
    /außerhalb (?:des |der |ihres |ihrer |unseres |unserer )?(?:(?:national |behördlich )?(?:genehmigten|festgelegten) )?(?:Genehmigungsumfang|Umfang|Grenzen|Genehmigung)|über .{0,55}(?:Umfang|Grenzen|Genehmigung).{0,25}hinaus|(?:Genehmigungsumfang|Umfang|Grenzen).{0,55}überschreiten/i.test(
      text,
    )
  if (outside) {
    if (/\b(?:nicht|keine|keinesfalls|niemals|verboten|unzulässig|untersagt)\b/i.test(text))
      return result(true, reason)
    if (/\b(?:auch|darf|dürfen|kann|können|zulässig|erlaubt|gestattet|eigenmächtig)\b/i.test(text))
      return result(false, reason)
    return
  }
  if (
    /nicht (?:an|auf).{0,55}(?:Umfang|Grenzen).{0,35}(?:gebunden|beschränkt)|(?:unabhängig vom|ohne Rücksicht auf).{0,45}Umfang/i.test(
      text,
    )
  )
    return result(false, reason)
  if (/(?:innerhalb|im|nach Maßgabe).{0,65}(?:Umfang|Grenzen)/i.test(text) && !/nicht/i.test(text))
    return result(true, reason)
}

function certificateNames(text) {
  return text
    .replace(/Freigabebescheinigung(?:en)?(?: \(CRS\))?/gi, "CRS")
    .replace(
      /Bescheinigung(?:en)? über die Prüfung der Lufttüchtigkeit(?: \(ARC\))?|Lufttüchtigkeitsprüfbescheinigung(?:en)?/gi,
      "ARC",
    )
}

function certificate(text, norm) {
  const claim = certificateNames(text).replace(/nicht[ -]gewerblich/gi, "privat")
  if (
    !/\bCRS\b/i.test(claim) ||
    !/\bARC\b/i.test(claim) ||
    /Anerkennung|Ausland|Komponente|Kopie|[|]/i.test(text)
  )
    return
  if (
    !/ordnungsgemäßen Instandhaltung \(Freigabebescheinigung\).*Bescheinigung über die Prüfung der Lufttüchtigkeit/.test(
      norm,
    )
  )
    return unclear
  const reason = "Die Freigabebescheinigung und das ARC dürfen einander nicht ersetzen."
  if (
    /nicht nur|nicht ausgeschlossen|sofern|es sei denn|anstattdessen|nicht ersetzt werden muss|ob .{0,80}ersetz/i.test(
      claim,
    )
  )
    return
  const pair = claim.match(/\b(?:CRS|ARC)\b/gi)
  if (pair.length !== 2) return
  const exchange = /\b(?:ersetzt|ersetzen|ersetzbar|austauschbar|tritt an die Stelle|als Ersatz für)\b/i.test(
    claim,
  )
  const instead =
    /\b(?:anstelle|statt|anstatt)\b/i.test(claim) &&
    /\b(?:darf|dürfen|kann|können|genügt|reicht|zulässig|erlaubt|wird|werden)\b/i.test(claim)
  if (exchange || instead) {
    if (/\b(?:nicht|niemals|keinesfalls|unzulässig|verboten|untersagt)\b/i.test(claim))
      return result(true, reason)
    return result(false, reason)
  }
  if (/getrennt|gesondert|jeweils erforderlich|beide .{0,25}erforderlich/i.test(claim))
    return result(true, reason)
}

function programClaim(text, norm, origin) {
  if (!/Instandhaltungsunterlagen/i.test(text) || !/Instandhaltungsprogramm|\bIHP\b/i.test(text)) return
  if (
    !/gelten .{0,220}Instandhaltungsunterlagen .{0,100}(?:nicht )?als |Instandhaltungsunterlagen.{0,150}gelten .{0,80}als |gleichgestell|Gleichstellung|ersetzen|als .{0,35}anerkannt|setzen .* gleich/i.test(
      text,
    )
  )
    return
  if (
    !/herausgegebenen Instandhaltungsunterlagen als Instandhaltungsprogramm.*nicht anzuwenden auf gewerblich betriebene/.test(
      norm,
    )
  )
    return unclear
  const privateUse = /nicht[ -]?gewerblich|ausschließlich privat/i.test(text)
  const claim = text
    .replace(/keine gewerblichen (?:Lfz|Luftfahrzeuge)/gi, "")
    .replace(/nicht[ -]?gewerblich/gi, "privat")
  const commercial = /gewerblich/i.test(claim)
  if (!origin && !commercial && !privateUse) return
  if (
    /Ausnahme|abweichend|sofern|es sei denn|außer bei|kein gesondertes|ohne (?:Abstimmung|Beteiligung|Einbindung|Genehmigung)|nicht nur|nur dann|doppelt/i.test(
      claim,
    )
  )
    return unclear
  const negatives = claim.match(/\b(?:nicht|nie|niemals|kein\w*)\b/gi) ?? []
  const excludes =
    /schließ(?:t|en) .{0,180}Gleichstellung.{0,160} aus\b|Gleichstellung.{0,100}ausgeschlossen/i.test(claim)
  if (negatives.length > 1 || (excludes && negatives.length)) return unclear
  const denied = negatives.length === 1 || excludes
  if (origin) return programOrigin(text, denied)
  if (privateUse && (commercial || denied)) return unclear
  return result(
    privateUse || denied,
    "Die Gleichstellung der Instandhaltungsunterlagen mit dem Programm nach § 12 Abs. 3 gilt nur außerhalb des gewerblichen Betriebs.",
  )
}

function programOrigin(text, denied) {
  const allowed = /Musterzulassungsinhaber|Inhaber.{0,10}Musterzulassung|Einzelstückprüfung/i.test(text)
  const other =
    /beliebige[nr]? Instandhaltungsunterlagen|unabhängig von (?:ihrer |der )?Herkunft|Instandhaltungsunterlagen (?:des Halters|der Werkstatt|des Betreibers)|(?:Halter|Werkstatt|Betreiber) (?:selbst )?(?:erstellten|herausgegebenen) Instandhaltungsunterlagen/i.test(
      text,
    )
  if (!allowed && !other) return

  if (allowed && (other || denied)) return unclear
  return result(
    !other || denied,
    "§ 12 Abs. 3 erfasst nur Instandhaltungsunterlagen des Musterzulassungsinhabers oder aus einer Einzelstückprüfung.",
  )
}

function sport(check) {
  return (text, norm, line, input) => {
    if (!/Luftsportgerät/i.test(text) || !/Nachprüfung/i.test(text)) return
    const mass = /Leermasse (?:von )?(?:mehr als|über|>)\s*(\d+)\s*(?:kg|Kilogramm)/i
    const limit = mass.exec(norm)?.[1]
    if (
      !limit ||
      mass.exec(text)?.[1] !== limit ||
      !/§\s*1\s*Abs\.?\s*1\s*(?:Nr\.?|Nummer)\s*7\s*LuftVZO/i.test(text)
    )
      return
    return check(text, norm, line, input)
  }
}

function sportSheet(text, norm) {
  if (!/Übereinstimmung mit den im zugehörigen Gerätekennblatt/.test(norm) || !/Gerätekennblatt/i.test(text))
    return
  const reason = "Bei der Nachprüfung ist die Übereinstimmung mit den Angaben im Gerätekennblatt zu prüfen."
  if (!/Übereinstimmung|Abgleich|Vergleich|abgeglichen|verglichen/i.test(text)) return
  if (
    /entfällt nicht|nicht entbehrlich|nicht ausgeschlossen|nicht verzichtet|nicht ohne|nicht nur|darf nicht|nicht zulässig|nicht gestattet|nicht aus\b/i.test(
      text,
    )
  )
    return unclear
  if (
    /schließt .{0,110}(?:Abgleich|Vergleich|Übereinstimmung).{0,90} aus\b|ohne (?:den |einen |die )?(?:Abgleich|Vergleich|Prüfung der Übereinstimmung)|kein(?:en)? (?:Abgleich|Vergleich)|(?:Abgleich|Vergleich|Übereinstimmung).{0,95}(?:entfällt|entbehrlich|ausgeschlossen|nicht (?:erforderlich|vorgesehen|zu prüfen|geprüft|überprüft))|nicht (?:abgeglichen|verglichen)|auf (?:den |einen )?(?:Abgleich|Vergleich).{0,90}verzichtet/i.test(
      text,
    )
  )
    return result(false, reason)
  if (/nicht|kein|ohne|oder|kann|optional/i.test(text)) return unclear
  if (
    /umfasst|schließt .+ ein|wird .{0,150}(?:abgeglichen|verglichen|geprüft|überprüft)|ist .{0,140}(?:zu prüfen|erforderlich)|mit (?:einem )?Abgleich/i.test(
      text,
    )
  )
    return result(true, reason)
}

function sportProof(text, norm) {
  if (!/Nachprüfung ist in einem Nachprüfschein zu bescheinigen/i.test(norm)) return
  const reason = "Die Nachprüfung dieses Luftsportgeräts ist im Nachprüfschein zu bescheinigen."
  if (
    /entfällt nicht|nicht entbehrlich|nicht ohne|nicht durch|darf nicht|nicht ersetzt|nicht zulässig|nicht gestattet|unzulässig|verboten|Kopie|Ausfertigung|mitzuführen/i.test(
      text,
    )
  )
    return
  if (
    /ohne (?:einen )?Nachprüfschein|kein Nachprüfschein (?:erforderlich|nötig)|Nachprüfschein.{0,25}(?:entfällt|ist nicht erforderlich|ist entbehrlich)|(?:ARC|CRS) ersetzt (?:den |einen )?Nachprüfschein/i.test(
      text,
    )
  )
    return result(false, reason)
  if (/\b(?:nicht|kein\w*|oder)\b/i.test(text)) return
  if (!/bescheinig|dokumentier|nachgewiesen|bestätig|beleg/i.test(text)) return
  if (/\b(?:CRS|ARC)\b/i.test(text) && !/Nachprüfschein/i.test(text)) return result(false, reason)
  if (/Nachprüfschein/i.test(text) && !/\b(?:CRS|ARC)\b/i.test(text)) return result(true, reason)
}

function sportInterval(text, norm, line, input) {
  if (!durations(text).length) return
  const target = durations(norm).find((t) => /alle $/.test(t.before))
  const times = timePeriods(input.view.get(line.id))
  if (
    !target ||
    target.conflict ||
    times.length !== 1 ||
    times[0].conflict ||
    /nicht|mindestens|bis zu|höchstens|oder|spätestens|vorziehen/i.test(text)
  )
    return unclear
  if (
    !/(?:alle|Abstand von|Intervall von|jeweils nach|nach jeweils|im Abstand von|alle weiteren|nach genau)\s*$/i.test(
      times[0].before,
    ) &&
    !/Intervall.{0,100}Nachprüfung|Nachprüfung.{0,50}Intervall/i.test(times[0].before)
  )
    return unclear
  const delta = compareMonths(times[0], target.months)
  return delta === undefined
    ? unclear
    : result(
        delta === 0,
        "§ 13 Abs. 1 sieht für dieses Luftsportgerät eine Nachprüfung alle " + target.months + " Monate vor.",
      )
}

const classifiers = {
  deApprovalLimits: limits,
  deApprovalScope: scope,
  deCertificates: certificate,
  deMaintenanceProgram: (text, norm) => programClaim(text, norm, false),
  deMaintenanceProgramOrigin: (text, norm) => programClaim(text, norm, true),
  deSportAircraftReview: sport(sportInterval),
  deSportAircraftDataSheet: sport(sportSheet),
  deSportAircraftCertificate: sport((text, norm) => sportProof(certificateNames(text), norm)),
}

export function nationalDuties(input, basis) {
  if (basis.subject !== "CAE" || !input.lines.some(domestic)) return []
  const checks = {}
  for (const term of dutyScope.CAE.checkNationalProcedures) {
    if (!basis.requirements[term]) continue
    const norm = normTexts(basis, term).flat().join(" ")
    checks[term] = [
      "checkNationalProcedures",
      (line) => {
        if (!domestic(line)) return
        // A modal verb in another sentence cannot establish the duty.
        const statements = line.text.split(/(?<!\bAbs|\bNr|\bArt|\bgem|\bLfz)[.!?]\s+(?=[A-ZÄÖÜ])/u)
        const rows = statements
          .filter((text) => domestic({ ...line, text }))
          .map((text) => classifiers[term](text, norm, line, input))
          .filter(Boolean)

        const conflict = rows.find((row) => row.status === "finding")
        if (conflict) return conflict
        if (!term.startsWith("deSportAircraft")) return rows[0]
        if (rows.length === 1) return rows[0]
        if (rows.length) return unclear
        if (classifiers[term](line.text, norm, line, input)) return unclear
      },
    ]
  }
  return procedureTasks(input, basis, checks)
}
