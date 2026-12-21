import {expandCivil,generateTasks,automaticResults,responseFormat,normalizeResponse} from "./review.js?v=live1"

const session=new Map()
const endpoint="https://openrouter.ai/api/v1/"
const options={credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"}
const approved="45fba6b594117d9b3b184e905cc93db0854774766414ccb8ba5eb0f325f26d2e"
let manuals,edition,chapter="",status="",model="qwen/qwen3.5-27b"
const section=text=>text?.split(" · ")[0]
const flatten=items=>items.flatMap(item=>[item,...flatten(item[2])])
const money=value=>value.toLocaleString("de",{maximumSignificantDigits:4})+" USD"

export function check({data,view,node,select,finalLabels,rows}){
  edition??=data.documents[0].id
  const labels={finding:"Befund",open:"Klärung erforderlich",notice:"Prüfhinweis",technical:"Nicht prüfbar",clear:"Unauffällig"}
  const rank=r=>Object.keys(labels).indexOf(r.status)
  const root=node("div")
  root.className="checks"
  view.append(root)
  function button(label,action){
    const b=node("button",label)
    b.onclick=action
    return b
  }
  function draw(message=""){
    const expanded=new Set([...root.querySelectorAll("details[open]")].map(el=>el.dataset.path))
    const doc=data.documents.find(d=>d.id===edition)
    const scopes=doc.reviews.filter(s=>s.rules.length)
    const rules=scopes.flatMap(s=>s.rules)
    const outline=flatten(doc.outline)
    const current=rules.flatMap(rule=>session.get(edition+"/"+rule)??
      rows.filter(r=>r.doc===edition&&r.rule===rule))
    const branch=outline.find(([id])=>id===chapter)
    const ids=branch && new Set(flatten([branch]).map(([id])=>id))
    const visible=current.filter(r=>(!status||r.status===status)&&(!ids||
      ids.has(section(r.location))||r.target?.split(" · ").some(t=>ids.has(t))))
    const controls=node("div",
      select("Handbuch",data.documents.map(d=>[d.id,d.id]),edition,v=>{edition=v;chapter="";draw()}),
      select("Kapitel",[["","Alle"],...outline.map(([id,title])=>[id,id+" "+title])],chapter,v=>{chapter=v;draw()}),
      select("Ergebnis",[["","Alle"],...Object.entries(labels)],status,v=>{status=v;draw()}))
    controls.className="checkFilters"
    function action(list,label){
      const count=list.filter(rule=>current.some(r=>r.rule===rule)).length
      const b=button(label??(!count?"Ausführen":count===list.length?"Wiederholen":"Prüfen"),()=>prepare(doc,list))
      b.disabled=!list.length
      return b
    }
    const file=node("input")
    file.type="file"
    file.accept=".json"
    file.hidden=true
    let pending
    file.onchange=async()=>{
      try{
        const bytes=await file.files[0].arrayBuffer()
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("")
        if(hash!==approved) throw Error()
        manuals=expandCivil(JSON.parse(new TextDecoder().decode(bytes)))
        draw("Handbuch lokal geladen.")
        if(pending)prepare(doc,pending)
      }catch{draw("Datei abgelehnt. Bitte die unveränderte Handbuchdatei dieser Version laden.")}
    }
    const load=()=>{pending=null;file.click()}
    controls.append(action(rules,"Alle prüfen"))
    root.replaceChildren(controls,file)
    if(message)root.append(node("p",message))
    function group(parent,name,list){
      const part=visible.filter(r=>list.includes(r.rule))
      const counts=Object.keys(labels).map((key,i)=>{
        const n=part.filter(r=>r.status===key).length
        return n&&n+" "+(n===1?["Befund","offene Prüfung","Prüfhinweis","nicht prüfbar","unauffällig"]:
          ["Befunde","offene Prüfungen","Prüfhinweise","nicht prüfbar","unauffällig"])[i]
      }).filter(Boolean).join(" · ")
      const empty=current.some(r=>list.includes(r.rule))?"Keine Treffer":"Noch keine Daten"
      const box=node("details",node("summary",name,node("small",counts||empty)))
      box.dataset.path=name
      box.open=expanded.has(name)||!!(part.length&&(chapter||status))
      const wrap=node("div",box,action(list))
      wrap.className="checkGroup"
      parent.append(wrap)
      return box
    }
    function entry(r){
      const badge=node("span",labels[r.status])
      badge.className="status "+r.status
      const target=r.target?.split(" · ").filter(t=>outline.some(([id])=>id===t)).join(", ")
      const title=section(r.location)+(target?(r.scope==="contradictions"?" ↔ ":" → ")+target:"")
      const box=node("details",node("summary",title+" · ",badge))
      box.dataset.path=r.id
      box.open=expanded.has(r.id)
      box.ontoggle=()=>{
        if(!box.open||box.children.length>1)return
        const review=doc.reviews.find(s=>s.rules.includes(r.rule))
        const detail=!session.has(edition+"/"+r.rule)&&review.details?.find(x=>x.id===r.id)
        const technical=node("details",node("summary","Prüfdetails"),node("small",r.rule+" · "+r.model+(r.model==="JavaScript"?"":" → JavaScript")+
          (r.batch?" · Lauf "+r.batch:"")+(r.commit?" · "+r.commit.slice(0,7):"")))
        box.append(node("p",r.reason||(r.valid===false?"Die Antwort konnte nicht ausgewertet werden. Bitte die Textstellen prüfen.":"Keine Begründung gespeichert.")),
          node("p",r.location))
        let sources=r.sources
        if(!sources&&manuals){
          const task=plan(review).tasks.find(t=>t.id===r.id)
          sources=task?.sources??(task?.source?[task.source]:[])
        }
        const quotes=sources??detail?.sources??[]
        if(quotes.length){
          const excerpts=node("details",node("summary",quotes.length===2?"Beide Textstellen anzeigen":"Textstellen anzeigen"))
          for(const s of quotes) excerpts.append(node("blockquote",s.location??s.section," · ",s.quote??s.text??""))
          box.append(excerpts)
        }else if(!manuals)box.append(button("Handbuch für Textstellen laden",load))
        box.append(technical)
        if(detail?.reviewed) box.append(node("details",node("summary","Fachliche Nachprüfung"),node("p",detail.reason)))
      }
      return box
    }
    const plans=new Map()
    function plan(scope){
      if(!plans.has(scope)) plans.set(scope,generateTasks({document:manuals.documents.find(d=>d.id===doc.id),
        subdimension:scope.subdimension,structured:true}))
      return plans.get(scope)
    }
    function chapters(items,bySection,scope){
      return items.flatMap(([id,title,children])=>{
        const nested=chapters(children,bySection,scope)
        const own=bySection.get(id)??[]
        if(!nested.length&&!own.length)return []
        const all=[...own,...nested.flatMap(el=>el.results)]
        const count=all.filter(r=>r.status==="finding").length
        const open=all.filter(r=>r.status==="open").length
        const box=node("details",node("summary",id+" "+title,
          count?" · "+count+(count===1?" Befund":" Befunde"):"",open?" · "+open+" offen":""))
        box.results=all
        box.dataset.path=scope+"/"+id
        box.open=!!branch||expanded.has(box.dataset.path)
        const clear=own.filter(r=>r.status==="clear")
        box.append(...own.filter(r=>r.status!=="clear").sort((a,b)=>rank(a)-rank(b)).map(entry),...nested)
        if(clear.length)box.append(node("details",node("summary",clear.length+(clear.length===1?" unauffällige Prüfung":" unauffällige Prüfungen")),...clear.map(entry)))
        return [box]
      })
    }
    const groups=[...new Set(data.dimensions.map(d=>d.group))]
    groups.forEach((name,i)=>{
      const dims=data.dimensions.filter(d=>d.group===name)
      const list=d=>doc.reviews.find(s=>s.subdimension===d.id).rules
      const parent=group(root,(i+1)+" "+name,dims.flatMap(list))
      dims.forEach((d,j)=>{
        const sub=group(parent,(i+1)+"."+(j+1)+" "+d.label,list(d))
        const bySection=new Map()
        for(const r of visible.filter(r=>r.scope===d.id)){
          const id=section(r.location)
          if(!bySection.has(id)) bySection.set(id,[])
          bySection.get(id).push(r)
        }
        sub.append(...chapters(doc.outline,bySection,d.id))
        if(list(d).length){
          const options=node("details",node("summary","Einzelne Regeln prüfen"))
          for(const rule of list(d))options.append(node("div",node("b",rule+" · "+data.rules[rule]+" "),action([rule])))
          sub.append(options)
        }
        if(!bySection.size&&current.some(r=>r.scope===d.id)) sub.append(node("p","Keine Treffer für diese Filter."))
      })
    })
    async function prepare(doc,list){
      if(!manuals){pending=list;file.click();return}
      const jobs=scopes.flatMap(s=>s.rules.some(r=>list.includes(r))?
        plan(s).tasks.filter(t=>list.includes(t.rule)).map(task=>({task,plan:plan(s)})):[])
      const remote=jobs.filter(j=>!j.task.verdict)
      const dialog=node("dialog",node("h2",doc.id+" prüfen"),
        node("p",jobs.length+" Aufträge · "+(jobs.length-remote.length)+" lokal · "+remote.length+" Modellanfragen"))
      root.append(dialog)
      dialog.showModal()
      const abort=new AbortController()
      const stop=button("Schließen",()=>dialog.close())
      dialog.onclose=()=>{abort.abort();dialog.remove()}
      const price=node("p",remote.length?"Preise werden geladen …":"Diese Prüfung läuft lokal.")
      const key=node("input")
      key.type="password"
      key.autocomplete="off"
      const start=button("Prüfung starten",run)
      start.disabled=!jobs.length||!!remote.length
      dialog.append(node("p","Die Prüfung umfasst alle Kapitel der ausgewählten Regeln."),price,start,stop)
      if(!jobs.length)price.textContent="Keine Aufträge für diese Auswahl."
      if(!remote.length)return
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
        if(remote.length&&!token){key.required=true;key.value="";key.reportValidity();return}
        key.value=""
        key.disabled=start.disabled=true
        const picker=dialog.querySelector("select")
        if(picker)picker.disabled=true
        stop.textContent="Abbrechen"
        const progress=node("p")
        dialog.append(progress)
        const results=[]
        try{
          for(const {task,plan} of jobs){
            if(!dialog.isConnected||!dialog.open)return
            progress.textContent=(results.length+1)+" / "+jobs.length
            let answer,invalid=false
            if(!task.verdict){
              const response=await fetch(endpoint+"chat/completions",{...options,method:"POST",
                signal:AbortSignal.any([abort.signal,AbortSignal.timeout(90000)]),
                headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
                body:JSON.stringify({model,temperature:0,max_tokens:512,reasoning:{enabled:false},
                  response_format:responseFormat(task),provider:{data_collection:"deny",require_parameters:true},
                  messages:[{role:"user",content:JSON.stringify(task)}]})})
              if(!response.ok)throw Error()
              const choice=(await response.json()).choices?.[0]
              try{
                answer=normalizeResponse(JSON.parse(choice.message.content))
                if(choice.finish_reason!=="stop"||answer.taskId!==task.id)throw Error()
              }catch{invalid=true;answer=null}
            }
            const evaluate=a=>automaticResults({...plan,tasks:[task]},a?[a]:[],null,true)[0]
            let result
            try{result=evaluate(answer)}catch{invalid=true;result=evaluate(null)}
            results.push({...result,scope:plan.subdimension,model:task.verdict?"JavaScript":model,valid:!invalid})
          }
          if(!dialog.isConnected||!dialog.open)return
          for(const rule of list) session.set(doc.id+"/"+rule,results.filter(r=>r.rule===rule))
          dialog.close()
          draw(jobs.length+" Aufträge abgeschlossen. Neue Ergebnisse bleiben bis zum Neuladen sichtbar.")
        }catch{
          progress.textContent="Prüfung unterbrochen. Bisherige Ergebnisse bleiben erhalten. Bereits gesendete Anfragen können Kosten verursachen."
          stop.textContent="Schließen"
        }
      }
    }
  }
  draw()
}
