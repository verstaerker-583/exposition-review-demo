import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks, excludeTask } from "./evidence-tasks.js"
export const PROGRAM_APPROVAL = {
  describeCamoApproval: { title: "Indirekte Programmgenehmigung durch die CAMO", version: 1, mode: "local" },
  approveCamoProgram: { title: "Indirekte Programmgenehmigung der CAMO", version: 2, mode: "local" },
}
export const programTerms = ["indirectAmpAuthority", "indirectAmpScope", "ampOversight"]
const procedure = "indirectAmp"
const scope =
  /indirekte (?:Genehmigung des IHP|AMP-Genehmigung)|indirect (?:AMP approval|approval of the maintenance programme)/i
const excludedML =
  /Teil-ML gilt.*entfallen Teil-M-Verfahren.*indirekte Programmgenehmigung|Part-ML excludes .*indirect AMP approval/i
const direct = /keine indirekte (?:IHP-)?Genehmigung.*DEMAR M\.A\.302\(c\)/i
function authority(lines, mil, cae) {
  const org = cae ? "CAO" : "CAMO"
  const de = mil
    ? "das LufABw"
    : "die (?:zuständige Behörde der " + org + "|für die " + org + " zuständige Behörde)"
  const en = mil ? "(?:the )?LufABw" : "the competent authority of the " + org
  const approval = new RegExp(
    "(?:Verfahren genehmigt " + de + "( nicht)?|procedure is (not )?approved by " + en + ")\\b([^.!?;]*)",
    "gi",
  )
  const internal = new RegExp(
    "Verfahrensgenehmigung erfolgt allein intern|Verfahren ist keine behördliche Genehmigung erforderlich|Only the " +
      org +
      " approves the procedure|procedure requires no authority approval",
    "i",
  )
  const facts = []
  for (const l of lines) {
    const add = (status) => facts.push({ term: "indirectAmpAuthority", status, sources: [l] })
    if (internal.test(l.text)) add("finding")
    for (const [, denied, not, rest] of l.text.matchAll(approval))
      add(rest.trim() ? "open" : denied || not ? "finding" : "clear")
  }
  return facts
}
const tests = {
  indirectAmpScope: [
    /nur bei Führung durch eine CAMO oder CAO|only for aircraft managed by a CAMO or CAO|(?:nur mit eingeschränktem Vertrag nach|only under a limited contract per) M\.A\.201\(i\)\(3\)/i,
    /(?:genügt|auch) ohne Führung oder (?:eingeschränkten )?Vertrag|(?:suffices|allowed even) without management or (?:limited )?contract/i,
  ],
  ampOversight: [
    /nur unter Aufsicht des Eintragungsmitgliedstaats|only under oversight of the Member State of registry|(?:nur nach schriftlicher Übertragung der Aufsicht nach|only after written transfer of oversight per) M\.1\(3\)/i,
    /mündliche Übertragung der Aufsicht genügt(?! nicht)|ohne Aufsicht oder Übertragung zulässig|verbal transfer of oversight suffices(?! only)|allowed without oversight or transfer/i,
  ],
}
function steps(lines, cae) {
  const absent = lines.find((l) =>
    (cae
      ? /Verfahren dafür ist nicht festgelegt|CAE regelt die indirekte Genehmigung nicht|No procedure has been established|CAE contains no such procedure/i
      : /Verfahren dafür ist nicht festgelegt|CAME regelt die indirekte Genehmigung nicht|No procedure has been established|CAME contains no such procedure/i
    ).test(l.text),
  )
  const prep = lines.find((l) =>
    /erstellt IHP und Änderungen|prepares the AMP and revisions|AE prepares the revision/i.test(l.text),
  )
  const check = lines.find((l) =>
    /prüft die Unterlagen|technical manager checks|check all changes of the revision/i.test(l.text),
  )
  const release = lines.find((l) =>
    /genehmigt sie schriftlich|approves them in writing|approve it indirectly/i.test(l.text),
  )
  const complete = prep && check && release
  if (!absent && !complete) return []
  return [
    {
      term: procedure,
      status: absent ? (complete ? "open" : "finding") : "clear",
      sources: [...new Set([absent, prep, check, release].filter(Boolean))],
    },
  ]
}
export function assessProgram(lines, mil, cae = false) {
  return [
    ...steps(lines, cae),
    ...authority(lines, mil, cae),
    ...Object.entries(tests).flatMap(([term, pair]) =>
      pair.flatMap((re, i) =>
        lines
          .filter((l) => re.test(l.text))
          .map((l) => ({ term, status: i ? "finding" : "clear", sources: [l] })),
      ),
    ),
  ]
}
function applicable(mil) {
  return {
    indirectAmp: /Verfahren zur indirekten Genehmigung.*Änderungen im CAME/,
    indirectAmpAuthority: mil
      ? /Genehmigung durch das LufABw/
      : /Genehmigung durch die für die CAMO zuständige Behörde/,
    indirectAmpScope: /eingeschränkten Vertrag nach M\.A\.201\(i\)\(3\)/,
    ampOversight: /Aufsicht des Eintragungsmitgliedstaats.*schriftlichen Vertrag nach M\.1\(3\)/,
  }
}
export function programApproval(input, regulations) {
  const mil = regulations.regime === "DEMAR",
    active = activeProcedure(input)
  const excluded = active.find((l) => (mil ? direct : excludedML).test(l.text))
  const own = active.find(
    (l) =>
      (mil ? /vom LufABw nach DEMAR M\.A\.302\(b\) genehmigt/i : /ML\.A\.302\b/i).test(l.text) &&
      /Instandhaltungsprogramm|approved programme/i.test(l.text),
  )
  const use = active.filter(
    (l) =>
      (scope.test(l.text) &&
        (mil || !l.text.includes("DEMAR M.A.302(c)")) &&
        l.text.includes(mil ? "DEMAR M.A.302(c)" : "M.A.302(c)") &&
        !direct.test(l.text)) ||
      (!mil && /AMP qualifies for indirect approval process/i.test(l.text)),
  )
  const groups = Map.groupBy(active, (l) => l.section)
  const facts =
    excluded && own
      ? [procedure, ...programTerms].map((term) => ({
          term,
          status: use.length ? "open" : "clear",
          sources: [excluded, own, ...use],
        }))
      : [...new Set(use.map((l) => l.section))].flatMap((k) =>
          assessProgram(groups.get(k), mil).map((f) => ({
            ...f,
            sources: [...f.sources, ...use.filter((l) => l.section === k)],
          })),
        )
  const criteria = applicable(mil)
  const messages = {
    clear: "Das Verfahren belegt die geforderte Angabe.",
    finding: "Die Verfahrensbeschreibung widerspricht der Anforderung ausdrücklich.",
    open: "Die Angaben zum Genehmigungsweg widersprechen einander.",
  }
  const applies = (r, t) => criteria[t].test(r.text)
  const tasks = evidenceTasks(input.document, regulations, facts, [
    { rule: "describeCamoApproval", terms: [procedure], applies, messages },
    { rule: "approveCamoProgram", terms: programTerms, applies, messages },
  ])
  if (excluded && own && !use.length)
    for (const t of tasks)
      excludeTask(
        t,
        mil
          ? "Das LufABw genehmigt Programm und Änderungen direkt."
          : "Die Genehmigung richtet sich ausschließlich nach Teil-ML.",
      )
  return tasks
}
