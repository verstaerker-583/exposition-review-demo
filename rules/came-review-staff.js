import { consensus, evidenceTask } from "./evidence-tasks.js"
import { durations } from "./normalize.js"
import { passageIndex } from "./shared.js"
export const CAME_REVIEW_STAFF = {
  K11: {
    version: 4,
    mode: "local",
    aspect: "roles",
    name: "Erstberechtigung des Prüfpersonals",
    question:
      "Sind Qualifikation und Berechtigung vor der ersten eigenständigen Lufttüchtigkeitsprüfung vorausgesetzt?",
    explanation:
      "Wiedererlangung und Verlängerung belegen keine Erstberechtigung. Grund- und Zusatzzeiten getrennt prüfen. Aufsichtsperson und Personalakten bleiben ungeprüft.",
  },
}
const later =
  /\b(?:Wiedererlangung|Verlängerung|restor\w*|regain\w*|renew\w*|reactivat\w*|reinstat\w*|recency|recent experience|revalidation|reassessment|re-assessment|requalification|re-qualification|recurrent|revoke\w*|expired|lapsed)\b/i
const uncertain =
  /\b(?:Entwurf|früher|Ausnahme|nicht|kein\w*|draft|example|historical|previously|waived|waiver|omitted|obsolete|former|superseded|withdrawn|never|unless|except|not|optional|proposed)\b|\?/i
const incomplete = /\b(?:without|before|pending|failed|unsuccessful|no|incomplete)\b/i
const staff = /\b(?:airworthiness review staff|ARS)\b/i
const direct =
  /^(?:the )?(?:ARS|airworthiness review staff) (?:may|can|shall) (?:only )?(?:start|begin|perform|conduct|carry out) (?:independent )?airworthiness reviews (only (?:after|with)|without|before) (?:the )?(qualification under @ and (?:internal |written )?authori[sz]ation|(?:internal |written )?authori[sz]ation|qualification under @)\.$/i

const german =
  /^(?:Lufttüchtigkeitsprüfer(?:innen)?|Prüfer|ARS) dürfen (?:die erste eigenständige Lufttüchtigkeitsprüfung|eigenständige Lufttüchtigkeitsprüfungen) (nur nach|ohne) (Qualifikation nach @(?: und (?:schriftlicher|interner) Berechtigung)?|(?:schriftliche|interne) Berechtigung) (?:beginnen|durchführen)\.$/i

function qualification(line, prior, norm) {
  if (line.text.includes("@")) return
  const text = line.text.replace(norm, "@")
  const match = direct.exec(text) ?? german.exec(text)
  if (match) {
    if (/^(?:only|nur)/i.test(match[1])) return [/\b(?:and|und)\b/.test(match[2]) ? "clear" : "open"]
    return ["finding"]
  }
  const previous = prior.at(-1)
  if (
    previous &&
    /\bLufttüchtigkeitsprüfer(?:in)?\b/i.test(previous.text) &&
    /Nach zufriedenstellender Bewertung und förmlicher Anerkennung durch [^.]+ erteilt [^.]+ die schriftliche Berechtigung\b/i.test(
      text,
    )
  ) {
    const trained =
      /\bverlangt\b[^.]+Erfahrung in der Aufrechterhaltung der Lufttüchtigkeit[^.]+Instandhaltungsausbildung\b/i.test(
        text,
      )
    const supervised = /\bvollständige Prüfung(?: nach \d+(?:\.\d+)*)? unter Aufsicht/i.test(text)
    return [trained && supervised ? "clear" : "open", previous]
  }
}

function initial(line) {
  return !later.test([line.title, line.context, line.text].join(" ")) && !/:note\d+$/.test(line.id)
}

function assessment(line, prior) {
  const { text } = line
  if (/\bmay only be issued an authori[sz]ation\b/i.test(text)) {
    const start = prior.findLastIndex((p) => staff.test(p.text))
    const qualifications =
      start < 0
        ? []
        : prior
            .slice(start)
            .filter(
              (p) =>
                staff.test(p.text) ||
                /^(?:at least .+ experience in continuing airworthiness|(?:formal|appropriate) aeronautical maintenance training|these staff shall have acquired)/i.test(
                  p.text,
                ),
            )
    const accepted =
      !incomplete.test(text) &&
      /\bwhen formally accepted by .+ after satisfactory completion of an airworthiness review under supervision\b/i.test(
        text,
      )
    const linked =
      qualifications.some((p) => /shall have acquired/i.test(p.text)) &&
      qualifications.some((p) => /experience in continuing airworthiness/i.test(p.text))
    return [accepted && linked ? "clear" : "open", ...qualifications]
  }
  if (/\bARS may start carrying out airworthiness reviews\b/i.test(text)) {
    const approval =
      !incomplete.test(text) &&
      /^after approval of the (?:CAME|exposition) amendment in which the ARS is listed\b/i.test(text)
    const previous = prior.at(-1)
    if (
      approval &&
      previous &&
      !incomplete.test(previous.text) &&
      /^after (?:.{1,70} )?competence assessment\b.+\bacceptance by .+\bshall be requested\b.+\bARS\b.+\bfor approval\b/i.test(
        previous.text,
      )
    )
      return ["clear", previous]
    return ["open"]
  }
}

