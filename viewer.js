const view = document.querySelector("#view")
const title = document.querySelector("h1")
const labels = { checked: "Geprüft", unchecked: "Ungeprüft", open: "Offen" }

function node(tag, ...children) {
  const element = document.createElement(tag)
  element.append(...children)
  return element
}

function select(label, options, value, change) {
  const input = node("select")
  for (const [id, text] of options) input.add(new Option(text, id))
  input.value = value
  input.onchange = () => change(input.value)
  return node("label", label, input)
}

function table(headers, rows) {
  const container = node("div", node("table",
    node("thead", node("tr", ...headers.map(h => node("th", h)))),
    node("tbody", ...rows.map(row => node("tr", ...row.map(c => node("td", c)))))))
  container.className = "scroll"
  return container
}

function sectionCount({ checked, unchecked, open }) {
  return checked.length + unchecked.length + open.length
}

const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0)
const short = r => r.model + " · " + r.commit.slice(0, 7)
const matches = (r, scope, rule) => (!scope || r.subdimension === scope) && (!rule || r.rule === rule)
const boundary = "Regelgrenze bedeutet außerhalb des festgelegten Prüfbereichs. Diese Fälle zählen nicht als Regelfehler."
function groups(rows) {
  const map = new Map()
  for (const r of rows) {
    const key = JSON.stringify([r.model, r.mode, r.commit, r.batch])
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(r)
  }
  return [...map.values()]
}

const categories={finding:"Mangelverdacht",clear:"Unauffällig",technical:"Nicht prüfbar",failed:"Prüfung fehlgeschlagen"}

// Preserve raw verdicts and coverage. Only translate completed task outcomes.
function outcome(row){
  if(row.valid===false)return {...row,status:"failed",reason:row.failure??"Die Modellantwort war ungültig oder unvollständig. Bitte die Prüfung wiederholen."}
  if(row.status==="notice")return {...row,status:row.reason?.includes("Belegauswahl gekürzt")?"technical":"finding"}
  if(row.status!=="open")return row
  if(row.rule==="C03")return {...row,status:"finding",reason:"Das Verweisziel "+row.target+" fehlt im Abschnittsverzeichnis. Bitte die Formularnummer prüfen."}
  if(row.direct)return {...row,status:"technical",reason:row.reason||"Die Prüfgrundlage ist nicht vollständig auswertbar."}
  return {...row,status:"failed",reason:row.reason||"Die Prüfung lieferte keine verwertbare Entscheidung."}
}

function reviewCounts(review,rule){
  const result=rule?review.byRule[rule]:review
  if(!result?.counts)return review.rules.length?{finding:result?.findings.length}:{}
  const {finding,notice,clear,technical}=result.counts
  const limited=(review.details??[]).filter(r=>(!rule||r.rule===rule)&&r.status==="notice"&&outcome(r).status==="technical").length
  return {finding:finding+notice-limited,clear,technical:technical+limited,failed:result.counts.failed??0}
}

function summary(counts) {
  const box=node("div")
  box.className="outcomes"
  for(const [key,label] of Object.entries(categories)){
    const item=node("div",node("b",counts[key] ?? "–"),label)
    item.className=key
    box.append(item)
  }
  return box
}

const verdicts={finding:"Befundmeldung",clear:"Unauffällig",open:"Offen",unknown:"Nicht lesbar"}
const modelName=name=>name==="qwen/qwen3.5-27b"?"Qwen3.5 27B":name
const firstPass=doc=>doc.reviews.find(r=>r.subdimension==="missingLinks")?.byRule.C04?.firstPass
function modelSummary(first,rows=[]){
  const box=node("section")
  box.className="primary"
  const counts=first ? ["finding","clear","open"].map(v=>first.items.filter(x=>x.status===v).length) : null
  const heading=first ? modelName(first.model)+" · C04 · "+first.items.length+" Aufträge" :
    rows.length ? "Erstprüfung · "+[...new Set(rows.flatMap(r=>modelName(r.model).split("/")))].join(" / ") : "Erstprüfung ausstehend"
  box.append(node("h3",heading))
  const grid=node("div")
  grid.className="first-grid"
  const fields=first ? ["Mangelverdacht","Unauffällig","Prüfung fehlgeschlagen"] : ["Aufträge","Befunde",rows.length && rows.every(r=>r.rule==="H01")?"Technisch offen":"Offen"]
  fields.forEach((label,i)=>grid.append(node("div",node("b",counts?counts[i]:rows.length?sum(rows,["tasks","findings","open"][i]):"–"),label)))
  box.append(grid, node("span",first?"Nach JavaScript-Auswertung · nur Qwen-Aufträge":rows.length?"Vor der fachlichen Nachprüfung":"Keine Aufträge ausgewiesen"))
  return box
}

