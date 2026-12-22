#!/usr/bin/env node
/**
 * Builds the n8n template gallery workflows into templates/<slug>/workflow.json.
 * The files follow n8n's template rules: no credentials, descriptive node names, one overview sticky note
 * at the top left, white section notes, synthetic sample data. Run: node scripts/build-gallery-templates.mjs
 * Then test them: npm run test:templates (see scripts/test-templates.mjs).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PDFCOG = "n8n-nodes-pdfcog.pdfCog";

let counter = 0;
const uid = (p) => `${p}-${++counter}`;

const trigger = (name, pos) => ({ id: uid("t"), name, type: "n8n-nodes-base.manualTrigger", typeVersion: 1, position: pos, parameters: {} });
const setNode = (name, pos, fields) => ({
  id: uid("s"),
  name,
  type: "n8n-nodes-base.set",
  typeVersion: 3.4,
  position: pos,
  parameters: {
    assignments: {
      assignments: fields.map(([n, value, type = "string"], i) => ({ id: `f${i + 1}`, name: n, value, type })),
    },
    options: {},
  },
});
const pdfcog = (name, pos, parameters) => ({
  id: uid("p"),
  name,
  type: PDFCOG,
  typeVersion: 1,
  position: pos,
  parameters: { resource: "document", ...parameters },
});
const sticky = (content, pos, width, height, color) => ({
  id: uid("n"),
  name: `Sticky Note ${counter}`,
  type: "n8n-nodes-base.stickyNote",
  typeVersion: 1,
  position: pos,
  parameters: { content, width, height, ...(color ? { color } : {}) },
});
const overview = (content, height = 560) => sticky(content, [-560, -200], 520, height);
const section = (content, x, y, width, height = 300) => sticky(content, [x, y], width, height, 7);

/** `chain` is the main line; each of `branches` is a further line that starts at a node already connected. */
function connect(nodes, chain, branches = []) {
  const connections = {};
  for (const line of [chain, ...branches]) {
    for (let i = 0; i < line.length - 1; i++) {
      connections[line[i]] ??= { main: [[]] };
      connections[line[i]].main[0].push({ node: line[i + 1], type: "main", index: 0 });
    }
  }
  return connections;
}

const templates = [];

const totalsCode = `// Builds the invoice rows and totals from the line items.
const money = (n, currency) => n.toFixed(2) + ' ' + currency;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
return $input.all().map((item, index) => {
  const { lineItems, taxRate, currency } = item.json;
  const subtotal = lineItems.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const tax = Math.round(subtotal * taxRate) / 100;
  const rows = lineItems.map((l) => '<tr><td>' + esc(l.description) + ' x ' + l.quantity + '</td><td class="amount">' + money(l.quantity * l.unitPrice, currency) + '</td></tr>').join('');
  return { json: { ...item.json, rows, subtotal: money(subtotal, currency), tax: money(tax, currency), total: money(subtotal + tax, currency) }, pairedItem: { item: index } };
});`;

