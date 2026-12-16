const assert = require("node:assert/strict")
const fs = require("node:fs")
const Module = require("node:module")
const path = require("node:path")
const test = require("node:test")
const ts = require("typescript")
const root = path.join(__dirname, "..")
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } })
const realLoad = Module._load
let documents = new Map(), writes = [], deleted = [], rejectWrite = false
const listeners = new Map()
const db = {
  collection: (_, name) => name,
  doc: (_, collection, id) => id,
  query: (collection, ...constraints) => ({ collection, constraints }),
  orderBy: (field, direction) => ({ field, direction }),
  where: (field, comparison, value) => ({ field, comparison, value }),
  limit: (size) => ({ size }),
  getDocsFromServer: async (request) => {
    if (rejectWrite) throw (typeof rejectWrite === "object" ? rejectWrite : Error("offline"))
    const match = request.constraints.find((entry) => entry.field)
    const docs = [...documents.entries()].filter(([id, doc]) => (request.collection === "slipLinks" ? id.startsWith("link-") : !id.startsWith("link-")) && doc[match?.field] === match?.value).map(([id, val]) => ({ id, ref:id, data:()=>val }))
    return { empty: !docs.length, docs }
  },
  onSnapshot: (query, first, second, third) => {const key=query.collection??query;listeners.set(key,{next: typeof first === "function" ? first : second,error: typeof first === "function" ? second : third});return ()=>listeners.delete(key)},
  serverTimestamp: () => 1,
  runTransaction: async (_, action) => {
    const mutations = []
    const result = await action({
      get: (id) => Promise.resolve({ ref:id, exists: () => documents.has(id), data: () => documents.get(id) }),
      update: (id, patch) => mutations.push([id, patch]),
      delete: (id) => mutations.push([id, null]),
    })
    if (rejectWrite) throw (typeof rejectWrite === "object" ? rejectWrite : Error("offline"))
    for (const [id, patch] of mutations) {
      if (patch === null) { deleted.push(id); documents.delete(id); continue }
      writes.push(patch)
      const next = { ...documents.get(id), ...patch }
      const meta = { ...next.appMeta }
      for (const [key, value] of Object.entries(patch)) if (key.startsWith("appMeta.")) {
        meta[key.slice(8)] = value
        delete next[key]
      }
      if (Object.keys(meta).length) next.appMeta = meta
      documents.set(id, next)
    }
    return result
  },
}
Module._load = function (id, ...args) {
  if (id === "firebase/firestore") return db
  if (id === "@/lib/firebase") return { db: {} }
  if (id === "@/lib/store" && args[0]?.filename.endsWith("agenda-view.tsx")) {
    const store = realLoad.call(this, path.join(root, "lib", "store.ts"), ...args)
    return { ...store, useStore: () => store.useStore.getState() }
  }
  if (id.startsWith("@/")) return realLoad.call(this, path.join(root, id.slice(2)), ...args)
  return realLoad.call(this, id, ...args)
}
for (const ext of [".ts", ".tsx"]) {
  Module._extensions[ext] = (file, filename) => file._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, filename)
}

const { useStore } = require("../lib/store.ts")
const { agendaSection, groupAgendaToday } = require("../lib/agenda-today.ts")
const today = "2026-12-14"
const sheet = (id, isUrgent) => ({ id, isUrgent, title: id, content: "", shelfId: "ordini", type: "vuoto", createdAt: new Date(), updatedAt: new Date() })
function reset(remote, slip = sheet("test", false)) {
  documents = new Map([[slip.id, remote]])
  writes = []
  rejectWrite = false
  useStore.setState({ slips: [slip], allSlips: [slip], pendingSlipEdits: {}, slipTasks: {}, syncError: null })
}

test("Oggi includes future and undated urgencies, without duplicating today's or overdue sheets", () => {
  const slips = ["late", "today", "future", "no-date", "done", "future-done"].map((id) => sheet(id, true))
  const tasks = {
    late: { dueDate: "2026-12-13", isDone: false },
    today: { dueDate: today, isDone: false },
    future: { dueDate: "2026-12-15", isDone: false },
    done: { dueDate: today, isDone: true },
    "future-done": { dueDate: "2026-12-15", isDone: true },
  }
  assert.deepEqual(Object.fromEntries(Object.entries(groupAgendaToday(slips, tasks, today)).map(([k, v]) => [k, v.map((s) => s.id)])),
    { overdue: ["late"], dueToday: ["today"], urgent: ["future", "no-date"], done: ["done"] })
})

test("a legacy sheet shows the urgency immediately and writes only the urgent field", async () => {
  reset({ title: "Test", content: "unchanged" })
  const saving = useStore.getState().updateSlip("test", { isUrgent: true })
  assert.equal(agendaSection(useStore.getState().slips[0], undefined, today), "urgent")
  assert.equal(writes.length, 0)
  await saving
  assert.deepEqual(writes, [{ isUrgent: true, updatedAt: 1 }])
  assert.equal(documents.get("test").content, "unchanged")
  assert.equal(useStore.getState().syncError, null)
  await useStore.getState().updateSlip("test", { isUrgent: false })
  assert.equal(documents.get("test").isUrgent, false)
  assert.equal(agendaSection(useStore.getState().slips[0], undefined, today), null)
})

test("save failure preserves the draft and reports the failure", async () => {
  reset({ title: "Test", isUrgent: false })
  rejectWrite = true
  await useStore.getState().updateSlip("test", { isUrgent: true })
  assert.equal(useStore.getState().pendingSlipEdits.test.fields.isUrgent, true)
  assert.match(useStore.getState().syncError, /Errore/)
  assert.equal(documents.get("test").isUrgent, false)
  rejectWrite = false
  await useStore.getState().saveSlip("test")
  assert.equal(documents.get("test").isUrgent, true)
  assert.equal(useStore.getState().syncError, null)
})

