# Releasing

Releases are published to npm by GitHub Actions (`.github/workflows/publish.yml`) with npm provenance. n8n requires provenance for verified community nodes, so do not run `npm publish` from a laptop.

## Release a version

1. Set the new version in `package.json` and `package-lock.json`, and add its section to `CHANGELOG.md`.
2. Run `npm run build` and `npm run validate`, then commit the source and `dist/` together and merge to `main`.
3. Tag the merge commit with the bare version number, without a `v`, and push the tag:

   ```bash
   git checkout main && git pull
   git tag 0.2.0
   git push origin 0.2.0
   ```

   Or run it by hand: GitHub → Actions → **publish** → **Run workflow** on `main`.
4. Check the result: `npm view n8n-nodes-pdfcog version`, and the provenance badge on the [npm page](https://www.npmjs.com/package/n8n-nodes-pdfcog).

n8n picks up new versions of a verified node after its own review. Until then, n8n instances keep offering the last reviewed version. See [n8n-verification.md](./n8n-verification.md) for the checks n8n runs and the mistakes earlier versions made.

## How the workflow signs in to npm

Either of these, set up once:

- **Trusted publisher (no secret to keep):** on npm, package Settings → Trusted Publishers → GitHub Actions, with owner `ricksr`, repository `n8n-nodes-quickpdf`, workflow `publish.yml` and no environment.
- **Token:** a granular npm token with read and write access to this package, saved as the repository secret `NPM_TOKEN`.

npm offers Trusted Publishers only for a package that already exists, so the first publish of `n8n-nodes-pdfcog` needs the token.

A publish run that fails with `ENEEDAUTH` means neither is in place.

## Before tagging

- `npm view n8n-nodes-pdfcog dependencies` must stay empty: verified nodes may not have runtime dependencies. `npm run validate` checks this.
- `npm run scan` runs n8n's own scan on the working tree, and CI runs it on every pull request. It must pass: n8n does not offer a version that fails it, even though npm accepts the publish. 0.2.0 was published with six scan errors (missing `pairedItem` on returned items, one action label) and was never offered by n8n; 0.2.1 fixed them.
- After publishing, `npx @n8n/scan-community-package n8n-nodes-pdfcog` repeats the scan against npm, including the provenance check.
- The `author.email` in `package.json` must match the npm maintainer email, or the n8n Creator Portal cannot match the package to its author.