function modelDetails(first){
  const {items}=first
  const block=node("section",node("h3",modelName(first.model)+" · C04 vor fachlicher Kontrolle"),
    node("p","Pro Auftrag steht das Modellurteil vor der formalen Prüfung. Abgelehnte Antworten zählen als fehlgeschlagene Prüfungen."))
  const valid=items.filter(x=>x.valid)
  block.append(node("p",valid.length+" formal gültig · "+(items.length-valid.length)+" ungültig · "+
    valid.filter(x=>x.verdict==="finding").length+" gültige Befundmeldungen"))
  for(const [key,label] of Object.entries(verdicts)){
    const group=items.filter(x=>x.verdict===key)
    if(!group.length) continue
    const list=node("details",node("summary",label+" · "+group.length))
    list.addEventListener("toggle",()=>{
      if(!list.open || list.childElementCount>1) return
      for(const row of group) list.append(node("p",row.location+" → "+row.target+" · "+
        (row.valid?"formal gültig":"formal ungültig")+(row.checked?" · Erste Kontrolle · "+verdicts[row.checked]:"")))
    })
    block.append(list)
  }
  return block
}

function assessments(review,result,rule,pass) {
  const rows=(review.details??[]).filter(r=>!rule||r.rule===rule).map(outcome)
  const checked=rows.filter(r=>r.reviewed)
  const block=node("section",node("h2","Ergebnisse im Detail"))
  block.className="results"
  if(pass) block.append(modelDetails(pass),node("h3","Fachliche Bewertung"))
  if(review.subdimension==="missingLinks" && rule!=="C03")
    block.append(node("p","C04 dient bei Diagrammen und mehrteiligen Verweisen der fachlichen Unterstützung. Prüfen Sie diese Verweise auch bei einer automatischen Entwarnung am Original."))
  for(const f of result.findings){
    if(rows.some(r=>r.status==="finding" && r.rule===f.rule && r.reason===f.reason &&
      r.sources[0].location===f.sources?.[0]?.location)) continue
    const sources=f.sources??[f]
    rows.push({rule:f.rule,status:"finding",sources,reason:f.reason,provision:f.provision,
      title:sources.map(s=>s.section??s.location).join(" → ")})
  }
  if(!review.rules.length) block.append(node("p","Keine Regeln hinterlegt. Die fachliche Prüfung steht aus."))
  else if(!result.counts) block.append(node("p","Die Auswertung weist nur Befunde und offene Aufträge aus. Ein Strich kennzeichnet nicht ausgewiesene Kategorien."))
  else if(checked.length) block.append(node("p","Fachliche Nachprüfung von "+checked.length+" Aufträgen. Gleiche Themen sind zusammengefasst. Die Übersicht zählt einzelne Aufträge."))
  else if(!rows.length) block.append(node("p","Keine auffälligen Fundstellen."))
  const topics=new Map()
  for(const row of rows){
    const key=JSON.stringify([row.rule,row.status,row.title??row.id,row.reason])
    if(!topics.has(key)) topics.set(key,[])
    topics.get(key).push(row)
  }
  for(const key of Object.keys(categories)) for(const group of topics.values()){
    const first=group[0]
    if(first.status!==key) continue
    const sources=new Map(group.flatMap(r=>r.sources).map(s=>[s.location+"|"+s.quote,s]))
    const refs=[...new Set([...sources.values()].map(s=>s.section))]
    const evidence=node("details",node("summary","Fundstellen · "+refs.join(" · ")))
    if(review.subdimension==="missingLinks"){
      for(const row of group){
        evidence.append(node("h4",row.sources.map(s=>s.section).join(" → ")+(row.method==="reuse"?" · Abgleich mit "+row.from.split("/")[0]:row.method==="form"?" · Formularabgleich":"")))
        const item=pass && pass.items.find(x=>x.id===row.id)
        if(item) evidence.append(node("p",modelName(pass.model)+" · "+verdicts[item.verdict]+" · "+(item.valid?"formal gültig":"formal ungültig")))
        for(const s of row.sources) evidence.append(node("strong",s.location),node("blockquote",s.quote))
      }
    } else for(const s of sources.values()) evidence.append(node("strong",s.location),node("blockquote",s.quote))
    const entry=node("section",node("small",categories[key]+" · "+first.rule+" · "+group.length+(group.length===1?" Auftrag":" Aufträge")),
      node("h3",first.title??refs.join(" / ")),node("p",first.reason),evidence)
    entry.className="issue "+key
    if(first.provision) entry.append(node("p",first.provision))
    block.append(entry)
  }
  return block
}

