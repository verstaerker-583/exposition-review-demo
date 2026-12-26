import { hasInaccessibleContent } from "./shared.js"

export const RULES = {
  V05: {
    version: 1,
    name: "Verpflichtungserklärung",
    mode: "local",
    question: "Ist die dauerhafte Einhaltung von Teil-CAO und CAE erklärt und die Zeichnung erkennbar?",
    explanation:
      "CAO.A.025(a)(1). Geprüft werden ausdrückliche Verpflichtungen und textliche Zeichnungsvermerke in A.1. Name, Funktion oder Unterschriftsfeld allein lassen die Zeichnung offen. Echtheit und Bildinhalte bleiben ungeprüft.",
  },
}
const manager = /\b(?:verantwortlicher betriebsleiter|accountable manager)\b/i
const executive = /\b(?:chief executive officer|hauptgeschäftsführer)\b/i
const command = /\b(?:höchste militärische führungsperson|military commander)\b/i
const personName = /^\p{Lu}[\p{L}.’'-]+(?:[ -]\p{Lu}[\p{L}.’'-]+)+$/u
const isName = (text) =>
  personName.test(text) &&
  !/^(?:Max Mustermann|Vorname Nachname|First Last|Name Surname|Accountable Manager|Military Commander|Chief Executive Officer)$/i.test(
    text,
  )
const uncertain =
  /\b(?:entwurf|muster|beispiel|draft|sample|sofern|falls|nicht|kein|künftig|geplant|previously|unless|if|would|not|siehe|see)\b|\[field\]|…|\?+/i
const termLabels = {
  declaration: "Verpflichtung",
  signature: "Zeichnung des verantwortlichen Betriebsleiters",
  countersignature: "Gegenzeichnung der Leitung",
}

// A role and a printed name locate a signature block but cannot attest signing.
function signer(lines, role) {
  const roles = lines.filter((p) => role.test(p.text))
  if (roles.length !== 1) return
  const line = roles[0],
    i = lines.indexOf(line)
  const inline = line.text.match(
    /^(?:(gez\.|elektronisch signiert von|signed by)\s+)?(\S(?:.*?\S)?)\s+(?:[-–,]\s*)?(?:Verantwortlicher Betriebsleiter|Accountable Manager|Chief Executive Officer|Hauptgeschäftsführer|Military Commander|Höchste militärische Führungsperson)(?: der CAO| \(AM\))?$/i,
  )
  if (inline && isName(inline[2]))
    return {
      line,
      person: inline[2],
      signed: !!inline[1],
      support: /unterschrift/i.test(lines[i - 1]?.text) ? [lines[i - 1]] : [],
    }
  const prior = lines[i - 1]
  if (
    !prior ||
    !isName(prior.text) ||
    prior.section !== line.section ||
    !/^(?:Accountable Manager|Chief Executive Officer|Military Commander|Hauptgeschäftsführer|Verantwortlicher Betriebsleiter|Höchste militärische Führungsperson)$/i.test(
      line.text,
    )
  )
    return { line, support: [] }
  const block = lines.slice(Math.max(0, i - 3), i - 1).filter((p) => p.section === line.section)
  const signed = block.some((p) => /^Signed\s+\d{1,2}\.\d{1,2}\.\d{4}$/i.test(p.text))
  return { line, person: prior.text, signed, support: [...block, prior] }
}

function explicitCommitment(text, claim, body) {
  const explicit =
    /^(?:die (?:organisation|cao|betriebsleitung)|wir) (?:verpflichten uns|verpflichtet sich|versichern|versichert|erklärt|erklären|halten|hält)\b/i.test(
      text,
    ) ||
    /^Die Betriebsleitung der CAO versichert/i.test(text) ||
    /^(?:Es wird davon ausgegangen, dass die Genehmigung dieser Organisation auf der kontinuierlichen Einhaltung|It is understood that the approval of the organisation is based on the continuous compliance|We (?:undertake to |shall )?comply|Unsere Organisation hält)/i.test(
      text,
    )
  return (
    /erklärung|statement|commitment|verpflichtung/i.test(claim.title) &&
    !body.some((p) =>
      /entwurf|draft|beispiel|sample|erklärung.*(?:aufgehoben|widerrufen|zurückgezogen)|statement.*withdrawn/i.test(
        p.text,
      ),
    ) &&
    !uncertain.test(text + " " + claim.title) &&
    !/\.\s+\p{Lu}/u.test(text) &&
    !/\b(?:ausgenommen|außer|teilweise|gegebenenfalls|früher|ehemals|ausschließlich|bis zum|nur|except|only|until|but)\b/i.test(
      text,
    ) &&
    explicit &&
    !claim.context
  )
}

