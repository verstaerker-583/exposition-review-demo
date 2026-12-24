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

function cameProcedure(blocks) {
  for (const [i, p] of blocks.entries()) {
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

export function amendmentTasks({ document, lines }, basis) {
  const came = basis?.subject === "CAME"
  const roots = came ? ["0.5", "0.6"] : ["A.5"]
  const scope = lines.filter((p) => roots.some((r) => p.section === r || p.section.startsWith(r + ".")))
  if (!scope.length) return []
  const norm = came ? basis.regime + " CAMO.A.300(a)(11)(v)" : "CAO.A.025(a)(11)"
  function result(status, sources, reason) {
    const line = sources[0]
    return [
      {
        id: [document.id, "V06", line.id, "amendments"].join("/"),
        rule: "V06",
        term: "amendments",
        section: line.section,
        verdict: status,
        assessment: { rule: "V06", status, sources, reason: norm + " · " + reason },
      },
    ]
  }
  const clear = (sources) =>
    result(
      "clear",
      sources,
      "Für Handbuchänderungen sind ein Verfahrensschritt, die zuständige Funktion und der Genehmigungsweg beschrieben.",
    )
  let partial
  for (const section of new Set(scope.map((p) => p.section))) {
    const blocks = scope.filter((p) => p.section === section)
    if (
      uncertain.test(blocks[0].title) ||
      blocks.some((p) => /^(?:Entwurf|Beispiel|Aufgehoben|Draft|Example|Withdrawn)\b/i.test(p.text))
    )
      continue
    const evidence = came ? cameProcedure(blocks) : checklist(blocks)
    if (evidence && evidence.every((p) => !uncertain.test(p.text))) return clear(evidence)
    if (came) continue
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
      if (!kind) continue
      if (kind === "clear") return clear(sources)
      partial ??= sources
      if (
        closed.test(p.title) &&
        sources.length === scope.length &&
        !hasInaccessibleContent(document, { roots }) &&
        !lines.some(
          (l) =>
            !scope.includes(l) &&
            /handbuchänder|änderung.*(?:handbuch|CAE)|genehmig|freigabe|revision|neuausgabe|\bfrei\b|unterschrift/i.test(
              l.title + " " + l.text,
            ),
        )
      ) {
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
