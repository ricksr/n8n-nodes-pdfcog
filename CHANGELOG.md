# Changelog

All notable changes to `n8n-nodes-quickpdf` are listed here. Versions follow [semantic versioning](https://semver.org/).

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
