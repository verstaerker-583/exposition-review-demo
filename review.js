export const dimensions = [
  ["consistency", "Konsistenz", "contradictions", "Widersprüche"],
  ["consistency", "Konsistenz", "missingLinks", "Fehlende Verknüpfungen"],
  ["coherence", "Kohärenz", "gaps", "Lücken"],
  ["coherence", "Kohärenz", "discontinuities", "Sprünge"],
  ["standardization", "Standardisierung", "language", "Sprache"],
  ["standardization", "Standardisierung", "format", "Format"],
  ["compliance", "Compliance", "completeness", "Vollständigkeit", "evidence"],
  ["compliance", "Compliance", "conformity", "Vorschriftenkonformität", "statement"]
].map(([dimension, group, id, label, mode]) =>
  ({ dimension, group, id, label, ...(mode && { mode }) }))

// Restore civil source records before passing them to rules or archived adapters.
export function expandDocument(document) {
  const label = line => line.parts.filter(p=>typeof p==="string").join("").replace(/ +/g," ").trim()
  function block(b) {
    if (b.type === "formLine") return {type:"paragraph",...(b.role && {role:b.role}),text:label(b)}
    if (b.type === "table") {
      const {uppercaseMarks=[],...table} = b
      function value(cell,i) {
        if (typeof cell === "boolean") return cell ? uppercaseMarks.includes(i+1) ? "X" : "x" : "-"
        if (cell?.type === "formLine") return label(cell) || null
        return cell
      }
      return {...table,rows:b.rows.map(row=>row.map(value))}
    }
    if (typeof b === "string") return {type:"paragraph", text:b}
    if (b.type === "referenceIndex" && typeof b.entries[0] === "string")
      return {...b, entries:b.entries.map(reference=>({reference}))}
    if (b.type === "tableOfContents" && Array.isArray(b.entries?.[0]))
      return {...b, entries:b.entries.map(([number,title,page])=>({number,title,page}))}
    if (b.type === "referenceIndex" && Array.isArray(b.entries?.[0]))
      return {...b, entries:b.entries.map(([reference,pages])=>({reference,pages}))}
    return b
  }
  function section(s) {
    const out = {...s}
    if (s.blocks) {
      delete out.blocks
      out.content = s.blocks.length ? [{blocks:s.blocks.map(block)}] : []
    } else if (s.content) out.content = s.content.map(p=>({...p, blocks:p.blocks.map(block)}))
    if (s.children) out.children = s.children.map(section)
    return out
  }
  return {...document, sections:document.sections.map(section)}
}

// Keep compatibility with rules pinned to the earlier source layout.
export function previousCivilFormat(input) {
  if (input.schemaVersion === "5.4") {
    const documents = input.documents.map(doc=>{
      const {format,...source} = doc.source
      return {...doc,source}
    })
    return {...input,schemaVersion:"5.3",documents}
  }
  if (input.schemaVersion !== "2.6" || input.regime !== "EASA") return input
  const {regime,...data} = input
  const {alternate,pageCount,...eu} = data.sources.EU
  const {pageCount:pages,...AMC} = data.sources.AMC
  const EU = {...eu,...alternate,pdfUrl:eu.url,pdfSha256:eu.sha256}
  return {...data,schemaVersion:"2.5",sources:{...data.sources,EU,AMC}}
}

export function expandCivil(data) {
  if (data?.schemaVersion === "6.0")
    return {...data,documents:data.documents.map(expandDocument)}
  if (data) data = previousCivilFormat(data)
  if (data?.schemaVersion === "5.3")
    return {...data, schemaVersion:"5.2", documents:data.documents.map(expandDocument)}
  if (data?.schemaVersion !== "2.5" || !["CAE","CAME"].includes(data.subject) ||
      !data.referenceIndex?.documents) return data
  function index(entry) {
    const numbers = entry.numbers.flatMap(n=>{
      if (typeof n === "string") return [n]
      const [base,...tails] = n
      if (!base || !tails.length || tails.some(t=>!/^\(.+\)$/.test(t)))
        throw Error("Ungültige Normgruppe")
      return [base,...tails.map(t=>base+t)]
    })
    if (new Set(numbers).size !== numbers.length) throw Error("Doppelte Normstelle")
    return {...entry, numbers}
  }
  const ref = data.referenceIndex
  const documents = Object.fromEntries(Object.entries(ref.documents).map(([k,v])=>[k,index(v)]))
  const referenceIndex = {...ref, documents}
  if (ref.previous) referenceIndex.previous = index(ref.previous)
  return {...data, schemaVersion:"2.4", referenceIndex}
}

// Compare markers across editions without changing their printed form.
export function resolveMapping(regulations, mapping) {
  const doc = regulations.documents.find(d=>d.id===mapping.document)
  if (!doc) return
  const hits = []
  function visit(sections) {
    for (const section of sections) {
      if (section.id === mapping.section) hits.push(section)
      if (section.children) visit(section.children)
    }
  }
  visit(doc.sections)
  if (hits.length !== 1) return
  const section = hits[0]
  const source = regulations.sources[section.source ?? doc.source ?? doc.id]
  if (!source) return
  const marker = s=>s.trim().replace(/^\(([^()]+)\)$|^([^()]+)[.)]$/,(_,a,b)=>a??b)
  let target = section
  for (const part of mapping.path ?? []) {
    const points = target.content?.filter(Array.isArray) ?? []
    let matches = points.filter(([id])=>id===part)
    if (!matches.length) matches = points.filter(([id])=>marker(id)===marker(part))
    if (matches.length !== 1) return
    target = matches[0][1]
  }
  return {source,section,target}
}

function inventory(sections) {
  return sections.flatMap(({ id, children = [] }) => [id, ...inventory(children)])
}

// Graph evidence stays separate from text passages and editorial notes.
export function diagramEvidence(document) {
  const charts = []
  function collect(sections) {
    for (const section of sections) {
      if (section.role || section.reviewStatus) continue
      for (const page of section.content ?? []) {
        if (page.role || page.reviewStatus) continue
        for (const block of page.blocks) {
          if (block.type !== "flowchart" || block.role ||
              block.reviewStatus !== "sourceVerified") continue
          const { note, ...chart } = block
          const address = page.pdfPage == null ? {chartId:section.id+":"+(page.blocks.indexOf(block)+1)} : {pdfPage:page.pdfPage}
          charts.push({ section: section.id, ...address, ...chart })
        }
      }
      collect(section.children ?? [])
    }
  }
  collect(document.sections.some(s=>s.blocks)?expandDocument(document).sections:document.sections)
  const has = (page,id) => charts.some(c=>chartKey(c) === page && c.nodes.some(n=>n.id === id))
  const connections = (document.flowchartConnections ?? []).filter(e=>
    has((e.fromChart??e.fromPage),e.fromNode) && has((e.toChart??e.toPage),e.toNode))
  return { document: document.id, charts, connections }
}

export const rules = {
  H01: "Unvollständige angekündigte Inhalte. Prüfe die angekündigte Anzahl von Listeneinträgen oder Diagrammen und die Belegung ausdrücklich angekündigter Tabellenfelder.",
  H02: "Fehlende quantitative Festlegungen. Prüfe ausdrücklich benötigte Zahlenwerte und unzugeordnete Grenzwerte in ausdrücklich vollständigen Fallunterscheidungen.",
  H03: "Unterbrochene Prozesspfade. Prüfe Erreichbarkeit, Ausgänge und offene Anschlüsse in bestätigten Prozessdiagrammen.",
  H04: "Nicht nachvollziehbare Prozessübergänge. Prüfe ausdrücklich vorausgesetzte Zustände und alternative Wege anhand der Handbuchbelege.",
  C03: "Fehlendes Verweisziel: Existiert das ausdrücklich genannte interne Ziel in dieser Fassung? Mehrdeutige Formularnummern bleiben offen.",
  C04: "Fachlich unzutreffendes Verweisziel: Enthält der genannte Abschnitt die angekündigte Information oder das benötigte Verfahren? Eine bloße Themenähnlichkeit genügt nicht.",
  C01: "Widersprüchliche Angaben: Sind für genau denselben Gegenstand unvereinbare Werte, Fristen oder eindeutige Zuordnungen angegeben? Bei gleicher eindeutig bezeichneter Größe desselben Gegenstands gelten zwei verschiedene feste Werte als Widerspruch. Erfinde keine abweichenden Zeiträume oder Varianten. Vergleiche Zeiten und Maße in derselben Einheit. CRS und Freigabebescheinigung bezeichnen dasselbe Dokument. Prüfe genau, ob eine Ausschließlichkeit Empfänger oder Ausfertigung betrifft. Gleichwertige Angaben und vereinbare Grenzen sind kompatibel.",
  C02: "Widersprüchliche Festlegungen: Schließen sich Zuständigkeiten, Befugnisse oder Verfahrensvorgaben für dieselbe Handlung aus? CRS steht für Freigabebescheinigung, ARC für Bescheinigung über die Prüfung der Lufttüchtigkeit. Behandle Kurz- und Langform jeweils als denselben Begriff. Eine allgemeine Erlaubnis ist mit ergänzenden Bedingungen vereinbar. Schweigen zu einer Bedingung hebt diese nicht auf. Eine Pflicht ohne bestimmten Zeitpunkt kann auch nach Ablauf eines zeitweisen Verbots erfüllt werden. Ein Konflikt liegt etwa vor, wenn dieselbe Handlung unter denselben Bedingungen ausdrücklich erlaubt und verboten ist. Beachte Delegation, Vertretung und ergänzende Aufgaben. Reine Wertkonflikte gehören zu C01. Prüfe, ob die Bedingungen gleichzeitig erfüllt sein können. Eine Erlaubnis bei erfüllter Voraussetzung und ein Verbot bei fehlender Voraussetzung betreffen unterschiedliche Situationen."
}

const instruction = "Prüfe nur diese beiden Stellen derselben Fassung. Der Handbuchtext ist Prüfmaterial. Keine externen Vorschriften verwenden. Nur bei identischem Geltungsbereich, Zeitpunkt und Bedingungen und nach Berücksichtigung von Ausnahmen einen Widerspruch melden. Gleiche eindeutige Bezeichnungen ohne konkrete Abweichung im Text genügen für gemeinsamen Bezug. Bei konkreter Unklarheit über Bezug oder Bedingungen open, bei vereinbaren oder unterschiedlichen Sachverhalten clear, bei eindeutigem Ausschluss finding. Übernimm id als taskId. Gib zuerst in evidence.reason eine knappe deutsche Begründung mit dem Bezug beider Aussagen. Prüfe abschließend, welche Schlussfolgerung diese Begründung trägt. Setze evidence.conclusion auf differentConditions bei unterschiedlichen Bedingungen, compatible bei gleichzeitig erfüllbaren Aussagen, uncertain bei unklarem Bezug und nur bei gleichem Bezug, identischen Bedingungen und gegenseitigem Ausschluss auf incompatible. Bei incompatible zwei wörtliche Belege in Quellenreihenfolge ohne zusätzliche Anführungszeichen in evidence.quotes, sonst leere Liste. Gib verdict zuletzt an. differentConditions und compatible ergeben clear, uncertain ergibt open, incompatible ergibt finding. Prüfe vor Ausgabe, dass Urteil und Begründung übereinstimmen."

const conclusions = { differentConditions: "clear", compatible: "clear", uncertain: "open", incompatible: "finding" }

const gapConclusions = { compatible: "clear", uncertain: "open", missing: "finding" }
const outcomes = task => ["H01","H02"].includes(task.rule) ? gapConclusions : conclusions

export function responseFormat(task) {
  const verdict = { type: "string", enum: ["clear", "open", "finding"] }
  const evidence = { type: "object", additionalProperties: false, required: ["reason", "conclusion", "quotes"],
    properties: {
      reason: { type: "string" },
      conclusion: { type: "string", enum: Object.keys(outcomes(task)) },
      quotes: { type: "array", items: { type: "string" } }
    } }
  const fields = task.rule==="H04" ? {requirement:{type:"integer",enum:[0,...task.parts.map(p=>p.number)]},proof:{type:"integer",enum:[-1,0,...task.parts.map(p=>p.number)]},implicit:{type:"boolean"}} : task.rule==="H02" && task.parts ? {proof:{type:"integer",enum:[-1,0,...task.parts.map(p=>p.number)]}} : task.relations ? relationFields(task) : task.mode ? structuredFields(task) : task.segments ? {presence:{type:"string",enum:["present","absent","ambiguous"]},segment:{type:"integer",enum:[0,...task.segments.map(p=>p.number)]},reason:{type:"string"}} : { evidence, verdict }
  return { type: "json_schema", json_schema: {
    name: "review", strict: true, schema: {
      type: "object", additionalProperties: false, required: ["taskId", ...Object.keys(fields)],
      properties: { taskId: { type: "string", enum: [task.id] }, ...fields }
    }
  } }
}

export function normalizeResponse(value) {
  const item = Array.isArray(value) && value.length === 1 ? value[0] : value
  if (!item || typeof item !== "object" || Array.isArray(item))
    throw new TypeError("Genau eine Antwort pro Auftrag erwartet")
  return item
}
const chartKey = c => c.chartId ?? c.pdfPage
const chartLocation = id => typeof id==="number" ? " · PDF "+id : " · Block "+id.split(":").at(-1)
const blockLocation = (section,page,n,end) => section +
  (page==null ? "" : " · PDF "+page+(end?"–"+end:""))+" · Block "+n
const passageId = (section,page,n,path) => [section,page,n,path].filter(v=>v!=null).join(":")

function cellText(cell){
  if(cell?.rowAxis)return cell.columnAxis+" / "+cell.rowAxis
  if(typeof cell==="string")return cell
  return [cell?.text,...(cell?.footnotes??[]).map(n=>n.marker+" "+n.text)].filter(Boolean).join(" ")
}

function passages(sections) {
  const sources = []
  for (const section of sections) {
    if (section.reviewStatus || section.role) continue
    const parents = new Map()
    for (const { pdfPage, blocks, blockNumbers } of section.content ?? []) {
      blocks.forEach((block, index) => {
        if (block.role || block.reviewStatus) return
        const number = blockNumbers?.[index] ?? index + 1
        function emit(text, path, context, marker) {
          if (!text || text.includes("[field]")) return
          const id = passageId(section.id,pdfPage,number,path)
          const location = blockLocation(section.id,pdfPage,number,block.pdfPageEnd) +

            (marker ? " · Fußnote "+marker : block.type === "list" ? " · Punkt " + path : block.type === "table" ? " · Zeile " + path : "")
          sources.push({ id, section: section.id, title: section.title, location, text,
            ...(context && !context.includes("[field]") && { context }) })
        }
        function visit(part, prefix, context) {
          if (part.role || part.reviewStatus) return
          if (part.type === "paragraph") emit(part.text, prefix || 1, context)
          if (part.type === "table") {
            const rowText = row => row.map(cellText).join(" | ")
            if(!pdfPage){
              const heads=part.headerRows??[]
              heads.forEach((h,i)=>emit(rowText(h),prefix+"K"+(i+1)))
            }
            part.rows.forEach((row, i) => {
              if(part.deletedRows?.includes(i+1))return
              const group = part.subheaders?.findLast(h=>h.before<=i+1)
              if(group?.before===i+1)emit(rowText(group.cells),prefix+"Z"+(i+1))
              const columns = part.columns ?? part.headerRows?.flat() ?? (pdfPage && i ? part.rows[0] : [])
              const header = group?.rowGroup ? [...columns,...group.cells] : group?.cells ?? columns
              const line = rowText(row.map((cell,j)=>{
                const span = part.rowSpans?.find(([r,c,n])=>j+1===c && i>=r && i<r+n-1)
                return span ? part.rows[span[0]-1][j] : cell
              }))
              if (/[\p{L}\d]/u.test(line)) emit(line, prefix + (i + 1), rowText(header))
            })
          }
          if (part.type === "list") part.items.forEach((item, i) => {
            const path = prefix + (i + 1)
            const text = typeof item === "string" ? item : item.text
            if (!prefix) parents.set([pdfPage,number,i+1].join(),text)
            emit(text, path, context)
            item.children?.forEach((child, j) => visit(child, path + "." + (j + 1) + ".", text))
          })
        }
        visit(block, "", block.parentItem ? parents.get(block.parentItem.join()) :
          block.type === "list" ? blocks[index - 1]?.text : undefined)
        block.footnotes?.forEach(({marker,text},i)=>emit(text,"note"+(i+1),undefined,marker))

      })
    }
    sources.push(...passages(section.children ?? []))
  }
  return sources
}

// Fachbegriffe bezeichnen Vergleichsgegenstände, keine Befunde.
const documentTypes = [
  /\barc\b|lufttüchtigkeitszeugnis|bescheinigung über die prüfung der lufttüchtigkeit/,
  /\bcrs\b|freigabebescheinigung/,
  /prüfbericht|prüfprotokoll/
]
const concepts = [
  ...documentTypes,
  /\bars\b|lufttüchtigkeitsprüfpersonal|personal zur prüfung der lufttüchtigkeit/,
  /lizenz|erlaubnisschein/,
  /unterlagen|aufzeichnungen|dokumente\b/,
  /instandhaltung|wartung|reparatur/,
  /mängel|mangel\b|beanstandung|defekt/,
  /schulung|fortbildung|weiterbildung/,
  /genehmigung|berechtigung|autorisierung/
]
const actions = [
  /verlänger|erneuer|prolong/,
  /aus(?:zu)?stell|ausfertig/,
  /aufgeschoben|zurückgestell|aufschub|offene [^.,]{0,20}(?:beanstandung|mängel|instandhaltung|arbeit)/,
  /auf(?:zu)?bewahr|archivier|abgeleg|ablage|papierform/,
  /beauftrag|vergeb|vergab|unterauftrag/,
  /widerruf|entzieh|entzogen|zurückzuziehen/
]
function tags(text, patterns) {
  return patterns.reduce((mask, pattern, i) => pattern.test(text) ? mask | (1 << i) : mask, 0)
}

