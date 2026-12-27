import { hasInaccessibleContent } from "./shared.js"

export const RULES = {
  V06: {
    version: 1,
    name: "Änderungsverfahren des Handbuchs",
    mode: "local",
    question:
      "Sind für Änderungen des CAE ein Ablauf, eine zuständige Funktion und ein Genehmigungsweg beschrieben?",
    explanation:
      "CAO.A.025(a)(11). In A.5 wird nach einem zusammenhängenden Verfahren für das Handbuch gesucht. Nur in einer ausdrücklich vollständigen Kurzbeschreibung wird eine fehlende Zuständigkeit oder ein fehlender Genehmigungsweg gemeldet. Die rechtliche Zulässigkeit und die Vollständigkeit aller Änderungsarten bleiben ungeprüft.",
  },
}
// This local CAME check is distinct from the semantic CAE rule V06.
export const CAME_AMENDMENTS = {
  V11: {
    version: 2,
    aspect: "completeness",
    mode: "local",
    name: "Änderungsverfahren des CAME",
    question: "Wer bearbeitet die Änderung des CAME und wie wird die Genehmigung eingeholt?",
    explanation:
      "Nur eine vollständig abgegrenzte Kurzbeschreibung erlaubt einen Lückenbefund. Die rechtliche Zulässigkeit des Genehmigungswegs bleibt ungeprüft.",
  },
}

const uncertain =
  /\b(?:entwurf|beispiel|muster|bisher|früher|vormals|künftig|geplant|aufgehoben|nicht|kein\p{L}*|draft|example|previously|withdrawn|not(?! limited to\b)|never)\b|[?…]/iu
const submission =
  /^(?:Die (?:vollständige )?Neuausgabe|Die (?:geänderte )?(?:Ausgabe|Revision) des (?:Handbuchs|CAE)|Das geänderte (?:Handbuch|CAE)) (?:ist (?:beim|dem) (?:LBA|Luftfahrt-Bundesamt) (?:zur Genehmigung )?(?:einzureichen|vorzulegen)|wird (?:dem|beim) (?:LBA|Luftfahrt-Bundesamt) zur Genehmigung (?:vorgelegt|eingereicht))(?: und wird von diesem nach Genehmigung mit einem Prüfvermerk versehen)?\.$/i
const release =
  /^(?:Anschließend |Danach |Nach Genehmigung )?gibt (?:der (?:AM|Betriebsleiter|verantwortliche Betriebsleiter|Accountable Manager)|die Betriebsleitung) (?:das (?:Handbuch|CAE)|die (?:Revision|Neuausgabe)) (?:durch (?:seine|ihre) Unterschrift )?frei(?:, und es wird an den Verteiler(?: \([\d.]+\))? versandt)?\.$/i
const passive =
  /^(?:Anschließend |Danach )?wird (?:das (?:Handbuch|CAE)|die (?:Revision|Neuausgabe)) (?:durch Unterschrift )?freigegeben\.$/i
const revision =
  /^(?:Die (?:vollständige )?Neuausgabe|Die Revision|Die geänderte Ausgabe) des (?:Handbuchs|CAE) (?:erhält eine neue (?:Revisionsnummer|Ausgabenummer)|wird mit einem neuen (?:Datum|Ausgabedatum) versehen)\.$/i
const assigned =
  /^(?:Der (?:AM|Betriebsleiter|verantwortliche Betriebsleiter|Accountable Manager)|Die Betriebsleitung) (?:legt (?:das geänderte (?:CAE|Handbuch)|die Revision des (?:Handbuchs|CAE)) (?:dem LBA|der zuständigen Behörde) zur Genehmigung vor|reicht (?:das geänderte (?:Handbuch|CAE)|die Revision des (?:Handbuchs|CAE)) beim LBA zur Genehmigung ein)\.$/i
const distribution =
  /^(?:Anschließend|Danach|Nach Genehmigung) wird (?:die (?:neue Ausgabe|Revision)|das (?:Handbuch|CAE)) (?:an den Verteiler versandt|verteilt)\.$/i
const closed =
  /^vollständiges (?:Verfahren (?:zur Änderung des (?:CAE|Handbuchs)|für Handbuchänderungen)|Änderungsverfahren (?:des (?:CAE|Handbuchs)|für das (?:CAE|Handbuch)))$/i

