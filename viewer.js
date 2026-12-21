import {check} from "./check.js?v=queue1"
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
const capabilities={
  C01:["Widersprüchliche Angaben","48","Empfänger, Versandwege und Fristen für denselben Sachverhalt."],
  C02:["Widersprüchliche Festlegungen","45","Unvereinbare Vorgaben für denselben Vorgang."],
  C03:["Fehlende Verweisziele","08","Existiert der genannte Abschnitt im Handbuch?"],
  C04:["Fachlich unpassende Verweisziele","51","Die Werte gelten für Diagramme. Diagramme und mehrteilige Verweise auch bei Entwarnung fachlich prüfen."],
  H01:["Unvollständige Inhalte","18","Anzahl angekündigter Listeneinträge und Diagramme sowie Belegung zugesagter Tabellenfelder."],
  H02:["Fehlende quantitative Festlegungen","20","Größen und Grenzwerte in kurzen, ausdrücklich vollständigen Fallaufteilungen. Zuständigkeiten sind ausgenommen."],
  H03:["Unterbrochene Prozesspfade","23","Kurze Prozessdiagramme mit Schleifen, fehlendem Nein-Zweig oder gefordertem Rückweg."],
  H04:["Nicht nachvollziehbare Prozessübergänge","26","Die lokale Prüfung umfasste kurze Genehmigungsabläufe. Neun Fehler und sechs zulässige Fälle blieben offen. Die Kennzahlen gelten nur für Kurzfälle ohne Diagramme."]
}

let reviewData
async function load(name) {
  if(name==='review' && reviewData)return reviewData
  const response = await fetch(name + ".v1.json?v=queue1",{cache:"no-cache"})
  if (!response.ok) throw new Error(name)
  const data = await response.json()
  if (data.version !== 1) throw new Error(name)
  if(name==="review")reviewData=data
  return data
}

async function render() {
  const hash = location.hash
  const [route,...selection] = hash.slice(1).split("/")
  const page = ["comparison","protocol"].includes(route) ? route : "check"
  title.textContent = {check:"Prüfen",comparison:"Vergleichen",protocol:"Prüfprotokoll"}[page]
  for (const link of document.querySelectorAll("nav a"))
    link.ariaCurrent = link.hash === "#" + page ? "page" : null
  view.replaceChildren("Ergebnisse werden geladen …")
  try {
    const data = Object.assign({}, ...await Promise.all([load("review"), load("validation")]))
    if (hash !== location.hash) return
    view.replaceChildren()
    check({data,view,node,select,table,labels:categories,capabilities,page,selection})
  } catch {
    if (hash === location.hash) view.replaceChildren("Ergebnisse konnten nicht geladen werden. Bitte erneut versuchen.")
  }
}

window.onhashchange = render
render()
