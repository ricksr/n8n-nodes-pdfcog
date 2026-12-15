# Security

## Supported versions

Fixes are released for the latest version on npm. Update under Settings → Community nodes in n8n.

## Report a vulnerability

Please do not open a public issue for a security problem.

Report it privately through the contact form at [quickpdftools.net/contact.html](https://quickpdftools.net/contact.html) with "Security" in the subject. If the [Security tab](https://github.com/ricksr/n8n-nodes-quickpdf/security) of this repository offers "Report a vulnerability", you can use that instead. Include what you found, how to reproduce it and which version you used. You will get an answer within a few working days.

This covers the n8n node in this repository and the Quick PDF Tools API it calls.

## How the node handles your data

- The API key is stored by n8n as a credential and sent only to the API Base URL of that credential, in the `Authorization` header.
- PDFs are uploaded over HTTPS, processed in a temporary directory and deleted after the response.
- The node has no runtime dependencies and reads no environment variables or files from the n8n host.
- Releases are built and published by GitHub Actions with [npm provenance](https://docs.npmjs.com/generating-provenance-statements), so each version on npm links back to the commit it was built from.
