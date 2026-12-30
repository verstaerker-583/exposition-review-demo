import { activeProcedure } from "./change-evidence.js"
import { consensus, evidenceTasks } from "./evidence-tasks.js"
import { quantity } from "./normalize.js"
export const SYSTEM_PROCEDURES = {
  describeManagementSystem: {
    title: "Managementsystem und Führung der Lufttüchtigkeit",
    version: 3,
    mode: "local",
    explanation:
      "Fristen der Erstmeldung sind nur bei passendem Beginn vergleichbar. Je nach Prüfgrundlage zählt die Kenntnis oder die Feststellung des Ereignisses.",
  },
  reviseManagementProcedures: {
    title: "Revisionsstand der Managementverfahren",
    version: 1,
    mode: "local",
    explanation:
      "Nur Kennung und Revisionsstand werden verglichen. Externe Fassungen und die inhaltliche Übereinstimmung bleiben ungeprüft.",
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
function reportingStatus(input, line, regulations) {
  const { text } = line
  if (
    /keine externen (?:Ereignis)?meldungen|kein Verfahren für externe Meldungen|never report occurrences to|no external (?:occurrence )?reporting/i.test(
      text,
    )
  )
    return "finding"
  const military = regulations.regime === "DEMAR"
  const authority = military ? /\bLufABw\b/i : /\b(?:LBA|ACG|zuständige[nr]? Behörde|competent authority)\b/i
  const event =
    /meld(?:et|en) (?:alle |relevante |meldepflichtige )*Ereignis|reports? (?:qualifying |mandatory )?(?:events|occurrences)|Erstmeldung (?:nach|an|für)|initial occurrence report/i
  if (!authority.test(text) || !event.test(text)) return
  if (/Ereignis[^.]*nicht an|(?:never|do(?:es)? not) report/i.test(text)) return "finding"
  const limits = input.normalized(line).amounts.filter((a) => a.dimension === "minute")
  if (!limits.length) return /Frist|deadline|Stunden|hours/i.test(text) ? "open" : "clear"
  const hours = regulations.requirements.compliance?.reportingHours
  if (limits.length !== 1 || !Number.isFinite(hours)) return "open"
  const [limit] = limits
  if (!/(?:binnen|innerhalb von|within|spätestens nach) $/i.test(text.slice(0, limit.index))) return "open"
  const start = military
    ? /^(?:ab|nach) (?:der )?Feststellung|^(?:of|after) detection/i
    : /^(?:ab|nach) (?:der )?Kenntnis|^(?:of|after) awareness/i
  if (!start.test(text.slice(limit.index + limit.raw.length).trim())) return "open"
  if (/außergewöhnlich|exceptional circumstances|Folgebericht|follow-up report/i.test(text)) return "open"
  return limit.value > quantity(String(hours), "Stunde").value ? "finding" : "clear"
}

function integrated(input, lines, regulations, tasks) {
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
  function assess(sources, terms) {
    if (!sources) return
    const checks = tasks.filter((t) => terms.includes(t.term))
    const gaps = checks.filter((t) => t.verdict !== "clear")
    const incomplete = checks.length && terms.some((term) => !checks.some((t) => t.term === term))
    return {
      status: gaps.length || incomplete ? "open" : "clear",
      sources: sources.concat(gaps.flatMap((t) => t.assessment.sources)),
    }
  }
  const systemChecks = assess(ms, [
    "processOwnership",
    "processChanges",
    "safetyReporting",
    "safetyPrinciples",
  ])
  const opsChecks = assess(ops, ["workScope", "airworthinessRecords", "contractProcedure", "ampList"])
  if (opsChecks) add(management, opsChecks.status, ...opsChecks.sources)
  if (systemChecks) add(processes, systemChecks.status, ...systemChecks.sources)
  const reports = lines
    .map((l) => ({ line: l, status: reportingStatus(input, l, regulations) }))
    .filter((r) => r.status)
  const status = consensus(reports)
  const sources = reports.map((r) => r.line)
  if (status === "finding") add(compliance, status, ...sources)
  else if (opsChecks && systemChecks && law)
    add(
      compliance,
      consensus([{ status }, opsChecks, systemChecks]),
      ...opsChecks.sources,
      ...systemChecks.sources,
      law,
      ...sources,
    )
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
    [...integrated(input, lines, regulations, tasks), ...revisions(lines)],
    [
      {
        rule: "describeManagementSystem",
        terms: systemTerms,
        applies: (r) => /Einhaltung von|Schlüsselprozesse|Management der Aufrechterhaltung/.test(r.text),
        messages: {
          clear: "Die Verfahren sind im Zusammenhang beschrieben.",
          finding: "Das Handbuch schließt das Verfahren aus oder überschreitet die maßgebliche Meldefrist.",
          open: "Die Angaben belegen das Verfahren nicht eindeutig.",
        },
      },
      {
        rule: "reviseManagementProcedures",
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
