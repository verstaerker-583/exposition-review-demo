import {expandCivil,flatten} from "./review.js?v=book2"
import {check,sourceAnchor} from "./check.js?v=book2"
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
    node("tbody", ...rows.map(row => node("tr", ...row.map((c,i) => {const cell=node("td",c);cell.dataset.label=headers[i];return cell}))))))
  container.className = "scroll"
  return container
}

const categories={finding:"Mangelverdacht",clear:"Unauffällig",technical:"Nicht prüfbar",failed:"Prüfung fehlgeschlagen"}
const capabilities={
  C01:["Widersprüchliche Angaben","48","Empfänger, Versandwege und Fristen für denselben Sachverhalt."],
  C02:["Widersprüchliche Festlegungen","45","Unvereinbare Vorgaben für denselben Vorgang."],
  C03:["Fehlende Verweisziele","08","Existiert der genannte Abschnitt im Handbuch?"],
  C04:["Fachlich unpassende Verweisziele","51","Diagramme und mehrteilige Verweise auch bei Entwarnung fachlich prüfen."],
  H01:["Unvollständige Inhalte","18","Anzahl angekündigter Listeneinträge und Diagramme sowie Belegung zugesagter Tabellenfelder."],
  H02:["Fehlende quantitative Festlegungen","20","Größen und Grenzwerte in kurzen, ausdrücklich vollständigen Fallaufteilungen. Zuständigkeiten sind ausgenommen."],
  H03:["Unterbrochene Prozesspfade","23","Kurze Prozessdiagramme mit Schleifen, fehlendem Nein-Zweig oder gefordertem Rückweg."],
  H04:["Nicht nachvollziehbare Prozessübergänge","26","Die lokale Prüfung umfasst kurze Genehmigungsabläufe ohne Diagramme."]
}


function htmlBlock(b,linked=text=>[text??""]){
  const block=part=>htmlBlock(part,linked)
  if(b.type==="paragraph")return node("p",...linked(b.text))
  if(b.type==="list"){
    const list=node(b.style==="ordered"?"ol":"ul")
    if(b.start)list.start=b.start
    for(const item of b.items)list.append(node("li",...linked(item.text??item),...(item.children??[]).map(block)))
    return list
  }
  if(b.type==="table"){
    const grid=node("table")
    if(b.caption)grid.append(node("caption",b.caption))
    const row=(cells,tag)=>node("tr",...cells.map(c=>node(tag,...(c?.blocks?c.blocks.map(block):linked(c?.text??c)))))
    if(b.columns)grid.append(node("thead",row(b.columns,"th")))
    grid.append(node("tbody",...b.rows.map(r=>row(r,"td"))))
    return grid
  }
}

let manuals=[]
const anchor=(edition,id,page,block)=>["manual",edition,id,page,block].filter(Boolean).join("/")
function manualLink(label,id){
  const link=node("a",label)
  link.href="#"+id
  return link
}
function jump(){
  const key=location.hash.slice(1)
  const target=document.getElementById(key)??document.getElementById(key.split("/").slice(0,3).join("/"))
  if(target)target.scrollIntoView()
}

