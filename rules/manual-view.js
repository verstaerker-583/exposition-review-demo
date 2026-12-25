// Search cues only. Preserve the wording, including negations and competing statements.
export const cues = {
  action:
    /\b(?:mitzuteilen|mitteilen|anzeigen|angezeigt|erhält|einzureichen|einreichen|genehmigt|freigegeben|ausgestellt|versendet|zusenden|zugesandt|senden|aufbewahrt|archiviert)\b/giu,
  condition: /\b(?:wenn|falls|sofern|soweit|außer|nur bei|für den Fall|nach|vor|ab dem Tag)\b/giu,
  document:
    /\b(?:ARC|CAE|EASA Form(?:blatt)?\s+\d+[a-z]?|Formblatt|Prüfbericht|Freigabebescheinigung|Aufzeichnungen)\b/giu,
  party:
    /\b(?:LBA|Luftfahrt-Bundesamt|CAO|Betriebsleiter|Leiter Instandhaltung|zuständige[nr]? Behörde|ARS)\b/giu,
}

// One index per run. Rules and the read-only view share the original passage objects.
export function passageIndex(lines) {
  let byId, bySection
  return {
    get byId() {
      return (byId ??= new Map(lines.map((line) => [line.id, line])))
    },
    get bySection() {
      return (bySection ??= Map.groupBy(lines, (line) => line.section))
    },
  }
}

export function passageView(
  { document, lines, sections, normalized },
  { cues: patterns, references, changeNotice, arcDispatch, linkedRow },
) {
  const numeric = sections.some((id) => /^\d+\.\d+/.test(id))
  let index
  class Passage {
    documentId = document.id
    #links
    #row
    #mentions
    #values
    constructor(source) {
      this.source = source
    }
    get references() {
      return (this.#links ??= references(this.source.text, numeric))
    }
    get arcRow() {
      return (this.#row ??= linkedRow?.(this.source, lines) ?? null)
    }
    get quantities() {
      return (this.#values ??= normalized(this.source))
    }
    get changeNotice() {
      return changeNotice(this.source)
    }
    get arcDispatch() {
      return arcDispatch(this.source, this.arcRow)
    }
    get mentions() {
      return (this.#mentions ??= patterns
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
