import { evidenceTasks } from "./evidence-tasks.js"
import { obsoleteChart } from "./management.js"

export const PERMIT_EXCEPTION = {
  K50: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Zusatzfall bei Fluggenehmigungen",
    question: "Stimmen Sitzvoraussetzung, Anwendungsbereich und Bedingungen des Zusatzfalls?",
    explanation:
      "Sitz der CAO separat prüfen. Im Zusatzfall Massengrenze, mögliche Betreiberalternative, beide Bedingungen nach M.A.902 und eigene Führung abgleichen.",
  },
}
export const exceptionTerms = ["permitAdditionalCase", "permitSeat"]
const [extra, seat] = exceptionTerms
function limits(req) {
  const kg = req?.text.match(/(?:über|übersteigt) ([\d ]+) kg/)?.[1]
  const clause = req?.when.match(/CA(?:M)?O\.A\.\d+\([a-z]\)/)?.[0]
  if (
    !kg ||
    !clause ||
    !req.text.includes("M.A.902(b)(1) und (2)") ||
    !/ausstellende CA(?:M)?O muss .*führen/.test(req.text)
  )
    return
  return {
    kg: Number(kg.replaceAll(" ", "")),
    clause,
    airline: req.text.match(/(\d{4}\/\d{4}).*Luftfahrtunternehmen.* oder/)?.[1],
  }
}
function extension(text, spec) {
  const kg = text.match(
    /(?:Zusatzfall bei|Additional case for) MTOM (?:über|von mehr als|above|exceeding) ([\d\s]+) kg/i,
  )
  if (!kg) return
  const link = text.match(
    /M\.A\.902\(b\)\(1\) (und|and|oder|or) \(2\) (sind erforderlich|sind entbehrlich|are mandatory|are optional)\./i,
  )
  const control = text.match(
    /(?:ausstellende|issuing) (CA(?:M)?O) (muss die Lufttüchtigkeit (?:nicht )?selbst führen|(?:must|need not) manage continuing airworthiness)\./i,
  )
  if (!control || !link || !spec.clause.startsWith(control[1])) return "open"
  if (
    Number(kg[1].replace(/\s/g, "")) !== spec.kg ||
    /oder| or |entbehrlich|optional/i.test(link[0]) ||
    /nicht|need not/i.test(control[0])
  )
    return "finding"
  if (!spec.airline) return /Luftfahrtunternehmen|air carrier/i.test(text) ? "open" : "clear"
  const join = text.match(
    /kg (und|oder|and|or) (?:bei Betrieb durch ein nach|for operation by an air carrier licensed under) (\d{4}\/\d{4})/i,
  )
  if (!join || join[2] !== spec.airline) return "open"
  return /und|and/i.test(join[1]) ? "finding" : "clear"
}
function office(text) {
  const location = text.match(
    /(?:Hauptgeschäftssitz(?: liegt)?|principal place of business(?: of the CAO)? is) (in einem Mitgliedstaat|außerhalb aller Mitgliedstaaten|in a Member State|outside all Member States)\./i,
  )
  if (location) return /außerhalb|outside/i.test(location[1]) ? "finding" : "clear"
}
export function permitException({ document, view, lines }, regulations) {
  const req = regulations.requirements
  const spec = limits(req[extra])
  if (!spec) return []
  const { denied, claims } = view.permitEvidence()
  const facts = []
  for (const l of lines) {
    if (l.context || obsoleteChart(l.title)) continue
    const claim = claims.find((c) => c.section === l.section && c.text.includes(spec.clause))
    if (!claim) continue
    for (const [term, status] of [
      [extra, extension(l.text, spec)],
      [seat, office(l.text)],
    ])
      if (status) facts.push({ term, status, sources: [l, claim] })
  }
  const excluded = denied.length && !claims.length
  if (denied.length)
    for (const term of exceptionTerms)
      facts.push({ term, status: excluded ? "clear" : "open", sources: [...denied, ...claims] })
  const tasks = evidenceTasks(document, regulations, facts, [
    {
      rule: "K50",
      terms: exceptionTerms,
      applies: (r, t) =>
        t === extra ||
        (r.when.includes(spec.clause) && r.text.includes("Hauptgeschäftssitz in einem Mitgliedstaat")),
      messages: {
        clear: "Die ausdrücklich genannte Voraussetzung entspricht der Vorschrift.",
        finding: "Die beschriebene Voraussetzung weicht von der Vorschrift ab.",
        open: "Die Voraussetzungen sind nicht eindeutig belegt.",
      },
    },
  ])
  if (excluded)
    for (const t of tasks)
      t.assessment.reason = "Nicht anwendbar · Keine eigene Ausstellung von Fluggenehmigungen."
  return tasks
}
