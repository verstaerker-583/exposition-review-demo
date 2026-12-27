import { consensus, evidenceTask } from "./evidence-tasks.js"
import { supervisedAttempt } from "./first-review.js"
export const REVIEW_APPROVAL = {
  K23: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Beaufsichtigte Erstprüfung",
    question: "Sind Eigenleistung unter Aufsicht, Verfahrensgenehmigung und förmliche Anerkennung belegt?",
    explanation:
      "Voraussetzungen der Erstberechtigung getrennt prüfen. Aufsichtsperson und Wiedererlangung bleiben gesondert.",
  },
}
export const approvalTerms = ["reviewSupervisedCheck", "reviewFormalRecognition", "reviewProcedureApproval"]
const [check, recognition, procedure] = approvalTerms
const excluded =
  /\b(?:Entwurf|Beispiel|Wiedererlangung|Verlängerung|draft|example|recency|restore|renewal|obsolete|former|requalification)\b/i
function authority(text, military) {
  return text.replace(
    military ? /\bLufABw\b/g : /\b(?:ACG|LBA|Austro Control GmbH|the competent authority)\b/g,
    "@",
  )
}
function explicit(sentence, add) {
  const attempt = supervisedAttempt(sentence)
  if (attempt) add(check, /ohne|without/i.test(attempt[1]))
  if (
    /^Für die beaufsichtigte Prüfung gilt das vom @ (?:nicht )?genehmigte Verfahren im CAME$|^The supervised review follows the CAME procedure (?:rejected|approved) by @$/i.test(
      sentence,
    )
  )
    add(procedure, /nicht|rejected/i.test(sentence))
  if (
    /^Die (?:CAMO|Organisation|Leitung) erteilt nach erfolgreicher beaufsichtigter Prüfung die Berechtigung (?:ohne förmliche|erst nach förmlicher) Anerkennung durch das @$|^The (?:organisation|CAMO|manager) issues the authorisation after a successful supervised review (?:without|only after) formal acceptance by @$/i.test(
      sentence,
    )
  )
    add(recognition, /ohne|without/i.test(sentence))
}
function sequence(text, add) {
  const de =
    /(?:^|\. )Nach dem vom @ (nicht )?genehmigten Verfahren führt (?:die Bewerberin|der Bewerber) selbst die vollständige Prüfung(?: nach [\d.]+)? (unter|ohne) Aufsicht des @ durch\./i
  const en =
    /(?:^|\. )Under the procedure (approved|rejected) by @ the candidate performs a complete review (under|without) @ supervision\./i
  for (const pattern of [de, en]) {
    for (const match of text.matchAll(new RegExp(pattern, "gi"))) {
      add(procedure, /nicht|rejected/i.test(match[1]))
      const next = text.slice(match.index + match[0].length).trim()
      const decision =
        pattern === de
          ? /^Nach zufriedenstellender Bewertung (und förmlicher|ohne förmliche) Anerkennung durch das @ erteilt \p{L}+ die schriftliche Berechtigung(?: mit Muster und Grenzen(?: und führt die genehmigte Liste fort)?)?\./u.exec(
              next,
            )
          : /^Only after satisfactory assessment (and|without) formal acceptance by @ does \w+ issue the written authorisation\./i.exec(
              next,
            )
      if (!decision) continue
      add(check, /ohne|without/i.test(match[2]))
      add(recognition, /ohne|without/i.test(decision[1]))
    }
  }
}
function evidence(lines, military) {
  const facts = []
  let training, request
  for (const line of lines) {
    if (excluded.test(line.title) || line.text.includes("@") || /:note\d+$/.test(line.id)) continue
    const add = (term, bad = false) =>
      facts.push({ term, status: bad ? "finding" : "clear", sources: [line] })
    const text = authority(line.text, military)
    if (
      !military &&
      /^Satisfactory completion of an airworthiness review under the supervision of the competent authority, or under the supervision of another \w+ ARS as ART\./i.test(
        line.text,
      )
    )
      training = line
    if (line.context) continue
    for (const sentence of text.split(/\.\s+|\.$/)) if (!excluded.test(sentence)) explicit(sentence, add)
    sequence(text, add)
    if (military) continue
    if (
      /^Airworthiness review staff nominated by .+ may only be issued an authorisation by .+ when formally accepted by @ after satisfactory completion of an airworthiness review under supervision/i.test(
        text,
      ) &&
      !/\b(?:not|unless|except|never)\b/i.test(text)
    ) {
      add(check)
      add(recognition)
    }
    if (
      /^After .+ has performed a detailed competence assessment including the requirements in section .+ an acceptance by @ shall be requested by adding the ARS to the section .+ and sending it for approval/i.test(
        text,
      )
    )
      request = line
    if (
      request &&
      training &&
      request.section === line.section &&
      request.text.includes("section " + training.section + " ") &&
      /^After approval of the Came amendment in which the ARS is listed in the exposition, the ARS may start carrying out Airworthiness Reviews/i.test(
        text,
      )
    ) {
      facts.push(
        { term: check, status: "clear", sources: [training, request, line] },
        { term: recognition, status: "clear", sources: [request, training, line] },
      )
    }
  }
  return facts
}
export function reviewApproval({ document, lines }, regulations) {
  const military = regulations.regime === "DEMAR"
  const facts = evidence(lines, military)
  const tasks = []
  for (const term of approvalTerms) {
    const req = regulations.requirements[term]
    if (
      !req ||
      !(
        term === check
          ? /unter Aufsicht/
          : term === recognition
            ? /Anerkennung/
            : /genehmigten Verfahren|Genehmigung/
      ).test(req.text) ||
      (military && term === procedure && !req.text.includes("LufABw"))
    )
      continue
    const found = facts.filter((f) => f.term === term)
    if (!found.length) continue
    const sources = [...new Set(found.flatMap((f) => f.sources))]
    const status = consensus(found)
    const rule = "K23"
    const reason =
      req.text +
      " " +
      {
        clear: "Das Verfahren setzt dies voraus.",
        finding: "Das Verfahren schließt diese Voraussetzung ausdrücklich aus.",
        open: "Die Verfahrensangaben widersprechen sich.",
      }[status]
    tasks.push(evidenceTask(document.id, term, { rule, status, reason, sources }))
  }
  return tasks
}
