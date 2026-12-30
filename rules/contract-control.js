import { procedureEvidence } from "./procedure-evidence.js"
import { obsoleteChart } from "./management.js"
import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const CONTRACT_CONTROL = {
  describeProgramControl: {
    title: "Instandhaltungsprogramme und Vertragskontrolle",
    version: 5,
    mode: "local",
    explanation:
      "Der Programmabgleich berücksichtigt Vertrag und Luftfahrzeug. Nur eine eindeutig zugeordnete Ausnahme nach ML.A.302(e) hebt die Listenpflicht für das Luftfahrzeug auf.",
  },
  monitorContractWork: {
    title: "Kontrolle vergebener Instandhaltung",
    version: 4,
    mode: "local",
    explanation: "Nur eindeutig verknüpfte Angaben zählen. Die Ausführung der Arbeiten bleibt ungeprüft.",
  },
}
export const contractTerms = {
  describeProgramControl: ["ampList", "contractList", "contractProcedure"],
  monitorContractWork: ["contractConformity", "contractRisk", "maintenanceTasks"],
}
const [amp, contract, procedure] = contractTerms.describeProgramControl
const [conformity, risk, tasks] = contractTerms.monitorContractWork
function mandate(line, mil) {
  const de =
    /Vertrag (\S+) nach (.+?) überträgt .*?die gesamte Führung der Lufttüchtigkeit von (\S+) an/.exec(
      line.text,
    )
  const en = /Contract (\S+) under (.+?) entrusts all continuing airworthiness management of (\S+) to/.exec(
    line.text,
  )
  const owner =
    /entrusts all continuing airworthiness management of ([^,]+), .+ under written contract (\S+) under (.+?)\./.exec(
      line.text,
    )
  const [, id, law, ac] = de ?? en ?? (owner ? [null, owner[2], line.text, owner[1]] : [])
  if (
    !id ||
    !(mil
      ? law.includes("DEMAR M.A.201(g)(2)")
      : !law.includes("DEMAR") && /ML?\.A\.201\b/.test(law) && !law.includes("(i)(3)"))
  )
    return
  return { line, id, ac }
}
function programException(active, { line, ac }) {
  const mentions = active.filter(({ text, section }) => {
    if (!/ML\.A\.302\s*\(e\)/i.test(text)) return false
    const registrations = text.match(/\b[A-Z0-9]{1,2}-[A-Z0-9]{3,5}\b/g)
    return registrations ? registrations.includes(ac) : section === line.section
  })
  if (!mentions.length) return
  const exempt = mentions.every(({ text }) => {
    const match =
      /^(?:Für (\S+) gilt (?:die Ausnahme nach )?ML\.A\.302\s*\(e\)|ML\.A\.302\s*\(e\) (?:gilt für|applies to) (\S+?))\.?$/i.exec(
        text,
      )
    return match && (match[1] ?? match[2]) === ac
  })
  if (exempt || !mentions.every(({ text }) => /nicht anwendbar|gilt nicht|does not apply/i.test(text)))
    return { exempt, mentions }
}

function programEntry(active, line, { ac, id }) {
  const de = /Einziges genehmigtes Instandhaltungsprogramm für (\S+) unter (\S+) ist (\S+) Ausgabe/.exec(
    line.text,
  )
  const en = /Only approved maintenance programme for (\S+) under ([^:]+): (\S+) revision/.exec(line.text)
  const data = de ?? en
  if (data && data[1] === ac && data[2] === id) return [line]
  const table = /^.+ \(([^)]+)\) \| (\S+) \| (\S+) \|/.exec(line.text)
  if (table && table[1] === id && table[3] === ac) {
    const approved = active.find(
      (l) =>
        l.section === line.section &&
        l.text.includes("approved " + table[2] + " revision") &&
        l.text.includes("under " + id + ".") &&
        l.text.split(/[\s.,;]+/).includes(ac),
    )
    if (approved) return [line, approved]
  }
}

