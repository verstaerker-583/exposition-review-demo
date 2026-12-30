import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks, excludeTask } from "./evidence-tasks.js"
export const CAME_SCOPE = {
  listManagedTypes: {
    title: "Luftfahrzeugmuster in eigener Betreuung",
    version: 1,
    mode: "local",
    explanation:
      "Eine Flottenliste allein belegt keine eigene Zuständigkeit. Bei widersprüchlichen Angaben zur Geltung von Teil-T bleibt dieser Teil offen.",
  },
  verifyBusinessLocation: { title: "Hauptgeschäftssitz bei eigenen Prüfrechten", version: 2, mode: "local" },
}
export const scopeTerms = ["workScope", "partTProcedures"]
function activity(text) {
  if (
    /Vollständiger Arbeitsumfang unserer CAMO .*Führung der Lufttüchtigkeit|Entire scope of our CAMO .*continuing airworthiness management/i.test(
      text,
    )
  ) {
    if (/ohne Angabe der Luftfahrzeugmuster|without any aircraft types specified/i.test(text))
      return "finding"
    if (/(?:für das Muster|for aircraft type) [A-Z][\w-]+ [A-Z]*\d+[A-Z]*\./.test(text)) return "clear"
  }
  if (
    /Einziges Muster und Luftfahrzeug .*\b[A-Z][\w-]+ \d+[A-Z]* [A-Z]{1,2}-[A-Z]+,.*Wir führen die Lufttüchtigkeit nach (?:DEMAR )?CAMO\.A\.125\(d\)/.test(
      text,
    )
  )
    return "clear"
  if (
    /entrusts all continuing airworthiness management of [A-Z]{1,2}-[A-Z]+, .*\b[A-Z][\w-]+ \d+[A-Z]* .*We manage this aircraft and conduct its annual review ourselves/.test(
      text,
    )
  )
    return "clear"
}
function partT(text) {
  if (/Teil-T entfällt mangels Drittstaatenluftfahrzeug|No third-country aircraft are managed/i.test(text))
    return "excluded"
  if (!/Teil-T ist ausdrücklich anwendbar|Part-T explicitly applies/i.test(text)) return
  if (/kein Verfahren zur Einhaltung von Teil-T|no procedure for Part-T compliance/i.test(text))
    return "finding"
  if (
    /prüft .*Teil-T.*Prüfliste.*dokumentiert .*sperrt|verifies Part-T compliance .*checklist.*records .*blocks/i.test(
      text,
    )
  )
    return "clear"
  return "open"
}
function seat(text) {
  const place =
    /^(?:Für unsere Rechte nach CAMO\.A\.125\(e\) liegt der |(?:Die |Unsere )CAMO hat ihren |Wir haben unseren |Unser |Der )?Hauptgeschäftssitz(?: der CAMO| unserer CAMO)?(?: und einziger Standort)? (?:liegt |ist )?(.+)/i.exec(
      text,
    )?.[1] ??
    /^(?:For our privileges under CAMO\.A\.125\(e\) )?(?:our principal place of business|the principal place of business of (?:our|the) CAMO) (?:is )?(.+)/i.exec(
      text,
    )?.[1]
  if (!place) return
  if (/^(?:au(?:ß|ss)erhalb aller Mitgliedstaaten|outside all Member States)\b/i.test(place)) return "finding"
  if (/^in (?:einem Mitgliedstaat|Deutschland|Österreich|a Member State|Austria|Germany)\b/i.test(place))
    return "clear"
}
function reviewSeats(lines, facts) {
  const claims = lines.filter((l) =>
    /unsere Rechte nach CAMO\.A\.125\(e\)|our privileges under CAMO\.A\.125\(e\)|prüfen selbst nach \(e\)\(1\)|conduct its annual review ourselves/i.test(
      l.text,
    ),
  )
  if (!claims.length) return
  for (const line of lines) {
    for (const sentence of line.text.split(/(?<=[.!?;])\s+/)) {
      const status = seat(sentence)
      if (status) facts.push({ term: "reviewSeat", status, sources: [line, ...claims] })
    }
  }
}
export function cameScope(input, regulations, scope) {
  const lines = activeProcedure(input),
    facts = [],
    military = regulations.regime === "DEMAR"
  if (scope.status === "evidence" && scope.proof)
    facts.push({ term: "workScope", status: "clear", sources: scope.evidence })
  if (!military) reviewSeats(lines, facts)
  let excluded = false,
    active = false
  for (const l of lines) {
    const status = activity(l.text)
    if (status) facts.push({ term: "workScope", status, sources: [l] })
    if (military) continue
    const route = partT(l.text)
    if (route) {
      const off = route === "excluded"
      excluded ||= off
      active ||= !off
      facts.push({ term: "partTProcedures", status: off ? "clear" : route, sources: [l] })
    }
  }
  if (excluded && active) for (const f of facts) if (f.term === "partTProcedures") f.status = "open"
  const tasks = evidenceTasks(input.document, regulations, facts, [
    {
      rule: "listManagedTypes",
      terms: scopeTerms,
      applies: (r) => /Arbeitsumfang der Organisation|Einhaltung von Teil-T/.test(r.text),
      messages: {
        clear: "Die Verfahrensangaben belegen die Zuordnung.",
        finding: "Die vollständige Beschreibung schließt eine erforderliche Angabe aus.",
        open: "Die Geltung des Verfahrens ist unklar.",
      },
    },
    {
      rule: "verifyBusinessLocation",
      terms: ["reviewSeat"],
      applies: (r) => /CAMO\.A\.125\(e\).*Hauptgeschäftssitz in einem Mitgliedstaat/.test(r.text),
      messages: {
        clear: "Ein Sitz im Mitgliedstaat ist ausgewiesen.",
        finding: "Der Sitz liegt außerhalb der Mitgliedstaaten.",
        open: "Die Sitzangaben widersprechen sich.",
      },
    },
  ])
  if (excluded && !active)
    for (const t of tasks)
      if (t.term === "partTProcedures")
        excludeTask(t, "Es werden keine Luftfahrzeuge mit Drittstaateneintragung geführt.")
  return tasks
}
