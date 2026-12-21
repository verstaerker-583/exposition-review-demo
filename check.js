import {excerptsFor,prepareChecks,checkTree,responseFormat,modelResult} from "./review.js?v=tree4"

export const session=new Map()
const endpoint="https://openrouter.ai/api/v1/"
const options={credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"}
let model="qwen/qwen3.5-27b"
const section=text=>text?.split(" · ")[0]
const flatten=items=>items.flatMap(item=>[item,...flatten(item[2])])
const money=value=>value.toLocaleString("de",{maximumSignificantDigits:4})+" USD"

export function check({data,view,node,select,finalLabels:labels,capabilities,expert=false,first,second,third}){
  let edition=data.documents.find(d=>d.id===first)?.id??data.documents[0].id
  let chapter="",status=expert?"":"finding",includeModel=expert,scope=second??"",rule=third??""

  const rank=r=>Object.keys(labels).indexOf(r.resultClass)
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
    const outline=flatten(doc.outline)
    const {plans,rows,requests}=prepareChecks(doc,includeModel,session)
    const groups=checkTree(doc,data.dimensions,rows,{chapter,status,scope,rule})
    const local=rows.filter(r=>r.direct)
    const mode=node("div")
    mode.className="mode"
    mode.setAttribute("role","group")
    mode.setAttribute("aria-label","Prüfmodus")
    for(const enabled of [false,true]){
      const option=button(enabled?"Lokal + Modell":"Lokal",()=>{
        includeModel=enabled
        if(!enabled&&status==="pending")status=""
        draw()
        root.querySelector(".mode [aria-pressed=true]").focus()
      })
      option.setAttribute("aria-pressed",String(includeModel===enabled))
      mode.append(option)
    }
    const controls=node("div",
      select("Handbuch",data.documents.map(d=>[d.id,d.id]),edition,v=>{edition=v;chapter="";draw()}),
      select("Kapitel",[["","Alle"],...outline.map(([id,title])=>[id,id+" "+title])],chapter,v=>{chapter=v;draw()}),
      select("Ergebnis",[["","Alle"],...Object.entries(labels),...(includeModel?[["pending","Ausstehend"]]:[])],status,v=>{status=v;draw()}))
    controls.className="checkFilters"
    if(expert){
      const areas=data.dimensions.filter(d=>rows.some(r=>r.scope===d.id))
      controls.append(select("Unterdimension",[["","Alle"],...areas.map(d=>[d.id,d.label])],scope,v=>{scope=v;rule="";draw()}))
      const codes=[...new Set(rows.filter(r=>!scope||r.scope===scope).map(r=>r.rule))]
      controls.append(select("Regel",[["","Alle"],...codes.map(id=>[id,id])],rule,v=>{rule=v;draw()}))
    }
    const selected=[...new Set(rows.filter(r=>(!scope||scope===r.scope)&&(!rule||rule===r.rule)).map(r=>r.rule))]
    if(includeModel&&groups.length&&requests.some(j=>selected.includes(j.task.rule)))
      controls.append(button("Alle prüfen",()=>prepare(doc,selected)))
    root.replaceChildren(...(expert?[]:[mode]),controls)
    if(message)root.append(node("p",message))
    if(!groups.length){
      root.append(node("p",status==="finding"?"Kein Mangelverdacht in der gewählten Ansicht.":"Keine Treffer für diese Auswahl."))
      return
    }
    const info=node("p",local.filter(r=>selected.includes(r.rule)).length+" Prüfaufträge automatisch lokal ausgewertet."+
      (includeModel?" Modellanfragen starten erst nach Freigabe.":""))
    info.className="localStatus"
    root.append(info)
    function group(parent,name,items,path=name){
      const counts=Object.entries({...labels,pending:"Ausstehend"}).map(([key,label])=>{
        const n=items.filter(r=>(r.pending?"pending":r.resultClass)===key).length
        return n&&label+" "+n
      }).filter(Boolean).join(" · ")
      const box=node("details",node("summary",name,node("small",counts)))
      box.dataset.path=path
      box.open=expanded.has(path)||!!(expert||chapter||status)
      const wrap=node("div",box)
      wrap.className="checkGroup"
      parent.append(wrap)
      return box
    }
    function entry(r,plan){
      const badge=node("span",r.pending?"Ausstehend":labels[r.resultClass])
      badge.className=r.pending?"pending":"status "+r.resultClass
      const target=r.target?.split(" · ").filter(t=>outline.some(([id])=>id===t)).join(", ")
      const title=section(r.location)+(target?(r.scope==="contradictions"?" ↔ ":" → ")+target:"")
      const box=node("details",node("summary",title+" · ",badge))
      box.dataset.path=r.id
      box.open=expanded.has(r.id)
      box.ontoggle=()=>{
        if(!box.open||box.children.length>1)return
        if(!r.pending)box.append(node("p",r.reason||"Keine Begründung gespeichert."))
        box.append(node("p",r.location))
        const quotes=excerptsFor(plan,r.id,r.sources)
        if(quotes.length){
          const excerpts=node("details",node("summary",quotes.length===2?"Beide Textstellen anzeigen":"Textstellen anzeigen"))
          for(const s of quotes)excerpts.append(node("blockquote",s.location??s.section," · ",s.quote||s.text||"Kein lesbarer Zieltext verfügbar."))
          box.append(excerpts)
        }
      }
      return box
    }
    function chapters(items,code,plan){
      return items.map(({id,title,own,nested})=>{
        const box=node("details",node("summary",id+" "+title))
        box.dataset.path=code+"/"+id
        box.open=!!chapter||status==="finding"||expanded.has(box.dataset.path)
        const clear=own.filter(r=>r.resultClass==="clear")
        box.append(...own.filter(r=>r.resultClass!=="clear").sort((a,b)=>rank(a)-rank(b)).map(r=>entry(r,plan)),
          ...chapters(nested,code,plan))
        if(clear.length)box.append(node("details",node("summary",clear.length+(clear.length===1?" unauffällige Prüfung":" unauffällige Prüfungen")),...clear.map(r=>entry(r,plan))))
        return box
      })
    }
    for(const dimension of groups){
      const parent=group(root,dimension.name,dimension.rows)
      for(const area of dimension.areas){
        const sub=group(parent,area.name,area.rows)
        const plan=plans.find(p=>p.subdimension===area.id)
        for(const item of area.rules){
          const {code,pending,total,local:done}=item
          const box=group(sub,code+" · "+capabilities[code][0],item.rows,code)
          const method={local:"Lokal",mixed:"Lokal + Modell",model:"Modell"}[item.mode]
          const models=[...new Set(rows.filter(r=>r.rule===code&&!r.direct&&r.model).map(r=>r.model))]
          const details=node("details",node("summary","Prüfdetails"),node("p",data.rules[code]),
            node("small",item.mode==="local"?"Lokal · "+done+" automatisch geprüft":method+" · "+done+" lokal · "+(total-done-pending)+" mit Modell · "+pending+" ausstehend"))
          if(models.length)details.append(node("small",models.join(", ")))
          details.className="ruleText"
          if(total>done)details.append(button(pending===total-done?"Ausführen":pending?"Prüfen":"Wiederholen",()=>prepare(doc,[code])))
          box.append(details,...chapters(item.chapters,code,plan))
        }
      }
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
      dialog.append(node("p",(missing.length?"Nur ausstehende Modellaufträge":"Alle Modellaufträge wiederholen")+" · alle Kapitel der ausgewählten Regeln."),price,start,stop)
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
          if(status==="pending")status=""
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
