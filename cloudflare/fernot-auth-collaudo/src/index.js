const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 900;
const LOCK_SECONDS = [60, 300, 900, 3600, 21600, 86400];
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const TOKEN_AUD = "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
}
function b64url(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_"); }
async function sha256Hex(value) { return hex(await crypto.subtle.digest("SHA-256", utf8(value))); }
function utf8(value) { return new TextEncoder().encode(value); }
function hex(bytes) { return [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, "0")).join(""); }
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}
function cookies(request) {
  return Object.fromEntries((request.headers.get("Cookie") || "").split(";").map(x => x.trim()).filter(Boolean).map(x => { const i=x.indexOf("="); return [x.slice(0,i), decodeURIComponent(x.slice(i+1))]; }));
}
function cookieName(id) { return `fernot_device_${id}`; }
function cookieValue(id, value, secure) { return `${cookieName(id)}=${encodeURIComponent(value)}; Path=/; Max-Age=${value ? SESSION_SECONDS : 0}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`; }
function ipBucket(request) { return request.headers.get("CF-Connecting-IP") || "unknown"; }
async function loadProfiles(env) {
  let profiles;
  try { profiles = JSON.parse(env.PROFILES_JSON || ""); } catch { throw new Error("profile_config_invalid"); }
  if (!Array.isArray(profiles) || profiles.length !== 4 || profiles.some(p => !/^operatore-[1-4]$/.test(p.id) || typeof p.displayName !== "string" || typeof p.salt !== "string" || typeof p.pinHash !== "string")) throw new Error("profile_config_invalid");
  return new Map(profiles.map(p => [p.id, p]));
}
function stateStub(env) { return env.AUTH_STATE.get(env.AUTH_STATE.idFromName("shared")); }
async function stateCall(env, action, data) {
  const response = await stateStub(env).fetch(`https://state/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  if (!response.ok) throw new Error("state_unavailable");
  return response.json();
}
async function verifyPin(pin, profile, pepper) {
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) return false;
  const pepperKey = await crypto.subtle.importKey("raw", utf8(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const prehash = await crypto.subtle.sign("HMAC", pepperKey, utf8(pin));
  const key = await crypto.subtle.importKey("raw", prehash, "PBKDF2", false, ["deriveBits"]);
  const result = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(profile.salt.match(/../g) || [], b => parseInt(b, 16)), iterations: 300000 }, key, 256);
  return safeEqual(hex(result), profile.pinHash);
}
async function signCustomToken(operatorId, profile, env) {
  if (!env.FIREBASE_SIGNER_PRIVATE_KEY || !env.FIREBASE_SIGNER_EMAIL || !env.FIREBASE_PROJECT_ID) throw new Error("signer_unconfigured");
  const pem = env.FIREBASE_SIGNER_PRIVATE_KEY.replace(/\\n/g, "\n").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(utf8(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = b64url(utf8(JSON.stringify({ iss: env.FIREBASE_SIGNER_EMAIL, sub: env.FIREBASE_SIGNER_EMAIL, aud: TOKEN_AUD, iat: now, exp: now + 3600, uid: operatorId, claims: { operatorId, operatorName: profile.displayName, operatorNames: Object.fromEntries([...await loadProfiles(env)].map(([id,p]) => [id,p.displayName])) } })));
  const input = `${header}.${payload}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, utf8(input));
  return `${input}.${b64url(signature)}`;
}
async function authResponse(operatorId, profile, env, remembered) {
  return { customToken: await signCustomToken(operatorId, profile, env), operatorId, displayName: profile.displayName, displayNames: Object.fromEntries([...await loadProfiles(env)].map(([id,p]) => [id,p.displayName])), remembered };
}
function sameOrigin(request, env) { return request.headers.get("Origin") === env.APP_ORIGIN; }

