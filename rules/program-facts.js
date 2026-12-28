// Extract statements, including denials and exceptions. Never infer approval from a program identifier.
const program = /\b(?:AMP|IHP|Instandhaltungsprogramm|maintenance program(?:me)?)s?\b/i
const reliability = /\b(?:Zuverlässigkeitsprogramm|reliability program(?:me)?)s?\b/i
const partML = /\b(?:(?:Teil|Part)[ -]ML\b|ML\.A\.302\b)/i

function fleet(line, add) {
  const columns = line.context?.split("|").map((s) => s.trim())
  const cells = line.text.split("|").map((s) => s.trim())
  if (columns?.length !== cells.length) return
  const read = (pattern) => {
    const indices = columns.flatMap((h, i) => (pattern.test(h) ? [i] : []))
    const value = indices.length === 1 && cells[indices[0]]
    return value && !/^(?:[-–—]|tbd|offen|\?+)$/i.test(value) && value
  }
  if (!read(/^(?:aircraft|ac managed|Kennzeichen)$/i) && !read(/^(?:type|muster)$/i)) return
  if (!read(/^(?:AMP|IHP|Instandhaltungsprogramm|maintenance program(?:me)?)$/i)) return
  if (read(/^(?:applicable regulation|Rechtsgrundlage)$/i)) add("programBasis", line)
  const procedure = read(/^(?:reliability program(?:me)?|Zuverlässigkeitsprogramm)$/i)
  if (procedure) add("reliabilityProgramApplicable", line, procedure)
}

function basis(text, context) {
  if (
    /(?:Basis|Grundlage) (?:des |für das )?(?:AMP|IHP|Instandhaltungsprogramm)\b.{1,80}(?:ICA|MIP|DAH|Hersteller|Anweisungen)|primary source for (?:each|the) AMP is/i.test(
      text,
    ) ||
    /(?:\bAMPs?\b|maintenance program(?:me)?s?).{0,55}based (?:on|upon) .{0,50}(?:manufacturer|holder|ICA|instructions|MIP)/i.test(
      text,
    ) ||
    /owner-declared maintenance programme.{0,60}restrictive than .{0,20}minimum inspection programme/i.test(
      text,
    ) ||
    /erstellt .{1,40}aus den .{0,30}Anweisungen des Entwurfsgenehmigungsinhabers|uses? (?:current )?design holder instructions/i.test(
      text,
    )
  )
    return true
  return (
    /baseline.{0,8}(?:AMP|IHP)|maintenance programme shall establish compliance with/i.test(context) &&
    /TBO-Zeiten|Instandhaltungsintervalle|Anordnungen der Behörden|Technischen Mitteilungen|instructions .*issued by/i.test(
      text,
    )
  )
}

function approvals(sources, mlScope, add) {
  const { text } = sources.at(-1)
  const local = partML.test(text)
  if (
    (local || (mlScope && !/\b(?:DEMAR|(?:Teil|Part)[ -]M|M\.A\.302)\b/i.test(text))) &&
    /CA(?:M|\(M\))?O (?:nicht )?genehmigt\b|(?:Leiter|CAO).{0,240}muss es (?:nicht )?genehmigen|CAMO nach ML\.A\.302 (?:nicht )?genehmigt|approves?.{1,90}on behalf of the CA(?:M)?O|ML\.A\.302\(e\).{0,55}verzichtet/i.test(
      text,
    )
  )
    add("mlApprovalStatement", local ? sources : [mlScope, ...sources])
  if (
    /Unterschrift der CA(?:M)?O|(?:AMP|Instandhaltungsprogramm) (?:nicht )?unterschrieben|(?:unterzeichnet|signs?) (?:das AMP|the AMP)/i.test(
      text,
    )
  )
    add("programSignatory", sources)
  if (
    /Abweichungen von den Empfehlungen.{0,80}Begründung.{0,50}dokumentier|justification for .{0,30}deviations.{0,70}kept on file/i.test(
      text,
    )
  )
    add("deviationJustificationRecords", sources)
}

