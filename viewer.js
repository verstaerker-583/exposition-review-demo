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

const categories = {finding:"Befund",notice:"Prüfhinweis",clear:"Unauffällig",technical:"Technisch nicht durchführbar"}
function totals(rows) {
  return Object.fromEntries(Object.keys(categories).map(k=>[k,rows.reduce((n,r)=>n+Number(r.status===k),0)]))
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
  const counts=first ? Object.keys(verdicts).map(v=>first.items.filter(x=>x.verdict===v).length) : null
  const heading=first ? modelName(first.model)+" · C04 · "+first.items.length+" Aufträge" :
    rows.length ? "Erstprüfung · "+[...new Set(rows.flatMap(r=>modelName(r.model).split("/")))].join(" / ") : "Erstprüfung ausstehend"
  box.append(node("h3",heading))
  const grid=node("div")
  grid.className="first-grid"
  const fields=first ? Object.values(verdicts) : ["Aufträge","Befunde",rows.length && rows.every(r=>r.rule==="H01")?"Technisch offen":"Offen"]
  fields.forEach((label,i)=>grid.append(node("div",node("b",counts?counts[i]:rows.length?sum(rows,["tasks","findings","open"][i]):"–"),label)))
  box.append(grid, node("span",first?"Vor der Formatprüfung · nur Qwen-Aufträge":rows.length?"Vor der fachlichen Nachprüfung":"Keine Aufträge ausgewiesen"))
  return box
}

