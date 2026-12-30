// Alternate retrieval for civil CAME. The underlying method still decides the result.
export const CIVIL_SEARCH = {
  checkContractDuties: {
    title: "Vertrags-, Dokumentations- und Revisionspflichten",
    version: 5,
    mode: "model",
    base: "assessConditions",
    bilingual: true,
  },
  checkBilingualProcedures: {
    title: "Verfahren und Verzeichnisse auf Deutsch und Englisch",
    version: 6,
    mode: "model",
    base: "findRequiredContent",
    bilingual: true,
  },
  assessCivilRoles: {
    title: "Funktionszuordnung im englischsprachigen Handbuch",
    version: 3,
    mode: "model",
    base: "assessAuthority",
  },
  assessCivilProcedures: {
    title: "Verfahrensbedingungen im englischsprachigen Handbuch",
    version: 7,
    mode: "model",
    base: "assessConditions",
  },
  findCivilContent: {
    title: "Pflichtinhalte im englischen Handbuch",
    version: 7,
    mode: "model",
    base: "findRequiredContent",
  },
}

const roles = {
  Management: /\bPCA\b|(?:management|person|responsible|post.?holder).{0,35}continuing airworthiness/i,
  Compliance:
    /\b(?:QM|CM)\b|quality manager|compliance monitoring manager|monitor(?:ing)? (?:the continued )?compliance/i,
  Safety: /\b(?:SM|MSO)\b|safety manager|safety management functions/i,
  Extension: /extend(?:ing)? (?:an? |the )?ARCs?\b|\bARES\b|ARC extension/i,
}
const groups = [
  ...Object.entries(roles).map(([role, pattern]) => [
    ["Title", "Name", "Duties", "Chart"].map((facet) => "role" + facet + "Match" + role).join(" "),
    pattern,
  ]),
  ["extensionStaff", roles.Extension],
  ["reportingLines", /direct access|reports? (?:directly )?to|accountable to|reporting lines/i],
  [
    "manualApproval priorApproval priorPersonnelApproval",
    /prior approval|prior to incorporating|approval has been granted|changes listed above|changes must be recorded|scope of work|changes to personnel|staff that could affect/i,
  ],
  [
    "minorScope minorProcedure minorReporting minorNotification minorHandling",
    /minor amendments?|indirect amendments?|not requiring prior approval|not require prior approval|for notification|for information|revision is prepared/i,
  ],
  ["maintenanceProvider", /appropriately approved|maintenance organisation.{0,50}approval/i],
  ["recordFormat", /paper form|hardcopy|electronic(?:ally)? stored|computer database/i],
  [
    "reviewSupervisedCheck reviewProcedureApproval reviewFormalRecognition",
    /under (?:the )?supervision|formally accept|ARS.{0,50}(?:authori[sz]|approv)|acceptance by|authori[sz]ation.{0,55}review staff/i,
  ],
  [
    "reviewRetention",
    /review records|copy of (?:each |the )?(?:ARC|airworthiness review certificate)|recommendation.{0,60}(?:sent|record|retain)/i,
  ],
  [
    "staffNumbers staffPlanningMatch",
    /sufficient (?:appropriately )?qualified staff|manpower (?:plan|analysis|resources)|need (?:of|for) manpower/i,
  ],
  [
    "manualCurrency",
    /(?:revision|amendment|update).{0,55}(?:CAME|exposition)|regulatory changes|revised CAME/i,
  ],
  [
    "airworthinessRecords workRecords recordClosure",
    /continuing airworthiness records|maintenance records|record keeping system|transfer.{0,40}records|goes out of business/i,
  ],
  [
    "authorityAccess subcontractControl contractRisk",
    /subcontract.{0,90}(?:access|approval|safety|risk)|(?:access|approval|safety|risk).{0,90}subcontract/i,
  ],
  [
    "mandatoryCollection mandatoryEvaluation otherCollection otherEvaluation factors causes riskTreatment safetyDistribution safetyInformation reportingAccess investigationCooperation safetyReporting",
    /occurrence report|safety report|near miss|root cause|contributing factor|internal reporting|safety investigation/i,
  ],
  [
    "permitAircraft permitAdditionalCase permitRights permitProcedure flightConditions",
    /permits? to fly|flight conditions/i,
  ],
  [
    "indirectAmp indirectAmpScope indirectAmpAuthority ampOversight",
    /indirect approval|indirectly approved|maintenance programme approval/i,
  ],
  [
    "maintenanceContract maintenanceTasks contractProcedure subcontractProcedure contractConformity",
    /maintenance contract|contracted maintenance|contract with (?:a |the )?maintenance|selection of contractors/i,
  ],
  [
    "managementProcedure",
    /airworthiness directive|accomplishment of ADs|applicable authorities.{0,15}homepages|aircraft maintenance programme/i,
  ],
  [
    "reviewProcedure",
    /documented review|physical survey|review of (?:the )?(?:maintenance|aircraft) records/i,
  ],
  ["reviewList", /list of (?:the )?(?:ARS|airworthiness review staff)|review authorisation reference/i],
  ["ampList", /list of (?:approved )?(?:maintenance programmes|AMPs)|holders of AMP/i],
  ["contractList", /list of (?:contracts|contracted maintenance)|maintenance contracts/i],
  [
    "compliance keyProcesses processChanges processDocumentation processOwnership",
    /audit programme|compliance monitoring programme|management of change|quality audit procedure|management system manual/i,
  ],
]
const signals = new Map(groups.flatMap(([ids, pattern]) => ids.split(" ").map((id) => [id, pattern])))
// Combine a procedure signal with a role in the very same passage.
export function civilParties(input, term, lines) {
  const pattern = signals.get(term)
  if (!pattern) return []
  const count = (line) => input.view.get(line.id).mentions.filter((m) => m.kind === "party").length
  return lines.filter((line) => pattern.test(line.text) && count(line)).sort((a, b) => count(b) - count(a))
}

