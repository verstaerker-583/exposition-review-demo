import { evidenceTasks } from "./evidence-tasks.js"

export const CAE_CONDITIONS = {
  K37: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    explanation:
      "Nur Ausstellung nach abgeschlossener Prüfung gemäß Teil-ML. Muster, Verlängerungen und mitgeführte Unterlagen genügen nicht.",
  },
  K38: {
    version: 1,
    mode: "local",
    aspect: "conditions",
    explanation:
      "Eine ausdrückliche Aufgabenübertragung zählt mit. Haushaltszahlen und tatsächliche Finanzierung sind ausgenommen.",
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
export function arcForm({ requirements }) {
  return /Teil-ML EASA-Formblatt (\d+[a-z]?)\b/i.exec(requirements.arcForm?.text)?.[1]?.toLowerCase()
}

export function caeConditions({ document, lines }, regulations) {
  if (regulations.subject !== "CAE" || regulations.regime !== "EASA") return []
  const required = arcForm(regulations)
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
      applies: (req) => req.when.includes("Teil-ML") && Boolean(required),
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