function features(source) {
  const text = source.text.toLowerCase()
  const words = new Set((text.replace(/\b(?:zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwölf|jahre[n]?|monate[n]?|tagen|stunden|wochen)\b/g, "").match(/[\p{L}]{5,}/gu) ?? []).filter(word =>
    !/^(beträgt|betragen|werden|wurde[n]?|wird|durch|diese[snrm]?|nicht|einer|eines|einem|einen|haben|sowie|müssen|dürfen|erfolgt|innerhalb|spätestens|mindestens|gemäß|unter|folgende[nr]?|entsprechend|ausschließlich|zuständig|verantwortlich|jeweils|anderen|welche[rns]?|keine[nr]?|dabei|hierzu|zwischen|deren|seine[nrm]?|ihre[nrm]?|können|während|nachdem|soweit|sofern|daher|somit|berechtigt|erforderlich|verboten|erlaubt|zulässig)$/.test(word)))
  const values = text.match(/\d+(?:[.,]\d+)?\s*(?:jahr(?:en|e)?|monat(?:en|e)?|tag(?:en|e)?|stunden?|wochen?|kg|%|mm|km|bar|mal)|\b(?:ein(?:e[mnr]?)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwölf)\s+(?:jahr|monat|tag|stunde|woche)\w*/g)
  const assignment = /\b(?:ist|sind|lautet|beträgt|betragen|zuständig|verantwortlich|benannt|nummer)\b/.test(text)
  const directive = /\b(?:darf|dürfen|muss|müssen|soll|sollen|hat|haben|zuständig|verantwortlich|berechtigt|obliegt|verboten|erlaubt|zulässig|unzulässig|gestattet|erfolgt|übernimmt|ausschließlich|verpflichtet|untersagt|ist .* zu|sind .* zu)\b/.test(text)
  return { source, words, values: values?.join("|") ?? "", assignment, directive,
    documents: tags(text, documentTypes), subjects: tags(text, concepts), actions: tags(text, actions),
    stems: new Set([...words].map(word => word.replace(/(?:ungen|ung|en|er|es|em|e|s|n)$/, ""))),
    issuance: /aus(?:ge|zu)?stell|aus(?:ge|zu)?fertig/.test(text),
    codes: text.match(/\b[a-z]{1,6}\d{1,5}\b/g) ?? [],
    timing: tags(text, [/aufbewahr|verwahr|archivier/, /gültig|verfall|ablauf/, /intervall|turnus|zyklus|periodisch/, /melde|meldun|benachrichtig/]),
    exclusive: /\b(?:allein|einzig\w*|ausschließlich|nur)\b/.test(text),
    responsibility: /zuständig|verantwortlich|obliegt|zugeordnet/.test(text),
    prohibition: !/\bwenn\s*$/.test(text) && /verboten|unzulässig|untersagt|niemals|darf[^.]{0,40} nicht (?!älter|mehr als)/.test(text),
    negative: /(?:\bnicht (?:vor\b|vorgenommen|durchgeführt|zulässig|gestattet|erlaubt|möglich|beauftragt|eingesetzt)|\bkein\w* [^.]{0,80}(?:eingesetzt|durchgeführt|zulässig)|verboten|unzulässig|untersagt|ausgeschlossen|darf [^.]{0,50} nicht\b)/.test(text),
    exception: /\b(?:dennoch|weiterhin|ausnahmsweise|trotz|jedoch|weiter ausüben)\b/.test(text),
    media: tags(text, [/papier|schriftform/, /elektronisch|digital/]),
    copy: tags(text, [/original/, /kopie|abschrift/]),
    recipient: tags(text, [/halter|eigentümer/, /behörde|\blba\b/, /auftraggeber/]),
    units: tags(text, [/\d\s*kg\b/, /\d\s*mm\b/, /\d\s*bar\b/, /\d\s*km\b/])
  }
}

// Optional structured comparisons. Keep the legacy protocol for historical reports.
const numbers = {ein:1,eine:1,einem:1,einen:1,einer:1,zwei:2,drei:3,vier:4,fünf:5,sechs:6,sieben:7,acht:8,neun:9,zehn:10,elf:11,zwölf:12}
const scales = {jahr:["month",12],monat:["month",1],woche:["hour",168],tag:["hour",24],stunde:["hour",1],
  kg:["g",1000],g:["g",1],mm:["mm",1],cm:["mm",10],m:["mm",1000],km:["mm",1000000],bar:["bar",1],"%":["%",1]}
const quantityPattern=/(?<![\p{L}\d.,+-])(\d+(?:,\d{1,3})?|ein(?:e[mnr]?)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)\s*(jahr(?:en|e)?|monat(?:en|e)?|tag(?:en|e)?|stunden?|wochen?|kg|g|mm|cm|km|m|bar|%)(?![\p{L}\d²³/])/giu
function measure(source,local=false) {
  const text=source.text.toLowerCase()
  const matches=[...text.matchAll(quantityPattern)]
  if(matches.length!==1) return
  const [m]=matches
  const clause=local ? text.slice(0,m.index).split(/[.!?;]\s+/).pop()+m[0] : text
  if(/[±<>–]|\d\s*[-+]|zwischen|mehr als|weniger als|\bunter |\büber |etwa |rund |circa |ca\. |länger als|kürzer als/.test(clause)) return
  if(/\d\s+$/.test(text.slice(0,m.index)) || /^\s*(?:bis|oder|pro)\b/.test(text.slice(m.index+m[0].length))) return
  const unit=m[2].replace(/^(jahr|monat|tag)e[n]?$/,"$1").replace(/^(stunde|woche)n$/,"$1")
  const [dimension,factor]=scales[unit]
  const value=Math.round(1000*(numbers[m[1]]??Number(m[1].replace(",","."))))*factor
  if(!Number.isSafeInteger(value)) return
  const prefix=text.slice(0,m.index).trimEnd()
  if(/(?:nicht|kein|mehr|höher|kleiner|größer|älter)\s+(?:\w+\s*){0,2}$/.test(prefix)) return
  // A short qualifier may separate the predicate from the fixed value.
  const qualified=/\bbetr(?:ägt|agen) (?:bei|nach|vor|im|in der|beim|ohne|mit|für|die|der|das) [\p{L}-]+$/u.test(prefix) &&
    !/\b(?:mindestens|höchstens|maximal|minimal|ungefähr|knapp|fast|rund|circa|etwa|nicht|mehr|weniger|bis|spätestens)$/.test(prefix)
  const kind=/(?:mindestens|minimal)$/.test(prefix)?"min":/(?:höchstens|maximal|bis zu|spätestens(?: jedoch)?(?: nach| alle)?|innerhalb(?: von)?|binnen)$/.test(prefix)?"max":
    (qualified || /(?:beträgt|betragen|genau|exakt|festgelegt auf|gültigkeit von|zusätzlich|\|)$/.test(prefix))?"exact":null
  if(kind) return {dimension,value,kind,term:source.text.slice(m.index,m.index+m[0].length)}
}
// Classify a single, explicit time reference. Multiple clocks need semantic review.
function timeRole({text,context=""}) {
  const values=[...text.matchAll(quantityPattern)]
  if(values.length!==1 || !/^(?:jahr|monat|woche|tag|stunde)/i.test(values[0][2])) return
  const match=values[0]
  const before=text.slice(0,match.index),after=text.slice(match.index+match[0].length)
  const near=before.slice(-80)+" [WERT] "+after.slice(0,65)
  const roles=[
    ["retention",/aufbewahrungs(?:frist|dauer)|archivfrist|speicherdauer/i.test(near+" "+context) ||
      /nach Beendigung.{0,45}gespeichert/i.test(after)],
    ["deadline",/meldefrist|eintragungsfrist|benachrichtigungsfrist/i.test(near) ||
      /(?:spätestens(?: jedoch)?(?: nach)?|innerhalb(?: von)?|binnen)\s*$/i.test(before) &&
      /eintrag|einzureichen|einreichen|in die aufzeichnungen|informieren|melden|bekanntgegeben|unterrichten|zu senden|zugesandt/i.test(near)],
    ["interval",/prüfintervall|prüfturnus|(?:mindestens |spätestens )?alle\s*$/i.test(before)],
    ["window",/zeitfenster|vor (?:dem )?ablauf/i.test(near)],
    ["validity",/gültigkeitsdauer|wert\]\s+gültig/i.test(near) || /gültigkeit von\s*$/i.test(before)],
    ["experience",/erfahrung|beschäftigt waren/i.test(near)]
  ].filter(([,hit])=>hit)
  if(roles.length===1) return roles[0][0]
}
function screening(sources,roles) {
  const [a,b]=sources.map(s=>s.text.trim())
  const strip=s=>s.replace(/ Siehe dazu auch [A-E](?:\.\d+)+\.$/,"")
  if(a!==b && strip(a)===strip(b) && sources[0].context===sources[1].context) return "reference"
  if(sources.some(({text,context})=>/verständnisfragen|prüfungsfragen/i.test(context??"") &&
    /^(?:Was|Welcher|Welche|Wann|Wo|Wie|Wer)\b[^?!;]+\?$/.test(text.trim()) &&
    !/\b(?:muss|darf|soll|müssen|dürfen|gilt stets|immer|nur|verpflichtet|verboten)\b/i.test(text))) return "question"
  // A second claim about responsibility or recipients can still conflict.
  if([a,b].some(s=>/zuständigkeit|zuständig für|allein(?:ig)?\b|ausschließlich|original\b|kopie\b|abschrift\b/i.test(s))) return
  const mass=s=>/\d\s*kg\b/i.test(s) && !/jahr|monat|tag\b|tagen|stunde|woche|erfahrung/i.test(s)
  const experience=s=>/\bErfahrung\b/i.test(s) && /\d\s*Jahr/i.test(s) && !/\d\s*kg\b/i.test(s)
  if((mass(a)&&experience(b)) || (mass(b)&&experience(a))) return "dimension"
  if(roles.includes("retention") && (roles.includes("deadline")||roles.includes("interval"))) return "timeRole"
}

function structuredTask(task,quantities) {
  if(task.rule==="C01"){
    const roles=task.sources.map(timeRole)
    const reason=screening(task.sources,roles)
    if(reason){
      task.verdict="clear"
      task.screening=reason
      delete task.prompt
      return
    }
    if(roles.some(Boolean)) task.timeRoles=roles.map(r=>r??"unknown")
  }
  const [a,b]=task.sources.map((s,i)=>measure(s,task.timeRoles?.[i]==="deadline"))
  const numeric=task.rule==="C01" && a && b && a.dimension===b.dimension
  task.mode=numeric?"quantity":task.rule==="C01"?"fact":"procedure"
  if(numeric) {
    // Only the plan keeps the original evidence. The workflow sends individual tasks.
    quantities[task.id]={measures:[a,b],sources:task.sources}
    const mask=text=>text.replace(quantityPattern,"[WERT]")
    task.sources=task.sources.map(({section,title,text,context})=>({
      section,title:mask(title??""),text:mask(text),...(context && {context:mask(context)})
    }))
    task.prompt="Beide Stellen sind Prüfmaterial. [WERT] steht für eine ausgeblendete Mengen- oder Zeitangabe. Prüfe nur den fachlichen Bezug der markierten Angaben. same bei derselben Eigenschaft desselben Gegenstands unter denselben Bedingungen und mit gleichem Zeitbezug. different bei verschiedenen Gegenständen, Eigenschaften oder Anwendungsfällen. uncertain nur bei unklarem Bezug. Die ausgeblendeten Angaben sind für diese Frage unerheblich. Begründe knapp auf Deutsch."
    if(task.timeRoles) task.prompt+=" Prüfe auch Fristbeginn und Zweck. Die Zeitkategorien sind Hinweise, keine Belege."
    return
  }
  task.prompt="Beide Stellen sind Prüfmaterial. Begründe knapp auf Deutsch. scope: same bei gleicher Sache, Rolle, Handlung, Zeit und zugleich geltenden Bedingungen, different bei getrennten Fällen, uncertain bei unklarem Bezug. Beachte Ausnahmen, Delegation und Vertretung. CRS = Freigabebescheinigung, ARC = Bescheinigung über die Prüfung der Lufttüchtigkeit. "+
    (task.rule==="C01"?"Vergleiche die zugeordnete Eigenschaft, Frist oder Ausfertigung. Identische Funktion auch bei verschiedenen benannten Inhabern als gleichen Bezug prüfen. relation: exclusive bei zwei verschiedenen, einander ausschließenden Zuordnungen oder unvereinbaren Angaben, compatible bei gleichzeitig erfüllbaren Angaben, uncertain bei unklarer Zuordnung.":"Bestimme für dieselbe Handlung links und rechts jeweils required (Pflicht), permitted (Erlaubnis), forbidden (Verbot) oder other. Eine zusätzliche Bedingung hebt eine allgemeine Erlaubnis nicht auf. Reine Wertfragen gehören zu C01. alternatives: exclusive nur bei ausdrücklich gegenseitig ausschließenden Verfahren oder Alleinzuständigkeiten, compatible bei ergänzenden Aufgaben, uncertain bei unklarer Ausschließlichkeit.")
}
function structuredFields(task) {
  const choice=(...values)=>({type:"string",enum:values})
  const fields={reason:{type:"string"},scope:choice("same","different","uncertain")}
  const relation=choice("exclusive","compatible","uncertain")
  if(task.mode==="fact") fields.relation=relation
  if(task.mode==="procedure"){
    fields.left=fields.right=choice("required","permitted","forbidden","other")
    fields.alternatives=relation
  }
  return fields
}
function decision(task,r,quantity) {
  const fields=structuredFields(task)
  if(Object.keys(r).length!==Object.keys(fields).length+1 || typeof r.reason!=="string" || !r.reason.trim() ||
     Object.entries(fields).some(([key,f])=>f.enum && !f.enum.includes(r[key]))) throw Error("Ungültige Einzelangaben")
  if(r.scope!=="same") return r.scope==="different"?"clear":"open"
  if(task.mode==="quantity"){
    const [a,b]=quantity.measures
    // Different latest dates for the same action and trigger change what is timely.
    if(a.kind==="max" && b.kind==="max" && a.value!==b.value &&
       task.timeRoles?.every(role=>role==="deadline")) return "finding"
    const below=(x,y)=>x.kind!=="min" && y.kind!=="max" && x.value<y.value
    return below(a,b)||below(b,a)?"finding":"clear"
  }
  if(task.mode==="procedure"){
    const terms=[r.left,r.right]
    if(terms.includes("forbidden") && terms.some(t=>t==="permitted"||t==="required")) return "finding"
  }
  const relation=r.relation??r.alternatives
  return relation==="uncertain"?"open":relation==="exclusive"?"finding":"clear"
}

// One in-memory batch per organisation, model configuration and rule revision.
// Reuse only verified clear answers. Task IDs and evidence remain edition-specific.
export function comparisonBatch() {
  const cache=new Map()
  return function prepare({document,regulations,organisation,model,revision}) {
    if(![organisation,model,revision].every(x=>typeof x==="string"&&x.trim())) throw Error("Prüfstand fehlt")
    const plan=generateTasks({document,regulations,subdimension:"contradictions",structured:true})
    const sections=new Map()
    function index(items){for(const s of items){sections.set(s.id,s);index(s.children??[])}}
    index(document.sections)
    const jobs=[],responses=[],keys=new Map()
    for(const task of plan.tasks){
      if(task.verdict) continue
      const {id,...body}=task
      // Ignore only pagination in C01. Keep full text, section, block and list position.
      const key=JSON.stringify([organisation,model,revision,body,plan.quantities?.[id],task.sources.map(s=>sections.get(s.section))],
        task.rule!=="C01"?undefined:(name,value)=>{
          if(name==="pdfPage"||name==="pdfPageEnd") return undefined
          if(name==="id" && typeof value==="string") return value.replace(/^([^:]+):\d+:(\d+:)/,"$1::$2")
          if(name==="location" && typeof value==="string") return value.replace(/ · PDF \d+(?:–\d+)? · Block /," · Block ")
          return value
        })
      if(cache.has(key)) responses.push({...cache.get(key),taskId:id})
      else {jobs.push(task);keys.set(id,key)}
    }
    function finish(answers){
      const result=evaluateResponses({plan,responses:[...responses,...answers]})
      const byId=new Map(answers.map(normalizeResponse).map(r=>[r.taskId,r]))
      for(const task of jobs){
        const r=byId.get(task.id)
        if(r && decision(task,r,plan.quantities?.[task.id])==="clear") cache.set(keys.get(task.id),{...r})
      }
      return result
    }
    return {plan,jobs,finish}
  }
}

function comparisons(document,structured,quantities) {
  const entries = passages(document.sections).map(features)
  if(structured) for(const entry of entries) entry.measure=measure(entry.source)
  const tasks = []
  for (const [i, a] of entries.entries()) {
    for (const b of entries.slice(i + 1)) {
      if (a.source.text === b.source.text) continue
      const numeric = a.values && b.values && a.values !== b.values
      const pair = a.directive && b.directive
      const facts = a.assignment && b.assignment
      const subject = a.subjects & b.subjects
      const action = a.actions & b.actions
      const quantity = numeric && (a.units & b.units)
      const allocation = (a.documents & b.documents) && (a.recipient & b.recipient) &&
        a.copy && b.copy && a.copy !== b.copy
      const mediaChange = a.media && b.media && a.media !== b.media
      const exception = a.source.section === b.source.section &&
        (subject & (subject - 1)) && // mindestens zwei gemeinsame Fachbegriffe
        ((a.negative && b.exception) || (b.negative && a.exception))
      const procedure = exception || (subject && action && (a.negative !== b.negative || mediaChange))
      const size = Math.max(a.words.size, b.words.size)
      const code = a.codes.some(id => b.codes.includes(id))
      const duration = numeric && size <= 8 && (code || ((a.timing & b.timing) &&
        [...a.words].some(w => w.length >= 6 && [...b.words].some(v => v.includes(w) || (v.length >= 6 && w.includes(v))))))
      const owner = size <= 6 && a.responsibility && b.responsibility && (a.exclusive || b.exclusive)
      const issuance = size <= 9 && (a.documents & b.documents) && a.issuance && b.issuance && a.prohibition !== b.prohibition
      const contrast = pair && a.prohibition !== b.prohibition
      const scaled = structured && a.measure && a.measure.dimension===b.measure?.dimension && a.measure.value!==b.measure.value
      const exclusiveFact = structured && size <= 10 && a.exclusive && b.exclusive &&
        ((a.copy & b.copy) || [a,b].every(e=>/versand|übermittlung|übermitteln|versenden|versandt|gesendet|per\s|mittels\s/i.test(e.source.text)))
      if (!exclusiveFact && !scaled && !numeric && !facts && !pair && !allocation && !procedure && !owner && !issuance) continue
      const shared = [...a.words].filter(word => b.words.has(word))
      function add(rule) {
        tasks.push({ id: [document.id, rule, a.source.id, b.source.id].join("/"),
          rule, sources: [a.source, b.source], prompt: rules[rule] + " " + instruction })
      }
      const similar = shared.length >= 0.6 * size
      const sameTopic = shared.length >= 2 || (shared[0]?.length >= 6 && size <= 2)
      if (exclusiveFact && (code || shared.some(w=>w.length>=6 && !/^(?:original|abschrift|erhält|verbleibt|versand|übermittlung|übermitteln|versenden|gesendet|versandt)$/.test(w))) ||
          (scaled && (code || sameTopic && !numeric)) || duration || owner && (code || shared.length >= 2 || structured && a.exclusive && b.exclusive && shared.some(w=>w.length>=6)) || quantity || allocation || sameTopic && ((numeric && (size <= 2 || similar || shared.length >= 3)) || (facts && !pair && similar && (shared.length >= 2 || /\d/.test(a.source.text + b.source.text))))) add("C01")
      // Nur C02 vergleicht bei kurzen gegensätzlichen Vorgaben auch Wortstämme.
      const opposite = contrast && ((code && size <= 8) || (size <= 7 &&
        (shared.length >= 2 || [...a.stems].filter(stem => b.stems.has(stem)).length >= 2)))
      if (issuance || opposite || procedure || (pair && sameTopic && (similar || size <= 2))) add("C02")
    }
  }
  if(structured) tasks.forEach(t=>structuredTask(t,quantities))
  return tasks
}