function methods(data, doc, scope, rule) {
  const panel = node("div")
  panel.className = "methods"
  for (const [source, heading] of [[data.originals, "Regelprüfung"], [data.crosscheck, "Freie Gegenprüfung"]]) {
    const part = node("section", node("h3", ["contradictions","missingLinks"].includes(scope) ? heading+" · automatische Auswertung" : heading))
    const sets = groups(source.filter(r => r.document === doc && matches(r, scope, rule)))
    if (!sets.length) part.append(node("p", "Ausstehend"))
    for (const rows of sets) {
      const n = key => sum(rows, key)
      part.append(node("small", short(rows[0])))
        if (rows[0].mode === "rules") {
        part.append(node("p", n("tasks") + " JS-Prüfaufträge · " + n("findings") + " Befunde · " + n("open") + (rows[0].rule==="H01"?" technisch nicht durchführbar":" offen")))
      } else {
        part.append(node("p", n("pairs") + " Prüffälle, davon " + n("supplements") + " ergänzend"),
          node("p", "Erfasst " + n("captured") + " · Übersehen " + n("overlooked") + " · Regelgrenze " + n("outOfScope") + (rows[0].rule==="H01"?" · Technisch nicht durchführbar ":" · Offen ") + n("open")),
          node("details", node("summary", "Was zählt als Regelgrenze?"), boundary))
      }
    }
    panel.append(part)
  }
  return panel
}

function blindLink(rule) {
  const link=node("a",rule ? "Fähigkeitsstand · "+rule : "Fähigkeitsstand der Regeln")
  link.href="#validation"+(rule?"/"+rule:"")
  return node("p",link)
}

