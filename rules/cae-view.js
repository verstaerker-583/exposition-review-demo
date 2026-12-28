import { manualFacts } from "./manual-facts.js"
import { passages } from "./shared.js"
import { caeScopeTasks } from "./cae-scope.js"
import { passageView, cues } from "./manual-view.js"
import { appointments, dutyEvidence, organization } from "./management.js"
import { referencesIn } from "./missing-links.js"
import { changeNotice } from "./operating-limits.js"
import { arcDispatch, linkedRow } from "./arc-deadlines.js"

function revisionSteps(sections, id) {
  for (const section of sections) {
    if (section.reviewStatus) continue
    if (section.role === "revisionHistory" && section.id === id) {
      const blocks = section.blocks.map((b) => (b.type === "list" ? b : { role: "excluded" }))
      return passages([{ id, title: section.title, blocks }])
    }
    if (!section.role && section.children) {
      const found = revisionSteps(section.children, id)
      if (found) return found
    }
  }
}
export function createCaeView(input, regulations) {
  const { document, lines } = input
  let roles, chart, components, scope
  return {
    ...passageView(input, {
      cues: Object.entries(cues),
      references: referencesIn,
      changeNotice,
      arcDispatch,
      linkedRow,
    }),
    facts: manualFacts(input, regulations),
    revisionSteps: (id) => revisionSteps(document.sections, id) ?? [],
    get scopeTasks() {
      return (scope ??= caeScopeTasks(input))
    },
    get roles() {
      return (roles ??= appointments(lines).map((item) => ({
        ...item,
        duty: item.role && dutyEvidence(lines, item.role),
      })))
    },
    get appointments() {
      return this.roles
    },
    get organization() {
      return (components ??= this.chart.components)
    },
    get chart() {
      return (chart ??= organization(input))
    },
  }
}
