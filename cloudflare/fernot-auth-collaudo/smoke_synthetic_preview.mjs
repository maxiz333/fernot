#!/usr/bin/env node
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const base = process.env.FERNOT_PREVIEW_URL || "";
const tempDir = process.env.FERNOT_FIXTURE_DIR || "";
assert.equal(base, "https://fernot-auth-preview.mrattazzi03.workers.dev", "Refusing to test any endpoint except the isolated synthetic Worker.");
assert.ok(tempDir && path.isAbsolute(tempDir), "FERNOT_FIXTURE_DIR must point to the private temporary fixture directory.");
const pins = JSON.parse(fs.readFileSync(path.join(tempDir, "test-pins.json"), "utf8"));
const publicKey = fs.readFileSync(path.join(tempDir, "signer-public.pem"));
const request = async (route, body, cookie) => {
  const response = await fetch(new URL(route, base), {
    method: body === undefined ? "GET" : "POST",
    headers: { Origin: base, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
  });
  return { response, body: await response.json().catch(() => ({})) };
};
const profileList = await request("/api/profiles");
assert.equal(profileList.response.status, 200);
assert.equal(profileList.body.profiles.length, 4);
assert.ok(profileList.body.profiles.every(p => !("displayName" in p) && /^Profilo test [1-4]$/.test(p.label)));
console.log("PASS remote preview: four synthetic profiles, neutral labels only");

const first = await request("/api/activate", { operatorId: "operatore-1", pin: pins["operatore-1"] });
assert.equal(first.response.status, 200);
assert.equal(first.body.operatorId, "operatore-1");
const cookies = first.response.headers.getSetCookie?.() || [first.response.headers.get("set-cookie") || ""];
const cookie = cookies[0].split(";", 1)[0];
assert.match(cookie, /^fernot_device_operatore-1=/);
assert.match(cookies[0], /HttpOnly/i);
const token = first.body.customToken;
const parts = token.split(".");
assert.equal(parts.length, 3);
assert.ok(crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), publicKey, Buffer.from(parts[2], "base64url")));
const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
assert.equal(claims.uid, "operatore-1");
assert.equal(claims.claims.operatorId, "operatore-1");
assert.ok(Object.values(claims.claims.operatorNames).every(v => /^Fixture [1-4]$/.test(v)));
console.log("PASS remote preview: synthetic PIN exchange, RS256 signature and HttpOnly device grant");

const resume = await request("/api/activate", { operatorId: "operatore-1" }, cookie);
assert.equal(resume.response.status, 200);
assert.equal(resume.body.remembered, true);
const switchProfile = await request("/api/activate", { operatorId: "operatore-2", forcePin: true }, cookie);
assert.equal(switchProfile.response.status, 401);
assert.equal(switchProfile.body.error, "pin_required");
console.log("PASS remote preview: same-profile resume; switching identity requires PIN");

const exited = await request("/api/exit", { operatorId: "operatore-1" }, cookie);
assert.equal(exited.response.status, 200);
assert.ok((exited.response.headers.getSetCookie?.() || []).length >= 4);
console.log("PASS remote preview: device logout revokes remembered grant");
