#!/usr/bin/env node
/**
 * Structural checks for the importable workflows in workflows/: every PDFCog node uses an
 * operation and parameters the built node really has, so an example cannot drift from the code.
 * demo-verification.json is the one n8n reviewers run, so its exact shape is pinned.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const NODE_TYPE = "n8n-nodes-quickpdf.pdfCog";

const { PdfCog } = require(path.join(root, "dist/nodes/PdfCog/PdfCog.node.js"));
const { properties } = new PdfCog().description;
const operations = new Set(
  properties.filter((property) => property.name === "operation").flatMap((property) => property.options.map((option) => option.value)),
);
const parameterNames = new Set(properties.map((property) => property.name));

const problems = [];
const workflowDir = path.join(root, "workflows");
const files = fs.readdirSync(workflowDir).filter((name) => name.endsWith(".json")).sort();

for (const file of files) {
  const workflow = JSON.parse(fs.readFileSync(path.join(workflowDir, file), "utf8"));
  const pdfNodes = workflow.nodes.filter((node) => node.type === NODE_TYPE);
  if (!pdfNodes.length) problems.push(`${file}: no PDFCog node`);
  const names = new Set(workflow.nodes.map((node) => node.name));
  for (const [from, outputs] of Object.entries(workflow.connections || {})) {
    if (!names.has(from)) problems.push(`${file}: connection from unknown node "${from}"`);
    for (const target of (outputs.main || []).flat()) {
      if (!names.has(target.node)) problems.push(`${file}: connection to unknown node "${target.node}"`);
    }
  }
  for (const node of pdfNodes) {
    const params = node.parameters ?? {};
    if (!operations.has(params.operation)) problems.push(`${file}: "${node.name}" uses unknown operation "${params.operation}"`);
    for (const name of Object.keys(params)) {
      if (!parameterNames.has(name)) problems.push(`${file}: "${node.name}" sets unknown parameter "${name}"`);
    }
    if (!node.credentials?.pdfCogApi) problems.push(`${file}: "${node.name}" has no pdfCogApi credential slot`);
  }
  if (workflow.nodes.length - 1 !== Object.keys(workflow.connections || {}).length) {
    problems.push(`${file}: expected the nodes to be chained one after another`);
  }
}

const demo = JSON.parse(fs.readFileSync(path.join(workflowDir, "demo-verification.json"), "utf8"));
const demoParams = demo.nodes.find((node) => node.type === NODE_TYPE)?.parameters ?? {};
if (demoParams.operation !== "unlock" || demoParams.password !== "secret123") {
  problems.push("demo-verification.json: expected unlock + secret123");
}

if (problems.length) {
  for (const problem of problems) console.error("validate-demo-workflow:", problem);
  process.exit(1);
}
console.log(`validate-demo-workflow: OK (${files.join(", ")})`);
