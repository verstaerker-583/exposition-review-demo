import { provisionsFor, resolveMapping } from "./shared.js"
import {
  arcValues,
  aircraftScopeValue,
  validityYears,
  mappedValue,
  retentionValue,
  normTexts,
  normMatch,
  normValue,
  useNormResolver,
} from "./norm-values.js"

import { count } from "./normalize.js"

// M.A.901 uses different clocks for advance reviews, copies and inconclusive results.
const militaryArc = {
  repetitions: /höchstens (\p{L}+|\d+)-?mal um die Dauer/gu,
  extension: /um die Dauer von jeweils (\p{L}+|\d+) Jahre? verlängern/gu,
  controlMonths: /in den vorangegangenen (\p{L}+|\d+) Monaten/gu,
  advance: /um eine Höchstdauer von (\p{L}+|\d+) Tagen/gu,
  copy: /innerhalb von (\p{L}+|\d+) Tagen an das LufABw/gu,
  resultHours: /innerhalb von (\p{L}+|\d+) Stunden ab dem Zeitpunkt/gu,
}

function validityPeriod(basis, id, key) {
  const years = validityYears(basis)
  if (!Number.isInteger(years)) throw Error("Ungültige Jahreszahl: " + id)
  if (key === "validityDative") return years === 1 ? "einem Jahr" : years + " Jahren"
  return years === 1 ? "ein Jahr" : years + " Jahre"
}
export function certificateValue(basis, id, key) {
  if (key === "validity" || key === "validityDative") return validityPeriod(basis, id, key)
  if (key === "certificateLaw")
    return normValue(
      basis,
      id,
      /Lufttüchtigkeitszeugnis wurde gemäß der Verordnung \(EU\) Nr\. (\d+\/\d+)/gu,
      "statement",
      {
        document: "Part-M",
        point: "(b)",
      },
    )
  if (key === "inspectionHours")
    return normValue(basis, id, /(\d+)-Stunden- oder Jahresinspektion/gu, "statement", {
      document: "Part-ML",
      point: "(3)",
    })
  if (basis.regime === "DEMAR" && Object.hasOwn(militaryArc, key)) {
    const n = normValue(basis, id, militaryArc[key], "statement", {
      point: key === "controlMonths" ? "b" : undefined,
      convert: count,
    })
    if (key === "extension") return n === 1 ? "ein Jahr" : n + " Jahre"
    return n
  }
  if (key === "copy" || key === "advance") return mappedValue(basis, id, key)
  return certificateForm(basis, id, key)
}

function certificateForm(basis, id, key) {
  if (key === "approvalForm")
    return normValue(basis, id, /(?:EASA-Formblatt|DEMAR-Form) (\d+)/gu, "statement", {
      point: basis.regime === "DEMAR" ? "1" : "(1)",
    })
  if (key === "formM" || key === "formML" || (key === "authorityForm" && basis.regime !== "DEMAR"))
    return normValue(basis, id, /EASA-Formblatt (\d+[a-z]?)/gu, "statement", {
      document: key === "formML" ? "Part-ML" : "Part-M",
      point: key === "authorityForm" ? "a)" : "(b)",
    })
  if (key === "marcForm" || key === "authorityForm")
    return normValue(
      basis,
      id,
      key === "marcForm"
        ? /Ein MARC \(DEMAR Form (\d+[a-z]?)\)/gu
        : /durch das LufABw \(DEMAR Form (\d+[a-z]?)\)/gu,
    )
}

export class UnclearNorm extends Error {}

// The two civil recipients share a limit only while both clauses agree.
function reportingHours(basis) {
  const military = basis.regime === "DEMAR"
  const section = military ? "CAMO.A.160" : "Art. 4(6)–(9)"
  const anchor = basis.mappings.find(
    (m) => m.section === section && m.links.some((l) => l.hintFor === "compliance"),
  )
  if (!anchor) return
  const { target } = resolveMapping(basis, anchor)
  const texts = military
    ? [resolveMapping(basis, { ...anchor, path: ["d"] }).target]
    : target.content.filter((s) => typeof s === "string" && /^\([89]\)/u.test(s))
  if (texts.length !== (military ? 1 : 2)) return
  const pattern = military ? /innerhalb von (\d+) Stunden/gu : /nicht später als (\d+) Stunden/gu
  const limits = texts.map((s) => {
    const matches = normMatch(basis, anchor, s, pattern)
    return matches.length === 1 ? Number(matches[0][1]) : undefined
  })
  if (new Set(limits).size === 1) return limits[0]
}

