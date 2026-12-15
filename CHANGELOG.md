# Changelog

All notable changes to `n8n-nodes-quickpdf` are listed here. Versions follow [semantic versioning](https://semver.org/).

## 0.3.0 (2026-12-15)

Seven new operations: the node now makes PDFs as well as changing them. Workflows built with earlier versions keep working without changes.

### Added

- **Convert HTML to PDF**, **Convert URL to PDF** and **Convert Markdown to PDF**: printed with a real browser engine, with paper size, orientation, margins, header and footer, print or screen styles, scale and an output file name. No binary input is needed, so the node can sit anywhere in a workflow.
- **Convert Office File to PDF**: Word, Excel and PowerPoint files (docx, doc, xlsx, xls, pptx, ppt).
- **Convert Image to PDF**: 1 to 20 JPEG or PNG images, one page each, from several fields of one item or from all incoming items.
- **Compress**: three levels and a greyscale switch. Text, fonts, links and form fields stay as they are, and the result is never larger than the input. `json.quickPdf` reports `originalBytes` and `savedPercent`.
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
- Output items carry the result's file name, type and size in `json.quickPdf`.

## 0.1.6 (2026-12-14)

- Clearer README, more search aliases in the n8n nodes panel, and a "request limit reached" message when the API answers 429.

## 0.1.5 (2026-11-15)

- First verified release: Unlock, Protect and Repair. Published from GitHub Actions with npm provenance.

## 0.1.0 to 0.1.4

- Initial releases while the package went through n8n verification: Resource and Operation parameters, author email, and removal of runtime dependencies.
