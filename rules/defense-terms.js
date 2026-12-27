import { activeProcedure } from "./change-evidence.js"
import { evidenceTasks } from "./evidence-tasks.js"

export const DEFENSE_TERMS = {
  K47: {
    version: 1,
    mode: "local",
    aspect: "definitions",
    name: "Begriffe der DEMAR",
    question: "Entsprechen die eigenen Fachbegriffe den DEMAR-Definitionen?",
    explanation:
      "Vorgeschriebene Zugehörigkeiten, Qualifikation, Einsatzgrenzen und Begriffsverzicht getrennt vergleichen. Eine offene Aufzählung schließt weitere Elemente nicht aus. Historische Verfahren und Zitate ausnehmen.",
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
    ? norm.match(/^(.+) sind Produkte und können eine eigene Musterzulassung besitzen[.]$/)?.[1]
    : norm.match(/^Komponenten umfassen (.+)[.]$/)?.[1]
  if (!list) return
  const members = parts(list)
  if (products && /Produkte können keine eigene Musterzulassung besitzen/i.test(text)) return "finding"
  const denied = products ? /(\p{L}+) sind keine Produkte/iu : /(\p{L}+) sind keine Komponenten/iu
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
    !/abgeschlossene Konfiguration.+qualifiziert und autorisiert/.test(norm) ||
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
  if (!/nicht zum zugelassenen Muster.+Lufttüchtigkeit nicht beeinträchtigen/.test(norm)) return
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
  const word = norm.match(/^„([^“]+)“ .+nicht als eigenen Fachbegriff verwenden/)?.[1]
  if (!word || !t.includes(word)) return
  if (/verwenden wir nicht als eigenen Fachbegriff|wir verzichten auf die Bezeichnung/i.test(t))
    return "clear"
  if (/bezeichnen wir|ist unser Fachbegriff|unsere CAMO erfasst jedes/i.test(t)) return "finding"
}
const compare = {
  [product]: membership,
  [component]: membership,
  [equipment]: additional,
  [article]: qualification,
  [usage]: terminology,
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
      const status = compare[term](l.text, req.text, term)
      if (status) facts.push({ term, status, sources: [l] })
    }
  }
  return evidenceTasks(input.document, regulations, facts, [
    {
      rule: "K47",
      terms: defenseTerms,
      applies: (req) => /Regelungsraum DEMAR/.test(req.when),
      messages: {
        clear: "Die eigene Aussage stimmt im geprüften Umfang mit der Vorgabe überein.",
        finding: "Die eigene Aussage widerspricht dieser Vorgabe.",
        open: "Die Begriffsverwendungen widersprechen einander.",
      },
    },
  ])
}