function programs(active, mil, add) {
  const mandates = []
  const sources = []
  const gaps = []
  const missing = []
  const exemptions = []
  const unresolved = []
  for (const link of active.map((l) => mandate(l, mil)).filter(Boolean)) {
    const { line: source, ac } = link
    const exception = !mil && programException(active, link)
    if (exception?.exempt) {
      exemptions.push(source, ...exception.mentions)
      continue
    }
    if (!exception) mandates.push(link)
    const entries = active.flatMap((line) => programEntry(active, line, link) ?? [])
    const omission = active.find(
      (l) =>
        (source.section === l.section &&
          /führen keine Liste genehmigter Instandhaltungsprogramme|keep no list of approved maintenance programmes/i.test(
            l.text,
          )) ||
        (l.text.split(/[\s.,;]+/).includes(ac) &&
          /Programm .*nicht aufgeführt|programme .*not listed/i.test(l.text)),
    )
    if (exception && !entries.length) {
      unresolved.push(source, ...exception.mentions)
      if (omission) unresolved.push(omission)
    } else if (omission && !entries.length) missing.push(omission, source)
    else if (!entries.length) gaps.push(source)
    else {
      sources.push(...entries, source)
      if (omission) gaps.push(omission)
    }
  }
  if (missing.length) add(amp, missing, "finding")
  else if (sources.length || unresolved.length)
    add(
      amp,
      sources.concat(gaps, unresolved, exemptions),
      gaps.length || unresolved.length ? "open" : "clear",
    )
  return mandates
}
function award(line, law, verified) {
  const text = line.text
  const code = /mit Vertrag (\S+) an |under contract ([\w-]+)\./.exec(text)
  if (
    code &&
    text.includes(law) &&
    /Ohne eigene Instandhaltungsgenehmigung vergeben wir die Instandhaltung|Without maintenance approval we contract maintenance/.test(
      text,
    )
  )
    return code[1] ?? code[2]
  if (!verified.has(line)) return
  return /Instandhaltungsvertrag .+ ist (\S+) mit |administers written contract (\S+) with /
    .exec(text)
    ?.slice(1)
    .find(Boolean)
}
const checks = {
  [procedure]: [
    /vergleicht Auftrag und Freigabe und sperrt bei Abweichungen die Abnahme bis zur Nachprüfung|checks the release against the order and blocks acceptance pending verification of corrections|vergleicht Auftrag und .+ mit Arbeitsbericht, Freigabe.*sperrt .* Abschluss.*prüft die Korrektur|compares each completed work package and release.*blocks acceptance.*checks corrections/i,
    /verzichtet auf jede Kontrolle der vergebenen Arbeiten|waives all control of contracted work/i,
  ],
  [conformity]: [
    /prüft die Einhaltung der geltenden Anforderungen und Instandhaltungsdaten.*(?:fordert|verlangt).*Nacharbeit|verifies compliance with applicable requirements and requires correction before acceptance/i,
    /lässt Abweichungen der Vertragsarbeiten von geltenden Anforderungen ausdrücklich zu|accepts contracted work in violation of applicable requirements/i,
  ],
  [risk]: [
    /bewertet alle Flugsicherheitsgefahren der Aufträge im Managementsystem|assesses all safety hazards of contracted work in the management system/i,
    /schließt die Flugsicherheitsgefahren aller Aufträge aus dem Managementsystem aus|excludes all safety hazards of contracted work from the management system|bewertet (?:alle )?Flugsicherheitsgefahren der Aufträge im Managementsystem (?:ausdrücklich |grundsätzlich )?nicht|does not assess (?:all )?safety hazards of contracted work in the management system/i,
  ],
}
function contractMatches({ title, text }, id) {
  const references = (title + "\n" + text).matchAll(
    /\b(?:Instandhaltungsvertrag|[Vv]ertrag|[Cc]ontract|VERTRAG|CONTRACT) (?:Nr\. |No\. )?([A-Z0-9][\w/-]*|[a-z]+\d[\w/-]*)\b/g,
  )
  for (const [, ref] of references) if (ref !== id) return false
  return true
}
function linked(line, { source, id, law, req }, add) {
  const text = line.text
  if (!contractMatches(line, id)) return
  const sources = [line, source]
  if (
    text.includes("Einziger Instandhaltungsvertrag nach " + law + " ist " + id + " mit ") ||
    text.includes("Sole maintenance contract under " + law + ": " + id + " with ")
  )
    add(contract, sources)
  if (/führen keine Liste der Instandhaltungsverträge|keep no maintenance contract register/i.test(text))
    add(contract, sources, "finding")
  for (const [term, [yes, no]] of Object.entries(checks)) {
    if (no.test(text)) add(term, sources, "finding")
    else if (yes.test(text)) add(term, sources)
  }
  const refs = req?.text.match(/(?:DEMAR )?M\.A\.301\(b\), \(c\), \(f\) und \(g\)|ML\.A\.301/g)
  if (!refs?.some((ref) => text.replace(" and (g)", " und (g)").includes(ref))) return
  if (
    (text.includes(id + " weist der Werft alle planmäßigen und außerplanmäßigen Arbeiten") &&
      /Mängelbehebung, Anweisungen, Änderungen, Reparaturen/.test(text)) ||
    /contractor performs and releases all scheduled and unscheduled maintenance, AD tasks, component changes, repairs, inspections and defect correction/.test(
      text,
    ) ||
    text.includes("Vertrag " + id + " regelt die Aufgaben nach ") ||
    text.includes("Contract " + id + " specifies in detail the tasks under ")
  )
    add(tasks, sources)
  if (
    (text.includes("Vertrag " + id + " lässt die Aufgaben nach ") && text.includes("ausdrücklich offen")) ||
    text.includes("Contract " + id + " expressly leaves undefined the tasks under ")
  )
    add(tasks, sources, "finding")
}
function work(input, active, verified, regulations, add) {
  const req = regulations.requirements.maintenanceTasks
  const law = req?.when.match(/Vertragspflicht nach ((?:DEMAR M\.A\.201\(g\)\(3\)|CAMO\.A\.315\(c\)))/)?.[1]
  if (!law) return new Map()
  const awards = new Map()
  const coverage = new Map()
  for (const source of active) {
    const id = award(source, law, verified)
    if (!id) continue
    awards.set(id, source)
    const record = (term, sources, status = "clear") => {
      add(term, sources, status)
      if (status !== "clear") return
      if (!coverage.has(term)) coverage.set(term, new Set())
      coverage.get(term).add(id)
    }
    const sections = new Set([
      source.section,
      ...Array.from(input.view.get(source.id).references.values(), (r) => r.target),
    ])
    for (const line of active) {
      if (sections.has(line.section)) linked(line, { source, id, law, req }, record)
      if (
        line.text.endsWith("contract " + id + ".") &&
        line.text.includes(", ") &&
        source.text.includes("with " + line.text.split(", ")[0] + " in agreement")
      )
        record(contract, [line, source])
    }
  }
  for (const [term, ids] of coverage) {
    for (const [id, source] of awards) if (!ids.has(id)) add(term, [source], "open")
  }
  return awards
}
const contracts =
  /maintenance (?:contract|agreement)|contracted maintenance|contract for .*maintenance|Instandhaltungs(?:vertra|verträ|vereinbarung)/i
