import { consensus, evidenceTasks } from "./evidence-tasks.js"

export const CAE_CONDITIONS = {
  checkArcForm: {
    title: "Formblatt für die ARC-Ausstellung",
    version: 2,
    mode: "local",
    explanation:
      "Die ARC-Ausstellung wird je nach Teil-M oder Teil-ML geprüft. Bei unklarer Zuordnung bleibt das Ergebnis offen. Musterformulare und Verlängerungen belegen keine Festlegung für die Ausstellung.",
  },
  verifyFunding: { title: "Finanzierungsbefugnis der Betriebsleitung", version: 1, mode: "local" },
}
const issuance =
  /^(?:Nach erfolgreicher Prüfung nach Teil-ML? stellt .{2,42} das ARC auf @ aus\.|.{2,42} verwendet nach zufriedenstellender Lufttüchtigkeitsprüfung gemäß Teil-ML? für das ARC @\.|Bei positivem Abschluss der Prüfung nach Teil-ML? ist das ARC auf @ auszustellen\.|After a satisfactory Part-ML? review, .{2,42} issues the ARC using @\.|.{2,42} uses @ for the ARC following a successful Part-ML? airworthiness review\.|After a successful Part-ML? review the ARC must be issued on @\.|Das ARC wird von der CAO auf einem @ (?:\([^)]+\) )?ausgestellt(?: und .+)?\.|Das ARC gemäß @ (?:\([^)]+\) )?wird wie folgt ausgestellt:)$/i
function form(text) {
  if (/@|\b(?:nicht|kein\w*|not|never|unless|if|wahlweise|oder|or|falls|sofern|statt|may)\b/i.test(text))
    return
  if (/\b(?:Behörde|LBA|authority|Empfehlung|recommendation)\b/i.test(text.split(/ ausgestellt und /i)[0]))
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

function part(text) {
  const m = /\b(?:(?:Teil|Part)[ -]M\b|M\.A\.901\b)/i.test(text)
  const ml = /\b(?:(?:Teil|Part)[ -]ML\b|ML\.A\.901\b)/i.test(text)
  return m && ml ? "unknown" : m ? "M" : ml ? "ML" : undefined
}

export function caeConditions({ document, lines }, regulations) {
  if (regulations.subject !== "CAE" || regulations.regime !== "EASA") return []
  const required = new Map([
    ["ML", arcForm(regulations)],
    [
      "M",
      /Teil-M EASA-Formblatt (\d+[a-z]?)\b/i.exec(regulations.requirements.arcForm?.text)?.[1]?.toLowerCase(),
    ],
  ])
  const sections = Map.groupBy(lines, (line) => line.section)
  const forms = []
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
    if (number) {
      // A reference to a recommendation does not define the regime of an issued ARC.
      const scope =
        part(line.text) ??
        part(line.title) ??
        part(
          sections
            .get(line.section)
            .filter((l) => !/Empfehlung|recommendation/i.test(l.text) && !/:note\d+$/.test(l.id))
            .map((l) => l.text)
            .join(" "),
        )
      const expected = required.get(scope)
      forms.push({
        scope,
        status: !expected ? "open" : number === expected ? "clear" : "finding",
        source: line,
      })
    }
    const status = finance(line)
    if (status) facts.push({ term: "managerAuthority", status, sources: [line] })
  }
  // Conflicts within one regime remain open. A clear violation in the other still counts.
  let deviation
  if (forms.length) {
    const groups = [...Map.groupBy(forms, (f) => f.scope).values()]
    const violations = groups.filter((group) => consensus(group) === "finding").flat()
    const status = violations.length ? "finding" : consensus(forms)
    const sources = violations.length ? violations : forms
    deviation = [...new Set(violations.map((f) => f.scope))]
      .map(
        (scope) =>
          `Bei Ausstellung durch die CAO nach Teil-${scope} ist EASA-Formblatt ${required.get(scope)} vorgeschrieben.`,
      )
      .join(" ")
    facts.push({ term: "arcForm", status, sources: sources.map((f) => f.source) })
  }
  return evidenceTasks(document, regulations, facts, [
    {
      rule: "checkArcForm",
      terms: ["arcForm"],
      applies: (req) => /Teil-ML?\b/.test(req.when),
      messages: {
        clear: "Die genannte Formnummer stimmt überein.",
        finding: deviation,
        open: "Die Zuordnung zum Regelwerk ist unklar oder die Formblattangaben widersprechen sich.",
      },
    },
    {
      rule: "verifyFunding",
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
