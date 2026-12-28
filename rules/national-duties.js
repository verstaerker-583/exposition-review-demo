import { germanScope } from "./required-content.js"
import { normTexts } from "./norm-values.js"
import { compareMonths, durations, timePeriods } from "./normalize.js"
import { dutyScope, procedureTasks } from "./procedure-tasks.js"

export const NATIONAL_DUTIES = {
  K93: { title: "Nationale Verfahren nach LuftGerPV", version: 4, mode: "local" },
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

function limits(text, norm) {
  if (!/Genehmigung/i.test(text) || /Anerkennung/i.test(text)) return
  if (!/widerruf|widerrüf/i.test(text)) {
    if (
      !/eingeschränkt, mit Auflagen verbunden oder befristet werden/.test(norm) ||
      !/Einschränkungen|Auflagen|Befristungen/i.test(text)
    )
      return
    const reason =
      "Die Organisation muss bestehende Auflagen, Einschränkungen und Befristungen der Genehmigung beachten."
    if (
      /ignorier|missacht|unverbindlich|nicht (?:einzuhalten|zu beachten|bindend)/i.test(text) &&
      !/nicht ignorier|nicht missacht/i.test(text)
    )
      return result(false, reason)
    if (/beachten|einzuhalten|bindend|verbindlich/i.test(text) && !/nicht|kein/i.test(text))
      return result(true, reason)
    return unclear
  }
  const cause =
    /(?:entfall|wegfall|Fortfall|entfällt).{0,55}voraussetzung|voraussetzung.{0,50}(?:entfall|entfällt|wegfall|nicht mehr)|Auflagen.{0,30}(?:nicht (?:ein|be)|missacht|verletz)|Verstoß gegen .{0,10}Auflagen|Nichteinhaltung .{0,10}Auflagen/i
  if (
    !cause.test(text) ||
    !/sind ganz oder teilweise zu widerrufen, wenn die Voraussetzungen.*entfallen sind oder die erteilten Auflagen nicht eingehalten werden/.test(
      norm,
    )
  )
    return unclear
  const reason =
    "Bei Wegfall der Voraussetzungen oder Verletzung der Auflagen ist die Genehmigung ganz oder teilweise zu widerrufen."
  if (
    /nur (?:dann|wenn).*und (?:zugleich|gleichzeitig)|nur bei gleichzeitig|nicht zwingend|nicht erforderlich|kein(?:en)? Widerruf|nicht (?:zu )?widerrufen|freiwillig|steht .*Ermessen|nach (?:freiem )?Ermessen|kann.{0,60}(?:muss|braucht) aber nicht/i.test(
      text,
    )
  )
    return result(false, reason)
  if (/nicht muss|muss nicht|kann|darf|soll|oder ausgesetzt|oder eingeschränkt/i.test(text)) return unclear
  if (/muss|müssen|zwingend|ist .{0,40}zu widerrufen|widerruft|wird .{0,40}widerrufen/i.test(text))
    return result(true, reason)
  return unclear
}

function scope(text, norm) {
  if (!/Lufttüchtigkeit/i.test(text) || !/Umfang|Grenzen/i.test(text) || !/Genehmigung|Erlaubnis/i.test(text))
    return
  if (!/gemäß dem in der Genehmigung oder Erlaubnis festgelegten Umfang durchzuführen/.test(norm))
    return unclear
  const independent = /unabhängig\w* (?:Lufttüchtigkeitsprüfpersonal|Prüfer|Prüfpersonal)/i.test(text)
  if (
    independent
      ? !/Erlaubnis/i.test(text)
      : !/(?:Organisation|\bCAO\b|Betrieb|unsere[rn]? Genehmigung|\bwir\b)/i.test(text) ||
        !/Genehmigung/i.test(text)
  )
    return unclear
  const reason = independent
    ? "Für unabhängiges Prüfpersonal gilt der Umfang seiner persönlichen Erlaubnis."
    : "Die Organisation ist an den genehmigten Umfang gebunden."
  if (
    /nicht (?:über|außerhalb)|darf .{0,70}nicht überschreite|(?:nur|ausschließlich) (?:innerhalb|im) (?:des |der |genehmigten |festgelegten )*(?:Umfang|Grenzen)/i.test(
      text,
    )
  )
    return result(true, reason)
  if (
    /auch (?:außerhalb|über)|eigenmächtig überschreiten|dürfen .{0,85}überschreiten|hinaus(?:gehen)? (?:darf|zulässig)|nicht (?:an|auf).{0,55}(?:gebunden|beschränkt)|unabhängig vom|ohne Rücksicht auf/i.test(
      text,
    )
  )
    return result(false, reason)
  if (
    /(?:innerhalb|im (?:genehmigten|festgelegten)|gemäß|nach Maßgabe).{0,65}Umfang/i.test(text) &&
    !/nicht|darf auch/i.test(text)
  )
    return result(true, reason)
  return unclear
}

function certificate(text, norm) {
  if (
    !/Freigabebescheinigung|Nachprüfschein/i.test(text) ||
    /Anerkennung|Ausland|Komponente|Kopie|mitzuführen|[|]/i.test(text)
  )
    return
  if (!/ordnungsgemäßen Instandhaltung \(Freigabebescheinigung\).*oder eines Nachprüfscheins/.test(norm))
    return unclear
  const inspection = /\bNachprüfung(?:en)?\b|Jahresnachprüfung/i.test(text)
  const maintenance = /\bInstandhaltung\b/i.test(text)
  if (
    inspection === maintenance ||
    !/bestätig|bescheinigt|bescheinigen|dokumentier|nachgewiesen|Nachweis|ausgestellt|ersetzt|ausstellen|beleg/i.test(
      text,
    )
  )
    return
  const release = /Freigabebescheinigung/i.test(text)
  if (/\b(?:nicht|kein\w*|oder|statt)\b/i.test(text)) return unclear
  if (release && /Nachprüfschein/i.test(text)) {
    const swapped = inspection
      ? /Freigabebescheinigung (?:anstelle|statt)|ersetzt die Freigabebescheinigung den Nachprüfschein/i
      : /Nachprüfschein (?:anstelle|statt)|ersetzt der Nachprüfschein die Freigabebescheinigung/i
    if (swapped.test(text))
      return result(
        false,
        "Die Nachprüfung und die Freigabe nach Instandhaltung erfordern unterschiedliche Bescheinigungen.",
      )
    return unclear
  }
  if (/ersetzt/i.test(text)) return unclear
  return result(
    maintenance === release,
    inspection
      ? "Die Nachprüfung ist durch einen Nachprüfschein zu belegen."
      : "Die Freigabebescheinigung bestätigt die ordnungsgemäße Instandhaltung.",
  )
}

function program(text, norm) {
  if (
    !/Instandhaltungsunterlagen/i.test(text) ||
    !/Instandhaltungsprogramm|\bIHP\b/i.test(text) ||
    !/Musterzulassungsinhaber|Inhaber.{0,10}Musterzulassung|Einzelstückprüfung/i.test(text)
  )
    return
  if (
    !/herausgegebenen Instandhaltungsunterlagen als Instandhaltungsprogramm.*nicht anzuwenden auf gewerblich betriebene/.test(
      norm,
    )
  )
    return unclear
  if (
    !/gelten|gilt|gleichgestell|Gleichstellung|ersetzen|anerkannt|setzen .* gleich/i.test(text) ||
    !/gewerblich/i.test(text)
  )
    return unclear
  const privateUse = /nicht[ -]?gewerblich|ausschließlich privat/i.test(text)
  // Distinguish negation of the operating context from negation of equivalence.
  const claim = text
    .replace(/keine gewerblichen (?:Lfz|Luftfahrzeuge)/gi, "")
    .replace(/nicht[ -]?gewerblich/gi, "privat")
  if (
    /Ausnahme|abweichend|sofern|es sei denn|außer bei|kein gesondertes|ohne (?:Abstimmung|Beteiligung|Einbindung|Genehmigung)|beliebig|nicht nur|nur dann|doppelt/i.test(
      claim,
    )
  )
    return unclear
  const negatives = claim.match(/\b(?:nicht|nie|niemals|kein\w*)\b/gi) ?? []
  if (negatives.length > 1) return unclear
  const excludes =
    /schließ(?:t|en) .{0,180}Gleichstellung.{0,160} aus\b|Gleichstellung.{0,100}ausgeschlossen/i.test(claim)
  if (excludes && negatives.length) return unclear
  if (privateUse && /gewerblich/i.test(claim)) return unclear
  const denied = negatives.length === 1 || excludes
  return result(
    privateUse !== denied,
    "Die Gleichstellung der Instandhaltungsunterlagen mit dem Programm nach § 12 Abs. 3 gilt nur außerhalb des gewerblichen Betriebs.",
  )
}

function sport(text, norm, line, input) {
  if (!/Luftsportgerät/i.test(text) || !/Nachprüfung/i.test(text)) return
  const mass = /Leermasse (?:von )?(?:mehr als|über|>)\s*(\d+)\s*(?:kg|Kilogramm)/i
  const limit = mass.exec(norm)?.[1]
  if (!limit || mass.exec(text)?.[1] !== limit || !/(?:Nr\.?|Nummer)\s*7\b/i.test(text)) return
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
  deMaintenanceProgram: program,
  deSportAircraftReview: sport,
}

export function nationalDuties(input, basis) {
  if (basis.subject !== "CAE" || !input.lines.some(domestic)) return []
  const checks = {}
  for (const term of dutyScope.CAE.K93) {
    if (!basis.requirements[term]) continue
    const norm = normTexts(basis, term).flat().join(" ")
    checks[term] = [
      "K93",
      (line, _basis, active, index) => {
        if (!domestic(line)) {
          if (term !== "deApprovalLimits" || !/Genehmigung.*widerruf/i.test(line.text)) return
          const lead = active.lines
            .slice(Math.max(0, index - 3), index)
            .find((l) => l.section === line.section && domestic(l))
          if (lead) return { ...unclear, sources: [lead, line] }
          return
        }
        // A modal verb in another sentence cannot establish the duty.
        const statements = line.text.split(/(?<!\bAbs|\bNr|\bArt|\bgem|\bLfz)[.!?]\s+(?=[A-ZÄÖÜ])/u)
        const rows = statements
          .filter((text) => domestic({ ...line, text }))
          .map((text) => classifiers[term](text, norm, line, input))
          .filter(Boolean)
        if (rows.length === 1) return rows[0]
        if (rows.length) return unclear
        if (classifiers[term](line.text, norm, line, input)) return unclear
      },
    ]
  }
  return procedureTasks(input, basis, checks)
}