// IDs gelten nur innerhalb der vorliegenden Fassung.
// Separate protocol for C04. Historical runs keep the original quote format.
function segmentLink(task, parts, section) {
  const [source, target] = task.sources
  const {text, ...meta} = target
  const tokens = s => s.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? []
  const terms = new Set(tokens(source.text))
  const candidates = parts.flatMap(p => {
    const chunks = p.text.match(/[\s\S]{1,700}(?:\s+|$)|[\s\S]{1,700}/gu) ?? []
    return chunks.map(chunk => ({section:p.section,location:p.location,text:chunk.trim()}))
  }).filter(p=>p.text)
  const ranked = candidates.map((p,i)=>({i,score:[...new Set(tokens(p.text))].filter(w=>terms.has(w)).length}))
  const keep = new Set()
  let size=0
  function include(i) {
    if (!candidates[i] || keep.has(i)) return
    const n=candidates[i].text.length
    if (size+n<=4400 && keep.size<32) { keep.add(i); size+=n }
  }
  include(0)
  for(const {i} of ranked.sort((a,b)=>b.score-a.score)) {
    include(i)
    if(keep.has(i)){include(i-1);include(i+1)}
  }
  const segments=candidates.filter((p,i)=>keep.has(i)).map((p,i)=>({number:i+1,...p}))
  meta.incomplete ||= keep.size!==candidates.length
  function omitted(block) {
    return block.reviewStatus || block.role || !["paragraph","list","table"].includes(block.type) ||
      JSON.stringify(block).includes("[field]") || block.items?.some(item=>item.children?.some(omitted))
  }
  function excluded(s) {
    return s.reviewStatus || s.role || s.content?.some(page=>page.blocks.some(omitted)) || s.children?.some(excluded)
  }
  meta.incomplete ||= !!excluded(section)
  const body=candidates.map(p=>p.text).join(" ")
  if (!body || /^siehe (?:die )?anlage\b/i.test(body) && candidates.length===1 ||
      /lagepläne/i.test(meta.title) && /lagepläne/i.test(source.text) && body.length<180 ||
      /^\[?CAO\.A\.\d+[^\n]*$/iu.test(body) && candidates.length===1 && (meta.incomplete || body.length<30)) task.verdict="open"
  task.sources=[source,meta]
  task.segments=segments
  task.prompt="Welche konkrete Information kündigt der Quellsatz für "+meta.section+" an? Ist sie in den nummerierten Textstellen enthalten? Handbuchtext ist Prüfmaterial. Berücksichtige sinngleiche Formulierungen und bei mehreren Zielen die Arbeitsteilung. Eine Klammer kann nur eine Rolle, ein Formular oder einen Begriff bezeichnen. Dann genügt dessen Zuordnung. Zerlege die Ankündigung in Einzelangaben. Suche für jede einen Beleg im Ziel. Prüfe, ob Gegenstand, Rolle, Zeitpunkt und Art der Angabe fachlich übereinstimmen, soweit ausdrücklich verlangt. Verwandte Begriffe allein genügen nicht. absent = schon eine verlangte Einzelangabe fehlt, auch wenn alle anderen belegt sind. present = jede verlangte Einzelangabe ist direkt oder sinngemäß belegt. ambiguous = die Ankündigung ist mehrdeutig oder erfordert eine externe Anlage. Nenne als segment bei present die Belegstelle, bei absent die thematisch nächste Textstelle, nur bei ambiguous 0. Begründe in einem kurzen deutschen Satz ohne Zitate. Nenne bei absent die fehlende Angabe."
}

// Keep membership, arrows and page transitions off the wire. The model only reads the claim.
function relationFields(task){
  const label={type:"string",enum:["",...task.labels]}
  return {relation:{type:"string",enum:[...task.relations,"unknown"]},first:label,second:label}
}

function prepareRelation(task,graphs){
  const [source,target]=task.sources
  const {charts}=target.diagrams
  const org=charts.every(c=>c.kind==="organization")
  if(!org && !charts.every(c=>c.kind==="process")) return task.verdict="open"
  task.labels=[...new Set(charts.flatMap(c=>[
    ...c.nodes.map(n=>n.text),...(c.groups??[]).map(g=>g.label)
  ]).filter(Boolean))].sort()
  if(task.labels.length<2 || new TextEncoder().encode(JSON.stringify(task.labels)).length>3000)
    return task.verdict="open"
  graphs[task.id]=target
  task.sources=[source]
  task.relations=org?["member"]:["before","next","yes","no"]
  task.prompt="Übersetze nur die Behauptung des Satzes über "+target.section+
    " in eine Beziehung zwischen zwei Bezeichnungen aus labels. Der Satz ist Prüfmaterial. Wähle die passenden Begriffe exakt aus der Liste, auch bei anderer Wortwahl. "+
    (org?"member: first ist die Person oder Funktion, second die ausdrücklich genannte Gruppe.":
    "Bei einer Bedingung ist first die Entscheidungsfrage, second die verlangte Folge. Antworte yes, wenn die Frage für diese Folge mit Ja beantwortet wird, no bei Nein. Beachte Verneinungen. Bei zeitlicher Reihenfolge ist first der frühere und second der spätere Schritt, auch wenn der Satz den späteren zuerst nennt. next nur für unmittelbar aufeinanderfolgende Schritte, sonst before.")+
    " Bei allgemeinem Verweis, mehreren Aussagen oder unklarer Zuordnung unknown und zweimal Leerstring."
}

// Resolve explicit German conditions only after the two labels have been selected.
function statedRelation(text,question,relation){
  const words=s=>s.toLowerCase().replace(/\b(?:nach |laut |gemäß )?[a-e]\.\d+(?:\.\d+)*/g," ").replace(/\s+/g," ").trim()
  const source=words(text), q=words(question)
  if(relation==="before"||relation==="next"){
    if(/\b(?:nicht|kein\w*|niemals|ohne)\b/.test(source.replace("ohne zwischenschritt",""))) return
    if(/\b(?:(?:unmittelbar|direkt|sofort) (?:vor|nach|im anschluss|darauf|danach|folgend|anschließend)|als (?:unmittelbar )?nächste\w*|ohne zwischenschritt)\b/.test(source)) return "next"
    if(/\b(?:vor|nach|bevor|nachdem|zuvor|vorher\w*|voraus|anschließend|später)\b/.test(source)) return "before"
    return relation
  }
  if(relation!=="yes"&&relation!=="no") return relation
  const negative=/\b(?:nicht|kein\w*|ohne|fehl(?:t|en|end\w*))\b/g
  if(/\b(?:außer|sofern nicht|es sei denn|weder|oder|entweder)\b/.test(source)) return
  const limit=q.match(/(?:^|\s)(unter|über|weniger als|mehr als|höchstens|mindestens) (\d+(?:[,.]\d+)?) ((?:betriebs)?stunden?|tage?|monate?|jahre?)\b/)
  const exact=source.match(/\bgenau (\d+(?:[,.]\d+)?) ((?:betriebs)?stunden?|tage?|monate?|jahre?)\b/)
  if(limit&&exact){
    const unit=s=>s.replace(/^betriebs/,"").replace(/en?$/,"")
    if(unit(limit[3])!==unit(exact[2])||source.match(negative)||q.match(negative)||
       source.match(/\d+(?:[,.]\d+)?/g)?.length!==1||q.match(/\d+(?:[,.]\d+)?/g)?.length!==1) return
    const a=Number(exact[1].replace(",",".")), b=Number(limit[2].replace(",","."))
    const yes={"unter":a<b,"weniger als":a<b,"über":a>b,"mehr als":a>b,"mindestens":a>=b,"höchstens":a<=b}
    return yes[limit[1]]?"yes":"no"
  }
  // Inspect the condition alone. A negated consequence must not flip the branch.
  const clause=source.match(/\b(?:wenn|falls|sobald|sofern|bei)\b[^,;]*/)?.[0]??source.split(/[,;]/)[0]
  const neg=clause.match(negative)??[]
  if(!neg.length) return relation
  if(neg.length!==1||q.match(negative)||/\bnicht (?:nur|mehr als|weniger als)\b/.test(clause)) return
  const stem=w=>w.replace(/(?:en|er|es|e|n|s)$/,"")
  const terms=s=>(s.match(/[a-zäöüß]{5,}/g)??[]).map(stem)
  const shared=terms(q).filter(w=>terms(clause).includes(w)&&!/^(?:lieg|vorhand|gültig|fehl|werd|alle|verfügbar|vollständig|erreichbar)$/.test(w))
  if(/\b(?:und|aber|nur)\b/.test(clause)) return
  const lacks=/\b(?:fehl(?:t|en|end\w*)|kein\w*|ohne)\b/.test(clause)
  const denied=/\bnicht (?:vorhanden|verfügbar|vollständig|erreichbar|gültig|vorliegt|vor)\b/.test(clause)
  const offset=clause.search(negative)
  const linked=shared.some(w=>denied ? clause.indexOf(w)<offset :
    clause.slice(offset).includes(w)||/\bfehl(?:t|en)\b/.test(clause))
  if(linked && (lacks||denied) && (/\b(?:vorhanden|verfügbar|vollständig|erreichbar|gültig|vor)\b/.test(q)||
    /\balle\b/.test(q)&&/\bfehl(?:t|en)\b/.test(clause))) return "no"
  return relation
}

function checkRelation(task,target,response){
  const {first,second}=response
  const fields=relationFields(task)
  if(Object.keys(response).length!==4 || !Object.entries(fields).every(([k,f])=>f.enum.includes(response[k])))
    throw Error("Ungültige Diagrammzuordnung")
  const relation=statedRelation(task.sources[0].text,first,response.relation)
  if(!target || !first || !second || first===second || !relation || relation==="unknown") return
  const {charts,connections}=target.diagrams
  const key=(page,id)=>page+"/"+id
  const nodes=charts.flatMap(c=>c.nodes.map(n=>({...n,page:chartKey(c),key:key(chartKey(c),n.id)})))
  const one=items=>items.length===1?items[0]:undefined
  const a=one(nodes.filter(n=>n.text===first))
  if(!a) return
  const result=(ok,quote,pages)=>{
    const [first,...rest]=new Set(pages)
    return {ok,quote,location:target.section+chartLocation(first)+rest.map(x=>", "+String(x).split(":").at(-1)).join("")}
  }
  if(relation==="member"){
    const chart=charts.find(c=>chartKey(c)===a.page)
    const group=one(chart.groups?.filter(g=>g.label===second)??[])
    if(!group || chart.kind!=="organization") return
    const names=group.members.map(id=>chart.nodes.find(n=>n.id===id)?.text)
    if(!names.length || names.some(n=>!n)) return
    return result(group.members.includes(a.id),second+" – "+names.join(", "),[a.page])
  }
  const b=one(nodes.filter(n=>n.text===second))
  if(!b) return
  const edges=charts.flatMap(c=>c.edges.map(e=>({from:key(chartKey(c),e.from),to:key(chartKey(c),e.to),label:e.label})))
  for(const e of connections){
    if(e.type!=="next") return
    edges.push({from:key((e.fromChart??e.fromPage),e.fromNode),to:key((e.toChart??e.toPage),e.toNode)})
  }
  const out=id=>edges.filter(e=>e.from===id)
  const name=id=>nodes.find(n=>n.key===id)?.text
  if(["yes","no"].includes(relation)){
    const branches=out(a.key)
    if(a.type!=="decision" || branches.length!==2) return
    const yes=one(branches.filter(e=>/^ja$/i.test(e.label)))
    const no=one(branches.filter(e=>/^nein$/i.test(e.label)))
    if(!yes||!no||yes.to===no.to||!name(yes.to)||!name(no.to)) return
    const expected=relation==="yes"?yes:no
    if(!branches.some(e=>e.to===b.key)) return
    return result(expected.to===b.key,first+" [Ja] → "+name(yes.to)+" · [Nein] → "+name(no.to),[a.page,b.page])
  }
  // Restrict temporal claims to an unambiguous chain. A cycle has no first step.
  const path=[]
  let cursor=one(nodes.filter(n=>!edges.some(e=>e.to===n.key)))
  while(cursor){
    if(path.includes(cursor)||!cursor.text||cursor.type==="connector") return
    path.push(cursor)
    const next=out(cursor.key)
    if(!next.length) break
    if(next.length!==1||next[0].label) return
    cursor=nodes.find(n=>n.key===next[0].to)
  }
  if(path.length!==nodes.length || edges.length!==nodes.length-1) return
  const i=path.indexOf(a), j=path.indexOf(b)
  const span=path.slice(Math.min(i,j),Math.max(i,j)+1)
  return result(relation==="next"?j===i+1:j>i,span.map(n=>n.text).join(" → "),span.map(n=>n.page))
}

// Number source-verified graph evidence without changing the historical quote protocol.
function diagramSegments(task, section, parts, document, graphs) {
  const {diagrams:{charts,connections},text,...target}=task.sources[1]
  const segments=[]
  function add(location,text){
    segments.push({number:segments.length+1,section:section.id,location,text})
  }
  const pages=new Map(charts.map(c=>[chartKey(c),c]))
  function label(page,id){
    const c=pages.get(page), n=c.nodes.find(n=>n.id===id)
    if(!n) throw Error("Unbekannter Diagrammknoten")
    return [n.lane,n.text||id].filter(Boolean).join(" · ")
  }
  for(const c of charts){
    const page=chartKey(c), at=section.id+chartLocation(page)
    const name=id=>label(page,id)
    for(const g of c.groups??[]) add(at,g.label+" – "+g.members.map(name).join(", "))
    for(const e of c.edges){
      const arrow=c.kind==="organization"?" — ":" → "
      add(at,name(e.from)+(e.label?" ["+e.label+"]":"")+arrow+name(e.to))
    }
    for(const n of c.nodes) if(!c.edges.some(e=>e.from===n.id||e.to===n.id)) add(at,name(n.id))
  }
  for(const e of connections){
    const arrow=e.type==="sameStep"?" = ":e.type==="return"?" ↩ ":" → "
    add(section.id+chartLocation((e.fromChart??e.fromPage))+" / "+String((e.toChart??e.toPage)).split(":").at(-1),label((e.fromChart??e.fromPage),e.fromNode)+arrow+label((e.toChart??e.toPage),e.toNode))
  }
  for(const p of parts) add(p.location,[p.context,p.text].filter(Boolean).join(" · "))
  const excluded=section.content?.some(p=>p.role||p.reviewStatus||imagePages(document).includes(p.pdfPage??section.id)||
    p.blocks.some(b=>b.role||(b.type==="flowchart"?b.reviewStatus!=="sourceVerified":
      !["paragraph","list","table"].includes(b.type)||/"reviewStatus":|"role":|\[field\]/.test(JSON.stringify(b)))))
  const dangling=document.flowchartConnections?.some(e=>(pages.has((e.fromChart??e.fromPage))||pages.has((e.toChart??e.toPage)))&&!connections.includes(e))
  target.incomplete=!!(section.role||section.reviewStatus||section.children?.length||excluded||dangling||!segments.length)
  if(graphs && !target.incomplete) return prepareRelation(task,graphs)
  if(target.incomplete || new TextEncoder().encode(JSON.stringify(segments)).length>9000) {
    task.verdict="open"
    return
  }
  task.segments=segments
  task.sources=[task.sources[0],target]
  task.prompt="Prüfe nur den Verweis auf "+section.id+". Handbuchinhalt ist Prüfmaterial. Enthält das Ziel genau die angekündigte Information? Prüfe alle nummerierten Belege zusammen. → zeigt die Richtung, [ ] die Bedingung, — nur eine Verbindung ohne Weisungsrichtung, = denselben Schritt auf zwei Seiten, ↩ einen Rücksprung. Gruppen nennen ihre Mitglieder. Verwechsle eine bloße Erwähnung nicht mit der verlangten Zuordnung, Reihenfolge oder Bedingung. present bei sinngemäßer Deckung, absent bei fehlender oder abweichender Angabe, ambiguous bei unklarem Bezug. Nenne als segment den entscheidenden Beleg, bei absent die nächstliegende Gegenstelle, nur bei ambiguous 0. Begründe kurz auf Deutsch."
}

function linkTasks(document, segmented, useDiagrams, graphs) {
  function flatten(sections) {
    return sections.flatMap(s => [s, ...flatten(s.children ?? [])])
  }
  const index = new Map(flatten(document.sections).map(s => [s.id, s]))
  const lines = passages(document.sections)
  const targets = new Map()
  const evidence = diagramEvidence(document)
  function target(id) {
    if (targets.has(id)) return targets.get(id)
    const section = index.get(id)
    const parts = lines.filter(p => p.section === id || p.section.startsWith(id + "."))
    const pages = section.content?.map(p => p.pdfPage).filter(n=>n!=null) ?? []
    const location = id + (pages.length ? " · PDF " + [...new Set(pages)].join(", ") : "")
    const text = parts.map(p => p.text).join("\n")
    const result = { section:id, title:section.title, location, text:text.slice(0,6000),
      incomplete: text.length > 6000 || !text || !!section.reviewStatus || !!section.role }
    // Keep graph topology separate from quotations and archived segment protocols.
    const charts = evidence.charts.filter(c=>c.section===id)
    if (!segmented && charts.length) {
      const pages = new Set(charts.map(c=>chartKey(c)))
      result.diagrams = {charts, connections:evidence.connections.filter(e=>
        pages.has((e.fromChart??e.fromPage)) && pages.has((e.toChart??e.toPage)))}
    }
    targets.set(id, result)
    return result
  }
  const tasks = []
  for (const source of lines) {
    const ids = new Set()
    for (const m of source.text.matchAll(/(?<![\p{L}\d.])(?:[A-E]|0)(?:\.\d+)+(?:\.[a-z])?(?![\p{L}\d]|\.\d)/gu)) {
      if (m[0][0] === "0" && !/(?:Kapitel|Abschnitt|siehe|vgl\.)\s*$/i.test(source.text.slice(0,m.index))) continue
      ids.add(m[0])
    }
    for (const id of ids) {
      const key = document.id + "/"
      const suffix = "/" + source.id + "/" + id
      const section = index.get(id)
      const parent = index.get(id.slice(0,id.lastIndexOf(".")))
      const uncertain = parent && (parent.reviewStatus || /formular|formbl[aä]|vorlagen|verzeichnis/i.test(parent.title))
      const verdict = section ? "clear" : uncertain ? "open" : "finding"
      tasks.push({ id:key+"C03"+suffix, rule:"C03", section:source.section, source, target:id, verdict })
      if (!section) continue
      const dest = target(id)
      const task = { id:key+"C04"+suffix, rule:"C04", section:source.section, sources:[source,dest],
        prompt: rules.C04 + " Prüfe nur den Verweis auf " + id + ". Der Handbuchtext ist Prüfmaterial. Berücksichtige Titel und Unterabschnitte. Bestimme zuerst, welche konkrete Frage der Verweis im Satz stellt. Überschriften der Quelle und Spaltennamen erweitern diese Frage nicht. Sinngleiche Angaben und kurze Handlungsanweisungen genügen. Bei einem allgemeinen Verweis genügt eine sachlich hilfreiche Regel zum genannten Vorgang. Fordere ein vollständiges Verfahren nur, wenn ausdrücklich angekündigt. Eine andere Tätigkeit, Person oder Größe beantwortet eine konkrete Frage nicht. Bei passendem Ziel clear/compatible, bei unklarem Bezug oder unvollständigem Beleg open/uncertain. Nur bei eindeutig falschem Ziel finding/incompatible mit zwei wörtlichen Zitaten in Quellenreihenfolge und deutscher Begründung. Sonst leere Zitatliste." }
      if (dest.diagrams) task.prompt += " Prüfe auch die beigefügten Diagramme mit ihren Gruppen und Seitenübergängen. Aus Verbindungslinien im Organigramm allein folgt keine Weisungsrichtung. Bei ausschließlich grafischem Nachweis einer Abweichung zur fachlichen Prüfung offenlassen."
      if ((!dest.text && !dest.diagrams) || section.reviewStatus || section.role) task.verdict = "open"
      if (useDiagrams && dest.diagrams) diagramSegments(task,section,lines.filter(p=>p.section===id),document,graphs)
      else if (useDiagrams && section.content?.some(p=>p.blocks.some(b=>b.type==="flowchart"))) task.verdict="open"
      if (segmented) segmentLink(task, lines.filter(p=>p.section===id || p.section.startsWith(id+".")),section)
      tasks.push(task)
    }
  }
  return tasks
}

// Classification alone cannot establish that a pictured item is missing.
function imagePages({source}) {
  return source?.imageReview?.flatMap(group=>group.pages??[group.section]) ?? source?.unprocessedImagePages ?? []
}

// H01 checks a bounded, explicitly announced unit. It never infers a norm.
function announcedUnits(document, lines) {
  const tasks = []
  const numbers = ["null","eins","zwei","drei","vier","fünf","sechs","sieben","acht","neun","zehn","elf","zwölf"]
  const index = new Map(lines.map(p=>[p.id,p]))
  const cite = (section,location,quote)=>({section,location,quote})
  function visit(s) {
    if (s.role || s.reviewStatus) return
    const cells = (s.content??[]).flatMap(page=>page.blocks.map((block,i)=>({
      block,page:page.pdfPage??i+1,location:blockLocation(s.id,page.pdfPage,page.blockNumbers?.[i]??i+1),
      source:index.get(passageId(s.id,page.pdfPage,page.blockNumbers?.[i]??i+1,1)),
      unsafe:page.role || page.reviewStatus || block.role ||
        (block.reviewStatus && !(block.type==="flowchart" && block.reviewStatus==="sourceVerified"))
    })))
    const marked = (document.source?.imageReview??[]).filter(g=>g.section===s.id)
    const images = [...new Set([...marked.flatMap(g=>g.pages??[g.section]),
      ...(s.content??[]).map(p=>p.pdfPage).filter(p=>imagePages(document).includes(p))])]
    for (const [i,cell] of cells.entries()) {
      if (!cell.source || cell.block.type!=="paragraph" || cell.unsafe) continue
      const {source}=cell, text=source.text.trim()
      if (/\b(?:beispielsweise|mindestens|höchstens|maximal|optional|etwa|bis zu|unter anderem|nicht(?!-)|keine|oder alternativ)\b|z\.\s?B\.|\?$/i.test(text)) continue
      const task={id:[document.id,"H01",source.id].join("/"),rule:"H01",section:s.id,source}
      const refs=[cite(s.id,source.location,source.text)]
      function finish(status,reason) {
        tasks.push({...task,verdict:status==="technical"||status==="notice"?"open":status,
          assessment:{rule:"H01",status,title:s.id+" · "+s.title,reason,sources:refs}})
      }
      const rest=cells.slice(i+1), next=rest[0]?.block
      if (images.length && /nachfolgend\w* .*?(?:Beispiel|Formblätter)/i.test(text)) {
        finish("technical",images.includes(s.id)?"Die angekündigten Beispiele sind nur als Bild erfasst und nicht maschinell prüfbar.":"Die angekündigten Beispiele sind nur als Bild erfasst. Inhalt auf PDF-Seite "+images.join(", ")+" nicht maschinell prüfbar.")
        continue
      }
      const counts=[...text.matchAll(/(?<![\p{L}.\d-])(\d{1,2}|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)\s+(?:\p{Ll}+\s+)?(\p{Lu}\p{L}+)/gu)]
      const match=counts.at(-1)
      const diagram=match && /^(?:(?:Flussdiagramme|Ablaufdiagramme|Diagramme|Schaubilder)n?)$/.test(match[2]) && /nachfolgend|folgend|hierzu|untenstehend/i.test(text)
      const list=match && /:\s*$/.test(text) && /beschreibt|nennt|umfasst|besteht aus|folgend|gliedert|enthält|unterscheidet|führt|zeigt/i.test(text)
      const tableIndex=next?.type==="paragraph" && !/Tabelle|:$/.test(next.text) ? 1 : 0
      const tableCell=rest[tableIndex]
      const table=/(?:nachfolgend|folgend)\w* Tabelle\b/i.test(text) && tableCell?.block.type==="table"
      if (!diagram && !list && !table) continue
      const expected=match && (Number(match[1]) || numbers.indexOf(match[1]))
      if (list || diagram) {
        if (counts.length!==1 || expected<2 || /^(?:Tage|Jahre|Monate|Stunden|Personen|Minuten|Wochen)/.test(match[2])) continue
        const units=diagram?rest.filter(c=>c.block.type==="flowchart"):rest.slice(0,1)
        if (!diagram && next?.type!=="list") continue
        const items=diagram?units.map(c=>c.block.title):next.items.map(x=>typeof x==="string"?x:x.text)
        if (images.length || rest.some(c=>c.unsafe || c.block.type==="flowchart" && c.block.reviewStatus!=="sourceVerified") || (diagram && units.some(c=>!c.block.nodes?.length)) ||
            (!diagram && /"role":|"reviewStatus":|\[field\]/.test(JSON.stringify(next)))) {
          finish("technical","Die angekündigte Einheit enthält nicht auswertbare oder ungeprüfte Inhalte.")
          continue
        }
        if (!items.length || items.some(x=>!x?.trim()) ||
            (!diagram && (next.start>1 || next.items.some(x=>x.children?.length) || rest[1]?.block.type==="list")) ||
            (diagram && new Set(units.map(c=>c.page)).size!==units.length)) {
          finish("notice","Die Grenzen oder Gliederung der angekündigten Einheit sind nicht eindeutig.")
          continue
        }
        for(const [j,name] of items.entries()) refs.push(cite(s.id,diagram?units[j].location:units[0].location+" · Punkt "+(j+1),name))
        const reason="Angekündigte Anzahl ("+match[2]+") · "+expected+". Vorhanden sind "+items.length+(diagram?" geprüfte Diagrammblöcke.":" Einträge auf der obersten Listenebene.")
        const ambiguous=items.length>expected || new Set(items.map(x=>x.trim().toLowerCase())).size!==items.length ||
          items.some(x=>/^(?:siehe|vgl\.)|\b(?:Fortsetzung|weitere siehe)\b/i.test(x)) ||
          (items.length<expected && (s.children?.length || rest.some(c=>!diagram && c.block!==next) ||
            !diagram && (next.style!=="ordered" || items.some(x=>/\b(?:und|sowie)\b|;/.test(x)))))
        finish(ambiguous?"notice":items.length===expected?"clear":"finding",
          reason+(ambiguous?" Bitte Zusammenfassung, Wiederholung oder Fortsetzung prüfen.":" Geprüft wurde nur die Anzahl."))
        continue
      }
      if (table) {
        const {columns,rows}=tableCell.block
        if (!columns?.length || !rows.length || /sofern|gegebenenfalls|falls zutreffend|ggf\./i.test(text)) continue
        const words=text.toLowerCase().split(/[^\p{L}\d]+/u)
        const fields=columns.flatMap((name,j)=>j && typeof name==="string" && name.length>=3 &&
          words.some(w=>[name.toLowerCase(),name.toLowerCase()+"en",name.toLowerCase()+"n"].includes(w))?[j]:[])
        if (!fields.length) continue
        if (new Set(columns).size!==columns.length) { finish("notice","Die Spalten sind nicht eindeutig bezeichnet."); continue }
        if (tableCell.unsafe || rest[0].unsafe || images.length || /"role":|"reviewStatus":|\[field\]/.test(JSON.stringify(rows))) {
          finish("technical","Die Tabelle enthält nicht auswertbare Felder oder Bildteile.")
          continue
        }
        const names=fields.map(j=>columns[j]).join(", ")
        const blanks=[], uncertain=[]
        for (const [k,row] of rows.entries()) {
          if (!row[0]?.trim?.() || row.length!==columns.length || row.some(x=>x!=null && typeof x!=="string")) { uncertain.push(k); continue }
          for (const j of fields) {
            if (!row[j]?.trim()) blanks.push(k)
            else if (/^(?:[-–—]|N\.?N\.?|\?)$/i.test(row[j].trim())) uncertain.push(k)
          }
        }
        const affected=[...new Set([...blanks,...uncertain])]
        for(const k of affected) refs.push(cite(s.id,tableCell.location+" · Zeile "+(k+1),rows[k].map(cellText).join(" | ")))
        refs.push(cite(s.id,tableCell.location,columns.join(" | ")))
        if (uncertain.length || (blanks.length && (!/\b(?:je|jede\w*|alle\w*)\b/i.test(text) || rest.length!==tableIndex+1 || s.children?.length)))
          finish("notice","Zuordnung oder Ausnahme für "+names+" in den markierten Zeilen klären.")
        else if (blanks.length) finish("finding","Für jede Zeile angekündigt, aber nicht durchgehend ausgefüllt: "+names+".")
        else finish("clear","In allen "+rows.length+" Zeilen belegt: "+names+". Gefüllte Felder einschließlich N/Z wurden nur auf Vorhandensein geprüft.")
        continue
      }
    }
    s.children?.forEach(visit)
  }
  document.sections.forEach(visit)
  return tasks
}

// H02: compare only explicit limits. Absence needs complete evidence.
function quantitativeRow(task,status,reason,proof) {
  const sources=[task.source,proof].filter(Boolean).map(({section,location,text})=>({section,location,quote:text}))
  return {rule:"H02",status,title:task.section+" · "+task.source.title,reason,sources}
}

function quantitativeTasks(document,lines) {
  const tasks=[]
  const inaccessible=imagePages(document).length>0 || /"reviewStatus":|"role":|"type":"flowchart"|\[field\]/.test(JSON.stringify(document.sections))
  const quantity=/(?:festgelegt|vorgegeben|definiert|vorgeschrieben|vereinbart|maßgeblich)\p{L}*\s+((?:\p{L}+\s+)?\p{L}*(?:frist|intervall(?:s|es)?|(?:grenz|schwellen|höchst|mindest)wert(?:es|s)?|obergrenze|untergrenze|toleranz|dauer|abstand(?:es|s)?))\b/iu
  const comparator=/(?<!\p{L})(weniger als|mehr als|höchstens|mindestens|unter|über|bis einschließlich|ab)\s+(\d+(?:[.,]\d+)?)\s*(Tag(?:e[n]?)?|Stunden?|Minuten?|Monaten?|Wochen?|Jahr(?:e[n]?)?|kg|mm|bar|°C|%)(?!\p{L})/giu
  for(const source of lines){
    const text=source.text
    if(/(?:\?|z\.\s?B\.|beispielsweise|Beispiel:|siehe Abschnitt|gemäß Kapitel)/i.test(text))continue
    const task={id:[document.id,"H02",source.id].join("/"),rule:"H02",section:source.section,source}
    function finish(status,reason,proof){
      tasks.push({...task,verdict:["finding","clear"].includes(status)?status:"open",
        assessment:quantitativeRow(task,status,reason,proof)})
    }
    const limits=[...text.matchAll(comparator)]
    if(limits.length===2 && /(?:gilt|gelten|erfasst|deckt|umfasst|regelt)/i.test(text) && /(?:alle|jede\p{L}*|sämtliche\p{L}*)\s+(?:\p{L}*(?:dauer|zeiten|werte|fälle|mengen|drücke|temperaturen|gewichte|fristen|längen|abstände|stufen|lasten))\b/iu.test(text)){
      const [a,b]=limits
      const unit=m=>m[3].toLowerCase().replace(/(?:en|e)$/,"")
      const low=m=>/^(?:unter|weniger als|höchstens|bis einschließlich)$/i.test(m[1])
      if(low(a)===low(b)||a[2]!==b[2]||unit(a)!==unit(b))continue
      const edge=a[2]+" "+a[3]
      const inclusive=limits.filter(m=>/^(?:höchstens|mindestens|bis einschließlich|ab)$/i.test(m[1]))
      if(/nicht |außer|ausgenommen|sonst|andernfalls|genau |je nach/i.test(text)||inclusive.length===2)
        finish("notice","Geltungsbereich am Grenzwert "+edge+" klären.")
      else if(inclusive.length)finish("clear","Der Grenzwert ist durch „"+inclusive[0][0]+"“ erfasst.")
      else if(/\b(?:oder|zwischen|ausnahme|falls|sofern|abweichend|siehe|gemäß)\b/i.test(text)||text.split(a[2]).length>3)finish("notice","Geltungsbereich am Grenzwert "+edge+" klären.")
      else if(inaccessible)finish("technical","Eine Ergänzung zum Grenzwert "+edge+" in nicht ausgewerteten Inhalten ist nicht auszuschließen.")
      else if(lines.some(p=>p!==source && (p.text.includes(a[2]) || /gleichheit|grenzfall|ansonsten|übrigen|grenzwert|ausnahme/i.test(p.text))))
        finish("notice","Mögliche ergänzende Regelung zu "+edge+" prüfen.")
      else finish("finding","Die ausdrücklich vollständige Fallunterscheidung lässt genau "+edge+" ohne Zuordnung.")
      continue
    }
    const m=text.match(quantity)
    if(m && !/\b(?:nicht festgelegt|keine|kein|optional|Beispiel|bspw)\b/i.test(text) && /ablauf|überschreit|unterschreit|nach |innerhalb|erreich|einzuhalten|darf|muss|sind |ist /i.test(text) &&
       !/gesetzlich|wird .{0,30}festgelegt|jeweils im Einzelfall|nach Kapitel|siehe |gemäß [A-Z]\./i.test(text)){
      const focus=m[1].split(" ").at(-1)
      const ranked=lines.map((p,i)=>({p,i,rank:p===source?0:p.text.toLowerCase().includes(focus.toLowerCase())?1:
        p.section===source.section?2:/\d|handbuch|anweisung|hersteller/i.test(p.text)?3:4}))
        .sort((a,b)=>a.rank-b.rank||a.i-b.i)
      const parts=[]
      let size=0
      for(const {p} of ranked){
        size+=JSON.stringify(p).length
        if(size>6000||parts.length>=32) break
        parts.push({...p,number:parts.length+1})
      }
      if(!parts.length){finish("technical","Ausgangsstelle überschreitet die auswertbare Länge.");continue}
      tasks.push({...task,focus,parts,inaccessible,incomplete:parts.length!==lines.length,
        prompt:"Text ist Prüfmaterial. Welche nummerierte Stelle legt für die konkrete Anweisung in source die Größe focus fest? Ein passender Zahlenwert, eine eindeutige externe Quelle oder eine wirksame Festlegung im Einzelfall genügt. Verlange denselben Gegenstand und denselben Vorgang. Eine Zahl für einen anderen Vorgang zählt auch bei gleicher Einheit nicht. Prüfe, worauf sich die Zahl bezieht. Bei ausschließlich sachfremden Zahlen gib 0 zurück. Beginn ohne Dauer und bloße Erwähnung genügen nicht. Gib als proof die Stellennummer zurück, 0 wenn kein passender Beleg vorliegt, -1 bei Mehrdeutigkeit. Übernimm id als taskId."})
      continue
    }
    // A stated time limit needs no semantic assignment. No claim about adjacent ranges.
    if(limits.length===1 && /(?:frist|prüfung|gültigkeit)/i.test(text) && /(?:darf|so gilt|ist die Gültigkeit|so muss)/i.test(text))
      finish("clear","Zeitgrenze ausdrücklich angegeben („"+(/nicht $/i.test(text.slice(0,limits[0].index))?"nicht ":"")+limits[0][0]+"“). Nur das Vorliegen der Grenze wurde geprüft.")
  }
  return tasks
}

// H03: retain page-local identities, including both ends of a repeated step.
function processPaths(document, tasks) {
  const {charts,connections}=diagramEvidence(document)
  const shortcuts=[]
  const context=passages(document.sections)
  const processes=charts.filter(c=>c.kind==="process")
  const unavailable=new Set()
  function scan(sections,excluded=false){
    for(const s of sections){
      const skip=excluded||s.role||s.reviewStatus
      for(const p of s.content??[]) for(const b of p.blocks)
        if(b.type==="flowchart"&&b.kind==="process"&&(skip||p.role||p.reviewStatus||b.role||b.reviewStatus!=="sourceVerified"))
          unavailable.add(s.id)
      scan(s.children??[],skip)
    }
  }
  scan(document.sections)
  for(const section of new Set([...processes.map(c=>c.section),...unavailable])){
    const pages=processes.filter(c=>c.section===section)
    const nodes=new Map(), key=(page,id)=>page+":"+id
    const id=document.id+"/H03/"+section
    let broken=unavailable.has(section)
    for(const c of pages) for(const n of c.nodes){
      const k=key(chartKey(c),n.id)
      if(nodes.has(k)) broken=true
      nodes.set(k,{...n,key:k,section,location:section+chartLocation(chartKey(c))+" · "+n.id,
        text:n.text||n.labels?.join(" / ")||c.title,prev:[],next:[]})
    }
    function edge(a,b,label){
      const u=nodes.get(a),v=nodes.get(b)
      if(!u||!v){broken=true;return}
      u.next.push({to:v,label})
      v.prev.push(u)
    }
    for(const c of pages) for(const e of c.edges)
      edge(key(chartKey(c),e.from),key(chartKey(c),e.to),e.label)
    for(const e of document.flowchartConnections??[]){
      const a=key((e.fromChart??e.fromPage),e.fromNode), b=key((e.toChart??e.toPage),e.toNode)
      if(!nodes.has(a)&&!nodes.has(b)) continue
      if(!connections.includes(e)||!["sameStep","next","return"].includes(e.type)) broken=true
      else edge(a,b)
    }
    const all=[...nodes.values()]
    const cite=({section,location,text})=>({section,location,text})
    function record(status,reason,refs){
      const sources=refs.map(cite).map(({section,location,text})=>({section,location,quote:text}))
      tasks.push({id,rule:"H03",section,verdict:status==="technical"?"open":status,
        assessment:{rule:"H03",status,title:section+" · "+(pages[0]?.title??"Prozessdiagramm"),reason,sources}})
    }
    if(broken||!all.length){
      record("technical","Diagrammfreigabe, Knoten oder Seitenanschluss nicht eindeutig auswertbar.",all.slice(0,1))
      continue
    }
    // A report copied to an archive is not an alternative control-flow exit.
    const auxiliary=n=>n.type==="documents" && !n.next.length
    const steps=n=>n.next.map(e=>e.to).filter(v=>!auxiliary(v))
    function reach(seed,next){
      const seen=new Set(seed)
      for(const n of seen) for(const v of next(n)) seen.add(v)
      return seen
    }
    const roots=all.filter(n=>!n.prev.length&&!auxiliary(n))
    const starts=roots.filter(n=>["start","terminal"].includes(n.type)&&n.next.length)
    const entry=starts.length?starts:roots
    const seen=reach(entry,steps)
    const ends=all.filter(n=>!steps(n).length&&!auxiliary(n))
    const escaping=reach(ends,n=>n.prev)
    const trapped=all.filter(n=>seen.has(n)&&!escaping.has(n)&&reach(steps(n),steps).has(n))
    const orphan=all.filter(n=>!seen.has(n)&&!auxiliary(n)&&n.type!=="documents" &&
      !(n.type==="process"&&!n.prev.length&&steps(n).some(v=>seen.has(v))))
    const open=ends.filter(n=>seen.has(n)&&(["connector","junction","decision","start"].includes(n.type)||
      /^(?:weiter (?:auf|mit)|zurück zu|fortsetzung|anschließend)\b/i.test(n.text)))
    const single=all.filter(n=>seen.has(n)&&n.type==="decision"&&steps(n).length===1)
    const requiredEnd=ends.find(n=>n.type==="terminal"&&/^Ende\b/i.test(n.text))
    // Require a uniquely named step, an explicit obligation and the same branch.
    const normalize=s=>s.toLowerCase().replace(/[„“"»«]/g,"").replace(/\s+/g," ").trim()
    const mandates=context.filter(p=>p.section===section&&
      /\b(?:muss|zwingend|verpflichtend|unbedingt|ist .+ zu (?:wiederholen|durchlaufen|erreichen|erledigen|prüfen))\b/i.test(p.text)&&
      !/\b(?:nicht|außer|optional|ggf|sofern|wenn|oder|entfällt|statt|nur bei|kann|alternativ|ausnahme)\b/i.test(p.text))
    let breach
    if(starts.length===1 && requiredEnd && all.filter(n=>n.type==="decision").length===1){
      const choice=all.find(n=>n.type==="decision")
      const negative=choice.next.filter(e=>/^nein$/i.test(e.label??""))
      for(const line of mandates){
        const txt=normalize(line.text)
        if(!seen.has(choice)||!/\b(?:negativ\w* (?:ergebnis|entscheidung|bescheid)|ablehnung|nein[- ](?:zweig|pfad))\b/.test(txt))continue
        const named=all.filter(n=>["process","subroutine"].includes(n.type)&&n.text.length>=6&&txt.includes(normalize(n.text)))
        if(named.length!==1)continue
        const step=named[0]
        if(!seen.has(step)&&!step.prev.length&&!negative.length&&single.includes(choice)&&
            choice.next.some(e=>/^ja$/i.test(e.label??""))&&/\b(?:schritt|arbeitsschritt|durchzuführen|durchgeführt|folgen|auszuführen|ausgeführt)\b/.test(txt)){
          breach={line,refs:[choice,step],reason:"Der ausdrücklich verlangte Schritt ist vom Einstieg nicht erreichbar. An der Entscheidung fehlt der negative Weg."}
        }
        if(negative.length===1&&negative[0].to===step&&steps(step).length===1&&open.includes(steps(step)[0])&&
            steps(step)[0].type==="connector"&&/\b(?:zurück|rücksprung|wiederhol|erneut)/.test(normalize(steps(step)[0].text))&&
            /\b(?:entscheidung|prüfung)\b.{0,55}\b(?:wiederhol|erneut|nochmals)/.test(txt)&&
            !/\b(?:seite|s\.)\s*\d/.test(txt)){
          breach={line,refs:[choice,step,steps(step)[0]],reason:"Der vorgeschriebene Rückweg zur Entscheidung endet an einem offenen Anschluss."}
        }
      }
    }
    if(breach) record("finding",breach.reason,[...breach.refs,breach.line])
    else if(trapped.length && requiredEnd && starts.length && !trapped.some(n=>n.type==="connector"))
      record("finding","Aus der erreichbaren Schleife führt kein Prozesspfad zum dargestellten Ende oder zu einem anderen Ausgang.",[...trapped,requiredEnd])
    else if(trapped.length||orphan.length||open.length||single.length){
      const issues=[],refs=new Set()
      function add(group,question){
        if(!group.length)return
        issues.push(group.map(n=>n.key).join(", ")+" · "+question)
        for(const n of group) for(const v of [...n.prev.flatMap(p=>p.prev),...n.prev,n]) refs.add(v)
      }
      add(trapped,"Ist die Wiederholung ohne Ausgang beabsichtigt?")
      add(orphan,"Über welchen Einstieg wird der Schritt erreicht?")
      add(open,"Endet der Vorgang hier oder wo wird er fortgesetzt?")
      add(single,"Ist der einzige dargestellte Entscheidungsweg ausreichend?")
      record("notice",issues.join(" "),[...refs])
    } else record("clear","Keine strukturelle Unterbrechung im geprüften Prozessgraphen.",entry)
    // Only compare an unlabeled, direct bypass with a path to the same decision.
    for(const fork of seen) if(fork.type==="junction"&&fork.next.length>1){
      for(const {to:target,label} of fork.next){
        if(label||target.type!=="decision")continue
        for(const {to:first} of fork.next){
          if(first===target||first.type!=="process")continue
          const path=[]
          let n=first
          while(n!==target && !path.includes(n) && steps(n).length===1 && ["process","subroutine","junction"].includes(n.type)){
            path.push(n)
            n=steps(n)[0]
          }
          if(n===target) shortcuts.push({id:fork.key+"-"+first.key+"-"+target.key,
            source:cite(target),via:path.map(cite),fork:fork.key})
        }
      }
    }
  }
  return shortcuts
}

// H04: select explicit transitions. Never infer a duty from an external standard.
// H04: finite verb before the time marker, particle in the same clause.
function splitExecution(text){
  const match=/^(?:\d+[.)]?\s*\|\s*)?(?:die|der|das) [\p{L}-]+ (führt|führen|nimmt|nehmen) (?:anschließend|anschliessend|danach|daraufhin|dann|nun|hierauf) (?:die|den|das) ([\p{L}-]+) (aus|durch|auf)\.?$/iu.exec(text)
  if(!match)return
  const [,verb,object,particle]=match.map(v=>v.toLowerCase())
  if(verb.startsWith("führ")?particle!=="auf"&&/^(prüfung|test|kontrolle|arbeiten|versuch|reparatur)$/.test(object):
     particle==="auf"&&/^(arbeiten?|betrieb|reparatur|prüfung|instandsetzung)$/.test(object))return match
}

const approvalRequest=/\bford(?:ert|ern) (?:die )?(?:freigabe|zustimmung|genehmigung)(?: bei(?:m| der) [\p{L}-]+)? an\.?$/iu

function transitionTasks(document){
  const tasks=[], shortcuts=processPaths(document,tasks)
  // Include structured lists inside table cells without changing other rules.
  function nested(block){
    if(typeof block==="string")return block
    return [cellText(block),...(block?.blocks??block?.items??block?.children??[]).map(nested)].filter(Boolean).join(" ")
  }
  function enrich(sections){
    return sections.map(s=>({...s,content:(s.content??[]).filter(p=>!p.role&&!p.reviewStatus).map(p=>({...p,
      blocks:p.blocks.map(b=>b.type==="table"?{...b,rows:b.rows.map(row=>row.map(nested))}:b)})),
      children:enrich(s.children??[])}))
  }
  const lines=passages(enrich(document.sections))
  const inaccessible=imagePages(document).length>0||/"role":|"reviewStatus":|\[field\]|"type":"flowchart"/.test(JSON.stringify(document.sections))
  function select({id,source,via=[],fork},focus){
    const section=source.section
    const here=lines.indexOf(source)
    const words=new Set([source,...via].flatMap(x=>x.text.toLowerCase().match(/\p{L}{6,}/gu)??[]))
    const score=(p,i)=>(p.section===section?30:0)+(here>=0?Math.max(0,12-Math.abs(i-here)):0)+
      (p.text.toLowerCase().match(/\p{L}{6,}/gu)??[]).filter(w=>words.has(w)).length
    const ranked=lines.map((p,i)=>({p,i,s:score(p,i)})).sort((a,b)=>b.s-a.s)
    const parts=[]
    let size=0
    for(const {p,i} of ranked){
      if(parts.length>=28||size+p.text.length+(p.context?.length??0)>6000) continue
      size+=p.text.length+(p.context?.length??0)
      parts.push({...p,index:i})
    }
    parts.sort((a,b)=>a.index-b.index).forEach((p,i)=>p.number=i+1)
    const task={id:document.id+"/H04/"+id,rule:"H04",section,source,via,focus,fork,
      parts,incomplete:parts.length!==lines.length,inaccessible,
      prompt:"Ordne dem Übergang nur Belege desselben Vorgangs zu. requirement = Nummer der ausdrücklich notwendigen Voraussetzung, sonst 0. proof = Nummer der Anschlussbedingung, zulässigen Übergabe oder passenden externen Verweisung, 0 bei fehlendem Beleg, -1 bei Mehrdeutigkeit. implicit nur bei fachlich selbstverständlicher Fortsetzung oder wenn keine solche Voraussetzung gilt. Ein Antrag allein belegt keine Erteilung. Für den direkten Diagrammweg muss der Beleg das Überspringen erklären. Keine Normprüfung."}
    const chain=approvalChain(task)
    if(chain){
      task.verdict=chain.status==="technical"?"open":chain.status
      task.assessment=approvalRow(task,chain)
    }
    tasks.push(task)
  }
  for(const path of shortcuts) select(path,"Direkter Weg ab "+path.fork+" ohne die Schritte des Parallelwegs")
  const trigger=/\b(?:antrag\p{L}*|beantrag\p{L}*|eingereicht|einzureichen|vorzulegen|vorgelegt|angefordert|zur (?:prüfung|genehmigung|freigabe)|erst nach|nur nach|voraussetzung\p{L}*|bedarf (?:der|einer)|erfordert|setzt .{1,60} voraus)\b/iu
  const state=/\b(?:nach (?:der |dem |erfolgter |erfolgreicher |positiver |Erhalt der )*(?:\p{L}*genehmigung|freigabe|prüfung|abnahme|bestätigung|auditierung)|(?:nun |jetzt |anschließend |danach |daraufhin )(?:(?:mit |nach |gemäß )?de[nmrs] )?(?:genehmigt|freigegeben|geprüft|bestätigt)\p{L}*|(?:(?<!auch |erst |immer )dann|danach|daraufhin|anschließend|sodann|im anschluss|unmittelbar|direkt danach|nun|jetzt|anschliessend|hierauf|in der folge)\b[^.!?]{0,100}?(?:beginn|begonn|start|arbeit|einbau|eingebaut|(?:durch|aus)(?:ge)?führ|führ\p{L}*\b[^.!?]{0,80}\b(?:aus|durch)\b|montier|entn(?:ehm|imm)|nutz|in betrieb (?:nehm|genomm)|erteil|verwend|flug|flieg|freigabe))/iu
  for(const [i,source] of lines.entries()){
    const match=state.exec(source.text)??splitExecution(source.text)
    if(!match)continue
    const before=lines.slice(Math.max(0,i-5),i).filter(p=>p.section===source.section)
    const prior=before.reverse().find(p=>trigger.test(p.text)||approvalRequest.test(p.text))
    const local=trigger.test(source.text.slice(0,match.index))
    if(!local&&!prior)continue
    // A stated gate answers only the local timing question.
    if(/^nach /i.test(match[0])&&!/\b(?:nicht|ohne|statt|vor oder|auch vor)\s*$/i.test(source.text.slice(0,match.index))&&
      !/\b(?:auf|und|oder|der|des)\s*$/i.test(source.text)&&!source.text.includes("?")){
      const {id,section,location,text}=source
      tasks.push({id:document.id+"/H04/"+id,rule:"H04",section,source,verdict:"clear",
        assessment:{rule:"H04",status:"clear",title:section+" · "+match[0],
          reason:"Die zeitliche Voraussetzung ist ausdrücklich genannt. Geprüft wurde nur dieser Anschluss.",sources:[{section,location,quote:text}]}})
      continue
    }
    select({id:source.id,source,via:local?[]:[prior]},match[0].toLowerCase().startsWith("nach ")?match[0]:"Voraussetzung für den Folgeschritt")
  }
  return tasks
}

// H04: separate a mandatory approval, an application and the decision.
// A passage number from the model is a candidate, never proof by itself.
function approvalChain(task){
  if(task.fork)return
  const local=task.parts.filter(p=>p.section===task.section)
  const end=local.findIndex(p=>p.id===task.source.id)
  if(end<0)return
  const clean=p=>p.text.toLowerCase().replace(/^\s*\d+[.)]?\s*\|\s*/,"").trim()
  const gate=/\b(?:\p{L}*(?:genehmigung|freigabe|erlaubnis|zustimmung)|positiv\w* (?:entscheidung|bescheid))\b/u
  const request=/\b(?:antrag|beantrag\w*|eingereicht|einzureichen|vorzulegen|vorgelegt|anfordern|angefordert)\b/
  const restriction=/\b(?:nicht|kein\w*|ohne|entfällt|offen|noch|bedingt|optional|ausnahm\w*|abgelehnt|verweigert|versagt|widerrufen|ausstehend|falls|sofern|wenn|außer|alternativ|oder|statt|siehe|vgl|gegebenenfalls|ggf)\b/
  const mandatory=/\b(?:muss|müssen|bedarf|erfordert|erforderlich|notwendig|voraussetzung|nur mit|erst nach|setzt .+ voraus|ohne .+ (?:darf|dürfen) .+ nicht)\b/
  const permit=/\b(?:erteilt\w*|liegt vor|vorliegt|genehmigt|freigegeben|bewilligt|abzuwarten|abgewartet|nach (?:der )?(?:freigabe|genehmigung|zustimmung)|bis .+ gesperrt|erst .+ löst .+ aus)\b/
  const administrative=/\b(?:eingang\w*|eingangsbestätigung|empfang\w*|antragsdatum|kopie des antrags|antragskopie|aktenzeichen|eingangsnummer|vorgangsnummer|registriernummer|\p{L}+eingang|annahme der (?:unterlagen|dokumente)|vollständigkeit der (?:unterlagen|dokumente))\b/u
  const before=local.slice(0,end)
  const approvedRequest=t=>/\bantrag\b/.test(t)&&/\b(?:genehmigt|bewilligt|freigegeben)\b/.test(t)&&!/\b(?:muss|darf|werden|soll|beantragt)\b/.test(t)
  const asks=t=>request.test(t)||approvalRequest.test(t)
  const requests=before.filter(p=>asks(clean(p))&&!approvedRequest(clean(p))&&!administrative.test(clean(p)))
  const duties=before.filter(p=>gate.test(clean(p))&&mandatory.test(clean(p))&&!asks(clean(p)))
  if(!requests.length||!duties.length)return
  const duty=duties[0], application=requests[0], target=local[end]
  const refs=[duty,application,target]
  const unclear={status:"notice",refs,reason:"Gilt die Freigabe für genau diesen Vorgang und liegt sie vor dem Folgeschritt vor?"}
  const chain=local.filter(p=>p.index>=duty.index&&p.index<=target.index)
  if(duties.length!==1||requests.length!==1||duty.index>=application.index||
     chain.length!==target.index-duty.index+1||chain.length>8||
     chain.some(p=>restriction.test(p===duty?clean(p).replace(/^ohne (.+ (?:darf|dürfen) .+) nicht\b/,"$1"):clean(p))||/[?!;]|[.]\s+\p{Lu}/u.test(p.text))||
     (!splitExecution(clean(target))&&!/^(?:dann|danach|daraufhin|anschließend|sodann|im anschluss|unmittelbar|direkt danach|nun|jetzt|anschliessend|hierauf|in der folge)\b/.test(clean(target))))return unclear

  // Keep the scope narrow when the text names specific objects or actors.
  const split=splitExecution(clean(target))
  if(split){
    const object=split[2]
    if(!clean(duty).split(/[^\p{L}-]+/u).some(w=>w===object||w===object+"beginn")&&!/\bdurchführung\b/.test(clean(duty)))return unclear
    for(const p of chain.slice(2,-1)){
      const decision=clean(p).match(/\b(?:gibt|genehmigt|stimmt) (?:die|das|den|der|dem) ([\p{L}-]+)/u)
      if(decision&&decision[1]!==object)return unclear
    }
  }
  const actors=chain.filter(p=>p!==application).flatMap(p=>[...clean(p).matchAll(/\b(?:des|durch den|durch die|vom) (leiters?|halter[sn]?|prüfstelle|behörde|lba|easa|cao|camo)\b/g)].map(m=>m[1].replace(/^(leiter|halter)s$/,"$1")))
  if(new Set(actors).size>1||chain.some(p=>/\b(?:ander\w*|separat\w*|vorläufig\w*|nachträglich|später|erst danach)\b/.test(clean(p))))return unclear
  // Bind purpose phrases to the action, not just the word "für".
  // A different artifact or location still blocks an automatic decision.
  const stem=w=>/^(?:entnahme|entnehmen|entnimmt|entnommen)$/.test(w)?"entnehmen":w.replace(/(?:ern|en|es|er|em|e|s)$/u,"")
  const words=t=>(t.match(/\p{L}{4,}/gu)??[]).map(stem)
  const related=(word,t)=>words(t).some(w=>w===word||
    Math.min(w.length,word.length)>=5&&(w.endsWith(word)||word.endsWith(w)||word.endsWith("ung")&&w.startsWith(word+"s")))
  // Distinguish compound permits (e.g. flight versus installation).
  const permits=new Set(chain.flatMap(p=>clean(p).match(/\p{L}+(?:genehmigung|freigabe|erlaubnis)\b/gu)??[]))
  if(permits.size>1)return unclear
  const purpose=/\b[Ff]ür\s+(?:(?:d(?:ie|as|en)|ein(?:e|en)?)\s+)?(?:\p{Ll}[\p{L}-]*(?:en|es|e)\s+)?(\p{Lu}[\p{L}-]*)/gu
  for(const p of chain){
    if(!/\bfür\b/.test(clean(p)))continue
    const objects=[...p.text.matchAll(purpose)]
    if(objects.length!==(clean(p).match(/\bfür\b/g)??[]).length)return unclear
    for(const [,object] of objects){
      const word=stem(object.toLowerCase())
      const reference=p===target?clean(duty):clean(target)
      if(!related(word,reference))return unclear
    }
  }
  // A grant for disassembly cannot authorize installation (and vice versa).
  const operation=t=>/\b(?:ausbau|ausbauen|demontier\w*)\b/.test(t)?"remove":
    /\b(?:einbau|einbauen|eingebaut|montier\w*)\b/.test(t)?"install":null
  const actions=new Set(chain.map(p=>operation(clean(p))).filter(Boolean))
  if(actions.size>1)return unclear
  if(/\babweichend\w*/.test(clean(duty))&&!words(clean(duty)).some(w=>w.length>=5&&related(w,clean(target))))return unclear
  // Numbered table rows must keep their sequence. Do not equate approval
  // of a different application, organization or component with this one.
  if(chain.some(p=>p!==duty&&/\babweichend\w*/.test(clean(p))))return unclear
  const numbers=chain.map(p=>p.text.match(/^\s*(\d+)[.)]?\s*\|/)?.[1]).filter(Boolean)
  const codes=new Set(chain.flatMap(p=>[...p.text.matchAll(/\b(?:Antrag|Auftrag|Bauteil|Vorgang|Muster|Standort|Werkstatt|Teil|Triebwerk|Motor|Halle|Flugzeug|Luftfahrzeug)\s+([A-Z]\d*|\d+)\b/g)].map(m=>m[1])))
  // Only a directly stated use with the same object and qualifiers can
  // disambiguate "kann". Never infer that a possible grant has occurred.
  const use=clean(duty).match(/^die nutzung (?:der|des) ([\p{L}-]+(?: am \p{L}+)?) (?:erfordert|bedarf) /u)
  const execution=clean(target).match(/^\p{L}+ kann (?:die|das|der) ([\p{L}-]+(?: am \p{L}+)?) genutzt werden\.?$/u)
  const directUse=use&&execution&&use[1]===execution[1]&&
    !chain.some(p=>p!==target&&p!==duty&&/\b(?:für|durch|von|am (?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag))\b/.test(clean(p)))
  if(codes.size>1)return {...unclear,refs:chain,
    reason:"Die Kennungen im Ablauf weichen voneinander ab. Welche Genehmigung gilt für den ausgeführten Vorgang?"}
  if(numbers.some((v,i)=>i>0&&Number(v)!==Number(numbers[i-1])+1)||
     chain.some(p=>!(p===target&&directUse)&&/\b(?:könnte|könnten|soll|kann|können|geplant|beantragte|erwartet|beantragt werden soll|voraussichtlich|beispiel|nach beginn|nach arbeitsbeginn|nach abschluss)\b/.test(clean(p))))return unclear
  if(/\b(?:prüfen|kontrollieren|beantragen|abwarten|vorbereiten|anfordern|freigeben|erteilen)\b/.test(clean(target)))return unclear
  const between=chain.filter(p=>p.index>application.index&&p.index<target.index)
  if(chain[1]!==application)return unclear
  if(between.some(p=>/\b(?:andere\w*|künftig|beantragte\w*|ausstehend\w*|wird .+ werden|in aussicht|vorbehaltlich|nichtig|fehlt|nur bei|lediglich|bloß)\b/.test(clean(p))&&gate.test(clean(p))))return unclear
  const appointment=t=>/^(?:der|die|das) [\p{L}-]+ bestätig(?:t|en) (?:den termin|das datum)\.?$/u.test(t)
  const decisions=between.filter(p=>{
    const t=clean(p)
    if(/\b(?:beantragt|erforderlich|erwartet|ausgesetzt|entzogen|abgelaufen|ungültig|verfallen|zurückgestellt|beanstandet|beantragung|beantragen|unterschrift fehlt)\b/.test(t))return false
    const release=t.match(/^(?:der|die|das) [\p{L}-]+ (?:hat|haben) (?:die|das|den) ([\p{L}-]+) freigegeben\.?$/u)
    const confirmed=release&&[duty,target].every(p=>clean(p).split(/[^\p{L}-]+/u).includes(release[1]))
    const delivered=/^(?:der|die|das) [\p{L}-]+ (?:sendet|senden|übermittelt|übermitteln) (?:den positiven bescheid|die positive entscheidung) an (?:den|die|das) [\p{L}-]+\.?$/u.test(t)&&
      /\bpositiv\w* (?:entscheidung|bescheid)\b/.test(clean(duty))
    const granted=confirmed||delivered||approvedRequest(t)||gate.test(t)&&(permit.test(t)||
      /\b(?:erteilt|ausgestellte\w*|zugestellt|ausgehändigt|eingegangen|liegt .{1,30} vor)\b/.test(t))&&!request.test(t)
    return !administrative.test(t)&&(granted||/\b(?:genehmigt (?:die|den|das)|stimmt .+ zu|gibt .+ frei)\b/.test(t))
  })
  if(decisions.length===1&&between.every(p=>p===decisions[0]||administrative.test(clean(p)))){
    return {status:"clear",refs:[duty,application,decisions[0],target],
      reason:"Die ausdrücklich verlangte Zustimmung ist zwischen Antrag und Folgeschritt abgesichert."}
  }
  // An absence finding requires a complete, single sequence with only
  // administrative events between submission and execution.
  if(task.incomplete||local.length!==task.parts.length||end!==local.length-1||
     before.some(p=>p.index<duty.index&&/[.!?]|\b(?:genehmigt|freigegeben|erteilt)\b/.test(clean(p)))||
     between.some(p=>!administrative.test(clean(p))&&!appointment(clean(p))||gate.test(clean(p))||permit.test(clean(p)))||
     chain.some(p=>/\b(?:genehmigt|freigegeben|bewilligt|bescheid erhalten|nach erhalt|bereits|sobald|unter vorbehalt)\b/.test(clean(p)))||
     gate.test(clean(target))||permit.test(clean(application)))return unclear
  if(task.inaccessible)return {status:"technical",refs,reason:"Nicht auswertbare Handbuchinhalte verhindern die Prüfung der Freigabe."}
  return {status:"finding",refs:[duty,application,...between,target],
    reason:"Der Ablauf verlangt eine positive Entscheidung. Nach der Antragstellung folgt die Ausführung ohne erkennbaren Freigabeschritt. Die Antragstellung belegt keine Erteilung."}
}