test("rapid toggles converge to the user's final value", async () => {
  reset({ title: "Test" })
  const store = useStore.getState()
  await Promise.all([store.updateSlip("test", { isUrgent: true }), store.updateSlip("test", { isUrgent: false })])
  assert.equal(Boolean(documents.get("test").isUrgent), false)
  assert.equal(useStore.getState().slips[0].isUrgent, false)
})

test("the actual Oggi component renders sections in the requested order", () => {
  const React = require("react")
  const { renderToStaticMarkup } = require("react-dom/server")
  const { AgendaView } = require("../components/lavagna/agenda-view.tsx")
  const day = new Date()
  const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`
  useStore.setState({
    slips: [sheet("Urgente di prova", true), sheet("Completato di prova", false)],
    slipTasks: { "Completato di prova": { dueDate: key, isDone: true } },
  })
  const html = renderToStaticMarkup(React.createElement(AgendaView, { mode: "today", onOpenSlip() {} }))
  const positions = ["Scadute", "Da fare oggi", "Urgenti", "Completate"].map((text) => html.indexOf(">" + text + "</h2>"))
  assert.ok(positions.every((p, i) => p > (positions[i - 1] ?? -1)))
  assert.match(html, /Urgente di prova/)
  assert.match(html, /Riattiva Completato di prova/)
  if (process.env.FERNOT_RENDER_FIXTURE) {
    const css = fs.readdirSync(path.join(root, ".next/static/css"))
      .filter((name) => name.endsWith(".css"))
      .map((name) => fs.readFileSync(path.join(root, ".next/static/css", name), "utf8"))
      .join("\n")
    fs.writeFileSync(process.env.FERNOT_RENDER_FIXTURE, `<!doctype html><html lang="it" class="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>${css}</style><body>${html}</body></html>`)
  }
})

test("older sheets missing a title or text accept the first edit", async () => {
  reset({ isUrgent: false }, { ...sheet("test", false), title: "Nuovo Foglio" })
  await useStore.getState().updateSlip("test", { title: "Titolo di prova", content: "Nota di prova" })
  assert.equal(useStore.getState().syncError, null)
  assert.equal(documents.get("test").title, "Titolo di prova")
  assert.equal(documents.get("test").content, "Nota di prova")
})

test("changes from another device still block an incompatible local edit", async () => {
  reset({ title: "Titolo dall'altro dispositivo", content: "" })
  await useStore.getState().updateSlip("test", { title: "Titolo locale" })
  assert.match(useStore.getState().syncError, /altro dispositivo/)
  assert.equal(writes.length, 0)
})

test("a legacy sheet accepts its first status and date", async () => {
  reset({ title: "test" })
  const store = useStore.getState()
  await store.setSlipDueDate("test", today)
  await store.setSlipStatus("test", "accettato")
  await store.flushSlipMeta("test")
  assert.equal(useStore.getState().syncError, null)
  assert.deepEqual(writes, [{ "appMeta.dueDate": today, "appMeta.status": "accettato", updatedAt: 1 }])
})

test("a legacy order accepts its first received quantity", async () => {
  reset({ title: "test" })
  await useStore.getState().setOrderProgress("test", { received: 2 })
  assert.equal(useStore.getState().syncError, null)
  assert.deepEqual(writes, [{ "appMeta.orderProgress": { requested: null, received: 2 }, updatedAt: 1 }])
})

test("completion and reopening persist on a legacy sheet with a date", async () => {
  reset({ appMeta: { dueDate: today } })
  useStore.setState({ slipTasks: { test: { dueDate: today, isDone: false } } })
  await useStore.getState().toggleSlipDone("test")
  useStore.setState({ slipTasks: { test: { dueDate: today, isDone: true } } })
  await useStore.getState().toggleSlipDone("test")
  assert.equal(useStore.getState().syncError, null)
  assert.deepEqual(writes.map((w) => w["appMeta.isDone"]), [true, false])
})

test("a real conflict in a date preserves the local draft", async () => {
  reset({ appMeta: { dueDate: "2026-12-17" } })
  const store = useStore.getState()
  await store.setSlipDueDate("test", today)
  await store.flushSlipMeta("test")
  assert.equal(useStore.getState().pendingSlipMeta.test.conflict, true)
  assert.equal(useStore.getState().syncError, null)
  assert.equal(useStore.getState().pendingSlipMeta.test.fields.dueDate, today)
  assert.equal(writes.length, 0)
})

const { getSlipLinkColors, slipLinkPalette } = require("../lib/slip-link-colors.ts")
const { SlipIcon } = require("../components/lavagna/slip-icon.tsx")
const dated = (id, shelfId, day) => ({ ...sheet(id, false), shelfId, createdAt: new Date(Date.UTC(2026, 11, day)) })
const folders = [
  dated("q", "preventivi", 1), dated("o", "ordini", 2), dated("n", "note", 3),
  dated("q2", "preventivi", 4), dated("o2", "ordini", 5), dated("independent", "ordini", 6),
  dated("c", "clienti", 1),
]
const edges = { q: ["o", "c"], o: ["n", "q"], n: ["o"], q2: ["o2", "c"], c: ["q", "q2", "independent"] }

test("Linked order, quote, and note share one color; the same customer does not merge separate jobs", () => {
  const groups = getSlipLinkColors(folders, edges)
  assert.ok(groups.has("q"))
  assert.equal(groups.get("q"), groups.get("o"))
  assert.equal(groups.get("o"), groups.get("n"))
  assert.notEqual(groups.get("q").paletteIndex, groups.get("q2").paletteIndex)
  assert.equal(groups.get("q2"), groups.get("o2"))
  assert.equal(groups.has("independent"), false)
  assert.equal(groups.has("c"), false)
})

