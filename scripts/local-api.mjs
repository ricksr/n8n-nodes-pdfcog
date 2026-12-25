#!/usr/bin/env node
/**
 * Starts a real local PDFCog API (the pdfcog repo's server and worker) with a fresh account and key,
 * so the node can be tested without a paid key and without touching production.
 *
 * Needs: a checkout of https://github.com/ricksr/pdfcog (PDFCOG_REPO, default ../pdfcog) with
 * `npm ci` run in its server/ folder, a Postgres database (DATABASE_URL), and for the conversions
 * qpdf, LibreOffice, Tesseract/OCRmyPDF and Chromium (PDF_BROWSER_BIN) like the production worker.
 *
 * As a library:  const api = await startLocalApi();  api.apiBase, api.key, api.renderUrl, api.stop()
 * As a command:  node scripts/local-api.mjs -- node scripts/test-operations.mjs
 *                (runs the command with PDFCOG_API_BASE, PDFCOG_API_KEY and PDFCOG_TEST_URL set, then stops)
 *                node scripts/local-api.mjs     (prints the three values as JSON and stays up until Ctrl-C)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startLocalApi({ repo = process.env.PDFCOG_REPO || path.resolve(here, "../../pdfcog"), db = process.env.DATABASE_URL, env = {} } = {}) {
  const server = path.join(repo, "server");
  if (!fs.existsSync(path.join(server, "api-server.mjs"))) throw new Error(`No pdfcog checkout at ${repo} (set PDFCOG_REPO)`);
  if (!db) throw new Error("Set DATABASE_URL to a Postgres database for the local API");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pdfcog-local-"));
  const site = http.createServer((request, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end("<!doctype html><title>Local page</title><h1>Local page for API checks</h1>");
  });
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  // A public-looking address that the worker maps to the local page (the API refuses names that do not resolve).
  const publicIp = "93.184.216.34";
  const port = 8900 + Math.floor(Math.random() * 500);
  const apiBase = `http://127.0.0.1:${port}`;
  const shared = {
    ...process.env,
    PDF_PHASE2_JOB_DIR: path.join(tmp, "jobs"),
    PDF_PHASE2_REDIS_URL: "",
    REDIS_URL: "",
    PDF_PHASE2_INLINE: "",
    PDF_PHASE2_RENDER_TEST_HOSTS: `${publicIp}=${site.address().port}`,
    RAILWAY_DEPLOYMENT_ID: "",
    RAILWAY_ENVIRONMENT: "",
    AUTH_CAPTCHA_REQUIRED: "0",
    // A test run sends far more requests than the included tier allows.
    API_V1_MAX_PER_HOUR: "5000",
    API_V1_MAX_PER_DAY: "50000",
    API_V1_MAX_JOBS: "20",
    API_V1_BUILD_REQUESTS: "0",
    ...env,
  };
  const children = [
    spawn("node", ["api-server.mjs"], {
      cwd: server,
      env: { ...shared, PORT: String(port), DATABASE_URL: db, SERVICE_ROLE: "pdfcog", NODE_ENV: "development", PUBLIC_API_BASE_URL: apiBase },
      stdio: ["ignore", "ignore", "inherit"],
    }),
    spawn("node", ["phase2-worker.mjs"], {
      cwd: server,
      env: { ...shared, DATABASE_URL: db, PDF_PHASE2_WORKER_POLL_MS: "150", PORT: "" },
      stdio: ["ignore", "ignore", "inherit"],
    }),
  ];
  const stop = () => {
    for (const child of children) child.kill("SIGTERM");
    site.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  };
  try {
    let ready = false;
    for (let i = 0; i < 80 && !ready; i++) {
      try {
        ready = (await fetch(`${apiBase}/api/v1/capabilities`)).ok;
      } catch {
        await sleep(250);
      }
    }
    if (!ready) throw new Error("the local API did not become ready");
    const user = `node_${Date.now().toString(36)}`;
    const signup = await fetch(`${apiBase}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: user, email: `${user}@example.test`, password: `Local-${Date.now().toString(36)}-8`, turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" }),
    });
    if (signup.status !== 201) throw new Error(`signup HTTP ${signup.status}: ${await signup.text()}`);
    const cookie = signup.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
    const made = await fetch(`${apiBase}/api/auth/keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name: "node-tests" }),
    });
    if (made.status !== 201) throw new Error(`key HTTP ${made.status}: ${await made.text()}`);
    const { key } = await made.json();
    return { apiBase, key, renderUrl: `http://${publicIp}/`, stop };
  } catch (error) {
    stop();
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const api = await startLocalApi();
  const dash = process.argv.indexOf("--");
  if (dash === -1) {
    console.log(JSON.stringify({ PDFCOG_API_BASE: api.apiBase, PDFCOG_API_KEY: api.key, PDFCOG_TEST_URL: api.renderUrl }, null, 2));
    process.on("SIGINT", () => {
      api.stop();
      process.exit(0);
    });
  } else {
    const [command, ...args] = process.argv.slice(dash + 1);
    const child = spawn(command, args, {
      stdio: "inherit",
      env: { ...process.env, PDFCOG_API_BASE: api.apiBase, PDFCOG_API_KEY: api.key, PDFCOG_TEST_URL: api.renderUrl },
    });
    child.on("exit", (code) => {
      api.stop();
      process.exit(code ?? 1);
    });
  }
}