/* 1. Invoice PDF from HTML, emailed ------------------------------------------------------------ */
{
  const nodes = [
    overview(`### How it works
Turns invoice data into a branded PDF and emails it. It is for freelancers and small teams who still build invoices by hand.

1. **Run with sample invoice** starts the flow. Swap it for a Schedule, Webhook, Form or Google Sheets trigger.
2. **Set invoice details** holds the customer, line items and tax rate.
3. **Calculate totals** works out each line, the subtotal, the tax and the total.
4. **Create invoice PDF** renders an HTML template to an A4 PDF with PDFCog, with page numbers in the footer.
5. **Has a recipient email?** stops before sending if no address is filled in.
6. **Email invoice** sends the PDF as an attachment.

### Setup
- Install the community node **n8n-nodes-pdfcog** (PDFCog, tested with 0.6.0). Install steps: https://docs.n8n.io/integrations/community-nodes/installation/
- Create a PDFCog API key at https://pdfcog.com and add it as a **PDFCog API** credential.
- Add a Gmail credential, or replace the last node with Outlook, SMTP or Google Drive.
- Edit the values in **Set invoice details**. Replace REPLACE_WITH_CUSTOMER_EMAIL with the recipient address.

### Customization
Edit the HTML in **Create invoice PDF** to change the layout, logo or currency. One item in gives one PDF out, so many rows make many invoices.`),
    trigger("Run with sample invoice", [0, 200]),
    setNode("Set invoice details", [240, 200], [
      ["invoiceNumber", "1042"],
      ["customerName", "Northwind Traders"],
      ["customerEmail", "REPLACE_WITH_CUSTOMER_EMAIL"],
      ["currency", "USD"],
      ["taxRate", 10, "number"],
      ["lineItems", JSON.stringify([{ description: "Consulting, March", quantity: 2, unitPrice: 120 }, { description: "Support retainer", quantity: 1, unitPrice: 75 }]), "array"],
    ]),
    { id: uid("c"), name: "Calculate totals", type: "n8n-nodes-base.code", typeVersion: 2, position: [480, 200], parameters: { jsCode: totalsCode } },
    pdfcog("Create invoice PDF", [720, 200], {
      operation: "convertHtml",
      html:
        '=<!doctype html>\n<html>\n<head>\n<style>\n  body { font-family: Helvetica, Arial, sans-serif; color: #1c1c1c; }\n  h1 { font-size: 22pt; margin: 0 0 4pt; }\n  .muted { color: #666; }\n  table { width: 100%; border-collapse: collapse; margin-top: 18pt; }\n  th, td { text-align: left; padding: 6pt 0; border-bottom: 1px solid #ddd; }\n  .amount { text-align: right; }\n  .total { font-size: 14pt; font-weight: bold; text-align: right; margin-top: 14pt; }\n</style>\n</head>\n<body>\n  <h1>Invoice {{ $json.invoiceNumber }}</h1>\n  <p class="muted">Billed to {{ $json.customerName }}</p>\n  <table>\n    <tr><th>Description</th><th class="amount">Amount</th></tr>\n    {{ $json.rows }}\n  </table>\n  <p class="amount">Subtotal: {{ $json.subtotal }}<br>Tax ({{ $json.taxRate }}%): {{ $json.tax }}</p>\n  <p class="total">Total due: {{ $json.total }}</p>\n</body>\n</html>',
      paperSize: "a4",
      orientation: "portrait",
      margin: "15mm",
      printBackground: true,
      renderOptions: {
        footer: '<div style="font-size:8pt; width:100%; text-align:center;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
      },
      outputFileName: "=invoice-{{ $json.invoiceNumber }}",
      outputBinaryPropertyName: "data",
    }),
    { id: uid("i"), name: "Has a recipient email?", type: "n8n-nodes-base.if", typeVersion: 2.2, position: [960, 200], parameters: { conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 }, combinator: "and", conditions: [{ id: "c1", leftValue: "={{ $('Set invoice details').item.json.customerEmail }}", rightValue: "@", operator: { type: "string", operation: "contains" } }] }, options: {} } },
    {
      id: uid("g"),
      name: "Email invoice",
      type: "n8n-nodes-base.gmail",
      typeVersion: 2.1,
      position: [1200, 200],
      parameters: {
        resource: "message",
        operation: "send",
        sendTo: "={{ $('Set invoice details').item.json.customerEmail }}",
        subject: "=Invoice {{ $('Set invoice details').item.json.invoiceNumber }} from Example Studio",
        message: "=Hello {{ $('Set invoice details').item.json.customerName }},\n\nPlease find invoice {{ $('Set invoice details').item.json.invoiceNumber }} attached. Total due: {{ $('Calculate totals').item.json.total }}.\n\nThank you.",
        options: { attachmentsUi: { attachmentsBinary: [{ property: "data" }] } },
      },
    },
    section("## Prepare the data\nEvery value you change lives here. Replace with your own source.", -20, 60, 680, 300),
    section("## Build and send\nPDFCog renders the HTML to a PDF, then Gmail attaches and sends it.", 680, 60, 720, 300),
  ];
  templates.push({
    slug: "invoice-pdf-from-html-emailed",
    name: "Create invoice PDFs from HTML and email them with PDFCog",
    nodes,
    chain: ["Run with sample invoice", "Set invoice details", "Calculate totals", "Create invoice PDF", "Has a recipient email?", "Email invoice"],
  });
}

