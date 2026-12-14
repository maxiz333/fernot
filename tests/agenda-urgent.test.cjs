const assert = require("node:assert/strict")
const fs = require("node:fs")
const Module = require("node:module")
const path = require("node:path")
const test = require("node:test")
const ts = require("typescript")
const root = path.join(__dirname, "..")
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } })
const realLoad = Module._load
let documents = new Map(), writes = [], rejectWrite = false
const db = {
  collection: (_, name) => name,
  doc: (_, collection, id) => id,
  serverTimestamp: () => 1,
  runTransaction: async (_, action) => {
    const mutations = []
    const result = await action({
      get: (id) => Promise.resolve({ exists: () => documents.has(id), data: () => documents.get(id) }),
      update: (id, patch) => mutations.push([id, patch]),
    })
    if (rejectWrite) throw Error("offline")
    for (const [id, patch] of mutations) {
      writes.push(patch)
      documents.set(id, { ...documents.get(id), ...patch })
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
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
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
  assert.match(useStore.getState().syncError, /altro dispositivo/)
  assert.equal(useStore.getState().pendingSlipMeta.test.fields.dueDate, today)
  assert.equal(writes.length, 0)
})