test("Reordered inputs and added sheets keep the existing colors; splitting removes isolated circles", () => {
  const before = getSlipLinkColors(folders, edges)
  const after = getSlipLinkColors([...folders].reverse(), Object.fromEntries(Object.entries(edges).reverse()))
  for (const [id, color] of before) assert.deepEqual(after.get(id), color)
  const plus = getSlipLinkColors([...folders, dated("extra", "note", 20)], { ...edges, n: ["o", "extra"] })
  assert.deepEqual(plus.get("extra"), before.get("n"))
  assert.deepEqual(plus.get("q2"), before.get("q2"))
  const split = getSlipLinkColors(folders, { q: ["o"], o: ["q"], n: ["obsolete", "n"], q2: ["o2"] })
  assert.equal(split.has("n"), false)
  assert.deepEqual(split.get("q"), before.get("q"))
})

test("Ten separate groups get ten distinct colors; the eleventh is visually numbered", () => {
  const many = [], connections = {}
  for (let i = 0; i < 11; i++) {
    many.push(dated(`job-${i}`, "ordini", i + 1), dated(`note-${i}`, "note", i + 1))
    connections[`job-${i}`] = [`note-${i}`]
  }
  const groups = getSlipLinkColors(many, connections)
  assert.equal(slipLinkPalette.length, 10)
  assert.equal(new Set(many.slice(0, 20).map(({ id }) => groups.get(id).paletteIndex)).size, 10)
  assert.equal(groups.get("job-10").cycle, 1)
  assert.equal(groups.get("job-10"), groups.get("note-10"))
  const html = require("react-dom/server").renderToStaticMarkup(require("react").createElement(SlipIcon, { shelfId: "ordini", linkColor: groups.get("job-10") }))
  assert.match(html, /data-link-cycle="1"/)
  assert.match(html, /📦/)
  assert.match(html, /fernot-slip-linked-cycle">2</)
})


test("Undated completed tasks remain visible and can be reopened from Oggi", () => {
  const slip = sheet("Senza data", true)
  assert.equal(agendaSection(slip, { dueDate: null, isDone: true }, today), "done")
  useStore.setState({ slips: [slip], slipTasks: { [slip.id]: { dueDate: null, isDone: true } } })
  const { AgendaView } = require("../components/lavagna/agenda-view.tsx")
  const html = require("react-dom/server").renderToStaticMarkup(require("react").createElement(AgendaView, { mode: "today", onOpenSlip: () => {} }))
  assert.match(html, /Riattiva Senza data/)
})

test("Profile map updates preserve existing PIN verifiers and session policy", async () => {
  const values = new Map(), session = new Map()
  const storage = m => ({ getItem: k => m.get(k) ?? null, setItem: (k,v) => m.set(k,v), removeItem: k => m.delete(k) })
  globalThis.window = { localStorage: storage(values), sessionStorage: storage(session) }
  const ops = require("../lib/operator-local.ts")
  const crypto = require("node:crypto")
  globalThis.crypto = crypto.webcrypto
  const salt = "0123456789abcdef0123456789abcdef"
  const verifier = crypto.pbkdf2Sync("2468", Buffer.from(salt, "hex"), 180000, 32, "sha256").toString("hex")
  const current = Array.from({length:4}, (_,i) => ({ id: `operatore-${i+1}`, name: `Nome ${i+1}`, salt: i === 0 ? salt : "", pinHash: i === 0 ? verifier : "" }))
  values.set("fernot-local-operators-v1", JSON.stringify({operators:current}))
  session.set("fernot-local-operator-id", "operatore-1")
  ops.saveSharedOperatorMap(current.map(({id,name}) => ({id,name: name + " nuovo"})), true)
  const saved = ops.readLocalOperators()
  assert.equal(saved[0].salt, current[0].salt)
  assert.equal(saved[0].pinHash, current[0].pinHash)
  assert.equal(saved[1].salt, "")
  assert.equal(ops.getLocalOperatorId(), "operatore-1")
  ops.saveSharedOperatorMap(saved.map(({id,name}) => ({id,name})))
  assert.equal(ops.getLocalOperatorId(), null)
  assert.equal(await ops.unlockLocalOperator("operatore-1", "1111"), false)
  assert.equal(await ops.unlockLocalOperator("operatore-1", "2468"), true)
  assert.equal(ops.readLocalOperators()[0].pinHash, current[0].pinHash)
  delete globalThis.window
})

test("Italian landline prefix and numeric name are handled safely", () => {
  const { normalizePhoneNumber } = require("../lib/contact-utils.ts")
  const { parseSlipNoteHints } = require("../lib/note-hints.ts")
  assert.equal(normalizePhoneNumber("+39 02 123456"), "02123456")
  const result = parseSlipNoteHints("Nome: 12345")
  assert.equal(result.name, undefined)
  assert.equal(result.ambiguousContact, true)
})

test("quote rows persist without changing legacy content or contact fields", async () => {
  const prior = { ...sheet("test", false), content: "Nota esistente", contactEmail: "fixture@example.com" }
  reset({ title: "Test", content: prior.content, contactEmail: "fixture@example.com" }, prior)
  const lines = '[{"id":"riga-a","article":"Prova","quantity":"1","unitPrice":"2","totalOverride":""}]'
  await useStore.getState().updateSlip("test", { quoteLinesJson: lines })
  assert.deepEqual(writes, [{ quoteLinesJson: lines, updatedAt: 1 }])
  assert.equal(documents.get("test").contactEmail, "fixture@example.com")
  assert.equal(documents.get("test").content, "Nota esistente")
})

test("contactEmail is saved, re-read from remote, and kept when linked contact owns it", async () => {
  const prior = { ...sheet("quote", false), shelfId: "preventivi", type: "preventivo", content: "Nota" }
  reset({ title: "quote", content: "Nota", shelfId: "preventivi", type: "preventivo" }, prior)
  await useStore.getState().updateSlip("quote", { contactEmail: "cliente@esempio.it" })
  assert.deepEqual(writes.at(-1), { contactEmail: "cliente@esempio.it", updatedAt: 1 })
  assert.equal(useStore.getState().slips[0].contactEmail, "cliente@esempio.it")

  // Simulate subscription echo with the saved email.
  writes = []
  const remote = { ...documents.get("quote"), contactEmail: "cliente@esempio.it", title: "quote", content: "Nota", shelfId: "preventivi", type: "preventivo", isUrgent: false }
  documents.set("quote", remote)
  useStore.setState({
    slips: [{ ...prior, contactEmail: "cliente@esempio.it" }],
    allSlips: [{ ...prior, contactEmail: "cliente@esempio.it" }],
    pendingSlipEdits: {},
  })
  assert.equal(useStore.getState().slips[0].contactEmail, "cliente@esempio.it")

  // Editing the linked contact's email does not invent a practice override field.
  const contact = { ...sheet("contact", false), shelfId: "clienti", type: "contatto", contactEmail: "vecchia@esempio.it" }
  documents.set("contact", { title: "contact", content: "", shelfId: "clienti", type: "contatto", contactEmail: "vecchia@esempio.it", isUrgent: false })
  useStore.setState({
    slips: [{ ...prior, contactEmail: null }, contact],
    allSlips: [{ ...prior, contactEmail: null }, contact],
    pendingSlipEdits: {},
    slipLinks: { quote: ["contact"], contact: ["quote"] },
    draftContactInfo: { quote: { name: "Mario", phone: "3331234567", nameEdited: false, phoneEdited: false, contactId: "contact" } },
  })
  await useStore.getState().updateSlip("contact", { contactEmail: "nuova@esempio.it" })
  assert.equal(useStore.getState().slips.find((s) => s.id === "contact")?.contactEmail, "nuova@esempio.it")
  assert.equal(useStore.getState().slips.find((s) => s.id === "quote")?.contactEmail, null)
})

test("firestore.rules allow slip updates without a field whitelist (contactEmail ok)", () => {
  const rules = fs.readFileSync(path.join(root, "firestore.rules"), "utf8")
  const slipsBlock = rules.match(/match \/slips\/\{slipId\} \{[^}]+\}/)?.[0] ?? ""
  assert.match(slipsBlock, /allow read, create, update, delete: if canAccessShop\(\)/)
  assert.doesNotMatch(slipsBlock, /hasOnly\(/)
})

const { quoteTotalCents, quoteTotalInput, quoteLinePrintCells, readQuoteLines, filledQuoteLines, printQuoteDate, newQuoteLine } = require("../lib/slip-quote.ts")
const priced = { ...newQuoteLine("a"), article: "Tubo", quantity: "2,5", unitPrice: "9,40" }
test("Italian decimal quote totals round to cents and allow an explicit zero", () => {
  assert.equal(quoteTotalCents(priced), 2350)
  assert.equal(quoteTotalCents({ ...priced, quantity: "0,125", unitPrice: "0,04" }), 1)
  assert.equal(quoteTotalCents({ ...priced, quantity: "0", unitPrice: "0.04" }), 0)
  assert.equal(quoteTotalCents({ ...priced, totalOverride: "0" }), 0)
  assert.equal(quoteTotalCents({ ...priced, totalOverride: "18,99" }), 1899)
  assert.equal(quoteTotalCents({ ...priced, unitPrice: "" }), null)
  assert.equal(quoteTotalCents({ ...priced, quantity: "1e2" }), null)
  assert.equal(quoteTotalInput({ ...priced, totalOverride: "0" }), "23,50")
  assert.deepEqual(quoteLinePrintCells(priced), ["Tubo", "2,5", "9,40", "23,50"])
})
test("legacy rows are optional, blanks don't print, date follows Europe/Rome", () => {
  assert.deepEqual(readQuoteLines(undefined), [])
  assert.deepEqual(readQuoteLines("invalid"), [])
  assert.deepEqual(readQuoteLines(JSON.stringify([priced, priced, null])), [priced])
  assert.deepEqual(filledQuoteLines([newQuoteLine("b"), priced]), [priced])
  assert.equal(printQuoteDate(new Date("2026-12-15T23:10:00Z")), "16/12/2026")
})

test("a custom category stays to the right of Note after reload without moving other sheets", () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "window")
  const storage = new Map();
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } } })
  try {
    const oldSlip = sheet("old", false)
    reset({ title: "old" }, oldSlip)
    const store = useStore.getState()
    const newId = store.addShelf("   Ceramica  nuovi   arrivi  ")
    assert.match(newId, /^shelf-/)
    assert.equal(store.addShelf("CERAMICA NUOVI ARRIVI"), null)
    assert.equal(store.addShelf("Note"), null)
    assert.equal(store.addShelf("Tutti"), null)
    const customSlip = {...sheet("custom", false), shelfId: newId}
    useStore.setState({ slips: [oldSlip, customSlip], activeSidebarShelfId: null })
    store.loadCustomShelves()
    assert.deepEqual(useStore.getState().shelves.map((s) => s.id), ["preventivi", "ordini", "clienti", "note", "riparazioni", newId])
    assert.equal(useStore.getState().shelves.at(-1).name, "Ceramica nuovi arrivi")
    assert.deepEqual(store.getFilteredSlips().map(s=>s.id).sort(), ["custom","old"])
    store.setActiveSidebarShelf(newId)
    assert.deepEqual(store.getFilteredSlips().map(s=>s.id), ["custom"])
    assert.deepEqual(writes, [])
  } finally {
    if (before) Object.defineProperty(globalThis, "window", before)
    else delete globalThis.window
    useStore.getState().loadCustomShelves()
    useStore.setState({ activeSidebarShelfId: null })
  }
})