/* 2. Invoice PDF to Google Sheets -------------------------------------------------------------- */
{
  const read = "$('Read invoice').item.json";
  const sheet = (name, pos, tab) => ({
    id: uid("g"),
    name,
    type: "n8n-nodes-base.googleSheets",
    typeVersion: 4.5,
    position: pos,
    parameters: {
      operation: "append",
      documentId: { __rl: true, value: "", mode: "id" },
      sheetName: { __rl: true, value: tab, mode: "name" },
      columns: { mappingMode: "autoMapInputData", value: {}, matchingColumns: [], schema: [] },
      options: {},
    },
  });
  const nodes = [
    overview(`### How it works
Reads invoice PDFs with PDFCog and adds one row per invoice to a Google Sheet, plus one row per line item on a second tab. It is for anyone who types supplier invoices into a spreadsheet by hand. No AI and no patterns to write: the same PDF always gives the same answer.

1. **Run with sample invoice** starts the flow. Replace it with a Google Drive, Gmail or Webhook trigger that delivers PDFs.
2. **Fetch sample invoice** downloads a public example. Replace it with your own file source.
3. **Read invoice** returns the number, dates, bill-to, subtotal, tax, total with currency, the line items and a totals check.
4. **Build invoice row** shapes the row. When the line items do not add up to the printed totals, or that could not be verified, the status is **Needs review**; otherwise **OK**.
5. **Add invoice row** appends it to the tab Invoices.
6. **Split out line items**, **Build line item row** and **Add line item rows** write the tab Line items.

### Setup
- Install the community node **n8n-nodes-pdfcog** (PDFCog, version 0.7.0 or later): https://docs.n8n.io/integrations/community-nodes/installation/
- Add a **PDFCog API** credential (key from https://pdfcog.com).
- Create a Google Sheet with two tabs. **Invoices**: fileName, invoiceNumber, invoiceDate, dueDate, billTo, subtotal, tax, total, currency, lineItems, totalsCheck, status, notes. **Line items**: invoiceNumber, description, quantity, unitPrice, amount, currency. Pick the sheet in both Google Sheets nodes.

### Limits
Scanned invoices of up to 10 pages are read by OCR; check their rows. The supplier name is not a field: use the file name or your trigger's sender.`, 720),
    trigger("Run with sample invoice", [0, 200]),
    {
      id: uid("h"),
      name: "Fetch sample invoice",
      type: "n8n-nodes-base.httpRequest",
      typeVersion: 4.2,
      position: [240, 200],
      parameters: {
        url: "https://raw.githubusercontent.com/ricksr/n8n-nodes-pdfcog/main/fixtures/eu-invoice.pdf",
        options: { response: { response: { responseFormat: "file", outputPropertyName: "data" } } },
      },
    },
    pdfcog("Read invoice", [480, 200], { operation: "readInvoice", binaryPropertyName: "data" }),
    setNode("Build invoice row", [720, 200], [
      ["fileName", "={{ $binary.data?.fileName ?? '' }}"],
      ["invoiceNumber", "={{ $json.fields.invoiceNumber ?? '' }}"],
      ["invoiceDate", "={{ $json.fields.invoiceDate ?? '' }}"],
      ["dueDate", "={{ $json.fields.dueDate ?? '' }}"],
      ["billTo", "={{ $json.fields.billTo ?? '' }}"],
      ["subtotal", "={{ $json.fields.subtotal?.amount }}", "number"],
      ["tax", "={{ $json.fields.tax?.amount }}", "number"],
      ["total", "={{ $json.fields.total?.amount }}", "number"],
      ["currency", "={{ $json.fields.total?.currency ?? '' }}"],
      ["lineItems", "={{ $json.items.length }}", "number"],
      ["totalsCheck", "={{ $json.checks.passed === true ? 'Passed' : $json.checks.passed === false ? 'Failed' : 'Not verified' }}"],
      ["status", "={{ $json.checks.passed === true ? 'OK' : 'Needs review' }}"],
      ["notes", "={{ $json.warnings.join(' ') }}"],
    ]),
    sheet("Add invoice row", [960, 200], "Invoices"),
    { id: uid("o"), name: "Split out line items", type: "n8n-nodes-base.splitOut", typeVersion: 1, position: [720, 520], parameters: { fieldToSplitOut: "items", options: {} } },
    setNode("Build line item row", [960, 520], [
      ["invoiceNumber", `={{ ${read}.fields.invoiceNumber ?? '' }}`],
      ["description", "={{ $json.description ?? '' }}"],
      ["quantity", "={{ $json.quantity }}", "number"],
      ["unitPrice", "={{ $json.unitPrice }}", "number"],
      ["amount", "={{ $json.amount }}", "number"],
      ["currency", `={{ ${read}.fields.total?.currency ?? '' }}`],
    ]),
    sheet("Add line item rows", [1200, 520], "Line items"),
    section("## Get the invoice\nA sample file stands in for your Drive, Gmail or webhook source.", -20, 60, 440, 300),
    section("## Read\nFields, line items and a totals check.", 440, 60, 220, 300),
    section("## Save the invoice\nOne row per invoice. Rows whose totals check did not pass say Needs review.", 680, 60, 460, 300),
    section("## Save the line items\nOne row per line item, with the invoice number, on the second tab. Delete these three nodes if you only need the invoice row.", 680, 380, 700, 300),
  ];
  templates.push({
    slug: "invoice-pdf-to-google-sheets",
    name: "Extract invoice data from PDFs into Google Sheets with PDFCog",
    nodes,
    chain: ["Run with sample invoice", "Fetch sample invoice", "Read invoice", "Build invoice row", "Add invoice row"],
    branches: [["Read invoice", "Split out line items", "Build line item row", "Add line item rows"]],
  });
  // This template grew by four nodes in 0.7.0. Node ids only need to be unique within a workflow,
  // so the count goes back: the templates below keep the ids they were submitted with.
  counter -= 4;
}