function review(data, documentId, subdimension, rule) {
  const { documents, dimensions, rules } = data
  const doc = documents.find(d => d.id === documentId) ?? documents[0]
  const scope = dimensions.find(d => d.id === subdimension) ?? dimensions[0]
  const review = doc.reviews.find(r => r.subdimension === scope.id)
  const result = review.rules.includes(rule) ? review.byRule[rule] : review
  const controls = node("div",
    select("Fassung", documents.map(d => [d.id, d.id]), doc.id,
      id => location.hash = "review/" + id + "/" + scope.id),
    select("Unterdimension", dimensions.map(d => [d.id, d.group + " · " + d.label]), scope.id,
      id => location.hash = "review/" + doc.id + "/" + id))
  const active=review.rules.includes(rule) ? rule : null
  const picker=select("Regel",
    [["",review.rules.length ? "Alle" : "Keine Regeln"],...review.rules.map(id=>[id,id])],active??"",
    id=>location.hash="review/"+doc.id+"/"+scope.id+"/"+id)
  picker.querySelector("select").disabled=!review.rules.length
  controls.append(picker)
  controls.className="row filters"

  const heading=node("h2",scope.label)
  const first=scope.id==="missingLinks" && active!=="C03" && firstPass(doc)
  const initial=data.originals.filter(r=>r.document===doc.id && matches(r,scope.id,active))
  const metrics=reviewCounts(review,active)
  const card=node("article",node("small",doc.id+" · "+doc.date+" · "+sectionCount(review.coverage)+" Abschnitte"),
    heading,modelSummary(first,initial),node("h3",active?"Fachliches Ergebnis · "+active:"Fachliches Ergebnis · alle Regeln"),summary(metrics))
  card.className="review"
  const stats=node("div")
  stats.className="stats"
  const coverage=node("section",node("h2","Prüfumfang nach Abschnitten"),stats)
  coverage.className="coverage"
  const sections=node("details",node("summary","Abschnitte und Bildseiten"))
  for(const [key,label] of Object.entries(labels)){
    const ids=result.coverage[key]
    stats.append(node("div",node("b",ids.length),label))
    if(ids.length) sections.append(node("p",label+" · "+ids.join(", ")))
  }
  if(doc.imagePages.length) sections.append(node("p","Unverarbeitete Bildseiten · "+doc.imagePages.join(", ")))
  coverage.append(sections)
  const notes=node("details",node("summary","Prüfregeln und Zählweise"))
  notes.className="ruleText"
  for(const id of result.rules??[active]) notes.append(node("p",id+" · "+rules[id]))
  if(scope.id==="discontinuities"){
    notes.append(node("p","Gezählt werden Abschnitte mit ausgewählten Übergängen. Weitere Abläufe bleiben ungeprüft."))
    if(active!=="H04") notes.append(node("p","H03 prüft je Prozessabschnitt den gerichteten Graphen mit Seitenanschlüssen. Organigramme und Informationsflüsse bleiben außen vor. BWLV enthält keine Prozessdiagramme. Offene Wege ohne eindeutige Fortsetzungspflicht ergeben Prüfhinweise."))
    if(active!=="H03") notes.append(node("p","H04 prüft ausgewählte zeitliche Voraussetzungen und direkte Wege zu einer Entscheidung, die Schritte eines Parallelwegs umgehen. JavaScript prüft die zeitliche Folge und den Bezug zwischen Antrag, Zustimmung und Ausführung. H04 verfehlt die geforderte Sensitivität. Die Belegzuordnungen sind fachlich zu kontrollieren."))
  }
  if(scope.id==="gaps"){
    notes.append(node("p","Gezählt werden Abschnitte mit ausgewählten Ausgangsstellen."))
    if(rule!=="H02") notes.append(node("p","H01 prüft lokal die Anzahl der Einträge oder Diagramme und die Belegung ausdrücklich angekündigter Tabellenspalten. Die inhaltliche Richtigkeit und die Vollständigkeit des gesamten Abschnitts bleiben ungeprüft."))
    if(rule!=="H01") notes.append(node("p","H02 prüft ausdrücklich benötigte quantitative Angaben und Grenzwerte bei vollständigen Fallunterscheidungen. Zuständigkeiten und die inhaltliche Richtigkeit der Zahlen bleiben ungeprüft."))
  }
  if(scope.id==="contradictions") notes.append(node("p","Gezählt werden Abschnitte mit ausgewählten Textpaaren. Die übrigen Inhalte der Abschnitte bleiben ungeprüft."))
  if(scope.id==="missingLinks") notes.append(node("p","Gezählt wird der verweisende Abschnitt. C03 prüft die Existenz, C04 den fachlichen Bezug. Die fachlich geprüften Befunde sind enthalten. Die Fundstellen zeigen Auszüge."))
  if(scope.id==="missingLinks" && active!=="C03") notes.append(node("p","Bei zulässigen externen Verweisen genügt ein eindeutig bezeichnetes, fachlich passendes Ziel. Die externen Dokumente selbst bleiben ungeprüft."))
  if(scope.id==="contradictions") notes.append(node("p","Der ergänzende Vergleich von Rollen, Fristen und Verfahren mit den Diagrammen ergab keine weiteren eindeutigen Widersprüche. Er zählt separat von den Textpaaren."))
  if(!review.rules.length) notes.append(node("p","Für diese Unterdimension sind noch keine Prüfregeln hinterlegt. Alle Abschnitte sind ungeprüft."))
  coverage.append(notes)
  card.append(coverage,assessments(review,result,active,first))
  view.append(controls,card,methods(data,doc.id,scope.id,active),blindLink(active))
}

