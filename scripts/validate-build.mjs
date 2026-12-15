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
for (const rel of ["dist/nodes/QuickPdf/quickpdf.svg", "dist/nodes/QuickPdf/quickpdf.dark.svg", "dist/nodes/QuickPdf/QuickPdf.node.json"]) {
  if (!fs.existsSync(path.join(root, rel))) problems.push(`missing: ${rel}`);
}

// Verified community nodes may not have runtime dependencies.
if (pkg.dependencies && Object.keys(pkg.dependencies).length) {
  problems.push(`package.json lists runtime dependencies: ${Object.keys(pkg.dependencies).join(", ")}`);
}
// The n8n Creator Portal matches this against the npm maintainer email.
if (!pkg.author?.email) problems.push("package.json author.email is missing");

const EXPECTED_OPERATIONS = [
  "compress",
  "convertHtml",
  "convertImage",
  "convertMarkdown",
  "convertOffice",
  "convertUrl",
  "deletePages",
  "extractPages",
  "extractText",
  "getInfo",
  "merge",
  "ocr",
  "protect",
  "renderImage",
  "repair",
  "rotate",
  "split",
  "unlock",
];

if (!problems.length) {
  const { QuickPdf } = require(path.join(root, "dist/nodes/QuickPdf/QuickPdf.node.js"));
  const { properties } = new QuickPdf().description;
  const operation = properties.find((property) => property.name === "operation");
  const offered = (operation?.options || []).map((option) => option.value).sort();
  if (JSON.stringify(offered) !== JSON.stringify(EXPECTED_OPERATIONS)) {
    problems.push(`operations in dist are [${offered.join(", ")}], expected [${EXPECTED_OPERATIONS.join(", ")}]. Run npm run build.`);
  }
  if (!operation?.required || !properties.some((property) => property.name === "resource")) {
    problems.push("the node must keep the Resource and required Operation parameters");
  }
  const { QuickPdfApi } = require(path.join(root, "dist/credentials/QuickPdfApi.credentials.js"));
  if (new QuickPdfApi().name !== "quickPdfApi") problems.push("credential name changed; saved credentials would stop matching");
}

if (problems.length) {
  for (const problem of problems) console.error("n8n-nodes-quickpdf:", problem);
  process.exit(1);
}

console.log("n8n-nodes-quickpdf: build OK", pkg.version);