export function civilProfiles(id, rule) {
  return Object.keys(CIVIL_SEARCH).filter((code) => {
    const profile = CIVIL_SEARCH[code]
    return profile.base === rule && (profile.bilingual ? Object.hasOwn(topics, id) : signals.has(id))
  })
}
export function civilSearch(term) {
  const pattern = signals.get(term)
  return ({ line }) => {
    if (term.startsWith("role") && line.title === "Organigramm") return pattern.test(line.text) ? 48 : 18
    if (primary[term]?.test(line.text)) return 48
    if (pattern.test(line.text)) return 32
    if (pattern.test(line.title) || pattern.test(line.context)) return 14
    return 0
  }
}

// Prefer an operational clause over a heading or a general introduction.
// Proof ranking is restricted to passages actually cited in the reply.
const primary = {
  managementProcedure:
    /\b(?:check|monitor|review)(?:s|ing)? (?:of |for )?(?:the )?(?:applicable )?(?:airworthiness directives?|ADs?)\b/i,
  roleTitleMatchManagement:
    /^(?:the )?PCA is the nominated post.?holder|nominated post.?holder.{1,60}\bPCA\b/i,
  roleTitleMatchCompliance:
    /^(?:the )?(?:quality manager|(?:CM|QM) [–-] (?:compliance monitoring|quality) manager)/i,
  roleDutiesMatchManagement: /PCA is (?:the nominated postholder, )?responsible/i,
  roleDutiesMatchCompliance: /monitor(?:ing)? (?:the continued )?compliance with/i,
  extensionStaff: /(?:persons|staff).{0,65}(?:authori[sz]ed|approved).{0,95}extend (?:an? )?ARCs?/i,
  manualApproval: /changes require prior approval|changes must be recorded.{0,80}for approval/i,
  priorApproval: /scope of work|additional aircraft types|change.{0,25}scope of approval/i,
  priorPersonnelApproval: /staff that could affect|changes to personnel|change.{0,20}nominated/i,
  minorScope:
    /minor amendments? to (?:the )?(?:exposition|CAME)|changes not listed|changes which have no impact/i,
  minorProcedure:
    /minor amendments? to (?:the )?(?:exposition|CAME)|revision is prepared|prepare.{0,60}for their review/i,
  minorHandling:
    /minor amendments? to (?:the )?(?:exposition|CAME)|revision is prepared|prepare.{0,60}for their review/i,
  minorReporting:
    /forwarded.{0,55}notification|(?:sends?|submits?) (?:the )?(?:revision|amendment).{0,45}for information/i,
  minorNotification:
    /forwarded.{0,55}notification|(?:sends?|submits?) (?:the )?(?:revision|amendment).{0,45}for information/i,
  maintenanceProvider:
    /appropriately approved|(?:expired|suspended|revoked|invalid|without) maintenance approval|(?:contractor|provider|workshop)s?.{0,55}maintenance approval|before.{0,30}order.{0,60}approval/i,
  recordFormat: /paper form|folders.{0,55}hardcopy|format of (?:the )?records/i,
  reviewProcedure: /(?:documented )?review of (?:the )?(?:aircraft|maintenance) records/i,
  reviewSupervisedCheck: /(?:completion of |conduct.{0,15})an? airworthiness review under/i,
  reviewFormalRecognition: /formally accepted/i,
  staffNumbers: /sufficient (?:appropriately )?qualified staff/i,
  reviewRetention: /copy of (?:each airworthiness review certificate|the ARC)/i,
}
export function civilFocus(term, sources) {
  const chart = term.startsWith("roleChartMatch")
  const pattern = chart ? signals.get(term) : primary[term]
  if (!pattern) return
  function score(p) {
    if (term === "managementProcedure" && pattern.test(p.text))
      return /airworthiness directive/i.test(p.title) ? 2 : 1
    if (term === "reviewProcedure" && pattern.test(p.text)) {
      if (/\|/.test(p.text)) return 0
      const first = p.text.split(/\.\s+/)[0]
      if (!pattern.test(first)) return 0
      return /physical survey/i.test(first) && /airworthiness review/i.test(first) ? 2 : 1
    }
    if (!term.startsWith("role")) return Number(pattern.test(p.text))
    if (chart !== (p.title === "Organigramm") || !pattern.test(p.text.split(" — ")[0])) return 0
    return chart && /CAMO|continuing airworthiness/i.test(p.context) ? 2 : 1
  }
  sources.sort((a, b) => score(b) - score(a))
  return sources.filter(score).map((p) => p.id)
}