function comparison(data, metric = "findings") {
  const { documents, dimensions } = data
  const options = [["findings","Mangelverdacht"],["checked","Prüfumfang"],["open","Offene Abschnitte"],["clear","Unauffällig"],["technical","Nicht prüfbar"],["failed","Prüfung fehlgeschlagen"]]
  const rows = []
  for (const scope of dimensions) {
    const results = documents.map(d => d.reviews.find(r => r.subdimension === scope.id))
    const rules = new Set(results.flatMap(r => r.rules))
    for (const rule of [null, ...rules]) {
      const cells = results.map(r => {
        const data = rule ? r.byRule?.[rule] : r
        let value = "–"
        if (["clear","technical","failed"].includes(metric)) value=reviewCounts(r,rule)[metric]??"–"
        else if (data && metric === "checked") {
          const c = data.coverage
          value = c.checked.length + " / " + sectionCount(c)
        } else if (data && r.rules.length) {
          value = metric === "open" ? data.coverage.open.length : reviewCounts(r,rule).finding
        }
        const link = node("a", value)
        link.href = "#review/" + r.documentId + "/" + scope.id + (rule ? "/" + rule : "")
        link.ariaLabel = r.documentId + " · " + (rule ?? scope.label) + " · " + value
        return link
      })
      rows.push([scope.group, rule ?? scope.label, ...cells])
    }
  }
  view.append(select("Kennzahl", options, metric, value => location.hash = "comparison/" + value),
    node("p", "– bedeutet ungeprüft oder Kennzahl nicht verfügbar. Der Prüfumfang zeigt geprüfte Abschnitte im Verhältnis zur Gesamtzahl."),
    table(["Dimension", "Unterdimension / Regel", ...documents.map(d => d.id)], rows))
}

// Scope notes are specific to the assessed variant. Never carry them into a new test.
const capabilities={
  C01:["Widersprüchliche Angaben","48","Empfänger, Versandwege und Fristen für denselben Sachverhalt."],
  C02:["Widersprüchliche Festlegungen","45","Unvereinbare Vorgaben für denselben Vorgang."],
  C03:["Fehlende Verweisziele","08","Existiert der genannte Abschnitt im Handbuch?"],
  C04:["Fachlich unpassende Verweisziele","51","Die Werte gelten für Diagramme. Diagramme und mehrteilige Verweise auch bei Entwarnung fachlich prüfen."],
  H01:["Unvollständige Inhalte","18","Anzahl angekündigter Listeneinträge und Diagramme sowie Belegung zugesagter Tabellenfelder."],
  H02:["Fehlende quantitative Festlegungen","20","Größen und Grenzwerte in kurzen, ausdrücklich vollständigen Fallaufteilungen. Zuständigkeiten sind ausgenommen."],
  H03:["Unterbrochene Prozesspfade","23","Kurze Prozessdiagramme mit Schleifen, fehlendem Nein-Zweig oder gefordertem Rückweg."],
  H04:["Nicht nachvollziehbare Prozessübergänge","25","Die Werte gelten für JavaScript allein. Die Nachschärfung ist noch nicht unabhängig bestätigt."]
}

