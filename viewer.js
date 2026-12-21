import {prepareChecks} from "./review.js?v=tree4"
import {check,session} from "./check.js?v=tree4"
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

const categories={finding:"Mangelverdacht",clear:"Unauffällig",technical:"Nicht prüfbar",failed:"Prüfung fehlgeschlagen"}
const verdicts={finding:"Befundmeldung",clear:"Unauffällig",open:"Offen",unknown:"Nicht lesbar"}
const modelName=name=>name==="qwen/qwen3.5-27b"?"Qwen3.5 27B":name
function comparison(data,metric="finding"){
  const {documents,dimensions}=data
  const options=[...Object.entries(categories),["pending","Ausstehend"],["checked","Durchgeführt"]]
  if(!options.some(([k])=>k===metric))metric="finding"
  const sets=documents.map(doc=>prepareChecks(doc,true,session).rows)
  const rows=[]
  for(const scope of dimensions){
    const rules=[...new Set(sets.flat().filter(r=>r.scope===scope.id).map(r=>r.rule))]
    for(const rule of rules){
      const cells=sets.map((set,i)=>{
        const tasks=set.filter(r=>r.rule===rule)
        if(!tasks.length)return "–"
        const completed=tasks.filter(r=>!r.pending)
        const n=metric==="checked"?completed.length+" / "+tasks.length:metric==="pending"?tasks.length-completed.length:
          completed.length?completed.filter(r=>r.resultClass===metric).length:"–"
        const link=node("a",n)
        link.href="#review/"+documents[i].id+"/"+scope.id+"/"+rule
        return link
      })
      rows.push([scope.label,rule,...cells])
    }
  }
  view.append(select("Kennzahl",options,metric,value=>location.hash="comparison/"+value),
    node("p","Lokal + Modell · Durchgeführt zeigt abgeschlossene Aufträge im Verhältnis zu allen Aufträgen. Ein Strich bedeutet, dass keine Auswertung vorliegt."),
    table(["Unterdimension","Regel",...documents.map(d=>d.id)],rows))
}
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

function results(data, selected, edition) {
  const {documents,rules,runs}=data
  const all=documents.flatMap(doc=>prepareChecks(doc,true,session).rows).filter(r=>!r.pending)
  const ids=[...new Set(all.map(x=>x.rule))].sort()
  const name=rule=>capabilities[rule]?.[0]??rule
  const summary=rows=>[...new Set(rows.map(r=>r.rule))].sort().map(rule=>{
    const cases=rows.filter(x=>x.rule===rule)
    const link=node("a",rule+" · "+name(rule))
    link.href="#results/"+rule
    return [link,cases.length||"–",...Object.keys(finalLabels).map(k=>
      cases.length?cases.filter(x=>x.resultClass===k).length:"–")]
  })
  const head=node("section",node("h2","Automatische Prüfung der Originale"),
    node("p","Je Auftrag zählt das Ergebnis nach der JavaScript-Auswertung. Ungültige Modellantworten gelten als fehlgeschlagene Prüfungen."))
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
      .flatMap(d=>d.outline.map(([id])=>id)).map(id=>id.split(".")[0]))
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
      && (!status || x.resultClass===status) && (!model || x.model===model)
      && query.every(word=>[x.location,x.target,x.doc,x.rule].join(" ").toLowerCase().includes(word)))
    rows.sort((a,b)=>order.indexOf(a.resultClass)-order.indexOf(b.resultClass))
    const counts=node("p",rows.length+" von "+all.length+" Aufträgen")
    counts.setAttribute("role","status")
    head.querySelector(".scroll")?.remove()
    head.hidden=!rows.length
    if(rows.length)head.append(table(["Regel","Aufträge",...Object.values(finalLabels)],summary(rows)))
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
        const label=node("span",finalLabels[row.resultClass]??"–")
        label.className="status "+row.resultClass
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
  const response = await fetch(name + ".v1.json?v=tree4",{cache:"no-cache"})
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
    if(page==="check"||page==="review"){
      check({data,view,node,select,finalLabels,capabilities,expert:page==="review",first,second,third})
      return
    }
    const draw = {comparison,validation,results}[page]
    draw(data, first, second, third)
  } catch {
    if (hash === location.hash) view.replaceChildren("Ergebnisse konnten nicht geladen werden. Bitte erneut versuchen.")
  }
}

window.onhashchange = render
render()