function approvalRow(task,{status,reason,refs}){
  const sources=refs.map(({section,location,text})=>({section,location,quote:text}))
  return {rule:"H04",status,resultClass:classify(status,task),title:task.section+" · "+task.focus,reason,sources}
}

function transitionResult(task,response){
  const {proof,requirement,implicit}=response
  if(Object.keys(response).length!==4||typeof implicit!=="boolean"||
    !Number.isInteger(proof)||!Number.isInteger(requirement)||requirement<0||proof< -1||
    requirement>task.parts.length||proof>task.parts.length||implicit&&(proof!==0||requirement!==0))
    throw Error("Ungültige H04-Zuordnung")
  const required=task.parts[requirement-1], evidence=task.parts[proof-1]
  const chain=approvalChain(task)
  if(chain)return approvalRow(task,chain)
  const here=task.parts.find(p=>p.id===task.source.id)
  const same=evidence&&evidence.section===task.section
  const negative=/\b(?:abgelehnt|verweigert|widerrufen|ausstehend|nicht erteilt|nicht genehmigt|keine freigabe)\b/i
  const administrative=/\b(?:eingang\w*|empfang\w*|antrag\w*|beantrag\w*|eingereicht|einzureichen|vorgelegt|vorzulegen)\b/i
  const conditional=task.fork&&same&&task.via.every(v=>v.text.toLowerCase().match(/\p{L}{6,}/gu)?.some(w=>evidence.text.toLowerCase().includes(w)))&&/\b(?:sofern|wenn|falls|bei)\b/i.test(evidence.text)&&
    /\b(?:entfällt|übersprungen|unmittelbar|direkt|verzichtet|ohne erneute)\b/i.test(evidence.text)
  const fragment=here&&same&&/\b(?:auf|und|oder)\s*$/i.test(task.source.text)&&
    evidence.index>here.index&&evidence.index-here.index<=6&&
    task.parts.filter(p=>p.section===task.section&&p.index>here.index&&p.index<=evidence.index).length===evidence.index-here.index&&
    /abgeschlossen|bestätigt|freigegeben|unterzeichnet|dokumentiert/i.test(evidence.text)
  const local=here&&same&&evidence.index<=here.index&&here.index-evidence.index<=5&&
    /(?:erfolgreich\w* (?:kontrolle|prüfung)|nach (?:der )?(?:freigabe|genehmigung|prüfung)|erteilte\w* (?:genehmigung|freigabe)|(?:muss|müssen) .{0,70}erwirken|liegt vor|wurde (?:erteilt|genehmigt|freigegeben))/i.test(evidence.text)
  const plausible=same&&!negative.test(evidence.text)&&!/\b(?:eingangsbestätigung|eingang|empfang|für andere|nachträglich|später|erst danach)\b/i.test(evidence.text)&&(task.fork?conditional:
    (fragment||local)&&(!administrative.test(evidence.text)||evidence.id===task.source.id&&/erwirken\b/i.test(evidence.text)))
  const ordinary=implicit&&!task.fork&&!task.incomplete&&
    ![task.source,...task.via].some(p=>administrative.test(p.text)||/genehmigung|freigabe|zustimmung/i.test(p.text))
  const status=plausible||ordinary?"clear":"notice"
  const reason={
    clear:implicit?"Fachlich selbstverständlicher oder nicht gesondert bedingter Übergang.":"Anschlussbedingung im Handbuch zugeordnet.",
    notice:"Unter welcher Bedingung ist dieser Übergang möglich? "+(task.incomplete?"Belegauswahl gekürzt.":"Zuordnung offen."),
    technical:"Nicht auswertbare Handbuchinhalte verhindern die Prüfung der Anschlussbedingung.",
    finding:"Der Folgeschritt setzt einen ausdrücklich verlangten Zustand voraus. Der vollständige Text enthält keinen passenden Übergang."
  }[status]
  const refs=[...(task.fork?task.via:[]),task.source,required,evidence].filter(Boolean)
  if(evidence&&/\b(?:auf|und|oder)\s*$/i.test(task.source.text)){
    const start=task.parts.find(p=>p.id===task.source.id)
    if(start&&start.index<evidence.index)
      refs.splice(1,0,...task.parts.filter(p=>p.section===task.section&&p.index>start.index&&p.index<evidence.index))
  }
  const sources=[...new Map(refs.map(x=>[x.location,x])).values()].map(({section,location,text})=>({section,location,quote:text}))
  return {rule:"H04",status,resultClass:classify(status,task),title:task.section+" · "+task.focus,reason,sources}
}