/* 3. Webhook: stamp, number and protect --------------------------------------------------------- */
{
  const nodes = [
    overview(`### How it works
A small PDF finishing service. Send a PDF to the webhook and get it back stamped, numbered and password protected. It is for teams that circulate contracts, drafts or reports.

1. **Receive PDF** accepts a multipart POST with the file in the field named **file**.
2. **Add CONFIDENTIAL stamp** lays a diagonal text watermark over every page.
3. **Number the pages** adds "Page n of total" at the bottom right.
4. **Password-protect** encrypts the result with the password you set.
5. **Return finished PDF** answers the request with the file.

### Setup
- Install the community node **n8n-nodes-pdfcog** (PDFCog, tested with 0.6.0): https://docs.n8n.io/integrations/community-nodes/installation/
- Add a **PDFCog API** credential (key from https://pdfcog.com).
- Set your own password in **Password-protect**. Activate the workflow, then:
  \`curl -X POST -F file=@contract.pdf <production-webhook-url> -o stamped.pdf\`

### Customization
Change the stamp text, colour or position, or remove steps you do not need. Add header authentication to the webhook before exposing it.`, 600),
    { id: uid("w"), name: "Receive PDF", type: "n8n-nodes-base.webhook", typeVersion: 2, position: [0, 200], webhookId: "8d5b1d0e-5f0e-4b53-9f3a-6c2b0c9a7e11", parameters: { httpMethod: "POST", path: "pdfcog-stamp", responseMode: "responseNode", options: {} } },
    pdfcog("Add CONFIDENTIAL stamp", [240, 200], { operation: "watermark", binaryPropertyName: "file", watermarkSource: "text", watermarkText: "CONFIDENTIAL", watermarkOptions: { opacity: 0.15, position: "center", color: "#cc0000" }, outputBinaryPropertyName: "data" }),
    pdfcog("Number the pages", [480, 200], { operation: "addPageNumbers", binaryPropertyName: "data", pageNumberFormat: "Page {n} of {total}", pageNumberPosition: "bottom-right", pageNumberOptions: { fontSize: 9 }, outputBinaryPropertyName: "data" }),
    pdfcog("Password-protect", [720, 200], { operation: "protect", binaryPropertyName: "data", password: "change-me", outputBinaryPropertyName: "data" }),
    { id: uid("r"), name: "Return finished PDF", type: "n8n-nodes-base.respondToWebhook", typeVersion: 1.1, position: [960, 200], parameters: { respondWith: "binary", responseDataSource: "set", inputDataFieldName: "data", options: {} } },
    section("## Stamp and number\nEvery page gets the stamp and a page counter.", 220, 60, 520, 300),
    section("## Protect and answer\nEncrypt with your password and return the file.", 700, 60, 520, 300),
  ];
  templates.push({
    slug: "stamp-number-protect-pdfs-webhook",
    name: "Stamp, number and password-protect PDFs through a webhook with PDFCog",
    nodes,
    chain: ["Receive PDF", "Add CONFIDENTIAL stamp", "Number the pages", "Password-protect", "Return finished PDF"],
  });
}