test("repair edits are additive, searchable and leave legacy quote fields alone", async () => {
  const prior = { ...sheet("repair-test", true), shelfId: "riparazioni", createdByOperatorId: "operatore-1" }
  reset({ title: prior.title, shelfId: prior.shelfId, content: "Nota esistente", createdByOperatorId: "operatore-1" }, prior)
  await useStore.getState().updateSlip(prior.id, { repairBrand: "Marca prova", repairArticle: "Trapano", repairFault: "Interruttore guasto" })
  assert.deepEqual(writes, [{ repairBrand: "Marca prova", repairArticle: "Trapano", repairFault: "Interruttore guasto", updatedAt: 1 }])
  assert.equal(documents.get(prior.id).content, "Nota esistente")
  assert.equal(documents.get(prior.id).createdByOperatorId, "operatore-1")
  useStore.getState().setSearchQuery("interruttore")
  assert.deepEqual(useStore.getState().getFilteredSlips().map(s=>s.id), [prior.id])
  useStore.getState().setSearchQuery("")
  useStore.getState().setActiveSidebarShelf("riparazioni")
  assert.deepEqual(useStore.getState().getFilteredSlips().map(s=>s.id), [prior.id])
  useStore.getState().setActiveSidebarShelf(null)
  assert.deepEqual(useStore.getState().getFilteredSlips().map(s=>s.id), [prior.id])
})

