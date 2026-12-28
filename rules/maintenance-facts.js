// Passage context links a list item to its own lead, not to an adjacent procedure.
const work = /(?<!\p{L})Änderung(?:en)?\b|\bReparatur(?:en)?\b|\b(?:modifications?|repairs?)\b/iu
const source =
  /Entwicklungsbetrieb|Musterbetreuer|Musterzulassung|CS-STAN|21\.A\.(?:90|431)|(?:Teil|DEMAR)[ -]21|(?:Agentur|EASA|Behörde).{0,55}genehmigt/i
function repairData(text, lead) {
  if (/Änderung(?:en)? (?:am |des |im )(?:Handbuch|CAE|CAME|AMP|IHP)/i.test(text)) return false
  if (
    lead &&
    work.test(lead.text) &&
    /Unterlagen|auf folgender Grundlage|ML?\.A\.304/i.test(lead.text) &&
    source.test(text)
  )
    return true
  if (/engineering activities are contracted to (?:the )?TC Holder/i.test(text) && /Part[ -]21/i.test(text))
    return true
  if (!work.test(text)) return
  if (
    /Unterlagen|Daten nach/i.test(text) &&
    source.test(text) &&
    /freigegeben|genehmig|erstellt|auf Grundlage|als Grundlage|verwend|Akzeptanz|beauftragt|stammen|durchgeführt/i.test(
      text,
    )
  )
    return true
  if (
    /data (?:from|provided by) (?:the )?Part[ -]21|engineering documentation provided by (?:the )?Part[ -]21|repair data.{0,70}approved by|manufacturers?.{0,110}obtain repair data|approved data .{0,20}SRM for repairs|establish data for (?:the )?(?:minor |major )?modification/i.test(
      text,
    ) ||
    /Part[ -]21 (?:design )?organi[sz]ation.{0,100}develop|developed via.{0,55}Part[ -]21|repairs prepared by (?:a |the )?DO\b/i.test(
      text,
    )
  )
    return true
}

function management(text, sources, add) {
  if (
    /(?:Führung der (?:Aufrechterhaltung der )?|Aufgaben zur Aufrechterhaltung der )Lufttüchtigkeit/i.test(
      text,
    ) &&
    /untervergeb|Unterauftragnehmer|Untervergabe/i.test(text)
  ) {
    add("delegatedTasks", sources)
    if (/Qualitätssicherungssystem|innerbetriebliche[nr]? Prüfung/i.test(text))
      add("subcontractConditions", sources)
  } else if (
    /sub-?contractors? are used to perform continu(?:ed|ing) airworthiness tasks|tasks performed by the sub-?contractors may consist of|continu(?:ed|ing) airworthiness (?:management )?tasks (?:are|may be|shall be) (?:not )?sub-?contracted|CAMO-Aufgaben werden (?:nicht )?intern ausgeführt/i.test(
      text,
    )
  )
    add("delegatedTasks", sources)
}

// The caller limits these fields to the applicable national supplement.
function national(line, scope, add) {
  const { text, context } = line
  if (scope && /Instandhaltung|Lufttüchtigkeit|maintenance|airworthiness/i.test(context)) {
    const [category, ...rights] = text.split(" | ")
    if (
      /Flugzeug|Segelflug|Motorsegler|Luftsportgerät|Schleppgerät|Rettungsgerät|Flugmodell|Ballon|Hubschrauber|Drehflügler|Luftschiff|aeroplane|glider|helicopter|balloon/i.test(
        category,
      ) &&
      rights.some((r) => /^(?:x|ja|yes|✓|✔)$/i.test(r))
    )
      add("equipmentCategory", [scope, line], category)
  }
  if (
    /(?:\bARC\b|Freigabebescheinigung|Komponenten).{0,85}LBA[ -]Form(?:blatt)? (?:15[a-z]|1)\b/i.test(text) ||
    /\bCRS\b.{1,55}nationalen Formblatt|Verwendung des LBA-Formblatts 1 ist beschränkt/i.test(text)
  )
    add("certificateType", line)
  if (
    /nationale[nr]? (?:CAO-)?Genehmigung des (?:Luftfahrt-Bundesamtes|LBA)|\bLBA erteilt .{0,35}nationale .{0,12}Genehmigung/i.test(
      text,
    )
  )
    add("issuingAuthorityStatement", line)
  if (
    /Genehmigung(?:szertifikat)?\b/i.test(text) &&
    /widerrufen|widerruft/i.test(text) &&
    /\b(?:wenn|sollten|falls|sofern|bei)\b/i.test(text)
  )
    add("revocationConditions", line)
}

function coordination(line, sources, orders, add) {
  const { text, context } = line
  if (
    /koordinier|Koordination|coordinat/i.test(text) &&
    /\bplanmäßige[nr]? Instandhaltung|\bscheduled maintenance/i.test(text) &&
    /Lufttüchtigkeitsanweisung|\bLTA\b|airworthiness directives|component inspection|Inspektion von Komponenten/i.test(
      text,
    )
  )
    add("maintenanceCoordination", sources)
  if (
    /coordinat\w* (?:related )?decisions|Entscheidungen abstimmen/i.test(text) &&
    /\bmaintenance\b|Instandhaltung/i.test(text) &&
    /released|Freigabe|freigegeben/i.test(text)
  )
    add(
      "decisionCoordination",
      orders && /above listed/i.test(text) && orders.context === context ? [orders, line] : sources,
    )
}

export function maintenanceFacts(lines, add) {
  const preceding = new Map()
  let scope, orders, previous
  for (const line of lines) {
    const { text, section, context } = line
    if (previous !== section) {
      previous = section
      scope = undefined
      orders = undefined
      preceding.clear()
    }
    if (
      /:note\d+$/.test(line.id) ||
      /Entwurf\b|historisch|draft\b|obsolete|glossar|Änderungsverzeichnis|Querverweisliste/i.test(
        line.title,
      ) ||
      /\?|^(?:Beispiel|Entwurf|Draft|Example|historisch|vormals)\b/i.test(text)
    )
      continue
    const lead = context && preceding.get(context)
    const sources = lead ? [lead, line] : [line]
    preceding.set(text, line)
    if (/Arbeitsumfang.{0,50}umfasst|Umfang der Genehmigung erstreckt sich/i.test(text)) scope = line
    coordination(line, sources, orders, add)
    if (/\bscheduled maintenance.{0,110}work ?orders/i.test(text)) orders = line
    if (repairData(text, lead)) add("dataSource", sources)
    management(text, sources, add)
    national(line, scope, add)
  }
}
