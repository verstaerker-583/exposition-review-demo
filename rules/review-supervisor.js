export const REVIEW_SUPERVISOR = {
  K24: {
    version: 1,
    mode: "local",
    aspect: "roles",
    name: "Aufsicht bei der Erstprüfung",
    question:
      "Beaufsichtigt die Behörde oder bereits zugelassenes Prüfpersonal der Organisation die Erstprüfung?",
    explanation:
      "Die Wiedererlangung einer Berechtigung und allgemeine Schulungsaufsicht bleiben außer Betracht. Fehlt die Aufsichtsperson, bleibt ihre Eignung offen.",
  },
}
const later =
  /\b(?:Erneuerung|Wiedererlangung|Entwurf|Beispiel|Verlängerung|recency|restore|regain|renewal|example|draft|superseded|previously|requalification)\b/i
const initial =
  /^(?:Bei der (?:ersten Lufttüchtigkeitsprüfung|Prüfung zur Erstberechtigung|beaufsichtigten Lufttüchtigkeitsprüfung) führt (.+) die Aufsicht|The (?:initial airworthiness review|review for initial authorisation|candidate's first airworthiness review) is supervised by (.+))\.$/i
function actor(text, org, military) {
  if (
    /^(?:eine nicht zugelassene Person|ein Bewerber ohne Prüfberechtigung|ein externer Beobachter ohne Zulassung|an unauthorised observer|an applicant without review privileges|an unapproved trainee)$/i.test(
      text,
    )
  )
    return "finding"
  if (
    (military
      ? /^(?:das )?LufABw$/
      : /^(?:das LBA|LBA|ACG|the competent authority|die zuständige Behörde)$/i
    ).test(text)
  )
    return "clear"
  if (/^an approved member of our airworthiness review staff$/i.test(text)) return "clear"
  if (
    /^(?:ein bereits zugelassener ARS der|eine bereits zugelassene Lufttüchtigkeitsprüferin der|an already authorised reviewer of the) (?:CAO|CAMO)$/i.test(
      text,
    ) &&
    text.endsWith(" " + org)
  )
    return "clear"
  return "open"
}
function assess(line, lines, org, military) {
  const { text } = line
  const match = initial.exec(text)
  if (match) return [actor(match[1] ?? match[2], org, military)]
  if (org === "CAO") {
    if (
      /Prüfung unter Aufsicht der Behörde durchgeführt; das LBA kann diese Prüfung an ARS der CAO delegieren\./i.test(
        text,
      )
    )
      return ["clear"]
    const linked =
      /Voraussetzung für die Aufnahme als ARS in die CAO ist das Bestehen der Eignungsfeststellung .+ \(siehe Kapitel ([\w.]+)\)\. Diese Eignungsfeststellung kann durch einen vom PCA ausgewählten - in Kapitel ([\w.]+) gelisteten - ARS oder unter Aufsicht des LBA durchgeführt werden\./i.exec(
        text,
      )
    if (linked) {
      const practical = lines.find(
        (p) =>
          p.section === linked[1] &&
          /^Praktischer Teil in Form einer Begleitung des Kandidaten bei einer Prüfung der Lufttüchtigkeit/i.test(
            p.text,
          ),
      )
      const list = lines.find(
        (p) =>
          p.section === linked[2] &&
          /Liste des Personals zur Prüfung der Lufttüchtigkeit/i.test(p.title) &&
          /Prüfungen der Lufttüchtigkeit durchführen dürfen/i.test(p.text),
      )
      if (practical && list) return ["clear", practical, list]
      return ["open"]
    }
    return
  }
  const supervised =
    /selbst die vollständige Prüfung(?: nach [\d.]+)? unter Aufsicht des (LBA|LufABw) durch\./i.exec(text)
  if (supervised) return [actor(supervised[1], org, military)]
  if (military) return
  if (
    /^Satisfactory completion of an airworthiness review under the supervision of the competent authority, or under the supervision of another \w+ ARS as ART\./i.test(
      text,
    ) ||
    /Under the procedure approved by ACG the candidate performs a complete review under ACG supervision\./i.test(
      text,
    )
  )
    return ["clear"]
  if (
    /^Airworthiness review staff nominated by .+ after satisfactory completion of an airworthiness review under supervision \(assessment\)/i.test(
      text,
    )
  )
    return ["unspecified"]
}
export function reviewSupervisor({ document, lines }, regulations) {
  const term = "reviewSupervisor",
    rule = "K24",
    military = regulations?.regime === "DEMAR"
  const req = regulations?.requirements?.[term]
  if (
    regulations &&
    !(
      military
        ? /entweder das LufABw oder das zugelassene Personal/
        : /entweder die zuständige Behörde oder eine Person/
    ).test(req?.text)
  )
    return []
  const org = regulations?.subject === "CAME" ? "CAMO" : "CAO"
  const evidence = []
  for (const line of lines) {
    if (later.test(line.title) || /:note\d+$/.test(line.id) || !/(Aufsicht|supervis)/i.test(line.text))
      continue
    const result = assess(line, lines, org, military)
    if (result) evidence.push({ status: result[0], sources: [line, ...result.slice(1)] })
  }
  if (!evidence.length) return []
  const named = evidence.filter((e) => e.status !== "unspecified")
  const status = named.length && named.every((e) => e.status === named[0].status) ? named[0].status : "open"
  const sources = (named.length ? named : evidence).flatMap((e) => e.sources)
  const reason = {
    clear: "Die Behörde oder bereits zugelassenes Prüfpersonal der Organisation führt die Aufsicht.",
    finding: "Die Aufsicht ist ausdrücklich einer Person ohne Zulassung übertragen.",
    open: "Die Berechtigung der Aufsichtsperson ist nicht eindeutig belegt.",
  }[status]
  return [
    {
      id: [document.id, rule, term].join("/"),
      rule,
      term,
      verdict: status,
      section: sources[0].section,
      assessment: { rule, status, reason, sources },
    },
  ]
}
