import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const SYSTEM_PROCEDURES = {
  V41: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Übergreifende Verfahren",
    question:
      "Belegen die Einzelverfahren Managementsystem, Führung der Lufttüchtigkeit und Einhaltung der einschlägigen Teile?",
    explanation:
      "Zusammenhängende Prüfschritte über das Handbuch verfolgen. Einzelne Lücken bleiben beim jeweiligen Verfahren. Nur einen ausdrücklichen Gesamtausschluss beanstanden.",
  },
  K66: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Stand der Managementverfahren",
    question:
      "Verweist das CAME auf denselben vollständigen Satz von Managementverfahren wie die Dokumentenlenkung?",
    explanation: "Kennung und Revision beider Aussagen vergleichen. Keine externe Fassung voraussetzen.",
  },
}
export const systemTerms = ["managementProcedure", "keyProcesses", "compliance"]
const [management, processes, compliance] = systemTerms
const operational = [
  /controls the maintenance programme|prüft .*mindestens jährlich .*neuen Daten|reviews effectiveness annually/i,
  /tracks directives|Lufttüchtigkeitsanweisung.*Anwendbarkeit.*Termin|checks .*design holder updates.*verifies applicability/i,
  /schedules maintenance against hours, cycles and dates|plant nach der zuerst erreichten.*Stunden.*Zyklen|uses the earliest hours, cycles or calendar limit/i,
  /checks approved repair (?:and|or) modification data|Änderungen und Reparaturen .*zulässigen Daten/i,
  /records defects and blocks operation|Mängel .*Bordbuch.*Sicherheitskritische Mängel.*zu beheben|Defects enter .*Unsafe defects ground/i,
  /verifies releases and updates aircraft records|führt Bordbuch.*Komponentenblätter.*Freigaben|files all work details.*releases.*component history/i,
]
const system = [
  /assumes final safety accountability .*assigns duties|letzte Verantwortung für die Sicherheit|retain ultimate safety accountability/i,
  /safety policy protects reporting|Redliche Meldungen bleiben straffrei|protect good-faith reports/i,
  /record hazards.*assess .*assign controls and verify effectiveness|erfasst Gefahren.*bewertet Schwere und Wahrscheinlichkeit.*Maßnahmen.*Neubewertung|each hazard .*severity, likelihood.*checks effectiveness/i,
  /verifies competence before assignment.*records training|vor Einsatz und jährlich .*Arbeitsprobe.*dokumentiert Ergebnis/i,
  /Document control assigns owners, approves revisions and distributes current procedures|CAME-Änderungsverfahren gilt auch für die gesamte Managementdokumentation|CAME amendment procedure also covers all management documentation/i,
  /Independent monitoring audits all activities|prüft nach Jahresplan .*alle Funktionen.*berichten unabhängig|samples every function.*reports to/i,
  /reports findings to management for correction and verification|je Befund Abhilfe.*bestätigt die Wirksamkeit|contains findings.*independent closure/i,
]
function proof(lines, patterns) {
  const sources = patterns.map((pattern) =>
    lines.find(
      (l) =>
        pattern.test(l.text) &&
        !/(?:does not|never|nicht mehr) (?:check|prüf|review|verify|control|assess)/i.test(l.text),
    ),
  )
  if (sources.every(Boolean)) return [...new Set(sources)]
}
function applicability(lines, military) {
  const law = military
    ? /DEMAR CAMO(?:,| and| und) DEMAR M\b/
    : /Part-CAMO and Part-M(?:L)?\b|Teil-CAMO(?:,| und) Teil-M(?:L)?\b/
  return lines.find((l) => law.test(l.title + " " + l.text))
}
function integrated(lines, regulations, tasks) {
  const facts = []
  const law = applicability(lines, regulations.regime === "DEMAR")
  const ops = proof(lines, operational),
    ms = proof(lines, system)
  const add = (term, status, ...sources) => facts.push({ term, status, sources })
  for (const l of lines) {
    if (
      /no procedure for continuing airworthiness management|kein Verfahren zur Führung der Lufttüchtigkeit/i.test(
        l.text,
      )
    )
      add(management, "finding", l)
    if (
      /None of the key management processes is documented|Kein Schlüsselverfahren ist dokumentiert/i.test(
        l.text,
      )
    )
      add(processes, "finding", l)
    if (law && /No procedures for compliance with .* are documented/i.test(l.text))
      add(compliance, "finding", l)
  }
  const confirmed = (terms) =>
    terms.every((term) => tasks.some((t) => t.term === term && t.verdict === "clear"))
  const systemChecks = confirmed([
    "processOwnership",
    "processChanges",
    "safetyReporting",
    "safetyPrinciples",
  ])
  const opsChecks = confirmed(["workScope", "airworthinessRecords", "contractProcedure", "ampList"])
  const standalone = lines.every((l) => l.section === lines[0].section)
  if (ops && (opsChecks || standalone)) add(management, "clear", ...ops)
  if (ms && (systemChecks || standalone)) add(processes, "clear", ...ms)
  if (ops && ms && law && (standalone || (systemChecks && opsChecks)))
    add(compliance, "clear", ...ops, ...ms, law)
  return facts
}
function revisions(lines) {
  const official = [],
    used = []
  for (const l of lines) {
    const ref = l.text.match(
      /(?:complete set of key management procedures is controlled under|Freigegebener Gesamtstand der Managementverfahren:) ([\w-]+) (?:revision|Ausgabe) (\w+)\./i,
    )
    const came = l.text.match(
      /(?:CAME implements all key management procedures under|CAME übernimmt alle Managementverfahren nach) ([\w-]+) (?:revision|Ausgabe) (\w+)\./i,
    )
    if (ref) official.push({ l, id: ref[1], revision: ref[2] })
    if (came) used.push({ l, id: came[1], revision: came[2] })
  }
  if (official.length !== 1) return []
  const [record] = official
  return used.map((u) => ({
    term: "processDocumentation",
    status: u.id !== record.id ? "open" : u.revision === record.revision ? "clear" : "finding",
    sources: [u.l, record.l],
  }))
}
export function systemProcedures(input, regulations, tasks) {
  const lines = activeProcedure(input)
  return evidenceTasks(
    input.document,
    regulations,
    [...integrated(lines, regulations, tasks), ...revisions(lines)],
    [
      {
        rule: "V41",
        terms: systemTerms,
        applies: (r) => /Einhaltung von|Schlüsselprozesse|Management der Aufrechterhaltung/.test(r.text),
        messages: {
          clear: "Die Verfahren sind im Zusammenhang beschrieben.",
          finding: "Das Handbuch schließt den gesamten Verfahrensbereich ausdrücklich aus.",
          open: "Die Verfahrensbeschreibungen widersprechen sich.",
        },
      },
      {
        rule: "K66",
        terms: ["processDocumentation"],
        applies: (r) => r.text.includes("Dokumentation aller Schlüsselverfahren"),
        messages: {
          clear: "Kennung und Revision stimmen überein.",
          finding: "Das CAME verwendet einen abweichenden Revisionsstand.",
          open: "Die Zuordnung der Verfahren ist nicht eindeutig.",
        },
      },
    ],
  )
}
