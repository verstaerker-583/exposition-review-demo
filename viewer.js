import {prepareChecks,matchesResult} from "./review.js?v=direct1"
import {check,session} from "./check.js?v=direct1"
const view = document.querySelector("#view")
const title = document.querySelector("h1")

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
        if(metric!=="pending"&&metric!=="checked"&&tasks.every(r=>r.pending))return "–"
        const count=tasks.filter(r=>matchesResult(r,metric)).length
        const n=metric==="checked"?count+" / "+tasks.length:count
        const link=node("a",n)
        link.href="#check/"+documents[i].id+"/"+rule+"/"+metric
        link.ariaLabel=[documents[i].id,rule,options.find(([id])=>id===metric)[1],n].join(" · ")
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

let reviewData
async function load(name) {
  if(name==='review' && reviewData)return reviewData
  const response = await fetch(name + ".v1.json?v=direct1",{cache:"no-cache"})
  if (!response.ok) throw new Error(name)
  const data = await response.json()
  if (data.version !== 1) throw new Error(name)
  if(name==="review")reviewData=data
  return data
}

async function render() {
  const hash = location.hash
  const [route, first, second, third] = hash.slice(1).split("/")
  const page = ["comparison","validation"].includes(route) ? route : "check"
  title.textContent = { check:"Handbuch prüfen", comparison: "Fassungsvergleich", validation: "Aktueller Fähigkeitsstand" }[page]
  for (const link of document.querySelectorAll("nav a"))
    link.ariaCurrent = link.hash === "#" + page ? "page" : null
  view.replaceChildren("Ergebnisse werden geladen …")
  try {
    const data = Object.assign({}, ...await Promise.all([load("review"), load("validation")]))
    if (hash !== location.hash) return
    view.replaceChildren()
    if(page==="check"){
      check({data,view,node,select,finalLabels:categories,capabilities,selection:route==="check"?[first,second,third]:[]})
    }else if(page==="comparison")comparison(data,first)
    else validation(data,first)
  } catch {
    if (hash === location.hash) view.replaceChildren("Ergebnisse konnten nicht geladen werden. Bitte erneut versuchen.")
  }
}

window.onhashchange = render
render()