// Interpret only a complete pair. Never assemble unrelated responsibilities and approvals.
function procedure(parts) {
  if (parts.length !== 2) return
  const [first, last] = parts
  const approved = submission.test(first) && /genehmigung/i.test(first)
  if (!/Handbuch|\bCAE\b/i.test(first + " " + last)) return
  if (assigned.test(first) && (distribution.test(last) || release.test(last))) return "clear"
  if (approved && release.test(last)) return "clear"
  if (approved && (passive.test(last) || distribution.test(last))) return "owner"
  if (revision.test(first) && release.test(last)) return /genehmigung/i.test(last) ? undefined : "route"
}

function checklist(blocks) {
  const index = blocks.findIndex((p) => /^Handbuchänderungen$/i.test(p.text))
  if (index < 0) return
  const item = blocks[index],
    next = blocks[index + 1]
  const intro = blocks
    .slice(0, index)
    .findLast((p) => /^Für die folgenden Änderungen muss die Checkliste .*benutzt werden:$/i.test(p.text))
  const approval = blocks
    .slice(0, index)
    .find((p) =>
      /Änderungen .*diesem Handbuch bedürfen der vorherigen Genehmigung durch die Genehmigungsbehörde:/i.test(
        p.text,
      ),
    )
  if (
    !intro ||
    !approval ||
    !next ||
    !item.location.includes(" · Punkt ") ||
    blocks.filter((p) => /^Handbuchänderungen$/i.test(p.text)).length !== 1 ||
    !/^Die Liste ist vom Betriebsleiter \(erstellt\).*\(geprüft\).*zu unterschreiben\. Die unterschriebene Checkliste ist mit der Änderung an das Luftfahrt-Bundesamt zu senden\.$/i.test(
      next.text,
    )
  )
    return
  const n = Number(item.id.split(":")[1])
  if (intro.id !== item.section + ":" + (n - 1) + ":1" || next.id !== item.section + ":" + (n + 1) + ":1")
    return
  return [item, intro, next, approval]
}

const fullProcedure =
  /^(?:complete|full) (?:(?:CAME|exposition) amendment procedure|procedure for (?:CAME|exposition) revisions)$/i
const responsible = "the (?:accountable manager|quality manager|compliance monitoring manager|PCA|QM|AM)"
const subject = "the (?:CAME revision|amended CAME|revised exposition|exposition amendment)"
const submissionRoute = "to the (?:(?:competent|aviation|national) authority|regulator) for approval"
const assignedRoute = new RegExp(
  "^" + responsible + " (?:submits|sends|forwards) " + subject + " " + submissionRoute + "[.]$",
  "i",
)
const unnamed = new RegExp(
  "^" + subject + " is (?:sent|submitted|forwarded) " + submissionRoute + "[.]$",
  "i",
)
const preparation = new RegExp("^" + responsible + " (?:prepares|updates|numbers) " + subject + "[.]$", "i")

function shortProcedure(scope, document, came) {
  if (!came) return
  if (!scope.length || scope.length > 2 || document.sections.length !== 1) return
  const [section] = document.sections
  if (
    !fullProcedure.test(section.title) ||
    section.children?.length ||
    section.references?.length ||
    !section.blocks?.every((b) => b.type === "paragraph" && !b.footnotes?.length) ||
    hasInaccessibleContent(document)
  )
    return
  const parts = scope.flatMap((p) => p.text.split(/(?<=\.)\s+/))
  if (
    parts.length !== 2 ||
    !/^The (?:revision|new issue|document) is (?:distributed(?: to all holders)?|circulated|entered in the change log)\.$/i.test(
      parts[1],
    )
  )
    return
  if (unnamed.test(parts[0])) return "Das vollständige Änderungsverfahren nennt keine zuständige Funktion."
  if (preparation.test(parts[0])) return "Das vollständige Änderungsverfahren enthält keinen Genehmigungsweg."
}

function cameProcedure(blocks) {
  for (const [i, p] of blocks.entries()) {
    if (assignedRoute.test(p.text.split(/(?<=\.)\s+/)[0])) return [p]
    if (
      /^The (?:QM|PCA|Compliance Monitoring Manager) is responsible for .*amendments and revisions of the CAME.*submission to .+ for approval\.$/i.test(
        p.text,
      )
    )
      return [p]
    if (
      /^Such amendments shall be prepared by the PCA/i.test(p.text) &&
      /CAME revision/i.test(p.text) &&
      /revision is sent to .+ for verification and approval/i.test(p.text)
    ) {
      const lead = blocks
        .slice(0, i)
        .find((l) => /PCA is responsible .*incorporate .*changes into the CAME/i.test(l.text))
      if (lead) return [p, lead]
    }
  }
}