function experienceChecks(lines, requirement) {
  const checks = []
  for (const line of lines) {
    if (/:note\d+$/.test(line.id) || uncertain.test(line.title)) continue
    const text = line.text
    for (const period of durations(text)) {
      const after = text.slice(period.before.length + period.raw.length)
      if (
        !/^ (?:Erfahrung in der Aufrechterhaltung der Lufttüchtigkeit|(?:of )?(?:experience in continuing airworthiness|continuing airworthiness experience))\b/i.test(
          after,
        )
      )
        continue
      const extra = /(?:replaced by|zusätzlich|ersetzt durch)\s*$/i.test(period.before)
      if (!extra && !/(?:at least|mindestens)\s*$/i.test(period.before)) continue
      const years = extra ? requirement.additionalExperience : requirement.reviewExperience
      const ambiguous = period.conflict || !years || uncertain.test(text.split(/[.;]/)[0])
      const status = ambiguous ? "open" : period.months < years * 12 ? "finding" : "clear"
      checks.push({ section: line.section, status, sources: [line] })
    }
  }
  return checks
}

function decide(groups, norm, military) {
  const decisions = []
  for (const [section, group] of groups) {
    const prior = []
    for (const line of group) {
      if (!initial(line)) {
        if (!/:note\d+$/.test(line.id)) prior.length = 0
        continue
      }
      const result =
        qualification(line, prior, norm) ?? (!military && staff.test(line.text) && assessment(line, prior))
      if (result) {
        const [status, ...support] = result
        const ambiguous = [line, ...support].some((p) =>
          uncertain.test(
            [
              p.title,
              /^For Aircraft\b/i.test(p.context ?? "")
                ? p.context.replace(/, except [a-z]+$/i, "")
                : p.context,
              p.text,
            ].join(" "),
          ),
        )
        decisions.push({ section, status: ambiguous ? "open" : status, sources: [line, ...support] })
      }
      prior.push(line)
    }
  }
  return decisions
}

export function cameReviewStaff({ document, lines, index = passageIndex(lines) }, regulations) {
  const ref = regulations.requirements.reviewStaff?.text.match(
    /nach (CAMO\.A\.\d+) qualifiziertes und berechtigtes Prüfpersonal/i,
  )?.[1]
  if (!ref || regulations.subject !== "CAME") return []
  const military = regulations.regime === "DEMAR"
  const decisions = decide(index.bySection, military ? "DEMAR " + ref : ref, military)
  const relevant = lines.filter(
    (line) =>
      decisions.some((d) => d.section === line.section) ||
      /review authorisation|review staff|Lufttüchtigkeitsprüf|\bARS\b/i.test(line.title + " " + line.text),
  )
  const checks = experienceChecks(relevant, regulations.requirements.reviewStaff)
  const legacy =
    !military &&
    lines.some((l) => /\bM\.A\.707\b/.test(l.text)) &&
    !lines.some((l) => /\bCAMO\.A\.\d+/.test(l.text))
  const failure = !legacy && checks.find((d) => d.status === "finding")
  if (!decisions.length && !failure) return []
  const term = "reviewStaff",
    rule = "K11"
  const unclear = legacy || checks.some((d) => d.status === "open")
  const status = failure ? "finding" : unclear ? "open" : consensus(decisions)
  const reason =
    regulations.requirements[term].text +
    " " +
    {
      clear:
        "Qualifikationsanforderung und Berechtigungsverfahren sind für die Erstberechtigung beschrieben. Die Aufsichtsperson bleibt gesondert zu prüfen.",
      finding: failure
        ? "Die angegebene Mindesterfahrung unterschreitet die Vorgabe."
        : "Die eigenständige Prüfung ist ausdrücklich schon vor oder ohne Qualifikation oder Berechtigung zulässig.",
      open: legacy
        ? "Die Qualifikation nach M.A.707 belegt keine Erstberechtigung nach Teil-CAMO."
        : "Qualifikation und Erstberechtigung sind nicht gemeinsam eindeutig belegt.",
    }[status]
  const proof = failure ? [failure] : [...decisions, ...checks]
  const sources = [...new Set(proof.flatMap((d) => d.sources))]
  return [evidenceTask(document.id, term, { rule, status, reason, sources }, proof[0].section)]
}
