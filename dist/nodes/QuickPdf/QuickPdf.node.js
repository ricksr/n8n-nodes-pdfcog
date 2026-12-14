"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuickPdf = void 0;
const n8n_workflow_1 = require("n8n-workflow");
/** HTTP status of a failed request, whichever shape the n8n helper threw. */
function httpStatusOf(error) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
    const e = error;
    const raw = (_j = (_g = (_e = (_c = (_b = (_a = e === null || e === void 0 ? void 0 : e.httpCode) !== null && _a !== void 0 ? _a : e === null || e === void 0 ? void 0 : e.statusCode) !== null && _b !== void 0 ? _b : e === null || e === void 0 ? void 0 : e.status) !== null && _c !== void 0 ? _c : (_d = e === null || e === void 0 ? void 0 : e.response) === null || _d === void 0 ? void 0 : _d.status) !== null && _e !== void 0 ? _e : (_f = e === null || e === void 0 ? void 0 : e.response) === null || _f === void 0 ? void 0 : _f.statusCode) !== null && _g !== void 0 ? _g : (_h = e === null || e === void 0 ? void 0 : e.cause) === null || _h === void 0 ? void 0 : _h.status) !== null && _j !== void 0 ? _j : (_l = (_k = e === null || e === void 0 ? void 0 : e.cause) === null || _k === void 0 ? void 0 : _k.response) === null || _l === void 0 ? void 0 : _l.status;
    return Number(raw) || 0;
}
class QuickPdf {
    constructor() {
        this.description = {
            displayName: "Quick PDF Tools",
            name: "quickPdf",
            icon: {
                light: "file:quickpdf.svg",
                dark: "file:quickpdf.dark.svg",
            },
            group: ["transform"],
            version: [1],
            subtitle: '={{$parameter["operation"]}}',
            description: "Unlock, password-protect and repair PDFs. Works on n8n Cloud, no qpdf needed.",
            defaults: { name: "Quick PDF" },
            usableAsTool: true,
            inputs: ["main" /* NodeConnectionType.Main */],
            outputs: ["main" /* NodeConnectionType.Main */],
            credentials: [{ name: "quickPdfApi", required: true }],
            properties: [
                {
                    displayName: "Resource",
                    name: "resource",
                    type: "options",
                    noDataExpression: true,
                    options: [
                        {
                            name: "Document",
                            value: "document",
                            description: "PDF file operations via Quick PDF Tools API",
                        },
                    ],
                    default: "document",
                    required: true,
                },
                {
                    displayName: "Operation",
                    name: "operation",
                    type: "options",
                    noDataExpression: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                        },
                    },
                    options: [
                        { name: "Unlock", value: "unlock", action: "Unlock a PDF with a known password" },
                        { name: "Protect", value: "protect", action: "Encrypt a PDF with a password" },
                        { name: "Repair", value: "repair", action: "Repair damaged PDF structure" },
                    ],
                    default: "unlock",
                    required: true,
                },
                {
                    displayName: "Binary Property",
                    name: "binaryPropertyName",
                    type: "string",
                    default: "data",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                        },
                    },
                    description: "Input PDF binary field from the previous node",
                },
                {
                    displayName: "Password",
                    name: "password",
                    type: "string",
                    typeOptions: { password: true },
                    default: "",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["unlock", "protect"],
                        },
                    },
                    description: "Password for unlock or protect",
                },
                {
                    displayName: "Output Binary Property",
                    name: "outputBinaryPropertyName",
                    type: "string",
                    default: "data",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                        },
                    },
                    description: "Where to write the resulting PDF bytes",
                },
            ],
        };
    }
    async execute() {
        var _a, _b;
        const items = this.getInputData();
        const returnData = [];
        const credentials = await this.getCredentials("quickPdfApi");
        const apiBase = String(credentials.apiBase || "https://api.quickpdftools.net").replace(/\/$/, "");
        for (let i = 0; i < items.length; i++) {
            try {
                const resource = this.getNodeParameter("resource", i);
                if (resource !== "document") {
                    throw new n8n_workflow_1.NodeApiError(this.getNode(), { message: `Unknown resource "${resource}"` });
                }
                const operation = this.getNodeParameter("operation", i);
                const binaryPropertyName = this.getNodeParameter("binaryPropertyName", i);
                const outputBinaryPropertyName = this.getNodeParameter("outputBinaryPropertyName", i);
                const binary = (_a = items[i].binary) === null || _a === void 0 ? void 0 : _a[binaryPropertyName];
                if (!(binary === null || binary === void 0 ? void 0 : binary.data)) {
                    throw new n8n_workflow_1.NodeApiError(this.getNode(), {
                        message: `No binary data on property "${binaryPropertyName}"`,
                    });
                }
                const buffer = Buffer.from(binary.data, "base64");
                const form = new FormData();
                const mime = binary.mimeType || "application/pdf";
                form.append("file", new Blob([new Uint8Array(buffer)], { type: mime }), binary.fileName || "document.pdf");
                if (operation !== "repair") {
                    const password = this.getNodeParameter("password", i);
                    if (!password) {
                        throw new n8n_workflow_1.NodeApiError(this.getNode(), { message: "Password is required for this operation" });
                    }
                    form.append("password", password);
                }
                const response = await this.helpers.httpRequestWithAuthentication.call(this, "quickPdfApi", {
                    method: "POST",
                    url: `${apiBase}/api/v1/pdf/${operation}`,
                    body: form,
                    encoding: "arraybuffer",
                    returnFullResponse: true,
                    json: false,
                });
                const statusCode = Number(response.statusCode || 0);
                const body = Buffer.isBuffer(response.body)
                    ? response.body
                    : Buffer.from(response.body);
                const contentType = String(((_b = response.headers) === null || _b === void 0 ? void 0 : _b["content-type"]) || "").toLowerCase();
                if (statusCode >= 400 || contentType.includes("application/json")) {
                    let message = `Quick PDF API error (${statusCode || "unknown"})`;
                    try {
                        const j = JSON.parse(body.toString("utf8"));
                        message = j.error || j.code || message;
                    }
                    catch {
                        /* non-JSON body */
                    }
                    throw new n8n_workflow_1.NodeApiError(this.getNode(), { message });
                }
                const outName = operation === "unlock"
                    ? (binary.fileName || "document.pdf").replace(/\.pdf$/i, "-unlocked.pdf")
                    : operation === "protect"
                        ? (binary.fileName || "document.pdf").replace(/\.pdf$/i, "-protected.pdf")
                        : (binary.fileName || "document.pdf").replace(/\.pdf$/i, "-repaired.pdf");
                returnData.push({
                    json: {
                        ...items[i].json,
                        quickPdf: { resource, operation, apiBase, bytes: body.length },
                    },
                    binary: {
                        ...(items[i].binary || {}),
                        [outputBinaryPropertyName]: await this.helpers.prepareBinaryData(body, outName, "application/pdf"),
                    },
                    pairedItem: { item: i },
                });
            }
            catch (error) {
                if (this.continueOnFail()) {
                    returnData.push({ json: { error: error.message }, pairedItem: { item: i } });
                    continue;
                }
                if (httpStatusOf(error) === 429) {
                    throw new n8n_workflow_1.NodeApiError(this.getNode(), error, {
                        message: "Quick PDF Tools request limit reached",
                        description: "This API key has used its hourly or daily request allowance. Wait for the window to reset, or move to a higher tier at https://quickpdftools.net/plans/",
                        httpCode: "429",
                    });
                }
                throw new n8n_workflow_1.NodeApiError(this.getNode(), error);
            }
        }
        return [returnData];
    }
}
exports.QuickPdf = QuickPdf;
