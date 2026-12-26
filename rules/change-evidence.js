import { obsoleteChart } from "./management.js"

export function activeProcedure({ lines, view }) {
  return lines.filter(
    (l) =>
      !view.superseded.procedures.has(l.section) &&
      !l.context &&
      !obsoleteChart(l.title) &&
      !/:note\d+$/.test(l.id),
  )
}
export function changeText(line, military) {
  if (line.text.includes("@")) return ""
  return line.text.replace(military ? /\bLufABw\b/g : /\b(?:LBA|ACG)\b/g, "@")
}
