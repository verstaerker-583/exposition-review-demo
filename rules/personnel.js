import { hasInaccessibleContent } from "./shared.js"

export const RULES = {
  listAuthorizations: {
    title: "Personal und Berechtigungsumfang",
    version: 3,
    mode: "local",
    explanation:
      "Bei einer gesondert geführten Personalliste genügt ein zulässiger Verweis. Eine Lizenznummer allein belegt keine Berechtigung. Aktualität, Gültigkeit und Vollständigkeit gegenüber dem Personalbestand bleiben ungeprüft.",
  },
}

const groups = [
  { title: /freigabeberechtigt|\bCS\b|certifying staff/i, list: "certifyingList", scope: "certifyingScope" },
  {
    title:
      /\b(?:AMP|IHP)s?\b|instandhaltungs(?:programme|\s*-\s*und\s*prüfprogramme)|maintenance programme?/i,
    list: "ampPersonnelList",
    scope: "ampPersonnelScope",
  },
  {
    title: /lufttüchtigkeitsprüfpersonal|prüfung der lufttüchtigkeit|\bARS\b|airworthiness review staff/i,
    list: "reviewList",
    scope: "reviewScope",
    authorization: "reviewAuthorization",
  },
]
export const personnelRequirements = groups.flatMap((g) => [
  g.list,
  g.scope,
  ...(g.authorization ? [g.authorization] : []),
])
const excluded =
  /beispiel|entwurf|musterliste|extern|außerhalb|gesondert geführt|separate[rns]? (?:liste|dokument)|auftragnehmer|fremdpersonal|unterauftrag|gesperrt|ruhend|vorläufig|entzogen|abgelaufen|historisch|ungültig|example|sample|draft/i
const uncertainList =
  /beantragt|vorgeschlagen|künftig|vorgesehen|in (?:Vorbereitung|Bearbeitung|Planung)|wird (?:derzeit|noch).*erstellt|Stand vor |Schulungsstand|außer Kraft|\bMuster\b/iu
const mark = /^(?:x|✓|✔|ja|yes)$/i
const blank = /^(?:[-–—]+|nein|no|0)?$/i
const pending = /^(?:n\.?\s*n\.?(?:\s|$)|tbd|offen|entfällt|n\/a|\?+|vakant|unbesetzt|siehe\b|vgl\.|gemäß\b)/i
const nameColumn =
  /^(?:name(?:,? vorname)?|vor- und nachname|mitarbeiter(?:in)?|person|personal|staff name)$/i
const activity = /^(?:erstellung|entwicklung|genehmigung|approval|development)$/i
const object =
  /^(?:segelflugzeuge?|motorsegler|flugzeuge?|ballone?|hubschrauber|komponenten|triebwerke|luftschiffe?|flugzeugbau|sailplanes?|aeroplanes?)$/i
const scopeColumn =
  /^(?:(?:genehmigungs|erlaubnis|berechtigungs|freigabe)[- ]?)?umfang(?: der (?:genehmigung|berechtigung|erlaubnis))?$|^(?:berechtigungen?|erlaubnis|autorisierung|muster|luftfahrzeug(?:muster|klasse|kategorie)|scope(?: of (?:approval|authori[sz]ation))?|aircraft type)$/i
const identifier = /(?:nr\.?|nummer|licen[cs]e|lizenz|kennung|personal-id|reference|number)$/i
const split = (text) => text.split(" | ").map((x) => x.trim())
const result = (status, term, reason, sources) => ({ status, term, reason, sources })

