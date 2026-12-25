import { appointments, dutyEvidence, organization } from "./management.js"
import { referencesIn } from "./missing-links.js"
import { changeNotice } from "./operating-limits.js"
import { arcDispatch, linkedRow } from "./arc-deadlines.js"

// Search cues only. Preserve the wording, including negations and competing statements.
const cues = {
  action:
    /\b(?:mitzuteilen|mitteilen|anzeigen|angezeigt|erhält|einzureichen|einreichen|genehmigt|freigegeben|ausgestellt|versendet|zusenden|zugesandt|senden|aufbewahrt|archiviert)\b/giu,
  condition: /\b(?:wenn|falls|sofern|soweit|außer|nur bei|für den Fall|nach|vor|ab dem Tag)\b/giu,
  document:
    /\b(?:ARC|CAE|EASA Form(?:blatt)?\s+\d+[a-z]?|Formblatt|Prüfbericht|Freigabebescheinigung|Aufzeichnungen)\b/giu,
  party:
    /\b(?:LBA|Luftfahrt-Bundesamt|CAO|Betriebsleiter|Leiter Instandhaltung|zuständige[nr]? Behörde|ARS)\b/giu,
}

export function createCaeView({ document, lines, sections, normalized }) {
  const numeric = sections.some((id) => /^\d+\.\d+/.test(id))
  let roles, chart, index
  class Passage {
    documentId = document.id
    #links
    #row
    #mentions
    constructor(source) {
      this.source = source
    }
    get references() {
      return (this.#links ??= referencesIn(this.source.text, numeric))
    }
    get arcRow() {
      return (this.#row ??= linkedRow(this.source, lines) ?? null)
    }
    get quantities() {
      return normalized(this.source)
    }
    get changeNotice() {
      return changeNotice(this.source)
    }
    get arcDispatch() {
      return arcDispatch(this.source, this.arcRow)
    }
    get mentions() {
      return (this.#mentions ??= Object.entries(cues)
        .flatMap(([kind, pattern]) =>
          Array.from(this.source.text.matchAll(pattern), (m) => ({ kind, raw: m[0], index: m.index })),
        )
        .sort((a, b) => a.index - b.index))
    }
  }
  function entries() {
    return (index ??= new Map(lines.map((line) => [line.id, new Passage(line)])))
  }
  return {
    documentId: document.id,
    get roles() {
      return (roles ??= appointments(lines).map((item) => ({
        ...item,
        duty: item.role && dutyEvidence(lines, item.role),
      })))
    },
    get chart() {
      return (chart ??= organization(document))
    },
    get(id) {
      return entries().get(id)
    },
    find(predicate, section) {
      return entries()
        .values()
        .filter(
          ({ source }) => !section || source.section === section || source.section.startsWith(section + "."),
        )
        .filter(predicate)
        .toArray()
    },
  }
}
