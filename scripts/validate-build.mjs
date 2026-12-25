#!/usr/bin/env node
/**
 * Checks the built package before it is tested or published: every file package.json points to
 * exists, the node offers the operations the README documents, and the package keeps the shape
 * n8n requires of a verified community node.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const n8n = pkg.n8n;

const problems = [];

for (const rel of [...(n8n.nodes || []), ...(n8n.credentials || [])]) {
  if (!fs.existsSync(path.join(root, rel))) problems.push(`missing: ${rel}`);
}
for (const rel of ["dist/nodes/PdfCog/pdfcog.svg", "dist/nodes/PdfCog/pdfcog.dark.svg", "dist/nodes/PdfCog/PdfCog.node.json"]) {
  if (!fs.existsSync(path.join(root, rel))) problems.push(`missing: ${rel}`);
}

// Verified community nodes may not have runtime dependencies.
if (pkg.dependencies && Object.keys(pkg.dependencies).length) {
  problems.push(`package.json lists runtime dependencies: ${Object.keys(pkg.dependencies).join(", ")}`);
}
// The n8n Creator Portal matches this against the npm maintainer email.
if (!pkg.author?.email) problems.push("package.json author.email is missing");

const EXPECTED_OPERATIONS = [
  "addPageNumbers",
  "compress",
  "convertHtml",
  "convertImage",
  "convertMarkdown",
  "convertOffice",
  "convertTemplate",
  "convertUrl",
  "deletePages",
  "extractPages",
  "extractText",
  "fillForm",
  "getFormFields",
  "getInfo",
  "makeBarcode",
  "merge",
  "ocr",
  "protect",
  "readBarcodes",
  "readInvoice",
  "renderImage",
  "repair",
  "rotate",
  "split",
  "unlock",
  "watermark",
];

if (!problems.length) {
  const { PdfCog } = require(path.join(root, "dist/nodes/PdfCog/PdfCog.node.js"));
  const { properties } = new PdfCog().description;
  const operation = properties.find((property) => property.name === "operation");
  const offered = (operation?.options || []).map((option) => option.value).sort();
  if (JSON.stringify(offered) !== JSON.stringify(EXPECTED_OPERATIONS)) {
    problems.push(`operations in dist are [${offered.join(", ")}], expected [${EXPECTED_OPERATIONS.join(", ")}]. Run npm run build.`);
  }
  // Every operation has exactly one "Additional Options" collection, and it holds the idempotency settings.
  for (const value of EXPECTED_OPERATIONS) {
    const shown = properties.filter((property) => property.type === "collection" && property.displayOptions?.show?.operation?.includes(value));
    if (shown.length !== 1) problems.push(`operation ${value} shows ${shown.length} option collections, expected 1`);
    const names = (shown[0]?.options || []).map((option) => option.name);
    if (!names.includes("sendIdempotencyKey") || !names.includes("idempotencyKey")) {
      problems.push(`operation ${value} has no idempotency settings under Additional Options`);
    }
  }
  if (!operation?.required || !properties.some((property) => property.name === "resource")) {
    problems.push("the node must keep the Resource and required Operation parameters");
  }
  const { PdfCogApi } = require(path.join(root, "dist/credentials/PdfCogApi.credentials.js"));
  if (new PdfCogApi().name !== "pdfCogApi") problems.push("credential name changed; saved credentials would stop matching");
}

if (problems.length) {
  for (const problem of problems) console.error("n8n-nodes-pdfcog:", problem);
  process.exit(1);
}

console.log("n8n-nodes-pdfcog: build OK", pkg.version);
