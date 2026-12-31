import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks, requiresOnly } from "./evidence-tasks.js"

export const DEFENSE_TERMS = {
  defineMilitaryTerms: {
    title: "Fachbegriffe der DEMAR",
    version: 1,
    mode: "local",
    explanation:
      "Offene Listen schließen weitere Elemente nicht aus. Zitate, Originaltitel und frühere Verfahren zählen nicht.",
  },
}
const [product, component, equipment, article, usage] = [
  "productDefinition",
  "componentDefinition",
  "additionalEquipmentDefinition",
  "demtsoDefinition",
  "aviationEquipmentTerm",
]
export const defenseTerms = [product, component, equipment, article, usage]
const parts = (text) => text.split(/, | und /).map((t) => t.replace(/^alle /, ""))
function membership(text, norm, term) {
  const products = term === product
  const list = products
    ? norm.match(
        /^(.+?) (?:sind|gelten als) Produkte und können eine eigene Musterzulassung (?:besitzen|haben|erhalten)$/,
      )?.[1]
    : norm.match(/^(?:Komponenten umfassen|Zu den Komponenten zählen) (.+)$/)?.[1]
  if (!list) return
  const members = parts(list)
  if (products && /Produkte können keine eigene Musterzulassung besitzen/i.test(text)) return "finding"
  const denied = products
    ? /(?<!\p{L})(\p{L}+) sind keine Produkte/iu
    : /(?<!\p{L})(\p{L}+) sind keine Komponenten/iu
  const exclusion = text.match(denied)
  if (exclusion && members.some((m) => m.includes(exclusion[1]))) return "finding"
  const declaration = products
    ? /^(?:Produkte sind |Wir zählen )(.+?)(?: zu den Produkten)?[.]/i
    : /^Komponenten umfassen (.+?)[.]/i
  const subset = declaration.exec(text)?.[1]
  if (!subset) return
  const closed = /^(?:nur|ausschließlich) /i.test(subset)
  const claims = parts(subset.replace(/^(?:nur|ausschließlich) /i, ""))
  if (!claims.every((c) => members.includes(c))) return
  return closed && members.some((m) => !claims.includes(m)) ? "finding" : "clear"
}
function qualification(t, norm) {
  if (
    !/abgeschlossene[rn]? Konfiguration.+qualifiziert und autorisiert/.test(norm) ||
    /\bnicht\b/.test(norm) ||
    !/^DEMTSO-Artikel sind/.test(t)
  )
    return
  if (/nicht (?:qualifiziert|autorisiert)|keine abgeschlossene Konfiguration/i.test(t)) return "finding"
  if (
    /Bau- und Ausrüstungsteile.+abgeschlossene Konfiguration nach Deutschen Militärischen Standardzulassungsanforderungen (?:qualifiziert und autorisiert|autorisiert und qualifiziert) sind/i.test(
      t,
    )
  )
    return "clear"
}
function additional(t, norm) {
  if (
    !/(?:nicht zum zugelassenen Muster|kein Teil des zugelassenen Musters).+Lufttüchtigkeit nicht beeinträchtigen/.test(
      norm,
    )
  )
    return
  const synonym = norm.match(/„([^“]+)“ ist als Synonym zulässig/)?.[1]
  if (!t.startsWith("Zusatzausrüstung ") && !(synonym && t.startsWith(synonym + " "))) return
  if (/gehört zum zugelassenen Muster|darf [^.]*Lufttüchtigkeit beeinträchtigen/i.test(t)) return "finding"
  if (
    /gehört nicht zum zugelassenen Muster.+darf bei (?:der )?Verwendung im oder mit dem Luftfahrzeug [^.]*Lufttüchtigkeit nicht beeinträchtigen/i.test(
      t,
    )
  )
    return "clear"
}
function terminology(t, norm) {
  const word = norm.match(/^„([^“]+)“ .+nicht als eigen(?:ständig)?en Fachbegriff/)?.[1]
  if (!word || !t.includes(word)) return
  if (/verwenden wir nicht als eigenen Fachbegriff|wir verzichten auf die Bezeichnung/i.test(t))
    return "clear"
  if (/bezeichnen wir|ist unser Fachbegriff|unsere CAMO erfasst jedes/i.test(t)) return "finding"
}
const compare = {
  [product]: [membership, "productCategories", "typeCertificationEligibility"],
  [component]: [membership, "componentCategories", "productRelationship"],
  [equipment]: [additional, "typeDesignExclusion", "airworthinessImpact"],
  [article]: [qualification, "articleCategory", "configuration", "qualification", "authorization"],
  [usage]: [terminology, "termUsageContext", "ownTerminology"],
}
export function defenseDefinitions(input, regulations) {
  if (regulations.regime !== "DEMAR") return []
  const facts = []
  for (const l of activeProcedure(input)) {
    if (
      /Altverfahren|früher|historisch|Zitat|Originaltitel|aufgehoben|ehemalig|[„“”"]/i.test(
        l.title + " " + l.text,
      )
    )
      continue
    for (const term of defenseTerms) {
      const req = regulations.requirements[term]
      if (!req) continue
      const [check] = compare[term]
      const status = check(l.text, req.text.trim().replace(/[.!?]+$/, ""), term)
      if (status) facts.push({ term, status, sources: [l] })
    }
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "defineMilitaryTerms",
      terms: defenseTerms,
      applies: (req, term) =>
        /Regelungsraum DEMAR/.test(req.when) && requiresOnly(req, ...compare[term].slice(1)),
      messages: {
        clear: "Die eigene Aussage stimmt im geprüften Umfang mit der Vorgabe überein.",
        finding: "Die eigene Aussage widerspricht dieser Vorgabe.",
        open: "Die Begriffsverwendungen widersprechen einander.",
      },
    },
  ])
}