const programsTopic =
  /(?:maintenance |approved (?:replacement )?)program|\bAMPs?\b|(?:Wartungs|Instandhaltungs)programm/i
const contractTopic =
  /contract|agreement|maintenance program|work[ -]?package|\bAMPs?\b|Vertr[aä]g|Vereinbarung|Werft|Auftr[aä]g|programm|Vergabe/i
const listGap =
  /\b(?:omit\w*|not (?:be )?(?:list|includ|enter|shown|record|identif)\w*|unlisted|missing from|left (?:out|off)|absent from|exclud\w* from|yet to be (?:enter|list)\w*|fehlt|fehlen|ausgespart|nicht (?:in .*?auf|aufgeführt|enthalten|erfasst|benannt|gelistet|aufgenommen))\b/i
const exception = /CAMO\.A\.315\s*\(d\)|(?:one[ -]off|individual) (?:work orders?|WOs?)|Einzelarbeitsauftrag/i

// A dated management contract and a program for the same aircraft must be
// in the same row. The approval may follow from the referring list.
function tables(candidates, view, add) {
  const fleet = [],
    providers = []
  for (const { line } of candidates) {
    if (!line.context?.includes("|")) continue
    const headers = line.context.split(" | ")
    const cells = line.text.split(" | ")
    const field = (header) => cells[headers.findIndex((h) => header.test(h))]?.trim()
    if (
      /list of maintenance contracts/i.test(line.title) &&
      headers.some((h) => /^(?:facility|provider|organisation)$/i.test(h))
    ) {
      const covered =
        !!field(/^(?:facility|provider|organisation)$/i) &&
        headers.some((h, i) => /^(line|base)$/i.test(h) && /^(x|yes)$/i.test(cells[i]))
      providers.push({ line, covered })
    }
    if (
      !field(/(?:owner|operator).+\bM\.A\.201\b(?!\(i\))/i) ||
      !/\d/.test(field(/contract date/i) ?? "") ||
      !/[A-Z0-9]{1,2}-[A-Z0-9]{3,5}\b/.test(field(/(?:AC|aircraft) managed|registration/i) ?? "")
    )
      continue
    const entry = field(/maintenance program(?:me)?|^AMP$/i)
    fleet.push({ line, covered: /^AMP[-/ ]\w/i.test(entry ?? "") })
  }
  if (providers.length)
    add(
      contract,
      providers.map((p) => p.line),
      providers.every((p) => p.covered) ? "clear" : "open",
    )
  if (!fleet.length) return []
  const heading = candidates.find(
    ({ line }) =>
      /list of approved maintenance program/i.test(line.title) &&
      fleet.every(
        (p) =>
          p.line.section === line.section ||
          view.get(line.id).references.get(p.line.section)?.target === p.line.section,
      ),
  )
  if (heading)
    add(amp, [...fleet.map((p) => p.line), heading.line], fleet.every((p) => p.covered) ? "clear" : "open")
  return fleet
}

