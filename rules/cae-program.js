import { assessProgram, programTerms } from "./program-approval.js"
import { changes } from "./log-changes.js"
import { obsoleteChart } from "./management.js"
import { evidenceTasks, notApplicable } from "./evidence-tasks.js"
export const CAE_PROGRAM = {
  describeCaoApproval: { title: "Indirekte Programmgenehmigung durch die CAO", version: 1, mode: "local" },
  approveCaoProgram: { title: "Indirekte Programmgenehmigung der CAO", version: 2, mode: "local" },
  reviseCaoLog: {
    title: "Änderung des CAO-Bordbuchsystems",
    version: 1,
    mode: "local",
    explanation:
      "Die Erstgenehmigung ist ausgenommen. Ein eindeutig auf Teil-ML beschränkter Arbeitsumfang schließt den Vergleich aus.",
  },
}
const criteria = {
  indirectAmp: /Verfahren zur indirekten Genehmigung.*Änderungen im CAE/,
  indirectAmpAuthority: /Genehmigung durch die für die CAO zuständige Behörde/,
  indirectAmpScope: /eingeschränkten Vertrag nach M\.A\.201\(i\)\(3\)/,
  ampOversight: /Aufsicht des Eintragungsmitgliedstaats.*schriftlichen Vertrag nach M\.1\(3\)/,
  logChanges: /CAO\.A\.\d+\([a-z]\)/,
}
function programFacts(lines) {
  const claim = lines.find(
    (l) =>
      /indirekte (?:Genehmigung des IHP|AMP-Genehmigung)|indirect (?:AMP approval|approval of the maintenance programme)/i.test(
        l.text,
      ) &&
      /\bM\.A\.302\(c\)/.test(l.text) &&
      !/keine|not |DEMAR/.test(l.text),
  )
  if (!claim) return []
  return assessProgram(lines, false, true).map((f) => ({ ...f, sources: [...f.sources, claim] }))
}
export function caeProgram(input, regulations, procedure) {
  if (regulations.subject !== "CAE") return []
  const active = input.lines.filter(
    (l) =>
      !obsoleteChart(l.title) && !/:note\d+$/.test(l.id) && !/früher|stattdessen|Entwurf|draft/i.test(l.text),
  )
  const ml = active.find((l) =>
    /Arbeitsumfang (?:\([\w.]+\) umfasst nur Luftfahrzeuge, die unter Teil-ML fallen|(?:der Organisation )?beschränkt sich auf Luftfahrzeuge gemäß Teil-ML\b)/i.test(
      l.text,
    ),
  )
  const conflict = active.filter(
    (l) =>
      /\b(?:Teil-M|Part-M)\b|\bM\.A\.30[26]\b/.test(l.text) &&
      /Arbeitsumfang|Bordbuchsystem|indirekte|indirect |technical log/i.test(l.text),
  )
  const target = regulations.requirements.logChanges?.text.match(criteria.logChanges)?.[0]
  const facts = ml
    ? Object.keys(criteria).map((term) => ({
        term,
        status: conflict.length ? "open" : "clear",
        sources: [ml, ...conflict],
      }))
    : Object.values(Object.groupBy(active, (l) => l.section)).flatMap((group) => [
        ...programFacts(group),
        ...(target ? changes(group, false, target, true) : []),
      ])
  const messages = {
    clear: ml
      ? notApplicable("Der Arbeitsumfang ist auf Teil-ML beschränkt.")
      : "Das beschriebene Verfahren entspricht der Anforderung.",
    finding: "Das Verfahren widerspricht der Anforderung.",
    open: "Die Angaben zum Geltungsbereich oder Verfahren widersprechen sich.",
  }
  const applies = (r, t) => criteria[t].test(r.text)
  return evidenceTasks(
    input.document,
    regulations,
    facts,
    procedure
      ? [{ rule: "describeCaoApproval", terms: ["indirectAmp"], applies, messages }]
      : [
          { rule: "approveCaoProgram", terms: programTerms, applies, messages },
          { rule: "reviseCaoLog", terms: ["logChanges"], applies, messages },
        ],
  )
}