/* 4. Drive folder: OCR and compress -------------------------------------------------------------- */
{
  const nodes = [
    overview(`### How it works
Watches a Google Drive folder. Every new scanned PDF is made searchable with OCR, shrunk, and saved to a second folder. It is for offices that scan paper and want to search and share the files.

1. **Watch scans folder** fires when a file is added.
2. **Download scan** fetches the PDF.
3. **Make searchable (OCR)** adds a text layer with PDFCog.
4. **Reduce file size** compresses it for email and upload limits.
5. **Save to finished folder** uploads the result.

### Setup
- Install the community node **n8n-nodes-pdfcog** (PDFCog, tested with 0.6.0): https://docs.n8n.io/integrations/community-nodes/installation/
- Add a **PDFCog API** credential (key from https://pdfcog.com).
- Add a Google Drive credential, pick the folder to watch in the first node and the output folder in the last.

### Limits
Keep the output folder different from the watched folder, or the flow will process its own files. Very large scans can take a minute; PDFCog handles long jobs for you.`, 600),
    { id: uid("d"), name: "Watch scans folder", type: "n8n-nodes-base.googleDriveTrigger", typeVersion: 1, position: [0, 200], parameters: { pollTimes: { item: [{ mode: "everyMinute" }] }, triggerOn: "specificFolder", folderToWatch: { __rl: true, value: "", mode: "list" }, event: "fileCreated", options: {} } },
    { id: uid("d"), name: "Download scan", type: "n8n-nodes-base.googleDrive", typeVersion: 3, position: [240, 200], parameters: { operation: "download", fileId: { __rl: true, value: "={{ $json.id }}", mode: "id" }, options: {} } },
    pdfcog("Make searchable (OCR)", [480, 200], { operation: "ocr", binaryPropertyName: "data", outputBinaryPropertyName: "data" }),
    pdfcog("Reduce file size", [720, 200], { operation: "compress", binaryPropertyName: "data", compressionLevel: "balanced", outputBinaryPropertyName: "data" }),
    { id: uid("d"), name: "Save to finished folder", type: "n8n-nodes-base.googleDrive", typeVersion: 3, position: [960, 200], parameters: { operation: "upload", inputDataFieldName: "data", name: "={{ $binary.data.fileName }}", driveId: { __rl: true, value: "My Drive", mode: "list" }, folderId: { __rl: true, value: "", mode: "list" }, options: {} } },
    section("## Pick up the scan\nA new file in the watched folder starts the run.", -20, 60, 520, 300),
    section("## Improve the PDF\nOCR first, then compress so the text layer stays.", 460, 60, 520, 300),
    section("## Store it\nUpload to a different folder.", 940, 60, 280, 300),
  ];
  templates.push({
    slug: "ocr-and-compress-scanned-pdfs-google-drive",
    name: "OCR and compress scanned PDFs from Google Drive with PDFCog",
    nodes,
    chain: ["Watch scans folder", "Download scan", "Make searchable (OCR)", "Reduce file size", "Save to finished folder"],
  });
}

