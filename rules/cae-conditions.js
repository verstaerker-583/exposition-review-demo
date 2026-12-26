import { evidenceTasks } from "./evidence-tasks.js"

export const CAE_CONDITIONS = {
  K37: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "ARC-Formblatt",
    question: "Ist für die Ausstellung nach Teil-ML das vorgeschriebene Formblatt vorgesehen?",
    explanation:
      "Nur die Ausstellung nach abgeschlossener Prüfung bewerten. Die Formnummer folgt der Prüffrage. Verweise auf Muster, Verlängerungen und mitgeführte Unterlagen reichen nicht.",
  },
  K38: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    name: "Finanzierungsbefugnis",
    question:
      "Darf die verantwortliche Betriebsleitung die Finanzierung aller Tätigkeiten nach Teil-CAO sicherstellen?",
    explanation:
      "Die ausdrückliche Befugnis oder Aufgabenübertragung prüfen. Haushaltszahlen und Nachweise tatsächlicher Finanzierung bleiben außer Betracht.",
  },
}
const issuance =
  /^(?:Nach erfolgreicher Prüfung nach Teil-ML stellt .{2,42} das ARC auf @ aus\.|.{2,42} verwendet nach zufriedenstellender Lufttüchtigkeitsprüfung gemäß Teil-ML für das ARC @\.|Bei positivem Abschluss der Prüfung nach Teil-ML ist das ARC auf @ auszustellen\.|After a satisfactory Part-ML review, .{2,42} issues the ARC using @\.|.{2,42} uses @ for the ARC following a successful Part-ML airworthiness review\.|After a successful Part-ML review the ARC must be issued on @\.|Das ARC wird von der CAO auf einem @ (?:\([^)]+\) )?ausgestellt(?: und .+)?\.|Das ARC gemäß @ (?:\([^)]+\) )?wird wie folgt ausgestellt:)$/i
function form(text) {
  if (/@|\b(?:nicht|kein\w*|not|never|unless|if|wahlweise|oder|or|falls|sofern|statt|may)\b/i.test(text))
    return
  const forms = [...text.matchAll(/\bEASA[ -](?:Formblatt|Formular|Form) (\d+[a-z]?)\b/gi)]
  if (forms.length === 1 && issuance.test(text.replace(forms[0][0], "@"))) return forms[0][1].toLowerCase()
}
function finance({ text, context }) {
  if (
    /^Aufgaben des AM:/i.test(context) &&
    /^Sicherstellung, dass alle Tätigkeiten .+ finanziert und in Übereinstimmung mit .+Teil-CAO ausgeführt werden können\.$/i.test(
      text,
    ) &&
    !/\bnicht\b/.test(text)
  )
    return "clear"
  const body =
    /^(?:Der verantwortliche Betriebsleiter|Die verantwortliche Betriebsleiterin|Der AM|Der Accountable Manager|The accountable manager|The AM) (.+)$/i.exec(
      text,
    )?.[1]
  if (!body) return
  if (
    /^leitet die Organisation und sorgt für deren ausreichende finanzielle Ausstattung,? so ?dass alle Aufgaben ohne finanziellen Druck und in Übereinstimmung mit .+Teil-CAO ausgeführt werden können\./i.test(
      body,
    )
  )
    return "clear"
  if (
    /^(?:ist (?:nicht )?befugt, die Finanzierung aller Tätigkeiten nach Teil-CAO sicherzustellen|kann die Finanzierung sämtlicher Teil-CAO-Aufgaben (?:nicht )?sicherstellen|hat (?:keine|die) Befugnis, alle Arbeiten nach Teil-CAO zu finanzieren|has (?:no|the) authority to ensure funding of all Part-CAO activities|can(?:not)? ensure that all Part-CAO work is financed|is (?:not )?authorised to fund all work under Part-CAO)\.$/i.test(
      body,
    )
  )
    return /\b(?:nicht|keine|no|cannot|not)\b/i.test(body) ? "finding" : "clear"
}
export function caeConditions({ document, lines }, regulations) {
  if (regulations.subject !== "CAE" || regulations.regime !== "EASA") return []
  const required =
    /^Nach zufriedenstellender Prüfung EASA-Formblatt (\d+[a-z]?) gemäß Anlage IV verwenden\.$/i
      .exec(regulations.requirements.arcForm?.text)?.[1]
      ?.toLowerCase()
  const facts = []
  for (const line of lines) {
    if (
      /\b(?:draft|entwurf|example|beispiel|historisch|obsolete|glossar|muster|superseded)\b/i.test(
        line.title,
      ) ||
      /:note\d+$/.test(line.id)
    )
      continue
    const number = form(line.text)
    if (number && required)
      facts.push({ term: "arcForm", status: number === required ? "clear" : "finding", sources: [line] })
    const status = finance(line)
    if (status) facts.push({ term: "managerAuthority", status, sources: [line] })
  }
  return evidenceTasks(document, regulations, facts, [
    {
      rule: "K37",
      terms: ["arcForm"],
      applies: (req) => /ARC-Formblatt .+nach Teil-ML\.$/.test(req.when),
      messages: {
        clear: "Die genannte Formnummer stimmt überein.",
        finding: "Das genannte Formblatt weicht von der vorgeschriebenen Nummer ab.",
        open: "Die genannten Formblätter widersprechen sich.",
      },
    },
    {
      rule: "K38",
      terms: ["managerAuthority"],
      applies: (req) =>
        req.text.startsWith(
          "Befugnis zur Sicherstellung der Finanzierung aller Tätigkeiten nach Teil-CAO abgleichen.",
        ) && req.when === "Aussage zu den Befugnissen des verantwortlichen Betriebsleiters.",
      messages: {
        clear: "Die Finanzierung sämtlicher Tätigkeiten ist der verantwortlichen Betriebsleitung zugeordnet.",
        finding: "Die Finanzierungsbefugnis wird ausdrücklich verneint.",
        open: "Die Aussagen zur Finanzierung widersprechen sich.",
      },
    },
  ])
}