function personnelColumns(table, amp) {
  const columns = table.columns.map((c) => (typeof c === "string" ? c.trim() : ""))
  const indices = (re) => columns.flatMap((c, j) => (re.test(c) ? [j] : []))
  const names = indices(nameColumn),
    objects = indices(object),
    activities = indices(activity),
    scopes = indices(scopeColumn),
    ids = indices(identifier)
  if (names.length !== 1 || (!objects.length && !scopes.length && !(amp && activities.length))) return
  const positions = new Set([...names, ...objects, ...activities, ...scopes, ...ids])
  const unknown = columns.some(
    (h, i) =>
      !positions.has(i) &&
      h &&
      !/^(?:holz|metall|composite|bemerkungen?|gültig bis|datum|standort)$/i.test(h),
  )
  return { columns, names, objects, activities, scopes, ids, unknown }
}
function check(table, rows, group) {
  const open = (why, sources = rows) => result("open", group.list, why, sources)
  if (
    !rows.length ||
    !table.columns ||
    table.subheaders ||
    table.colSpans ||
    table.footnotes ||
    hasInaccessibleContent({ sections: [table] })
  )
    return open("Das Tabellenformat oder eine Einschränkung ist nicht eindeutig auswertbar.")
  const amp = group.list === "ampPersonnelList"
  const layout = personnelColumns(table, amp)
  if (!layout) return open("Personen- oder Berechtigungsspalten nicht eindeutig.")
  const { columns, names, objects, activities, scopes, ids, unknown } = layout
  const activityOnly = amp && !objects.length && !scopes.length
  function ambiguous(row, cells) {
    return (
      cells.length !== columns.length ||
      excluded.test(row.text) ||
      cells.some((v, j) => v && !columns[j]) ||
      /\b(?:kein|keine|nicht|no|not)\s+\p{L}|siehe |gemäß |\bAnlage\b|\*|[¹²³]|\[\d+\]/iu.test(row.text) ||
      cells.some((c) => pending.test(c))
    )
  }
  function checkRow(row) {
    const cells = split(row.text)
    if (ambiguous(row, cells)) return
    const name = cells[names[0]]
    const marked = (js) => js.some((j) => mark.test(cells[j]))
    const free = scopes.some((j) =>
      /flugzeug|motorsegler|ballon|hubschrauber|triebwerk|komponenten|luftfahrzeug|\b(?:ELA[12]|B[123]|L[1-5]|AMP|IHP)\b|aircraft|sailplane|aeroplane|erstellung|genehmigung|entwicklung/i.test(
        cells[j],
      ),
    )
    const any = marked(objects) || marked(activities) || free
    if (blank.test(name)) {
      if (any && !unknown && ids.every((j) => blank.test(cells[j])))
        return { row, term: group.list, detail: "Berechtigung ohne zugeordnete Person." }
      return
    }
    if (
      !/\p{L}/u.test(name) ||
      mark.test(name) ||
      unknown ||
      [...objects, ...activities].some((j) => !blank.test(cells[j]) && !mark.test(cells[j])) ||
      scopes.some((j) => !blank.test(cells[j]) && !free)
    )
      return
    if (amp && activities.length && !marked(activities))
      return { row, term: group.scope, detail: "Weder Erstellung noch Genehmigung eines AMP zugeordnet." }
    if (free || marked(objects) || (activityOnly && marked(activities))) return { row }
    return missingScope(row, cells)
  }
  function missingScope(row, cells) {
    const term =
      group.authorization &&
      !ids.some((j) => /berechtig|erlaubnis|authori/i.test(columns[j]) && !blank.test(cells[j]))
        ? group.authorization
        : group.scope
    const detail =
      term === group.authorization
        ? "Keine individuelle ARS-Erlaubnis zugeordnet."
        : "Kein individueller Berechtigungsumfang angegeben."
    return { row, term, detail }
  }
  const failures = [],
    unclear = []
  let count = 0
  for (const row of rows) {
    const outcome = checkRow(row)
    if (!outcome) unclear.push(row)
    else if (outcome.term) failures.push(outcome)
    else count++
  }
  if (failures.length)
    return result(
      "finding",
      failures[0].term,
      failures.map((x) => x.row.location + " · " + x.detail).join(" "),
      failures.map((x) => x.row),
    )
  if (unclear.length || !count)
    return open("Person, Umfang oder Einschränkung nicht eindeutig zuordenbar.", unclear)
  return result(
    "clear",
    group.scope,
    "Alle " + count + " ausgewerteten Personalzeilen enthalten eine individuelle Zuordnung.",
    rows,
  )
}

// Establish the controlled reference, never the contents of a separate register.
function registerReference(group, lines, prose, tables) {
  const blocked =
    /\b(?:kein\w*|nicht|ohne|geplant|entfällt|entwurf|ungültig|abgelaufen|zurückgezogen|historisch|vorläufig|unbestätigt)\b|\?/iu
  function listTarget(s) {
    const links = s.match(/\b[A-Z]\.\d+(?:\.\d+)*/g)
    if (
      links?.length !== 1 ||
      !group.title.test(s) ||
      !/Tabelle|Anlage|Liste|Verzeichnis/i.test(s) ||
      !/listet|enthält|nennt|aufgeführt|verzeichnet|zu entnehmen/i.test(s) ||
      !/betriebliche[nrm]? (?:Prüf)?Berechtigung|Umfang der (?:jeweils zugelassenen )?Freigabe/i.test(s)
    )
      return
    const [id] = links
    const targets = lines.filter((l) => l.section === id)
    if (targets.length !== 1) return
    const [target] = targets
    const list = target.text.match(
      /^Siehe Anlage: (.+), (?:Stand \d{1,2}\.\d{1,2}\.\d{4}(?: \(\d+ Seiten?\))?|Revisionsstand gemäß Deckblatt der Liste\.?)$/i,
    )
    if (
      list &&
      !target.context &&
      !blocked.test(target.text) &&
      !uncertainList.test(target.text) &&
      /liste|verzeichnis/i.test(list[1]) &&
      !/beispiel|ausschließlich|\bnur\b|steht .*aus/i.test(list[1]) &&
      group.title.test(target.title) &&
      group.title.test(list[1])
    )
      return target
  }
  if (prose.some((l) => blocked.test(l.text) || uncertainList.test(l.text))) return
  const proof = []
  for (const source of prose) {
    const { text } = source
    const sentences = text.split(/(?<=[.!?])\s+/u)
    const controlled = sentences.some(
      (s) =>
        group.title.test(s) &&
        /Liste|Verzeichnis/i.test(s) &&
        /genehmigt|freigegeben/i.test(s) &&
        /Ausgabenummer|Revisionsnummer|gültigen Ausgabe/i.test(s),
    )
    const name = text.match(/Liste (?:der|des) [^.,“]+|\w+-Liste\b/i)
    if (
      (!tables.length || /beispielhaft|musterliste/i.test(text)) &&
      (controlled ||
        (name &&
          group.title.test(name[0]) &&
          /(?:Sie|Diese Liste|Die Liste) wird mit eigener Ausgabenummer außerhalb (?:dieses|des) Handbuchs geführt und gesondert genehmigt\./i.test(
            text,
          )))
    )
      proof.push([source])
    if (tables.length) continue
    for (const sentence of sentences) {
      const target = listTarget(sentence)
      if (target) proof.push([source, target])
    }
  }
  if (proof.length !== 1) return
  return result(
    "clear",
    group.list,
    "Die zugehörige Personalliste ist mit ihrem Ausgabenbezug benannt. Externe Einträge und Einzelberechtigungen bleiben ungeprüft.",
    proof[0],
  )
}

