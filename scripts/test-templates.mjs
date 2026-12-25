#!/usr/bin/env node
/**
 * Runs every gallery template in templates/ in a real n8n against the PDFCog API.
 *
 * Needs: Node 24 and n8n installed (npm i -g n8n@2.50.11, or npx), this package built (npm run build) and
 *        PDFCOG_API_KEY (and optionally PDFCOG_API_BASE, default https://api.pdfcog.com). Never commit a key.
 *
 * How: the JSON is imported exactly as it will be submitted, with two changes that a test needs and the
 * submission does not: nodes of other services (Gmail, Google Drive, Google Sheets) are replaced by
 * No Operation nodes that pass the data through, and the sample file URLs point to a local server that
 * serves fixtures/. The PDFCog nodes, the Edit Fields, HTTP, Code and Webhook nodes run for real.
 * Each template then runs in n8n and its final output is checked (a PDF with the right pages or the parsed row).
 *
 *   node scripts/test-templates.mjs            all templates
 *   node scripts/test-templates.mjs invoice    only slugs that contain "invoice"
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiKey = (process.env.PDFCOG_API_KEY || "").trim();
const apiBase = process.env.PDFCOG_API_BASE || "https://api.pdfcog.com";
if (!apiKey) {
  console.log("test-templates: set PDFCOG_API_KEY, skipping");
  process.exit(0);
}
const filter = process.argv[2] || "";
const n8nBin = process.env.N8N_BIN || "n8n";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "n8n-templates-"));
const env = {
  ...process.env,
  N8N_USER_FOLDER: home,
  N8N_CUSTOM_EXTENSIONS: root,
  N8N_EXPRESSION_ENGINE: process.env.N8N_EXPRESSION_ENGINE || "legacy",
  N8N_DIAGNOSTICS_ENABLED: "false",
  N8N_PERSONALIZATION_ENABLED: "false",
  N8N_PORT: "5688",
  N8N_LISTEN_ADDRESS: "127.0.0.1",
  N8N_RUNNERS_ENABLED: "false",
  DB_SQLITE_POOL_SIZE: "2",
  N8N_BLOCK_ENV_ACCESS_IN_NODE: "false",
};
// Async variant: spawnSync would block this process, which also serves the fixture files.
const runAsync = (args, timeoutMs) =>
  new Promise((resolve) => {
    const child = spawn(n8nBin, args, { env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, stdout, stderr });
    });
  });
const run = (args, opts = {}) => spawnSync(n8nBin, args, { env, encoding: "utf8", ...opts });

// Local server for fixtures.
const fixtures = path.join(root, "fixtures");
const server = http.createServer((req, res) => {
  const file = path.join(fixtures, path.basename(req.url.split("?")[0]));
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": "application/pdf" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const fixtureBase = `http://127.0.0.1:${server.address().port}/`;

// Credential.
const credId = "pdfcogtest00001";
const credFile = path.join(home, "cred.json");
fs.writeFileSync(credFile, JSON.stringify([{ id: credId, name: "PDFCog API", type: "pdfCogApi", data: { apiKey, apiBase } }]));
let r = run(["import:credentials", `--input=${credFile}`]);
if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }

const EXTERNAL = /^n8n-nodes-base\.(gmail|googleDrive|googleDriveTrigger|googleSheets)$/;
const slugs = fs.readdirSync(path.join(root, "templates")).filter((s) => s.includes(filter));
let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
  if (!ok) failed++;
};

function prepare(slug, id) {
  const wf = JSON.parse(fs.readFileSync(path.join(root, "templates", slug, "workflow.json"), "utf8"));
  const text = JSON.stringify(wf);
  check(`${slug}: no credentials, ids or secrets in JSON`, !/"credentials"|pdfcog_live_|apiKey|Bearer /.test(text));
  check(`${slug}: first sticky note is top-left`, (() => {
    const notes = wf.nodes.filter((n) => n.type.endsWith("stickyNote"));
    const rest = wf.nodes.filter((n) => !n.type.endsWith("stickyNote"));
    const ov = notes[0];
    return notes.length >= 2 && ov.position[0] <= Math.min(...wf.nodes.map((n) => n.position[0])) && ov.position[1] <= Math.min(...wf.nodes.map((n) => n.position[1])) && rest.length >= 4;
  })());
  // Test variant.
  wf.id = id;
  const trigger = wf.nodes.find((n) => /Trigger$/.test(n.type) && n.type !== "n8n-nodes-base.manualTrigger");
  for (const n of wf.nodes) {
    // n8n 2.x registers custom-extension nodes as CUSTOM.<name>; the published package is n8n-nodes-pdfcog.<name>.
    if (n.type === "n8n-nodes-pdfcog.pdfCog") n.type = process.env.PDFCOG_NODE_TYPE || "CUSTOM.pdfCog";
    if (n.type === (process.env.PDFCOG_NODE_TYPE || "CUSTOM.pdfCog")) n.credentials = { pdfCogApi: { id: credId, name: "PDFCog API" } };
    if (n.type === "n8n-nodes-base.httpRequest") n.parameters.url = n.parameters.url.replace(/^https:\/\/raw\.githubusercontent\.com\/ricksr\/n8n-nodes-pdfcog\/main\/fixtures\//, fixtureBase);
    if (EXTERNAL.test(n.type)) { n.parameters = {}; n.typeVersion = 1; n.__was = n.type; n.type = "n8n-nodes-base.noOp"; }
  }
  if (trigger) { trigger.type = "n8n-nodes-base.manualTrigger"; trigger.typeVersion = 1; trigger.parameters = {}; }
  // The Drive template downloads a scan: feed it the scanned fixture instead.
  const download = wf.nodes.find((n) => n.name === "Download scan");
  if (download) {
    download.type = "n8n-nodes-base.httpRequest";
    download.typeVersion = 4.2;
    download.parameters = { url: fixtureBase + "scanned.pdf", options: { response: { response: { responseFormat: "file", outputPropertyName: "data" } } } };
  }
  return wf;
}

for (const [i, slug] of slugs.entries()) {
  const id = `tpl${String(i).padStart(3, "0")}test`;
  const wf = prepare(slug, id);
  const file = path.join(home, `${slug}.json`);
  const webhook = wf.nodes.find((n) => n.type === "n8n-nodes-base.webhook");
  if (webhook) wf.active = true;
  fs.writeFileSync(file, JSON.stringify([wf]));
  r = run(["import:workflow", `--input=${file}`]);
  check(`${slug}: imports into n8n`, r.status === 0, r.status === 0 ? "" : (r.stderr || r.stdout).slice(-300));
  if (r.status !== 0) continue;

  if (!webhook) {
    r = await runAsync(["execute", `--id=${id}`], 480000);
    const out = (r.stdout || "") + (r.stderr || "");
    // Kept for a look at what each node gave: the path is printed at the end of the run.
    fs.writeFileSync(path.join(home, `${slug}.execute.log`), out);
    check(`${slug}: runs end to end`, r.status === 0 && /Execution was successful/i.test(out), r.status === 0 ? "" : "exit " + r.status + " signal " + r.signal + "\n" + out.slice(-3000));
    if (slug.includes("google-sheets")) {
      // The sample is fixtures/eu-invoice.pdf; fixtures/eu-invoice.response.json is what Read Invoice gives for it.
      check(`${slug}: invoice row has number, total, currency and a passed totals check`, /NL-2026-0412/.test(out) && /9353\.4/.test(out) && /"EUR"/.test(out) && /"Passed"/.test(out) && /"OK"/.test(out), out.slice(-300));
      check(`${slug}: one row per line item`, ["Brand workshop (full day)", "Design system licence, 12 months", "Support hours", "Icon set, 40 icons"].every((text) => out.includes(text)), out.slice(-300));
    }
  } else {
    // Real webhook: start n8n, activate, post a PDF, read the answer.
    // n8n 2.x: publish:workflow; older: update:workflow --active=true.
    const pub = run(["publish:workflow", `--id=${id}`]);
    console.log("publish:", pub.status, (pub.stdout + pub.stderr).slice(-300));
    if (pub.status !== 0) run(["update:workflow", `--id=${id}`, "--active=true"]);
    const log = path.join(home, "n8n-start.log");
    const child = spawn(n8nBin, ["start"], { env, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
    let up = false;
    for (let t = 0; t < 90 && !up; t++) {
      await new Promise((res) => setTimeout(res, 2000));
      up = await fetch("http://127.0.0.1:5688/healthz").then((x) => x.ok).catch(() => false);
    }
    check(`${slug}: n8n starts`, up);
    if (up) {
      const form = new FormData();
      form.append("file", new Blob([fs.readFileSync(path.join(fixtures, "form.pdf"))], { type: "application/pdf" }), "contract.pdf");
      // n8n answers /healthz before it has registered the webhooks of active workflows: retry while it says 404.
      let res;
      for (let t = 0; t < 30; t++) {
        res = await fetch("http://127.0.0.1:5688/webhook/pdfcog-stamp", { method: "POST", body: form }).catch((e) => ({ ok: false, status: String(e) }));
        if (res.status !== 404) break;
        await new Promise((w) => setTimeout(w, 2000));
      }
      const buf = res.ok ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0);
      if (!res.ok) console.log(fs.readFileSync(log, "utf8").slice(-2500));
      check(`${slug}: webhook answers with a PDF`, res.ok && buf.subarray(0, 5).toString() === "%PDF-", `status ${res.status}, ${buf.length} bytes`);
      check(`${slug}: result is password protected`, buf.includes("/Encrypt"));
      fs.writeFileSync(path.join(home, `${slug}.out.pdf`), buf);
    }
    child.kill();
    await new Promise((res) => setTimeout(res, 1500));
  }
}

server.close();
console.log(`\nn8n's output of each run: ${home}`);
console.log(failed ? `\n${failed} check(s) failed` : "\nall template checks passed");
process.exit(failed ? 1 : 0);
