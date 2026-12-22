#!/usr/bin/env node
/**
 * Runs every operation of the built node (dist/) against a PDFCog API and checks the
 * items it returns. No n8n install is needed: a small stand-in provides the few helpers the node
 * calls, and the HTTP requests are real.
 *
 * Env: PDFCOG_API_KEY , a key starting with pdfcog_live_
 *      PDFCOG_API_BASE , default https://api.pdfcog.com
 *
 * The run makes about 230 requests, and the conversions (HTML, URL, Markdown, Office, OCR, compress,
 * watermark, page numbers, fill form, read barcodes) need the API's worker. Set PDFCOG_TEST_URL to a public page to also run Convert URL to PDF.
 * Point it at a local or staging API, or use a key on a paid tier: the Included tier allows
 * 5 requests an hour.
 *
 * node scripts/test-operations.mjs invoice   runs only the checks whose name contains "invoice".
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import { bytesOf, binaryOf, createRunner, isPdf, makePdf, storedBinaryOf } from "./harness.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const apiKey = (process.env.PDFCOG_API_KEY || "").trim();
const apiBase = (process.env.PDFCOG_API_BASE || "https://api.pdfcog.com")
  .trim()
  .replace(/\/$/, "");

if (!apiKey) {
  console.log("test-operations: SKIP (set PDFCOG_API_KEY, and PDFCOG_API_BASE for a local API)");
  process.exit(0);
}

const { run, requests, log } = createRunner({ apiBase, apiKey });

const isZip = (buffer) => buffer.subarray(0, 2).toString("latin1") === "PK";
/** Number of files in a ZIP, read from its central directory entries. */
const zipEntries = (buffer) => buffer.toString("latin1").split("PK\u0001\u0002").length - 1;

async function pageCountOf(buffer) {
  const [item] = await run({ operation: "getInfo" }, [{ json: {}, binary: { data: binaryOf(buffer, "check.pdf") } }]);
  return item.json.info.pages;
}

/** Optional first argument: run only the checks whose name contains it. */
const only = (process.argv[2] || "").toLowerCase();

let failures = 0;
async function check(name, fn) {
  if (only && !name.toLowerCase().includes(only)) return;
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
  assert.equal(item.json.pdfCog.operation, "getInfo");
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
  assert.equal(out[0].json.pdfCog.files, 3);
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
  assert.deepEqual(out.map((item) => item.json.pdfCog.index), [1, 2]);
  assert.equal(out[0].json.pdfCog.count, 2);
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
  assert.equal(out[0].json.pdfCog.count, 1);
});

await check("Merge takes every PDF field that matches a pattern, in natural order", async () => {
  const binary = {};
  for (const n of [10, 2, 1]) binary[`attachment_${n}`] = binaryOf(makePdf(1, `Doc${n}`), `doc-${n}.pdf`);
  binary.attachment_3 = binaryOf(Buffer.from("not a pdf"), "photo.jpg", "image/jpeg");
  binary.other = binaryOf(two, "other.pdf");
  const [item] = await run({ operation: "merge", mergeSource: "fields", binaryPropertyName: "attachment_*" }, [{ json: {}, binary }]);
  assert.equal(item.json.pdfCog.files, 3);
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
  const before = requests();
  await assert.rejects(run({ operation: "rotate", angle: "45" }, input()), /Angle must be 90, 180 or 270/);
  await assert.rejects(run({ operation: "renderImage", dpi: 500 }, input()), /Resolution \(DPI\) must be a number from 30 to 200/);
  assert.equal(requests(), before);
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
    assert.doesNotMatch(error.message, /PDFCog API error/);
    return true;
  });
});

