#!/usr/bin/env node
/**
 * Checks how the built node (dist/) talks to the API, against a small stand-in for the API that
 * runs inside this script. No key and no network are needed, so it runs everywhere.
 *
 * The real service answers a conversion with the file when it is quick, or with 202 and a job
 * when it takes longer; the node then asks for the job until it is ready, and reads the result by
 * its content type (a file, or JSON for Read Barcodes and Read Invoice). It also asks again when the service says
 * it is busy, that the account already has a conversion running, or that an earlier attempt with
 * the same Idempotency-Key is still running. The stand-in also reads every form the node sends, so
 * the fields of each operation are checked here, and the Idempotency-Key header of every POST.
 *
 * For Read Invoice the stand-in answers with answers the real API gave, kept in fixtures/ next to
 * the PDFs they were read from: eu-invoice and india-gst-invoice are the samples of pdfcog.com
 * (the pdfcog repo, site/src/data/invoice-samples), and eu-invoice-mismatch (one line item changed
 * so the items no longer add up), scanned and sample-invoice were recorded from a local API with
 * `npm run test:local`. None is written by hand.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { binaryOf, bytesOf, createRunner, isPdf, makePdf } from "./harness.mjs";

const pdf = makePdf(1, "Done");
const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../fixtures");
/** A real parse-document answer for the invoice PDF of the same name in fixtures/. */
const invoiceAnswer = (name) => JSON.parse(fs.readFileSync(path.join(fixtures, `${name}.response.json`), "utf8"));
const invoiceItem = (name) => ({ json: { id: 7 }, binary: { data: binaryOf(fs.readFileSync(path.join(fixtures, `${name}.pdf`)), `${name}.pdf`) } });
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body));
};

/** What the stand-in should do next; each check sets it. */
let plan = {};
const seen = [];
/** Every POST: its path, headers and form parts ({ name: value } for text, { name: { fileName, type, bytes } } for files). */
const posts = [];

const FORM_FIELDS = {
  fields: [
    { name: "Applicant name", type: "text", value: null, options: null, page: 1 },
    { name: "Agree to terms", type: "checkbox", value: false, options: ["Yes"], page: 1 },
    { name: "Plan", type: "radio", value: null, options: ["Basic", "Standard"], page: 1 },
  ],
  count: 3,
  xfa: false,
};
const LINK = {
  url: "https://api.pdfcog.com/api/v1/files/tok_abc",
  expiresAt: "2030-01-01T00:00:00.000Z",
  name: "document.pdf",
  contentType: "application/pdf",
  bytes: 1234,
};
const BARCODES = {
  barcodes: [
    { page: 1, type: "qrcode", text: "INV-1042", position: { x: 10, y: 10, width: 50, height: 50 } },
    { page: 2, type: "code128", text: "ABC-123", position: { x: 20, y: 30, width: 120, height: 40 } },
  ],
  count: 2,
  pagesScanned: 2,
  pages: [1, 2],
  pageCount: 2,
  unit: "pt",
};

