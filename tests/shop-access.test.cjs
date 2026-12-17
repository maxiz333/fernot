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

test("normalizePastedAuthLink strips whitespace and newlines from copied URLs", () => {
  assert.equal(
    access.normalizePastedAuthLink("  https://fernot.example/\n#fernot-invite=abc  "),
    "https://fernot.example/#fernot-invite=abc",
  )
  assert.equal(access.normalizePastedAuthLink("\n\t  "), "")
})

test("parseInviteLinkInput accepts full URL, hash-only, and whitespace-wrapped pastes", () => {
  const operators = [1, 2, 3, 4].map((n) => ({ id: `operatore-${n}`, name: `Nome ${n}` }))
  const token = "b".repeat(43)
  const encoded = encodeURIComponent(JSON.stringify({ version: 2, token, operators }))

  const fromFull = access.parseInviteLinkInput(`https://fernot.example/${access.INVITE_LINK_PREFIX}${encoded}`)
  assert.equal(fromFull.token, token)
  assert.equal(fromFull.operators[3].name, "Nome 4")

  const fromHash = access.parseInviteLinkInput(`${access.INVITE_LINK_PREFIX}${encoded}`)
  assert.equal(fromHash.token, token)

  const wrapped = access.parseInviteLinkInput(`  https://fernot.example/\n${access.INVITE_LINK_PREFIX}${encoded}  `)
  assert.equal(wrapped.token, token)

  assert.equal(access.parseInviteLinkInput("https://fernot.example/"), null)
  assert.equal(
    access.parseInviteLinkInput(`${access.INVITE_LINK_PREFIX}${encodeURIComponent(JSON.stringify({ version: 2, token: "short", operators }))}`),
    null,
  )
})

test("classifyPastedAuthLink distinguishes invite, email-link, malformed invite, and junk", async () => {
  await withHash("", () => {
    const operators = [1, 2, 3, 4].map((n) => ({ id: `operatore-${n}`, name: `Nome ${n}` }))
    const token = "c".repeat(43)
    const encoded = encodeURIComponent(JSON.stringify({ version: 2, token, operators }))
    const inviteUrl = `https://fernot.example/${access.INVITE_LINK_PREFIX}${encoded}`

    const invite = access.classifyPastedAuthLink(`\n${inviteUrl}\n`)
    assert.equal(invite.kind, "invite")
    assert.equal(invite.payload.token, token)

    const malformed = access.classifyPastedAuthLink(
      `https://fernot.example/${access.INVITE_LINK_PREFIX}${encodeURIComponent(JSON.stringify({ version: 2, token: "nope", operators: [] }))}`,
    )
    assert.equal(malformed.kind, "malformed-invite")

    authMocks.isSignInWithEmailLink = (auth, url) =>
      typeof url === "string" && url.includes("oobCode=abc") && url.includes("mode=signIn")
    const emailUrl = "https://fernot.example/?apiKey=x&oobCode=abc&mode=signIn&lang=it"
    const email = access.classifyPastedAuthLink(` ${emailUrl} `)
    assert.equal(email.kind, "email-link")
    assert.equal(email.url, emailUrl)

    assert.equal(access.classifyPastedAuthLink("https://example.com/not-a-link").kind, "unrecognized")
    assert.equal(access.classifyPastedAuthLink("   ").kind, "unrecognized")
  })
})

test("completeOwnerEmailLinkIfPresent accepts a pasted link URL and keeps it when email is missing", async () => {
  await withHash("", async () => {
    const pasted = "https://fernot.example/?apiKey=x&oobCode=paste-1&mode=signIn"
    authMocks.isSignInWithEmailLink = (_auth, url) => url === pasted || url.includes("oobCode=paste-1")

    const needEmail = await access.completeOwnerEmailLinkIfPresent(undefined, `  ${pasted}  `)
    assert.equal(needEmail, "need-email")

    let signedWith
    authMocks.signInWithEmailLink = async (_auth, email, url) => {
      signedWith = { email, url }
      return { user: { uid: "owner-1", isAnonymous: false, email, emailVerified: true } }
    }

    const signedIn = await access.completeOwnerEmailLinkIfPresent("titolare@example.com", pasted)
    assert.equal(signedIn, "signed-in")
    assert.deepEqual(signedWith, { email: "titolare@example.com", url: pasted })
    // Successful completion clears email-link query params from the address bar.
    assert.equal(window.location.search, "")
  })
})

