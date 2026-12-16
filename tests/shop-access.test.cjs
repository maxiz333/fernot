const assert = require("node:assert/strict")
const test = require("node:test")
const Module = require("node:module")
const path = require("node:path")
const fs = require("node:fs")
const ts = require("typescript")
const root = path.join(__dirname, "..")

const authMocks = {
  isSignInWithEmailLink: () => false,
  sendSignInLinkToEmail: async () => {},
  signInAnonymously: async () => ({ user: { uid: "anon-1", isAnonymous: true, email: null, emailVerified: false } }),
  signInWithEmailLink: async () => ({ user: { uid: "owner-1", isAnonymous: false, email: "a@b.c", emailVerified: true } }),
}

const realLoad = Module._load
Module._load = function (id, ...args) {
  if (id === "firebase/auth") {
    return authMocks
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

async function withHash(hash, run) {
  const previous = globalThis.window
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      location: { hash, pathname: "/", search: "", origin: "https://fernot.example", href: `https://fernot.example/${hash}` },
      history: {
        replaceState(_state, _title, url) {
          if (typeof url === "string") {
            const next = new URL(url, "https://fernot.example")
            globalThis.window.location.hash = next.hash
            globalThis.window.location.pathname = next.pathname
            globalThis.window.location.search = next.search
            globalThis.window.location.href = next.href
          }
        },
      },
      localStorage: {
        store: Object.create(null),
        getItem(key) { return this.store[key] ?? null },
        setItem(key, value) { this.store[key] = String(value) },
        removeItem(key) { delete this.store[key] },
      },
    },
  })
  try {
    return await run()
  } finally {
    if (previous === undefined) delete globalThis.window
    else Object.defineProperty(globalThis, "window", { configurable: true, value: previous })
  }
}

test("invite hash is detected and validated", async () => {
  const operators = [1, 2, 3, 4].map((n) => ({ id: `operatore-${n}`, name: `Nome ${n}` }))
  const token = "a".repeat(43)
  const payload = encodeURIComponent(JSON.stringify({ version: 2, token, operators }))
  await withHash(`#fernot-invite=${payload}`, () => {
    assert.equal(access.hasPendingInviteLink(), true)
    const parsed = access.peekInviteLink()
    assert.equal(parsed.token, token)
    assert.equal(parsed.operators[0].name, "Nome 1")
  })
})

test("invite hash rejects short tokens and bad profiles", async () => {
  await withHash(`#fernot-invite=${encodeURIComponent(JSON.stringify({ version: 2, token: "short", operators: [] }))}`, () => {
    assert.equal(access.peekInviteLink(), null)
  })
})

test("shop owner detection requires pinned email (case-insensitive) + verified", () => {
  assert.equal(access.OWNER_EMAIL, "mrattazzi03@gmail.com")
  assert.equal(access.isShopOwner({ isAnonymous: false, email: "mrattazzi03@gmail.com", emailVerified: true }), true)
  assert.equal(access.isShopOwner({ isAnonymous: false, email: "MrAttazzi03@Gmail.com", emailVerified: true }), true)
  assert.equal(access.isShopOwner({ isAnonymous: false, email: "other@example.com", emailVerified: true }), false)
  assert.equal(access.isShopOwner({ isAnonymous: false, email: "mrattazzi03@gmail.com", emailVerified: false }), false)
  assert.equal(access.isShopOwner({ isAnonymous: true, email: null, emailVerified: false }), false)
  assert.equal(access.isShopOwner(null), false)
})

test("firestore.rules pins owner to mrattazzi03@gmail.com + email_verified", () => {
  const rules = fs.readFileSync(path.join(root, "firestore.rules"), "utf8")
  assert.match(rules, /function ownerEmail\(\)\s*\{\s*return 'mrattazzi03@gmail\.com';/)
  assert.match(rules, /request\.auth\.token\.email\.lower\(\) == ownerEmail\(\)/)
  assert.match(rules, /request\.auth\.token\.email_verified == true/)
  assert.doesNotMatch(rules, /REPLACE_WITH_OWNER_EMAIL/)
  assert.doesNotMatch(rules, /sign_in_provider == 'password'/)
})

test("owner email link helpers store emailForSignIn and complete when link present", async () => {
  await withHash("", async () => {
    authMocks.isSignInWithEmailLink = () => false
    await access.sendOwnerSignInLink("titolare@example.com")
    assert.equal(window.localStorage.getItem("emailForSignIn"), "titolare@example.com")

    authMocks.isSignInWithEmailLink = () => true
    const result = await access.completeOwnerEmailLinkIfPresent()
    assert.equal(result, "signed-in")
    assert.equal(window.localStorage.getItem("emailForSignIn"), null)

    authMocks.isSignInWithEmailLink = () => true
    const needEmail = await access.completeOwnerEmailLinkIfPresent()
    assert.equal(needEmail, "need-email")
  })
})
