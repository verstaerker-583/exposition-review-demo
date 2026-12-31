import { evidenceSearch } from "./evidence-search.js"
import { evaluationEvidence } from "./evaluation.js"
import { referencesIn } from "./missing-links.js"
import { permitEvidence } from "./permits.js"
import { diagramEvidence, expandDocument, inventory, passages, passageIndex } from "./shared.js"
import { normalizationProtocol } from "./normalize.js"

export function prepareManual(source, options) {
  const document = expandDocument(source)
  const sections = inventory(document.sections)
  const lines = passages(document.sections)
  const { charts, connections } = diagramEvidence(document)
  return {
    source,
    document,
    sections,
    lines,
    charts,
    connections,
    index: passageIndex(lines),
    normalized: normalizationProtocol(lines, options),
  }
}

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

export function passageView(
  { document, lines, sections, normalized, index },
  { cues: patterns, changeNotice, arcDispatch, linkedRow },
) {
  const numeric = sections.some((id) => /^\d+\.\d+/.test(id))
  const targets = new Set(sections)
  function references(text) {
    const refs = referencesIn(text, numeric)
    for (const [id, ref] of refs) {
      const target = ref.book ? ref.book + " " + id : id
      ref.target = targets.has(target) ? target : null
    }
    return refs
  }
  let evaluation, permits
  const entries = new WeakMap()
  class Passage {
    documentId = document.id
    #links
    #row
    #mentions
    constructor(source) {
      this.source = source
    }
    get references() {
      return (this.#links ??= references(this.source.text))
    }
    get arcRow() {
      return (this.#row ??= linkedRow?.(this.source, lines) ?? null)
    }
    get quantities() {
      return normalized(this.source)
    }
    get durations() {
      return normalized.durations(this.source)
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
  function entry(line) {
    return entries.getOrInsertComputed(line, (source) => new Passage(source))
  }
  return {
    documentId: document.id,
    evidence: evidenceSearch(index),
    evaluationEvidence: () => (evaluation ??= evaluationEvidence(lines)),
    permitEvidence: () => (permits ??= permitEvidence(lines)),
    get(id) {
      const line = index.byId.get(id)
      return line && entry(line)
    },
    find(predicate, section) {
      return index.byId
        .values()
        .filter(
          (source) => !section || source.section === section || source.section.startsWith(section + "."),
        )
        .map(entry)
        .filter(predicate)
        .toArray()
    },
  }
}