test("isStaleOwnerEmailLinkError detects invalid/expired action codes only", () => {
  assert.equal(access.isStaleOwnerEmailLinkError({ code: "auth/invalid-action-code" }), true)
  assert.equal(access.isStaleOwnerEmailLinkError({ code: "auth/expired-action-code" }), true)
  assert.equal(access.isStaleOwnerEmailLinkError({ code: "auth/invalid-credential" }), false)
  assert.equal(access.isStaleOwnerEmailLinkError(new Error("nope")), false)
})

test("stale email-link in the address bar returns invalid-link and clears URL + emailForSignIn", async () => {
  const search = "?apiKey=x&oobCode=stale-1&mode=signIn&lang=it"
  await withHash("", async () => {
    window.location.search = search
    window.location.href = `https://fernot.example/${search}`
    window.localStorage.setItem("emailForSignIn", "mrattazzi03@gmail.com")

    authMocks.isSignInWithEmailLink = (_auth, url) =>
      typeof url === "string" && url.includes("oobCode=stale-1")
    authMocks.signInWithEmailLink = async () => {
      const err = new Error("expired")
      err.code = "auth/expired-action-code"
      throw err
    }

    const result = await access.completeOwnerEmailLinkIfPresent()
    assert.equal(result, "invalid-link")
    assert.equal(window.localStorage.getItem("emailForSignIn"), null)
    assert.equal(window.location.search, "")
    assert.equal(window.location.href.includes("oobCode="), false)
  })
})

test("entering email against a stale pasted link returns invalid-link (root cause of misleading error)", async () => {
  await withHash("", async () => {
    const pasted = "https://fernot.example/?apiKey=x&oobCode=used-once&mode=signIn"
    authMocks.isSignInWithEmailLink = (_auth, url) =>
      typeof url === "string" && url.includes("oobCode=used-once")
    authMocks.signInWithEmailLink = async () => {
      const err = new Error("invalid")
      err.code = "auth/invalid-action-code"
      throw err
    }

    // Fresh/incognito: no emailForSignIn → need-email (confirm-email UI).
    assert.equal(await access.completeOwnerEmailLinkIfPresent(undefined, pasted), "need-email")

    // User types the owner email thinking they are requesting a link; completion fails.
    const result = await access.completeOwnerEmailLinkIfPresent("mrattazzi03@gmail.com", pasted)
    assert.equal(result, "invalid-link")
    assert.equal(window.localStorage.getItem("emailForSignIn"), null)
  })
})

test("after invalid-link recovery, sendOwnerSignInLink can issue a fresh link", async () => {
  const search = "?apiKey=x&oobCode=dead&mode=signIn"
  await withHash("", async () => {
    window.location.search = search
    window.location.href = `https://fernot.example/${search}`
    window.localStorage.setItem("emailForSignIn", "old@example.com")

    authMocks.isSignInWithEmailLink = (_auth, url) =>
      typeof url === "string" && String(url).includes("oobCode=dead")
    authMocks.signInWithEmailLink = async () => {
      const err = new Error("invalid")
      err.code = "auth/invalid-action-code"
      throw err
    }

    assert.equal(await access.completeOwnerEmailLinkIfPresent(), "invalid-link")
    access.abandonStaleOwnerEmailLink()

    authMocks.isSignInWithEmailLink = () => false
    let sentTo
    authMocks.sendSignInLinkToEmail = async (_auth, email) => {
      sentTo = email
    }
    await access.sendOwnerSignInLink("mrattazzi03@gmail.com")
    assert.equal(sentTo, "mrattazzi03@gmail.com")
    assert.equal(window.localStorage.getItem("emailForSignIn"), "mrattazzi03@gmail.com")
    assert.equal(window.location.search, "")
  })
})

test("AuthGate distinguishes request-link vs confirm/paste flows and recovers from stale links", () => {
  const source = fs.readFileSync(path.join(root, "components/lavagna/auth-gate.tsx"), "utf8")
  assert.match(source, /Titolare: ricevi un nuovo link/)
  assert.match(source, /Incolla un link esistente/)
  assert.match(source, /Completa il link già ricevuto/)
  assert.match(source, /Il link non funziona: richiedi un nuovo link/)
  assert.match(source, /invalid-link/)
  assert.match(source, /abandonStaleOwnerEmailLink/)
  assert.match(source, /clearEmailLinkQuery/)
  assert.match(source, /Mandami un nuovo link/)
})