test("existing local Riparazioni category becomes an alias without moving its sheets", () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "window")
  const oldId = "shelf-1797379717216";
  const storage = new Map([["fernot-custom-shelves-v1", JSON.stringify([{id: oldId, name:"Riparazioni", icon:"folder"}])]]);
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } } })
  try {
    const oldSlip = {...sheet("legacy-repair", false), shelfId:oldId};
    reset({ title: oldSlip.title, shelfId: oldId }, oldSlip);
    const store = useStore.getState();
    store.loadCustomShelves();
    store.setActiveSidebarShelf("riparazioni");
    assert.deepEqual(useStore.getState().shelves.slice(-2).map(s=>s.id),["note", "riparazioni"]);
    assert.equal(useStore.getState().shelves.filter(s=>s.name === "Riparazioni").length,1);
    assert.deepEqual(store.getFilteredSlips().map(s=>[s.id,s.shelfId]), [[oldSlip.id,oldId]]);
    assert.equal(writes.length,0);
  } finally {
    if (before) Object.defineProperty(globalThis, "window", before);
    else delete globalThis.window;
    useStore.getState().loadCustomShelves();
    useStore.setState({activeSidebarShelfId:null});
  }
})

test("projects cannot be removed with an active or pending sheet; trashed sheets remain recoverable", async () => {
  const priorWindow=Object.getOwnPropertyDescriptor(globalThis,"window")
  const memory=new Map()
  Object.defineProperty(globalThis,"window",{configurable:true,value:{localStorage:{getItem:key=>memory.get(key)??null,setItem:(key,val)=>memory.set(key,val)}}})
  try {
    reset({title:"Other",shelfId:"ordini"})
    const store=useStore.getState()
    const id=store.addShelf("Progetto prova")
    assert.equal(await store.removeShelf("riparazioni"),"unavailable")
    const filed={...sheet("fake-active",false),shelfId:id}
    useStore.setState({allSlips:[filed],slips:[]})
    assert.equal(await store.removeShelf(id),"not-empty")
    useStore.setState({allSlips:[],slips:[],pendingSlipEdits:{pending:{fields:{shelfId:id},base:{}}}})
    assert.equal(await store.removeShelf(id),"not-empty")
    useStore.setState({pendingSlipEdits:{}})
    documents.set("remote-active",{shelfId:id})
    assert.equal(await store.removeShelf(id),"not-empty")
    documents.delete("remote-active")
    documents.set("remote-trash",{shelfId:id,appMeta:{trashedAt:123}})
    rejectWrite=true
    assert.equal(await store.removeShelf(id),"unavailable")
    assert.ok(useStore.getState().shelves.some(s=>s.id===id))
    rejectWrite=false
    store.setActiveSidebarShelf(id)
    assert.equal(await store.removeShelf(id),"removed")
    assert.equal(useStore.getState().activeSidebarShelfId,null)
    assert.ok(!useStore.getState().shelves.some(s=>s.id===id))
    assert.equal(documents.get("remote-trash").appMeta.trashedAt,123)
    assert.deepEqual(writes,[])
  } finally {
    if(priorWindow)Object.defineProperty(globalThis,"window",priorWindow)
    else delete globalThis.window
    useStore.getState().loadCustomShelves()
    rejectWrite=false
  }
})

test("repair completion keeps the calendar date and is reversible", async () => {
  const repair={...sheet("repair-status",true),shelfId:"riparazioni",appMeta:{dueDate:"2026-12-19"}}
  reset({title:repair.title,shelfId:repair.shelfId,appMeta:repair.appMeta},repair)
  useStore.setState({pendingSlipMeta:{},slipStatuses:{}})
  const store=useStore.getState()
  await store.setSlipStatus(repair.id,"completato")
  assert.equal(useStore.getState().slipStatuses[repair.id],"completato")
  assert.deepEqual(useStore.getState().slipTasks[repair.id],{dueDate:"2026-12-19",isDone:true})
  await store.flushSlipMeta(repair.id)
  assert.deepEqual(writes.at(-1),{updatedAt:1,"appMeta.status":"completato","appMeta.isDone":true})
  await store.setSlipStatus(repair.id,"in_corso")
  assert.equal(useStore.getState().slipTasks[repair.id].isDone,false)
  assert.equal(useStore.getState().slipTasks[repair.id].dueDate,"2026-12-19")
})

test("a contact correction stays on its work sheet and leaves the linked contact alone", async () => {
  const work={...sheet("work",false),shelfId:"preventivi",type:"preventivo"}
  reset({title:work.title,shelfId:"preventivi",type:"preventivo"},work)
  documents.set("customer",{shelfId:"clienti",content:"Nome: Originale"})
  await useStore.getState().updateSlip(work.id,{contactNameOverride:"Correzione per questo foglio"})
  assert.deepEqual(writes,[{contactNameOverride:"Correzione per questo foglio",updatedAt:1}])
  assert.equal(documents.get("customer").content,"Nome: Originale")
})

