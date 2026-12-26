# Changelog

All notable changes to `n8n-nodes-pdfcog` are listed here. Versions follow [semantic versioning](https://semver.org/).

## 0.7.0 (unreleased)

### Added

- **Read Invoice** (Document resource): reads an invoice PDF into `fields` (invoice number, invoice and due date, PO number, bill-to, and subtotal, tax, shipping, discount and total as amount with currency), `items` (one entry per line item: description, quantity, unit price, amount) and `checks`, a to-the-cent check that the line items add up to the printed totals. `checks.passed` is `true`, `false`, or `null` when it could not be verified. No AI: it runs the API's built-in invoice template, so the same file gives the same answer. Scanned invoices of up to 10 pages are read by OCR on the service. Additional Options: Pages, and the idempotency settings every operation has.
- Search words for the node: invoice, extract invoice, invoice OCR, line items, read invoice, invoice parser, invoice to json.
- A hint for the `no_text_layer` error (more scanned pages than the service reads).
- Recipe "Invoice PDF to rows, with a totals check" in the README.

### Docs

- README section "Use with AI agents": which operations work as an AI Agent tool, and how to give an agent files by link with the MCP Client Tool and the hosted PDFCog MCP server.

### Changed

- Gallery template **Extract invoice data from PDFs into Google Sheets** now uses Read Invoice instead of Extract Text and hand-written patterns: one row per invoice with number, dates, bill-to, amounts, currency and the totals check (rows that did not pass say Needs review), and one row per line item on a second tab. It needs 0.7.0 or later.
- No existing operation, parameter, node or credential name changed. Workflows built with 0.6.x run as before.

### Tests

- `npm run test:jobs` checks the request Read Invoice sends and what it puts on the item against answers the real API gave, kept in `fixtures/` with their PDFs. `npm run test:operations` has four Read Invoice checks, and takes a word to run only the checks that contain it.
- `scripts/local-api.mjs` signs up with an email address, which the API now requires.

## 0.6.1

- Repository renamed to `ricksr/n8n-nodes-pdfcog`; package.json, README and docs point to the new repository and package. No code changes.

## 0.6.0 (2026-12-21)

First release as `n8n-nodes-pdfcog`. n8n asked for PDFCog to be a new package, because the rename in 0.5.0 would break existing workflows of the verified `n8n-nodes-quickpdf` node. Same node and operations as 0.5.1; the entries below belong to `n8n-nodes-quickpdf`.

## 0.5.1 (2026-12-16)

- Fixed the help link text of the credential (it read `pdfcogtools.net/developers`; it now reads `pdfcog.com/dashboard`) and a wrong package keyword. No other changes.

## 0.5.0 (2026-12-15)

**The node is now PDFCog.** The service behind it moved to its own brand, [PDFCog](https://pdfcog.com), with its own accounts and API keys. The npm package keeps its name, `n8n-nodes-quickpdf`, so n8n's verified status and the install path stay the same.

### Breaking

- The node and its credential are now **PDFCog** and **PDFCog API** (internal names `pdfCog` and `pdfCogApi`). Workflows built with 0.4.0 or earlier need the node added again, and credentials created again. The API base is `https://api.pdfcog.com` and keys start with `pdfcog_live_`. Keys of the Quick PDF Tools API do not work. There was no paid use of the old node, so no compatibility layer is kept.
- The result items carry `json.pdfCog` (was `json.quickPdf`).

### Added

- **Convert Template to PDF**: fill an HTML template (Handlebars) with a JSON object and print it, from a template written in the node or one saved on PDFCog. A placeholder with no value stops the item with its name and line, or prints nothing. The 25th operation.
- **Template resource**: Save, List, Get, Update and Delete saved templates.
- **Return a Download Link** and **Link Lifetime** under Additional Options of every operation that returns a file: the result stays on PDFCog and the item carries a temporary address.
- **Callback URL** under Additional Options of the job operations: the node returns the job at once and PDFCog sends a signed webhook when it finishes.
- `npm run test:local` starts a local PDFCog API and runs the whole operations suite against it (`scripts/local-api.mjs`); 173 checks. `npm run test:jobs` gained checks for links, callbacks and templates.

### Changed

- README, icon, credential page and links now point to pdfcog.com. Example workflows load their sample files from this repository.

## 0.4.0 (2026-12-15)

Six new operations for the documents a workflow sends out, and safe retries. Workflows built with earlier versions keep working without changes.

### Added

- **Add Watermark**: text (such as CONFIDENTIAL) or an image (a logo, a stamp, a QR code) read from a second binary field of the item, on every page or the pages you list. Position (nine places or tiled), opacity, rotation, layer over or under the content, font size and colour for text, scale for an image. Text stays text.
- **Add Page Numbers**: your own wording with `{n}` and `{total}`, such as `Page {n} of {total}`, in one of six positions, with a start number, the pages to number, font size, colour and margin.
- **Get Form Fields**: the fillable fields of a PDF form with their names, types, values, options and flags, as one item or, with Split Into Items, one item per field.
- **Fill Form**: values from a field list (with a Checked switch, so checkboxes are sent as true or false) or from a JSON object that an expression can build; Flatten, and Strict to refuse or skip names the form does not have. A misspelt name is answered with the closest real one.
- **Make Barcode**: QR Code and 14 other symbologies (Data Matrix, PDF417, Aztec, Code 128, Code 39, Code 93, EAN-13, EAN-8, UPC-A, UPC-E, ITF-14, Interleaved 2 of 5, GS1-128, Codabar) as PNG, SVG or PDF, with no input file. Scale, quiet zone, bar height and text line for 1D codes, error correction for QR codes, colours, a transparent background and the file name.
- **Read Barcodes**: the barcodes and QR codes in a PDF (up to 20 pages) or a PNG or JPEG image, with their page, type, text and position, as one item or one item per barcode. Filter by type; pages and resolution for PDFs.
- **Idempotency keys.** Every request carries an `Idempotency-Key` made from the execution, the node, the item, the operation and the request itself. Retry On Fail, and a retry after a dropped connection, get the first attempt's result instead of a second job or a second charge. Additional Options on every operation turn it off or set a custom key. The node waits when an earlier attempt is still running (409), says clearly when a custom key was used for a different request (422), and makes a new key when the first attempt's job has expired. Answers from an earlier attempt carry `json.pdfCog.replayed: true`.
- Two importable workflows: [Stamp and number a contract](./workflows/stamp-and-number-a-contract.json) and [Fill a form and stamp a QR code on it](./workflows/fill-form-and-attach-qr-code.json), and the sample form `fixtures/form.pdf`.
- `npm run test:jobs` reads every form the node sends and checks the fields of each new operation, the idempotency header and the 409, 410 and 422 answers (34 checks). `npm run test:operations` covers the new operations against a real API, including the round trips Make Barcode → Read Barcodes and Get Form Fields → Fill Form → Get Form Fields (78 checks).

### Changed

- Every operation now has one "Additional Options" collection, with the idempotency settings. HTML, URL and Markdown keep their existing options there.
- Messages from the API that name an API path now name the node's operation instead, for example Get Form Fields.

## 0.3.0 (2026-12-15)

Seven new operations: the node now makes PDFs as well as changing them. Workflows built with earlier versions keep working without changes.

### Added

- **Convert HTML to PDF**, **Convert URL to PDF** and **Convert Markdown to PDF**: printed with a real browser engine, with paper size, orientation, margins, header and footer, print or screen styles, scale and an output file name. No binary input is needed, so the node can sit anywhere in a workflow.
- **Convert Office File to PDF**: Word, Excel and PowerPoint files (docx, doc, xlsx, xls, pptx, ppt).
- **Convert Image to PDF**: 1 to 20 JPEG or PNG images, one page each, from several fields of one item or from all incoming items.
- **Compress**: three levels and a greyscale switch. Text, fonts, links and form fields stay as they are, and the result is never larger than the input. `json.pdfCog` reports `originalBytes` and `savedPercent`.
- **OCR**: adds a text layer to a scanned PDF (English, up to 20 pages).
- The node waits for conversions that take longer than one request and returns the finished file, so nothing needs a Wait node or a loop.
- `npm run test:jobs`, which checks that waiting against a stand-in API, and 19 more checks in `npm run test:operations`.

### Changed

- "Too many conversions running for this account" is retried like a busy service, up to three times, before it fails the item.
- A file with no extension in its name is sent with the one its type implies, so Office files downloaded without a name convert.
- A pattern in Binary Property (such as `attachment_*`) takes the images for Convert Image to PDF, and the PDFs for Merge.

## 0.2.1 (2026-12-15)

Found by running 0.2.0 through about 150 edge cases and the README recipes in a real n8n.

### Added

- **Return Files As** for Split and Render to Image: One Item per File gives each part or page image as its own item, so no Compression node is needed. ZIP File stays the default.
- Merge with several fields on each item accepts a pattern such as `attachment_*`, which takes every PDF attachment in natural order.
- Extract Text as plain text also sets `textFound`.

### Fixed

- A page list typed with spaces or one number per line, such as `1 2`, was read as page 12. Spaces, new lines and semicolons now separate pages, dashes pasted from documents work, and `all` means every page.
- With On Error set to Continue, the failed item lost its data and its file. It now keeps both and gets an `error` field.
- A busy service (429 `server_busy`) was reported as "request limit reached" and failed the item. The node now waits and sends the request again up to three times, and only then says the service is busy.
- Errors for a locked or damaged PDF pointed to API paths. They now name the Unlock and Repair operations.
- Splitting into more than 100 files was explained as a file size problem. It now says to fill in Page Ranges.
- A Binary Property with a stray space, an empty Output Binary Property, an API Base URL ending in `/` or `/api/v1`, and an API key pasted with a space or line break no longer fail.
- Angle and Resolution (DPI) set by an expression are checked in the node, with a message that names the parameter.

### Verification

- 0.2.0 failed the scan n8n runs before it verifies a release (items created without `pairedItem`, one action label), so n8n would not have offered it. 0.2.1 passes, and the scan now runs in CI.

### Docs

- Two README recipes did not work as written (attachments through Split Out, ZIP through Compression into separate items). Both are replaced with steps that were run in n8n.

## 0.2.0 (2026-12-15)

Eight new operations. Workflows built with 0.1.x keep working without changes.

### Added

- **Merge**: join 2 to 20 PDFs into one. Takes one PDF per incoming item, or several binary fields on each item.
- **Split**: one file per page or per page range, returned as a ZIP.
- **Extract Pages** and **Delete Pages**, with page lists such as `1-3,7`.
- **Rotate**: all pages or the pages you list, by 90, 180 or 270 degrees.
- **Extract Text**: plain text in `json.text`, or JSON per page.
- **Render to Image**: PNG or JPG at 30 to 200 DPI. One page returns the image, several return a ZIP.
- **Get Info**: page count, page sizes, encryption status and document properties in `json.info`.
- `npm run test:operations`, which runs every operation of the built node against an API.

### Fixed

- Input files are now read through n8n's binary data helper. Versions up to 0.1.6 read the item directly, which fails with "Bad request" when n8n keeps binary data on disk or in S3, as n8n Cloud does.

### Changed

- Errors now show the API's own message, with a hint for a wrong key, a used-up allowance, a file over the size limit and a wrong API Base URL.
- A missing input file, password or page list fails with a message that names the parameter.
- The credential's Test button now checks the key itself. It used to pass for any key.
- Output items carry the result's file name, type and size in `json.pdfCog`.

## 0.1.6 (2026-12-14)

- Clearer README, more search aliases in the n8n nodes panel, and a "request limit reached" message when the API answers 429.

## 0.1.5 (2026-11-15)

- First verified release: Unlock, Protect and Repair. Published from GitHub Actions with npm provenance.

## 0.1.0 to 0.1.4

- Initial releases while the package went through n8n verification: Resource and Operation parameters, author email, and removal of runtime dependencies.