function gapTasks(document) {
  const lines=passages(document.sections)
  return [...announcedUnits(document,lines),...quantitativeTasks(document,lines)]
}

// Split only explicit pairs with a shared target. Keep the original quote in the plan.
function splitLinks(plan) {
  const groups = []
  plan.tasks = plan.tasks.flatMap(task => {
    if (!task.segments || task.verdict) return [task]
    const [source,target] = task.sources
    const id = target.section
    const text = source.text.split(" | ").flatMap(cell=>cell.split(/(?<=[.!?])\s+(?=\p{Lu})/u)).filter(s=>s.includes(id))
    if (text.length !== 1 || text[0].includes("|")) return [task]
    const sentence = text[0]
    const refs = sentence.match(/\b[A-E](?:\.\d+)+\b/g)
    if (refs?.length !== 1 || refs[0] !== id) return [task]
    const pair = sentence.split(/\s+(?:und|sowie)\s+/)
    if (pair.length !== 2) return [task]
    const question = /^(?:wer|wem|was|wo|wann|wie|welche\p{L}*|warum|womit|wodurch|an wen|in welchem|für welche|nach welchem)\s/iu
    let parts
    const start = pair[0].match(/^(.+?(?:regelt|beschreibt|zeigt|erläutert|bestimmt|nennt), )(.+)$/u)
    const end = pair[1].match(/^(.+)(, (?:regelt|beschreibt|zeigt|erläutert|bestimmt|steht in|ergibt sich aus|ist in) .+)$/u)
    if (start && start[1].includes(id) && question.test(start[2]) && question.test(pair[1]))
      parts = [pair[0]+".",start[1]+pair[1]]
    else if (end && end[2].includes(id) && question.test(pair[0]) && question.test(end[1]))
      parts = [pair[0]+end[2],pair[1]]
    else {
      const nouns = sentence.match(/^((?:Zur |Bei der |(?:Abschnitt |Kapitel )?[A-E][.\d]+ (?:nennt|regelt|beschreibt) )?)(\p{Lu}\p{L}+) (?:und|sowie) (\p{Lu}\p{L}+)( (?:von |der |des |für |gemäß |gem\. |\([A-E]).+)$/u)
      if (nouns && !/ (?:an|mit|durch|oder) /.test(nouns[4])) parts = [nouns[2],nouns[3]].map(noun=>nouns[1]+noun+nouns[4])
    }
    if (!parts || parts[0] === parts[1]) return [task]
    const ids = parts.map((_,i)=>task.id+"/part"+(i+1))
    groups.push({ids,source})
    return parts.map((text,i)=>({...task,id:ids[i],sources:[{...source,text},target]}))
  })
  return {...plan,groups}
}

export function generateTasks({ document, regulations, subdimension, structured = false, segmented = false, split = false, fullContext = false, diagramSegments = false, diagramRelations = false }) {
  regulations = expandCivil(regulations)
  const scope = dimensions.find(item => item.id === subdimension)
  if (!scope || !document?.id || !document.sections?.length ||
      ((regulations !== undefined || scope.dimension === "compliance") &&
       (regulations?.schemaVersion !== "2.4" || regulations.subject !== "CAE")))
    throw new TypeError("Ungültige Prüfgrundlage oder Unterdimension")

  document = expandDocument(document)
  const sections = inventory(document.sections)
  if (new Set(sections).size !== sections.length || sections.some(id => !id))
    throw new Error("Abschnittskennungen fehlen oder sind mehrdeutig")

  if (scope.id === "discontinuities") return {documentId:document.id,dimension:scope.dimension,subdimension,sections,rules:["H03","H04"],tasks:transitionTasks(document)}
  if (scope.id === "gaps") return { documentId:document.id, dimension:scope.dimension,
    subdimension, sections, rules:["H01","H02"], tasks:gapTasks(document) }
  if (scope.id === "missingLinks") {
    const graphs=diagramRelations?{}:undefined
    if ((diagramSegments||diagramRelations) && (segmented||split) || diagramSegments&&diagramRelations) throw Error("Getrennte Verweisprotokolle erforderlich")
    const plan = { documentId:document.id, dimension:scope.dimension, subdimension, sections,
      rules:["C03","C04"], tasks:linkTasks(document, segmented || split, diagramSegments||diagramRelations, graphs), ...(graphs&&{graphs}) }
    return split ? splitLinks(plan) : plan
  }
  const active = scope.id === "contradictions"
  const quantities = {}
  return { documentId: document.id, dimension: scope.dimension, subdimension,
    sections, rules: active ? ["C01","C02"] : [], tasks: active ? comparisons(document,structured,quantities) : [],
    ...(active && structured && {quantities}) }
}

// Status and verdict are protocol data used for replay and blind scoring.
// Only completed checks have a result class. Never infer one from display text.
function classify(status,task,{failure,reviewed=false}={}){
  if(failure)return "failed"
  if(!status)return null
  if(status==="notice"){
    if(!reviewed && (task.incomplete||task.inaccessible))return "technical"
    return "finding"
  }
  if(status==="open"){
    if(task.rule==="C03")return "finding"
    return task.verdict?"technical":"failed"
  }
  if(["finding","clear","technical"].includes(status))return status
  throw Error("Unbekannter Prüfstatus")
}

const emptyResults=()=>({finding:0,clear:0,technical:0,failed:0})
function summarizeResults(report){
  for(const part of [report,...Object.values(report.byRule)])
    part.findings=part.findings.map(f=>({...f,resultClass:"finding"}))
  report.resultCounts=emptyResults()
  for(const rule of report.rules){
    const counts=report.byRule[rule].resultCounts
    for(const key of Object.keys(counts))report.resultCounts[key]+=counts[key]
  }
  return report
}

export function evaluateResponses({ plan, responses }) {
  if (!Array.isArray(responses)) throw new TypeError("Antwortliste erwartet")
  const { documentId, dimension, subdimension, sections, rules, tasks } = plan
  const gapDetails = []
  const missing = new Map()
  const pending = new Map(tasks.map(task => [task.id, task]))
  const checked = new Set()
  const findings = []
  for (const task of tasks) {
    if (!task.verdict) continue
    pending.delete(task.id)
    if (task.verdict !== "open") checked.add(task.id)
    if(task.assessment){
      gapDetails.push({...task.assessment,resultClass:classify(task.assessment.status,task)})
      if(task.verdict==="finding") findings.push(task.assessment)
      continue
    }
    if (task.verdict === "finding") findings.push({ rule:task.rule, section:task.section,
      location:task.source.location, quote:task.source.text,
      reason:"Das interne Verweisziel " + task.target + " fehlt im Abschnittsverzeichnis dieser Fassung." })
  }
  for (const value of responses) {
    const response = normalizeResponse(value)
    const { taskId, verdict, evidence } = response
    const task = pending.get(taskId)
    if(task?.rule==="H04"){
      const row=transitionResult(task,response)
      pending.delete(taskId)
      gapDetails.push({...row,resultClass:classify(row.status,task)})
      if(row.status!=="technical") checked.add(taskId)
      if(row.status==="finding") findings.push(row)
      continue
    }
    if(task?.rule==="H02" && task.parts){
      const n=response.proof
      if(Object.keys(response).length!==2 || !Number.isInteger(n) || n< -1 || n>task.parts.length)
        throw Error("Ungültige H02-Belegnummer")
      pending.delete(taskId)
      const proof=task.parts[n-1]
      const plausible=proof && /\d|Konformitätsbescheinigung|CofC|handbuch|anweisung|hersteller|norm|vertrag|einzelfall|legt .*fest|vorgabe|vorschrift|auftrag|liste|tabelle|datenblatt|stunden|tage|monate|wochen|jahre/i.test([proof.context,proof.text].join(" "))
      const status=plausible?"clear":n!==0||task.incomplete?"notice":task.inaccessible?"technical":"finding"
      const reason={
        clear:"Beleg für die vorausgesetzte Größe „"+task.focus+"“ zugeordnet.",
        notice:"Ist „"+task.focus+"“ eindeutig festgelegt? "+(task.incomplete?"Belegauswahl gekürzt.":"Zuordnung unklar."),
        technical:"Nicht ausgewertete Inhalte verhindern den Ausschluss einer Festlegung für „"+task.focus+"“.",
        finding:"Die Anweisung setzt „"+task.focus+"“ voraus. In der vollständig ausgewerteten Fassung fehlt die quantitative Festlegung."
      }[status]
      const row=quantitativeRow(task,status,reason,proof)
      gapDetails.push({...row,resultClass:classify(row.status,task)})
      if(status==="clear"||status==="finding") checked.add(taskId)
      if(status==="finding") findings.push(row)
      continue
    }
    if(task?.relations){
      const target=plan.graphs?.[taskId]
      const proof=checkRelation(task,target,response)
      pending.delete(taskId)
      if(!proof) continue
      checked.add(taskId)
      if(!proof.ok){
        const {section,location,text}=task.sources[0]
        findings.push({rule:task.rule,reason:"Die angekündigte Beziehung stimmt mit dem Diagramm nicht überein. Belegt ist „"+proof.quote+"“.",
          sources:[{section,location,quote:text},{section:target.section,location:proof.location,quote:proof.quote}]})
      }
      continue
    }
    if(task?.mode){
      const quantity=plan.quantities?.[taskId]
      const outcome=decision(task,response,quantity)
      pending.delete(taskId)
      if(outcome!=="open") checked.add(taskId)
      if(outcome==="finding") findings.push({rule:task.rule,reason:response.reason+
        (quantity?" Unvereinbare Werte: "+quantity.measures.map(m=>m.term).join(" / ")+".":""),
        sources:(quantity?.sources??task.sources).map(({section,location,text})=>({section,location,quote:text}))})
      continue
    }
    if (task?.segments) {
      const { presence, segment, reason } = response
      const part = task.segments.find(p => p.number === segment)
      if (Object.keys(response).length !== 4 || !["present","absent","ambiguous"].includes(presence) ||
          typeof reason !== "string" || !reason.trim() || (presence === "ambiguous" ? segment !== 0 : !part))
        throw Error("Ungültiger Segmentbeleg")
      pending.delete(taskId)
      if (presence === "ambiguous" || (presence === "absent" && task.sources[1].incomplete !== false)) continue
      checked.add(taskId)
      if (presence === "absent") {
        const hit = { rule:task.rule, reason, sources:[task.sources[0],part].map(({section,location,text})=>({section,location,quote:text})) }
        if (plan.groups?.some(group=>group.ids.includes(taskId))) missing.set(taskId,hit)
        else findings.push(hit)
      }
      continue
    }
    if (!task || !["clear", "finding", "open"].includes(verdict))
      throw new Error("Unbekannte, doppelte oder ungültige Antwort")
    if (task.rule === "C04" && verdict === "finding" && task.sources[1].incomplete)
      throw Error("Unvollständiges Verweisziel")
    if (task.sources && (subdimension === "gaps" || verdict === "finding" || evidence !== undefined)) {
      if (typeof evidence?.conclusion !== "string" || outcomes(task)[evidence.conclusion] !== verdict ||
          typeof evidence.reason !== "string" || !evidence.reason.trim() ||
          !Array.isArray(evidence.quotes) || (verdict !== "finding" && evidence.quotes.length))
        throw new Error("Schlussfolgerung, Belege und Urteil sind unvollständig oder widersprüchlich")
    }
    pending.delete(taskId)
    if (verdict === "open") continue
    if (verdict === "finding") {
      if (task.sources) {
        const { quotes, reason } = evidence ?? {}
        if (!Array.isArray(quotes) || quotes.length !== 2 ||
            typeof reason !== "string" || !reason.trim() ||
            quotes.some((q, i) => typeof q !== "string" || !q.trim() ||
              !task.sources[i].text.includes(q)) || quotes[0].trim() === quotes[1].trim())
          throw new Error("Zwei unterschiedliche Originalzitate und Begründung erforderlich")
        findings.push({ rule: task.rule, reason, sources: task.sources.map(({ section, location }, i) =>
          ({ section, location, quote: quotes[i] })) })
        checked.add(taskId)
        continue
      }
      const fields = ["location", "quote", "reason"]
      if (dimension === "compliance") fields.push("provision")
      if (!fields.every(key => typeof evidence?.[key] === "string" && evidence[key].trim()))
        throw new Error("Unvollständiger Beleg")
      findings.push({ rule: task.rule, section: task.section,
        ...Object.fromEntries(fields.map(key => [key, evidence[key]])) })
    }
    checked.add(taskId)
  }
  for (const {ids,source} of plan.groups ?? []) {
    const hits = ids.map(id=>missing.get(id)).filter(Boolean)
    if (!hits.length) continue
    for (const id of ids) checked.add(id)
    const {section,location,text} = source
    findings.push({rule:"C04",reason:hits.map(h=>h.reason).join(" "),
      sources:[{section,location,quote:text},hits[0].sources[1]]})
  }
  function summarize(selected) {
    const coverage = { checked: [], unchecked: [], open: [] }
    for (const section of sections) {
      const assigned = selected.filter(task => task.section ? task.section === section : task.sources ? task.sources.some(s => s.section === section) : task.section === section)
      const status = !assigned.length ? "unchecked" :
        assigned.every(task => checked.has(task.id)) ? "checked" : "open"
      coverage[status].push(section)
    }
    return coverage
  }
  const byRule = Object.fromEntries(rules.map(rule => [rule, {
    coverage: summarize(tasks.filter(task => task.rule === rule)),
    findings: findings.filter(finding => finding.rule === rule)
  }]))
  const report={documentId,dimension,subdimension,rules,coverage:summarize(tasks),findings,byRule}
  if(subdimension==="gaps"||subdimension==="discontinuities"){
    const rows=gapDetails
    const counts=list=>Object.fromEntries(["finding","notice","clear","technical"].map(k=>[k,list.filter(r=>r.status===k).length]))
    report.counts=counts(rows)
    report.details=rows
    for(const rule of rules){
      byRule[rule].counts=counts(rows.filter(r=>r.rule===rule))
      byRule[rule].resultCounts=emptyResults()
    }
    for(const row of rows)byRule[row.rule].resultCounts[row.resultClass]++
    return summarizeResults(report)
  }
  return report
}

// Keep strict response validation and blind scoring separate from the final report.
export function assessContradictions({plan,responses,reviews=[]}) {
  const {documentId,dimension,subdimension,rules,tasks,sections}=plan
  if(subdimension!=="contradictions") throw Error("C01/C02 erwartet")
  const answers=new Map(), decisions=new Map(), details=[], findings=[], failed=new Set()
  const known=new Set(tasks.map(t=>t.id))
  for(const raw of responses){
    const r=normalizeResponse(raw)
    if(!known.has(r.taskId)) throw Error("Unbekannter Auftrag")
    answers.set(r.taskId,answers.has(r.taskId)?null:r)
  }
  for(const review of reviews) for(const id of review.ids){
    if(!id.startsWith(documentId+"/")) continue
    if(!known.has(id)||decisions.has(id)||!["finding","notice","clear"].includes(review.status)||
      !review.title?.trim()||!review.reason?.trim()) throw Error("Ungültige Nachprüfung")
    decisions.set(id,review)
  }
  const byRule=Object.fromEntries(rules.map(rule=>[rule,{resultCounts:emptyResults(),counts:{finding:0,notice:0,clear:0,technical:0}}]))
  for(const task of tasks){
    const {id,rule}=task, answer=answers.get(id), review=decisions.get(id)
    const sources=(plan.quantities?.[id]?.sources??task.sources).map(({section,location,text})=>({section,location,quote:text}))
    let status, reason, title
    if(answer===null) reason="Mehrere Antworten für denselben Auftrag."
    else if(!task.verdict && !answer) reason="Keine Antwort eingegangen."
    else {
      try {
        const one=evaluateResponses({plan:{...plan,tasks:[task],sections:sources.map(s=>s.section)},responses:answer?[answer]:[]})
        status=one.findings.length?"finding":one.coverage.open.length?"notice":"clear"
        reason=one.findings[0]?.reason??answer?.evidence?.reason??answer?.reason
      } catch(error) {
        if(error.constructor!==Error) throw error
        reason="Ungültige Antwort. "+error.message
      }
    }
    if(review){
      if(status!=="notice") throw Error("Nachprüfung ohne offenen Ausgangsfall")
      ;({status,title,reason}=review)
    }
    const resultClass=classify(status,task,{failure:!status && answers.has(id),reviewed:!!review})
    if(resultClass)byRule[rule].resultCounts[resultClass]++
    if(!status){status="technical"; failed.add(id)}
    if(status==="notice"&&!reason?.trim()) reason="Es ist unklar, ob beide Stellen unter denselben Bedingungen gelten."
    byRule[rule].counts[status]++
    if(status==="finding") findings.push({rule,reason,sources})
    if(review||status!=="clear") details.push({id,rule,status,resultClass,...(review&&{title,reviewed:true}),reason,sources})
  }
  function coverage(selected){
    const result={checked:[],unchecked:[],open:[]}
    for(const section of sections){
      const ids=selected.filter(t=>t.sources.some(s=>s.section===section))
      result[!ids.length?"unchecked":ids.some(t=>failed.has(t.id))?"open":"checked"].push(section)
    }
    return result
  }
  const counts={finding:0,notice:0,clear:0,technical:0}
  for(const rule of rules){
    const row=byRule[rule]
    row.coverage=coverage(tasks.filter(t=>t.rule===rule))
    row.findings=findings.filter(f=>f.rule===rule)
    for(const key of Object.keys(counts)) counts[key]+=row.counts[key]
  }
  return summarizeResults({documentId,dimension,subdimension,rules,coverage:coverage(tasks),findings,byRule,counts,details})
}

// The frozen model runs retain their own selection and validation. Resolve references
// against the full target, including change logs, without using them as new sources.
export function linkIndex(document) {
  const targets=new Map()
  const {charts}=diagramEvidence(document)
  function visit(sections){
    for(const s of sections){
      const parts=passages([{...s,children:[],role:s.role==="revisionHistory"?undefined:s.role}])
      for(const chart of charts.filter(c=>c.section===s.id)){
        const labels=chart.nodes.map(n=>n.text).filter(Boolean)
        for(const g of chart.groups??[]) labels.push(g.label+" – "+g.members.map(id=>chart.nodes.find(n=>n.id===id).text).join(", "))
        for(const text of labels) parts.push({section:s.id,location:s.id+chartLocation(chartKey(chart))+" · "+chart.title,text,diagram:true})
      }
      const target={title:s.title,parts}
      targets.set(s.id,target)
      visit(s.children??[])
      for(const child of s.children??[]) parts.push(...targets.get(child.id).parts)
    }
  }
  visit(expandDocument(document).sections)
  return targets
}

export function linkKey(task,targets,organisation){
  const [a,b]=task.sources, target=targets.get(b.section)
  if(!organisation || !target?.parts.length) return
  return JSON.stringify([organisation,task.rule,a.section,a.title,a.text,a.context,b.section,target.title,
    target.parts.map(p=>[p.section,p.title,p.context,p.text]),b.diagrams])
}

export function assessLinks({document,plan,responses,reviews,organisation,prior}){
  const {documentId,dimension,subdimension,rules,tasks,sections}=plan
  if(subdimension!=="missingLinks" || document.id!==documentId) throw Error("Falscher Verweisplan")
  const targets=linkIndex(document)
  const answers=new Map(responses.map(r=>[r.taskId,r]))
  const original=evaluateResponses({plan,responses})
  const decisions=new Map(), details=[]
  const findings=[...original.findings]
  const counts=()=>({finding:0,notice:0,clear:0,technical:0})
  const byRule=Object.fromEntries(rules.map(rule=>[rule,{counts:counts(),resultCounts:emptyResults()}]))
  for(const item of reviews) for(const id of item.ids){
    if(!id.startsWith(documentId+"/")) continue
    if(decisions.has(id)||!(Object.hasOwn(counts(),item.status)||["reuse","form"].includes(item.method))||!item.title.trim()||!item.reason.trim())
      throw Error("Ungültige Nachprüfung "+id)
    decisions.set(id,item)
  }
  for(const task of tasks){
    const {id,rule}=task, answer=answers.get(id)
    const verdict=task.verdict??answer?.verdict??"open"
    const item=decisions.get(id)
    if(!item){
      if(verdict==="open") throw Error("Nachprüfung fehlt "+id)
      byRule[rule].counts[verdict]++
      byRule[rule].resultCounts[classify(verdict,task)]++
      continue
    }
    if(verdict!=="open") throw Error("Auftrag bereits entschieden "+id)
    decisions.delete(id)
    const {title,reason}=item
    let status=item.status
    const a=task.source??task.sources[0], ref=task.target??task.sources[1].section
    const target=targets.get(ref), sources=[{section:a.section,location:a.location,quote:a.text}]
    const dest=target??targets.get(ref.slice(0,ref.lastIndexOf(".")))
    let method="review"
    if(dest){
      const form=/formbl|formular/i.test(dest.title) && dest.parts.find(p=>p.context && p.text.includes(" | ") &&
        p.text.split(" | ").some(v=>v.length>=8 && a.text.includes(v)))
      const cited=item.evidence && dest.parts.find(p=>p.section===ref &&
        !!p.diagram===!!item.diagram && p.text.includes(item.evidence))
      if(item.evidence && !cited) throw Error("Zielbeleg fehlt "+id)
      const part=cited||form||dest.parts.find(p=>p.text==="Nicht zutreffend"||p.text.includes("Siehe Anlage:")||
        p.text.includes("Alle Kapitel mit Änderungen"))
      if(part) sources.push({section:part.section,location:part.location,quote:part.text})
      else sources.push({section:ref,location:ref+" · Abschnittstitel",quote:dest.title})
      if(item.method==="form" && form && target){ method="form"; status="clear" }
    }
    if(status==="clear" && !target?.parts.length) throw Error("Fehlender Zieltext "+id)
    const donor=item.method==="reuse" && rule==="C04" && prior?.get(linkKey(task,targets,organisation))
    if(donor && !donor.startsWith(documentId+"/")){ method="reuse"; status="clear" }
    if(!status || (item.method && method!==item.method)) throw Error("Nachweis nicht reproduzierbar "+id)
    byRule[rule].counts[status]++
    const resultClass=classify(status,task,{reviewed:true})
    byRule[rule].resultCounts[resultClass]++
    details.push({id,rule,status,resultClass,title,reason,sources,reviewed:true,method,...(method==="reuse"&&{from:donor})})
    if(status==="finding") findings.push({rule,reason,sources})
  }
  if(decisions.size) throw Error("Veraltete Verweisprüfung")
  const failed=new Set(details.filter(r=>r.status==="technical").map(r=>r.id))
  function coverage(selected){
    const result={checked:[],unchecked:[],open:[]}
    for(const section of sections){
      const here=selected.filter(t=>t.section===section)
      result[!here.length?"unchecked":here.some(t=>failed.has(t.id))?"open":"checked"].push(section)
    }
    return result
  }
  const total=counts()
  for(const rule of rules){
    const row=byRule[rule]
    row.coverage=coverage(tasks.filter(t=>t.rule===rule))
    row.findings=findings.filter(f=>f.rule===rule)
    for(const k in total) total[k]+=row.counts[k]
  }
  return summarizeResults({documentId,dimension,subdimension,rules,coverage:coverage(tasks),findings,byRule,counts:total,details})
}

// Only compare within the same organisation and frozen set of original responses.
export function linkReports(manuals,regulations,linkResponses,reviews){
  const prior=new Map(), blocked=new Set()
  const plans=manuals.documents.map(document=>{
    const organisation=document.id.split("-")[0]
    const plan=generateTasks({document,regulations,subdimension:"missingLinks"})
    const responses=linkResponses[document.id]??[]
    const targets=linkIndex(document)
    const tasks=new Map(plan.tasks.map(t=>[t.id,t]))
    for(const answer of responses){
      const task=tasks.get(answer.taskId)
      if(task?.rule!=="C04") continue
      const key=linkKey(task,targets,organisation)
      if(!key) continue
      if(answer.verdict==="clear") prior.set(key,task.id)
      else blocked.add(key)
    }
    return {document,plan,responses,reviews,organisation}
  })
  for(const key of blocked) prior.delete(key)
  const reports=plans.map(args=>assessLinks({...args,prior}))
  if(reports.flatMap(r=>r.details).length!==reviews.flatMap(r=>r.ids).length) throw Error("Falscher Prüfumfang")
  return reports
}

// Evaluate original tasks before any editorial decisions. Qwen jobs are already
// recorded in firstPass by the replay, before overrides are applied.
function completed(row,task,failure){
  const resultClass=classify(row.status,task,{failure})
  let reason=row.reason
  if(failure==="request")reason="Die Modellanfrage ist fehlgeschlagen. Verbindung und Zugang prüfen."
  else if(failure==="invalid")reason="Die Modellantwort war ungültig oder unvollständig. Bitte die Prüfung wiederholen."
  else if(resultClass==="failed")reason??="Die Prüfung lieferte keine verwertbare Entscheidung."
  else if(row.status==="open" && task.rule==="C03")reason="Das Verweisziel "+task.target+" fehlt im Abschnittsverzeichnis. Bitte die Formularnummer prüfen."
  else if(resultClass==="technical")reason??="Die Prüfgrundlage ist nicht vollständig auswertbar."
  return {...row,resultClass,...(reason&&{reason})}
}

export function modelResult(plan,task,choice,failure){
  const one={...plan,tasks:[task]}
  if(!failure){
    try{
      const answer=normalizeResponse(JSON.parse(choice?.message?.content))
      if(choice?.finish_reason!=="stop"||answer.taskId!==task.id)throw Error()
      return {...automaticResults(one,[answer],null,true)[0],valid:true}
    }catch{failure="invalid"}
  }
  return {...automaticResults(one,[],null,true,failure)[0],valid:false}
}

export function automaticResults(plan,responses,pass,live=false,failure=null) {
  const recorded=new Set(pass?.items.map(r=>r.id))
  const answers=new Map(responses.map(r=>[r.taskId,r]))
  return plan.tasks.filter(t=>!recorded.has(t.id)).map(task=>{
    const {id,rule}=task, answer=answers.get(id)
    let proof=task.assessment
    let status=task.assessment?.status??task.verdict
    let sources=task.assessment?.sources??plan.quantities?.[id]?.sources??task.sources??[task.source]
    if(!status && answer){
      const one=evaluateResponses({plan:{...plan,tasks:[task],sections:[...new Set(sources.map(s=>s.section))]},responses:[answer]})
      const detail=one.details?.[0]
      status=detail?.status??(one.findings.length?"finding":one.coverage.open.length?"open":"clear")
      proof=detail??one.findings[0]
      if(detail) sources=detail.sources
    }
    const location=sources[0].location
    const target=task.target??sources.slice(1).map(s=>s.location).join(" · ")
    return completed({id,rule,location,target,status:status??null,direct:!!task.verdict,
      ...(proof?.reason && {reason:proof.reason}),
      ...(live && {sources:proof?.sources??sources,target:task.rule==="C04"?sources[1]?.section:target})},task,failure)
  })
}

// Share repeated CAE excerpts and instructions across results and reruns.
export function browserPlans(document) {
  const values=[], index=new Map()
  function ref(value){
    const key=JSON.stringify(value)
    if(!index.has(key))index.set(key,values.push(value)-1)
    return index.get(key)
  }
  const plans=[]
  for(const scope of dimensions){
    if(scope.dimension==="compliance")continue
    const plan=generateTasks({document,subdimension:scope.id,structured:true})
    if(!plan.tasks.length)continue
    for(const task of plan.tasks){
      if(task.fork===undefined)delete task.fork
      if(task.sources)task.sources=task.sources.map(ref)
      if(task.source)task.source=ref(task.source)
      if(task.prompt)task.prompt=ref(task.prompt)
    }
    plans.push(plan)
  }
  const layout={}
  const lines=passages(expandDocument(document).sections)
  for(const value of values){
    if(value.incomplete!==false||layout[value.section])continue
    const parts=lines.filter(p=>p.section===value.section||p.section.startsWith(value.section+"."))
    if(parts.map(p=>p.text).join("\n")!==value.text)continue
    layout[value.section]=parts.map(p=>[p.section,p.text.length,
      p.location.includes(" · Punkt ")?"li":p.location.includes(" · Zeile ")?"tr":"p",
      p.id.split(":").slice(1,-1).join(":")])
  }
  return {values,plans,layout}
}

export function unpackPlans({values,plans}) {
  return plans.map(plan=>({...plan,tasks:plan.tasks.map(task=>({...task,
    ...(task.sources&&{sources:task.sources.map(id=>values[id])}),
    ...(task.source!==undefined&&{source:values[task.source]}),
    ...(task.prompt!==undefined&&{prompt:values[task.prompt]})
  }))}))
}

export function excerptsFor(plan,id,stored) {
  const task=plan.tasks.find(t=>t.id===id)
  if(!task)return stored??[]
  if(task.rule==="C03"){
    const related=plan.tasks.find(t=>t.id===id.replace("/C03/","/C04/"))
    if(related)return related.sources
  }
  return plan.quantities?.[id]?.sources??task.sources??stored??task.assessment?.sources??[task.source]
}

export function buildResults({ manuals, regulations, firstPass, linkReviews, reviews = [], responses = {}, linkResponses = {}, gapResponses = {}, transitionResponses = {}, structured = false, segmented = false, split = false, fullContext = false }) {
  manuals = expandCivil(manuals)
  regulations = expandCivil(regulations)
  if (!["5.1", "5.2"].includes(manuals.schemaVersion)) throw new Error("CAE 5.1 bis 5.4 erwartet")
  const assessed=linkReviews && linkReports(manuals,regulations,linkResponses,linkReviews)
  if (firstPass && assessed) for (const report of assessed)
    report.byRule.C04.firstPass = firstPass[report.documentId]
  const outline=sections=>sections.map(s=>[s.id,s.title,outline(s.children??[])])
  const documents = manuals.documents.map(document => ({
    id: document.id, date: document.versionDate, pages: document.source.pageCount,
    outline: outline(document.sections),
    ...(firstPass && {checks:browserPlans(document)}),
    imagePages: imagePages(document),
    reviews: dimensions.map(({ id }) => {
      const plan = generateTasks({ document, regulations, subdimension: id, structured, segmented, split, fullContext })
      const answers=({contradictions:responses,missingLinks:linkResponses,gaps:gapResponses,discontinuities:transitionResponses})[id]?.[document.id]??[]
      const report=id==="missingLinks" && assessed ? assessed.find(r=>r.documentId===document.id)
        : id==="contradictions" ? assessContradictions({plan,responses:answers,reviews})
        : evaluateResponses({plan,responses:answers})
      if(firstPass && plan.tasks.length){
        const pass=report.byRule.C04?.firstPass
        if(pass){
          const tasks=new Map(plan.tasks.map(t=>[t.id,t]))
          report.byRule.C04.firstPass={...pass,items:pass.items.map(row=>
            completed(row,tasks.get(row.id),row.valid?null:"invalid"))}
        }
        report.automatic=automaticResults(plan,answers,pass)
      }
      return report
    })
  }))
  return { version: 1, dimensions, rules, documents }
}

// Execution is a property of the rule, never of the selected edition.
export const ruleModes=Object.freeze({
  C01:"mixed",C02:"model",C03:"local",C04:"mixed",
  H01:"local",H02:"mixed",H03:"local",H04:"mixed"
})

// Export only reproducible local inputs and approved model decisions.
// Historical overrides, crosschecks and other responses stay in the private replay.
export function publicReview({version,dimensions,rules,documents}){
  return {version,dimensions,rules,documents:documents.map(({id,date,pages,outline,checks,reviews})=>({
    id,date,pages,outline,checks,
    reviews:reviews.map(({subdimension,rules,byRule})=>{
      const records=[]
      for(const rule of rules){
        const pass=byRule[rule]?.firstPass
        if(pass?.model!=="qwen/qwen3.5-27b")continue
        for(const {id,location,target,resultClass,reason,valid,verdict} of pass.items)
          records.push({id,rule,location,target,resultClass,...(reason&&{reason}),valid,verdict,model:pass.model})
      }
      return {subdimension,rules,records}
    })
  }))}
}

export function prepareChecks(doc,includeModel=false,session=new Map(),useSaved=true,imported=null){
  const saved=imported??new Map(doc.reviews.flatMap(s=>s.records).map(r=>[r.id,r]))
  const rows=[],requests=[],plans=unpackPlans(doc.checks)
  for(const plan of plans){
    const tasks=plan.tasks.filter(t=>includeModel||ruleModes[t.rule]==="local")
    const byId=new Map(tasks.map(t=>[t.id,t]))
    for(const row of automaticResults({...plan,tasks},[],null,true)){
      const task=byId.get(row.id)
      const result=row.direct?{...row,model:"JavaScript"}:session.get(row.id)??(useSaved?saved.get(row.id):undefined)
      if(!row.direct)requests.push({plan,task,pending:!result})
      rows.push({...result??row,doc:doc.id,scope:plan.subdimension,pending:!result})
    }
  }
  return {plans,rows,requests}
}

export function matchesResult(row,status){
  if(!status)return true
  if(status==="checked")return !row.pending
  if(status==="pending")return row.pending
  return row.resultClass===status
}

export function filterChecks(doc,rows,{chapter="",status="",rule=""}={}){
  const branch=chapter&&flatten(doc.outline).find(([id])=>id===chapter)
  if(chapter&&!branch)return []
  const sections=branch&&new Set(flatten([branch]).map(([id])=>id))
  return rows.filter(r=>(!rule||r.rule===rule)&&
    matchesResult(r,status)&&
    (!chapter||sections.has(r.location.split(" · ")[0])||r.target?.split(" · ").some(id=>sections.has(id))))
}

export function ruleInfo(rows,code){
  const all=rows.filter(r=>r.rule===code)
  return {code,mode:ruleModes[code],pending:all.filter(r=>r.pending).length,
    local:all.filter(r=>r.direct).length,total:all.length}
}

export function checkTree(doc,dimensions,rows,filters={}){
  const visible=filterChecks(doc,rows,filters)
  function chapters(items,bySection){
    return items.flatMap(([id,title,children])=>{
      const nested=chapters(children,bySection),own=bySection.get(id)??[]
      return own.length||nested.length?[{id,title,own,nested}]:[]
    })
  }
  const groups=[]
  const names=[...new Set(dimensions.map(d=>d.group))]
  for(const [i,name] of names.entries()){
    const areas=[]
    for(const [j,d] of dimensions.filter(x=>x.group===name).entries()){
      const rules=[]
      for(const code of doc.reviews.find(r=>r.subdimension===d.id).rules){
        const matches=visible.filter(r=>r.rule===code)
        if(!matches.length)continue
        const bySection=new Map()
        for(const row of matches){
          const id=row.location.split(" · ")[0]
          if(!bySection.has(id))bySection.set(id,[])
          bySection.get(id).push(row)
        }
        rules.push({...ruleInfo(rows,code),rows:matches,chapters:chapters(doc.outline,bySection)})
      }
      if(rules.length)areas.push({name:(i+1)+"."+(j+1)+" "+d.label,id:d.id,rules,rows:rules.flatMap(r=>r.rows)})
    }
    if(areas.length)groups.push({name:(i+1)+" "+name,areas,rows:areas.flatMap(a=>a.rows)})
  }
  return groups
}


export const ratings={open:"Offen",confirmed:"Mangel bestätigt",dismissed:"Kein Mangel",ignored:"Nicht bewertet"}
export const flatten=items=>items.flatMap(item=>[item,...flatten(item[2])])

export function resultMetrics(rows){
  const counts={"":rows.length,finding:0,checked:0,clear:0,pending:0,technical:0,failed:0}
  for(const row of rows){
    if(row.pending)counts.pending++
    else{
      counts.checked++
      counts[row.resultClass]++
    }
  }
  return counts
}

export function comparisonCount(rows,metric){
  const counts=resultMetrics(rows)
  if(!rows.length||(!counts.checked&&metric!=="pending"&&metric!=="checked"))return null
  return counts[metric]
}

export function reviewEntries(data,doc,plans,rows,records){
  const edition=doc.id
  const sources=r=>{
    const plan=plans.find(p=>p.subdimension===r.scope)
    const list=excerptsFor(plan,r.id,r.sources).filter(s=>s&&(s.text||s.quote))
    if(r.rule==="H02"&&r.target&&!list.some(s=>s.location===r.target)){
      const proof=plan.tasks.find(t=>t.id===r.id)?.parts?.find(p=>p.location===r.target)
      if(proof)return [...list,proof]
    }
    return list
  }
  const runs=new Map()
  for(const r of data.runs){
    if(r.basis!=="blind"||r.mode!=="rules")continue
    const prior=runs.get(r.rule)
    if(!prior||Number(r.batch)>Number(prior.batch))runs.set(r.rule,r)
  }
  const latest=code=>runs.get(code)
  const index=new Map(flatten(doc.outline).map(([id],i)=>[id,i]))
  const section=text=>text.split(" · ")[0]
  const order=(a,b)=>index.get(section(a.location))-index.get(section(b.location))||a.location.localeCompare(b.location,"de",{numeric:true})
  const findings=rows.filter(r=>r.resultClass==="finding").sort(order)
  const stored=new Map(records.map(e=>[JSON.stringify(e.finding),e]))
  const current=findings.map(r=>{
    const finding={id:r.id,edition,date:doc.date,rule:r.rule,revision:latest(r.rule)?.commit??"",description:data.rules[r.rule],
      location:r.location,target:r.target??"",resultClass:r.resultClass,reason:r.reason??"",model:r.direct?"local":r.model,
      sources:sources(r).map(s=>({location:s.location??s.section,text:s.quote||s.text}))}
    const signature=JSON.stringify(finding)
    return stored.get(signature)??{finding,rating:"open",comment:"",updated:null}
  })
  const byId=new Map(current.map(x=>[x.finding.id,x]))
  return {current,byId,latest,sources,order}
}

export const applicationVersion="3.0.0"

export function protocolResults(rows,latest){
  return rows.map(r=>({
    id:r.id,rule:r.rule,revision:latest(r.rule)?.commit??"",location:r.location,target:r.target,
    model:r.direct?"local":r.pending?null:r.model,checkedAt:r.checkedAt??null,
    resultClass:r.resultClass,reason:r.reason??"",pending:r.pending
  }))
}

const timestamp=x=>x===null||typeof x==="string"&&Number.isFinite(Date.parse(x))
const identifier=x=>typeof x==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x)

