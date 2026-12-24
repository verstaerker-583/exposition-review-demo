import { hasInaccessibleContent } from "./shared.js"

export const RULES = {
  V04: {
    version: 3,
    mode: "local",
    name: "Einrichtungen und Standorte",
    question:
      "Sind Einrichtungen beschrieben und ihren Standorten zugeordnet? Sind Instandhaltungsorte genannt?",
    explanation:
      "CAO.A.025(a)(9) und CAO.A.095(a)(1). Geprüft werden ausdrückliche Zuordnungen in A.3 und C.5. Ein leeres Feld wird nur in einem abgeschlossenen Verzeichnis mit auswertbaren Nachweisen beanstandet. Zugehörige Lagepläne und Verweise werden berücksichtigt. Externe Genehmigungen bleiben ungeprüft.",
  },
}
const address = /\b\d{4,5}\s+\p{Lu}\p{L}{2,}/u
const indirect =
  /beispiel|entwurf|auszug|musterliste|siehe|vgl\.|anlage|anhang|extern|gemäß|entfällt|optional|auftragnehmer|vorlage|nicht zutreffend|\.\.\.|…|example|sample|refer to|appendix|contractor|tbd|n\/a/i
const fields = {
  facilities: /^(?:beschreibung|ausstattung|nutzung|description|use)$/i,
  location: /^(?:standort|ort|anschrift|adresse|location|address)$/i,
  maintenanceSites: /^(?:instandhaltungsort|ort der instandhaltung)$/i,
}
const labels = {
  facilities: "Beschreibung der Einrichtung",
  location: "Standort der Einrichtung",
  maintenanceSites: "Instandhaltungsort",
}
const sectionLines = (lines, id) => lines.filter((l) => l.section === id || l.section.startsWith(id + "."))
const key = (l) => l.id.split(":").slice(0, 2).join(":")
const heading = /^(?:einrichtung|betriebsstätte|bezeichnung|facility|name|tätigkeit|instandhaltungsarbeit)$/i

function register(input, scope, add, came) {
  const { lines, document } = input
  const checks = new Map()
  function accessible(section, maintenance) {
    const roots = came
      ? ["0.2"]
      : maintenance
        ? ["A.3", "A.4", "C.5"]
        : section.startsWith("C.")
          ? ["A.3", "C.5"]
          : ["A.3"]
    const id = roots.join("/")
    if (!checks.has(id)) {
      const linked = roots.some((root) =>
        sectionLines(lines, root).some((l) =>
          /\b(?:siehe|vgl|anhang|anlage|verweis|kapitel|abschnitt|seite|appendix|refer to|see also)\b|lagepl[aä]n|\b[A-Z]\.\d+\b/iu.test(
            [l.title, l.context, l.text].join(" ").replace(/\b(?:CAO|CAMO)\.A\.\d+/gi, ""),
          ),
        ),
      )
      checks.set(
        id,
        !linked && !hasInaccessibleContent(input.source ?? document, { roots, imageKinds: ["facilityPlan"] }),
      )
    }
    return checks.get(id)
  }
  const approval = sectionLines(lines, "A.4").find(
    (l) =>
      /^die genehmigung umfasst (?:auch )?die instandhaltung\b/i.test(l.text) &&
      !indirect.test(l.title + " " + l.text) &&
      !/nicht|kein|ausgenommen|außer/i.test(l.text),
  )
  for (const line of scope) {
    if (!line.context?.includes("|") || !line.text.includes("|")) continue
    const headers = line.context.split("|").map((x) => x.trim())
    const cells = line.text.split("|").map((x) => x.trim())
    const names = headers.flatMap((h, i) => (heading.test(h) ? [i] : []))
    if (names.length !== 1 || headers.length !== cells.length) continue
    const name = cells[names[0]]
    if (!/\p{L}/u.test(name)) continue
    const intro = scope.find((l) => l.id === line.section + ":" + (Number(line.id.split(":")[1]) - 1) + ":1")
    const closed =
      /^(?:vollständiges (?:verzeichnis|standortverzeichnis)|abschließende (?:liste|übersicht)|complete (?:list|register))\b/i.test(
        intro?.text ?? "",
      )
    const ambiguous =
      indirect.test([line.title, intro?.text, line.text].join(" ")) ||
      lines.some((l) => l !== line && l.text.toLowerCase().includes(name.toLowerCase()))
    for (const [term, pattern] of Object.entries(fields)) {
      const cols = headers.flatMap((h, i) => (pattern.test(h) ? [i] : []))
      if (!cols.length) continue
      const maintenance = term === "maintenanceSites"
      if (maintenance && (came || !approval)) continue
      if (maintenance !== /tätigkeit|instandhaltungsarbeit/i.test(headers[names[0]])) continue
      const value = cells[cols[0]]
      const blank = /^[-–—]*$/.test(value)
      const explicit =
        term === "facilities"
          ? /werkstatt|lager|büro|instandhaltung|verwaltung|hangar|office|storage|workshop/i.test(value)
          : address.test(value) || /^(?:flugplatz|flughafen|fluggelände|airport) \p{L}{3,}/iu.test(value)
      const isolated =
        closed &&
        blank &&
        accessible(line.section, maintenance) &&
        !address.test(line.title + " " + intro.text + " " + name) &&
        !/\b(?:in|am|at|flugplatz|flughafen|airport)\b/i.test(name) &&
        !lines.some((l) => key(l) === key(line) && l.id.includes(":note")) &&
        headers.every((h) => heading.test(h) || Object.values(fields).some((p) => p.test(h)))
      const status =
        ambiguous || cols.length !== 1 || /nicht |kein|unbekannt|fehlt/i.test(value)
          ? "open"
          : explicit
            ? "clear"
            : isolated &&
                !(term === "facilities" && /werkstatt|büro|hangar|lager|workshop|office/i.test(name)) &&
                !(term === "location" && address.test(line.text))
              ? "finding"
              : "open"
      add(term, line, status, [intro, maintenance && approval].filter(Boolean))
    }
  }
}