test("a links update received first does not erase the board or mask a Firebase listener error", () => {
  reset({title:"existing"})
  useStore.setState({activeSlipId:"test"})
  const stop=useStore.getState().subscribeToSlips()
  listeners.get("slips").error({code:"permission-denied"})
  listeners.get("slipLinks").next({docs:[]})
  assert.equal(useStore.getState().activeSlipId,"test")
  assert.equal(useStore.getState().slips[0].id,"test")
  assert.match(useStore.getState().syncReadError,/Accesso ai fogli rifiutato/)
  listeners.get("slips").next({docs:[{id:"test",data:()=>({title:"existing",shelfId:"ordini"})}]})
  assert.equal(useStore.getState().syncReadError,null)
  stop()
})

test("empty trash clears only confirmed items still in the bin and their links", async () => {
  const first=sheet("gone",false),wasRestored=sheet("restored",false), notConfirmed=sheet("not-confirmed",false)
  deleted=[]
  documents=new Map([
    [first.id,{shelfId:"ordini",appMeta:{trashedAt:11}}],
    [wasRestored.id,{shelfId:"ordini",appMeta:{trashedAt:null}}],
    [notConfirmed.id,{shelfId:"ordini",appMeta:{trashedAt:12}}],
    ["link-gone",{leftId:first.id,rightId:wasRestored.id}],
    ["link-keep",{leftId:notConfirmed.id,rightId:wasRestored.id}],
  ])
  useStore.setState({trash:[first,wasRestored,notConfirmed].map(slip=>({slip,linkedIds:[]})),allSlips:[first,wasRestored,notConfirmed]})
  const result=await useStore.getState().emptyTrash([first.id,wasRestored.id, "not-in-confirmation"])
  assert.deepEqual(result,{deleted:1,retained:1})
  assert.deepEqual(deleted.sort(),["gone","link-gone"])
  assert.ok(documents.has(wasRestored.id))
  assert.ok(documents.has(notConfirmed.id))
  assert.ok(documents.has("link-keep"))
})

test("temporary read and write failures recover automatically while the browser stays online", async () => {
  reset({title:"Test", shelfId:"ordini", isUrgent:false})
  const stop=useStore.getState().subscribeToSlips()
  try {
    const original=listeners.get("slips")
    original.error({code:"unavailable"})
    rejectWrite=Object.assign(new Error("network"),{code:"unavailable"})
    await useStore.getState().updateSlip("test",{isUrgent:true})
    assert.equal(documents.get("test").isUrgent,false)
    assert.equal(useStore.getState().pendingSlipEdits.test.fields.isUrgent,true)
    rejectWrite=false
    await new Promise(resolve=>setTimeout(resolve,1650))
    assert.notEqual(listeners.get("slips"), original)
    assert.equal(documents.get("test").isUrgent,true)
    listeners.get("slips").next({docs:[{id:"test",data:()=>documents.get("test")}]})
    assert.equal(useStore.getState().syncReadError,null)
    assert.deepEqual(writes,[{isUrgent:true,updatedAt:1}])
  } finally { stop(); rejectWrite=false }
})

test("retries deduplicate and back off, and permission errors are not transient", () => {
  const {createSyncRetry,isTemporarySyncError}=require("../lib/sync-retry.ts")
  const jobs=new Map(), delays=[]
  let next=0, calls=0
  const queue=createSyncRetry((fn,ms)=>{delays.push(ms);jobs.set(++next,fn);return next},id=>jobs.delete(id))
  const tick=()=>{const [key, fn]=jobs.entries().next().value;jobs.delete(key);fn()}
  const job=()=>{calls++;queue.retry("edit",job)}
  queue.start()
  queue.retry("edit",job);queue.retry("edit",job)
  assert.equal(jobs.size,1)
  tick();tick()
  assert.equal(calls,2)
  assert.deepEqual(delays,[1500,3000,6000])
  queue.stop()
  assert.equal(jobs.size,0)
  assert.equal(isTemporarySyncError({code:"firestore/unavailable"}),true)
  assert.equal(isTemporarySyncError({code:"permission-denied"}),false)
  assert.equal(isTemporarySyncError(new Error("concurrent_edit_conflict")),false)
})

test("a confirmed date can be removed before its subscription echo without reopening a completed repair", async () => {
  const repair={...sheet("repair-clear",false),shelfId:"riparazioni",appMeta:{status:"completato",isDone:true}}
  reset(repair, repair)
  useStore.setState({pendingSlipMeta:{},pendingOrderProgress:{}})
  const store=useStore.getState()
  await store.setSlipDueDate(repair.id,today)
  await store.flushSlipMeta(repair.id)
  await store.setSlipDueDate(repair.id,null)
  await store.flushSlipMeta(repair.id)
  assert.deepEqual(documents.get(repair.id).appMeta,{status:"completato",isDone:true,dueDate:null})
  assert.equal(useStore.getState().pendingSlipMeta[repair.id],undefined)
  assert.equal(useStore.getState().syncError,null)
})

test("successive receiving changes work before a listener updates", async () => {
  reset({title:"test",appMeta:{orderProgress:{requested:4,received:0}}},{...sheet("test",false),appMeta:{orderProgress:{requested:4,received:0}}})
  useStore.setState({pendingOrderProgress:{}})
  await useStore.getState().setOrderProgress("test",{received:1})
  await useStore.getState().setOrderProgress("test",{received:2})
  assert.deepEqual(documents.get("test").appMeta.orderProgress,{requested:4,received:2})
  assert.equal(useStore.getState().pendingOrderProgress.test,undefined)
})

