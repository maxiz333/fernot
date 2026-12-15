#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const outDir = path.resolve(process.argv[2] || "");
if (!process.argv[2] || !outDir.startsWith(`${os.tmpdir()}${path.sep}`)) {
  throw new Error("Pass a fresh directory under the OS temp folder; fixture secrets must not be written into the repository.");
}
fs.mkdirSync(outDir, { recursive: false, mode: 0o700 });
const pepper = crypto.randomBytes(32).toString("base64url");
const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, publicExponent: 0x10001 });
const profiles = [];
const pins = {};
for (let i = 1; i <= 4; i++) {
  const id = `operatore-${i}`;
  const pin = String(crypto.randomInt(0, 10000)).padStart(4, "0");
  const salt = crypto.randomBytes(16);
  const prehash = crypto.createHmac("sha256", pepper).update(pin, "utf8").digest();
  const pinHash = crypto.pbkdf2Sync(prehash, salt, 300000, 32, "sha256").toString("hex");
  profiles.push({ id, label: `Profilo test ${i}`, displayName: `Fixture ${i}`, salt: salt.toString("hex"), pinHash });
  pins[id] = pin;
}
const secrets = {
  PROFILES_JSON: JSON.stringify(profiles),
  AUTH_PEPPER: pepper,
  FIREBASE_SIGNER_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
};
const writePrivate = (name, data) => fs.writeFileSync(path.join(outDir, name), data, { mode: 0o600, flag: "wx" });
writePrivate("secrets.json", JSON.stringify(secrets));
writePrivate("test-pins.json", JSON.stringify(pins));
writePrivate("signer-public.pem", publicKey.export({ type: "spki", format: "pem" }));
console.log("Synthetic fixture files created privately; no PIN or key was printed.");
