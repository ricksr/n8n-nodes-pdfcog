#!/usr/bin/env node
/**
 * Checks how the built node (dist/) waits for a conversion, against a small stand-in for the API
 * that runs inside this script. No key and no network are needed, so it runs everywhere.
 *
 * The real service answers a conversion with the file when it is quick, or with 202 and a job
 * when it takes longer; the node then asks for the job until the file is ready. It also asks
 * again when the service says it is busy or that the account already has a conversion running.
 */
import assert from "node:assert/strict";
import http from "node:http";

import { binaryOf, bytesOf, createRunner, isPdf, makePdf } from "./harness.mjs";

const pdf = makePdf(1, "Done");
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body));
};

/** What the stand-in should do next; each check sets it. */
let plan = {};
const seen = [];

const server = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    seen.push(`${req.method} ${req.url}`);
    const job = { jobId: "job_1", operation: "from-html", statusUrl: "/api/v1/jobs/job_1", resultUrl: "/api/v1/jobs/job_1/result" };
    if (req.method === "POST") {
      if (plan.refuse > 0) {
        plan.refuse -= 1;
        return json(res, 429, { error: "Busy.", code: plan.refuseCode }, { "retry-after": "1" });
      }
      if (plan.direct) {
        res.writeHead(200, { "content-type": "application/pdf", "x-original-size": String(pdf.length * 4) });
        return res.end(pdf);
      }
      return json(res, 202, { ...job, status: "queued", percent: 0 });
    }
    if (req.url === job.statusUrl) {
      plan.polls = (plan.polls || 0) + 1;
      if (plan.fail && plan.polls >= 2) {
        return json(res, 200, { ...job, status: "failed", error: "The page could not be loaded: https://example.invalid/", code: "url_unreachable" });
      }
      return json(res, 200, { ...job, status: plan.polls >= 2 ? "ready" : "processing", percent: 50 });
    }
    if (req.url === job.resultUrl) {
      res.writeHead(200, { "content-type": "application/pdf", "content-disposition": 'attachment; filename="document.pdf"' });
      return res.end(pdf);
    }
    return json(res, 404, { error: "Not found.", code: "not_found" });
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const apiBase = `http://127.0.0.1:${server.address().port}`;
const { run } = createRunner({ apiBase, apiKey: "qpdf_live_test" });

let failures = 0;
async function check(name, fn) {
  plan = {};
  seen.length = 0;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`  FAIL ${name}\n       ${String(error?.message || error).split("\n").join("\n       ")}`);
  }
}

console.log("test-jobs: stand-in API");

await check("A conversion answered with a job is followed until its file is ready", async () => {
  const [item] = await run({ operation: "convertHtml", html: "<p>Hello</p>", outputFileName: "hello" }, [{ json: { id: 7 } }]);
  assert.ok(isPdf(bytesOf(item)));
  assert.equal(item.binary.data.fileName, "hello.pdf");
  assert.equal(item.json.id, 7);
  assert.deepEqual(seen, [
    "POST /api/v1/pdf/from-html",
    "GET /api/v1/jobs/job_1",
    "GET /api/v1/jobs/job_1",
    "GET /api/v1/jobs/job_1/result",
  ]);
});

await check("A job that fails stops the node with the service's reason and what to do", async () => {
  plan.fail = true;
  await assert.rejects(run({ operation: "convertUrl", url: "https://example.invalid/" }, [{ json: {} }]), (error) => {
    assert.match(error.message, /could not be loaded/);
    assert.match(error.description, /public/i);
    assert.doesNotMatch(`${error.message} ${error.description}`, /\/api\//);
    return true;
  });
  assert.ok(!seen.includes("GET /api/v1/jobs/job_1/result"), "no result is fetched for a failed job");
});

await check("A failed job on one item leaves the others to run with Continue On Fail", async () => {
  plan.fail = true;
  const out = await run({ operation: "convertUrl", url: "https://example.invalid/" }, [{ json: { n: 1 } }], { continueOnFail: true });
  assert.equal(out.length, 1);
  assert.match(out[0].json.error, /could not be loaded/);
  assert.equal(out[0].json.n, 1);
});

for (const code of ["server_busy", "too_many_jobs"]) {
  await check(`The node asks again when the service answers ${code}`, async () => {
    plan.refuse = 1;
    plan.refuseCode = code;
    plan.direct = true;
    const [item] = await run({ operation: "compress" }, [{ json: {}, binary: { data: binaryOf(makePdf(2), "big.pdf") } }]);
    assert.equal(seen.filter((line) => line.startsWith("POST")).length, 2);
    assert.equal(item.binary.data.fileName, "big-compressed.pdf");
    assert.equal(item.json.quickPdf.originalBytes, pdf.length * 4);
    assert.equal(item.json.quickPdf.savedPercent, 75);
  });
}

await check("A request limit is not retried and names the limit", async () => {
  plan.refuse = 9;
  plan.refuseCode = "rate_limited";
  await assert.rejects(run({ operation: "compress" }, [{ json: {}, binary: { data: binaryOf(makePdf(1), "a.pdf") } }]), (error) => {
    assert.equal(error.httpCode, "429");
    assert.match(error.message, /request limit reached/);
    return true;
  });
  assert.equal(seen.length, 1);
});

server.close();
console.log(`test-jobs: ${failures ? `${failures} FAILED` : "all passed"}`);
process.exit(failures ? 1 : 0);