function listOmission(line, clause, mandates, fleet) {
  if (/ML\.A\.302\s*\(e\)|(?:tasks?|items?) (?:are )?not included in/i.test(clause)) return
  const program =
    programsTopic.test(line.context) ||
    (programsTopic.test(clause) &&
      /list|table|exposition|CAME|Verzeichnis|Handbuch|Aufstellung|under contract/i.test(clause))
  if (!program) return
  const registrations = clause.match(/\b[A-Z0-9]{1,2}-[A-Z0-9]{3,5}\b/g)
  const applies = (ac) => registrations?.includes(ac)
  const explicit = mandates.find((m) =>
    registrations ? applies(m.ac) : m.line.section === line.section || clause.includes(m.id),
  )
  const row = fleet.find((p) => !registrations || p.line.text.split(/[ |]/).some(applies))
  return explicit?.line ?? row?.line
}

function checkWorkClause(clause, direct, subcontract, assigned, fail) {
  if (
    /safety hazards?|safety risks?|Flugsicherheitsgefahren|Gefahren|Auftragsrisiken/i.test(clause) &&
    /exclud\w*|outside (?:the |our |\S+[’']s )?(?:safety|management|SMS)|ignor\w*|disregard\w*|except (?:when|where|for)|only the contractor|not (?:be )?(?:assess|consider|includ)\w*|außer Betracht|unberücksichtigt|nicht (?:bewertet|berücksichtigt|einbezogen)|nur Gefahren aus eigenen/i.test(
      clause,
    )
  )
    fail(risk)
  if (
    /compliance|comply|applicable requirements|geltende\w* Anforderungen|verbindliche\w* Vorgaben|regelwidrig|vorschriftswidrig/i.test(
      clause,
    ) &&
    /only the (?:sub)?contractor|solely|need not ensure|does not prevent .*accept|allein .*Werft|ausschließlich .*Werft|(?:darf|akzeptiert).*?(?:regelwidrig|vorschriftswidrig)/i.test(
      clause,
    )
  )
    fail(conformity)
  if (!direct || (subcontract && !/\bcontract(?:ed)?\b/i.test(clause))) return
  if (
    /\b(?:no|without|omit\w*|excluded from) (?:[\w’']+ ){0,3}(?:check|oversight|control|monitor|supervis)|keine (?:weitere )?(?:Kontrolle|Überwachung)|verzichtet auf .*?(?:Kontrolle|Überwachung)/i.test(
      clause,
    ) &&
    /work|contract|performance|Auftrag|Arbeit|Werft/i.test(clause)
  )
    fail(procedure)
  if (
    /(?:task|defect|rectification|repair|maintenance|airworthiness directive|Aufgaben|Mängel|Reparatur|Anweisung)/i.test(
      clause,
    ) &&
    /(?:need not|need never|does not) (?:be )?(?:state|specif|allocat|defin|assign)|(?:undefined|unspecified|unassigned)|leave\w* .* open|(?:bleibt|lässt).*offen|ungeregelt|ohne Festlegung/i.test(
      clause,
    ) &&
    (assigned || /contract|agreement|CAMO\.A\.315\(c\)/i.test(clause))
  )
    fail(tasks)
}

// A paragraph may address several obligations. Attach a restriction only to
// its own subject, keeping the decisive passage ahead of the contract context.
function restrictions(candidates, awards, mandates, fleet) {
  const provider = candidates.find(
    ({ line }) =>
      contracts.test(line.text) &&
      !exception.test(line.text) &&
      !/does not contract|no maintenance contract|without a contract/i.test(line.text) &&
      /contracted maintenance organi[sz]ations? for|each .*maintenance contract|contract (?:for|with) .*maintenance|CAMO\.A\.315\(c\)/i.test(
        line.text,
      ),
  )
  const findings = []
  for (const { line, via } of candidates) {
    const { text, context, title } = line
    const scope = [title, context, text].join(" ")
    const assigned = [...awards].find(([id]) => contractMatches(line, id))
    const source = awards.size ? assigned?.[1] : contractMatches(line) ? provider?.line : undefined
    const direct =
      source &&
      (source.section === line.section ||
        via === source ||
        contracts.test(scope) ||
        /\bcontractor|\bcontracted work|Auftrag|Werft|Vertragserfüllung/i.test(scope))
    const fail = (term, proof) =>
      findings.push({ term, status: "finding", sources: proof ? [line, proof] : [line] })
    for (const clause of text.split(/(?<=[.!?;])\s+(?=[A-ZÄÖÜ])/u)) {
      if (exception.test(clause)) continue
      const subcontract = /sub-?contract|Unterauftrag|Untervergabe/i.test(clause)
      if (listGap.test(clause)) {
        const program = listOmission(line, clause, mandates, fleet)
        if (program) fail(amp, program)
        else if (direct && !subcontract && omittedContract(clause)) fail(contract, source)
      }
      if (direct || subcontract)
        checkWorkClause(clause, direct, subcontract, assigned, (term) =>
          fail(term, subcontract ? undefined : source),
        )
    }
  }
  return findings
}

function omittedContract(clause) {
  return (
    /\b(?:contracts?|agreements?)\b|Vertr[aä]g|Vereinbarung/i.test(clause) &&
    /list|register|table|exposition|CAME|Verzeichnis|Aufstellung|Handbuch/i.test(clause) &&
    !/does not have a contract|without a contract|no contract in place|in lieu of a contract/i.test(clause) &&
    !programsTopic.test(clause)
  )
}

export function contractControl(input, regulations, prior) {
  const verified = new Set(
    prior
      .filter((t) => t.term === "maintenanceContract" && t.verdict === "clear")
      .map((t) => t.assessment.sources[0]),
  )
  const active = activeProcedure(input),
    facts = []
  const add = (term, sources, status = "clear") => facts.push({ term, status, sources })
  const mandates = programs(
    [
      ...active,
      ...input.lines.filter(
        (l) =>
          l.context?.includes("|") &&
          l.context.includes("AMP") &&
          !obsoleteChart(l.title) &&
          !input.view.superseded.procedures.has(l.section),
      ),
    ],
    regulations.regime === "DEMAR",
    add,
  )
  const awards = work(input, active, verified, regulations, add)
  const candidates = procedureEvidence(input, regulations, Object.values(contractTerms).flat(), contractTopic)
  const fleet = regulations.regime === "DEMAR" ? [] : tables(candidates, input.view, add)
  const findings = restrictions(candidates, awards, mandates, fleet)
  // Listing one provider or aircraft cannot make up for another missing entry.
  const omissions = new Set(findings.filter((f) => f.term === amp || f.term === contract).map((f) => f.term))
  const required = {
    ampList: /Genehmigte Instandhaltungsprogramme/,
    contractList: /Instandhaltungsverträge/,
    contractProcedure: /Kontrolle der an Auftragnehmer/,
    contractConformity: /Übereinstimmung der vergebenen/,
    contractRisk: /Flugsicherheitsgefahren/,
    maintenanceTasks: /eindeutig angegeben/,
  }
  return evidenceTasks(
    input.document,
    regulations,
    [...findings, ...facts.filter((f) => !omissions.has(f.term))],
    Object.entries(contractTerms).map(([rule, terms]) => ({
      rule,
      terms,
      applies: (r, t) => required[t].test(r.text),
      messages: {
        clear: "Die verknüpften Angaben belegen die Anforderung.",
        finding: "Die Verfahrensangabe schließt die Vorgabe ausdrücklich aus.",
        open: "Die Angaben belegen die Vorgabe nicht für alle erfassten Verträge eindeutig.",
      },
    })),
  )
}
