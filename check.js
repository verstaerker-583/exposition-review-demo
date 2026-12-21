import {excerptsFor,prepareChecks,checkTree,filterChecks,matchesResult,responseFormat,modelResult} from "./review.js?v=work1"

export const session=new Map()
const endpoint="https://openrouter.ai/api/v1/"
const options={credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"}
let model="qwen/qwen3.5-27b"
const section=text=>text?.split(" · ")[0]
const flatten=items=>items.flatMap(item=>[item,...flatten(item[2])])
const money=value=>value.toLocaleString("de",{maximumSignificantDigits:4})+" USD"


const state={edition:"",chapter:"",status:"finding",group:"",rule:"",includeModel:false,useSaved:true,filter:"",focus:""}
const ratings={open:"Offen",confirmed:"Mangel bestätigt",dismissed:"Kein Mangel",ignored:"Nicht bewertet"}
const books=new Map()
function bookFor(doc){
  if(books.has(doc.id))return books.get(doc.id)
  const key="exposition-review.v1."+doc.id
  let raw=null,records=[],blocked=false
  try{
    raw=localStorage.getItem(key)
    if(raw)records=JSON.parse(raw)
    if(!Array.isArray(records)||records.some(r=>!r?.finding?.id||!Object.hasOwn(ratings,r.rating)))throw Error()
  }catch{blocked=true;records=[]}
  const book={records,blocked,save(next){
    try{
      if(blocked||localStorage.getItem(key)!==raw)throw Error()
      const value=JSON.stringify(next)
      localStorage.setItem(key,value)
      raw=value
    }catch{book.blocked=true}
    book.records=next
  }}
  books.set(doc.id,book)
  return book
}

export function check({data,view,node,select,table,labels,capabilities,page,selection}){
  const metrics={...labels,pending:"Noch nicht geprüft",checked:"Durchgeführt"}
  const [edition,rule,status,mode,saved,chapter]=selection
  if(page==="check"&&data.documents.some(d=>d.id===edition)&&Object.hasOwn(metrics,status)){
    Object.assign(state,{edition,rule,status,includeModel:mode!=="local",useSaved:saved!=="off",chapter:chapter||"",focus:""})
  }
  if(page==="comparison"&&Object.hasOwn(metrics,edition))state.status=edition
  state.edition ||= data.documents[0].id
  const root=node("div")
  root.className="checks "+page
  view.append(root)
  const warning=node("p","Lokales Speichern nicht möglich oder Arbeitsstand in einem anderen Tab geändert. Bitte vor dem Neuladen JSON exportieren.")
  warning.setAttribute("role","alert")
  function button(label,action,pressed){
    const b=node("button",label)
    b.onclick=action
    if(pressed!==undefined)b.setAttribute("aria-pressed",String(pressed))
    return b
  }
  function change(values){
    Object.assign(state,values)
    draw()
  }
  function draw(message=""){
    const {edition,includeModel,useSaved,group}=state
    const doc=data.documents.find(d=>d.id===edition)
    const outline=flatten(doc.outline)
    const index=new Map(outline.map(([id],i)=>[id,i]))
    if(!index.has(state.chapter))state.chapter=""
    const {chapter,status}=state
    const prepared=d=>prepareChecks(d,includeModel,session,useSaved)
    const book=bookFor(doc)
    const save=records=>{
      book.save(records)
      if(book.blocked)root.prepend(warning)
    }
    const picker=select("Fassung",data.documents.map(d=>[d.id,d.id]),edition,v=>change({edition:v,chapter:"",focus:""}))
    const result=select("Ergebnis",[...(page==="check"?[["","Alle"]]:[]),...Object.entries(metrics).filter(([id])=>includeModel||id!=="pending")],
      status|| (page==="comparison"?"checked":""),status=>change({status,focus:""}))
    const mode=node("div")
    mode.className="mode"
    for(const enabled of [false,true])mode.append(button(enabled?"Lokal + Modell":"Lokal",()=>
      change({includeModel:enabled,status:!enabled&&status==="pending"?"finding":status}),includeModel===enabled))
    const bar=node("div",mode)
    bar.className="row"
    if(includeModel){
      const toggle=node("input")
      toggle.type="checkbox"
      toggle.checked=useSaved
      toggle.onchange=()=>change({useSaved:toggle.checked})
      const label=node("label",toggle," Vorliegende Modellergebnisse verwenden")
      label.className="toggle"
      bar.append(label)
    }
    const chapters=select("Kapitel",[["","Alle"],...outline.map(([id,title])=>[id,id+" "+title])],chapter,chapter=>change({chapter,focus:""}))
    const controls=node("div")
    controls.className="checkFilters"
    root.replaceChildren()
    if(page!=="protocol")root.append(bar)
    root.append(controls)
    if(message)root.append(node("p",message))
    if(page==="comparison"){
      controls.append(chapters,result)
      const metric=status||"checked"
      const sets=data.documents.map(d=>chapter&&!flatten(d.outline).some(([id])=>id===chapter)?[]:filterChecks(d,prepared(d).rows,{chapter}))
      const matrix=[]
      for(const area of data.dimensions){
        for(const code of new Set(sets.flat().filter(r=>r.scope===area.id).map(r=>r.rule))){
          const cells=sets.map((rows,i)=>{
            const tasks=rows.filter(r=>r.rule===code)
            if(!tasks.length||(!["pending","checked"].includes(metric)&&tasks.every(r=>r.pending)))return "–"
            const count=tasks.filter(r=>matchesResult(r,metric)).length
            const d=data.documents[i].id
            const link=node("a",metric==="checked"?count+" / "+tasks.length:count)
            link.href=["#check",d,code,metric,includeModel?"both":"local",useSaved?"on":"off",chapter].join("/")
            link.ariaLabel=[d,code,metrics[metric],link.textContent].join(" · ")
            return link
          })
          matrix.push([area.label,code+" · "+capabilities[code][0],...cells])
        }
      }
      root.append(matrix.length?table(["Unterdimension","Regel",...data.documents.map(d=>d.id)],matrix):node("p","Keine Prüfungen für diese Auswahl."))
      return
    }
    const {plans,rows,requests}=page==="protocol"?prepareChecks(doc,true,session):prepared(doc)
    const local=rows.filter(r=>r.direct)
    const sources=r=>excerptsFor(plans.find(p=>p.subdimension===r.scope),r.id,r.sources).filter(s=>s&&(s.text||s.quote))
    const latest=code=>data.runs.filter(r=>r.basis==="blind"&&r.mode==="rules"&&r.rule===code).sort((a,b)=>Number(b.batch)-Number(a.batch))[0]
    const order=(a,b)=>index.get(section(a.location))-index.get(section(b.location))||a.location.localeCompare(b.location,"de",{numeric:true})
    const findings=rows.filter(r=>r.resultClass==="finding").sort(order)
    const stored=new Map(book.records.map(e=>[JSON.stringify(e.finding),e]))
    const current=findings.map(r=>{
      const finding={id:r.id,edition,date:doc.date,rule:r.rule,revision:latest(r.rule)?.commit??"",description:data.rules[r.rule],
        location:r.location,target:r.target??"",resultClass:r.resultClass,reason:r.reason??"",model:r.direct?"local":r.model,
        sources:sources(r).map(s=>({location:s.location??s.section,text:s.quote||s.text}))}
      const signature=JSON.stringify(finding)
      return stored.get(signature)??{finding,rating:"open",comment:"",updated:null}
    })
    const byId=new Map(current.map(x=>[x.finding.id,x]))
    function edit(entry,values){
      Object.assign(entry,values,{updated:new Date().toISOString()})
      save(book.records.includes(entry)?book.records:[...book.records,entry])
    }
    function comment(entry){
      const field=node("textarea")
      field.rows=2
      field.value=entry.comment
      field.placeholder="Kommentar (optional)"
      field.setAttribute("aria-label","Kommentar zu "+entry.finding.location)
      field.oninput=()=>edit(entry,{comment:field.value})
      return field
    }
    if(book.blocked)root.prepend(warning)

    if(page==="protocol"){
      const previous=book.records.filter(x=>!current.includes(x))
      const report=()=>({version:1,edition,date:doc.date,records:current,previous:book.records.filter(x=>!current.includes(x))})
      function download(){
        const a=node("a")
        a.href=URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:"application/json"}))
        a.download="Prüfprotokoll-"+edition+".json"
        a.click()
        setTimeout(()=>URL.revokeObjectURL(a.href),10000)
      }
      const file=node("input")
      file.type="file"
      file.accept=".json,application/json"
      file.hidden=true
      file.onchange=async()=>{
        if(!file.files.length)return
        try{
          const input=JSON.parse(await file.files[0].text())
          if(input.version!==1||input.edition!==edition||input.date!==doc.date||!Array.isArray(input.records)||!Array.isArray(input.previous))throw Error()
          const next=[...book.records],seen=new Set()
          let conflicts=0,archived=0
          for(const row of [...input.records,...input.previous]){
            const f=row.finding
            if(!f||f.edition!==edition||f.date!==doc.date||typeof f.id!=="string"||!f.id.startsWith(edition+"/")||
              typeof f.rule!=="string"||!Object.hasOwn(data.rules,f.rule)||!f.id.startsWith(edition+"/"+f.rule+"/")||f.resultClass!=="finding"||typeof f.location!=="string"||
              !["target","reason","revision","description","model"].every(k=>typeof f[k]==="string")||
              !Array.isArray(f.sources)||!f.sources.every(s=>typeof s.text==="string"&&typeof s.location==="string")||
              typeof row.comment!=="string"||!Object.hasOwn(ratings,row.rating)||typeof row.rating!=="string"||
              (row.updated!==null&&(typeof row.updated!=="string"||!Number.isFinite(Date.parse(row.updated)))))throw Error()
            const normalized={id:f.id,edition,date:f.date,rule:f.rule,revision:f.revision,description:f.description,
              location:f.location,target:f.target,resultClass:f.resultClass,reason:f.reason,model:f.model,
              sources:f.sources.map(({location,text})=>({location,text}))}
            const key=JSON.stringify(normalized)
            if(seen.has(key))throw Error()
            seen.add(key)
            if(!row.updated&&row.rating==="open"&&!row.comment)continue
            if(JSON.stringify(byId.get(f.id)?.finding)!==key)archived++
            const i=next.findIndex(x=>JSON.stringify(x.finding)===key)
            const item={finding:normalized,rating:row.rating,comment:row.comment,updated:row.updated}
            if(i<0)next.push(item)
            else if(next[i].rating!==item.rating||next[i].comment!==item.comment){conflicts++;next[i]=item}
          }
          if(!file.isConnected||state.edition!==edition)return
          if(conflicts&&!confirm(conflicts+" abweichende lokale Einstufungen oder Kommentare durch die importierten Angaben ersetzen?"))return
          save(next)
          draw("Prüfprotokoll übernommen."+(archived?" "+archived+" abweichende Befunde separat aufbewahrt.":""))
        }catch{draw("Import abgelehnt. Bitte Dateiformat und Fassung prüfen.")}
      }
      controls.append(picker,button("JSON exportieren",download),button("JSON importieren",()=>file.click()),file)
      const filters=node("div",button("Alle · "+current.length,()=>change({filter:""}),!state.filter))
      filters.className="actions"
      for(const [key,label] of Object.entries(ratings)){
        const n=current.filter(e=>e.rating===key).length
        if(n||state.filter===key)filters.append(button(label+" · "+n,()=>change({filter:key}),state.filter===key))
      }
      const done=current.filter(e=>e.rating!=="open").length
      root.append(node("p",done+" von "+current.length+" bearbeitet · Lokal + Modell · Speicherung in diesem Browser"),filters)
      const entries=current.filter(x=>!state.filter||state.filter===x.rating)
      if(entries.length)root.append(table(["Fundstelle","Regel","Einstufung","Kommentar"],entries.map(entry=>{
        const f=entry.finding
        const a=node("a",f.location+(f.target?" → "+f.target:""))
        a.href="#check"
        a.onclick=()=>Object.assign(state,{includeModel:true,useSaved:true,focus:f.id,chapter:"",rule:"",status:"finding"})
        const choice=select("Einstufung",Object.entries(ratings),entry.rating,rating=>{edit(entry,{rating});draw()})
        choice.className="rating"
        return [a,f.rule,choice,comment(entry)]
      })))
      else root.append(node("p","Keine Mangelverdachtsfälle für diese Auswahl."))
      if(previous.length)root.append(node("p",previous.length+" frühere oder abweichende Bewertungen sind im Export separat enthalten."))
      return
    }

    if(state.rule&&!rows.some(r=>r.rule===state.rule))state.rule=""
    const {rule}=state
    controls.append(picker,chapters,result,select("Gruppierung",[["","Keine"],["chapter","Kapitel"],["rule","Prüfregel"]],group,group=>change({group})))
    if(rule){
      const reset=button("Regel "+rule+" ×",()=>{history.replaceState(null,"","#check");change({rule:""})})
      reset.className="ruleFilter"
      reset.title="Regelfilter entfernen"
      controls.append(reset)
    }
    const selected=rule?[rule]:[...new Set(rows.map(r=>r.rule))]
    if(!rule&&includeModel&&requests.some(j=>selected.includes(j.task.rule)))
      controls.append(button("Alles prüfen",()=>prepare(doc,selected)))
    const scope=filterChecks(doc,rows,{chapter,rule})
    const visible=scope.filter(r=>matchesResult(r,status)).sort(order)
    const groups=checkTree(doc,data.dimensions,rows,{chapter,rule,status})
    const summary=node("div")
    summary.className="actions"
    for(const key of ["finding","checked","clear","pending","technical","failed"]){
      const n=scope.filter(r=>matchesResult(r,key)).length
      if(n)summary.append(button(metrics[key]+" · "+n,()=>change({status:key,focus:""}),status===key))
    }
    root.append(summary)
    if(!visible.length){
      if(rule&&requests.some(j=>j.task.rule===rule))root.append(button("Regel prüfen",()=>prepare(doc,[rule])))
      root.append(node("p",status==="finding"?"Kein Mangelverdacht in der gewählten Ansicht.":"Keine Treffer für diese Auswahl."))
      return
    }
    const work=visible.filter(r=>byId.has(r.id))
    const progress=node("p")
    progress.className="progress"
    function update(){
      const open=work.filter(r=>byId.get(r.id).rating==="open").length
      progress.textContent=(work.length-open)+" von "+work.length+" bearbeitet · "+open+" offen"
    }
    if(work.length){update();root.append(progress)}
    const boxes=new Map()
    function reveal(id){
      const box=boxes.get(id)
      if(!box)return
      state.focus=id
      for(let el=box;el;el=el.parentElement)if(el.tagName==="DETAILS")el.open=true
      box.firstChild.focus({preventScroll:true})
      box.scrollIntoView({block:"start"})
    }
    function evaluate(r,box){
      const item=byId.get(r.id)
      const actions=node("div"),navigation=node("div")
      actions.className=navigation.className="actions"
      const index=work.indexOf(r)
      function next(){
        const other=[...work.slice(index+1),...work.slice(0,index)].find(x=>byId.get(x.id).rating==="open")
        if(other)reveal(other.id)
        else progress.scrollIntoView({block:"center"})
      }
      const badge=node("span")
      box.firstChild.append(badge)
      function refresh(){
        badge.textContent=" · "+ratings[item.rating]
        actions.replaceChildren()
        for(const [key,label] of Object.entries(ratings)){
          if(key==="open"&&item.rating==="open")continue
          actions.append(button(key==="open"?"Wieder öffnen":label,()=>{
            edit(item,{rating:key})
            refresh()
            update()
            if(key!=="open")next()
          },key===item.rating))
        }
      }
      refresh()
      if(index)navigation.append(button("← Zurück",()=>reveal(work[index-1].id)))
      if(work.length>1)navigation.append(button("Überspringen →",next))
      box.append(comment(item),actions,navigation)
    }
    function quote(source){
      const text=source.quote||source.text
      const parts=source.incomplete===false&&doc.checks.layout?.[source.section]
      if(!parts)return node("blockquote",text)
      const container=node("div")
      container.className="original"
      let offset=0,last="",block,sectionId=""
      for(const [id,length,tag,key] of parts){
        if(sectionId!==id){
          sectionId=id
          const title=outline[index.get(id)]?.[1]
          if(title)container.append(node(id===source.section?"h3":"h4",(id===source.section?"":id+" ")+title))
          last=""
        }
        const line=text.slice(offset,offset+length)
        offset+=length+1
        if(tag==="p")container.append(node("p",line))
        else{
          if(last!==key+tag){block=node(tag==="li"?"ul":"table");container.append(block)}
          block.append(tag==="li"?node("li",line):node("tr",...line.split(" | ").map(cell=>node("td",cell))))
        }
        last=key+tag
      }
      return container
    }

    const items=groups.flatMap(d=>d.areas.flatMap(a=>a.rules))
    function details(item){
      const {code,pending,total,local:done}=item
      const box=node("details",node("summary","Prüfdetails · "+code),node("p",data.rules[code]))
      box.className="ruleText"
      const method={local:"Lokal",mixed:"Lokal + Modell",model:"Modell"}[item.mode]
      const models=new Set(rows.filter(r=>r.rule===code&&!r.direct&&r.model).map(r=>r.model))
      box.append(node("small",[method,...models].join(" · ")))
      const r=latest(code)
      if(r){
        const [,batch,note]=capabilities[code]
        if(r.batch===batch&&note)box.append(node("p",note))
        const values=[["Präzision",r.precision],["Sensitivität",r.sensitivity]].filter(([,v])=>v!=null&&v!=="–")
        const passed=r.tp>=.9*r.positives&&r.tp>=.9*(r.tp+r.fp)
        const valid=r.positives>=20&&r.negatives>=20
        box.append(node("details",node("summary","Zuverlässigkeit"+(valid?(passed?" · Ziel erreicht":" · Ziel verfehlt"):"")),
          node("p",values.map(([k,v])=>k+" "+v).join(" · ")),
          node("p",(r.model==="JavaScript"?"Lokal":r.model)+" · "+r.tp+" von "+r.positives+" Fehlern erkannt · "+r.fp+" Fehlalarme bei "+r.negatives+" Gegenbeispielen")))
      }
      if(total>done)box.append(button(pending?"Prüfen":"Erneut prüfen",()=>prepare(doc,[code])))
      return box
    }
    function entry(r){
      const badge=node("span",r.pending?metrics.pending:labels[r.resultClass])
      badge.className=r.pending?"pending":"status "+r.resultClass
      const target=r.target?.split(" · ").filter(t=>index.has(t)).join(", ")
      const title=section(r.location)+(target?(r.scope==="contradictions"?" ↔ ":" → ")+target:"")
      const box=node("details",node("summary",title+" · ",badge))
      box.dataset.path=r.id
      box.className="case"
      boxes.set(r.id,box)
      box.ontoggle=()=>{
        if(!box.open||box.children.length>1)return
        box.append(node("h3",capabilities[r.rule][0]))
        if(session.has(r.id))box.append(node("small","Modellergebnis dieser Sitzung"))
        if(r.reason)box.append(node("p",r.reason))
        const quotes=sources(r)
        if(quotes.length){
          const excerpts=node("details",node("summary","Textstellen"))
          excerpts.open=r.resultClass==="finding"
          for(const s of quotes)excerpts.append(node("small",s.location??s.section),quote(s))
          box.append(excerpts)
        }else box.append(node("small",r.location))
        if(group!=="rule")box.append(details(items.find(i=>i.code===r.rule)))
        if(byId.has(r.id))evaluate(r,box)
      }
      box.firstChild.onclick=()=>{state.focus=r.id}
      return box
    }
    function branch(parent,title){
      const box=node("details",node("summary",title))
      box.className="branch"
      box.open=true
      parent.append(box)
      return box
    }
    if(group==="rule"){
      function nest(parent,chapters){
        for(const c of chapters){
          const b=branch(parent,c.id+" "+c.title)
          b.append(...c.own.map(entry))
          nest(b,c.nested)
        }
      }
      for(const d of groups){
        const parent=branch(root,d.name)
        for(const area of d.areas){
          const sub=branch(parent,area.name)
          for(const item of area.rules){
            const b=branch(sub,item.code+" · "+capabilities[item.code][0]+" ("+item.rows.length+")")
            b.dataset.path=item.code
            b.append(details(item))
            nest(b,item.chapters)
          }
        }
      }
    }else if(group==="chapter"){
      for(const [id,title] of outline){
        const list=visible.filter(r=>section(r.location)===id)
        if(list.length)branch(root,id+" "+title).append(...list.map(entry))
      }
    }else root.append(...visible.map(entry))
    if(boxes.has(state.focus))reveal(state.focus)
    else if(status==="finding"&&work.length){
      const first=work.find(r=>byId.get(r.id).rating==="open")??work[0]
      boxes.get(first.id).open=true
    }
    async function prepare(doc,list){
      if(!includeModel)return
      const eligible=requests.filter(j=>list.includes(j.task.rule))
      const missing=eligible.filter(j=>j.pending)
      const remote=missing.length?missing:eligible
      const done=local.filter(r=>list.includes(r.rule)).length
      const dialog=node("dialog",node("h2",doc.id+" prüfen"),
        node("p",done+" bereits lokal ausgewertet · "+remote.length+" Modellanfragen"))
      root.append(dialog)
      dialog.showModal()
      const abort=new AbortController()
      const stop=button("Schließen",()=>dialog.close())
      dialog.onclose=()=>{abort.abort();dialog.remove()}
      const price=node("p","Preise werden geladen …")
      const key=node("input")
      key.type="password"
      key.autocomplete="off"
      const start=button("Prüfung starten",run)
      start.disabled=true
      dialog.append(node("p",(missing.length?"Nur ausstehende Modellprüfungen":"Alle Modellprüfungen wiederholen")+" · alle Kapitel der ausgewählten Regeln."),price,start,stop)
      try{
        const response=await fetch(endpoint+"models",{...options,signal:abort.signal})
        if(!response.ok)throw Error()
        const models=(await response.json()).data.filter(m=>m.supported_parameters?.includes("structured_outputs")&&
          [m.pricing.prompt,m.pricing.completion,m.pricing.request??0].every(p=>p!=null&&Number.isFinite(+p)&&+p>=0))
        const size=remote.reduce((n,j)=>n+JSON.stringify(j.task).length+JSON.stringify(responseFormat(j.task)).length,0)
        function estimate(id){
          model=id
          const p=models.find(m=>m.id===id)?.pricing
          start.disabled=!p
          price.textContent=p?"Geschätzt "+money(size/3*p.prompt+remote.length*(512*p.completion+Number(p.request??0)))+
            " · ca. 3 Zeichen pro Eingabetoken und 512 Ausgabetoken je Anfrage. Tatsächliche Kosten können abweichen.":"Modell auswählen"
        }
        price.before(select("Modell",[["","Auswählen"],...models.map(m=>[m.id,m.id])],model,estimate))
        price.after(node("p","Beim Start gehen Textstellen und Prüfaufträge über OpenRouter an den Modellanbieter. Abbruch stoppt weitere Anfragen. Bereits versandte können Kosten verursachen."),
          node("label","OpenRouter API-Schlüssel",key))
        estimate(model)
      }catch{price.textContent="Modellpreise nicht verfügbar. Kein Start möglich."}
      async function run(){
        const token=key.value.trim()
        if(!token){key.required=true;key.value="";key.reportValidity();return}
        key.value=""
        key.disabled=start.disabled=true
        const picker=dialog.querySelector("select")
        if(picker)picker.disabled=true
        stop.textContent="Abbrechen"
        const progress=node("p")
        dialog.append(progress)
        const results=[]
        try{
          for(const {task,plan} of remote){
            if(!dialog.isConnected||!dialog.open)return
            progress.textContent=(results.length+1)+" / "+remote.length
            const response=await fetch(endpoint+"chat/completions",{...options,method:"POST",
              signal:AbortSignal.any([abort.signal,AbortSignal.timeout(90000)]),
              headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
              body:JSON.stringify({model,temperature:0,max_tokens:512,reasoning:{enabled:false},
                response_format:responseFormat(task),provider:{data_collection:"deny",require_parameters:true},
                messages:[{role:"user",content:JSON.stringify(task)}]})})
            if(!response.ok)throw Error()
            const payload=await response.json().catch(()=>null)
            results.push({...modelResult(plan,task,payload?.choices?.[0]),scope:plan.subdimension,model})
          }
          if(!dialog.isConnected||!dialog.open)return
          for(const result of results)session.set(result.id,result)
          dialog.close()
          if(status==="pending")state.status=""
          draw(remote.length+" Modellanfragen abgeschlossen. Neue Ergebnisse bleiben bis zum Neuladen sichtbar.")
        }catch{
          if(!dialog.isConnected||!dialog.open||abort.signal.aborted)return
          const job=remote[results.length]
          if(!job)throw Error("Fehler bei der Ergebnisanzeige")
          results.push({...modelResult(job.plan,job.task,null,"request"),scope:job.plan.subdimension,model})
          for(const result of results)session.set(result.id,result)
          dialog.close()
          draw("Prüfung fehlgeschlagen. Weitere Anfragen wurden gestoppt. Bereits versandte Anfragen können Kosten verursachen.")
        }
      }
    }
  }
  draw()
}
