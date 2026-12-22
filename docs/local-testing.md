# Local testing

Three layers, fastest first.

## 1. Build check (no API, no n8n)

```bash
npm install --ignore-scripts
npm run build
npm run validate     # files, operations and the rules for verified nodes
npm run test:demo    # shape of workflows/demo-verification.json
```

## 2. Every operation against an API (no n8n)

`npm run test:operations` loads the built node from `dist/`, gives it small PDFs it generates itself (and `fixtures/form.pdf` for the form operations), and sends real requests: all twenty-six operations, both Merge modes, several items, files that n8n keeps on disk, the round trips Make Barcode → Read Barcodes and Get Form Fields → Fill Form → Get Form Fields, idempotent retries, and the error paths (wrong key, bad page list, missing file, Continue On Fail).

```bash
export PDFCOG_API_KEY='pdfcog_live_…'
export PDFCOG_API_BASE='http://127.0.0.1:8801'   # optional, default is the live API
npm run test:operations
```

The run makes about 150 requests (about 230 when the API answers every job with 202), and the conversions, Compress, OCR, Add Watermark, Add Page Numbers, Fill Form and Read Barcodes need the API's worker to be running. To check that the node follows jobs, run it a second time against an API started with `API_V1_JOB_WAIT_MS=1`, which makes every job answer 202. Set `PDFCOG_TEST_URL` to a public page to include Convert URL to PDF on a real address. The Included tier allows 5 an hour, so use a key on a paid tier or point `PDFCOG_API_BASE` at a local or staging API. Without a key the test skips. A word after the script name runs only the checks whose name contains it: `node scripts/test-operations.mjs invoice`.

`npm run test:local` does the same against a PDFCog API it starts on this machine (`scripts/local-api.mjs`): it needs a checkout of the pdfcog repo next to this one with `npm ci` run in `server/`, a Postgres database in `DATABASE_URL`, and the tools the worker uses (qpdf, pdfplumber and Tesseract for Read Invoice).

`npm run test:jobs` needs no API and no key: a stand-in inside the script answers a conversion with a job, a failed job, "busy", a JSON job result, and the idempotency answers 409, 410 and 422, and the checks follow what the node does with each. For Read Invoice it answers with answers the real API gave, kept in `fixtures/*.response.json` next to the PDF each was read from: the two sample invoices of pdfcog.com, and three recorded from a local API (line items that do not add up, a scan that is no invoice, an invoice without a subtotal). When the API changes what it returns, record them again rather than editing them by hand. It also reads every form the node sends, so the fields of each operation and the `Idempotency-Key` header are checked there.

`npm run test:e2e` is the short version: one Unlock of `fixtures/locked.pdf` (password `secret123`), the same path as the demo workflow.

## 3. Real n8n in Docker

```bash
npm run n8n:local
```

Open http://localhost:5678, import a workflow from `workflows/`, add a **PDFCog API** credential and run it. The package is mounted through `N8N_CUSTOM_EXTENSIONS`, so there is no community install step. Rebuild and restart the container after a code change.

Stop it with `docker compose -f docker-compose.n8n.yml down`.

n8n Cloud keeps binary data on disk, not in memory. To test the same way locally, add `N8N_DEFAULT_BINARY_DATA_MODE=filesystem` to the environment in `docker-compose.n8n.yml`.

To record the demo video n8n asks for during verification, use this layer and follow [demo-video.md](./demo-video.md).
