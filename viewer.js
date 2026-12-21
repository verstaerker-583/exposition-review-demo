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

function review({ documents, dimensions, rules }, documentId, subdimension, rule) {
  const doc = documents.find(d => d.id === documentId) ?? documents[0]
  const scope = dimensions.find(d => d.id === subdimension) ?? dimensions[0]
  const review = doc.reviews.find(r => r.subdimension === scope.id)
  const result = review.rules.includes(rule) ? review.byRule[rule] : review
  const controls = node("div",
    select("Fassung", documents.map(d => [d.id, d.id]), doc.id,
      id => location.hash = "review/" + id + "/" + scope.id),
    select("Unterdimension", dimensions.map(d => [d.id, d.group + " · " + d.label]), scope.id,
      id => location.hash = "review/" + doc.id + "/" + id))
  if (review.rules.length) controls.append(select("Regel",
    [["", "Alle"], ...review.rules.map(id => [id, id])], rule ?? "",
    id => location.hash = "review/" + doc.id + "/" + scope.id + "/" + id))
  controls.className = "row"
  const stats = node("div")
  stats.className = "stats"
  const card = node("article", node("small", doc.id + " · " + doc.date + " · " + sectionCount(review.coverage) + " Abschnitte"),
    node("h2", scope.label), stats)
  if (!review.rules.length) card.append(node("p", "Keine Regeln hinterlegt. Die fachliche Prüfung steht aus."))
  else {
    card.append(node("p", "Gezählt werden Abschnitte mit ausgewählten Textpaaren. Die übrigen Inhalte der Abschnitte bleiben ungeprüft."))
    for (const id of result.rules ?? [rule]) card.append(node("p", id + " · " + rules[id]))
    card.append(node("p", "Befunde · " + result.findings.length))
  }
  for (const [key, label] of Object.entries(labels)) {
    const ids = result.coverage[key]
    stats.append(node("div", node("b", ids.length), label))
    if (ids.length) card.append(node("details", node("summary", label + " · Abschnitte"), ids.join(", ")))
  }
  if (doc.imagePages.length) card.append(node("details", node("summary", "Unverarbeitete Bildseiten"), doc.imagePages.join(", ")))
  for (const f of result.findings) {
    card.append(node("h2", f.rule))
    for (const source of f.sources ?? [f])
      card.append(node("p", source.location), node("blockquote", source.quote))
    card.append(node("p", f.reason))
    if (f.provision) card.append(node("p", f.provision))
  }
  view.append(controls, card)
}

function comparison({ documents, dimensions }, metric = "findings") {
  const options = [["findings", "Befunde"], ["checked", "Prüfumfang"], ["open", "Offene Prüfungen"]]
  const rows = []
  for (const scope of dimensions) {
    const results = documents.map(d => d.reviews.find(r => r.subdimension === scope.id))
    const rules = new Set(results.flatMap(r => r.rules))
    for (const rule of [null, ...rules]) {
      const cells = results.map(r => {
        const data = rule ? r.byRule?.[rule] : r
        let value = "–"
        if (data && metric === "checked") {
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
    node("p", "– bedeutet ungeprüft. Der Prüfumfang zeigt geprüfte Abschnitte im Verhältnis zur Gesamtzahl."),
    table(["Dimension", "Unterdimension / Regel", ...documents.map(d => d.id)], rows))
}

function validation({ runs, crosscheck = [] }) {
  view.append(node("h2", "Gegenprüfung der Originalfassungen"))
  if (crosscheck.length) {
    const total = key => crosscheck.reduce((n, row) => n + row[key], 0)
    const pairs = total("pairs")
    view.append(node("p", `Die Vorauswahl erfasst ${pairs - total("missed")} von ${pairs} bekannten Vergleichspaaren (zuvor ${pairs - total("missedBefore")}). Davon sind ${total("open")} fachlich offen. Die Zahlen beziehen sich nur auf diese Paare. Sie messen keine Sensitivität.`),
      table(["Fassung", "Regel", "Paare", "Übersehen vorher", "Übersehen jetzt", "Bestätigte Fehlurteile", "Offen"],
        crosscheck.map(r => [r.document, r.rule, r.pairs, r.missedBefore, r.missed, r.misjudged, r.open])))
  } else view.append(node("p", "Gegenprüfung ausstehend."))
  view.append(node("h2", "Blindabnahme mit Qwen3.5 27B"))
  view.append(node("p", "Je Regel sind mindestens 90 % Präzision und 90 % Sensitivität erforderlich. Der Blindtest umfasst mindestens 20 neue Fehlerfälle und 20 neue zulässige Gegenbeispiele."))
  if (!runs.length) return view.append(node("article", "Noch keine Regeln im Blindtest. Es liegen keine Erfolgswerte vor."))
  const ids = [...new Set(runs.map(r => r.commit))]
  const label = r => String(ids.indexOf(r.commit) + 1).padStart(2, "0")
  const rows = [...runs].sort((a,b) => label(b).localeCompare(label(a)))
  view.append(node("p", "Lauf 05 · Beide Regeln verfehlen die Abnahme. Von 80 Fällen führten 59 zu Prüfaufträgen (C01 25, C02 34). Die Auswahl übersah vier Fehler bei C01 und drei bei C02. Qwen übersah einen weiteren bei C01. Alle 59 Antworten waren gültig. Lauf 04 bewertete bereits ausgewählte Paare. Ohne gültige Befundmeldung ist die Präzision nicht definiert (–). Offene und ungültige Antworten auf Fehlerfälle zählen als verpasst."),
    table(["Lauf", "Regel", "Modell", "Commit", "Fehlerfälle", "Gegenbeispiele", "Treffer", "Fehlalarme", "Offen", "Ungültig", "Präzision", "Sensitivität"],
      rows.map(r => [label(r), r.rule, r.model, r.commit, r.positives, r.negatives, r.tp, r.fp, r.open, r.invalid, r.precision, r.sensitivity])),
    node("h2", "Modellurteile vor der Formatprüfung"),
    node("p", "Nur zur Diagnose. Seit Lauf 03 sind Einzelobjekte und Listen mit genau einer Antwort zulässig. Lauf 02 enthält 22 Antworten in einer zusätzlichen Liste. In Lauf 01 hatten alle 36 Befundmeldungen ein ungültiges Belegformat."),
    table(["Lauf", "Regel", "Treffer", "Fehlalarme", "Offen", "Präzision", "Sensitivität"],
      rows.map(r => [label(r), r.rule, r.rawTp, r.rawFp, r.rawOpen ?? r.open, r.rawPrecision, r.rawSensitivity])))
}

async function load(name) {
  const response = await fetch(name + ".v1.json")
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
    const data = await load(page === "validation" ? "validation" : "review")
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
