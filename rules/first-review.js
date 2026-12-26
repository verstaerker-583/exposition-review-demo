import { reviewSupervisor } from "./review-supervisor.js"
import { evidenceTasks } from "./evidence-tasks.js"
export const FIRST_REVIEW = {
  K67: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Eigene Prüfung vor Erstberechtigung",
    question:
      "Führt die nominierte Person vor Erteilung der Erstberechtigung selbst eine Prüfung unter Aufsicht durch?",
    explanation:
      "Praktischen Teil und Reihenfolge mit der Aufsichtsregel verknüpfen. Behördliche Anerkennung und Verfahrensgenehmigung bleiben getrennt.",
  },
}
export function supervisedAttempt(sentence) {
  const attempt =
    /^(?:Die Bewerberin|Der (?:Bewerber|Antragsteller)|Die Kandidatin) muss vor der Erstberechtigung selbst eine Lufttüchtigkeitsprüfung (ohne|unter) Aufsicht erfolgreich abschließen$/i.exec(
      sentence,
    ) ??
    /^The (?:applicant|candidate|nominated reviewer) must successfully complete an airworthiness review (without|under) supervision before initial authorisation$/i.exec(
      sentence,
    )

  return attempt
}
export function firstReview(input, regulations) {
  const term = "reviewSupervisedCheck"
  if (regulations.subject !== "CAE" || !regulations.requirements[term]) return []
  const facts = [],
    add = (status, ...sources) => facts.push({ term, status, sources })
  const lines = input.lines.filter(
    (l) =>
      !/Wiedererlangung|Entwurf|früher|draft|renewal|example|historisch/i.test(l.title) &&
      !/:note\d+$/.test(l.id),
  )
  for (const l of lines) {
    const attempt = supervisedAttempt(l.text.replace(/\.$/, ""))
    if (attempt) add(/ohne|without/i.test(attempt[1]) ? "finding" : "clear", l)
    const sequence =
      /^Die CAO erteilt die Erstberechtigung (bereits vor|erst nach) der vom Kandidaten selbst unter Aufsicht durchgeführten Lufttüchtigkeitsprüfung\.$/i.exec(
        l.text,
      )
    if (sequence) add(/vor/.test(sequence[1]) ? "finding" : "clear", l)
  }
  const [supervisor] = reviewSupervisor({ ...input, lines }, regulations)
  if (supervisor?.verdict === "clear") {
    const sources = supervisor.assessment.sources
    const has = (re) => sources.some((l) => re.test(l.text))
    if (
      has(/Voraussetzung für die Aufnahme als ARS .*Bestehen der Eignungsfeststellung/) &&
      has(/Begleitung des Kandidaten .*Nachweis über zufriedenstellende Fähigkeiten/)
    )
      add("clear", ...sources)
    const nomination = sources.find((l) =>
      /die nominierte Person und das Luftfahrzeug.*dem LBA vorzustellen/.test(l.text),
    )
    const admission =
      nomination &&
      lines.find(
        (l) =>
          l.section === nomination.section &&
          /Nach Anerkennung durch das LBA wird der ARS in die Liste .*aufgenommen/.test(l.text),
      )
    if (admission) add("clear", nomination, admission)
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "K67",
      terms: [term],
      applies: (r) => /Vor der Erteilung .*selbst .*unter Aufsicht durchführen/.test(r.text),
      messages: {
        clear: "Die eigene beaufsichtigte Prüfung geht der Erstberechtigung voraus.",
        finding: "Die Erstberechtigung setzt keine vorherige beaufsichtigte Prüfung voraus.",
        open: "Die Voraussetzungen widersprechen sich.",
      },
    },
  ])
}
