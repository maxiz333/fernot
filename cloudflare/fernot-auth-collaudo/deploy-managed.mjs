import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
const site="https://fernot-auth-preview.mrattazzi03.workers.dev";
if(process.env.WORKERS_CI !== "1" && process.env.CI !== "true") throw new Error("Run only in the isolated hosted build.");
const res=await fetch(site+"/",{redirect:"error",signal:AbortSignal.timeout(8000)});
assert.ok(res.ok && /^hello world!?$/i.test((await res.text()).trim()),"Refusing to replace anything other than the original preview placeholder.");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"fernot-ci-")); const fixture=path.join(temp,"fixture");
try {
 execFileSync(process.execPath,["prepare_synthetic_preview.mjs",fixture],{stdio:"inherit"});
 execFileSync("./node_modules/.bin/wrangler",["deploy","--config","wrangler.toml","--strict","--secrets-file",path.join(fixture,"secrets.json")],{stdio:"inherit"});
 let ready=false;
 for(let i=0;i<8;i++){const r=await fetch(site+"/api/profiles",{headers:{Origin:site},signal:AbortSignal.timeout(5000)});if(r.ok && (await r.json()).profiles?.length===4){ready=true;break;}await new Promise(r=>setTimeout(r,1500));}
 assert.ok(ready,"The synthetic deployment did not become ready.");
 execFileSync(process.execPath,["smoke_synthetic_preview.mjs"],{stdio:"inherit",env:{...process.env,FERNOT_PREVIEW_URL:site,FERNOT_FIXTURE_DIR:fixture}});
} finally {fs.rmSync(temp,{recursive:true,force:true});}
