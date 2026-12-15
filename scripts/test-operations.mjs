#!/usr/bin/env node
/**
 * Runs every operation of the built node (dist/) against a Quick PDF Tools API and checks the
 * items it returns. No n8n install is needed: a small stand-in provides the few helpers the node
 * calls, and the HTTP requests are real.
 *
 * Env: QUICKPDF_API_KEY (or QPDF_API_KEY), a key starting with qpdf_live_
 *      QUICKPDF_API_BASE (or QPDF_API_BASE), default https://api.quickpdftools.net
 *
 * The run makes about 35 requests. Point it at a local or staging API, or use a key on a paid
 * tier: the Included tier allows 5 requests an hour.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

const apiKey = (process.env.QUICKPDF_API_KEY || process.env.QPDF_API_KEY || "").trim();
const apiBase = (process.env.QUICKPDF_API_BASE || process.env.QPDF_API_BASE || "https://api.quickpdftools.net")
  .trim()
  .replace(/\/$/, "");

if (!apiKey) {
  console.log("test-operations: SKIP (set QUICKPDF_API_KEY, and QUICKPDF_API_BASE for a local API)");
  process.exit(0);
}

const { QuickPdf } = require(path.join(root, "dist/nodes/QuickPdf/QuickPdf.node.js"));
const node = new QuickPdf();

/** A small valid PDF with `pageCount` pages; page n carries the text "<label> page n". */
function makePdf(pageCount, label = "Sample", { blank = false } = {}) {
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add("");
  const pages = add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids = [];
  for (let n = 1; n <= pageCount; n++) {
    const stream = blank ? "" : `BT /F1 24 Tf 72 720 Td (${label} page ${n}) Tj ET`;
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
      ),
    );
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
  objects[pages - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${pageCount} >>`;

  let out = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const binaryOf = (buffer, fileName, mimeType = "application/pdf") => ({
  data: buffer.toString("base64"),
  fileName,
  mimeType,
});

/**
 * The item shape n8n uses when binary data lives on disk or in S3 (the default on n8n Cloud):
 * `data` names the storage mode and `id` points to the file.
 */
const storedFiles = new Map();
const storedBinaryOf = (buffer, fileName, mimeType = "application/pdf") => {
  const id = `filesystem-v2:workflows/test/executions/1/binary_data/${storedFiles.size + 1}`;
  storedFiles.set(id, buffer);
  return { data: "filesystem-v2", id, fileName, mimeType };
};

let requests = 0;

/** Run the node's execute() with the given parameters and input items, the way n8n would. */
async function run(parameters, items, { key = apiKey, continueOnFail = false } = {}) {
  const context = {
    getInputData: () => items,
    getNode: () => ({ name: "Quick PDF", type: "n8n-nodes-quickpdf.quickPdf", typeVersion: 1, parameters }),
    getCredentials: async () => ({ apiKey: key, apiBase }),
    continueOnFail: () => continueOnFail,
    getNodeParameter(name, _itemIndex, fallback) {
      if (name === "resource") return parameters.resource ?? "document";
      if (name in parameters) return parameters[name];
      if (fallback !== undefined) return fallback;
      // n8n returns the property's default when the user did not set it.
      const property = node.description.properties.find((p) => p.name === name);
      if (property) return property.default;
      throw new Error(`Could not get parameter "${name}"`);
    },
    helpers: {
      async httpRequestWithAuthentication(_credentialType, options) {
        requests += 1;
        const response = await fetch(options.url, {
          method: options.method,
          headers: { Authorization: `Bearer ${key}` },
          body: options.body,
        });
        const body = Buffer.from(await response.arrayBuffer());
        if (!response.ok && !options.ignoreHttpStatusErrors) {
          throw Object.assign(new Error(`Request failed with status code ${response.status}`), {
            httpCode: String(response.status),
          });
        }
        return { statusCode: response.status, headers: Object.fromEntries(response.headers), body };
      },
      prepareBinaryData: async (buffer, fileName, mimeType) => binaryOf(buffer, fileName, mimeType),
      // Like n8n: bytes come from the binary data store when the item only carries a reference.
      async getBinaryDataBuffer(itemIndex, field) {
        const binary = items[itemIndex].binary[field];
        return binary.id ? storedFiles.get(binary.id) : Buffer.from(binary.data, "base64");
      },
    },
  };
  const [out] = await node.execute.call(context);
  return out;
}

const bytesOf = (item, field = "data") => Buffer.from(item.binary[field].data, "base64");
const isPdf = (buffer) => buffer.subarray(0, 5).toString("latin1") === "%PDF-";
const isZip = (buffer) => buffer.subarray(0, 2).toString("latin1") === "PK";
/** Number of files in a ZIP, read from its central directory entries. */
const zipEntries = (buffer) => buffer.toString("latin1").split("PK\u0001\u0002").length - 1;

async function pageCountOf(buffer) {
  const [item] = await run({ operation: "getInfo" }, [{ json: {}, binary: { data: binaryOf(buffer, "check.pdf") } }]);
  return item.json.info.pages;
}

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`  FAIL ${name}\n       ${String(error?.message || error).split("\n").join("\n       ")}`);
  }
}

const five = makePdf(5, "Report");
const two = makePdf(2, "Annex");
const input = (buffer = five, fileName = "report.pdf") => [{ json: { id: 7 }, binary: { data: binaryOf(buffer, fileName) } }];

console.log(`test-operations: ${apiBase}`);

await check("Get Info returns the page count and keeps the incoming JSON and file", async () => {
  const [item] = await run({ operation: "getInfo" }, input());
  assert.equal(item.json.info.pages, 5);
  assert.equal(item.json.info.encrypted, false);
  assert.equal(item.json.id, 7);
  assert.equal(item.json.quickPdf.operation, "getInfo");
  assert.ok(item.binary.data, "input file is passed through");
  assert.deepEqual(item.pairedItem, { item: 0 });
});

await check("Extract Pages keeps the listed pages", async () => {
  const [item] = await run({ operation: "extractPages", pages: "2-3" }, input());
  assert.equal(item.binary.data.fileName, "report-extracted.pdf");
  assert.equal(item.binary.data.mimeType, "application/pdf");
  assert.equal(await pageCountOf(bytesOf(item)), 2);
});

await check("Delete Pages removes the listed pages, spaces in the list are fine", async () => {
  const [item] = await run({ operation: "deletePages", pages: "1, 4-5" }, input());
  assert.equal(item.binary.data.fileName, "report-pages-deleted.pdf");
  assert.equal(await pageCountOf(bytesOf(item)), 2);
});

await check("Rotate returns a PDF with the same pages", async () => {
  const [item] = await run({ operation: "rotate", angle: "90", pages: "1" }, input());
  assert.equal(item.binary.data.fileName, "report-rotated.pdf");
  assert.equal(await pageCountOf(bytesOf(item)), 5);
});

await check("Rotate with defaults turns every page by 90 degrees", async () => {
  const [item] = await run({ operation: "rotate" }, input());
  assert.ok(isPdf(bytesOf(item)));
});

await check("Split without ranges returns a ZIP with one file per page", async () => {
  const [item] = await run({ operation: "split" }, input());
  assert.equal(item.binary.data.fileName, "report-split.zip");
  assert.equal(item.binary.data.mimeType, "application/zip");
  assert.ok(isZip(bytesOf(item)));
  assert.equal(zipEntries(bytesOf(item)), 5);
});

await check("Split with ranges returns one file per range", async () => {
  const [item] = await run({ operation: "split", pages: "1-2,3-5" }, input());
  assert.equal(zipEntries(bytesOf(item)), 2);
});

await check("Merge joins all incoming items into one output item", async () => {
  const items = [
    { json: { n: 1 }, binary: { data: binaryOf(five, "a.pdf") } },
    { json: { n: 2 }, binary: { data: binaryOf(two, "b.pdf") } },
    { json: { n: 3 }, binary: { data: binaryOf(two, "c.pdf") } },
  ];
  const out = await run({ operation: "merge" }, items);
  assert.equal(out.length, 1);
  assert.equal(out[0].binary.data.fileName, "merged.pdf");
  assert.equal(out[0].json.quickPdf.files, 3);
  assert.deepEqual(out[0].pairedItem, [{ item: 0 }, { item: 1 }, { item: 2 }]);
  assert.equal(await pageCountOf(bytesOf(out[0])), 9);
});

await check("Merge joins several binary fields of one item, in the order listed", async () => {
  const items = [{ json: {}, binary: { cover: binaryOf(two, "cover.pdf"), body: binaryOf(five, "body.pdf") } }];
  const out = await run(
    { operation: "merge", mergeSource: "fields", binaryPropertyName: "cover, body", outputBinaryPropertyName: "merged" },
    items,
  );
  assert.equal(out.length, 1);
  assert.equal(await pageCountOf(bytesOf(out[0], "merged")), 7);
  assert.ok(out[0].binary.cover && out[0].binary.body, "input fields are kept");
});

await check("Merge with one incoming item explains what to change", async () => {
  await assert.rejects(run({ operation: "merge" }, input()), /at least two PDFs/);
});

await check("Extract Text returns plain text in json.text", async () => {
  const [item] = await run({ operation: "extractText" }, input());
  assert.match(item.json.text, /Report page 1/);
  assert.match(item.json.text, /Report page 5/);
  assert.equal(item.json.id, 7);
});

await check("Extract Text as JSON returns one entry per page", async () => {
  const [item] = await run({ operation: "extractText", textFormat: "json", pages: "2-3", keepLayout: true }, input());
  assert.equal(item.json.pages.length, 2);
  assert.match(item.json.pages[0].text, /Report page 2/);
  assert.equal(item.json.textFound, true);
});

await check("Render to Image returns a PNG for one page", async () => {
  const [item] = await run({ operation: "renderImage", pages: "2", dpi: 50 }, input());
  assert.equal(item.binary.data.mimeType, "image/png");
  assert.equal(item.binary.data.fileName, "report-page-2.png");
  assert.equal(bytesOf(item).subarray(1, 4).toString("latin1"), "PNG");
});

await check("Render to Image returns a JPG when asked", async () => {
  const [item] = await run({ operation: "renderImage", pages: "1", imageFormat: "jpg", dpi: 50 }, input());
  assert.equal(item.binary.data.mimeType, "image/jpeg");
  assert.equal(item.binary.data.fileName, "report-page-1.jpg");
  assert.equal(bytesOf(item)[0], 0xff);
});

await check("Render to Image returns a ZIP for several pages", async () => {
  const [item] = await run({ operation: "renderImage", dpi: 40 }, input());
  assert.equal(item.binary.data.mimeType, "application/zip");
  assert.equal(item.binary.data.fileName, "report-pages.zip");
  assert.equal(zipEntries(bytesOf(item)), 5);
});

let locked;
await check("Protect encrypts the PDF", async () => {
  const [item] = await run({ operation: "protect", password: "secret123" }, input());
  assert.equal(item.binary.data.fileName, "report-protected.pdf");
  locked = bytesOf(item);
  const [info] = await run({ operation: "getInfo" }, input(locked, "locked.pdf"));
  assert.equal(info.json.info.encrypted, true);
});

await check("Unlock removes the password", async () => {
  assert.ok(locked, "needs the protected file from the previous check");
  const [item] = await run({ operation: "unlock", password: "secret123" }, input(locked, "locked.pdf"));
  assert.equal(item.binary.data.fileName, "locked-unlocked.pdf");
  const [info] = await run({ operation: "getInfo" }, input(bytesOf(item), "unlocked.pdf"));
  assert.equal(info.json.info.encrypted, false);
  assert.equal(info.json.info.pages, 5);
});

await check("Repair returns a readable PDF", async () => {
  const text = five.toString("latin1");
  const damaged = Buffer.from(text.slice(0, text.lastIndexOf("startxref")), "latin1");
  const [item] = await run({ operation: "repair" }, input(damaged, "damaged.pdf"));
  assert.equal(item.binary.data.fileName, "damaged-repaired.pdf");
  assert.equal(await pageCountOf(bytesOf(item)), 5);
});

await check("Several items are processed one by one and stay paired", async () => {
  const items = [...input(five, "a.pdf"), ...input(two, "b.pdf")];
  const out = await run({ operation: "getInfo" }, items);
  assert.deepEqual(out.map((item) => item.json.info.pages), [5, 2]);
  assert.deepEqual(out.map((item) => item.pairedItem), [{ item: 0 }, { item: 1 }]);
});

await check("Files that n8n keeps on disk or in S3 are read through n8n, single file", async () => {
  const [item] = await run({ operation: "getInfo" }, [{ json: {}, binary: { data: storedBinaryOf(five, "stored.pdf") } }]);
  assert.equal(item.json.info.pages, 5);
});

await check("Files that n8n keeps on disk or in S3 are read through n8n, merge", async () => {
  const items = [
    { json: {}, binary: { data: storedBinaryOf(five, "a.pdf") } },
    { json: {}, binary: { data: storedBinaryOf(two, "b.pdf") } },
  ];
  const [merged] = await run({ operation: "merge" }, items);
  assert.equal(await pageCountOf(bytesOf(merged)), 7);
});

await check("Split can return one item per part", async () => {
  const out = await run({ operation: "split", pages: "1-2,3-5", filesOutput: "items" }, input());
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((item) => item.binary.data.fileName), ["report-part-001-p1-2.pdf", "report-part-002-p3-5.pdf"]);
  assert.deepEqual(out.map((item) => item.json.quickPdf.index), [1, 2]);
  assert.equal(out[0].json.quickPdf.count, 2);
  assert.equal(out[0].json.id, 7);
  assert.deepEqual(out.map((item) => item.pairedItem), [{ item: 0 }, { item: 0 }]);
  assert.equal(await pageCountOf(bytesOf(out[0])), 2);
  assert.equal(await pageCountOf(bytesOf(out[1])), 3);
});

await check("Render to Image can return one item per page", async () => {
  const out = await run({ operation: "renderImage", pages: "2-4", dpi: 40, filesOutput: "items", outputBinaryPropertyName: "image" }, input());
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((item) => item.binary.image.fileName), ["report-page-002.png", "report-page-003.png", "report-page-004.png"]);
  for (const item of out) {
    assert.equal(item.binary.image.mimeType, "image/png");
    assert.equal(bytesOf(item, "image").subarray(1, 4).toString("latin1"), "PNG");
    assert.ok(item.binary.data, "the input PDF stays on each item");
  }
});

await check("One item per file with a single page still gives one item", async () => {
  const out = await run({ operation: "renderImage", pages: "3", dpi: 40, filesOutput: "items" }, input());
  assert.equal(out.length, 1);
  assert.equal(out[0].binary.data.fileName, "report-page-3.png");
  assert.equal(out[0].json.quickPdf.count, 1);
});

await check("Merge takes every PDF field that matches a pattern, in natural order", async () => {
  const binary = {};
  for (const n of [10, 2, 1]) binary[`attachment_${n}`] = binaryOf(makePdf(1, `Doc${n}`), `doc-${n}.pdf`);
  binary.attachment_3 = binaryOf(Buffer.from("not a pdf"), "photo.jpg", "image/jpeg");
  binary.other = binaryOf(two, "other.pdf");
  const [item] = await run({ operation: "merge", mergeSource: "fields", binaryPropertyName: "attachment_*" }, [{ json: {}, binary }]);
  assert.equal(item.json.quickPdf.files, 3);
  const [text] = await run({ operation: "extractText" }, [{ json: {}, binary: { data: item.binary.data } }]);
  assert.match(text.json.text, /Doc1 page 1[\s\S]*Doc2 page 1[\s\S]*Doc10 page 1/);
});

await check("A pattern that matches fewer than two PDFs lists the fields the item has", async () => {
  await assert.rejects(
    run({ operation: "merge", mergeSource: "fields", binaryPropertyName: "attachment_*" }, [{ json: {}, binary: { data: binaryOf(five, "a.pdf") } }]),
    (error) => {
      assert.match(error.message, /at least two PDFs/);
      assert.match(error.description, /Binary fields on this item: data/);
      return true;
    },
  );
});

await check("Page lists typed with spaces, new lines or pasted dashes mean what they say", async () => {
  for (const [typed, expected] of [["1 2", 2], ["1\n2\n3", 3], ["1 \u2013 3", 3], ["1; 4 ,5,", 3], ["\uff11-\uff12", 2]]) {
    const [item] = await run({ operation: "extractPages", pages: typed }, input());
    assert.equal(await pageCountOf(bytesOf(item)), expected, JSON.stringify(typed));
  }
  const [all] = await run({ operation: "rotate", pages: "all" }, input());
  assert.equal(await pageCountOf(bytesOf(all)), 5);
});

await check("Extract Text says when a PDF has no text", async () => {
  const [withText] = await run({ operation: "extractText" }, input());
  assert.equal(withText.json.textFound, true);
  const [blank] = await run({ operation: "extractText" }, input(makePdf(2, "", { blank: true }), "scan.pdf"));
  assert.equal(blank.json.textFound, false);
  assert.equal(blank.json.text.trim(), "");
});

await check("A locked PDF points to the Unlock operation, not to an API path", async () => {
  const [locked] = await run({ operation: "protect", password: "secret123" }, input());
  await assert.rejects(run({ operation: "extractText" }, [{ json: {}, binary: { data: locked.binary.data } }]), (error) => {
    assert.equal(error.message, "This PDF is password protected.");
    assert.match(error.description, /Unlock operation/);
    assert.doesNotMatch(`${error.message} ${error.description}`, /\/api\//);
    return true;
  });
});

await check("Angle and resolution outside their range are refused before any request", async () => {
  const before = requests;
  await assert.rejects(run({ operation: "rotate", angle: "45" }, input()), /Angle must be 90, 180 or 270/);
  await assert.rejects(run({ operation: "renderImage", dpi: 500 }, input()), /Resolution \(DPI\) must be a number from 30 to 200/);
  assert.equal(requests, before);
  const [item] = await run({ operation: "rotate", angle: -90 }, input());
  assert.ok(isPdf(bytesOf(item)));
});

await check("Binary Property with a stray space and an empty Output Binary Property still work", async () => {
  const [item] = await run({ operation: "rotate", binaryPropertyName: " data ", outputBinaryPropertyName: "" }, input());
  assert.equal(item.binary.data.fileName, "report-rotated.pdf");
});

await check("A bad page list fails with the API's own message", async () => {
  await assert.rejects(run({ operation: "extractPages", pages: "abc" }, input()), (error) => {
    assert.equal(error.httpCode, "400");
    assert.doesNotMatch(error.message, /Quick PDF API error/);
    return true;
  });
});

await check("An empty page list is refused before any request", async () => {
  const before = requests;
  await assert.rejects(run({ operation: "deletePages", pages: " " }, input()), /Pages is required/);
  assert.equal(requests, before);
});

await check("A missing input file names the binary property", async () => {
  await assert.rejects(run({ operation: "getInfo", binaryPropertyName: "file" }, input()), /No binary data on property "file"/);
});

await check("A file that is not a PDF fails with the API's message", async () => {
  await assert.rejects(run({ operation: "getInfo" }, input(Buffer.from("hello, not a pdf"), "note.pdf")), (error) => {
    assert.equal(error.httpCode, "400");
    return true;
  });
});

await check("A wrong API key fails with a hint about the credential", async () => {
  await assert.rejects(run({ operation: "getInfo" }, input(), { key: "qpdf_live_wrong" }), (error) => {
    assert.equal(error.httpCode, "401");
    assert.match(error.description, /credential/);
    return true;
  });
});

await check("Continue On Fail returns the error on the item instead of stopping", async () => {
  const items = [...input(Buffer.from("not a pdf"), "bad.pdf"), ...input(two, "good.pdf")];
  const out = await run({ operation: "getInfo" }, items, { continueOnFail: true });
  assert.equal(out.length, 2);
  assert.ok(out[0].json.error);
  assert.equal(out[0].json.id, 7, "the failed item keeps its JSON");
  assert.equal(out[0].binary.data.fileName, "bad.pdf", "the failed item keeps its file");
  assert.equal(out[1].json.info.pages, 2);
});

console.log(`test-operations: ${requests} requests, ${failures ? `${failures} FAILED` : "all passed"}`);
process.exit(failures ? 1 : 0);