function distribution(text, context, sources, add) {
  if (!/Halter|Eigentümer|\bowner|\boperator\b/i.test(text)) return
  if (/(?:Kopie des|copy of the) (?:M?ARC|CRS|CAME|CAE)\b/i.test(text)) return
  if (
    !/(?:Kopie des (?:AMP|IHP)|dem (?:Halter|Eigentümer) (?:als |eine |keine )?Kopie|distribute the AMP|provide a copy of the programmes?|supplies copies to the owner|gibt .{0,55}(?:Eigentümer|Halter).{0,40}Kopie)/i.test(
      text,
    )
  )
    return
  add("programCopy", sources)
  if (/aircraft .{0,55}\bAOC\b|for (?:every|each) aircraft managed/i.test(context + " " + text))
    add("programCopyRequired", sources)
}

function reliabilityFacts(text, sources, add) {
  if (
    /reliability relevant defects are collected|reliability of the fleets? is reviewed|reliability procedure is (?:not )?effective|(?:überwacht|prüft) .{0,40}Zuverlässigkeitsprogramm/i.test(
      text,
    )
  )
    add("reliabilityProgramMonitoring", sources)
  if (!reliability.test(text)) return
  const inclusion =
    /enthält (?:ein|kein|das) (?:gesondertes )?Zuverlässigkeitsprogramm|shall describe .{0,100}reliability programme|reliability programme must (?:not )?be used/i.test(
      text,
    )
  const applicability =
    /applicability of (?:the )?reliability programme|reliability programme is .{0,12}required|Zuverlässigkeitsprogramm ist .{0,90}erforderlich|Zuverlässigkeitsprogramm, (?:sofern|wenn)/i.test(
      text,
    )
  if (applicability) add("reliabilityProgramApplicable", sources)
  if (inclusion) add("reliabilityProgram", sources)
}

function findings(text, sources, add) {
  if (
    /Defekte.{0,95}(?:Abweichungen|Streichungen).{0,35}AMP|Mängel beim Inhalt des (?:AMP|IHP)|(?:Erkenntnisse|Ergebnisse).{0,140}nicht (?:adäquat|ausreichend wirksam)|defects.{0,90}maintenance programme evolution/i.test(
      text,
    )
  )
    add("programDeficiency", sources)
  if (
    /Korrekturmaßnahmen.{0,130}Mängel beim Inhalt des (?:AMP|IHP)|ändert .{0,40}(?:das AMP|das IHP).{0,30}Verkürzung|Anpassung eines AMP.{0,150}nicht ausreichend wirksam|reliability programme.{0,65}requires the revision of the AMP|amendments to the (?:aircraft )?maintenance programme will be (?:promulgated|done)/i.test(
      text,
    )
  )
    add("programCorrection", sources)
}

function current(line) {
  return (
    !/:note\d+$/.test(line.id) &&
    !/Entwurf\b|historisch|obsolete|example|Beispiel|glossar|Änderungsverzeichnis|draft\b/i.test(
      line.title,
    ) &&
    !/\?|^(?:Beispiel|Entwurf|example|draft|glossar|glossary)\b/i.test(line.text) &&
    !/^(?:Beispiel|Entwurf|example|draft|glossar|glossary)\b/i.test(line.context)
  )
}

export function programFacts(lines, add) {
  const mlScope = lines.find(
    (line) =>
      current(line) &&
      /(?:Tätigkeitsbereich|Geltungsumfang|Arbeitsumfang)[^.!?]{0,55}(?:auf Luftfahrzeuge beschränkt|ausschließlich Luftfahrzeuge|nur Luftfahrzeuge).{0,60}Teil[ -]ML\b/i.test(
        line.text,
      ),
  )
  const leads = new Map()
  for (const line of lines) {
    const { text, context = "", section, title = "" } = line
    if (!current(line)) continue
    if (text.includes("|")) {
      fleet(line, add)
      continue
    }
    const lead = leads.get(context)
    const sources = lead && lead.section === section ? [lead, line] : [line]
    leads.set(text, line)
    reliabilityFacts(text, sources, add)
    if (
      !program.test(text) &&
      !program.test(context) &&
      !program.test(title) &&
      !/approved programme/i.test(text)
    )
      continue
    if (basis(text, context)) add("programBasis", sources)
    approvals(sources, mlScope, add)
    distribution(text, context, sources, add)
    findings(context + " " + text, sources, add)
  }
}