export function facilityTasks(input, basis) {
  const { lines, document } = input
  const came = basis?.subject === "CAME"
  const scope = sectionLines(lines, came ? "0.2" : "A.3")
  const tasks = []
  function add(term, line, status, support = []) {
    const norm = came
      ? basis.regime + " CAMO.A.300(a)(9)"
      : term === "maintenanceSites"
        ? "CAO.A.095(a)(1)"
        : "CAO.A.025(a)(9)"
    const reason =
      norm +
      " · " +
      labels[term] +
      {
        clear: " ist für die genannte Angabe belegt.",
        open: " lässt sich nicht eindeutig zuordnen.",
        finding: " fehlt in der bezeichneten Zeile des vollständigen Verzeichnisses.",
      }[status]
    tasks.push({
      id: [document.id, "V04", line.id, term].join("/"),
      rule: "V04",
      term,
      section: line.section,
      verdict: status,
      assessment: { rule: "V04", status, reason, sources: [line, ...support] },
    })
  }
  register(input, came ? scope : [...scope, ...sectionLines(lines, "C.5")], add, came)
  if (came) {
    const description = scope.find((l) =>
      /office with normal office equipment|CAMO office is placed|offices? (?:are|is) equipped/i.test(l.text),
    )
    const place = scope.find(
      (l) => /located at|location of the office/i.test(l.text) && /address|\d{4}/i.test(l.text),
    )
    if (description) {
      const template = scope.some((l) => /please describe|organisation.s address/i.test(l.text))
      add("facilities", description, template ? "open" : "clear")
      if (place)
        add(
          "location",
          place,
          !template && place.section === description.section && address.test(place.text) ? "clear" : "open",
        )
    }
    return tasks
  }
  const workshops = scope.filter((l) => /^werkstatt\b/i.test(l.text) && /betriebsstätten/i.test(l.context))
  const detail = scope.find((l) => /werkstätten.*geschlossene gebäude/i.test(l.text))
  if (detail && workshops.length) add("facilities", detail, "clear", workshops)
  for (const line of scope) {
    const t = line.text
    if (/^(?:werkstatt|geschäftsstelle)\b/i.test(t) && /betriebsstätten/i.test(line.context))
      add("location", line, address.test(t) ? "clear" : "open")
    if (/büro.*auf seite 1/i.test(t)) {
      const title = sectionLines(lines, "Titel")
      const cover = title.filter((l) => address.test(l.text))
      const previous = title[title.indexOf(cover[0]) - 1]
      if (previous && /straße|strasse|weg |platz /i.test(previous.text)) cover.push(previous)
      add("facilities", line, /\d+\s*m[²2]/i.test(t) ? "clear" : "open")
      add("location", line, cover.filter((l) => address.test(l.text)).length === 1 ? "clear" : "open", cover)
    }
    if (/^ort der betriebsstätte\s*\|/i.test(t)) {
      add("location", line, address.test(t) ? "clear" : "open")
      const rooms = scope.filter((l) => /^(?:werkstatt|hangar|büro)\s*\|.*\d+\s*m[²2]/i.test(l.text))
      if (
        !tasks.some((t) => t.id === [document.id, "V04", rooms[0]?.id, "facilities"].join("/")) &&
        rooms.length &&
        scope.filter((l) => /^ort der betriebsstätte/i.test(l.text)).length === 1
      )
        add("facilities", rooms[0], "clear", [line, ...rooms.slice(1)])
    }
    if (/^instandhaltungstätigkeiten werden am standort /i.test(t)) {
      const sites = scope.filter((l) => /^ort der betriebsstätte/i.test(l.text) && address.test(l.text))
      const city = t.match(/am standort (.+?) durchgeführt/i)?.[1]
      const match = sites.filter((l) => city && l.text.includes(city))
      add("maintenanceSites", line, match.length === 1 ? "clear" : "open", match)
    }
    if (/^eignung für instandhaltung.*\|/i.test(t) && workshops.length) {
      const rows = scope.filter((l) => key(l) === key(line) && /^werkstattfläche/i.test(l.text))
      const usage = t
        .split("|")
        .slice(1)
        .map((s) => s.trim())
      const areas = rows[0]?.text.split("|").slice(1) ?? []
      const mapped =
        workshops.length ===
          usage.filter((v) => /\p{L}/u.test(v) && !/^(?:N\/A|entfällt)$/i.test(v)).length &&
        workshops.every(
          (l, i) =>
            address.test(l.text) &&
            /^\s*\d/.test(areas[i]) &&
            /\p{L}/u.test(usage[i] ?? "") &&
            !/^(?:N\/A|entfällt)$/i.test(usage[i]),
        )
      add("maintenanceSites", line, rows.length === 1 && mapped ? "clear" : "open", [...workshops, ...rows])
    }
  }
  return tasks
}