// Keep the initial action, its recipient and its supporting steps distinct.
export const procedureQuestions = {
  reviewProcedure:
    "Suche den Beginn der eigenen Lufttüchtigkeitsprüfung. Wenn eine Stelle Aktenprüfung und physische Prüfung gemeinsam als Arbeitsschritte festlegt, nenne sie zuerst. Belege dann die Einzelheiten. ARS bezeichnet Prüfpersonal.",
  minorReporting:
    "Welche Stelle belegt die Übermittlung der Änderung an die Behörde? Nenne in evidenceIds zuerst die konkrete Übermittlung mit Gegenstand und Empfänger. Interne Prüfung, Verteilen oder Inkrafttreten allein belegen keine Mitteilung.",
  managementProcedure:
    "Belege einen Ablauf von der Ermittlung des Handlungsbedarfs bis zur Umsetzung und Kontrolle. Beginne bei der Ermittlung anwendbarer Lufttüchtigkeitsanweisungen, sofern beschrieben. Eine Liste von Pflichten genügt nicht.",
}

export const conditionQuestions = {
  maintenanceProvider:
    "Verlangt das Auswahlverfahren eine gültige Genehmigung für die übertragenen Arbeiten? Belege die Auswahlbedingung. Die fehlende eigene Genehmigung der CAMO belegt nur den Anlass der Vergabe.",
  priorApproval:
    "Nenne die konkrete Änderung des Genehmigungsumfangs, beispielsweise neue Luftfahrzeugmuster, und die Regel zur Umsetzung. Bei Listen beide IDs angeben. Meldung und vorherige Genehmigung unterscheiden.",
  minorNotification:
    "Belege Gegenstand und Adressat der Mitteilung über die Änderung. Wer übermittelt welche Unterlagen an welche Behörde? Zitiere die Übermittlung selbst. Eine interne Verteilung genügt nicht.",
  manualCurrency:
    "Welche Funktion veranlasst die Aktualisierung des CAME bei Änderungen der Organisation? Belege die Zuständigkeit und ihren Anlass. Ein Genehmigungsvermerk allein genügt nicht.",
  manualApproval:
    "Vergleiche die Pflicht zur Genehmigung einer CAME-Änderung und die Abgrenzung zum indirekten Verfahren. Belege nur ausdrücklich zugeordnete Aufgaben.",
  reviewSupervisedCheck:
    "Wer führt die beaufsichtigte Prüfung vor der ersten Berechtigung selbst durch? Aussagen über spätere Reaktivierung auslassen. ARS ist Prüfpersonal, ART ist Personal in Ausbildung.",
  staffNumbers:
    "Belege die Zusage ausreichenden Personals für den Arbeitsumfang. Redaktionelle Ausfüllhinweise sind keine Zusage. Keine Ableitung von Ist-Zahlen.",
}

// Rank the operative clause ahead of background and corroborating passages.
export const documentChanges =
  /(?:external|another) manual.{0,120}(?:change|revis|amend)|management documentation.{0,100}(?:change|revis|amend)/iu
const revisions =
  /amendments?.{0,85}(?:associated|other) manuals|regulatory changes into|aktualisiert.{0,30}(?:CAME|Handbuch)|Managementdokumentation|handbuchänderung/i
const contracts =
  /maintenance contract|contracted maintenance|Instandhaltungsvertrag|Instandhaltungsverträge|Vertragserfüllung|Vertragskontrolle|Auftragnehmer/i
const oversight =
  /review of all maintenance|contracted maintenance is monitored|vergleicht Auftrag|prüft.{0,40}Vertragserfüllung|Auftragskontrolle/i
