# Quick PDF Tools for n8n

**Unlock, password-protect and repair PDFs inside n8n workflows.** A verified community node that works on n8n Cloud and self-hosted n8n. The PDF work runs on the [Quick PDF Tools API](https://quickpdftools.net/developers/), so your n8n host does not need `qpdf`.

Guide and example workflows: **https://quickpdftools.net/developers/n8n/**

## What it does

| Operation | What happens | Typical use |
|-----------|--------------|-------------|
| **Unlock** | Removes the password from a PDF when you supply the correct one | Before OCR or an AI step that cannot read encrypted bank statements, payslips or invoices |
| **Protect** | Adds a password with AES-256 encryption | Before emailing generated invoices, reports or contracts |
| **Repair** | Rebuilds a damaged PDF structure where it can be recovered | When a later node fails on a broken file |

The node can also be used as a tool by n8n's AI Agent node.

## Install

**n8n Cloud and self-hosted:** open the nodes panel, search for **Quick PDF Tools** and choose Install.

**Self-hosted, by package name:** Settings → Community nodes → Install → `n8n-nodes-quickpdf`.

## Set up

1. [Create an API key](https://quickpdftools.net/developers/#keys) after signing in. Keys start with `qpdf_live_`.
2. In n8n, add a **Quick PDF Tools API** credential and paste the key.
3. Place the node after any step that outputs a PDF as binary `data`, pick an operation and run it.

| Parameter | Meaning |
|-----------|---------|
| Operation | Unlock, Protect or Repair |
| Binary Property | Input PDF field from the previous node (default `data`) |
| Password | Required for Unlock and Protect |
| Output Binary Property | Where the resulting PDF is written (default `data`) |

## Example workflows

- [Unlock before OCR, with this node](https://quickpdftools.net/developers/oss/workflows/unlock-before-ocr-quickpdf-node.json): Google Drive download, password rule, Unlock, then your OCR or AI step.
- [Quick test](./workflows/demo-verification.json): checks the install, the credential and one unlock.

Import with Workflows → Import from File. Test file: [`locked.pdf`](https://quickpdftools.net/developers/oss/fixtures/locked.pdf), a synthetic sample with the password `secret123`.

## Limits and plans

Limits apply per API key.

| Tier | Requests per hour | Requests per day | Max file size |
|------|-------------------|------------------|---------------|
| Included | 5 | 10 | 15 MiB |
| Automation | 120 | 3,000 | 15 MiB |
| Pipeline | 300 | 15,000 | 25 MiB |

The Included tier comes with every account and is enough to install and test the node. Prices are on the [plans page](https://quickpdftools.net/plans/). When a key reaches its limit the API answers `429` and the node reports "request limit reached".

## Privacy

- Files are processed in a temporary directory and deleted after the response.
- Unlock works with a known password only. Passwords are never guessed or brute-forced.
- Keep real passwords in n8n credentials, not in exported workflow JSON.

## Development

```bash
npm install --ignore-scripts
npm run build
npm run validate
```

Local n8n in Docker and end-to-end tests: [LOCAL_TESTING.md](./LOCAL_TESTING.md). Releases are published from GitHub Actions with npm provenance: [NPM_PUBLISH_SETUP.md](./NPM_PUBLISH_SETUP.md).

## License

MIT. See [LICENSE](./LICENSE).
