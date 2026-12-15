/**
 * A stand-in for n8n that runs the built node (dist/) the way n8n would: it provides the few
 * helpers the node calls, and the HTTP requests are real. Shared by the scripts in this folder.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

const { PdfCog } = require(path.join(root, "dist/nodes/PdfCog/PdfCog.node.js"));
export const node = new PdfCog();

/** A small valid PDF with `pageCount` pages; page n carries the text "<label> page n". */
export function makePdf(pageCount, label = "Sample", { blank = false } = {}) {
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add("");
  const pages = add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids = [];
  for (let n = 1; n <= pageCount; n++) {
    const stream = blank ? "" : `BT /F1 24 Tf 72 720 Td (${label} page ${n}) Tj ET`;
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
      ),
    );
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
  objects[pages - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${pageCount} >>`;

  let out = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}


export const binaryOf = (buffer, fileName, mimeType = "application/pdf") => ({
  data: buffer.toString("base64"),
  fileName,
  mimeType,
});

/**
 * The item shape n8n uses when binary data lives on disk or in S3 (the default on n8n Cloud):
 * `data` names the storage mode and `id` points to the file.
 */
const storedFiles = new Map();
export const storedBinaryOf = (buffer, fileName, mimeType = "application/pdf") => {
  const id = `filesystem-v2:workflows/test/executions/1/binary_data/${storedFiles.size + 1}`;
  storedFiles.set(id, buffer);
  return { data: "filesystem-v2", id, fileName, mimeType };
};

/** The property of that name which the editor would show for these parameters, if any. */
function shownProperty(name, parameters) {
  const valueOf = (key) => {
    if (key in parameters) return parameters[key];
    if (key === "resource") return "document";
    return shownProperty(key, parameters)?.default;
  };
  return node.description.properties.find((property) => {
    if (property.name !== name) return false;
    const { show = {}, hide = {} } = property.displayOptions || {};
    return (
      Object.entries(show).every(([key, allowed]) => allowed.includes(valueOf(key))) &&
      !Object.entries(hide).some(([key, hidden]) => hidden.includes(valueOf(key)))
    );
  });
}

/**
 * @returns `run(parameters, items, options)`, which calls the node's execute() against `apiBase`,
 *   `requests()`, the number of HTTP requests made so far, and `log()`, every request with its
 *   method, URL, request headers, status and response headers.
 *
 * Each run is one n8n execution with its own id, unless `executionId` is given: run twice with the
 * same id to do what n8n's "Retry On Fail" does. `nodeName` and `workflowId` can be set too.
 * `dropResponse(call)` returning true loses that answer after the API has sent it, as a dropped
 * connection would: the request was done on the service, but the node never sees the answer.
 */
export function createRunner({ apiBase, apiKey }) {
  let requests = 0;
  let executions = 0;
  const calls = [];

  async function run(
    parameters,
    items,
    {
      key = apiKey,
      continueOnFail = false,
      executionId = `test-${process.pid}-${Date.now()}-${++executions}`,
      workflowId = "wf-test",
      nodeName = "PDFCog",
      dropResponse = () => false,
    } = {},
  ) {
    const context = {
      getInputData: () => items,
      getNode: () => ({ name: nodeName, type: "n8n-nodes-quickpdf.pdfCog", typeVersion: 1, parameters }),
      getExecutionId: () => executionId,
      getWorkflow: () => ({ id: workflowId, name: "Test workflow", active: false }),
      getCredentials: async () => ({ apiKey: key, apiBase }),
      continueOnFail: () => continueOnFail,
      getNodeParameter(name, _itemIndex, fallback) {
        if (name === "resource") return parameters.resource ?? "document";
        if (name in parameters) return parameters[name];
        // Like n8n: a parameter the editor shows has its default when the user did not set it;
        // one that is hidden for this operation does not exist, and the caller's fallback is used.
        const property = shownProperty(name, parameters);
        if (property) return property.default;
        if (fallback !== undefined) return fallback;
        throw new Error(`Could not get parameter "${name}"`);
      },
      helpers: {
        async httpRequestWithAuthentication(_credentialType, options) {
          requests += 1;
          const headers = { ...(options.headers || {}), Authorization: `Bearer ${key}` };
          // Like n8n: an object body with json: true is sent as JSON.
          const plainObject = options.body && options.json && !(options.body instanceof FormData);
          if (plainObject) headers["Content-Type"] = "application/json";
          const response = await fetch(options.url, {
            method: options.method,
            headers,
            body: plainObject ? JSON.stringify(options.body) : options.body,
          });
          const body = Buffer.from(await response.arrayBuffer());
          calls.push({
            method: options.method,
            url: options.url,
            headers: options.headers || {},
            status: response.status,
            responseHeaders: Object.fromEntries(response.headers),
          });
          if (dropResponse(calls.at(-1))) {
            throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
          }
          if (!response.ok && !options.ignoreHttpStatusErrors) {
            throw Object.assign(new Error(`Request failed with status code ${response.status}`), {
              httpCode: String(response.status),
            });
          }
          // Like n8n: only the body, parsed when JSON was asked for, unless the full response is wanted.
          if (!options.returnFullResponse) return options.json ? JSON.parse(body.toString("utf8")) : body;
          // Like n8n: with json: true and no arraybuffer encoding, a JSON answer is parsed, and an empty one is "".
          const parsed =
            options.json && options.encoding !== "arraybuffer"
              ? body.length && String(response.headers.get("content-type") || "").includes("json")
                ? JSON.parse(body.toString("utf8"))
                : body.toString("utf8")
              : body;
          return { statusCode: response.status, headers: Object.fromEntries(response.headers), body: parsed };
        },
        prepareBinaryData: async (buffer, fileName, mimeType) => binaryOf(buffer, fileName, mimeType),
        // Like n8n: bytes come from the binary data store when the item only carries a reference.
        async getBinaryDataBuffer(itemIndex, field) {
          const binary = items[itemIndex].binary[field];
          return binary.id ? storedFiles.get(binary.id) : Buffer.from(binary.data, "base64");
        },
      },
    };
    const [out] = await node.execute.call(context);
    return out;
  }

  return { run, requests: () => requests, log: () => calls };
}

export const bytesOf = (item, field = "data") => Buffer.from(item.binary[field].data, "base64");
export const isPdf = (buffer) => buffer.subarray(0, 5).toString("latin1") === "%PDF-";