const topics = {
  initialApproval: [
    /Erstausgabe|initial (?:approval|issue)|first issue/i,
    /Genehmigung|approval/i,
    "Muss die Behörde die Erstausgabe genehmigen? Die Prüfgrenze zum Anfordern eines Bescheids betrifft nur den Prüfer. Ein Antrag der Organisation ist kein Widerspruch.",
  ],
  recordFormat: [
    /PDF\/A|paper originals|paper form|hardcopy|Papierform/i,
    /PDF|database|Archiv|format of|records are kept/i,
    "Welches Format oder Medium ist für die Aufbewahrung festgelegt? Nenne die Stelle zum Speichermedium vor Angaben zum Akteninhalt.",
  ],
  manualCurrency: [
    /revisions of the CAME|regulatory changes into the Came as soon.{0,80}Other reasons|aktualisiert.{0,30}(?:CAME|Handbuch)|Handbuchänderung/i,
    /revision|amendment|regulatory changes|aktuell|Änderung|update/i,
    "Welche Pflicht hält das Handbuch bei Änderungen aktuell? Nenne die laufende Revisionsverantwortung zuerst, nicht die Verteilung einzelner Seiten.",
  ],
  workRecords: [
    /all work orders|all maintenance performed|alle.{0,10}Arbeitsdetails|sämtliche Arbeiten/i,
    /work report|work performed|maintenance record|Arbeitsbericht|Dokumentation|Aufzeichnung/i,
    "Belege zuerst den Umfang der dokumentierten Arbeiten. Unterscheide Arbeitsdetails und bloße Fristen. Berücksichtige ausgelagerte Aufbewahrung.",
  ],
  maintenanceContract: [
    /draft maintenance contract|written maintenance contract|schriftlich.{0,45}(?:Betreiber|Vertrag)/i,
    /agreement with|aircraft owner|operator agreement|Betreiber|Vertrag|maintenance contract/i,
    "Nenne zuerst die Regelung zum schriftlichen Vertrag. Prüfe getrennt die Absprache mit dem Betreiber. Die Zustimmung der Werft allein genügt nicht.",
  ],
  contractConformity: [
    oversight,
    /applicable regulations|compliance with|Wartung|Vertrag|contracted maintenance|Auftrag/i,
    "Wie wird die Einhaltung der Anforderungen bei vergebenen Tätigkeiten sichergestellt? Belege die Kontrolle und den Prüfmaßstab.",
  ],
  processChanges: [
    revisions,
    /revision|amendment|Änderung|aktualisier|manuals/i,
    "Welche Stelle erfasst auch Änderungen der zugehörigen Managementdokumentation? Nenne sie vor einzelnen Schritten des Verfahrens.",
  ],
  managementProcedure: [
    /check (?:of AD\b|airworthiness directives)|für jede Lufttüchtigkeitsanweisung|prüft.{0,30}Lufttüchtigkeitsanweisungen/i,
    /maintenance planning|airworthiness directive|Lufttüchtigkeit|Fristenplan|Instandhaltungsplanung|continuing airworthiness/i,
    "Belege konkrete Managementabläufe. Nenne vorrangig das Ermitteln anwendbarer Lufttüchtigkeitsanweisungen und danach die weitere Planung und Überwachung.",
  ],
  contractProcedure: [
    oversight,
    contracts,
    "Belege zuerst die Überwachung ausgeführter Arbeiten, dann die Auswahl des Betriebs. Keine Inhalte aus bloß referenzierten Verfahren ergänzen.",
  ],
  contractList: [
    /Instandhaltungsvertr(?:ag|äge)|maintenance organisations contracted|maintenance contracts|contract [A-Z]+[0-9]/i,
    contracts,
    "Welche Aufstellung identifiziert die abgeschlossenen Instandhaltungsverträge? Auch ein einziger Vertrag kann die Liste bilden.",
  ],
  ampList: [
    /genehmigtes? Instandhaltungsprogramm|approved (?:maintenance programmes?|programmes? listed)|\|\s*[A-Z0-9]{1,2}-[A-Z0-9]{3,5}\s*\|/i,
    /program|Flugzeug|owner.operator|as contracted|Vertrag|AMP register/i,
    "Welche Liste ordnet genehmigte Programme den Luftfahrzeugen zu? Tabellen mit AMP und Kennzeichen einschließlich der Listenüberschrift berücksichtigen. Unterscheide den Einzelvertrag über die Führung vom Gruppenvertrag.",
  ],
}

export const bilingualEvidence = {
  search(term) {
    const [direct, related] = topics[term]
    return ({ line }) =>
      direct.test(line.text) || (term === "processChanges" && documentChanges.test(line.text))
        ? 60
        : related.test(line.text)
          ? 36
          : direct.test(line.title) || related.test(line.title)
            ? 14
            : 0
  },
  focus(term, sources) {
    const [direct] = topics[term]
    const matches = (p) => direct.test(p.text)
    sources.sort((a, b) => Number(matches(b)) - Number(matches(a)))
    return sources.filter(matches).map((p) => p.id)
  },
  questions: Object.fromEntries(Object.entries(topics).map(([term, topic]) => [term, topic[2]])),
}