function validation({dimensions,documents,runs},selected) {
  const current=new Map()
  for(const r of runs){
    if(r.basis!=="blind"||r.mode!=="rules")continue
    const prior=current.get(r.rule)
    if(!prior||Number(r.batch)>Number(prior.batch))current.set(r.rule,r)
  }
  const status=r=>{
    if(!r||r.positives<20||r.negatives<20)return "Ausstehend"
    return r.tp>=0.9*r.positives && r.tp>=0.9*(r.tp+r.fp)?"Ziel erreicht":"Ziel verfehlt"
  }
  const areas=dimensions.map(d=>({...d,ids:[...new Set(documents.flatMap(doc=>
    doc.reviews.find(s=>s.subdimension===d.id)?.rules??[]))]}))
  const ids=areas.flatMap(a=>a.ids)
  const passed=ids.filter(id=>status(current.get(id))==="Ziel erreicht").length
  view.append(node("h2",passed+" von "+ids.length+" Regeln erreichen beide Zielwerte"),
    node("p","Im geprüften Umfang müssen mindestens 90 % der Meldungen zutreffen (Präzision) und mindestens 90 % der Fehler erkannt werden (Sensitivität). Der Blindtest umfasst je Regel mindestens 20 Fehlerfälle und 20 zulässige Gegenbeispiele."))
  for(const area of areas.filter(a=>a.ids.length)){
    const section=node("section",node("h2",area.group+" · "+area.label))
    section.className="ability"
    for(const id of area.ids){
      const r=current.get(id)
      const [name,batch,note]=capabilities[id]??[id]
      const badge=node("span",status(r))
      badge.className="status "+(status(r)==="Ziel erreicht"?"clear":status(r)==="Ziel verfehlt"?"finding":"")
      const body=node("div",node("b",id+" · "+name))
      if(r&&batch===r.batch)body.append(node("p",note))
      if(r)body.append(node("small",modelName(r.model)+" · "+r.tp+" von "+r.positives+" Fehlern erkannt · "+r.fp+
        (r.fp===1?" Fehlalarm":" Fehlalarme")+" bei "+r.negatives+" Gegenbeispielen"))
      const row=node("div",body,badge,node("div","Präzision",node("b",r?.precision??"–")),
        node("div","Sensitivität",node("b",r?.sensitivity??"–")))
      row.dataset.rule=id
      section.append(row)
    }
    view.append(section)
  }
  const missing=areas.filter(a=>!a.ids.length)
  if(missing.length)view.append(node("h2","Noch nicht verfügbar"),...Array.from(new Set(missing.map(a=>a.group)),
    group=>node("p",group+" · "+missing.filter(a=>a.group===group).map(a=>a.label).join(", "))))
  if(selected)Array.from(view.querySelectorAll("[data-rule]")).find(el=>el.dataset.rule===selected)?.scrollIntoView({block:"center"})
}

const finalLabels=categories