// Only the resolved handbook basis is passed to the rules and model.
export function bindValues(basis, law = basis, resolve) {
  if (resolve)
    useNormResolver(basis, (question) => {
      const source = resolveMapping(basis, question)?.source ?? resolveMapping(law, question)?.source
      return resolve({ ...question, revision: source?.sha256 })
    })
  let arc
  for (const [id, row] of Object.entries(basis.requirements)) {
    if (id === "compliance") row.reportingHours = reportingHours(basis)
    function value(key) {
      if (id === "caoScope" || id === "aircraftRegime") return aircraftScopeValue(basis, id, key)
      const certificate = certificateValue(basis, id, key)
      if (certificate !== undefined) return certificate
      if (key === "carrierLaw" || key === "maintenanceLaw") return reference(basis, law, id, key)
      if (key === "levels") return levels(basis)
      if (key === "retentionDative") return retentionValue(basis, id).raw
      if (key === "retentionStart") return retentionValue(basis, id).start
      if (key === "retention") {
        const { minimum, raw } = retentionValue(basis, id)
        return (minimum ? "mindestens " : "") + raw.replace(/(Jahre|Monate)n$/u, "$1")
      }
      if (!["extension", "repetitions", "days", "advance", "copy"].includes(key))
        return mappedValue(basis, id, key)
      arc ??= arcValues(basis)
      if (key === "extension") return arc.years + (count(arc.years) === 1 ? " Jahr" : " Jahre")
      if (!Object.hasOwn(arc, key)) throw Error("Unbekannter Sollwert: " + key)
      return arc[key]
    }
    row.text ??= row.question
    for (const field of row.question === undefined ? ["text", "when"] : ["text", "when", "question"])
      row[field] = row[field].replace(/\{(\w+)\}/gu, (token, key) => {
        try {
          const result = value(key)
          if (key === "reviewExperience" || key === "additionalExperience")
            row[key] = count(result.split(" ")[0])
          return result
        } catch (error) {
          if (error instanceof UnclearNorm && resolve.pending) return token
          throw error
        }
      })
  }
  return basis
}

function reference(basis, law, id, key) {
  if (id === "deMaintenanceFramework") {
    const refs = normMatch(
      basis,
      provisionsFor(basis, id, "statement")[0],
      normTexts(basis, id)[0][0],
      /Verordnung \(EU\) Nr\. (\d+\/\d+)/gu,
    )
    if (refs.length !== 1) throw Error("Verordnung prüfen: " + id)
    return refs[0][1]
  }
  const partT = id === "partTProcedures"
  const root =
    partT &&
    law.documents.find(
      (d) =>
        d.source === basis.documents.find((doc) => doc.id === "Part-T").source && /^EU \d+\/\d+$/.test(d.id),
    )
  if (key === "maintenanceLaw") return root.id.slice(3)
  const [document, section, path] = partT
    ? [root.id, "Artikel 1", ["b)"]]
    : id === "managementProcedure" || id === "ampCopy"
      ? ["Part-CAMO", "CAMO.A.315", ["b)", id === "ampCopy" ? "2." : "4."]]
      : ["Part-CAMO", "CAMO.A.305", ["b)"]]
  const target = resolveMapping(partT ? law : basis, { document, section, path })?.target
  const text = target?.content?.[0] ?? target
  if (typeof text !== "string") throw Error("Normbezug fehlt: " + id)
  const refs = normMatch(
    basis,
    { document, section, path },
    text,
    /Verordnung \(EG\) Nr\. (\d+\/\d+)[^.]{0,88}zugelassenen? Luftfahrtunternehmen/gu,
  )
  if (refs.length !== 1) throw Error("Luftfahrtunternehmen: " + id)
  return refs[0][1]
}

function level(basis, anchor, [text], cae) {
  const matches = normMatch(
    basis,
    anchor,
    text,
    /Beanstandung der Stufe (\d+) .*?(?:(schwerwiegende|wesentliche) )?(Nichterfüllung|Nichteinhaltung).*?(herabsetzt|herabsetzen) (und|oder) die Flugsicherheit (ernsthaft )?(gefährden kann|gefährden könnte|gefährdet)\./gu,
  )
  const m = matches.length === 1 && matches[0]
  if (!m || (m[4] === "herabsetzt") !== (m[7] === "gefährdet")) throw Error("Beanstandungsstufe prüfen")
  const [, n, weight, kind, verb, join, serious = ""] = m
  const possible = verb === "herabsetzen"
  const effect = cae
    ? (possible ? "mögliche" : "tatsächliche") +
      " Herabsetzung " +
      join +
      " " +
      (serious ? "ernsthafte " : "") +
      "Gefährdung"
    : "die die Sicherheit " +
      verb +
      " " +
      join +
      " die Flugsicherheit " +
      serious +
      (possible ? "gefährden kann" : "gefährdet")
  return { n, weight, kind, effect }
}

function levels(basis) {
  const cae = basis.subject === "CAE"
  const anchors = provisionsFor(basis, "findingLevel", "statement")
  const defs = normTexts(basis, "findingLevel").map((lines, i) => level(basis, anchors[i], lines, cae))
  const a = defs.find((d) => d.weight),
    b = defs.find((d) => !d.weight)
  if (defs.length !== 2 || !a || !b || a.n === b.n) throw Error("Beanstandungsstufen nicht eindeutig")
  const first =
    "Stufe " + a.n + " erfordert " + (cae ? "" : "eine ") + a.weight + " " + a.kind + ", " + a.effect + ". "
  if (cae) return first + "Bei Stufe " + b.n + " genügen " + b.effect + "."
  const mapping = anchors[defs.indexOf(a)]
  const items = resolveMapping(basis, mapping)
    .target.content.filter(Array.isArray)
    .map(([label]) => Number(label))
  if (!items.length || items.some((v, i) => v !== i + 1)) throw Error("Fälle der Beanstandungsstufe prüfen")
  const ref = mapping.section + "(" + mapping.path[0].replace(")", "") + ")"
  return (
    first +
    "Die Fälle nach " +
    ref +
    "(" +
    items[0] +
    ") bis (" +
    items.at(-1) +
    ") zählen dazu. Für Stufe " +
    b.n +
    " genügt eine " +
    b.kind +
    ", " +
    b.effect +
    "."
  )
}