// Follow explicit AMP references to a transposed responsibility matrix.
function indirect(group, lines, local) {
  if (group.list !== "ampPersonnelList") return
  const text = local.map((l) => l.text).join(" ")
  if (!/Entwicklung|Erstellung/i.test(text) || !/Genehmigung/i.test(text)) return
  const targets = new Set(text.match(/\b[A-Z]\.\d+(?:\.\d+)*/g))
  for (const row of lines) {
    if (
      !targets.has(row.section) ||
      !row.context ||
      !/^Erstellung und Genehmigung von AMP\s*\|/i.test(row.text)
    )
      continue
    const names = split(row.context),
      cells = split(row.text)
    if (names.length !== cells.length || !/^Verantwortliche/i.test(names[0])) continue
    const assigned = names.filter((_, i) => i && mark.test(cells[i]))
    if (
      assigned.length &&
      assigned.every(
        (n) => !pending.test(n) && !/liste|personal|gruppe/i.test(n) && /\p{L}+\s+\p{L}+/u.test(n),
      ) &&
      cells.slice(1).every((c) => blank.test(c) || mark.test(c))
    )
      return result(
        "clear",
        group.list,
        "Erstellung und Genehmigung von AMP sind in der verwiesenen Tätigkeitsmatrix namentlich zugeordnet. Der weitere Umfang bleibt ungeprüft.",
        [local.at(-1), row],
      )
  }
}

function directList(context) {
  return (
    !excluded.test(context) &&
    !uncertainList.test(context) &&
    !/siehe (?:Anlage|Anhang)|in (?:der )?Anlage/i.test(context)
  )
}

export function personnelTasks({ document, lines }) {
  const tasks = []
  function visit(sections) {
    for (const section of sections) {
      if (section.reviewStatus || section.role) continue
      visit(section.children ?? [])
      if (
        !/liste|verzeichnis/i.test(section.title) ||
        /aufnahme|änderung|verfahren|\bCAMO\b|\bCAME\b/i.test(section.title)
      )
        continue
      const roles = groups.filter((g) => g.title.test(section.title))
      if (roles.length !== 1) continue
      const group = roles[0]
      const local = lines.filter((l) => l.section === section.id)
      if (!local.length) continue
      const prose = local.filter((l) => !l.context)
      const context = [section.title, ...prose.map((l) => l.text)].join(" ")
      if (/nicht (?:zutreffend|anwendbar)|not applicable/i.test(context)) continue
      const tables = (section.blocks ?? []).flatMap((t, i) =>
        t.type === "table" && !t.role && !t.reviewStatus ? [{ t, i }] : [],
      )
      let checks = []
      function checkLists() {
        for (const { t, i } of tables) {
          const rows = local.filter((l) => l.id.startsWith(section.id + ":" + (i + 1) + ":") && l.context)
          if (!excluded.test(t.caption ?? "")) checks.push(check(t, rows, group))
        }
        if (!tables.length) {
          const linked = indirect(group, lines, local)
          if (linked) checks.push(linked)
        }
      }

      if (directList(context)) checkLists()
      if (!checks.length) {
        const reference = registerReference(group, lines, prose, tables)
        if (reference) checks.push(reference)
      }
      if (!checks.length)
        checks = [
          result(
            "open",
            group.list,
            "Keine direkt auswertbare Personalliste. Nur den Verweis im Handbuch beurteilen. Externe Einzelberechtigungen bleiben ungeprüft.",
            [
              prose.find((l) => /listet|beispiel|außerhalb|siehe anlage/i.test(l.text)) ??
                prose.at(-1) ??
                local[0],
            ],
          ),
        ]
      for (const [i, c] of checks.entries()) {
        const sources = c.sources.length ? c.sources : [local[0]]
        tasks.push({
          id: [document.id, "listAuthorizations", section.id, i + 1].join("/"),
          rule: "listAuthorizations",
          section: section.id,
          term: c.term,
          verdict: c.status,
          assessment: { rule: "listAuthorizations", status: c.status, reason: c.reason, sources },
        })
      }
    }
  }
  visit(document.sections)
  return tasks
}