test("a late conflicting remote change is still retained locally without overwriting the remote value", async () => {
  const slip={...sheet("test",false),appMeta:{dueDate:today}}
  reset(slip,slip)
  useStore.setState({pendingSlipMeta:{}})
  await useStore.getState().setSlipDueDate("test",null)
  documents.set("test",{...slip,appMeta:{dueDate:"2026-12-19"}})
  await useStore.getState().flushSlipMeta("test")
  assert.equal(documents.get("test").appMeta.dueDate,"2026-12-19")
  assert.equal(useStore.getState().pendingSlipMeta.test.fields.dueDate,null)
  assert.equal(useStore.getState().pendingSlipMeta.test.conflict,true)
})

test("Fatto is kept offline and sent when connection returns", async () => {
  const slip={...sheet("test",false),shelfId:"note"}
  reset(slip,slip)
  useStore.setState({pendingSlipMeta:{},pendingOrderProgress:{}})
  navigator.onLine=false
  try {
    await useStore.getState().toggleSlipDone("test")
    assert.equal(useStore.getState().slipTasks.test.isDone,true)
    assert.equal(useStore.getState().pendingSlipMeta.test.fields.isDone,true)
    assert.equal(writes.length,0)
    navigator.onLine=true
    const stop=useStore.getState().subscribeToSlips()
    try {
      listeners.get("slips").next({docs:[{id:"test",data:()=>documents.get("test")}]})
      await new Promise(resolve=>setImmediate(resolve))
      assert.equal(documents.get("test").appMeta.isDone,true)
      assert.equal(useStore.getState().pendingSlipMeta.test,undefined)
    } finally { stop() }
  } finally { navigator.onLine=true }
})

test("an old flagged draft automatically synchronizes when its saved base is confirmed", async () => {
  const slip={...sheet("test",false),appMeta:{dueDate:today}}
  reset(slip,slip)
  useStore.setState({pendingOrderProgress:{},pendingSlipMeta:{test:{fields:{dueDate:null},base:{dueDate:today},conflict:true}}})
  const stop=useStore.getState().subscribeToSlips()
  try {
    listeners.get("slips").next({docs:[{id:"test",data:()=>documents.get("test")}]})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(documents.get("test").appMeta.dueDate,null)
    assert.equal(useStore.getState().pendingSlipMeta.test,undefined)
  } finally { stop() }
})

test("cache alone does not clear a draft; a server-only metadata update triggers recovery", async () => {
  const slip={...sheet("test",false),shelfId:"riparazioni",appMeta:{status:"in_corso",isDone:false}}
  reset(slip,slip)
  useStore.setState({pendingOrderProgress:{},pendingSlipMeta:{test:{fields:{status:"completato",isDone:true},base:{status:"in_corso",isDone:false}}}})
  const stop=useStore.getState().subscribeToSlips()
  try {
    listeners.get("slips").next({metadata:{fromCache:true},docs:[{id:"test",data:()=>({...slip,appMeta:{status:"completato",isDone:true}})}]})
    await new Promise(resolve=>setImmediate(resolve))
    assert.ok(useStore.getState().pendingSlipMeta.test)
    assert.equal(writes.length,0)
    listeners.get("slips").next({metadata:{fromCache:false},docs:[{id:"test",data:()=>documents.get("test")}]})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(useStore.getState().pendingSlipMeta.test,undefined)
    assert.equal(documents.get("test").appMeta.isDone,true)
  } finally { stop() }
})

test("a legacy order lacking a received field treats it as zero consistently", async () => {
  const slip={...sheet("test",false),appMeta:{orderProgress:{requested:3}}}
  reset(slip,slip)
  useStore.setState({pendingOrderProgress:{},pendingSlipMeta:{}})
  await useStore.getState().setOrderProgress("test",{received:1})
  assert.deepEqual(documents.get("test").appMeta.orderProgress,{requested:3,received:1})
  assert.equal(useStore.getState().pendingOrderProgress.test,undefined)
})

const {reviewSlipSync}=require("../lib/slip-sync-review.ts")

test("conflict choices are specific to a sheet and preserve an independent queued change", async () => {
  const slip={...sheet("test",false),appMeta:{dueDate:"2026-12-19",status:"bozza"}}
  reset(slip,slip)
  const pending={fields:{dueDate:today,status:"inviato"},base:{dueDate:null,status:"bozza"},conflict:true}
  useStore.setState({pendingSlipMeta:{test:pending},pendingOrderProgress:{}})
  const review=reviewSlipSync(slip,pending)
  assert.deepEqual(review.meta,[{key:"dueDate",local:today,remote:"2026-12-19"}])
  assert.equal(await useStore.getState().resolveSlipSync("missing",review,"local"),false)
  assert.equal(await useStore.getState().resolveSlipSync("test",review,"remote"),true)
  assert.deepEqual(documents.get("test").appMeta,{dueDate:"2026-12-19",status:"inviato"})
  assert.equal(useStore.getState().pendingSlipMeta.test,undefined)
})

test("choosing local still refuses to overwrite a newer value than the one the operator saw", async () => {
  const slip={...sheet("test",false),appMeta:{dueDate:"2026-12-19"}}
  reset(slip,slip)
  const pending={fields:{dueDate:today},base:{dueDate:null},conflict:true}
  useStore.setState({pendingSlipMeta:{test:pending},pendingOrderProgress:{}})
  const review=reviewSlipSync(slip,pending)
  documents.set("test",{...slip,appMeta:{dueDate:"2026-12-20"}})
  await useStore.getState().resolveSlipSync("test",review,"local")
  assert.equal(documents.get("test").appMeta.dueDate,"2026-12-20")
  assert.equal(useStore.getState().pendingSlipMeta.test.conflict,true)
  assert.equal(useStore.getState().pendingSlipMeta.test.fields.dueDate,today)
})