function modelDetails(first){
  const {items}=first
  const block=node("section",node("h3",modelName(first.model)+" · C04 vor fachlicher Kontrolle"),
    node("p","Pro Auftrag steht das ursprüngliche Modellurteil vor der formalen Prüfung. Auch abgelehnte Antworten mit lesbarem Urteil zählen oben mit."))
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

function modelOverview(documents){
  const sources=documents.map(firstPass).filter(Boolean)
  if(!sources.length) return node("div")
  const first=sources[0]
  const box=node("section",node("small","Originalfassungen · C04 · "+first.commit.slice(0,7)))
  const items=sources.flatMap(r=>r.items)
  box.className="model-overview"
  box.append(modelSummary({...first,items}))
  const valid=items.filter(x=>x.valid)
  const flagged=valid.filter(x=>x.verdict==="finding")
  box.append(node("p","Die Zahlen zeigen die ursprünglichen Modellurteile. Von "+items.length+" Antworten waren "+(items.length-valid.length)+" formal ungültig, einschließlich nicht lesbarer Antworten."),
    node("p","Von "+flagged.length+" formal gültigen Befundmeldungen bestätigte die erste fachliche Kontrolle "+flagged.filter(x=>x.checked==="finding").length+". "+
      flagged.filter(x=>x.checked==="clear").length+" wurden verworfen, "+flagged.filter(x=>x.checked==="open").length+" blieben zunächst offen."))
  const links=node("div")
  links.className="editions"
  for(const doc of documents){
    const link=node("a",doc.id)
    link.href="#review/"+doc.id+"/missingLinks/C04"
    links.append(link)
  }
  box.append(links)
  return box
}

function followup(documents){
  return node("details",node("summary","Fachliche Nachprüfung · C01 bis C04"),overview(documents),overview(documents,"missingLinks"))
}

function assessments(review,result,rule,pass) {
  const rows=(review.details??[]).filter(r=>!rule||r.rule===rule)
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
  else if(!result.counts) block.append(node("p","Die frühere Auswertung weist nur Befunde und offene Aufträge aus. Ein Strich kennzeichnet nicht ausgewiesene Kategorien."))
  else if(checked.length) block.append(node("p","Fachliche Nachprüfung von "+checked.length+" zuvor offenen Aufträgen. Gleiche Themen sind zusammengefasst. Die Übersicht zählt einzelne Aufträge."))
  else if(!rows.length) block.append(node("p","Keine Fundstellen mit Klärungsbedarf."))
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

function overview(documents,scope="contradictions") {
  const links=scope==="missingLinks"
  const reviews=documents.map(d=>d.reviews.find(r=>r.subdimension===scope))
  const rows=reviews.flatMap(r=>r.details.filter(x=>x.reviewed))
  const n=totals(rows)
  const counts=Object.fromEntries(Object.keys(categories).map(k=>[k,sum(reviews.map(r=>r.counts),k)]))
  return node("section",node("h2",(links?"C03 und C04":"C01 und C02")+" · Nachprüfung der Originale"),
    node("p",rows.length+" zuvor offene Aufträge · "+n.finding+" mit Befund · "+n.notice+" mit Prüfhinweis · "+n.clear+" unauffällig · "+n.technical+" technisch nicht durchführbar"),
    node("h3","Alle "+Object.values(counts).reduce((a,b)=>a+b,0)+" Aufträge aus fünf Fassungen"),summary(counts),
    node("p","Die Nachprüfung bewertet die Konsistenz der Handbücher. Die ursprüngliche Gegenprüfung und die Blindserien bleiben separat ausgewiesen."))
}

function methods(data, doc, scope, rule) {
  const panel = node("div")
  panel.className = "methods"
  for (const [source, heading] of [[data.originals, "Regelprüfung"], [data.crosscheck, "Freie Gegenprüfung"]]) {
    const part = node("section", node("h3", ["contradictions","missingLinks"].includes(scope) ? heading+" · vor Nachprüfung" : heading))
    const sets = groups(source.filter(r => r.document === doc && matches(r, scope, rule)))
    if (!sets.length) part.append(node("p", "Ausstehend"))
    for (const rows of sets) {
      const n = key => sum(rows, key)
      part.append(node("small", short(rows[0])))
      if(rows[0].rule==="C04" && rows[0].model==="qwen/qwen3.5-27b") part.append(node("p","Stand nach der ersten fachlichen Kontrolle"))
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

function blindLink(data, scope, rule) {
  if(scope==="gaps" && rule==="H02"){
    const link=node("a","H02 · Lauf 20 · bestanden")
    link.href="#validation"
    return node("p",link," · Quantitative Festlegungen und numerische Grenzen.")
  }
  if(scope==="gaps" && rule==="H01") return node("p",nodeLink()," · Nur Strukturprüfung mit JavaScript.")
  function nodeLink(){const a=node("a","H01 · Lauf 18 · bestanden");a.href="#validation";return a}
  const rows = data.runs.filter(r => matches(r, scope, rule))
  const link = node("a", "Blindabnahme · " + ([...new Set(rows.map(r => r.model))].join(", ") || "ausstehend"))
  link.href = "#validation"
  return node("p", link, " · Separate Testfälle ohne Zuordnung zu einzelnen CAE-Fassungen.")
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
  const metrics=result.counts??(review.rules.length ? {finding:result.findings.length} : {})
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
  for(const id of result.rules??[active]) notes.append(node("p",id+" · "+rules[id]))
  if(scope.id==="gaps"){
    notes.append(node("p","Gezählt werden Abschnitte mit ausgewählten Ausgangsstellen."))
    if(rule!=="H02") notes.append(node("p","H01 prüft lokal die Anzahl der Einträge oder Diagramme und die Belegung ausdrücklich angekündigter Tabellenspalten. Die inhaltliche Richtigkeit und die Vollständigkeit des gesamten Abschnitts bleiben ungeprüft."))
    if(rule!=="H01") notes.append(node("p","H02 prüft ausdrücklich benötigte quantitative Angaben und Grenzwerte bei vollständigen Fallunterscheidungen. Bei den Originalen ordnete ChatGPT drei Belegstellen zu. Sieben Zeitgrenzen prüfte JavaScript direkt. Zuständigkeiten und die inhaltliche Richtigkeit der Zahlen bleiben ungeprüft."))
  }
  if(scope.id==="contradictions") notes.append(node("p","Gezählt werden Abschnitte mit ausgewählten Textpaaren. Die übrigen Inhalte der Abschnitte bleiben ungeprüft."))
  if(scope.id==="missingLinks") notes.append(node("p","Gezählt wird der verweisende Abschnitt. C03 prüft die Existenz, C04 den fachlichen Bezug. Die fachlich geprüften Befunde der ersten Auswertung sind enthalten. Die Fundstellen zeigen Auszüge."))
  if(scope.id==="missingLinks" && active!=="C03") notes.append(node("p","Bei zulässigen externen Verweisen genügt ein eindeutig bezeichnetes, fachlich passendes Ziel. Die externen Dokumente selbst bleiben ungeprüft. Die ergänzende Nachprüfung von 44 Verweisen in fünf Fassungen berücksichtigt quellengeprüfte Diagramme und Zieltexte. 42 sind unauffällig. Zwei Prüfhinweise betreffen die Beschäftigungsverhältnisse in LVB A.8. Serie 51 erreicht die geforderte Präzision, verfehlt aber die Sensitivität. Die 44 fachlichen Urteile bleiben maßgeblich."))
  if(scope.id==="contradictions") notes.append(node("p","Der ergänzende Vergleich von Rollen, Fristen und Verfahren mit den Diagrammen ergab keine weiteren eindeutigen Widersprüche. Er zählt separat von den Textpaaren."))
  if(!review.rules.length) notes.append(node("p","Für diese Unterdimension sind noch keine Prüfregeln hinterlegt. Alle Abschnitte sind ungeprüft."))
  coverage.append(notes)
  card.append(coverage,assessments(review,result,active,first))
  view.append(controls,card,methods(data,doc.id,scope.id,active),blindLink(data,scope.id,active))
}

function comparison(data, metric = "findings") {
  const { documents, dimensions } = data
  const lines = []
  for (const series of groups([...data.originals, ...data.crosscheck])) {
    const first = series[0]
    const free = first.mode === "free"
    for (const scope of dimensions) {
      const section = series.filter(r => r.subdimension === scope.id)
      for (const rule of new Set(section.map(r => r.rule))) {
        lines.push([scope.label, rule, short(first), free ? "Frei" : "Regel", ...documents.map(d => {
          const r = section.find(r => r.document === d.id && r.rule === rule)
          if (!r) return "–"
          return (free ? [r.captured, r.overlooked, r.outOfScope, r.open] : [r.tasks, r.findings, r.open]).join(" / ")
        })])
      }
    }
  }
  view.append(modelOverview(documents),followup(documents),node("h2","Prüfwege am Original"),node("p","C01 bis C04 zeigen hier den Stand vor der Nachprüfung. Die verlinkten Ergebnisse unten enthalten die Nachprüfung."),
    node("p", "Regel · Aufträge / Befunde / offen"), node("p", "C04 umfasst getrennte Teilmengen. Die damalige JavaScript-Auswahl blendete die Änderungshistorie aus. Die Qwen-Zeile in dieser Tabelle zeigt den Stand nach der ersten fachlichen Kontrolle."),
    node("p", "Frei · erfasst / übersehen / Regelgrenze / offen"),
    table(["Unterdimension", "Regel", "Modell · Stand", "Modus", ...documents.map(d => d.id)], lines),
    node("p", "Bei H01 sind die offenen Aufträge technisch nicht durchführbar."), node("p", boundary), blindLink(data),
    node("h2", "Regelprüfung nach Abschnitten und Befunden"))
  const options = [["findings", "Befunde"], ["checked", "Prüfumfang"], ["open", "Offene Abschnitte"], ["notice","Prüfhinweise · C01–C04"], ["clear","Unauffällig · C01–C04"], ["technical","Technisch nicht durchführbar · C01–C04"]]
  const rows = []
  for (const scope of dimensions) {
    const results = documents.map(d => d.reviews.find(r => r.subdimension === scope.id))
    const rules = new Set(results.flatMap(r => r.rules))
    for (const rule of [null, ...rules]) {
      const cells = results.map(r => {
        const data = rule ? r.byRule?.[rule] : r
        let value = "–"
        if (["notice","clear","technical"].includes(metric)) value=data?.counts?.[metric]??"–"
        else if (data && metric === "checked") {
          const c = data.coverage
          value = c.checked.length + " / " + sectionCount(c)
        } else if (data && r.rules.length) {
          value = metric === "open" ? data.coverage.open.length : data.findings.length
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

function validation({ runs, crosscheck = [], documents }) {
  view.append(modelOverview(documents),followup(documents))
  view.append(node("h2", "Freie Gegenprüfung der Originalfassungen"))
  if (crosscheck.length) for (const series of groups(crosscheck)) {
    const total = key => series.reduce((n, row) => n + row[key], 0)
    const pairs = total("pairs") - total("outOfScope")
    view.append(node("p", `${short(series[0])} · Die Vorauswahl erfasst ${pairs - total("missed")} von ${pairs} Prüffällen im Regelumfang (zuvor ${pairs - total("missedBefore")}). Davon sind ${total("open")} ${series[0].rule==="H01"?"technisch nicht durchführbar":"fachlich offen"}. Die Zahlen beziehen sich nur auf diese Fälle. Sie messen keine Sensitivität.`),
      node("p", boundary),
      table(["Fassung", "Regel", "Modell · Stand", "Fälle", "Nicht ausgewählt vorher", "Nicht ausgewählt jetzt", "Bestätigte Fehlurteile", "Erfasst", "Übersehen", "Regelgrenze", series[0].rule==="H01"?"Technisch nicht durchführbar":"Offen"],
        series.map(r => [r.document, r.rule, short(r), r.pairs, r.missedBefore, r.missed, r.misjudged, r.captured, r.overlooked, r.outOfScope, r.open])))
  } else view.append(node("p", "Gegenprüfung ausstehend."))
  view.append(node("h2", "Regelbasierte Blindabnahme"),node("p","H01 besteht Serie 18 mit 24 Treffern bei 24 Fehlern und keinem Fehlalarm bei 24 Gegenbeispielen. JavaScript prüft ausschließlich angekündigte Anzahlen in Listen und Diagrammserien sowie die Belegung zugesagter Tabellenfelder. Die je acht Fallpaare pro Bereich prüfen kurze, abgeschlossene Einheiten. Die Serien 15 bis 17 hatten einen weiteren Prüfumfang."))
  view.append(node("p", "Je Regel sind mindestens 90 % Präzision und 90 % Sensitivität erforderlich. Der Blindtest umfasst mindestens 20 neue Fehlerfälle und 20 neue zulässige Gegenbeispiele."))
  if (!runs.length) return view.append(node("article", "Noch keine Regeln im Blindtest. Es liegen keine Erfolgswerte vor."))
  const label = r => r.batch
  const rows = [...runs].sort((a,b) => label(b).localeCompare(label(a)))
  view.append(node("p", "C04 ist für die Vorstudie abgeschlossen. Die Abnahme aus Lauf 09 gilt nur für den damaligen Prüfumfang. Die Diagrammprüfung in Serie 51 verfehlt die Abnahme. 17 von 20 Fehlern erkannt, ein Fehlalarm bei 20 zulässigen Verweisen. Die Präzision erreicht 94,4 %, die Sensitivität 85,0 %. Mit denselben Modellantworten hätte die bisherige JavaScript-Regel 12 Fehler erkannt und fünf Fehlalarme ausgelöst. Die 44 fachlichen Originalurteile bleiben maßgeblich."))
  view.append(node("p", "C04 · Diagramme · Serie 50 verfehlt die Abnahme mit 81,0 % Präzision und 85,0 % Sensitivität. 17 von 20 Fehlern erkannt, vier Fehlalarme. Qwen ordnete alle Begriffspaare richtig zu. Sechs Fehler betrafen den Nein-Zweig, einer die unmittelbare Reihenfolge. JavaScript prüft die zugeordnete Beziehung im Graphen. Die 44 fachlichen Originalurteile bleiben bestehen."))
  view.append(node("p", "C04 · Diagramme · Serie 49 verfehlt die Abnahme. Von 20 Fehlern wurden 4 erkannt. Bei 20 zulässigen Verweisen gab es keinen Fehlalarm. Eine Antwort wurde abgeschnitten. Drei der vier Treffer waren auch schlüssig begründet. Das damalige Verfahren konnte 22 der 44 Originalverweise vollständig aufbereiten. Die fachliche Nachprüfung bleibt maßgeblich."))
  view.append(node("p","H02 · Serie 20 erreicht 100 % Präzision und 100 % Sensitivität. Je zwölf Fehler bei quantitativen Festlegungen und bei numerischen Grenzen wurden erkannt. Kein Fehlalarm bei 24 Gegenbeispielen. JavaScript entschied 24 Fälle direkt, Qwen lieferte für 24 Fälle die Belegzuordnung."),node("p","Lauf 19 erreichte 100 % Präzision und 87,5 % Sensitivität. Zwei Paare ohne Auswahl stehen unter „Ungültig“. Eine fremde Zeitangabe führte zu einer falschen Entwarnung. Beide Serien betreffen kurze Testfälle."))
  view.append(node("p", "Serie 48 hat die strukturierte C01-Prüfung bestanden. Alle 20 Fehler wurden erkannt, bei 20 zulässigen Fällen gab es keinen Fehlalarm. Präzision und Sensitivität liegen in dieser Serie bei jeweils 100 %. Sieben Fälle klärte JavaScript direkt, sechs blieben ohne C01-Auftrag und 27 gingen an Qwen. Schwerpunkt waren Empfänger, Versandwege und Fristen."),node("p", "Serie 47 prüfte die gesamte strukturierte C01-Regel. Von 40 Fällen klärte JavaScript zehn korrekt, sechs blieben ohne C01-Auftrag und 24 gingen an Qwen. Drei Fehler fehlten in der Auswahl. Einen weiteren wertete JavaScript als vereinbare Obergrenzen. 16 von 20 Fehlern erkannt, kein Fehlalarm. Mit 100 % Präzision und 80 % Sensitivität blieb die Abnahme damals offen."),node("p", "Serie 46 prüfte ausschließlich C01-Zahlenpaare mit ausgeblendeten Werten. Qwen beurteilte den fachlichen Bezug. JavaScript verglich die Werte und erkannte alle 20 Fehler. Bei 20 zulässigen Paaren gab es einen Fehlalarm und eine wegen der Längengrenze unvollständige Antwort. Mit 95,2 % Präzision und 100 % Sensitivität sind beide Schwellen für diesen Teilbereich erreicht. Die Maskierung greift bei 11 von 103 C01-Aufträgen der fünf Originalfassungen."),node("p", "Serie 45 prüfte den optionalen Modus mit strukturierten Antworten. JavaScript leitet das Urteil ab und übernimmt die Originalzitate. C01 erkannte 17 von 20 Fehlern bei einem Fehlalarm. Ein Fehler wurde nicht ausgewählt, zwei blieben offen. C02 erkannte alle 20 Fehler bei zwei Fehlalarmen und erreicht beide Schwellen. Je ein zulässiges Gegenbeispiel blieb ohne Auftrag. Die Testfälle unterscheiden sich von den Serien 06 und 07. Die Originalergebnisse bleiben unverändert."),node("p", "Serie 44 prüfte 40 Verweise mit je zwei getrennten Anfragen. JavaScript führte die Antworten pro Verweis zusammen. C04 erkannte 16 von 20 Fehlern und meldete drei Fehlalarme. Bei einem korrekten Verweis erreichte eine Antwort die Längengrenze. Mit 84,2 % Präzision und 80 % Sensitivität bleibt die Abnahme offen. Die Aufteilung greift bei 13 von 1.308 möglichen Originalaufträgen. Die Originalergebnisse bleiben unverändert."),node("p", "Serie 43 prüfte mehrteilige Verweise in 20 Fallpaaren aus allen fünf CAE-Fassungen. C04 erkannte 6 von 20 Fehlern und gab 14 falsche Entwarnungen. Es gab keinen Fehlalarm. Bei einem korrekten Verweis erreichte die Antwort die Längengrenze. Mit 100 % Präzision und 30 % Sensitivität ist die Abnahme verfehlt. Die Fälle unterscheiden sich von Serie 42."),node("p", "In Serie 42 prüfte Qwen für C04, ob die angekündigte Information im Text steht. JavaScript leitete daraus das Urteil ab. 17 von 20 Fehlern wurden erkannt. Zwei blieben durch falsche Entwarnungen unentdeckt, eine Antwort erreichte die Längengrenze. Alle 20 korrekten Verweise wurden richtig bewertet. Bei 100 % Präzision verfehlte die Sensitivität mit 85 % die geforderten 90 %. Die Originalergebnisse bleiben unverändert."),node("p", "Serie 41 verfehlte die C04-Abnahme trotz ausdrücklicher Angabe, dass der Zieltext vollständig vorliegt. Qwen erkannte einen von 20 Fehlern (5,0 % Sensitivität). Die übrigen 19 blieben offen. Bei 20 korrekten Verweisen gab es 19 Entwarnungen und ein offenes Urteil. Die Präzision von 100 % beruht auf einer einzigen Meldung."),node("p", "C04 verfehlte in Serie 40 mit nummerierten Textstellen das Ziel. Bei 20 Fehlern gab es 18 offene Urteile, eine Entwarnung und eine ungültige Antwort. Ohne Befundmeldung ist die Präzision undefiniert. Die Originalergebnisse stammen weiterhin aus dem früheren Verfahren."),node("p", "Beide Regeln verfehlten in Serie 16 mit Qwen3.5 27B die Abnahme. H01 erreichte 77,3 % Präzision und 85,0 % Sensitivität, H02 erreichte 75,0 % und 30,0 %. Bei H02 bestand jede Begründung nur aus einer Frage."),node("p", "In Lauf 15 verfehlten beide Lückenregeln mit Qwen3.5 27B die Abnahme. H01 erreichte 81,3 % Präzision und 65,0 % Sensitivität. H02 erkannte alle 20 Fehler, meldete aber 16 Fehlalarme und erreichte damit 55,6 % Präzision. Die Ergebnisse gelten für kurze Testfälle."),
    node("p", "C03 hat Lauf 08 mit JavaScript bestanden. C04 hat Lauf 09 mit 95,2 % Präzision und 100 % Sensitivität bestanden. Qwen3.5 27B erkannte alle 20 Fehler. Bei 20 zulässigen Verweisen gab es einen Fehlalarm und zwei formal ungültige Antworten. C01 hat Lauf 06 bestanden. C02 hat Lauf 07 mit 20 Treffern und einem Fehlalarm bestanden. Alle 40 Fälle der neuen C02-Serie führten zu gültigen Antworten. Seit Lauf 05 zählen auch Fehler ohne Prüfauftrag als verpasst. Ohne gültige Befundmeldung ist die Präzision nicht definiert (–). Offene und ungültige Antworten auf Fehlerfälle zählen als verpasst."),
    table(["Lauf", "Regel", "Modell", "Commit", "Fehlerfälle", "Gegenbeispiele", "Treffer", "Fehlalarme", "Offen", "Ungültig", "Präzision", "Sensitivität"],
      rows.map(r => [label(r), r.rule, r.model, r.commit, r.positives, r.negatives, r.tp, r.fp, r.open, r.invalid, r.precision, r.sensitivity])),
    node("h2", "Modellurteile vor der Formatprüfung"),
    node("p", "Nur zur Diagnose. Seit Lauf 03 sind Einzelobjekte und Listen mit genau einer Antwort zulässig. Lauf 02 enthält 22 Antworten in einer zusätzlichen Liste. In Lauf 01 hatten alle 36 Befundmeldungen ein ungültiges Belegformat."),
    table(["Lauf", "Regel", "Modell", "Treffer", "Fehlalarme", "Offen", "Präzision", "Sensitivität"],
      rows.filter(r => r.rawTp != null).map(r => [label(r), r.rule, r.model, r.rawTp, r.rawFp, r.rawOpen ?? r.open, r.rawPrecision, r.rawSensitivity])))
}

async function load(name) {
  const response = await fetch(name + ".v1.json?v=first-pass")
  if (!response.ok) throw new Error(name)
  const data = await response.json()
  if (data.version !== 1) throw new Error(name)
  return data
}

async function render() {
  const hash = location.hash
  const [route, first, second, third] = hash.slice(1).split("/")
  const page = ["comparison", "validation"].includes(route) ? route : "review"
  title.textContent = { review: "Einzelprüfung", comparison: "Fassungsvergleich", validation: "Validierung" }[page]
  for (const link of document.querySelectorAll("nav a"))
    link.ariaCurrent = link.hash === "#" + page ? "page" : null
  view.replaceChildren("Ergebnisse werden geladen …")
  try {
    const data = Object.assign({}, ...await Promise.all([load("review"), load("validation")]))
    if (hash !== location.hash) return
    view.replaceChildren()
    const draw = { review, comparison, validation }[page]
    draw(data, first, second, third)
  } catch {
    if (hash === location.hash) view.replaceChildren("Ergebnisse konnten nicht geladen werden. Bitte erneut versuchen.")
  }
}

window.onhashchange = render
render()
