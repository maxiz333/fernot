const assert = require("node:assert/strict")
const test = require("node:test")
const Module = require("node:module")
const path = require("node:path")
const fs = require("node:fs")
const ts = require("typescript")
const root = path.join(__dirname, "..")

const realLoad = Module._load
Module._load = function (id, ...args) {
  if (id === "firebase/auth") {
    return {
      signInAnonymously: async () => ({ user: { uid: "anon-1", providerData: [] } }),
      signInWithEmailAndPassword: async () => ({ user: { uid: "owner-1", providerData: [{ providerId: "password" }] } }),
    }
  }
  if (id === "firebase/firestore") {
    return {
      collection: () => ({}),
      deleteDoc: async () => {},
      doc: () => ({}),
      getDoc: async () => ({ exists: () => false }),
      getDocs: async () => ({ docs: [] }),
      serverTimestamp: () => 1,
      setDoc: async () => {},
    }
  }
  if (id === "@/lib/firebase") return { auth: { currentUser: null }, db: {} }
  if (id === "@/lib/operator-local") {
    return {
      saveSharedOperatorMap: () => {},
    }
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

const access = require("../lib/shop-access.ts")

function withHash(hash, run) {
  const previous = globalThis.window
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      location: { hash, pathname: "/", search: "", origin: "https://fernot.example" },
      history: { replaceState() { globalThis.window.location.hash = "" } },
    },
  })
  try { return run() }
  finally {
    if (previous === undefined) delete globalThis.window
    else Object.defineProperty(globalThis, "window", { configurable: true, value: previous })
  }
}

test("invite hash is detected and validated", () => {
  const operators = [1, 2, 3, 4].map((n) => ({ id: `operatore-${n}`, name: `Nome ${n}` }))
  const token = "a".repeat(43)
  const payload = encodeURIComponent(JSON.stringify({ version: 2, token, operators }))
  withHash(`#fernot-invite=${payload}`, () => {
    assert.equal(access.hasPendingInviteLink(), true)
    const parsed = access.peekInviteLink()
    assert.equal(parsed.token, token)
    assert.equal(parsed.operators[0].name, "Nome 1")
  })
})

test("invite hash rejects short tokens and bad profiles", () => {
  withHash(`#fernot-invite=${encodeURIComponent(JSON.stringify({ version: 2, token: "short", operators: [] }))}`, () => {
    assert.equal(access.peekInviteLink(), null)
  })
})

test("password owner detection uses providerData (UI only; rules also pin email)", () => {
  assert.equal(access.isPasswordOwner({ providerData: [{ providerId: "password" }] }), true)
  assert.equal(access.isPasswordOwner({ providerData: [] }), false)
  assert.equal(access.isPasswordOwner(null), false)
})

test("firestore.rules pins owner to placeholder email and password provider", () => {
  const rules = fs.readFileSync(path.join(root, "firestore.rules"), "utf8")
  assert.match(rules, /function ownerEmail\(\)\s*\{\s*return 'REPLACE_WITH_OWNER_EMAIL@example\.com';/)
  assert.match(rules, /sign_in_provider == 'password'/)
  assert.match(rules, /request\.auth\.token\.email == ownerEmail\(\)/)
  assert.doesNotMatch(rules, /function isOwner\(\)[\s\S]*sign_in_provider == 'password';\s*\}/)
})
