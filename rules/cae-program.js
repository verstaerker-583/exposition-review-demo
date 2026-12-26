import { PROGRAM_APPROVAL, assessProgram, programTerms } from "./program-approval.js"
import { changes } from "./log-changes.js"
import { obsoleteChart } from "./management.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const caeProgramTerms = programTerms
export const CAE_PROGRAM = {
  V44: { ...PROGRAM_APPROVAL.V31, version: 1 },
  K68: { ...PROGRAM_APPROVAL.K49, version: 1 },
  K69: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Bordbuchsystem der CAO",
    question: "Folgen spätere Änderungen des Bordbuchsystems dem einschlägigen CAO-Verfahren?",
    explanation:
      "Nur eine ausdrücklich gewählte CAO-Klausel für spätere Änderungen vergleichen. Teil-ML und Erstgenehmigungen trennen.",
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
      ? "Nicht anwendbar · Der Arbeitsumfang ist auf Teil-ML beschränkt."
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
      ? [{ rule: "V44", terms: ["indirectAmp"], applies, messages }]
      : [
          { rule: "K68", terms: programTerms, applies, messages },
          { rule: "K69", terms: ["logChanges"], applies, messages },
        ],
  )
}
