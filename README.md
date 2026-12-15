# Quick PDF Tools for n8n

[![npm version](https://img.shields.io/npm/v/n8n-nodes-quickpdf.svg)](https://www.npmjs.com/package/n8n-nodes-quickpdf)
[![npm downloads](https://img.shields.io/npm/dm/n8n-nodes-quickpdf.svg)](https://www.npmjs.com/package/n8n-nodes-quickpdf)
[![n8n verified community node](https://img.shields.io/badge/n8n-verified%20community%20node-ea4b71.svg)](https://docs.n8n.io/integrations/community-nodes/installation/verified-install/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

**Eighteen PDF operations in one n8n node: make PDFs from HTML, web pages, Markdown, Office files and images; compress and OCR them; merge, split, rotate, extract or delete pages, read text, render pages to images, unlock, protect and repair.**

A verified community node that works on n8n Cloud and self-hosted n8n. The PDF work runs on the [Quick PDF Tools API](https://quickpdftools.net/developers/), so there is nothing to install on your n8n host: no headless browser, no LibreOffice, no Tesseract, no `qpdf`, no custom Docker image.

- Works in a plain workflow and as a tool for n8n's AI Agent node.
- Takes binary data from any node (email, Google Drive, S3, HTTP Request, webhook) and returns binary data or JSON.
- Makes PDFs from text too: HTML, Markdown or a web address, with paper size, margins, header and footer.
- Uploaded files are processed in a temporary directory and deleted after the response.

Guide and ready-made workflows: **https://quickpdftools.net/developers/n8n/**

## Contents

- [Operations](#operations)
- [Install](#install)
- [Set up](#set-up)
- [What each operation returns](#what-each-operation-returns)
- [Recipes](#recipes)
- [Errors](#errors)
- [Limits and plans](#limits-and-plans)
- [Privacy](#privacy)
- [Development](#development)

## Operations

Make a PDF:

| Operation | What it does | Typical use |
|-----------|--------------|-------------|
| **Convert HTML to PDF** | Prints HTML with a real browser engine: your CSS, web fonts and JavaScript run | Invoices, reports, certificates and letters from a template |
| **Convert URL to PDF** | Prints a public web page | Archive an order page, a dashboard or an article |
| **Convert Markdown to PDF** | Turns Markdown (tables, task lists, code blocks) into a styled PDF | Meeting notes, AI-written summaries, changelogs |
| **Convert Office File to PDF** | Converts Word, Excel and PowerPoint files | Send a quote written in Word as a PDF |
| **Convert Image to PDF** | Puts 1 to 20 JPEG or PNG images into one PDF, one page each | Phone photos of receipts into one file |

Change a PDF:

| Operation | What it does | Typical use |
|-----------|--------------|-------------|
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

Read a PDF:

| Operation | What it does | Typical use |
|-----------|--------------|-------------|
| **Extract Text** | Reads the text as one string, or as JSON per page | Feed an AI step, search for an invoice number, route by content |
| **Render to Image** | Turns pages into PNG or JPG | Thumbnails, previews, or image input for a vision model |
| **Get Info** | Reads page count, page sizes, encryption status and document properties | Branch on "is it encrypted?" or "more than 10 pages?" |

## Install

**n8n Cloud and self-hosted:** open the nodes panel, search for **Quick PDF Tools** and choose Install.

**Self-hosted, by package name:** Settings → Community nodes → Install → `n8n-nodes-quickpdf`.

Already installed? Update under Settings → Community nodes to get the seven operations added in 0.3.0. Workflows built with earlier versions keep working without changes.

## Set up

1. [Create an API key](https://quickpdftools.net/developers/#keys) after signing in. Keys start with `qpdf_live_`.
2. In n8n, add a **Quick PDF Tools API** credential and paste the key. The credential's Test button checks it.
3. Place the node after any step that outputs a file as binary data, or anywhere for the HTML, URL and Markdown operations, pick an operation and run it.

### Parameters

| Parameter | Used by | Meaning |
|-----------|---------|---------|
| Operation | all | One of the eighteen operations above |
| Binary Property | operations that take a file | Field that holds the input file (default `data`). For Merge and Convert Image to PDF with several fields: a list such as `data,data2`, or a pattern such as `attachment_*` for every PDF (or image) attachment |
| Take PDFs From | Merge | **All Incoming Items** merges one PDF per item into a single output item. **Several Fields on Each Item** merges the binary fields you list, per item |
| Take Images From | Convert Image to PDF | **Fields on Each Item** (default) makes one PDF per item from the fields you list. **All Incoming Items** puts one image per item into a single PDF |
| HTML, Markdown, URL | the three text conversions | What to print. Map it from an earlier node with an expression, for example an HTML template filled by an Edit Fields or Code node |
| Paper Size, Orientation, Margin, Print Background | HTML, URL, Markdown | A3, A4, A5, Legal or Letter; portrait or landscape; margin as in CSS, such as `10mm` or `0.5in 1in` |
| More Options | HTML, URL, Markdown | Header and footer HTML (the classes `pageNumber`, `totalPages`, `date`, `title` and `url` are filled in), print or screen styles, scale, and extra time to wait before printing |
| Output File Name | HTML, URL, Markdown | Name of the PDF, for example `invoice-{{ $json.number }}` |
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
| Return Files As | Split, Render to Image | **ZIP File** (default) gives one item with a ZIP. **One Item per File** gives each part or page image as its own item |
| Output Binary Property | operations that return a file | Field the result is written to (default `data`) |

## What each operation returns

Every output item keeps the JSON of the incoming item and adds a `quickPdf` object with the operation, the result's file name, type and size.

| Operation | Result |
|-----------|--------|
| Convert HTML, URL or Markdown to PDF | One PDF with the name you set in Output File Name (default `document.pdf`). Up to 100 pages |
| Convert Office File to PDF | One PDF named after the input, for example `quote.docx` gives `quote.pdf` |
| Convert Image to PDF | One PDF named after the first image, or `images.pdf` when all incoming items are joined |
| Compress | One PDF, `<name>-compressed.pdf`, never larger than the input. `json.quickPdf` also has `originalBytes` and `savedPercent` |
| OCR | One PDF, `<name>-ocr.pdf`, that looks the same and has selectable text. Up to 20 pages, English |
| Merge | One PDF, `merged.pdf` |
| Split | A ZIP with one PDF per page or range, `<name>-split.zip`. With One Item per File: one item per part, for example `report-part-001-p1-2.pdf`. Up to 100 parts per request |
| Extract Pages, Delete Pages, Rotate, Unlock, Protect, Repair | One PDF, named after the input, for example `report-rotated.pdf` |
| Extract Text, plain | The text in `json.text`, and `json.textFound`. Pages are separated by a form feed character |
| Extract Text, JSON | `json.pages` (one entry per page), `json.pageCount` and `json.textFound` |
| Render to Image, one page | The image itself, for example `report-page-2.png` |
| Render to Image, several pages | A ZIP of images, `<name>-pages.zip`. With One Item per File: one item per page, for example `report-page-002.png`. Up to 20 pages per request |
| Get Info | `json.info` with `pages`, `pageSizes`, `encrypted`, `metadata` and more. The input file is passed through untouched |

To loop over the parts of a Split or the pages of Render to Image, set **Return Files As** to One Item per File. Every item carries its position in `json.quickPdf.index` and the total in `json.quickPdf.count`.

Scanned PDFs have no text layer, so Extract Text returns `textFound: false` for them. Run them through the OCR operation first.

The conversions, Compress and OCR can take from a second to a minute or two for a large file. The node waits for the result, so the next node always gets the finished PDF.

Page lists are forgiving: `1-3,7`, `1 - 3, 7` and one number per line all mean the same.

## Recipes

**Invoice PDF from a template.** Edit Fields or Code node that builds the HTML with `{{ $json.customer }}` and the line items → Quick PDF Tools, Convert HTML to PDF, Output File Name `invoice-{{ $json.number }}` → Gmail, send with the attachment. One PDF per incoming item.

**Shrink a scan before emailing it.** Google Drive download → Quick PDF Tools, Compress → If `{{ $json.quickPdf.bytes < 10000000 }}` → Gmail. Use Strong, or turn on Greyscale, when Balanced is not small enough.

**Read a scanned document with AI.** Quick PDF Tools, OCR → Quick PDF Tools, Extract Text → your AI node with `{{ $json.text }}`.

**Photos of receipts into one PDF.** Telegram or WhatsApp trigger that gives one photo per item → Quick PDF Tools, Convert Image to PDF, Take Images From All Incoming Items → one item with `images.pdf`.

**Word to PDF before sending.** OneDrive or Google Drive download of a `.docx` → Quick PDF Tools, Convert Office File to PDF → Quick PDF Tools, Protect → send.

**AI summary as a PDF.** AI node that writes Markdown → Quick PDF Tools, Convert Markdown to PDF with `{{ $json.output }}` → store or send.

**Merge email attachments into one PDF.** Gmail Trigger (download attachments) → Quick PDF Tools, Merge, Several Fields on Each Item, Binary Property `attachment_*` → send or store `merged.pdf`. Attachments that are not PDFs are left out.

**Merge files from several items.** Any nodes that give one PDF per item → Quick PDF Tools, Merge, All Incoming Items → one item with `merged.pdf`.

**Read a locked bank statement with AI.** Google Drive download → Quick PDF Tools, Unlock → Quick PDF Tools, Extract Text → your AI node with `{{ $json.text }}`.

**Route documents by size or state.** Quick PDF Tools, Get Info → If `{{ $json.info.encrypted }}` or `{{ $json.info.pages > 10 }}` → different branches.

**Preview image for a chat message.** Quick PDF Tools, Render to Image, Pages `1`, JPG → Slack or Telegram with the image attached.

**Split a scanned batch.** Quick PDF Tools, Split, Page Ranges `1-2,3-4,5-6`, Return Files As One Item per File → one item per document, ready for a loop or an upload node.

**Unlock only what is locked.** Quick PDF Tools, Get Info → If `{{ $json.info.encrypted }}` → Quick PDF Tools, Unlock on the true branch → both branches continue to the same next node.

Importable examples:

- [Invoice PDF from an HTML template](./workflows/html-invoice-to-pdf.json): sample invoice fields, Convert HTML to PDF with a page-number footer, then Protect.
- [Page count, first page and its text](./workflows/extract-first-page-text.json): Get Info, Extract Pages and Extract Text on a public sample file.
- [Quick test](./workflows/demo-verification.json): checks the install, the credential and one Unlock.
- [Unlock before OCR](https://quickpdftools.net/developers/oss/workflows/unlock-before-ocr-quickpdf-node.json): Google Drive download, password rule, Unlock, then your OCR or AI step.

Import with Workflows → Import from File. Sample files: [`five-pages.pdf`](https://quickpdftools.net/developers/oss/fixtures/five-pages.pdf) and [`locked.pdf`](https://quickpdftools.net/developers/oss/fixtures/locked.pdf), a synthetic file with the password `secret123`.

## Errors

The node shows the API's own message and adds a hint where there is something you can change:

| Status | Meaning | What to do |
|--------|---------|------------|
| 400 | The request is not usable: not a PDF, a wrong password, a page list the file does not have | Check the input file and the parameters |
| 401 | The API key was not accepted | Check the credential or create a new key |
| 413 | The file or the result is over the size limit of your tier | Use a smaller file or a higher tier |
| 429, limit reached | The account has used its hourly or daily allowance | Wait for the window to reset or move to a higher tier |
| 429, busy | The service is handling other files, or your account already has as many conversions running as its tier allows; this does not count against your allowance | The node waits and tries again three times by itself. If it still fails, turn on Retry On Fail in the node settings |

A locked PDF tells you to run Unlock first, and a damaged one to try Repair. Convert URL to PDF only opens public web addresses: addresses inside a private network are refused.

To keep a workflow running when one file fails, set **On Error** to Continue in the node settings. The failed item keeps its data and its file and gets an `error` field, so an error branch can still work with it.

## Limits and plans

Limits apply per account, across all of its API keys. Each run of the node on one item is one request. Merge is one request for the whole set of files, and the file size limit applies to those files together.

| Tier | Requests per hour | Requests per day | Max file size | Conversions at a time |
|------|-------------------|------------------|---------------|-----------------------|
| Included | 5 | 10 | 15 MiB | 1 |
| Automation | 120 | 3,000 | 15 MiB | 3 |
| Pipeline | 300 | 15,000 | 25 MiB | 10 |

The Included tier comes with every account. A new account also gets 200 extra requests during its first 14 days, so there is room to build and test a workflow before choosing a tier. Every operation counts as one request, whatever the size of the file. "Conversions at a time" covers the HTML, URL, Markdown and Office conversions, Compress and OCR; one node works through its items one after another, so it stays within that by itself. Prices are on the [plans page](https://quickpdftools.net/plans/).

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

`npm run test:operations` runs all eighteen operations of the built node against an API you point it at, and `npm run test:jobs` checks how the node waits for a conversion, with no API needed. See [docs/local-testing.md](./docs/local-testing.md) for that and for a local n8n in Docker, [CONTRIBUTING.md](./CONTRIBUTING.md) for how to propose a change, and [docs/releasing.md](./docs/releasing.md) for how a release reaches npm. Changes per version are in the [changelog](./CHANGELOG.md).

## Support

- Bugs and requests for this node: [GitHub issues](https://github.com/ricksr/n8n-nodes-quickpdf/issues)
- Account, billing and API questions: [quickpdftools.net/contact.html](https://quickpdftools.net/contact.html)
- Security reports: see [SECURITY.md](./SECURITY.md)

## License

MIT. See [LICENSE](./LICENSE).