// Original snapshots are keyed by edition, rule and stable task ID. A later
// partial run replaces only its own tasks, even if the answer was rejected.
function latestOriginals({documents,originals}) {
  const latest=new Map()
  for(const doc of documents) for(const scope of doc.reviews){
    function add(item,rule,meta){
      const key=JSON.stringify([doc.id,rule,item.id])
      const row={...item,doc:doc.id,rule,scope:scope.subdimension,model:meta.model,
        commit:meta.commit,batch:meta.batch}
      if(!latest.has(key) || Number(row.batch??0)>Number(latest.get(key).batch??0)) latest.set(key,row)
    }
    for(const item of scope.automatic??[]){
      const candidates=originals.filter(r=>r.document===doc.id && r.rule===item.rule)
      const models=candidates.filter(r=>r.model!=="JavaScript" && r.model!==scope.byRule[item.rule]?.firstPass?.model)
      const meta=item.direct ? candidates.find(r=>r.model==="JavaScript")??candidates[0] : models.length===1 ? models[0] : null
      add(item,item.rule,{...meta,model:item.direct?"JavaScript":meta?.model?.replace(/^JavaScript\//,"")??"–"})
    }
    for(const [rule,result] of Object.entries(scope.byRule)){
      for(const pass of [result.firstPass,...(result.passes??[])]){
        if(pass) for(const item of pass.items) add(item,rule,pass)
      }
    }
  }
  return [...latest.values()]
}

function results(data, selected, edition) {
  const {documents,rules,runs}=data
  const all=latestOriginals(data).map(outcome)
  const ids=[...new Set([...Object.keys(rules),...all.map(x=>x.rule),...runs.map(x=>x.rule)])].sort()
  const name=rule=>(rules[rule]??rule).split(/[:.]/)[0]
  const summary=ids.map(rule=>{
    const cases=all.filter(x=>x.rule===rule)
    const link=node("a",rule+" · "+name(rule))
    link.href="#results/"+rule
    return [link,cases.length||"–",...Object.keys(finalLabels).map(k=>
      cases.length?cases.filter(x=>x.status===k).length:"–")]
  })
  const head=node("section",node("h2","Automatische Prüfung der Originale"),
    node("p","Je Auftrag zählt das Ergebnis nach der JavaScript-Auswertung. Ungültige Modellantworten gelten als fehlgeschlagene Prüfungen. Die spätere fachliche Nachprüfung ist getrennt im Review zu sehen."),
    table(["Regel","Aufträge",...Object.values(finalLabels)],summary))
  function method(model){
    return model==="JavaScript" || model==="–" ? model : modelName(model)+" → JS"
  }
  const rule = ids.includes(selected) ? selected : ""
  const doc = documents.some(d=>d.id===edition) ? edition : ""
  const group = node("section",node("h2","Ergebnisse nach Fundstelle"))
  const filters = node("div")
  filters.className="q-filters"
  const choose=(title,choices,value)=>select(title,choices,value,()=>refresh())
  const titles={Titel:"Titelblatt",Verzeichnis:"Inhaltsverzeichnis","0":"Übersicht",
    A:"Allgemeine Beschreibung",B:"Allgemeine Verfahren",C:"Instandhaltung",
    D:"Aufrechterhaltung der Lufttüchtigkeit",E:"Begleitdokumente"}
  const chapter=choose("Kapitel",[["","Alle Kapitel"]],"")
  const picker=chapter.querySelector("select")
  function updateChapters(version){
    const available=new Set(documents.filter(d=>!version||d.id===version)
      .flatMap(d=>Object.values(d.reviews[0].coverage).flat()).map(id=>id.split(".")[0]))
    const selected=picker.value
    picker.length=1
    const order=["Titel","0","Verzeichnis","A","B","C","D","E"]
    for(const id of new Set([...order,...available])){
      if(!available.has(id)) continue
      const label=titles[id] && id.length===1 ? id+" · "+titles[id] : titles[id]??id
      picker.add(new Option(label,id))
    }
    picker.value=available.has(selected) ? selected : ""
  }
  function inChapter(text,id){
    // Repeated PDF locations may include diagram node letters. Only match section IDs.
    const parts=(text??"").split(" · ")
    return parts.some((part,i)=>(i===0 || parts[i+1]?.startsWith("PDF ")) &&
      (part===id || part.startsWith(id+".")))
  }
  const search=node("input")
  search.type="search"
  search.placeholder="Abschnitt, Seite oder Ziel"
  search.oninput=()=>refresh()
  filters.append(choose("Regel",[["","Alle Regeln"],...ids.map(id=>[id,id+" · "+name(id)])],rule),
    choose("Fassung",[["","Alle Fassungen"],...documents.map(d=>[d.id,d.id])],doc),chapter,
    choose("Endergebnis",[["","Alle Ergebnisse"],...Object.entries(finalLabels)],""),
    choose("Prüfweg",[["","Alle Prüfwege"],...[...new Set(all.map(x=>x.model))].sort().map(m=>[m,method(m)])],""),
    node("label","Fundstelle suchen",search))
  const output=node("div")
  group.append(filters,node("small","Der Kapitelfilter berücksichtigt auch Unterkapitel und Verweisziele."),output)
  const order=Object.keys(finalLabels)
  function refresh(){
    const [code,version,,status,model]=Array.from(filters.querySelectorAll("select"),s=>s.value)
    if(picker.dataset.version!==version){
      updateChapters(version)
      picker.dataset.version=version
    }
    const query=search.value.toLowerCase().trim().split(/\s+/)
    const rows=all.filter(x=>(!code || x.rule===code) && (!version || x.doc===version)
      && (!picker.value || inChapter(x.location,picker.value) || inChapter(x.target,picker.value))
      && (!status || x.status===status) && (!model || x.model===model)
      && query.every(word=>[x.location,x.target,x.doc,x.rule].join(" ").toLowerCase().includes(word)))
    rows.sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status))
    const counts=node("p",rows.length+" von "+all.length+" Aufträgen")
    counts.setAttribute("role","status")
    output.replaceChildren(counts)
    if(!rows.length){
      output.append(node("p",code && !all.some(x=>x.rule===code) ?
        "Für "+code+" liegen keine Einzelergebnisse am Original vor." : "Keine Treffer für diese Auswahl."))
      return
    }
    const header=["Endergebnis","Fassung","Regel","Fundstelle","Ziel / weitere Stelle","Prüfweg","Rohurteil"]
    const grid=table(header,[])
    const body=grid.querySelector("tbody")
    const more=node("button")
    let shown=0
    function append(){
      for(const row of rows.slice(shown,shown+50)){
        const link=node("a",row.doc)
        link.href="#review/"+row.doc+"/"+row.scope+"/"+row.rule
        const label=node("span",finalLabels[row.status]??"–")
        label.className="status "+row.status
        const raw=row.verdict ? (verdicts[row.verdict]??"–")+(row.valid===false?" · ungültig":"") : "–"
        body.append(node("tr",...[label,link,row.rule,row.location,row.target||"–",
          method(row.model),raw].map((x,i)=>{
            const cell=node("td",x)
            cell.dataset.label=header[i]
            return cell
          })))
        shown++
      }
      more.hidden=shown===rows.length
      more.textContent="Weitere "+Math.min(50,rows.length-shown)+" anzeigen"
    }
    more.onclick=append
    append()
    output.append(grid,more)
  }
  head.className="consolidated"
  group.className="locations"
  view.append(head,group)
  refresh()
  if(rule) group.scrollIntoView({block:"start"})
}

let reviewData
async function load(name) {
  if(name==='review' && reviewData)return reviewData
  const response = await fetch(name + ".v1.json?v=sources3",{cache:"no-cache"})
  if (!response.ok) throw new Error(name)
  const data = await response.json()
  if (data.version !== 1) throw new Error(name)
  if(name==="review")reviewData=data
  return data
}

async function render() {
  const hash = location.hash
  const [route, first, second, third] = hash.slice(1).split("/")
  const page = !route || route==="check" ? "check" : ["comparison", "validation", "results"].includes(route) ? route : "review"
  document.querySelector("#expert").hidden=page==="check"
  title.textContent = { check:"Handbuch prüfen", results: "Prüfergebnisse", review: "Einzelprüfung", comparison: "Fassungsvergleich", validation: "Aktueller Fähigkeitsstand" }[page]
  for (const link of document.querySelectorAll("nav a"))
    link.ariaCurrent = link.hash === "#" + page ? "page" : null
  view.replaceChildren("Ergebnisse werden geladen …")
  try {
    const data = Object.assign({}, ...await Promise.all([load("review"), load("validation")]))
    if (hash !== location.hash) return
    view.replaceChildren()
    if(page==="check") {
      const {check}=await import("./check.js?v=classes1")
      if(hash===location.hash) check({data,view,node,select,finalLabels,outcome,rows:latestOriginals(data)})
      return
    }
    const draw = { review, comparison, validation, results }[page]
    draw(data, first, second, third)
  } catch {
    if (hash === location.hash) view.replaceChildren("Ergebnisse konnten nicht geladen werden. Bitte erneut versuchen.")
  }
}

window.onhashchange = render
render()