function manual({root,doc,picker,data,findings,openFinding}){
  const controls=node("div",picker)
  controls.className="checkFilters"
  const file=node("input")
  file.type="file"
  file.accept=".json,application/json"
  controls.append(node("label","CAE.json lokal öffnen",file))
  delete root.dataset.manual
  const error=node("p")
  error.setAttribute("role","alert")
  root.replaceChildren(controls,error)
  file.onchange=async()=>{
    if(!file.files.length)return
    try{
      const input=JSON.parse(await file.files[0].text())
      if(input.schemaVersion!=="5.4"||input.documentType!=="Combined Airworthiness Exposition")throw Error()
      const list=expandCivil(input).documents
      const shape=items=>items.map(s=>[s.id,s.title,shape(s.children??[])])
      if(!list.length||new Set(list.map(d=>d.id)).size!==list.length||list.some(d=>{
        const ref=data.documents.find(r=>r.id===d.id)
        return !ref||d.versionDate!==ref.date||d.source.pageCount!==ref.pages||
          JSON.stringify(shape(d.sections))!==JSON.stringify(ref.outline)
      }))throw Error()
      if(!file.isConnected)return
      manuals=list
      if(!list.some(d=>d.id===doc.id))location.hash="manual/"+list[0].id
      else manual({root,doc,picker,data,findings,openFinding})
    }catch{error.textContent="Bitte die zugehörige CAE.json (5.4) auswählen."}
  }
  const selected=manuals.find(d=>d.id===doc.id)
  if(!selected){
    root.append(node("p","Für das vollständige Handbuch die private CAE.json auswählen. Sie bleibt bis zum Neuladen in diesem Browser."))
    return
  }
  const ids=new Set(flatten(doc.outline).map(([id])=>id))
  const address=(id,page,block)=>anchor(doc.id,id,page,block)
  const toc=items=>node("ul",...items.map(s=>{
    const li=node("li",manualLink(s.id+" "+s.title,address(s.id)))
    if(s.children?.length)li.append(toc(s.children))
    return li
  }))
  const contents=node("details",node("summary","Inhaltsverzeichnis"),toc(selected.sections))
  contents.id=address("contents")
  root.append(node("h2",selected.organization.name+" · "+doc.date),contents)
  function linked(text){
    return String(text??"").split(/(?<![\p{L}\d.])((?:[A-E]|0)(?:\.\d+)+(?:\.[a-z])?)(?![\p{L}\d]|\.\d)/gu)
      .map((part,i)=>i%2&&ids.has(part)?manualLink(part,address(part)):part)
  }
  function block(b){
    const content=htmlBlock(b,linked)
    if(content)return content
    if(b.type==="tableOfContents")return node("ul",...b.entries.map(x=>{
      const text=[x.number,x.title,x.page].filter(Boolean).join(" · ")
      return node("li",ids.has(x.number)?manualLink(text,address(x.number)):text)
    }))
    if(b.type==="referenceIndex")return node("ul",...b.entries.map(x=>node("li",x.reference+" · "+x.pages.join(", "))))
    if(b.type==="flowchart"){
      const chart=node("figure",node("figcaption",b.title||"Diagramm"," · Textansicht"))
      const names=new Map((b.nodes??[]).map(n=>[n.id,n.text||n.id]))
      const steps=node("ul")
      for(const [id,title] of names){
        const links=(b.edges??[]).filter(e=>e.from===id).map(e=>(e.label?e.label+" → ":"")+(names.get(e.to)??e.to))
        steps.append(node("li",...linked(title),links.length?" → "+links.join(" · "):""))
      }
      chart.append(steps)
      if(b.note)chart.append(node("p",b.note))
      return chart
    }
    return node("p",b.text||b.title||"Siehe Original-PDF")
  }
  const article=node("article")
  const nodes=new Map()
  function sections(items,depth){
    for(const s of items){
      const title=node("h"+Math.min(depth,6),s.id+" "+s.title)
      title.id=address(s.id)
      nodes.set(title.id,title)
      article.append(title)
      for(const p of s.content??[]){
        article.append(node("small","PDF "+p.pdfPage))
        p.blocks.forEach((b,i)=>{
          const part=node("div",block(b))
          part.id=address(s.id,p.pdfPage,i+1)
          nodes.set(part.id,part)
          article.append(part)
        })
      }
      sections(s.children??[],depth+1)
    }
  }
  sections(selected.sections,2)
  for(const entry of findings){
    const f=entry.finding
    const marked=new Set()
    for(const where of [f.location,...f.sources.map(s=>s.location),f.target]){
      const target=nodes.get(sourceAnchor(doc.id,where))??nodes.get(address(where.split(" · ")[0]))
      if(!target||marked.has(target))continue
      marked.add(target)
      const link=manualLink(f.rule+" · Mangelverdacht","check")
      link.onclick=()=>openFinding(entry)
      link.className="marker"
      target.append(link)
    }
  }
  root.append(article)
  root.dataset.manual=doc.id
  jump()
}

let reviewData
async function load(name) {
  if(name==='review' && reviewData)return reviewData
  const response = await fetch(name + ".v1.json?v=book2",{cache:"no-cache"})
  if (!response.ok) throw new Error(name)
  const data = await response.json()
  if (data.version !== 1) throw new Error(name)
  if(name==="review")reviewData=data
  return data
}

async function render() {
  const hash = location.hash
  const [route,...selection] = hash.slice(1).split("/")
  const page = ["manual","comparison","protocol"].includes(route) ? route : "check"
  if(page==="manual"&&selection[0]&&view.firstChild?.dataset?.manual===selection[0]){
    jump()
    return
  }
  title.textContent = {manual:"Handbuch",check:"Prüfen",comparison:"Vergleichen",protocol:"Prüfprotokoll"}[page]
  for (const link of document.querySelectorAll("nav a"))
    link.ariaCurrent = link.hash === "#" + page ? "page" : null
  view.replaceChildren("Ergebnisse werden geladen …")
  try {
    const data = Object.assign({}, ...await Promise.all([load("review"), load("validation")]))
    if (hash !== location.hash) return
    view.replaceChildren()
    check({manual,htmlBlock,data,view,node,select,table,labels:categories,capabilities,page,selection})
  } catch {
    if (hash === location.hash) view.replaceChildren("Ergebnisse konnten nicht geladen werden. Bitte erneut versuchen.")
  }
}

window.onhashchange = render
render()