export function declarationTasks({ document, lines }, basis) {
  const came = basis?.subject === "CAME",
    military = came && basis.regime === "DEMAR"
  const root = came ? "0.1" : "A.1"
  const scope = lines.filter((p) => p.section === root || p.section.startsWith(root + "."))
  if (!scope.length) return []
  const reg = military ? /\bDEMAR[ -]CAMO\b/i : came ? /\bPart[ -]CAMO\b/i : /\bTeil[ -]CAO\b/i
  const manual = came ? /\b(?:CAME|this exposition|dieses Handbuch)\b/i : /\b(?:CAE|dieses Handbuchs?)\b/i
  const commitment =
    /\b(?:jederzeit|zu jedem zeitpunkt|stets|kontinuierlichen einhaltung|continuous compliance|at all times)\b/i
  const claims = scope.filter(
    (p) =>
      commitment.test(p.text) &&
      /einhalt|eingehalten|einhält|(?:halten|hält).* ein\b|compli|comply/i.test(p.text),
  )
  const claim = claims[0] ?? scope[0]
  const body = scope.filter((p) => p.section === claim.section)
  const tasks = []
  const norm = came ? basis.regime + " CAMO.A.300(a)(1)" : "CAO.A.025(a)(1)"
  function add(term, line, status, detail, support = []) {
    tasks.push({
      id: [document.id, "V05", line.id, term].join("/"),
      rule: "V05",
      term,
      section: line.section,
      verdict: status,
      assessment: {
        rule: "V05",
        status,
        reason: norm + " · " + termLabels[term] + " · " + detail,
        sources: [line, ...support],
      },
    })
  }
  const am = signer(body, manager)
  const readable = !hasInaccessibleContent(document, { roots: [root] })
  function declaration() {
    const text = claim.text.split(/(?<=\.)\s+(?=[A-Z][A-Za-z ]+ is entitled to (?:limit|suspend|revoke))/)[0]
    const context = body.filter((p) =>
      /^Dieses Handbuch .*beschreibt .*Verfahren.*Diese Verfahren sind vom Unterzeichner freigegeben/i.test(
        p.text,
      ),
    )
    const linked =
      !came &&
      context.length === 1 &&
      /in dieser Erklärung beschriebenen Verfahren der Organisation/i.test(text)
    const applicable = !came || (military ? /\bDEMAR[ -]M\b/i : /\bPart[ -]ML?\b/i).test(text)
    const safe = claims.length === 1 && explicitCommitment(text, claim, body)
    const complete = safe && applicable && reg.test(text) && (manual.test(text) || linked)
    const gap = safe && missingReference(text)
    add(
      "declaration",
      claim,
      complete ? "clear" : gap ? "finding" : "open",
      complete
        ? "Die Erklärung verbindet die fortlaufende Einhaltung der Vorschriften mit den Handbuchverfahren."
        : gap
          ? reg.test(text)
            ? "In der vollständigen Erklärung fehlt der Bezug zum CAE."
            : "In der vollständigen Erklärung fehlt der Bezug zu Teil-CAO."
          : "Die dauerhafte Bindung an Vorschriften und Handbuch ist nicht eindeutig belegt.",
      linked ? context : gap ? [scope[1]] : [],
    )
    return complete
  }

  function missingReference(text) {
    return (
      /^(?:vollständige (?:verpflichtungs)?erklärung|erklärung im wortlaut)\b/iu.test(claim.title) &&
      scope.length === 2 &&
      scope[0] === claim &&
      am?.person &&
      !scope[1].context &&
      !manual.test(scope[1].text) &&
      !reg.test(scope[1].text) &&
      !came &&
      !lines.some((p) => p.section !== root && commitment.test(p.text)) &&
      readable &&
      /^(?:Wir halten|Die (?:CAO|Organisation) hält|Unsere Organisation hält) (?:jederzeit|stets|zu jedem Zeitpunkt) (?:Teil[ -]CAO|(?:das |dieses )?CAE|dieses Handbuch) ein\.$/i.test(
        text,
      )
    )
  }

  function signature(term, who) {
    const absent =
      term === "signature" &&
      !came &&
      readable &&
      body[0] === claim &&
      body.length === 2 &&
      !body[1].context &&
      scope.length === 2 &&
      /^(?:Unterschrift (?:des )?(?:verantwortlichen Betriebsleiters|Accountable Managers)|Zeichnung des verantwortlichen Betriebsleiters)\s*[:–-]\s*(?:ausstehend|fehlt|nicht erfolgt|noch offen)\.?$/i.test(
        body[1].text,
      ) &&
      !lines.some((p) => p.section !== root && /signiert|unterschrift|gez\./i.test(p.text))
    const signed =
      who?.signed &&
      !body.some((p) => /nicht (?:unterschrieben|gezeichnet)|unsigned|zeichnung ausstehend/i.test(p.text))
    const status = absent ? "finding" : signed ? "clear" : "open"
    add(
      term,
      absent ? body[1] : (who?.line ?? claim),
      status,
      absent
        ? "Die Zeichnung ist ausdrücklich als ausstehend vermerkt."
        : signed
          ? "Zeichnungsvermerk und Funktion sind zugeordnet. Echtheit ungeprüft."
          : "Eine Zeichnung ist im Text nicht eindeutig nachgewiesen.",
      who ? [...who.support, claim].filter((p) => p !== who.line) : absent ? [claim] : [],
    )
  }
  function countersignature() {
    const head = signer(body, executive),
      leader = military ? signer(body, command) : undefined
    const other = head && leader ? undefined : (head ?? leader)
    if (am?.person && other?.person && am.person.toLowerCase() !== other.person.toLowerCase())
      signature("countersignature", other)
  }
  if (!declaration()) return tasks
  signature("signature", am)
  if (came) countersignature()
  return tasks
}
