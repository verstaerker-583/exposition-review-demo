import {expandDocument,flatten} from "./review.js?v=auto1"
import {check,sourceAnchor} from "./check.js?v=auto1"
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
    for(const [i,item] of b.items.entries()){
      const li=node("li",...linked(item.text??item),...(item.children??[]).map(block))
      const marker=item.marker??b.marker?.replace(/^1/,String((b.start??1)+i))
      if(marker)li.dataset.marker=marker==="o"?"○":marker==="·"?"•":marker
      if(item.marker&&/^\d/.test(item.marker))li.value=parseInt(item.marker,10)
      list.append(li)
    }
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

const manuals=new Map()
async function loadManual(doc){
  const response=await fetch("manual-"+doc.id+".json",{cache:"no-cache"})
  if(!response.ok)throw Error()
  const manual=expandDocument(await response.json())
  const shape=items=>items.map(s=>[s.id,s.title,shape(s.children??[])])
  if(manual.id!==doc.id||manual.versionDate!==doc.date||
    JSON.stringify(shape(manual.sections))!==JSON.stringify(doc.outline))throw Error()
  return manual
}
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

async function manual({root,doc,picker,findings,openFinding}){
  const controls=node("div",picker)
  controls.className="checkFilters"
  const status=node("p","Handbuch wird geladen …")
  status.setAttribute("role","status")
  delete root.dataset.manual
  root.replaceChildren(controls,status)
  if(!manuals.has(doc.id))manuals.set(doc.id,loadManual(doc))
  const request=manuals.get(doc.id)
  let selected
  try{
    selected=await request
  }catch{
    if(manuals.get(doc.id)===request)manuals.delete(doc.id)
    if(!status.isConnected)return
    const retry=node("button","Erneut versuchen")
    retry.onclick=()=>manual({root,doc,picker,findings,openFinding})
    status.replaceChildren("Handbuch konnte nicht geladen werden. ",retry)
    return
  }
  if(!status.isConnected)return
  status.remove()
  const ids=new Set(flatten(doc.outline).map(([id])=>id))
  const address=(id,page,block)=>anchor(doc.id,id,page,block)
  const toc=items=>node("ul",...items.map(s=>{
    const li=node("li",manualLink(s.id+" "+s.title,address(s.id)))
    if(s.children?.length)li.append(toc(s.children))
    return li
  }))
  const contents=node("details",node("summary","Inhaltsverzeichnis"),toc(selected.sections))
  contents.id=address("contents")
  root.append(node("h2",selected.name+" · "+doc.date),contents)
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
      let parent,roman,letters,carry
      for(const p of s.content??[]){
        const tag=(element,i)=>{
          element.id=address(s.id,p.pdfPage,i+1)
          nodes.set(element.id,element)
          return element
        }
        for(let i=0;i<p.blocks.length;i++){
          const b=p.blocks[i]
          const hint=selected.layout?.[[s.id,p.pdfPage,i+1].join("/")]
          if(hint?.table){
            const grid=node("table")
            let span
            for(const [j,row] of hint.table.entries()){
              const tr=grid.insertRow()
              for(const cell of row){
                const td=node(j?"td":"th")
                for(const n of [cell].flat()){
                  if(td.childNodes.length)td.append(" ")
                  td.append(tag(node("span",...linked(p.blocks[n-1].text)),n-1))
                  i=n-1
                }
                tr.append(td)
                if(tr.cells.length===2)span=td
              }
              if(row.length===1)span.rowSpan++
            }
            article.append(node("div",grid))
            continue
          }
          if(hint==="roman"||hint==="letter"){
            const [mark,...words]=b.text.split(" ")
            if(!roman){roman=node("ol");article.append(roman)}
            if(hint==="letter"&&!letters){letters=node("ol");roman.lastElementChild.append(letters)}
            if(hint==="roman")letters=null
            const li=tag(node("li",...linked(words.join(" "))),i)
            li.dataset.marker=mark
            const list=letters??roman
            list.append(li)
            carry=words.length?null:li
            continue
          }
          if(carry||hint==="join"||hint==="joinChild"){
            const target=carry??(hint==="joinChild"?Array.from(parent.querySelectorAll("li")).at(-1):parent)
            target.append(" ",tag(node("span",...linked(b.text)),i))
            carry=null
            continue
          }
          roman=letters=null
          const part=tag(node("div"),i)
          if(hint==="strong")part.append(node("p",node("b",...linked(b.text))))
          else if(hint?.tail){
            // The last child also contains the remainder of the parent sentence.
            const [at,cut]=hint.tail
            const copy=structuredClone(b)
            const children=copy.items[at].children.at(-1).items
            const last=children.pop()
            children.push(last.slice(0,cut))
            const list=block(copy)
            list.children[at].append(...linked(last.slice(cut)))
            part.append(list)
          }else part.append(block(b))
          const previous=parent?.querySelector(":scope > ul:last-child, :scope > ol:last-child")
          const continued=b.type==="list"&&b.continuesPrevious&&previous&&previous.firstElementChild.dataset.marker===part.firstChild.firstElementChild?.dataset.marker
          if(parent&&(hint==="inside"||b.parentOnPreviousPage||continued)){
            parent.append(part)
          }else{
            article.append(part)
            parent=b.type==="list"?part.firstChild.lastElementChild:null
          }
        }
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
  const response = await fetch(name + ".v1.json?v=auto1",{cache:"no-cache"})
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
