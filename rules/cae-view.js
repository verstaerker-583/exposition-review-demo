import { passageView, cues } from "./manual-view.js"
import { appointments, dutyEvidence, organization } from "./management.js"
import { referencesIn } from "./missing-links.js"
import { changeNotice } from "./operating-limits.js"
import { arcDispatch, linkedRow } from "./arc-deadlines.js"

export function createCaeView(input) {
  const { document, lines } = input
  let roles, chart, components
  return {
    ...passageView(input, {
      cues: Object.entries(cues),
      references: referencesIn,
      changeNotice,
      arcDispatch,
      linkedRow,
    }),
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
      return (chart ??= organization(document))
    },
  }
}