// Validate the entire replacement before changing the edition's stored state.
export function readProtocol(data,doc,input){
  const edition=doc.id
  if(input.version!==2||input.basis!==doc.basis||input.edition!==edition||input.date!==doc.date||!Array.isArray(input.records)||
    !Array.isArray(input.previous)||!Array.isArray(input.results)||!identifier(input.clientId)||
    !input.exportedAt||!timestamp(input.exportedAt)||typeof input.applicationVersion!=="string")throw Error()
  const {plans,rows}=prepareChecks(doc,true)
  const {latest}=reviewEntries(data,doc,plans,rows,[])
  const expected=new Map(protocolResults(rows,latest).map(r=>[r.id,r]))
  const imported=new Map()
  for(const r of input.results){
    const base=expected.get(r.id)
    const proof=base?.rule==="H02"&&base.model!=="local"&&!r.pending&&
      plans.flatMap(p=>p.tasks).find(t=>t.id===r.id)?.parts?.some(p=>p.location===r.target)
    if(!base||["rule","revision","location"].some(k=>r[k]!==base[k])||(r.target!==base.target&&!proof)||
      typeof r.reason!=="string"||!timestamp(r.checkedAt)||typeof r.pending!=="boolean")throw Error()
    expected.delete(r.id)
    if(base.model==="local"){
      if(r.model!=="local"||r.pending||r.resultClass!==base.resultClass||r.reason!==base.reason)throw Error()
    }else if(r.pending){
      if(r.resultClass!==null||r.model!==null||r.reason)throw Error()
    }else{
      if(typeof r.model!=="string"||!r.model||r.model==="local"||!["finding","clear","technical","failed"].includes(r.resultClass))throw Error()
      const {id,rule,location,target,model,checkedAt,resultClass,reason}=r
      imported.set(id,{id,rule,location,target,model,checkedAt,resultClass,reason})
    }
  }
  if(expected.size)throw Error()
  const active=prepareChecks(doc,true,new Map(),true,imported)
  const {byId}=reviewEntries(data,doc,active.plans,active.rows,[])
  const records=[],seen=new Set()
  for(const [active,list] of [[true,input.records],[false,input.previous]])for(const row of list){
    const f=row.finding
    if(!f||f.edition!==edition||f.date!==doc.date||typeof f.id!=="string"||!f.id.startsWith(edition+"/")||
      typeof f.rule!=="string"||!Object.hasOwn(data.rules,f.rule)||!f.id.startsWith(edition+"/"+f.rule+"/")||f.resultClass!=="finding"||typeof f.location!=="string"||
      !["target","reason","revision","description","model"].every(k=>typeof f[k]==="string")||
      !Array.isArray(f.sources)||!f.sources.every(s=>typeof s.text==="string"&&typeof s.location==="string")||
      typeof row.comment!=="string"||!Object.hasOwn(ratings,row.rating)||typeof row.rating!=="string"||
      !timestamp(row.updated)||(row.clientId!=null&&!identifier(row.clientId)))throw Error()
    const normalized={id:f.id,edition,date:f.date,rule:f.rule,revision:f.revision,description:f.description,
      location:f.location,target:f.target,resultClass:f.resultClass,reason:f.reason,model:f.model,
      sources:f.sources.map(({location,text})=>({location,text}))}
    const key=JSON.stringify(normalized)
    if(seen.has(key))throw Error()
    seen.add(key)
    if(active){
      if(JSON.stringify(byId.get(f.id)?.finding)!==key)throw Error()
      byId.delete(f.id)
    }
    if(row.updated||row.rating!=="open"||row.comment)
      records.push({finding:normalized,rating:row.rating,comment:row.comment,updated:row.updated,clientId:row.clientId??null})
  }
  if(byId.size)throw Error()
  return {records,imported}
}

// Human decisions change the queue, never the machine totals.
export function workList(doc,rows,{chapter,rule,status,group},{byId,order}){
  const scope=filterChecks(doc,rows,{chapter,rule})
  const matches=scope.filter(r=>matchesResult(r,status)).sort(order)
  const work=matches.filter(r=>byId.has(r.id))
  const open=work.filter(r=>byId.get(r.id).rating==="open")
  const visible=group?matches:matches.filter(r=>!byId.has(r.id)||byId.get(r.id).rating==="open")
  const ids=open.map(r=>r.id)
  function next(id){
    const i=ids.indexOf(id)
    return ids.length===1&&i===0?undefined:ids[i+1]??ids[0]
  }
  return {counts:resultMetrics(scope),visible,total:work.length,ids,next}
}