function* caeProcedures(section, blocks) {
  for (const [i, p] of blocks.entries()) {
    const parts = p.text.split(/(?<=\.)\s+/)
    const sources = parts.length === 1 && blocks[i + 1] ? [p, blocks[i + 1]] : [p]
    if (
      sources.some(
        (l) => l.context || / · (?:Punkt|Zeile|Fußnote) /.test(l.location) || uncertain.test(l.text),
      )
    )
      continue
    if (sources.length === 2) {
      if (sources[1].id !== section + ":" + (Number(p.id.split(":")[1]) + 1) + ":1") continue
      parts.push(sources[1].text)
    }
    const kind = procedure(parts)
    if (kind) yield { kind, sources }
  }
}

function completeCae(sources, scope, document, roots, lines) {
  return (
    closed.test(sources[0].title) &&
    sources.length === scope.length &&
    !hasInaccessibleContent(document, { roots }) &&
    !lines.some(
      (l) =>
        !scope.includes(l) &&
        /handbuchänder|änderung.*(?:handbuch|CAE)|genehmig|freigabe|revision|neuausgabe|\bfrei\b|unterschrift/i.test(
          l.title + " " + l.text,
        ),
    )
  )
}

function approvedAmendment(basis, manual) {
  if (
    basis.subject === "CAME" &&
    basis.regime === "EASA" &&
    basis.requirements?.amendments?.requires.includes("approvalRoute")
  ) {
    const route = manual.find((t) => t.term === "manualApproval" && t.verdict === "clear")
    const update = manual.find((t) => t.term === "manualCurrency" && t.verdict === "clear")
    if (
      route &&
      update &&
      route.assessment.sources.some((l) => update.assessment.sources.includes(l)) &&
      route.assessment.sources.some((l) => /aktualisiert CAME|updates the CAME/i.test(l.text))
    )
      return route.assessment.sources
  }
}

function uncertainProcedure(blocks) {
  return (
    uncertain.test(blocks[0].title) ||
    blocks.some((p) => /^(?:Entwurf|Beispiel|Aufgehoben|Draft|Example|Withdrawn)\b/i.test(p.text))
  )
}

function procedureEvidence(blocks, came) {
  const evidence = came ? cameProcedure(blocks) : checklist(blocks)
  if (evidence && evidence.every((p) => !uncertain.test(p.text))) return evidence
}

export function amendmentTasks({ document, lines }, basis = {}, manual = []) {
  const came = basis.subject === "CAME"
  const roots = came ? ["0.5", "0.6"] : ["A.5"]
  const scope = lines.filter((p) => roots.some((r) => p.section === r || p.section.startsWith(r + ".")))
  const norm = came ? basis.regime + " CAMO.A.300(a)(11)(v)" : "CAO.A.025(a)(11)"
  function result(status, sources, reason) {
    const line = sources[0]
    const rule = came ? "V11" : "V06"
    return [
      {
        id: [document.id, rule, line.id, "amendments"].join("/"),
        rule,
        term: "amendments",
        section: line.section,
        verdict: status,
        assessment: { rule, status, sources, reason: norm + " · " + reason },
      },
    ]
  }
  const clear = (sources) =>
    result(
      "clear",
      sources,
      "Für Handbuchänderungen sind ein Verfahrensschritt, die zuständige Funktion und der Genehmigungsweg beschrieben.",
    )
  const active = approvedAmendment(basis, manual)
  if (active) return clear(active)
  if (!scope.length) return []
  const gap = shortProcedure(scope, document, came)
  if (gap) return result("finding", scope, gap)
  let partial
  for (const [section, blocks] of Map.groupBy(scope, (p) => p.section)) {
    if (uncertainProcedure(blocks)) continue
    const evidence = procedureEvidence(blocks, came)
    if (evidence) return clear(evidence)
    if (came) continue
    for (const { kind, sources } of caeProcedures(section, blocks)) {
      if (kind === "clear") return clear(sources)
      partial ??= sources
      if (completeCae(sources, scope, document, roots, lines)) {
        return result(
          "finding",
          sources,
          kind === "owner"
            ? "Das vollständige Änderungsverfahren nennt keine zuständige Funktion."
            : "Das vollständige Änderungsverfahren beschreibt die Revision und Freigabe ohne einen Genehmigungsweg.",
        )
      }
    }
  }
  return result(
    "open",
    partial ?? [scope.find((p) => /Handbuch|\bCA[M]?E\b|exposition/i.test(p.text)) ?? scope[0]],
    "Ablauf, Zuständigkeit und Genehmigungsweg für das Handbuch lassen sich nicht eindeutig zusammenführen.",
  )
}
