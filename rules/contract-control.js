import { obsoleteChart } from "./management.js"
import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const CONTRACT_CONTROL = {
  describeProgramControl: {
    title: "Instandhaltungsprogramme und Vertragskontrolle",
    version: 4,
    mode: "local",
    explanation:
      "Der Programmabgleich berücksichtigt Vertrag und Luftfahrzeug. Nur eine eindeutig zugeordnete Ausnahme nach ML.A.302(e) hebt die Listenpflicht für das Luftfahrzeug auf.",
  },
  monitorContractWork: {
    title: "Kontrolle vergebener Instandhaltung",
    version: 3,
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
  const ref = req?.text.match(/DEMAR M\.A\.301\(b\), \(c\), \(f\) und \(g\)|ML\.A\.301/)?.[0]
  if (!ref || !text.replace(" and (g)", " und (g)").includes(ref)) return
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
  if (!law) return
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
  programs(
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
  work(input, active, verified, regulations, add)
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
    facts,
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
