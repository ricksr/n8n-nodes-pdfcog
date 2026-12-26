# PDFCog for n8n

[![npm version](https://img.shields.io/npm/v/n8n-nodes-pdfcog.svg)](https://www.npmjs.com/package/n8n-nodes-pdfcog)
[![npm downloads](https://img.shields.io/npm/dm/n8n-nodes-pdfcog.svg)](https://www.npmjs.com/package/n8n-nodes-pdfcog)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

**Twenty-six PDF operations in one n8n node, plus saved templates: make PDFs from HTML, templates with your data, web pages, Markdown, Office files and images; read invoices into fields, line items and a totals check; watermark them, number their pages and fill their forms; make and read barcodes and QR codes; compress and OCR; merge, split, rotate, extract or delete pages, read text, render pages to images, unlock, protect and repair.**

A community node that works on n8n Cloud and self-hosted n8n. The PDF work runs on the [PDFCog API](https://pdfcog.com/dashboard/), so there is nothing to install on your n8n host: no headless browser, no LibreOffice, no Tesseract, no `qpdf`, no custom Docker image.

- Works in a plain workflow and as a tool for n8n's AI Agent node.
- Takes binary data from any node (email, Google Drive, S3, HTTP Request, webhook) and returns binary data or JSON.
- Makes PDFs from text too: HTML, an HTML template filled with your data (Handlebars), Markdown or a web address, with paper size, margins, header and footer.
- Returns the file, or a temporary download link, or calls your webhook with a signed event when a long job finishes.
- Makes barcodes and QR codes from text, with no input file at all.
- Reads invoices without AI and without patterns to write: number, dates, amounts with currency, line items, and a check that the line items add up to the printed totals.
- Safe to retry: every request carries an idempotency key, so Retry On Fail never runs or charges the same request twice.
- Uploaded files are processed in a temporary directory and deleted after the response.

Guide and ready-made workflows: **https://pdfcog.com/integrations/n8n/**

## Contents

- [Operations](#operations)
- [Use with AI agents](#use-with-ai-agents)
- [Install](#install)
- [Set up](#set-up)
- [What each operation returns](#what-each-operation-returns)
- [Recipes](#recipes)
- [Errors](#errors)
- [Retries and idempotency](#retries-and-idempotency)
- [Limits and plans](#limits-and-plans)
- [Privacy](#privacy)
- [Development](#development)

## Operations

Make a PDF:

| Operation | What it does | Typical use |
|-----------|--------------|-------------|
| **Convert HTML to PDF** | Prints HTML with a real browser engine: your CSS, web fonts and JavaScript run | Invoices, reports, certificates and letters from a template |
| **Convert Template to PDF** | Fills an HTML template (Handlebars: `{{customer}}`, `{{#each items}}`, number, currency and date helpers) with a JSON object and prints it. Write the template in the node or save it once and use its ID | Invoices, certificates and receipts from CRM or order data, with one template for every workflow |
| **Convert URL to PDF** | Prints a public web page | Archive an order page, a dashboard or an article |
| **Convert Markdown to PDF** | Turns Markdown (tables, task lists, code blocks) into a styled PDF | Meeting notes, AI-written summaries, changelogs |
| **Convert Office File to PDF** | Converts Word, Excel and PowerPoint files | Send a quote written in Word as a PDF |
| **Convert Image to PDF** | Puts 1 to 20 JPEG or PNG images into one PDF, one page each | Phone photos of receipts into one file |
| **Make Barcode** | Makes a QR code or one of 14 other barcodes (EAN, UPC, Code 128, Data Matrix and more) as PNG, SVG or PDF. No input file | A QR code for a ticket, a shipping label, a product barcode |

Change a PDF:

| Operation | What it does | Typical use |
|-----------|--------------|-------------|
| **Add Watermark** | Puts text (CONFIDENTIAL, DRAFT) or an image (a logo, a stamp) on every page or the pages you list: position, opacity, rotation, size, colour, over or under the content | Mark contracts and drafts, brand a report |
| **Add Page Numbers** | Numbers the pages with your own wording, such as `Page {n} of {total}`, in a corner you choose | Number a merged contract or a generated report |
| **Fill Form** | Fills the fields of a PDF form from a field list or JSON; checkboxes take true or false; can flatten the result | Application forms, onboarding paperwork, tax forms from CRM data |
| **Compress** | Makes a PDF smaller: images are scaled to what the page needs, text stays text | Get a scan under an email or upload size limit |
| **OCR** | Adds a text layer to a scanned PDF so it can be searched and read | Before Extract Text or an AI step on scans |
| **Merge** | Joins 2 to 20 PDFs into one | Combine an invoice, its timesheet and the terms into one attachment |
| **Split** | Cuts a PDF into one file per page, or one file per page range | Break a scanned batch into single documents |
| **Extract Pages** | Keeps only the pages you list, in the order you list them | Send page 1 of a contract to a signer, or reorder pages |
| **Delete Pages** | Removes the pages you list | Drop a cover sheet or a blank last page |
| **Rotate** | Turns all pages, or the pages you list, by 90, 180 or 270 degrees | Fix sideways scans before OCR |
| **Unlock** | Removes the password when you supply the correct one | Before OCR or an AI step that cannot read encrypted statements and payslips |
| **Protect** | Adds a password with AES-256 encryption | Before emailing generated invoices, reports or contracts |
| **Repair** | Rebuilds a damaged PDF structure where it can be recovered | When a later node fails on a broken file |

Saved templates (resource **Template**): **Save**, **List**, **Get**, **Update** and **Delete** keep your HTML templates on PDFCog, so many workflows can use one by its ID (`tpl_…`) in Convert Template to PDF. A template is checked when it is saved and can carry sample data and default page options.

Read a PDF:

| Operation | What it does | Typical use |
|-----------|--------------|-------------|
| **Read Invoice** | Reads an invoice into fields (number, dates, PO number, bill-to, subtotal, tax, shipping, discount, total with currency), line items (description, quantity, unit price, amount) and a totals check. No AI: the same file gives the same answer. Scans of up to 10 pages are read by OCR | Supplier invoices into a spreadsheet, an ERP or an approval flow, with the rows that do not add up set aside |
| **Extract Text** | Reads the text as one string, or as JSON per page | Feed an AI step, search for an invoice number, route by content |
| **Render to Image** | Turns pages into PNG or JPG | Thumbnails, previews, or image input for a vision model |
| **Get Info** | Reads page count, page sizes, encryption status and document properties | Branch on "is it encrypted?" or "more than 10 pages?" |
| **Get Form Fields** | Lists the fillable fields of a form: name, type, current value, options, required, page | See which names Fill Form takes, or read a filled form's values |
| **Read Barcodes** | Finds and decodes the barcodes and QR codes in a PDF (up to 20 pages) or a PNG or JPEG image | Read shipment labels, match scanned invoices by their QR code |

## Use with AI agents

The node can be a tool of n8n's **AI Agent** node (it sets `usableAsTool`, so add it under the agent's Tool connector). An agent fills a tool's parameters from the conversation, as text. That decides what works:

- **Works well as an agent tool:** operations whose input is text or a link: Convert HTML, Markdown or URL to PDF, Convert Template and Make Barcode.
- **Does not work as an agent tool:** operations that read a file the agent only has as a link or message. The tool call carries parameters, not binary data.

For an agent that should read, split, merge, OCR or convert files it is given by link, connect n8n's **MCP Client Tool** to the hosted PDFCog MCP server. It takes files by URL and has the same operations plus workflow tools that plan and check a job:

| Field | Value |
|---|---|
| Endpoint | `https://api.pdfcog.com/mcp` |
| Server Transport | HTTP Streamable |
| Authentication | Header Auth: name `Authorization`, value `Bearer pdfcog_live_...` |

Details: [pdfcog.com/docs/mcp](https://pdfcog.com/docs/mcp/) and [pdfcog.com/docs/ai-onboarding](https://pdfcog.com/docs/ai-onboarding/).

## Install

**Self-hosted:** Settings → Community nodes → Install → `n8n-nodes-pdfcog`.

n8n Cloud installs verified community nodes only, and this package is not verified yet.

**Coming from `n8n-nodes-quickpdf`?** This is a new package, not an update. Workflows do not switch over by themselves: add the PDFCog node again and create a PDFCog API credential with a `pdfcog_live_` key.

## Set up

1. [Create an API key](https://pdfcog.com/dashboard/) after signing in. Keys start with `pdfcog_live_`.
2. In n8n, add a **PDFCog API** credential and paste the key. The credential's Test button checks it.
3. Place the node after any step that outputs a file as binary data, or anywhere for the HTML, URL and Markdown operations, pick an operation and run it.

### Parameters

| Parameter | Used by | Meaning |
|-----------|---------|---------|
| Resource, Operation | all | Document (the twenty-six operations above) or Template (save, list, get, update, delete) |
| Binary Property | operations that take a file | Field that holds the input file (default `data`). For Merge and Convert Image to PDF with several fields: a list such as `data,data2`, or a pattern such as `attachment_*` for every PDF (or image) attachment |
| Take PDFs From | Merge | **All Incoming Items** merges one PDF per item into a single output item. **Several Fields on Each Item** merges the binary fields you list, per item |
| Take Images From | Convert Image to PDF | **Fields on Each Item** (default) makes one PDF per item from the fields you list. **All Incoming Items** puts one image per item into a single PDF |
| Template Source, Template, Template ID, Data (JSON), Missing Values | Convert Template to PDF | **Write Here** or **Saved Template**; the Handlebars HTML or the saved ID; the values as a JSON object (an expression can give an object); and what to do with a placeholder that has no value: stop with its name and line (default) or print nothing |
| Name, Template, Additional Fields, Update Fields | Template resource | Name and HTML of a saved template; optional sample data and default page options (for example `{"pageSize": "a4", "missing": "empty"}`) |
| Return a Download Link, Link Lifetime, Callback URL | Additional Options of every operation that returns a file | See [Download links and callbacks](#download-links-and-callbacks) |
| HTML, Markdown, URL | the three text conversions | What to print. Map it from an earlier node with an expression, for example an HTML template filled by an Edit Fields or Code node |
| Paper Size, Orientation, Margin, Print Background | HTML, Template, URL, Markdown | A3, A4, A5, Legal or Letter; portrait or landscape; margin as in CSS, such as `10mm` or `0.5in 1in` |
| Additional Options | HTML, Template, URL, Markdown | Header and footer HTML (the classes `pageNumber`, `totalPages`, `date`, `title` and `url` are filled in), print or screen styles, scale, and extra time to wait before printing |
| Output File Name | HTML, Template, URL, Markdown | Name of the PDF, for example `invoice-{{ $json.number }}` |
| Page Size, Margin (Points) | Convert Image to PDF | Fit to Image (default), A4 or Letter, and an optional white margin |
| Compression Level | Compress | **Balanced** (default) keeps scans and photos sharp on screen and in print. **Strong** is for the smallest file. **Light** repacks the file and changes no image |
| Greyscale | Compress | Stores colour images in grey, which makes scans smaller still |
| Password | Unlock, Protect | The password to remove or to set |
| Pages | Extract Pages, Delete Pages | Required. Page numbers and ranges such as `1-3,7`. The first page is 1 |
| Pages | Rotate, Extract Text, Render to Image | Optional. Leave empty, or write `all`, for all pages |
| Page Ranges | Split | Optional. Each range becomes one file: `1-3,4,5-9` gives three files. Leave empty for one file per page |
| Angle | Rotate | 90, 180 or 270 degrees clockwise |
| Text Format | Extract Text | Plain text, or JSON per page |
| Keep Layout | Extract Text | Keeps columns and tables aligned with spaces |
| Image Format | Render to Image | PNG or JPG |
| Resolution (DPI) | Render to Image | 30 to 200, default 100 |
| Watermark, Text, Image Binary Property | Add Watermark | A text watermark, or an image watermark read from a second binary field of the item (default `watermark`; the PDF stays in Binary Property) |
| Additional Options | Add Watermark | Pages, position (nine places, or tiled across the page), opacity, rotation, layer (over or under the content); font size and colour for text, scale for an image |
| Format, Position | Add Page Numbers | The wording, with `{n}` for the number and `{total}` for the page count, and the corner. Additional Options: start number, pages, font size, colour, margin |
| Values From, Fields to Fill, Values (JSON) | Fill Form | **Field List** (default): one row per field, with a Checked switch for checkboxes. **JSON**: an object of field name to value, for example `{{ { "Applicant name": $json.name, "Agree to terms": true } }}` |
| Flatten | Fill Form | Turns the filled fields into page content and removes the form, so the result can no longer be edited |
| Strict | Fill Form, Additional Options | On (default), a field name the form does not have stops the item with the closest real names. Off skips it |
| Text, Type, File Format | Make Barcode | The content; one of 15 symbologies (QR Code by default); PNG, SVG or PDF. Additional Options: scale, quiet zone, bar height and text line (1D codes), error correction (QR), colours, transparent background, file name |
| Split Into Items | Get Form Fields, Read Barcodes | Off (default): one item with the whole list. On: one item per field or per barcode |
| Additional Options | Read Barcodes | The barcode types to report, and for PDFs the pages (up to 20) and the resolution (100 to 300 dpi) |
| Additional Options | Read Invoice | Pages: the pages to read, for a file that holds more than the invoice. Empty reads the first 100 pages |
| Send Idempotency Key, Custom Idempotency Key | all, under Additional Options | See [Retries and idempotency](#retries-and-idempotency) |
| Return Files As | Split, Render to Image | **ZIP File** (default) gives one item with a ZIP. **One Item per File** gives each part or page image as its own item |
| Output Binary Property | operations that return a file | Field the result is written to (default `data`) |

## What each operation returns

Every output item keeps the JSON of the incoming item and adds a `pdfCog` object with the operation, the result's file name, type and size.

| Operation | Result |
|-----------|--------|
| Convert HTML, URL or Markdown to PDF | One PDF with the name you set in Output File Name (default `document.pdf`). Up to 100 pages |
| Convert Office File to PDF | One PDF named after the input, for example `quote.docx` gives `quote.pdf` |
| Convert Image to PDF | One PDF named after the first image, or `images.pdf` when all incoming items are joined |
| Compress | One PDF, `<name>-compressed.pdf`, never larger than the input. `json.pdfCog` also has `originalBytes` and `savedPercent` |
| OCR | One PDF, `<name>-ocr.pdf`, that looks the same and has selectable text. Up to 20 pages, English |
| Merge | One PDF, `merged.pdf` |
| Split | A ZIP with one PDF per page or range, `<name>-split.zip`. With One Item per File: one item per part, for example `report-part-001-p1-2.pdf`. Up to 100 parts per request |
| Extract Pages, Delete Pages, Rotate, Unlock, Protect, Repair | One PDF, named after the input, for example `report-rotated.pdf` |
| Extract Text, plain | The text in `json.text`, and `json.textFound`. Pages are separated by a form feed character |
| Extract Text, JSON | `json.pages` (one entry per page), `json.pageCount` and `json.textFound` |
| Render to Image, one page | The image itself, for example `report-page-2.png` |
| Render to Image, several pages | A ZIP of images, `<name>-pages.zip`. With One Item per File: one item per page, for example `report-page-002.png`. Up to 20 pages per request |
| Get Info | `json.info` with `pages`, `pageSizes`, `encrypted`, `metadata` and more. The input file is passed through untouched |
| Add Watermark, Add Page Numbers, Fill Form | One PDF named after the input: `<name>-watermarked.pdf`, `<name>-numbered.pdf`, `<name>-filled.pdf` |
| Get Form Fields | `json.fields` (each with `name`, `type`, `value`, `options`, `required`, `readOnly`, `page`), `json.count` and `json.xfa`. The form is passed through. With Split Into Items: one item per field |
| Make Barcode | The code as `barcode.png`, `.svg` or `.pdf` (or the File Name you set), next to the item's other files |
| Read Barcodes | `json.barcodes` (each with `page`, `type`, `text` and `position`), `json.count`, `json.pagesScanned` and `json.unit` (`pt` for a PDF, `px` for an image). The file is passed through. With Split Into Items: one item per barcode |
| Read Invoice | `json.fields`: `invoiceNumber`, `invoiceDate` and `dueDate` (ISO dates), `poNumber`, `billTo`, and `subtotal`, `tax`, `shipping`, `discount` and `total`, each as `{ amount, currency }`. `json.items`: one entry per line item with `description`, `quantity`, `unitPrice` and `amount` as numbers. `json.checks`: `itemsTotal`, `itemsMatchSubtotal`, `subtotalPlusTaxMatchesTotal`, `rowsMatchQuantityTimesPrice` and `passed`. Also `json.tables` (the line items as printed, column by column), `json.sources` (the page and text each field was read from), `json.warnings`, `json.pages`, `json.pagesRead`, `json.pageCount`, and `json.ocr: true` for a scan. The file is passed through |

Read Invoice never guesses: a value that is not on the invoice is `null`. `checks.passed` has three answers. `true`: every line item was read and they add up to the printed subtotal and total, to the cent. `false`: a check failed, so a number is wrong on the invoice or was misread. `null`: it could not be verified, for example there are no line items or no total. Treat everything but `true` as a row to look at: `{{ $json.checks.passed === true ? 'OK' : 'Needs review' }}`. The currency is in `{{ $json.fields.total.currency }}`. The supplier's name is not one of the fields.

With Split Into Items, a form without fields or a file without barcodes gives no items. Leave it off to branch on `{{ $json.count }}` instead.

To loop over the parts of a Split or the pages of Render to Image, set **Return Files As** to One Item per File. Every item carries its position in `json.pdfCog.index` and the total in `json.pdfCog.count`.

Scanned PDFs have no text layer, so Extract Text returns `textFound: false` for them. Run them through the OCR operation first.

The conversions, Compress, OCR, Add Watermark, Add Page Numbers, Fill Form, Read Barcodes and Read Invoice can take from a second to a minute or two for a large file. The node waits for the result, so the next node always gets the finished PDF.

Page lists are forgiving: `1-3,7`, `1 - 3, 7` and one number per line all mean the same.

## Recipes

**Invoice PDF from a template.** Edit Fields or Code node that builds the HTML with `{{ $json.customer }}` and the line items → PDFCog, Convert HTML to PDF, Output File Name `invoice-{{ $json.number }}` → Gmail, send with the attachment. One PDF per incoming item.

**Shrink a scan before emailing it.** Google Drive download → PDFCog, Compress → If `{{ $json.pdfCog.bytes < 10000000 }}` → Gmail. Use Strong, or turn on Greyscale, when Balanced is not small enough.

**Read a scanned document with AI.** PDFCog, OCR → PDFCog, Extract Text → your AI node with `{{ $json.text }}`.

**Photos of receipts into one PDF.** Telegram or WhatsApp trigger that gives one photo per item → PDFCog, Convert Image to PDF, Take Images From All Incoming Items → one item with `images.pdf`.

**Word to PDF before sending.** OneDrive or Google Drive download of a `.docx` → PDFCog, Convert Office File to PDF → PDFCog, Protect → send.

**AI summary as a PDF.** AI node that writes Markdown → PDFCog, Convert Markdown to PDF with `{{ $json.output }}` → store or send.

**Merge email attachments into one PDF.** Gmail Trigger (download attachments) → PDFCog, Merge, Several Fields on Each Item, Binary Property `attachment_*` → send or store `merged.pdf`. Attachments that are not PDFs are left out.

**Merge files from several items.** Any nodes that give one PDF per item → PDFCog, Merge, All Incoming Items → one item with `merged.pdf`.

**Read a locked bank statement with AI.** Google Drive download → PDFCog, Unlock → PDFCog, Extract Text → your AI node with `{{ $json.text }}`.

**Route documents by size or state.** PDFCog, Get Info → If `{{ $json.info.encrypted }}` or `{{ $json.info.pages > 10 }}` → different branches.

**Preview image for a chat message.** PDFCog, Render to Image, Pages `1`, JPG → Slack or Telegram with the image attached.

**Split a scanned batch.** PDFCog, Split, Page Ranges `1-2,3-4,5-6`, Return Files As One Item per File → one item per document, ready for a loop or an upload node.

**Stamp and number a contract.** Merge the contract and its annexes → PDFCog, Add Watermark, Text `CONFIDENTIAL` → PDFCog, Add Page Numbers, Format `Page {n} of {total}` → send for signature.

**Fill a form from a CRM record.** PDFCog, Get Form Fields once, to see the field names → PDFCog, Fill Form, Values From JSON with `{{ { "Applicant name": $json.name, "Agree to terms": $json.consent } }}`, Flatten on → send or store.

**QR code on a document.** PDFCog, Make Barcode with Output Binary Property `qr` → PDFCog, Add Watermark, Image, Image Binary Property `qr`, Position Bottom Right, Opacity 1, Rotation 0.

**Invoice PDF to rows, with a totals check.** Gmail or Google Drive trigger with the PDF → PDFCog, Read Invoice → Edit Fields with `invoiceNumber` `{{ $json.fields.invoiceNumber }}`, `invoiceDate` `{{ $json.fields.invoiceDate }}`, `total` `{{ $json.fields.total?.amount }}`, `currency` `{{ $json.fields.total?.currency }}` and `status` `{{ $json.checks.passed === true ? 'OK' : 'Needs review' }}` → Google Sheets, Append Row. For one row per line item, add Split Out on the field `items` after Read Invoice: each item then has `description`, `quantity`, `unitPrice` and `amount`. The gallery template [`templates/invoice-pdf-to-google-sheets`](./templates/invoice-pdf-to-google-sheets/workflow.json) does both, on a sample invoice.

**Match scans by their barcode.** Email attachment → PDFCog, Read Barcodes, Split Into Items → look up `{{ $json.text }}` in your database.

**Unlock only what is locked.** PDFCog, Get Info → If `{{ $json.info.encrypted }}` → PDFCog, Unlock on the true branch → both branches continue to the same next node.

Importable examples:

- [Invoice PDF from an HTML template](./workflows/html-invoice-to-pdf.json): sample invoice fields, Convert HTML to PDF with a page-number footer, then Protect.
- [Invoice from a saved template, with a download link](./workflows/invoice-from-saved-template.json): Save Template once, then Convert Template to PDF by ID with the data from an expression, returning a temporary link.
- [Page count, first page and its text](./workflows/extract-first-page-text.json): Get Info, Extract Pages and Extract Text on a public sample file.
- [Stamp and number a contract](./workflows/stamp-and-number-a-contract.json): CONFIDENTIAL watermark, then Page n of total on a public sample file.
- [Fill a form and stamp a QR code on it](./workflows/fill-form-and-attach-qr-code.json): applicant data into a sample form with Fill Form (flattened), Make Barcode for a QR code, and Add Watermark with that image.
- [Quick test](./workflows/demo-verification.json): checks the install, the credential and one Unlock.
- [Unlock before OCR](https://pdfcog.com/dashboard/oss/workflows/unlock-before-ocr-pdfcog-node.json): Google Drive download, password rule, Unlock, then your OCR or AI step.

Import with Workflows → Import from File. Sample files: [`five-pages.pdf`](https://raw.githubusercontent.com/ricksr/n8n-nodes-pdfcog/main/fixtures/five-pages.pdf) and [`locked.pdf`](https://raw.githubusercontent.com/ricksr/n8n-nodes-pdfcog/main/fixtures/locked.pdf), a synthetic file with the password `secret123`.

## Errors

The node shows the API's own message and adds a hint where there is something you can change:

| Status | Meaning | What to do |
|--------|---------|------------|
| 400 | The request is not usable: not a PDF, a wrong password, a page list the file does not have | Check the input file and the parameters |
| 401 | The API key was not accepted | Check the credential or create a new key |
| 413 | The file or the result is over the size limit of your tier | Use a smaller file or a higher tier |
| 429, limit reached | The account has used its hourly or daily allowance | Wait for the window to reset or move to a higher tier |
| 429, busy | The service is handling other files, or your account already has as many conversions running as its tier allows; this does not count against your allowance | The node waits and tries again three times by itself. If it still fails, turn on Retry On Fail in the node settings |

| 409 | An earlier attempt of the same request (same idempotency key) is still running | The node waits and asks again for about half a minute. If it still fails, run it again later: it then gets that attempt's result |
| 422 | The idempotency key was already used for a different request | Make a custom key unique per request, clear it, or turn Send Idempotency Key off |

A locked PDF tells you to run Unlock first, and a damaged one to try Repair. Read Invoice reads up to 10 scanned pages in a file; for more, list the pages or run OCR first. A misspelt form field name is answered with the closest real names. Convert URL to PDF only opens public web addresses: addresses inside a private network are refused.

To keep a workflow running when one file fails, set **On Error** to Continue in the node settings. The failed item keeps its data and its file and gets an `error` field, so an error branch can still work with it.

## Download links and callbacks

Under **Additional Options** of every operation that returns a file:

- **Return a Download Link** puts a temporary address in `json.link` (`url`, `expiresAt`, `name`, `contentType`, `bytes`) instead of the file, so large results go to the next service without passing through n8n. The item has no new binary data. **Link Lifetime (Seconds)** is 60 to 3600 (default 900). Links count against the plan's link storage until they expire or you `DELETE` them.
- **Callback URL** (jobs only: conversions, OCR, compress, watermark, page numbers, fill form, read barcodes) answers at once with `json.job` and does not wait. When the job finishes PDFCog POSTs a signed `job.completed` (with the result link) or `job.failed` event to your https address, signed as the [Standard Webhooks](https://www.standardwebhooks.com/) spec says with your account's `whsec_` secret. Receive it with a Webhook node.

## Retries and idempotency

Every request the node sends carries an `Idempotency-Key` header. The service answers a repeat of a request it has already handled (same key, same content) with the first outcome: for the conversions and the other operations that run as jobs, the same job and file, with no new job and no new charge; for the operations that answer at once, the same answer, the first three repeats free. A request that failed is not remembered, so a retry after a real error runs normally. Items answered from an earlier attempt have `json.pdfCog.replayed: true`.

The node makes the key from the workflow, the execution, the node's name, the item, the operation and a fingerprint of the whole request (the file and every option). So:

- **Retry On Fail** and a retry after a dropped connection repeat the same request in the same execution, with the same key: they get the first attempt's result instead of a second run.
- A new execution, another item, another node or a different file or option is a different key, so it always runs. A node inside a loop that sees the same item index with different files sends different keys.

Under **Additional Options** you can turn **Send Idempotency Key** off, or set a **Custom Idempotency Key**, for example `order-{{ $json.orderId }}-invoice`, to tie the request to your own ID across executions. A custom key must be unique per request: reusing it for a different file or different options is refused (422). Keys are remembered for 24 hours.

## Limits and plans

Limits apply per account, across all of its API keys. Each run of the node on one item is one request. Merge is one request for the whole set of files, and the file size limit applies to those files together.

| Tier | Requests per hour | Requests per day | Max file size | Conversions at a time |
|------|-------------------|------------------|---------------|-----------------------|
| Included | 5 | 10 | 15 MiB | 1 |
| Automation | 120 | 3,000 | 15 MiB | 3 |
| Pipeline | 300 | 15,000 | 25 MiB | 10 |

The Included tier comes with every account. A new account also gets 200 extra requests during its first 14 days, so there is room to build and test a workflow before choosing a tier. Every operation counts as one request, whatever the size of the file. "Conversions at a time" covers the HTML, URL, Markdown and Office conversions, Compress, OCR, Add Watermark, Add Page Numbers, Fill Form and Read Barcodes; one node works through its items one after another, so it stays within that by itself. Prices are on the [plans page](https://pdfcog.com/pricing/).

## Privacy

- Files are processed in a temporary directory and deleted after the response.
- Unlock works with a known password only. Passwords are never guessed or brute-forced.
- Keep real passwords in n8n credentials or expressions, not in exported workflow JSON.

## Development

```bash
npm install --ignore-scripts
npm run build
npm run validate
```

`npm run test:local` starts a real local PDFCog API from a checkout of the [pdfcog repo](https://github.com/ricksr/pdfcog) (see `scripts/local-api.mjs`) and runs `npm run test:operations`, which runs every operation of the built node against an API you point it at, and `npm run test:jobs` checks what the node sends for each operation, how it waits for a job, and its idempotency keys, with no API needed. See [docs/local-testing.md](./docs/local-testing.md) for that and for a local n8n in Docker, [CONTRIBUTING.md](./CONTRIBUTING.md) for how to propose a change, and [docs/releasing.md](./docs/releasing.md) for how a release reaches npm. Changes per version are in the [changelog](./CHANGELOG.md).

## Support

- Bugs and requests for this node: [GitHub issues](https://github.com/ricksr/n8n-nodes-pdfcog/issues)
- Account, billing and API questions: [pdfcog.com/contact/](https://pdfcog.com/contact/)
- Security reports: see [SECURITY.md](./SECURITY.md)

## License

MIT. See [LICENSE](./LICENSE).