await check("An empty page list is refused before any request", async () => {
  const before = requests();
  await assert.rejects(run({ operation: "deletePages", pages: " " }, input()), /Pages is required/);
  assert.equal(requests(), before);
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
  await assert.rejects(run({ operation: "getInfo" }, input(), { key: "pdfcog_live_wrong" }), (error) => {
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

// ---- Conversions: these run as jobs on the service, and the node waits for the file. ----

const fixture = (name) => fs.readFileSync(path.join(root, "fixtures", name));

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A PNG of a soft gradient with fine grain, which is how a phone photo of a page looks to a compressor. */
function makePhotoPng(width, height) {
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  let seed = 12345;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const grain = (seed >> 16) % 24;
      const at = y * row + 1 + x * 3;
      raw[at] = Math.min(255, 150 + Math.round(60 * Math.sin(x / 90)) + grain);
      raw[at + 1] = Math.min(255, 140 + Math.round(50 * Math.cos(y / 70)) + grain);
      raw[at + 2] = Math.min(255, 120 + Math.round(40 * Math.sin((x + y) / 110)) + grain);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const textOf = async (buffer) => {
  const [item] = await run({ operation: "extractText" }, [{ json: {}, binary: { data: binaryOf(buffer, "check.pdf") } }]);
  return item.json.text;
};

await check("Convert HTML to PDF prints the HTML and keeps the incoming JSON", async () => {
  const html = "<h1>Invoice 1042</h1><p>Total due: 318.50</p>";
  const [item] = await run({ operation: "convertHtml", html, outputFileName: "invoice-1042" }, [{ json: { id: 7 } }]);
  assert.equal(item.binary.data.fileName, "invoice-1042.pdf");
  assert.equal(item.binary.data.mimeType, "application/pdf");
  assert.equal(item.json.id, 7);
  assert.equal(item.json.pdfCog.operation, "convertHtml");
  assert.deepEqual(item.pairedItem, { item: 0 });
  assert.match(await textOf(bytesOf(item)), /Invoice 1042[\s\S]*318\.50/);
});

await check("Convert HTML to PDF follows paper size, orientation and the extra options", async () => {
  const html = "<p>Wide page</p>";
  const [item] = await run(
    {
      operation: "convertHtml",
      html,
      paperSize: "letter",
      orientation: "landscape",
      margin: "0.5in",
      printBackground: false,
      renderOptions: { footer: '<span class="pageNumber"></span>', scale: 0.9, waitFor: 50, mediaType: "screen" },
      outputBinaryPropertyName: "pdf",
    },
    [{ json: {} }],
  );
  assert.equal(item.binary.pdf.fileName, "document.pdf");
  const [info] = await run({ operation: "getInfo", binaryPropertyName: "pdf" }, [{ json: {}, binary: { pdf: item.binary.pdf } }]);
  assert.equal(info.json.info.pages, 1);
  const size = info.json.info.pageSizes[0];
  assert.deepEqual([Math.round(size.width), Math.round(size.height)], [792, 612], "Letter, on its side");
});

await check("Convert HTML to PDF makes one PDF per incoming item", async () => {
  const items = [{ json: { n: 1 } }, { json: { n: 2 } }];
  const calls = items.map((_, index) => `<p>Letter number ${index + 1}</p>`);
  // An expression would give each item its own HTML; the stand-in has no expressions, so run them one by one.
  const out = [];
  for (const [index, html] of calls.entries()) out.push(...(await run({ operation: "convertHtml", html }, [items[index]])));
  assert.equal(out.length, 2);
  assert.match(await textOf(bytesOf(out[1])), /Letter number 2/);
});

await check("Convert HTML to PDF without HTML is refused before any request", async () => {
  const before = requests();
  await assert.rejects(run({ operation: "convertHtml", html: "  " }, [{ json: {} }]), /HTML is required/);
  await assert.rejects(run({ operation: "convertUrl", url: "" }, [{ json: {} }]), /URL is required/);
  await assert.rejects(run({ operation: "convertMarkdown", markdown: "" }, [{ json: {} }]), /Markdown is required/);
  assert.equal(requests(), before);
});

await check("Convert Markdown to PDF renders headings and tables", async () => {
  const markdown = "# Weekly report\n\n| Item | Count |\n| --- | --- |\n| Orders | 42 |\n";
  const [item] = await run({ operation: "convertMarkdown", markdown, outputFileName: "weekly.pdf" }, [{ json: {} }]);
  assert.equal(item.binary.data.fileName, "weekly.pdf");
  const text = await textOf(bytesOf(item));
  assert.match(text, /Weekly report/);
  assert.match(text, /Orders\s+42/);
  assert.doesNotMatch(text, /\| ---/, "the table is drawn, not printed as source");
});

await check("Convert URL to PDF refuses a private address with a clear message", async () => {
  await assert.rejects(run({ operation: "convertUrl", url: "http://127.0.0.1:8080/admin" }, [{ json: {} }]), (error) => {
    assert.equal(error.httpCode, "400");
    assert.doesNotMatch(`${error.message} ${error.description}`, /\/api\//);
    return true;
  });
});

const publicUrl = (process.env.PDFCOG_TEST_URL || "").trim();
if (publicUrl) {
  await check(`Convert URL to PDF prints ${publicUrl}`, async () => {
    const [item] = await run({ operation: "convertUrl", url: publicUrl, outputFileName: "page" }, [{ json: {} }]);
    assert.equal(item.binary.data.fileName, "page.pdf");
    assert.ok(isPdf(bytesOf(item)));
  });
} else {
  console.log("  skip Convert URL to PDF on a public page (set PDFCOG_TEST_URL)");
}

await check("Convert Office File to PDF turns a Word file into a PDF named after it", async () => {
  const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const [item] = await run({ operation: "convertOffice" }, [{ json: { id: 7 }, binary: { data: binaryOf(fixture("sample.docx"), "Offer letter.docx", docx) } }]);
  assert.equal(item.binary.data.fileName, "Offer letter.pdf");
  assert.equal(item.binary.data.mimeType, "application/pdf");
  assert.equal(item.json.id, 7);
  assert.ok((await pageCountOf(bytesOf(item))) >= 1);
});

await check("Convert Office File to PDF works when the file has no name, going by its type", async () => {
  const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const unnamed = { data: fixture("sample.docx").toString("base64"), mimeType: docx };
  const [item] = await run({ operation: "convertOffice" }, [{ json: {}, binary: { data: unnamed } }]);
  assert.equal(item.binary.data.fileName, "document.pdf");
  assert.ok(isPdf(bytesOf(item)));
  const noExtension = binaryOf(fixture("sample.docx"), "Offer letter", docx);
  const [second] = await run({ operation: "convertOffice" }, [{ json: {}, binary: { data: noExtension } }]);
  assert.equal(second.binary.data.fileName, "Offer letter.pdf");
});

await check("Convert Office File to PDF says which files it takes when given something else", async () => {
  await assert.rejects(run({ operation: "convertOffice" }, input(Buffer.from("plain text, not a document"), "notes.txt")), (error) => {
    assert.equal(error.httpCode, "400");
    assert.match(error.description, /docx, doc, xlsx/);
    return true;
  });
});

await check("Convert Image to PDF puts one image on one page", async () => {
  const [item] = await run({ operation: "convertImage" }, [{ json: { id: 7 }, binary: { data: binaryOf(fixture("sample.jpg"), "receipt.jpg", "image/jpeg") } }]);
  assert.equal(item.binary.data.fileName, "receipt.pdf");
  assert.equal(item.json.pdfCog.files, 1);
  assert.equal(item.json.id, 7);
  assert.equal(await pageCountOf(bytesOf(item)), 1);
});

await check("Convert Image to PDF joins several fields of one item, one page each", async () => {
  const binary = {
    scan_2: binaryOf(fixture("sample.jpg"), "b.jpg", "image/jpeg"),
    scan_1: binaryOf(makePhotoPng(120, 160), "a.png", "image/png"),
  };
  const [item] = await run(
    { operation: "convertImage", binaryPropertyName: "scan_*", imagePageSize: "a4", imageMargin: 36, outputBinaryPropertyName: "pdf" },
    [{ json: {}, binary }],
  );
  assert.equal(item.binary.pdf.fileName, "a.pdf", "named after the first image in natural order");
  assert.equal(item.json.pdfCog.files, 2);
  assert.equal(await pageCountOf(bytesOf(item, "pdf")), 2);
  assert.ok(item.binary.scan_1 && item.binary.scan_2, "input fields are kept");
});

await check("Convert Image to PDF can join all incoming items into one PDF", async () => {
  const items = [1, 2, 3].map((n) => ({ json: { n }, binary: { data: binaryOf(fixture("sample.jpg"), `page-${n}.jpg`, "image/jpeg") } }));
  const out = await run({ operation: "convertImage", imageSource: "allItems" }, items);
  assert.equal(out.length, 1);
  assert.equal(out[0].binary.data.fileName, "images.pdf");
  assert.deepEqual(out[0].pairedItem, [{ item: 0 }, { item: 1 }, { item: 2 }]);
  assert.equal(await pageCountOf(bytesOf(out[0])), 3);
});

await check("Convert Image to PDF checks the margin before any request", async () => {
  const before = requests();
  const item = [{ json: {}, binary: { data: binaryOf(fixture("sample.jpg"), "a.jpg", "image/jpeg") } }];
  await assert.rejects(run({ operation: "convertImage", imageMargin: 500 }, item), /Margin \(Points\) must be a number from 0 to 144/);
  await assert.rejects(run({ operation: "convertImage", binaryPropertyName: "missing" }, item), /No binary data on property "missing"/);
  await assert.rejects(run({ operation: "convertImage", binaryPropertyName: "scan_*" }, item), (error) => {
    assert.match(error.message, /needs at least one image/);
    assert.match(error.description, /Binary fields on this item: data/);
    return true;
  });
  assert.equal(requests(), before);
});

let photoPdf;
await check("Compress makes a PDF of a photo much smaller and reports the saving", async () => {
  const [made] = await run({ operation: "convertImage" }, [{ json: {}, binary: { data: binaryOf(makePhotoPng(900, 1200), "photo.png", "image/png") } }]);
  photoPdf = bytesOf(made);
  const [item] = await run({ operation: "compress" }, [{ json: { id: 7 }, binary: { data: binaryOf(photoPdf, "photo.pdf") } }]);
  const out = bytesOf(item);
  assert.equal(item.binary.data.fileName, "photo-compressed.pdf");
  assert.equal(item.json.id, 7);
  assert.equal(item.json.pdfCog.originalBytes, photoPdf.length);
  assert.equal(item.json.pdfCog.bytes, out.length);
  assert.ok(item.json.pdfCog.savedPercent >= 30, `saved ${item.json.pdfCog.savedPercent}%`);
  assert.ok(out.length < photoPdf.length * 0.7);
  assert.equal(await pageCountOf(out), 1);
});

await check("Compress on Strong with greyscale is smaller than Balanced, and Light never changes an image", async () => {
  assert.ok(photoPdf, "needs the photo PDF from the previous check");
  const source = () => [{ json: {}, binary: { data: binaryOf(photoPdf, "photo.pdf") } }];
  const [balanced] = await run({ operation: "compress", compressionLevel: "balanced" }, source());
  const [strong] = await run({ operation: "compress", compressionLevel: "strong", grayscale: true }, source());
  const [light] = await run({ operation: "compress", compressionLevel: "light", grayscale: true }, source());
  assert.ok(bytesOf(strong).length < bytesOf(balanced).length);
  assert.ok(bytesOf(light).length > bytesOf(balanced).length, "light keeps the image as it is");
  assert.ok(bytesOf(light).length <= photoPdf.length, "the result is never larger than the input");
});

await check("Compress keeps the text of a text PDF", async () => {
  const [item] = await run({ operation: "compress" }, input());
  assert.ok(bytesOf(item).length <= five.length);
  assert.match(await textOf(bytesOf(item)), /Report page 5/);
});

await check("OCR makes a scanned PDF searchable", async () => {
  const scan = fixture("scanned.pdf");
  assert.equal((await textOf(scan)).trim(), "", "the fixture has no text of its own");
  const [item] = await run({ operation: "ocr" }, [{ json: { id: 7 }, binary: { data: binaryOf(scan, "scan.pdf") } }]);
  assert.equal(item.binary.data.fileName, "scan-ocr.pdf");
  assert.equal(item.json.id, 7);
  assert.match(await textOf(bytesOf(item)), /\w{3,}/);
});

await check("A conversion that fails on one item does not stop the others with Continue On Fail", async () => {
  const items = [
    { json: { n: 1 }, binary: { data: binaryOf(Buffer.from("not a pdf"), "bad.pdf") } },
    { json: { n: 2 }, binary: { data: binaryOf(two, "good.pdf") } },
  ];
  const out = await run({ operation: "compress" }, items, { continueOnFail: true });
  assert.equal(out.length, 2);
  assert.ok(out[0].json.error);
  assert.ok(isPdf(bytesOf(out[1])));
});

// ---- 0.4.0: watermark, page numbers, forms and barcodes. Watermark, page numbers, Fill Form and
// Read Barcodes run as jobs; with API_V1_JOB_WAIT_MS=1 on the API every one of them answers 202. ----

await check("Add Watermark puts the text on every page as real text", async () => {
  // Level text, so text extraction reads it as one word (turned text comes out letter by letter).
  const [item] = await run(
    { operation: "watermark", watermarkText: "CONFIDENTIAL", watermarkOptions: { opacity: 0.2, position: "center", rotation: 0, color: "#cc0000" } },
    input(),
  );
  assert.equal(item.binary.data.fileName, "report-watermarked.pdf");
  assert.equal(item.json.id, 7);
  const out = bytesOf(item);
  assert.equal(await pageCountOf(out), 5);
  const text = await textOf(out);
  assert.equal(text.split("CONFIDENTIAL").length - 1, 5, "once per page");
  assert.match(text, /Report page 5/, "the page content stays");
});

await check("Add Watermark on listed pages, tiled and under the content", async () => {
  const [item] = await run(
    { operation: "watermark", watermarkText: "DRAFT", watermarkOptions: { pages: "2, 4", position: "tile", layer: "under", rotation: 0, fontSize: 24 } },
    input(),
  );
  const [, page2, page3] = await Promise.all([1, 2, 3].map(async (page) => {
    const [one] = await run({ operation: "extractText", pages: String(page) }, [{ json: {}, binary: { data: item.binary.data } }]);
    return one.json.text;
  }));
  assert.match(page2, /DRAFT/);
  assert.doesNotMatch(page3, /DRAFT/);
});

await check("Add Watermark with an image from a second binary field", async () => {
  const logo = makePhotoPng(120, 60);
  const items = [{ json: {}, binary: { data: binaryOf(five, "contract.pdf"), logo: binaryOf(logo, "logo.png", "image/png") } }];
  const [item] = await run(
    { operation: "watermark", watermarkSource: "image", watermarkImageProperty: "logo", watermarkOptions: { scale: 0.25, position: "bottom-right", opacity: 0.5 } },
    items,
  );
  const out = bytesOf(item);
  assert.equal(item.binary.data.fileName, "contract-watermarked.pdf");
  assert.equal(await pageCountOf(out), 5);
  assert.ok(out.length > five.length + 1000, "the image is in the file");
  assert.ok(item.binary.logo, "the image stays on the item");
});

await check("Add Watermark with text the standard fonts cannot draw explains why", async () => {
  await assert.rejects(run({ operation: "watermark", watermarkText: "机密" }, input()), (error) => {
    assert.equal(error.httpCode, "400");
    assert.match(error.description, /Latin script/);
    return true;
  });
});

await check("Add Page Numbers writes the format with {n} and {total}", async () => {
  const [item] = await run({ operation: "addPageNumbers", pageNumberFormat: "Page {n} of {total}", pageNumberPosition: "top-right" }, input());
  assert.equal(item.binary.data.fileName, "report-numbered.pdf");
  const text = await textOf(bytesOf(item));
  for (let n = 1; n <= 5; n++) assert.match(text, new RegExp(`Page ${n} of 5`));
});

await check("Add Page Numbers from a start number on the listed pages only", async () => {
  const [item] = await run(
    { operation: "addPageNumbers", pageNumberFormat: "- {n} -", pageNumberOptions: { start: 10, pages: "2-5", fontSize: 12, margin: 20, color: "#333333" } },
    input(),
  );
  const text = await textOf(bytesOf(item));
  assert.match(text, /- 10 -/);
  assert.match(text, /- 13 -/);
  assert.doesNotMatch(text, /- 14 -/);
});

const formPdf = fixture("form.pdf");
const formInput = (buffer = formPdf) => [{ json: { applicant: "Jane Doe" }, binary: { data: binaryOf(buffer, "application.pdf") } }];
const fieldsOf = async (buffer) => {
  const [item] = await run({ operation: "getFormFields" }, formInput(buffer));
  return Object.fromEntries(item.json.fields.map((field) => [field.name, field]));
};

let formOptions;
await check("Get Form Fields lists the fields of a form in one item", async () => {
  const [item] = await run({ operation: "getFormFields" }, formInput());
  assert.deepEqual(item.json.fields.map((field) => field.name), ["Applicant name", "Agree to terms", "Department", "Plan"]);
  assert.equal(item.json.count, 4);
  assert.equal(item.json.applicant, "Jane Doe", "the incoming JSON stays");
  assert.ok(item.binary.data, "the form stays on the item");
  formOptions = Object.fromEntries(item.json.fields.map((field) => [field.name, field]));
});

await check("Get Form Fields can split into one item per field", async () => {
  const out = await run({ operation: "getFormFields", splitIntoItems: true }, formInput());
  assert.equal(out.length, 4);
  assert.deepEqual(out.map((item) => item.json.type), [formOptions?.["Applicant name"].type, "checkbox", formOptions?.Department.type, formOptions?.Plan.type]);
  assert.deepEqual(out.map((item) => item.pairedItem), [{ item: 0 }, { item: 0 }, { item: 0 }, { item: 0 }]);
  const [none] = await run({ operation: "getFormFields" }, input());
  assert.equal(none.json.count, 0, "a PDF without a form has an empty list");
  assert.deepEqual(await run({ operation: "getFormFields", splitIntoItems: true }, input()), []);
});

let filledForm;
await check("Fill Form from the field list, then Get Form Fields shows the values", async () => {
  assert.ok(formOptions, "needs the fields from the previous check");
  const department = formOptions.Department.options.at(-1);
  const plan = formOptions.Plan.options.at(-1);
  const formValues = {
    field: [
      { name: "Applicant name", type: "text", value: "Jane Doe" },
      { name: "Agree to terms", type: "checkbox", checked: true },
      { name: "Department", type: "text", value: department },
      { name: "Plan", type: "text", value: plan },
    ],
  };
  const [item] = await run({ operation: "fillForm", formValues }, formInput());
  assert.equal(item.binary.data.fileName, "application-filled.pdf");
  filledForm = bytesOf(item);
  const fields = await fieldsOf(filledForm);
  assert.equal(fields["Applicant name"].value, "Jane Doe");
  assert.equal(fields["Agree to terms"].value, true);
  assert.equal(fields.Department.value, department);
  assert.equal(fields.Plan.value, plan);
});

await check("Fill Form from JSON with a checkbox set to false, flattened: the values are page text and the form is gone", async () => {
  assert.ok(filledForm, "needs the filled form from the previous check");
  const [unchecked] = await run(
    { operation: "fillForm", formValuesSource: "json", formValuesJson: { "Agree to terms": false, "Applicant name": "Ann Example" } },
    formInput(filledForm),
  );
  const fields = await fieldsOf(bytesOf(unchecked));
  assert.equal(fields["Agree to terms"].value, false);
  assert.equal(fields["Applicant name"].value, "Ann Example");
  const [flat] = await run(
    { operation: "fillForm", formValuesSource: "json", formValuesJson: JSON.stringify({ "Applicant name": "Flat Person" }), flatten: true },
    formInput(),
  );
  const [listed] = await run({ operation: "getFormFields" }, formInput(bytesOf(flat)));
  assert.equal(listed.json.count, 0);
  assert.match(await textOf(bytesOf(flat)), /Flat Person/);
});

await check("Fill Form with a misspelt name suggests the real one, and Strict off skips it", async () => {
  await assert.rejects(run({ operation: "fillForm", formValues: { field: [{ name: "Applicant nmae", type: "text", value: "x" }] } }, formInput()), (error) => {
    assert.equal(error.httpCode, "400");
    assert.match(error.message, /did you mean "Applicant name"\?/);
    assert.match(error.description, /Get Form Fields/);
    assert.doesNotMatch(`${error.message} ${error.description}`, /\/api\/|strict=false/);
    return true;
  });
  const [item] = await run(
    {
      operation: "fillForm",
      formValues: { field: [{ name: "Applicant nmae", type: "text", value: "x" }, { name: "Applicant name", type: "text", value: "Kept" }] },
      fillFormOptions: { strict: false },
    },
    formInput(),
  );
  assert.equal((await fieldsOf(bytesOf(item)))["Applicant name"].value, "Kept");
});

await check("Fill Form on a PDF without a form says so", async () => {
  await assert.rejects(run({ operation: "fillForm", formValues: { field: [{ name: "a", type: "text", value: "b" }] } }, input()), (error) => {
    assert.equal(error.httpCode, "400");
    assert.match(error.message, /no form fields/i);
    return true;
  });
});

const isPng = (buffer) => buffer.subarray(1, 4).toString("latin1") === "PNG";

let qrPng;
await check("Make Barcode makes a QR code as PNG without any input file", async () => {
  const [item] = await run({ operation: "makeBarcode", barcodeText: "https://example.com/invoice/1042" }, [{ json: { invoice: 1042 } }]);
  assert.equal(item.binary.data.fileName, "barcode.png");
  assert.equal(item.binary.data.mimeType, "image/png");
  assert.equal(item.json.invoice, 1042);
  qrPng = bytesOf(item);
  assert.ok(isPng(qrPng));
});

await check("Make Barcode as SVG and PDF, an EAN-13 gets its check digit", async () => {
  const [svgItem] = await run(
    { operation: "makeBarcode", barcodeText: "400638133393", barcodeType: "ean13", barcodeFormat: "svg", barcodeOptions: { includeText: true, height: 15, fileName: "product" } },
    [{ json: {} }],
  );
  assert.equal(svgItem.binary.data.fileName, "product.svg");
  assert.equal(svgItem.binary.data.mimeType, "image/svg+xml");
  assert.match(bytesOf(svgItem).toString("utf8"), /<svg/);
  const [pdfItem] = await run(
    { operation: "makeBarcode", barcodeText: "ABC-123", barcodeType: "code128", barcodeFormat: "pdf", outputBinaryPropertyName: "code", barcodeOptions: { scale: 2, color: "#003366", transparent: true } },
    [{ json: {} }],
  );
  assert.equal(pdfItem.binary.code.mimeType, "application/pdf");
  assert.ok(isPdf(bytesOf(pdfItem, "code")));
  const [read] = await run({ operation: "readBarcodes", binaryPropertyName: "code" }, [{ json: {}, binary: { code: pdfItem.binary.code } }]);
  assert.equal(read.json.barcodes[0].text, "ABC-123");
  assert.equal(read.json.barcodes[0].type, "code128");
});

await check("Make Barcode with a wrong check digit says which digit is right", async () => {
  await assert.rejects(run({ operation: "makeBarcode", barcodeText: "4006381333932", barcodeType: "ean13" }, [{ json: {} }]), (error) => {
    assert.equal(error.httpCode, "400");
    assert.match(error.message, /check digit .* is 1/);
    return true;
  });
});

await check("Round trip: Make Barcode, then Read Barcodes gives the same text, from a PNG and from a PDF", async () => {
  assert.ok(qrPng, "needs the QR code from an earlier check");
  const [fromImage] = await run({ operation: "readBarcodes", readBarcodeOptions: { types: ["qrcode"] } }, [{ json: {}, binary: { data: binaryOf(qrPng, "qr.png", "image/png") } }]);
  assert.equal(fromImage.json.count, 1);
  assert.equal(fromImage.json.barcodes[0].text, "https://example.com/invoice/1042");
  assert.equal(fromImage.json.unit, "px");
  const [asPdf] = await run({ operation: "convertImage", imagePageSize: "a4", imageMargin: 72 }, [{ json: {}, binary: { data: binaryOf(qrPng, "qr.png", "image/png") } }]);
  const twoPages = await run({ operation: "merge" }, [{ json: {}, binary: { data: asPdf.binary.data } }, { json: {}, binary: { data: binaryOf(two, "b.pdf") } }]);
  const [fromPdf] = await run({ operation: "readBarcodes", readBarcodeOptions: { pages: "1-2", dpi: 150 } }, [{ json: { id: 9 }, binary: { data: twoPages[0].binary.data } }]);
  assert.equal(fromPdf.json.count, 1);
  assert.equal(fromPdf.json.barcodes[0].page, 1);
  assert.equal(fromPdf.json.barcodes[0].text, "https://example.com/invoice/1042");
  assert.equal(fromPdf.json.id, 9);
});

await check("Read Barcodes splits into one item per barcode, and finds nothing on a text page", async () => {
  const codes = [];
  for (const text of ["FIRST-1", "SECOND-2"]) {
    const [made] = await run({ operation: "makeBarcode", barcodeText: text, barcodeType: "code128", barcodeFormat: "pdf" }, [{ json: {} }]);
    codes.push({ json: {}, binary: { data: made.binary.data } });
  }
  const [both] = await run({ operation: "merge" }, codes);
  const out = await run({ operation: "readBarcodes", splitIntoItems: true }, [{ json: {}, binary: { data: both.binary.data } }]);
  assert.deepEqual(out.map((item) => [item.json.page, item.json.text]), [[1, "FIRST-1"], [2, "SECOND-2"]]);
  assert.deepEqual(out.map((item) => item.json.pdfCog.count), [2, 2]);
  const [none] = await run({ operation: "readBarcodes" }, input());
  assert.equal(none.json.count, 0);
  assert.deepEqual(await run({ operation: "readBarcodes", splitIntoItems: true }, input()), []);
});

/** An invoice PDF from fixtures/ as an item, and the answer the API gave for it when it was recorded. */
const invoiceInput = (name) => [{ json: { id: 7 }, binary: { data: binaryOf(fs.readFileSync(path.join(root, "fixtures", `${name}.pdf`)), `${name}.pdf`) } }];
const invoiceAnswer = (name) => JSON.parse(fs.readFileSync(path.join(root, "fixtures", `${name}.response.json`), "utf8"));

await check("Read Invoice gives the fields, line items and totals check of the sample invoices, as recorded in fixtures/", async () => {
  for (const name of ["eu-invoice", "india-gst-invoice", "sample-invoice"]) {
    const [item] = await run({ operation: "readInvoice" }, invoiceInput(name));
    const { pdfCog, id, ...read } = item.json;
    assert.deepEqual(read, invoiceAnswer(name), name);
    assert.equal(id, 7);
    assert.equal(pdfCog.operation, "readInvoice");
    assert.equal(item.json.checks.passed, true, name);
    assert.equal(item.binary.data.fileName, `${name}.pdf`);
  }
});

await check("Read Invoice says passed false when the line items do not add up, and null when it cannot verify", async () => {
  const [wrong] = await run({ operation: "readInvoice" }, invoiceInput("eu-invoice-mismatch"));
  assert.equal(wrong.json.checks.passed, false);
  assert.equal(wrong.json.checks.itemsMatchSubtotal, false);
  assert.equal(wrong.json.fields.total.amount, 9353.4);
  // A page with text that is no invoice: nothing is found, nothing can be checked.
  const [none] = await run({ operation: "readInvoice" }, input());
  assert.strictEqual(none.json.checks.passed, null);
  assert.strictEqual(none.json.fields.invoiceNumber, null);
  assert.deepEqual(none.json.items, []);
});

await check("Read Invoice reads a scan by OCR, and only the pages listed", async () => {
  const [scan] = await run({ operation: "readInvoice" }, invoiceInput("scanned"));
  assert.equal(scan.json.ocr, true);
  assert.strictEqual(scan.json.checks.passed, null);
  const [twoInvoices] = await run({ operation: "merge" }, [...invoiceInput("india-gst-invoice"), ...invoiceInput("eu-invoice")]);
  const [second] = await run({ operation: "readInvoice", readInvoiceOptions: { pages: "2" } }, [{ json: {}, binary: { data: twoInvoices.binary.data } }]);
  assert.deepEqual(second.json.pages, [2]);
  assert.equal(second.json.pageCount, 2);
  assert.equal(second.json.fields.invoiceNumber, "NL-2026-0412");
  assert.equal(second.json.checks.passed, true);
});

await check("Read Invoice on a locked PDF and with a bad page list says what to do", async () => {
  const locked = [{ json: {}, binary: { data: binaryOf(fs.readFileSync(path.join(root, "fixtures/locked.pdf")), "locked.pdf") } }];
  await assert.rejects(run({ operation: "readInvoice" }, locked), (error) => {
    assert.equal(error.httpCode, "400");
    assert.match(error.description, /Unlock/);
    return true;
  });
  await assert.rejects(run({ operation: "readInvoice", readInvoiceOptions: { pages: "9" } }, invoiceInput("eu-invoice")), (error) => {
    assert.equal(error.httpCode, "400");
    return true;
  });
});

await check("Idempotency: Retry On Fail after a lost answer gets the first attempt's result, not a second job", async () => {
  const before = log().length;
  const parameters = { operation: "watermark", watermarkText: "COPY" };
  const executionId = `retry-${process.pid}-${Date.now()}`;
  // The first attempt reaches the service, but its answer is lost on the way back.
  await assert.rejects(run(parameters, input(), { executionId, dropResponse: (call) => call.method === "POST" }), /socket hang up|closed unexpectedly/);
  // n8n runs the node again in the same execution: same key, same body.
  const [retry] = await run(parameters, input(), { executionId });
  assert.equal(retry.json.pdfCog.replayed, true, "answered from the first attempt");
  assert.equal(await pageCountOf(bytesOf(retry)), 5);
  const posts = log().slice(before).filter((call) => call.method === "POST" && call.url.endsWith("/watermark"));
  assert.equal(posts.length, 2);
  assert.match(posts[0].headers["Idempotency-Key"], /^n8n-[0-9a-f]{64}$/);
  assert.equal(posts[1].headers["Idempotency-Key"], posts[0].headers["Idempotency-Key"]);
  assert.equal(posts[1].responseHeaders["idempotent-replayed"], "true");
  // Another execution is a new request with a new key.
  const [next] = await run(parameters, input());
  assert.equal(next.json.pdfCog.replayed, undefined);
  assert.notEqual(log().filter((call) => call.method === "POST").at(-1).headers["Idempotency-Key"], posts[0].headers["Idempotency-Key"]);
});

await check("Idempotency: an operation that answers at once is run again on a retry and marked as a repeat", async () => {
  const executionId = `retry-sync-${process.pid}-${Date.now()}`;
  await assert.rejects(run({ operation: "getFormFields" }, formInput(), { executionId, dropResponse: (call) => call.method === "POST" }), /socket hang up|closed unexpectedly/);
  const [retry] = await run({ operation: "getFormFields" }, formInput(), { executionId });
  assert.equal(retry.json.pdfCog.replayed, true);
  assert.equal(retry.json.count, 4);
});

await check("Idempotency: a repeat after the first result was already fetched runs again with a renewed key", async () => {
  // A job's file is deleted once it is downloaded from the job, so a later repeat cannot be answered
  // from it (410 job_expired): the node renews a key it made itself and runs the request again.
  // When the API answered at once, the file is kept for the key and the repeat is a replay.
  const before = log().length;
  const executionId = `repeat-${process.pid}-${Date.now()}`;
  const parameters = { operation: "addPageNumbers", pageNumberFormat: "{n} / {total}" };
  const [first] = await run(parameters, input(), { executionId });
  const [again] = await run(parameters, input(), { executionId });
  assert.match(await textOf(bytesOf(again)), /5\s*\/\s*5/);
  const calls = log().slice(before);
  const viaJob = calls.some((call) => call.url.includes("/api/v1/jobs/"));
  const posts = calls.filter((call) => call.method === "POST");
  if (viaJob) {
    assert.equal(again.json.pdfCog.replayed, undefined);
    assert.ok(posts.some((call) => call.status === 410), "the repeat was told the job is gone");
    assert.notEqual(posts.at(-1).headers["Idempotency-Key"], posts[0].headers["Idempotency-Key"], "and sent with a renewed key");
  } else {
    assert.equal(again.json.pdfCog.replayed, true);
    assert.deepEqual(bytesOf(again), bytesOf(first));
  }
});

await check("Idempotency: a custom key used for a different request is refused with 422 and a clear message", async () => {
  const key = `custom-${process.pid}-${Date.now()}`;
  await run({ operation: "watermark", watermarkText: "ONE", watermarkOptions: { idempotencyKey: key } }, input());
  await assert.rejects(run({ operation: "watermark", watermarkText: "TWO", watermarkOptions: { idempotencyKey: key } }, input()), (error) => {
    assert.equal(error.httpCode, "422");
    assert.equal(error.message, "This idempotency key was already used for a different request");
    assert.match(error.description, /unique per request/);
    return true;
  });
  // Turned off, the same request runs again as a new one.
  const [fresh] = await run({ operation: "watermark", watermarkText: "TWO", watermarkOptions: { sendIdempotencyKey: false } }, input());
  assert.equal(fresh.json.pdfCog.replayed, undefined);
  assert.equal(log().at(-1).method === "POST" ? log().at(-1).headers["Idempotency-Key"] : undefined, undefined);
});

await check("A new operation that fails on one item does not stop the others with Continue On Fail", async () => {
  const items = [...formInput(), ...input(two, "plain.pdf")];
  const out = await run({ operation: "fillForm", formValues: { field: [{ name: "Applicant name", type: "text", value: "Z" }] } }, items, { continueOnFail: true });
  assert.equal(out.length, 2);
  assert.ok(isPdf(bytesOf(out[0])));
  assert.match(out[1].json.error, /no form fields/i);
  assert.equal(out[1].binary.data.fileName, "plain.pdf");
});

// ---- 0.5.0: templates, result links, callbacks -------------------------------------------------

const templateHtml = "<h1>Invoice {{number}}</h1>{{#each items}}<p>{{name}}: {{price}}</p>{{/each}}";
const templateData = { number: "A-1042", items: [{ name: "Plan", price: 9 }, { name: "Support", price: 4 }] };

await check("Convert Template to PDF fills the template with the data and keeps the incoming JSON", async () => {
  const [item] = await run(
    { operation: "convertTemplate", template: templateHtml, templateData: JSON.stringify(templateData), outputFileName: "invoice-a-1042" },
    [{ json: { id: 7 } }],
  );
  assert.equal(item.binary.data.fileName, "invoice-a-1042.pdf");
  assert.equal(item.json.id, 7);
  assert.equal(item.json.pdfCog.operation, "convertTemplate");
  const text = await textOf(bytesOf(item));
  assert.match(text, /Invoice A-1042[\s\S]*Plan: 9[\s\S]*Support: 4/);
});

await check("Convert Template to PDF takes the data as an object, as an expression gives it", async () => {
  const [item] = await run({ operation: "convertTemplate", template: "<p>Hello {{who}}</p>", templateData: { who: "Ada" } }, [{ json: {} }]);
  assert.match(await textOf(bytesOf(item)), /Hello Ada/);
});

await check("Convert Template to PDF refuses a missing value by default and prints nothing when asked", async () => {
  await assert.rejects(
    run({ operation: "convertTemplate", template: "<p>Hi {{nobody}}</p>", templateData: {} }, [{ json: {} }]),
    (error) => /nobody/.test(`${error.message} ${error.description}`),
  );
  const [item] = await run({ operation: "convertTemplate", template: "<p>Hi {{nobody}}!</p>", templateData: {}, templateMissing: "empty" }, [{ json: {} }]);
  assert.match(await textOf(bytesOf(item)), /Hi !/);
});

await check("Convert Template to PDF without a template, with bad JSON or with a list as data is refused before any request", async () => {
  const before = requests();
  await assert.rejects(run({ operation: "convertTemplate", template: "  " }, [{ json: {} }]), /Template is required/);
  await assert.rejects(run({ operation: "convertTemplate", template: "<p>x</p>", templateData: "{nope" }, [{ json: {} }]), /not valid JSON/);
  await assert.rejects(run({ operation: "convertTemplate", template: "<p>x</p>", templateData: [1, 2] }, [{ json: {} }]), /must be a JSON object/);
  await assert.rejects(run({ operation: "convertTemplate", templateSource: "saved", templateId: "" }, [{ json: {} }]), /Template ID is required/);
  assert.equal(requests(), before);
});

await check("Template resource: save, list, get, update, fill by ID, delete", async () => {
  const tpl = (operation, parameters = {}) => run({ resource: "template", operation, ...parameters }, [{ json: { keep: 1 } }]);
  const [saved] = await tpl("saveTemplate", {
    templateName: "n8n test invoice",
    templateHtml,
    templateExtras: { sample: templateData, defaults: { pageSize: "letter" } },
  });
  const id = saved.json.template.id;
  assert.match(id, /^tpl_/);
  assert.equal(saved.json.keep, 1);
  assert.equal(saved.json.template.name, "n8n test invoice");
  try {
    const [listed] = await tpl("listTemplates");
    assert.ok(listed.json.templates.some((entry) => entry.id === id));
    assert.equal(listed.json.count, listed.json.templates.length);
    const [got] = await tpl("getTemplate", { savedTemplateId: id });
    assert.equal(got.json.template.template, templateHtml);
    const [updated] = await tpl("updateTemplate", { savedTemplateId: id, templateUpdate: { name: "renamed", template: "<p>Total {{number}}</p>" } });
    assert.equal(updated.json.template.name, "renamed");
    const [pdf] = await run({ operation: "convertTemplate", templateSource: "saved", templateId: id, templateData: { number: "Z9" } }, [{ json: {} }]);
    assert.match(await textOf(bytesOf(pdf)), /Total Z9/);
    await assert.rejects(tpl("updateTemplate", { savedTemplateId: id, templateUpdate: {} }), /Nothing to update/);
  } finally {
    const [deleted] = await tpl("deleteTemplate", { savedTemplateId: id });
    assert.equal(deleted.json.template.deleted, true);
  }
  await assert.rejects(tpl("getTemplate", { savedTemplateId: id }), /No such saved template/);
});

await check("Return a Download Link gives the address and no file, and the link serves the PDF", async () => {
  const [item] = await run(
    { operation: "convertHtml", html: "<p>Linked page</p>", renderOptions: { returnLink: true, linkExpiresIn: 120 } },
    [{ json: { id: 3 }, binary: undefined }],
  );
  assert.equal(item.binary, undefined);
  assert.equal(item.json.id, 3);
  assert.match(item.json.link.url, /\/api\/v1\/files\//);
  assert.equal(item.json.link.contentType, "application/pdf");
  assert.ok(item.json.link.bytes > 500);
  assert.ok(new Date(item.json.link.expiresAt) > new Date());
  const download = await fetch(item.json.link.url.replace(/^https?:\/\/[^/]+/, apiBase));
  assert.equal(download.status, 200);
  assert.ok(isPdf(Buffer.from(await download.arrayBuffer())));
});

await check("Return a Download Link also works for a job (Convert Template) and for Merge", async () => {
  const [job] = await run(
    { operation: "convertTemplate", template: "<p>{{x}}</p>", templateData: { x: 1 }, renderOptions: { returnLink: true } },
    [{ json: {} }],
  );
  assert.equal(job.binary, undefined);
  assert.match(job.json.link.url, /\/api\/v1\/files\//);
  const [merged] = await run(
    { operation: "merge", mergeSource: "allItems", binaryPropertyName: "data", options: { returnLink: true } },
    [
      { json: {}, binary: { data: binaryOf(makePdf(1, "A"), "a.pdf") } },
      { json: {}, binary: { data: binaryOf(makePdf(1, "B"), "b.pdf") } },
    ],
  );
  assert.equal(merged.binary, undefined);
  assert.equal(merged.json.link.contentType, "application/pdf");
});

await check("A Callback URL answers at once with the job, and a bad address is refused with the service's reason", async () => {
  // The service refuses addresses on this machine, so a real callback cannot be received here;
  // test-jobs.mjs checks the request the node sends and the item it returns.
  await assert.rejects(
    run({ operation: "convertHtml", html: "<p>x</p>", renderOptions: { callbackUrl: "https://127.0.0.1/hook" } }, [{ json: {} }]),
    (error) => /callback|address|public/i.test(`${error.message} ${error.description}`),
  );
  await assert.rejects(
    run({ operation: "extractText", binaryPropertyName: "data", dataOptions: { callbackUrl: "https://example.com/h" } }, [
      { json: {}, binary: { data: binaryOf(makePdf(1, "T"), "t.pdf") } },
    ]).then((out) => {
      assert.equal(out[0].json.job, undefined, "a data operation takes no callback and sends none");
      throw new Error("not sent");
    }),
    /not sent/,
  );
});


console.log(`test-operations: ${requests()} requests, ${failures ? `${failures} FAILED` : "all passed"}`);
process.exit(failures ? 1 : 0);
