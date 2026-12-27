import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const CAME_SCOPE = {
  V38: {
    version: 1,
    mode: "local",
    aspect: "completeness",
    name: "Arbeitsumfang und Teil-T",
    question:
      "Ist die eigene Führung konkreten Luftfahrzeugmustern zugeordnet und ein anwendbares Teil-T-Verfahren beschrieben?",
    explanation:
      "Flottenverweise und ausdrückliche Eigenzuständigkeit auswerten. Teil-T nur bei belegtem Anwendungsbereich prüfen.",
  },
  K64: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Sitz für eigene Lufttüchtigkeitsprüfungen",
    question: "Liegt der Hauptgeschäftssitz für die beanspruchten Prüfrechte in einem Mitgliedstaat?",
    explanation:
      "Nur ausdrückliche Sitzangaben bei eigenen Rechten prüfen. Keine Anschrift ergänzen oder aus dem Kennzeichen ableiten.",
  },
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
  if (
    /Hauptgeschäftssitz .*außerhalb aller Mitgliedstaaten|principal place of business .*outside all Member States/i.test(
      text,
    )
  )
    return "finding"
  if (
    /Hauptgeschäftssitz(?: und einziger Standort)? in (?:einem Mitgliedstaat|Deutschland|Österreich)\b|principal place of business (?:is )?in (?:a Member State|Austria|Germany)\b/i.test(
      text,
    )
  )
    return "clear"
}
export function cameScope(input, regulations, scope) {
  const lines = activeProcedure(input),
    facts = [],
    military = regulations.regime === "DEMAR"
  if (scope.status === "evidence" && scope.proof)
    facts.push({ term: "workScope", status: "clear", sources: scope.evidence })
  const claims = lines.filter((l) =>
    /unsere Rechte nach CAMO\.A\.125\(e\)|our privileges under CAMO\.A\.125\(e\)|prüfen selbst nach \(e\)\(1\)|conduct its annual review ourselves/i.test(
      l.text,
    ),
  )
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
    const result = seat(l.text)
    if (result && claims.length) facts.push({ term: "reviewSeat", status: result, sources: [l, ...claims] })
  }
  if (excluded && active) for (const f of facts) if (f.term === "partTProcedures") f.status = "open"
  const tasks = evidenceTasks(input.document, regulations, facts, [
    {
      rule: "V38",
      terms: scopeTerms,
      applies: (r) => /Arbeitsumfang der Organisation|Einhaltung von Teil-T/.test(r.text),
      messages: {
        clear: "Die Verfahrensangaben belegen die Zuordnung.",
        finding: "Die vollständige Beschreibung schließt eine erforderliche Angabe aus.",
        open: "Die Geltung des Verfahrens ist unklar.",
      },
    },
    {
      rule: "K64",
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
        t.assessment.reason =
          "Nicht anwendbar · Es werden keine Luftfahrzeuge mit Drittstaateneintragung geführt."
  return tasks
}