async function readForm(req, body) {
  const type = req.headers["content-type"] || "";
  if (!type.startsWith("multipart/form-data")) return {};
  const form = await new Request("http://stand-in/", { method: "POST", headers: { "content-type": type }, body }).formData();
  const parts = {};
  for (const [name, value] of form.entries()) {
    parts[name] = typeof value === "string" ? value : { fileName: value.name, type: value.type, bytes: Buffer.from(await value.arrayBuffer()) };
  }
  return parts;
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", async () => {
    seen.push(`${req.method} ${req.url}`);
    const operation = req.method === "POST" ? req.url.split("/").pop() : plan.lastOperation;
    const job = { jobId: "job_1", operation, statusUrl: "/api/v1/jobs/job_1", resultUrl: "/api/v1/jobs/job_1/result" };
    if (req.method === "POST") {
      plan.lastOperation = operation;
      const parts = await readForm(req, Buffer.concat(chunks));
      posts.push({ path: req.url, key: req.headers["idempotency-key"], parts });
      if (plan.inProgress > 0) {
        plan.inProgress -= 1;
        return json(res, 409, { error: "A request with this Idempotency-Key is still being processed. Try again in a moment.", code: "idempotency_in_progress" }, { "retry-after": "1" });
      }
      if (plan.mismatch) {
        return json(res, 422, { error: "This Idempotency-Key was already used for a request with a different body. Use a new key for a new request.", code: "idempotency_mismatch" });
      }
      if (plan.expired > 0) {
        plan.expired -= 1;
        return json(res, 410, { error: "The result of the request with this Idempotency-Key is no longer stored. Send the request again with a new key.", code: "job_expired" });
      }
      if (plan.refuse > 0) {
        plan.refuse -= 1;
        return json(res, 429, { error: "Busy.", code: plan.refuseCode }, { "retry-after": "1" });
      }
      const replay = plan.replayed ? { "idempotent-replayed": "true" } : {};
      if (operation === "form-fields") return json(res, 200, plan.formFields || FORM_FIELDS, replay);
      if (operation === "barcode") {
        const format = parts.format || "png";
        const types = { png: "image/png", svg: "image/svg+xml", pdf: "application/pdf" };
        res.writeHead(200, { "content-type": types[format], "content-disposition": `attachment; filename="barcode.${format}"`, ...replay });
        return res.end(format === "svg" ? svg : format === "pdf" ? pdf : png);
      }
      // parse-document answers with its JSON when the job finishes within the wait.
      if (operation === "parse-document" && plan.direct) return json(res, 200, invoiceAnswer(plan.invoice), replay);
      if (plan.directLink) return json(res, 200, LINK, replay);
      if (plan.direct) {
        res.writeHead(200, { "content-type": "application/pdf", "x-original-size": String(pdf.length * 4), ...replay });
        return res.end(pdf);
      }
      return json(res, 202, { ...job, status: "queued", percent: 0 }, replay);
    }
    if (req.url === job.statusUrl) {
      plan.polls = (plan.polls || 0) + 1;
      if (plan.fail && plan.polls >= 2) {
        if (plan.failWith) return json(res, 200, { ...job, status: "failed", ...plan.failWith });
        return json(res, 200, { ...job, status: "failed", error: "The page could not be loaded: https://example.invalid/", code: "url_unreachable" });
      }
      const ready = plan.polls >= 2;
      return json(res, 200, { ...job, status: ready ? "ready" : "processing", percent: 50, ...(ready && plan.jobLink ? { result: LINK } : {}) });
    }
    if (req.url === job.resultUrl) {
      // A job's result is a file, or JSON for read-barcodes and parse-document.
      if (operation === "read-barcodes") return json(res, 200, plan.barcodes || BARCODES);
      if (operation === "parse-document") return json(res, 200, invoiceAnswer(plan.invoice));
      res.writeHead(200, { "content-type": "application/pdf", "content-disposition": 'attachment; filename="document.pdf"' });
      return res.end(pdf);
    }
    return json(res, 404, { error: "Not found.", code: "not_found" });
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const apiBase = `http://127.0.0.1:${server.address().port}`;
const { run, requests } = createRunner({ apiBase, apiKey: "pdfcog_live_test" });

let failures = 0;
async function check(name, fn) {
  plan = {};
  seen.length = 0;
  posts.length = 0;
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
    assert.equal(item.json.pdfCog.originalBytes, pdf.length * 4);
    assert.equal(item.json.pdfCog.savedPercent, 75);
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

// ---- The six operations of 0.4.0: what the node sends, and what it makes of the answer. ----

const pdfItem = (fileName = "contract.pdf", extra = {}) => ({ json: { id: 7 }, binary: { data: binaryOf(makePdf(3, "Contract"), fileName), ...extra } });
const before = () => requests();

await check("Add Watermark sends the text and its options, and names the result", async () => {
  plan.direct = true;
  const [item] = await run(
    {
      operation: "watermark",
      watermarkText: "CONFIDENTIAL",
      watermarkOptions: { pages: "1 3", position: "tile", opacity: 0.25, rotation: -30, fontSize: 40, color: "FF0000", layer: "under", scale: 0.4 },
    },
    [pdfItem()],
  );
  const { parts } = posts[0];
  assert.equal(posts[0].path, "/api/v1/pdf/watermark");
  assert.equal(parts.text, "CONFIDENTIAL");
  assert.equal(parts.pages, "1,3");
  assert.equal(parts.position, "tile");
  assert.equal(parts.opacity, "0.25");
  assert.equal(parts.rotation, "-30");
  assert.equal(parts.fontSize, "40");
  assert.equal(parts.color, "#ff0000");
  assert.equal(parts.layer, "under");
  assert.equal(parts.scale, undefined, "scale is for image watermarks only");
  assert.equal(parts.image, undefined);
  assert.equal(parts.file.fileName, "contract.pdf");
  assert.equal(item.binary.data.fileName, "contract-watermarked.pdf");
  assert.equal(item.json.pdfCog.watermark, "text");
  assert.equal(item.json.id, 7);
});

await check("Add Watermark with an image sends the PDF and the image from a second binary field", async () => {
  plan.direct = true;
  const logo = binaryOf(Buffer.from("89504e470d0a1a0a", "hex"), "logo.png", "image/png");
  const [item] = await run(
    { operation: "watermark", watermarkSource: "image", watermarkImageProperty: "logo", watermarkOptions: { scale: 0.3, fontSize: 40, color: "#ff0000", position: "bottom-right" } },
    [pdfItem("deal.pdf", { logo })],
  );
  const { parts } = posts[0];
  assert.equal(parts.file.fileName, "deal.pdf");
  assert.equal(parts.file.type, "application/pdf");
  assert.equal(parts.image.fileName, "logo.png");
  assert.equal(parts.image.type, "image/png");
  assert.deepEqual(parts.image.bytes, Buffer.from("89504e470d0a1a0a", "hex"));
  assert.equal(parts.scale, "0.3");
  assert.equal(parts.text, undefined);
  assert.equal(parts.fontSize, undefined, "font size and colour are for text watermarks only");
  assert.equal(parts.color, undefined);
  assert.equal(item.binary.data.fileName, "deal-watermarked.pdf");
  assert.ok(item.binary.logo, "the image stays on the item");
});

await check("Add Watermark refuses a missing image, the same field twice, empty text and bad numbers before any request", async () => {
  const start = before();
  await assert.rejects(run({ operation: "watermark", watermarkSource: "image" }, [pdfItem()]), (error) => {
    assert.match(error.message, /No watermark image on property "watermark"/);
    assert.match(error.description, /Binary fields on this item: data/);
    return true;
  });
  await assert.rejects(run({ operation: "watermark", watermarkSource: "image", watermarkImageProperty: "data" }, [pdfItem()]), /same binary field/);
  await assert.rejects(run({ operation: "watermark", watermarkText: "  " }, [pdfItem()]), /Text is required/);
  await assert.rejects(run({ operation: "watermark", watermarkText: "X", watermarkOptions: { opacity: 2 } }, [pdfItem()]), /Opacity must be a number from 0.05 to 1/);
  await assert.rejects(run({ operation: "watermark", watermarkText: "X", watermarkOptions: { color: "red" } }, [pdfItem()]), /Color must be a hex colour/);
  assert.equal(requests(), start);
});

await check("Add Page Numbers sends the format, position and options", async () => {
  const [item] = await run(
    {
      operation: "addPageNumbers",
      pageNumberFormat: "Page {n} of {total}",
      pageNumberPosition: "bottom-right",
      pageNumberOptions: { start: 2, pages: "2-3", fontSize: 9, color: "#333333", margin: 24 },
    },
    [pdfItem()],
  );
  const { parts } = posts[0];
  assert.equal(posts[0].path, "/api/v1/pdf/page-numbers");
  assert.deepEqual(
    { format: parts.format, position: parts.position, start: parts.start, pages: parts.pages, fontSize: parts.fontSize, color: parts.color, margin: parts.margin },
    { format: "Page {n} of {total}", position: "bottom-right", start: "2", pages: "2-3", fontSize: "9", color: "#333333", margin: "24" },
  );
  assert.equal(item.binary.data.fileName, "contract-numbered.pdf", "followed through the job to its file");
  const start = before();
  await assert.rejects(run({ operation: "addPageNumbers", pageNumberFormat: "Page" }, [pdfItem()]), /must contain \{n\}/);
  assert.equal(requests(), start);
});

await check("Add Page Numbers with defaults sends {n} at the bottom centre and nothing else", async () => {
  plan.direct = true;
  await run({ operation: "addPageNumbers" }, [pdfItem()]);
  const { file, ...fields } = posts[0].parts;
  assert.ok(file);
  assert.deepEqual(fields, { format: "{n}", position: "bottom-center" });
});

await check("Get Form Fields gives one item with the list, keeping the item's JSON and file", async () => {
  const [item, ...rest] = await run({ operation: "getFormFields" }, [pdfItem("form.pdf")]);
  assert.equal(rest.length, 0);
  assert.equal(item.json.count, 3);
  assert.equal(item.json.fields[1].name, "Agree to terms");
  assert.equal(item.json.id, 7);
  assert.equal(item.json.pdfCog.operation, "getFormFields");
  assert.ok(item.binary.data);
  assert.deepEqual(item.pairedItem, { item: 0 });
});

await check("Get Form Fields can split into one item per field, all paired with their item", async () => {
  const out = await run({ operation: "getFormFields", splitIntoItems: true }, [pdfItem("a.pdf"), pdfItem("b.pdf")]);
  assert.equal(out.length, 6);
  assert.deepEqual(out.slice(0, 3).map((item) => item.json.name), ["Applicant name", "Agree to terms", "Plan"]);
  assert.deepEqual(out.map((item) => item.pairedItem.item), [0, 0, 0, 1, 1, 1]);
  assert.deepEqual(out[2].json.pdfCog.index, 3);
  assert.deepEqual(out[2].json.pdfCog.count, 3);
  assert.equal(out[3].binary.data.fileName, "b.pdf", "each field item carries the form it came from");
  plan.formFields = { fields: [], count: 0, xfa: false };
  assert.deepEqual(await run({ operation: "getFormFields", splitIntoItems: true }, [pdfItem()]), [], "a PDF without fields gives no items");
});

await check("Fill Form from the field list sends text as text and checkboxes as true or false", async () => {
  const formValues = {
    field: [
      { name: "Applicant name", type: "text", value: "Jane Doe" },
      { name: "Agree to terms", type: "checkbox", checked: true },
      { name: "Newsletter", type: "checkbox", checked: false },
      { name: "Plan", type: "text", value: "Standard" },
      { name: "Age", type: "text", value: 42 },
    ],
  };
  const [item] = await run({ operation: "fillForm", formValues, flatten: true, fillFormOptions: { strict: false } }, [pdfItem("form.pdf")]);
  const { parts } = posts[0];
  assert.equal(posts[0].path, "/api/v1/pdf/fill-form");
  assert.deepEqual(JSON.parse(parts.fields), { "Applicant name": "Jane Doe", "Agree to terms": true, Newsletter: false, Plan: "Standard", Age: "42" });
  assert.equal(parts.flatten, "true");
  assert.equal(parts.strict, "false");
  assert.equal(item.binary.data.fileName, "form-filled.pdf");
  assert.equal(item.json.pdfCog.fields, 5);
});

await check("Fill Form from JSON takes an object or JSON text, and leaves strict and flatten unset by default", async () => {
  plan.direct = true;
  const values = { "Applicant name": "Ann", "Agree to terms": true, Plan: "Basic" };
  await run({ operation: "fillForm", formValuesSource: "json", formValuesJson: values }, [pdfItem()]);
  await run({ operation: "fillForm", formValuesSource: "json", formValuesJson: JSON.stringify(values) }, [pdfItem()]);
  for (const { parts } of posts) {
    assert.deepEqual(JSON.parse(parts.fields), values);
    assert.equal(parts.flatten, undefined);
    assert.equal(parts.strict, undefined);
  }
});

await check("Fill Form refuses bad JSON, a list, a nameless field and nothing to fill before any request", async () => {
  const start = before();
  await assert.rejects(run({ operation: "fillForm", formValuesSource: "json", formValuesJson: "{name: 1" }, [pdfItem()]), /not valid JSON/);
  await assert.rejects(run({ operation: "fillForm", formValuesSource: "json", formValuesJson: [1, 2] }, [pdfItem()]), /must be an object/);
  await assert.rejects(run({ operation: "fillForm", formValues: { field: [{ name: " ", type: "text", value: "x" }] } }, [pdfItem()]), /needs a name/);
  await assert.rejects(run({ operation: "fillForm", formValues: {} }, [pdfItem()]), /at least one field/);
  assert.equal(requests(), start);
  // Flatten alone is a valid request: the form is flattened as it is.
  plan.direct = true;
  await run({ operation: "fillForm", formValues: {}, flatten: true }, [pdfItem()]);
  assert.deepEqual(JSON.parse(posts[0].parts.fields), {});
});

await check("Make Barcode needs no input file and writes the code to the output field", async () => {
  const out = await run({ operation: "makeBarcode", barcodeText: "INV-1042" }, [{ json: { invoice: 1042 } }, { json: { invoice: 1043 } }]);
  assert.equal(out.length, 2);
  const { parts } = posts[0];
  assert.equal(posts[0].path, "/api/v1/pdf/barcode");
  assert.equal(parts.file, undefined);
  assert.deepEqual(parts, { text: "INV-1042", type: "qrcode", format: "png" });
  assert.equal(out[0].binary.data.fileName, "barcode.png");
  assert.equal(out[0].binary.data.mimeType, "image/png");
  assert.equal(out[1].json.invoice, 1043);
  assert.deepEqual(out.map((item) => item.pairedItem), [{ item: 0 }, { item: 1 }]);
});

await check("Make Barcode as SVG or PDF, with options, keeps the item's other files", async () => {
  const existing = binaryOf(makePdf(1), "letter.pdf");
  const [svgItem] = await run(
    {
      operation: "makeBarcode",
      barcodeText: "4006381333931",
      barcodeType: "ean13",
      barcodeFormat: "svg",
      outputBinaryPropertyName: "code",
      barcodeOptions: { scale: 4, height: 12.5, includeText: true, margin: 11, color: "#112233", background: "#FFFFEE", errorCorrection: "H", fileName: "ean.svg" },
    },
    [{ json: {}, binary: { data: existing } }],
  );
  assert.deepEqual(posts[0].parts, {
    text: "4006381333931",
    type: "ean13",
    format: "svg",
    scale: "4",
    margin: "11",
    height: "12.5",
    includeText: "true",
    color: "#112233",
    background: "#ffffee",
  });
  assert.equal(svgItem.binary.code.fileName, "ean.svg");
  assert.equal(svgItem.binary.code.mimeType, "image/svg+xml");
  assert.ok(svgItem.binary.data, "the incoming file stays");
  const [pdfCode] = await run(
    { operation: "makeBarcode", barcodeText: "x", barcodeFormat: "pdf", barcodeOptions: { height: 12, includeText: true, errorCorrection: "Q", transparent: true, fileName: "ticket" } },
    [{ json: {} }],
  );
  const qr = posts[1].parts;
  assert.equal(qr.height, undefined, "bar height is for 1D codes only");
  assert.equal(qr.includeText, undefined);
  assert.equal(qr.errorCorrection, "Q");
  assert.equal(qr.background, "transparent");
  assert.equal(pdfCode.binary.data.fileName, "ticket.pdf");
  assert.ok(isPdf(bytesOf(pdfCode)));
});

await check("Make Barcode refuses empty text and a scale out of range before any request", async () => {
  const start = before();
  await assert.rejects(run({ operation: "makeBarcode", barcodeText: "" }, [{ json: {} }]), /Text is required to make a barcode/);
  await assert.rejects(run({ operation: "makeBarcode", barcodeText: "x", barcodeOptions: { scale: 20 } }, [{ json: {} }]), /Scale must be a whole number from 1 to 10/);
  assert.equal(requests(), start);
});

await check("Read Barcodes follows the job and reads its JSON result by content type", async () => {
  const [item] = await run({ operation: "readBarcodes", readBarcodeOptions: { types: ["qrcode", "code128"], pages: "1-2", dpi: 300 } }, [pdfItem("scan.pdf")]);
  assert.deepEqual(seen, ["POST /api/v1/pdf/read-barcodes", "GET /api/v1/jobs/job_1", "GET /api/v1/jobs/job_1", "GET /api/v1/jobs/job_1/result"]);
  const { parts } = posts[0];
  assert.equal(parts.types, "qrcode,code128");
  assert.equal(parts.pages, "1-2");
  assert.equal(parts.dpi, "300");
  assert.equal(item.json.count, 2);
  assert.equal(item.json.barcodes[0].text, "INV-1042");
  assert.equal(item.json.unit, "pt");
  assert.equal(item.json.id, 7);
  assert.ok(item.binary.data, "the scanned file stays on the item");
});

await check("Read Barcodes can split into one item per barcode", async () => {
  const out = await run({ operation: "readBarcodes", splitIntoItems: true }, [pdfItem()]);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((item) => item.json.text), ["INV-1042", "ABC-123"]);
  assert.deepEqual(out.map((item) => item.json.pdfCog.index), [1, 2]);
  assert.deepEqual(out.map((item) => item.pairedItem), [{ item: 0 }, { item: 0 }]);
  plan.barcodes = { barcodes: [], count: 0, pagesScanned: 1, unit: "pt" };
  assert.deepEqual(await run({ operation: "readBarcodes", splitIntoItems: true }, [pdfItem()]), []);
});

await check("Read Invoice sends the file with the built-in invoice template and nothing else", async () => {
  plan.invoice = "eu-invoice";
  await run({ operation: "readInvoice" }, [invoiceItem("eu-invoice")]);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, "/api/v1/pdf/parse-document");
  const { file, ...fields } = posts[0].parts;
  assert.deepEqual(fields, { templateId: "invoice" });
  assert.equal(file.fileName, "eu-invoice.pdf");
  assert.equal(file.type, "application/pdf");
  assert.ok(file.bytes.equals(fs.readFileSync(path.join(fixtures, "eu-invoice.pdf"))), "the PDF is sent unchanged");
  assert.match(posts[0].key, /^n8n-[0-9a-f]{64}$/, "an idempotency key is sent, as for every operation");
});

