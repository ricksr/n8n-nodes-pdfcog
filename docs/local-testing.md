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

`npm run test:operations` loads the built node from `dist/`, gives it small PDFs it generates itself, and sends real requests: all eleven operations, both Merge modes, several items, files that n8n keeps on disk, and the error paths (wrong key, bad page list, missing file, Continue On Fail).

```bash
export QUICKPDF_API_KEY='qpdf_live_…'
export QUICKPDF_API_BASE='http://127.0.0.1:8801'   # optional, default is the live API
npm run test:operations
```

The run makes about 35 requests. The Included tier allows 5 an hour, so use a key on a paid tier or point `QUICKPDF_API_BASE` at a local or staging API. Without a key the test skips.

`npm run test:e2e` is the short version: one Unlock of `fixtures/locked.pdf` (password `secret123`), the same path as the demo workflow.

## 3. Real n8n in Docker

```bash
npm run n8n:local
```

Open http://localhost:5678, import a workflow from `workflows/`, add a **Quick PDF Tools API** credential and run it. The package is mounted through `N8N_CUSTOM_EXTENSIONS`, so there is no community install step. Rebuild and restart the container after a code change.

Stop it with `docker compose -f docker-compose.n8n.yml down`.

n8n Cloud keeps binary data on disk, not in memory. To test the same way locally, add `N8N_DEFAULT_BINARY_DATA_MODE=filesystem` to the environment in `docker-compose.n8n.yml`.

To record the demo video n8n asks for during verification, use this layer and follow [demo-video.md](./demo-video.md).