export default {
  async fetch(request, env) {
    if (!sameOrigin(request, env)) {
      console.warn("origin check rejected request", { requestOrigin: request.headers.get("Origin") || "missing", configuredOrigin: env.APP_ORIGIN || "missing" });
      return json({ error: "origin_denied" }, 403);
    }
    const url = new URL(request.url);
    const profiles = await loadProfiles(env).catch(error => { console.error("profile configuration rejected", error?.message || "invalid"); return null; });
    if (!profiles) return json({ error: "auth_service_unavailable" }, 503);
    if (url.pathname === "/api/profiles" && request.method === "GET") return json({ profiles: [...profiles.values()].map(p => ({ id: p.id, label: p.label || `Operatore ${p.id.slice(-1)}` })) });
    if (!new Set(["/api/activate", "/api/resume", "/api/exit"]).has(url.pathname) || request.method !== "POST") return json({ error: "not_found" }, 404);
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid_request" }, 400); }
    const jar = cookies(request);
    const secure = new URL(env.APP_ORIGIN).protocol === "https:";
    const now = Math.floor(Date.now() / 1000);
    if (url.pathname === "/api/exit") {
      const clears = [];
      for (const id of profiles.keys()) {
        const token = jar[cookieName(id)];
        if (token) await stateCall(env, "revoke", { id, tokenHash: await sha256Hex(token) });
        clears.push(cookieValue(id, "", secure));
      }
      const response = json({ ok: true });
      for (const value of clears) response.headers.append("Set-Cookie", value);
      return response;
    }
    const operatorId = String(body.operatorId || "");
    const profile = profiles.get(operatorId);
    if (!profile) return json({ error: "invalid_credentials" }, 401);
    const current = jar[cookieName(operatorId)];
    const currentHash = current ? await sha256Hex(current) : "";
    const valid = current ? await stateCall(env, "check", { id: operatorId, tokenHash: currentHash, now }) : { ok: false };
    const forcePin = Boolean(body.forcePin);
    if (valid.ok && !forcePin) return json(await authResponse(operatorId, profile, env, true));
    if (url.pathname === "/api/resume" || typeof body.pin !== "string") return json({ error: "pin_required" }, 401);
    const allowed = await stateCall(env, "reserve", { id: operatorId, ip: ipBucket(request), now });
    if (!allowed.allowed) return json({ error: "temporarily_unavailable", retryAfter: allowed.retryAfter }, 429);
    const matches = await verifyPin(body.pin, profile, env.AUTH_PEPPER || "");
    if (!matches) return json({ error: "invalid_credentials" }, 401);
    await stateCall(env, "clear-account", { id: operatorId });
    await stateCall(env, "clear-ip", { ip: ipBucket(request) });
    const grant = b64url(crypto.getRandomValues(new Uint8Array(32)));
    await stateCall(env, "create", { id: operatorId, tokenHash: await sha256Hex(grant), now, expires: now + SESSION_SECONDS });
    const auth = await authResponse(operatorId, profile, env, false);
    return json(auth, 200, { "Set-Cookie": cookieValue(operatorId, grant, secure) });
  }
};

export class AuthState {
  constructor(state) {
    this.state = state;
    this.state.blockConcurrencyWhile(async () => {
      this.state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS attempts(scope TEXT NOT NULL,bucket TEXT NOT NULL,window_start INTEGER NOT NULL,count INTEGER NOT NULL,lock_level INTEGER NOT NULL,locked_until INTEGER NOT NULL,PRIMARY KEY(scope,bucket))`);
      this.state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS grants(token_hash TEXT PRIMARY KEY,operator_id TEXT NOT NULL,expires INTEGER NOT NULL,revoked INTEGER NOT NULL DEFAULT 0)`);
    });
  }
  async fetch(request) {
    const action = new URL(request.url).pathname.slice(1); const data = await request.json(); const now = Number(data.now || 0);
    return this.state.storage.transactionSync(() => {
      const sql = this.state.storage.sql;
      if (action === "check") {
        const row = sql.exec("SELECT operator_id,expires,revoked FROM grants WHERE token_hash=?",data.tokenHash).toArray()[0];
        return Response.json({ok:Boolean(row && row.operator_id===data.id && !row.revoked && row.expires>now)});
      }
      if (action === "reserve") {
        const keys = [[data.id,"account"],["__global__",data.ip || "unknown"]];
        const rows = keys.map(([scope,bucket]) => sql.exec("SELECT * FROM attempts WHERE scope=? AND bucket=?", scope,bucket).toArray()[0]);
        const blocked = rows.filter(r => r && r.locked_until > now);
        if (blocked.length) return Response.json({ allowed:false, retryAfter:Math.max(...blocked.map(r=>r.locked_until-now)) });
        const prepared = rows.map((r,i)=>({ scope:keys[i][0],bucket:keys[i][1],level:r?.lock_level||0,start:r?.window_start||now,count:r?.count||0 }));
        for (const row of prepared) { if (now-row.start>=WINDOW_SECONDS) { row.start=now; row.count=0; } }
        if (prepared.some(r=>r.count>=MAX_ATTEMPTS)) {
          let wait=0;
          for (const r of prepared) { const delay=LOCK_SECONDS[Math.min(r.level,LOCK_SECONDS.length-1)]; wait=Math.max(wait,delay); sql.exec("INSERT INTO attempts VALUES(?,?,?,?,?,?) ON CONFLICT(scope,bucket) DO UPDATE SET window_start=excluded.window_start,count=0,lock_level=excluded.lock_level,locked_until=excluded.locked_until",r.scope,r.bucket,now,0,r.level+1,now+delay); }
          return Response.json({ allowed:false,retryAfter:wait });
        }
        for (const r of prepared) sql.exec("INSERT INTO attempts VALUES(?,?,?,?,?,0) ON CONFLICT(scope,bucket) DO UPDATE SET window_start=excluded.window_start,count=excluded.count",r.scope,r.bucket,r.start,r.count+1,r.level);
        return Response.json({ allowed:true });
      }
      if (action === "clear-account") { sql.exec("DELETE FROM attempts WHERE scope=?",data.id); return Response.json({ok:true}); }
      if (action === "clear-ip") { sql.exec("DELETE FROM attempts WHERE scope=? AND bucket=?","__global__",data.ip || "unknown"); return Response.json({ok:true}); }
      if (action === "create") { sql.exec("INSERT INTO grants(token_hash,operator_id,expires,revoked) VALUES(?,?,?,0)",data.tokenHash,data.id,data.expires); return Response.json({ok:true}); }
      if (action === "revoke") { sql.exec("UPDATE grants SET revoked=1 WHERE token_hash=? AND operator_id=?",data.tokenHash,data.id); return Response.json({ok:true}); }
      return Response.json({error:"not_found"},{status:404});
    });
  }
}