await check("Read Invoice sends the pages to read, tidied, and leaves the delivery options out", async () => {
  plan = { invoice: "eu-invoice", direct: true };
  await run({ operation: "readInvoice", readInvoiceOptions: { pages: "1 - 2; 4", callbackUrl: "https://example.com/h", returnLink: true } }, [invoiceItem("eu-invoice")]);
  const { file, ...fields } = posts[0].parts;
  assert.deepEqual(fields, { templateId: "invoice", pages: "1-2,4" });
  plan = { invoice: "eu-invoice", direct: true };
  posts.length = 0;
  await run({ operation: "readInvoice", readInvoiceOptions: { sendIdempotencyKey: false } }, [invoiceItem("eu-invoice")]);
  assert.equal(posts[0].key, undefined);
});

for (const name of ["eu-invoice", "india-gst-invoice"]) {
  await check(`Read Invoice follows the job and puts the answer on the item as the API gave it (${name})`, async () => {
    plan.invoice = name;
    const answer = invoiceAnswer(name);
    const [item, ...more] = await run({ operation: "readInvoice" }, [invoiceItem(name)]);
    assert.deepEqual(seen, ["POST /api/v1/pdf/parse-document", "GET /api/v1/jobs/job_1", "GET /api/v1/jobs/job_1", "GET /api/v1/jobs/job_1/result"]);
    assert.equal(more.length, 0, "one item per invoice");
    const { pdfCog, id, ...read } = item.json;
    assert.deepEqual(read, answer, "every key of the answer, unchanged");
    assert.equal(id, 7, "the item keeps its own fields");
    assert.equal(pdfCog.operation, "readInvoice");
    assert.deepEqual(item.pairedItem, { item: 0 });
    assert.equal(item.binary.data.fileName, `${name}.pdf`, "the PDF stays on the item");
    // What a workflow maps: typed fields, line items with standard names, the totals check.
    assert.equal(item.json.fields.invoiceNumber, answer.fields.invoiceNumber);
    assert.match(item.json.fields.invoiceDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(typeof item.json.fields.total.amount, "number");
    assert.match(item.json.fields.total.currency, /^[A-Z]{3}$/);
    assert.equal(item.json.items.length, 4);
    for (const line of item.json.items) {
      assert.deepEqual(Object.keys(line), ["description", "quantity", "unitPrice", "amount"]);
      assert.equal(Math.round(line.quantity * line.unitPrice * 100), Math.round(line.amount * 100));
    }
    assert.equal(item.json.checks.passed, true);
  });
}

await check("Read Invoice answered at once needs no polling, and several invoices give one item each", async () => {
  plan = { invoice: "india-gst-invoice", direct: true };
  const out = await run({ operation: "readInvoice" }, [invoiceItem("india-gst-invoice"), invoiceItem("india-gst-invoice")]);
  assert.deepEqual(seen, ["POST /api/v1/pdf/parse-document", "POST /api/v1/pdf/parse-document"]);
  assert.deepEqual(out.map((item) => item.json.fields.invoiceNumber), ["SOS/26-27/0981", "SOS/26-27/0981"]);
  assert.deepEqual(out.map((item) => item.json.fields.total), [{ amount: 341256, currency: "INR" }, { amount: 341256, currency: "INR" }]);
  assert.deepEqual(out.map((item) => item.pairedItem), [{ item: 0 }, { item: 1 }]);
  assert.notEqual(posts[0].key, posts[1].key, "each item has its own idempotency key");
});

await check("Read Invoice keeps checks.passed as true, false or null: line items that do not add up are false", async () => {
  plan = { invoice: "eu-invoice-mismatch", direct: true };
  const [item] = await run({ operation: "readInvoice" }, [invoiceItem("eu-invoice-mismatch")]);
  assert.equal(item.json.checks.passed, false);
  assert.equal(item.json.checks.itemsMatchSubtotal, false);
  assert.equal(item.json.checks.itemsTotal, 7910);
  assert.equal(item.json.fields.subtotal.amount, 7860);
  assert.equal(item.json.fields.invoiceNumber, "NL-2026-0412", "the fields are still read");
});

await check("Read Invoice on a scan that is no invoice: read by OCR, nothing found is null, and passed is null", async () => {
  plan = { invoice: "scanned", direct: true };
  const [item] = await run({ operation: "readInvoice" }, [invoiceItem("scanned")]);
  assert.equal(item.json.ocr, true);
  assert.strictEqual(item.json.checks.passed, null);
  assert.strictEqual(item.json.fields.invoiceNumber, null);
  assert.strictEqual(item.json.fields.total, null);
  assert.deepEqual(item.json.items, []);
  assert.ok(item.json.warnings.some((warning) => /invoiceNumber/.test(warning)));
});

await check("Read Invoice on an invoice without subtotal: missing amounts are null and the items are checked against the total", async () => {
  plan = { invoice: "sample-invoice", direct: true };
  const [item] = await run({ operation: "readInvoice" }, [invoiceItem("sample-invoice")]);
  assert.strictEqual(item.json.fields.subtotal, null);
  assert.strictEqual(item.json.fields.dueDate, null);
  assert.deepEqual(item.json.fields.total, { amount: 318.5, currency: "USD" });
  assert.strictEqual(item.json.checks.itemsMatchSubtotal, null);
  assert.equal(item.json.checks.itemsMatchTotal, true);
  assert.equal(item.json.checks.passed, true);
});

await check("Read Invoice on more scanned pages than the service reads says what to do, in the node's words", async () => {
  plan = {
    fail: true,
    failWith: {
      error: "12 of these pages have no text layer (a scan). The built-in templates read up to 10 scanned pages: send pages to choose them, or run ocr first and parse the result.",
      code: "no_text_layer",
    },
  };
  await assert.rejects(run({ operation: "readInvoice" }, [invoiceItem("scanned")]), (error) => {
    assert.match(error.message, /no text layer/);
    assert.match(error.description, /Pages.*Additional Options/);
    assert.match(error.description, /OCR operation/);
    assert.doesNotMatch(`${error.message} ${error.description}`, /\/api\//);
    return true;
  });
  plan = {
    fail: true,
    failWith: { error: "12 of these pages have no text layer (a scan).", code: "no_text_layer" },
  };
  seen.length = 0;
  const [kept] = await run({ operation: "readInvoice" }, [invoiceItem("scanned")], { continueOnFail: true });
  assert.match(kept.json.error, /no text layer/);
  assert.equal(kept.json.id, 7);
  assert.ok(kept.binary.data, "Continue On Fail keeps the file for an error branch");
});

await check("Read Invoice without a file on the item stops before any request", async () => {
  const start = before();
  await assert.rejects(run({ operation: "readInvoice", binaryPropertyName: "invoice" }, [{ json: {} }]), /No binary data on property "invoice"/);
  assert.equal(requests(), start);
});

await check("Read Barcodes on an image leaves out the PDF-only pages and resolution", async () => {
  const photo = binaryOf(Buffer.from("ffd8ffe000104a464946", "hex"), "label.jpg", "image/jpeg");
  await run({ operation: "readBarcodes", readBarcodeOptions: { pages: "1", dpi: 150, types: ["ean13"] } }, [{ json: {}, binary: { data: photo } }]);
  const { file, ...fields } = posts[0].parts;
  assert.equal(file.type, "image/jpeg");
  assert.deepEqual(fields, { types: "ean13" });
});

// ---- Idempotency-Key ----

const keyPattern = /^n8n-[0-9a-f]{64}$/;

await check("Every POST carries an Idempotency-Key, GETs do not need one", async () => {
  const runner = createRunner({ apiBase, apiKey: "pdfcog_live_test" });
  await runner.run({ operation: "watermark", watermarkText: "DRAFT" }, [pdfItem()]);
  const calls = runner.log();
  assert.equal(calls.length, 4);
  assert.match(calls[0].headers["Idempotency-Key"], keyPattern);
  for (const call of calls.slice(1)) assert.equal(call.headers["Idempotency-Key"], undefined, `${call.method} ${call.url}`);
});

await check("The key is the same when n8n retries the item in the same execution, and new in a new execution", async () => {
  plan.direct = true;
  const parameters = { operation: "compress" };
  await run(parameters, [pdfItem()], { executionId: "1001" });
  await run(parameters, [pdfItem()], { executionId: "1001" });
  await run(parameters, [pdfItem()], { executionId: "1002" });
  await run(parameters, [pdfItem()], { executionId: "1001", nodeName: "Compress again" });
  const [first, retry, nextExecution, otherNode] = posts.map((post) => post.key);
  assert.match(first, keyPattern);
  assert.equal(retry, first);
  assert.notEqual(nextExecution, first);
  assert.notEqual(otherNode, first);
});

await check("The key differs per item, per operation and per request body (a node in a loop)", async () => {
  plan.direct = true;
  const items = [pdfItem("a.pdf"), pdfItem("b.pdf")];
  await run({ operation: "compress" }, items, { executionId: "2001" });
  await run({ operation: "repair" }, [items[0]], { executionId: "2001" });
  await run({ operation: "compress" }, [{ json: {}, binary: { data: binaryOf(makePdf(4, "Other"), "a.pdf") } }], { executionId: "2001" });
  await run({ operation: "compress", compressionLevel: "strong" }, [items[0]], { executionId: "2001" });
  const keys = posts.map((post) => post.key);
  assert.equal(new Set(keys).size, keys.length, keys.join("\n"));
});

await check("Merge of all incoming items is one request with one key", async () => {
  plan.direct = true;
  const items = [pdfItem("a.pdf"), pdfItem("b.pdf")];
  await run({ operation: "merge" }, items, { executionId: "3001" });
  await run({ operation: "merge" }, items, { executionId: "3001" });
  assert.equal(posts.length, 2);
  assert.match(posts[0].key, keyPattern);
  assert.equal(posts[1].key, posts[0].key);
});

await check("A custom key is sent as it is, and the key can be turned off", async () => {
  plan.direct = true;
  await run({ operation: "compress", options: { idempotencyKey: " order-1042-compress " } }, [pdfItem()]);
  await run({ operation: "compress", options: { sendIdempotencyKey: false } }, [pdfItem()]);
  await run({ operation: "convertHtml", html: "<p>x</p>", renderOptions: { idempotencyKey: "order-1042-html" } }, [{ json: {} }]);
  await run({ operation: "makeBarcode", barcodeText: "x", barcodeOptions: { sendIdempotencyKey: false } }, [{ json: {} }]);
  assert.deepEqual(posts.map((post) => post.key), ["order-1042-compress", undefined, "order-1042-html", undefined]);
});

await check("A custom key with spaces or over 255 characters is refused before any request", async () => {
  const start = before();
  await assert.rejects(run({ operation: "compress", options: { idempotencyKey: "order 1042" } }, [pdfItem()]), /printable characters without spaces/);
  await assert.rejects(run({ operation: "compress", options: { idempotencyKey: "k".repeat(256) } }, [pdfItem()]), /1 to 255/);
  assert.equal(requests(), start);
});

await check("409 idempotency_in_progress: the node waits for Retry-After and asks again with the same key", async () => {
  plan.inProgress = 2;
  plan.direct = true;
  const started = Date.now();
  const [item] = await run({ operation: "compress" }, [pdfItem()]);
  assert.equal(posts.length, 3);
  assert.equal(new Set(posts.map((post) => post.key)).size, 1);
  assert.ok(Date.now() - started >= 1900, "waited Retry-After (1 s) twice");
  assert.ok(isPdf(bytesOf(item)));
});

await check("409 that does not clear stops the item, saying the earlier attempt is still running (takes about 15 s)", async () => {
  plan.inProgress = 99;
  await assert.rejects(run({ operation: "compress" }, [pdfItem()]), (error) => {
    assert.equal(error.httpCode, "409");
    assert.equal(error.message, "An earlier attempt of this request is still running");
    assert.match(error.description, /Run the node again in a minute/);
    return true;
  });
  assert.equal(posts.length, 16, "the first request and 15 more");
});

await check("A busy answer is retried with the same key", async () => {
  plan.refuse = 1;
  plan.refuseCode = "server_busy";
  plan.direct = true;
  await run({ operation: "compress" }, [pdfItem()]);
  assert.equal(posts.length, 2);
  assert.equal(posts[1].key, posts[0].key);
});

await check("422 idempotency_mismatch stops the item with a clear message and is not retried", async () => {
  plan.mismatch = true;
  await assert.rejects(run({ operation: "compress", options: { idempotencyKey: "reused-key" } }, [pdfItem()]), (error) => {
    assert.equal(error.httpCode, "422");
    assert.equal(error.message, "This idempotency key was already used for a different request");
    assert.match(error.description, /Custom Idempotency Key/);
    assert.match(error.description, /unique per request/);
    return true;
  });
  assert.equal(posts.length, 1);
  const out = await run({ operation: "compress", options: { idempotencyKey: "reused-key" } }, [pdfItem()], { continueOnFail: true });
  assert.match(out[0].json.error, /already used for a different request/);
});

await check("A repeat whose job expired gets a new key when the node made it, and an error with a custom key", async () => {
  plan.expired = 1;
  plan.direct = true;
  await run({ operation: "compress" }, [pdfItem()]);
  assert.equal(posts.length, 2);
  assert.match(posts[1].key, keyPattern);
  assert.notEqual(posts[1].key, posts[0].key);
  posts.length = 0;
  plan.expired = 1;
  await assert.rejects(run({ operation: "compress", options: { idempotencyKey: "old-key" } }, [pdfItem()]), (error) => {
    assert.equal(error.httpCode, "410");
    assert.match(error.description, /no longer stored/);
    return true;
  });
  assert.equal(posts.length, 1);
});

await check("An answer replayed from an earlier attempt is marked on the item", async () => {
  plan.replayed = true;
  plan.direct = true;
  const [item] = await run({ operation: "compress" }, [pdfItem()]);
  assert.equal(item.json.pdfCog.replayed, true);
  plan.replayed = false;
  const [fresh] = await run({ operation: "compress" }, [pdfItem()]);
  assert.equal(fresh.json.pdfCog.replayed, undefined);
});

await check("Return a Download Link sends output and expiresIn, and returns the link without a file", async () => {
  plan.directLink = true;
  const [item] = await run(
    { operation: "watermark", watermarkText: "X", watermarkOptions: { returnLink: true, linkExpiresIn: 300 } },
    [pdfItem()],
  );
  const { parts } = posts[0];
  assert.equal(parts.output, "link");
  assert.equal(parts.expiresIn, "300");
  assert.equal(parts.callback, undefined);
  assert.deepEqual(item.json.link, LINK);
  assert.equal(item.json.id, 7);
  assert.equal(item.json.pdfCog.bytes, 1234);
  assert.equal(item.binary?.data?.fileName, "contract.pdf", "the input file stays, no result file is added");
  assert.deepEqual(seen, ["POST /api/v1/pdf/watermark"], "no job polling and no file fetch");
});

await check("A link requested from a job is read from the finished job, and the file is not fetched", async () => {
  plan.jobLink = true;
  const [item] = await run({ operation: "ocr", options: { returnLink: true } }, [pdfItem()]);
  assert.equal(posts[0].parts.output, "link");
  assert.deepEqual(item.json.link, LINK);
  assert.ok(!seen.some((line) => line.endsWith("/result")), seen.join(", "));
});

await check("A Callback URL returns the job at once and does not wait for it", async () => {
  const [item] = await run(
    { operation: "ocr", options: { callbackUrl: " https://example.com/hooks/pdf ", linkExpiresIn: 600 } },
    [pdfItem()],
  );
  assert.equal(posts[0].parts.callback, "https://example.com/hooks/pdf");
  assert.equal(posts[0].parts.expiresIn, "600");
  assert.equal(posts[0].parts.output, undefined);
  assert.equal(item.json.job.jobId, "job_1");
  assert.equal(item.json.pdfCog.jobId, "job_1");
  assert.equal(item.json.pdfCog.status, "queued");
  assert.equal(item.binary?.data?.fileName, "contract.pdf", "the input file stays, no result file is added");
  assert.deepEqual(seen, ["POST /api/v1/pdf/ocr"], "no polling");
});

await check("Delivery options are not sent by operations that answer with data", async () => {
  plan.direct = true;
  await run({ operation: "getInfo", dataOptions: { callbackUrl: "https://example.com/h", returnLink: true } }, [pdfItem()]).catch(() => {});
  assert.equal(posts[0].parts.callback, undefined);
  assert.equal(posts[0].parts.output, undefined);
});

await check("Convert Template sends the template, the data as JSON and the missing-value mode", async () => {
  plan.direct = true;
  await run({ operation: "convertTemplate", template: "<p>{{a}}</p>", templateData: { a: 1 }, templateMissing: "empty" }, [{ json: {} }]);
  const { parts } = posts[0];
  assert.equal(posts[0].path, "/api/v1/pdf/from-template");
  assert.equal(parts.template, "<p>{{a}}</p>");
  assert.equal(parts.data, '{"a":1}');
  assert.equal(parts.missing, "empty");
  assert.equal(parts.templateId, undefined);
  assert.equal(parts.file, undefined, "a template has no input file");
  plan = { direct: true };
  posts.length = 0;
  await run({ operation: "convertTemplate", templateSource: "saved", templateId: "tpl_abc", templateData: "" }, [{ json: {} }]);
  assert.equal(posts[0].parts.templateId, "tpl_abc");
  assert.equal(posts[0].parts.template, undefined);
});

server.close();
console.log(`test-jobs: ${failures ? `${failures} FAILED` : "all passed"}`);
process.exit(failures ? 1 : 0);
