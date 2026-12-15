# Contributing

Thanks for taking the time. Bug reports, ideas and pull requests are welcome.

## Report a bug or ask for an operation

Open a [GitHub issue](https://github.com/ricksr/n8n-nodes-quickpdf/issues/new/choose). For a bug, the most useful things are your n8n version, the version of this package, the operation, and the error text from the node. Please do not attach confidential PDFs or paste API keys.

Problems with an account, billing or the API itself go to [quickpdftools.net/contact.html](https://quickpdftools.net/contact.html). Security problems go through [SECURITY.md](./SECURITY.md).

## Make a change

```bash
git clone https://github.com/ricksr/n8n-nodes-quickpdf.git
cd n8n-nodes-quickpdf
npm install --ignore-scripts
npm run build
npm run validate
```

- Source is in `nodes/` and `credentials/` (TypeScript). `dist/` is the build output and is committed, so run `npm run build` and commit `dist/` together with your source change. CI fails when they differ.
- Test against an API with `npm run test:operations` and in a real n8n with `npm run n8n:local`. Both are described in [docs/local-testing.md](./docs/local-testing.md).
- Add a line to [CHANGELOG.md](./CHANGELOG.md) under the next version.

## Rules that keep the node verified

n8n reviews verified community nodes, and a release that breaks one of these is rejected:

- `npm run scan` passes. It is the scan n8n runs on every release, and CI runs it too.
- No runtime `dependencies` in `package.json`. Only `peerDependencies` on `n8n-workflow`.
- Every item the node returns carries `pairedItem`, written in the object itself where the item is created.
- The node keeps the Resource and Operation parameters, and Operation stays required.
- The node reads parameters and credentials only: no environment variables, no files on the host.
- Releases are published from GitHub Actions with npm provenance, never from a laptop.

## Keep existing workflows working

People have this node in saved workflows. Do not rename or remove an operation value (`unlock`, `merge` and so on), a parameter name (`binaryPropertyName`, `password`, `pages`) or the credential name `quickPdfApi`. New parameters need a default that keeps the old behaviour.

## Adding an operation

Each operation maps to one endpoint of the [Quick PDF Tools API](https://quickpdftools.net/developers/). To add one: add its entry to `OPERATIONS` in `nodes/QuickPdf/QuickPdf.node.ts`, its option and parameters in the node description, a check in `scripts/test-operations.mjs`, its value in `scripts/validate-build.mjs`, and a row in the README.