test("the operator can deliberately save a local date after reviewing the online value", async () => {
  const slip={...sheet("test",false),appMeta:{dueDate:"2026-12-19",isDone:true}}
  reset(slip,slip)
  const pending={fields:{dueDate:null},base:{dueDate:today},conflict:true}
  useStore.setState({pendingSlipMeta:{test:pending},pendingOrderProgress:{}})
  assert.equal(await useStore.getState().resolveSlipSync("test",reviewSlipSync(slip,pending),"local"),true)
  assert.deepEqual(documents.get("test").appMeta,{dueDate:null,isDone:true})
  assert.equal(useStore.getState().pendingSlipMeta.test,undefined)
})

test("repair completion accepts an equivalent legacy In corso state and preserves its due date", async () => {
  const local = {...sheet("legacy-status", false), shelfId:"riparazioni", appMeta:{dueDate:today}}
  reset({...local, appMeta:{dueDate:today, status:"in_corso", isDone:false}}, local)
  useStore.setState({pendingSlipMeta:{},pendingOrderProgress:{}})
  await useStore.getState().setSlipStatus(local.id,"completato")
  await useStore.getState().flushSlipMeta(local.id)
  assert.deepEqual(documents.get(local.id).appMeta,{dueDate:today,status:"completato",isDone:true})
  assert.equal(useStore.getState().pendingSlipMeta[local.id],undefined)
})

test("a flagged legacy repair retries automatically, but an actual status conflict stays visible", async () => {
  const slip = {...sheet("legacy-conflict",false),shelfId:"riparazioni",appMeta:{status:"in_corso",isDone:false}}
  reset(slip, slip)
  const pending = {fields:{status:"completato",isDone:true},base:{status:null,isDone:false},conflict:true}
  useStore.setState({pendingSlipMeta:{[slip.id]:pending},pendingOrderProgress:{}})
  assert.deepEqual(reviewSlipSync(slip,pending).meta,[])
  const reopened = {fields:{status:"in_corso",isDone:false},base:{status:"completato",isDone:true},conflict:true}
  assert.equal(reviewSlipSync({...slip,appMeta:{status:"bozza",isDone:false}},reopened).meta.length,1)
  const stop = useStore.getState().subscribeToSlips()
  try {
    listeners.get("slips").next({docs:[{id:slip.id,data:()=>documents.get(slip.id)}]})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(documents.get(slip.id).appMeta.status,"completato")
    assert.equal(useStore.getState().pendingSlipMeta[slip.id],undefined)
  } finally { stop() }
})

test("typing in a repair while its previous value is already online does not cause a false conflict", async () => {
  const local = {...sheet("repair-typing",false),shelfId:"riparazioni",repairArticle:"Trapano"}
  reset({...local,repairArticle:"Trapano 1"},local)
  const store = useStore.getState()
  await store.updateSlip(local.id,{repairArticle:"Trapano 1"},{persist:false})
  const original = db.runTransaction
  let enter, release
  const started = new Promise(resolve=>enter=resolve)
  const barrier = new Promise(resolve=>release=resolve)
  db.runTransaction = async (...args) => {enter(); await barrier; return original(...args)}
  try {
    const save = store.saveSlip(local.id)
    await started
    await store.updateSlip(local.id,{repairArticle:"Trapano 12"},{persist:false})
    release()
    await save
    assert.equal(useStore.getState().pendingSlipEdits[local.id].base.repairArticle,"Trapano 1")
    await store.saveSlip(local.id)
    assert.equal(documents.get(local.id).repairArticle,"Trapano 12")
    assert.equal(useStore.getState().syncError,null)
  } finally { release(); db.runTransaction=original }
})

test("repair date conflict stays pending until an explicit calendar choice", async () => {
  const localDate = "2026-12-16", onlineDate = "2026-12-17"
  const repair = {...sheet("repair-calendar-conflict",false),shelfId:"riparazioni",appMeta:{dueDate:onlineDate,status:"in_corso",isDone:false}}
  reset(repair, repair)
  const pending = {fields:{dueDate:localDate},base:{dueDate:null},conflict:true}
  useStore.setState({pendingSlipMeta:{[repair.id]:pending},pendingOrderProgress:{}})
  const store = useStore.getState()
  await store.flushSlipMeta(repair.id)
  assert.equal(writes.length,0)
  await store.setSlipDueDate(repair.id, localDate, {online:"2026-12-18"})
  assert.equal(useStore.getState().pendingSlipMeta[repair.id],pending)
  await store.setSlipDueDate(repair.id, localDate, {online:onlineDate})
  await store.flushSlipMeta(repair.id)
  assert.deepEqual(documents.get(repair.id).appMeta,{dueDate:localDate,status:"in_corso",isDone:false})
  assert.equal(useStore.getState().pendingSlipMeta[repair.id],undefined)
  assert.equal(useStore.getState().syncError,null)
})

test("a repair calendar choice won't overwrite a date changed again on the server", async () => {
  const shownDate = "2026-12-17", newerDate = "2026-12-18", selectedDate = "2026-12-16"
  const repair = {...sheet("repair-newer-date",false),shelfId:"riparazioni",appMeta:{dueDate:shownDate}}
  reset({...repair, appMeta:{dueDate:newerDate}}, repair)
  useStore.setState({pendingSlipMeta:{[repair.id]:{fields:{dueDate:selectedDate},base:{dueDate:null},conflict:true}},pendingOrderProgress:{}})
  const store = useStore.getState()
  await store.setSlipDueDate(repair.id, selectedDate, {online:shownDate})
  await store.flushSlipMeta(repair.id)
  assert.equal(documents.get(repair.id).appMeta.dueDate,newerDate)
  assert.equal(useStore.getState().pendingSlipMeta[repair.id].fields.dueDate,selectedDate)
  assert.equal(useStore.getState().pendingSlipMeta[repair.id].conflict,true)
})
