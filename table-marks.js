// Source positions are one-based, including the exceptions in mixed-case columns.
export function markText(value, uppercaseMarks, row, column) {
  if (!value) return "-"
  const upper = uppercaseMarks?.some(
    (entry) => entry === column || (entry.column === column && !entry.exceptRows.includes(row)),
  )
  return upper ? "X" : "x"
}