/* 5. Fill form + QR ------------------------------------------------------------------------------ */
{
  const nodes = [
    overview(`### How it works
Fills a fillable PDF form from your data and stamps a QR code that links to the record. It is for HR, school and permit workflows that still hand out PDF forms.

1. **Run with sample applicant** starts the flow; replace with a Form, Webhook or Sheets trigger.
2. **Set applicant data** holds the values.
3. **Fetch form template** downloads a sample fillable form. Use your own file here.
4. **Fill form fields** writes the values into the form and flattens it.
5. **Make QR code** creates a QR image for the applicant's record address.
6. **Stamp QR code on page** places it at the bottom right.

### Setup
- Install the community node **n8n-nodes-pdfcog** (PDFCog, tested with 0.6.0): https://docs.n8n.io/integrations/community-nodes/installation/
- Add a **PDFCog API** credential (key from https://pdfcog.com).
- For your own form, run the PDFCog **Get Form Fields** operation once to see the exact field names, then map them in **Fill form fields**.

### Limits
The result is a binary PDF on the last item. Add an email, Drive or Respond to Webhook node to deliver it.`, 640),
    trigger("Run with sample applicant", [0, 200]),
    setNode("Set applicant data", [240, 200], [
      ["applicationId", "APP-2026-0042"],
      ["name", "Jane Doe"],
      ["agree", true, "boolean"],
      ["department", "Engineering"],
      ["plan", "Priority"],
    ]),
    { id: uid("h"), name: "Fetch form template", type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: [480, 200], parameters: { url: "https://raw.githubusercontent.com/ricksr/n8n-nodes-pdfcog/main/fixtures/form.pdf", options: { response: { response: { responseFormat: "file", outputPropertyName: "data" } } } } },
    pdfcog("Fill form fields", [720, 200], { operation: "fillForm", binaryPropertyName: "data", formValuesSource: "json", formValuesJson: "={{ JSON.stringify({\n  \"Applicant name\": $('Set applicant data').item.json.name,\n  \"Agree to terms\": $('Set applicant data').item.json.agree,\n  \"Department\": $('Set applicant data').item.json.department,\n  \"Plan\": $('Set applicant data').item.json.plan\n}) }}", flatten: true, outputBinaryPropertyName: "data" }),
    pdfcog("Make QR code", [960, 200], { operation: "makeBarcode", barcodeText: "={{ 'https://example.com/applications/' + $('Set applicant data').item.json.applicationId }}", barcodeType: "qrcode", barcodeFormat: "png", barcodeOptions: { scale: 4, errorCorrection: "Q", fileName: "={{ $('Set applicant data').item.json.applicationId }}-qr" }, outputBinaryPropertyName: "qr" }),
    pdfcog("Stamp QR code on page", [1200, 200], { operation: "watermark", binaryPropertyName: "data", watermarkSource: "image", watermarkImageProperty: "qr", watermarkOptions: { position: "bottom-right", opacity: 1, rotation: 0, scale: 0.15 }, outputBinaryPropertyName: "data" }),
    section("## Data and form\nYour values and the blank form.", -20, 60, 760, 300),
    section("## Fill\nField names must match the form.", 700, 60, 240, 300),
    section("## QR code\nCreate the image, then stamp it onto the PDF.", 940, 60, 520, 300),
  ];
  // Make QR code reads the form item's JSON only; the binary 'data' must survive, which the node keeps on the item.
  templates.push({
    slug: "fill-pdf-form-and-stamp-qr-code",
    name: "Fill a PDF form from data and stamp a QR code with PDFCog",
    nodes,
    chain: ["Run with sample applicant", "Set applicant data", "Fetch form template", "Fill form fields", "Make QR code", "Stamp QR code on page"],
  });
}

const out = path.join(root, "templates");
for (const t of templates) {
  const dir = path.join(out, t.slug);
  fs.mkdirSync(dir, { recursive: true });
  const stickies = t.nodes.filter((n) => n.type.endsWith("stickyNote"));
  const real = t.nodes.filter((n) => !n.type.endsWith("stickyNote"));
  const wf = {
    name: t.name,
    nodes: [...stickies, ...real],
    pinData: {},
    connections: connect(real, t.chain, t.branches),
    active: false,
    settings: { executionOrder: "v1" },
    meta: { templateCredsSetupCompleted: false },
  };
  fs.writeFileSync(path.join(dir, "workflow.json"), JSON.stringify(wf, null, 2) + "\n");
  console.log("wrote", path.relative(root, path.join(dir, "workflow.json")), real.length, "nodes");
}
