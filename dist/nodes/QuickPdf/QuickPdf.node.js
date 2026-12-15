"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuickPdf = void 0;
const n8n_workflow_1 = require("n8n-workflow");
const OPERATIONS = {
    deletePages: { path: "delete-pages", result: "pdf", suffix: "-pages-deleted" },
    extractPages: { path: "extract-pages", result: "pdf", suffix: "-extracted" },
    extractText: { path: "to-text", result: "text", suffix: "" },
    getInfo: { path: "info", result: "info", suffix: "" },
    merge: { path: "merge", result: "pdf", suffix: "" },
    protect: { path: "protect", result: "pdf", suffix: "-protected" },
    renderImage: { path: "to-image", result: "image", suffix: "-pages" },
    repair: { path: "repair", result: "pdf", suffix: "-repaired" },
    rotate: { path: "rotate", result: "pdf", suffix: "-rotated" },
    split: { path: "split", result: "zip", suffix: "-split" },
    unlock: { path: "unlock", result: "pdf", suffix: "-unlocked" },
};
const FILE_RESULT_OPERATIONS = [
    "deletePages",
    "extractPages",
    "merge",
    "protect",
    "renderImage",
    "repair",
    "rotate",
    "split",
    "unlock",
];
const KEYS_URL = "https://quickpdftools.net/developers/?utm_source=n8n&utm_medium=node&utm_campaign=error#keys";
const PLANS_URL = "https://quickpdftools.net/plans/?utm_source=n8n&utm_medium=node&utm_campaign=error";
/** HTTP status of a failed request, whichever shape the n8n helper threw. */
function httpStatusOf(error) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
    const e = error;
    const raw = (_j = (_g = (_e = (_c = (_b = (_a = e === null || e === void 0 ? void 0 : e.httpCode) !== null && _a !== void 0 ? _a : e === null || e === void 0 ? void 0 : e.statusCode) !== null && _b !== void 0 ? _b : e === null || e === void 0 ? void 0 : e.status) !== null && _c !== void 0 ? _c : (_d = e === null || e === void 0 ? void 0 : e.response) === null || _d === void 0 ? void 0 : _d.status) !== null && _e !== void 0 ? _e : (_f = e === null || e === void 0 ? void 0 : e.response) === null || _f === void 0 ? void 0 : _f.statusCode) !== null && _g !== void 0 ? _g : (_h = e === null || e === void 0 ? void 0 : e.cause) === null || _h === void 0 ? void 0 : _h.status) !== null && _j !== void 0 ? _j : (_l = (_k = e === null || e === void 0 ? void 0 : e.cause) === null || _k === void 0 ? void 0 : _k.response) === null || _l === void 0 ? void 0 : _l.status;
    return Number(raw) || 0;
}
/** "report.pdf" becomes "report"; a name without ".pdf" is kept whole. */
function baseName(fileName) {
    return (fileName || "document.pdf").replace(/\.pdf$/i, "") || "document";
}
/** The file name the API suggests in Content-Disposition, if any. */
function dispositionFileName(header) {
    const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(String(header || ""));
    return match ? decodeURIComponent(match[1]).trim() : "";
}
/** Plain-language help for the failures a workflow builder can act on. */
function describeFailure(statusCode, code) {
    if (statusCode === 429) {
        return `This account has used its hourly or daily request allowance. Wait for the window to reset, or move to a higher tier at ${PLANS_URL}`;
    }
    if (statusCode === 401) {
        return `The API key was not accepted. Check the Quick PDF Tools credential, or create a key at ${KEYS_URL}`;
    }
    if (statusCode === 403 && code === "forbidden_scope") {
        return `This API key is not allowed to run this operation. Create a new key at ${KEYS_URL}`;
    }
    if (statusCode === 404) {
        return "The API at the credential's base URL does not offer this operation. Check the API Base URL in the credential.";
    }
    if (statusCode === 413) {
        return `The file or the result is over the size limit of this tier. Limits per tier are listed at ${PLANS_URL}`;
    }
    return undefined;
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
            description: "Merge, split, rotate, unlock, protect and repair PDFs, extract pages and text, and render pages to images. Works on n8n Cloud.",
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
                        {
                            name: "Delete Pages",
                            value: "deletePages",
                            description: "Remove the pages you list and keep the rest",
                            action: "Delete pages from a PDF",
                        },
                        {
                            name: "Extract Pages",
                            value: "extractPages",
                            description: "Keep only the pages you list, in the order you list them",
                            action: "Extract pages from a PDF",
                        },
                        {
                            name: "Extract Text",
                            value: "extractText",
                            description: "Read the text of a PDF as plain text or as JSON per page",
                            action: "Extract text from a PDF",
                        },
                        {
                            name: "Get Info",
                            value: "getInfo",
                            description: "Read page count, page sizes, encryption status and document properties",
                            action: "Get info about a PDF",
                        },
                        {
                            name: "Merge",
                            value: "merge",
                            description: "Join 2 to 20 PDFs into one",
                            action: "Merge PDFs into one",
                        },
                        {
                            name: "Protect",
                            value: "protect",
                            description: "Encrypt a PDF with a password (AES-256)",
                            action: "Encrypt a PDF with a password",
                        },
                        {
                            name: "Render to Image",
                            value: "renderImage",
                            description: "Turn pages into PNG or JPG images",
                            action: "Render PDF pages to images",
                        },
                        {
                            name: "Repair",
                            value: "repair",
                            description: "Rebuild the structure of a damaged PDF",
                            action: "Repair damaged PDF structure",
                        },
                        {
                            name: "Rotate",
                            value: "rotate",
                            description: "Turn all pages, or the pages you list, by 90, 180 or 270 degrees",
                            action: "Rotate pages of a PDF",
                        },
                        {
                            name: "Split",
                            value: "split",
                            description: "Cut a PDF into one file per page or per page range, returned as a ZIP",
                            action: "Split a PDF into several files",
                        },
                        {
                            name: "Unlock",
                            value: "unlock",
                            description: "Remove the password from a PDF when you know the password",
                            action: "Unlock a PDF with a known password",
                        },
                    ],
                    default: "unlock",
                    required: true,
                },
                {
                    displayName: "Take PDFs From",
                    name: "mergeSource",
                    type: "options",
                    noDataExpression: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["merge"],
                        },
                    },
                    options: [
                        {
                            name: "All Incoming Items",
                            value: "allItems",
                            description: "One PDF per incoming item, merged in item order into a single output item",
                        },
                        {
                            name: "Several Fields on Each Item",
                            value: "fields",
                            description: "Each item carries its PDFs in several binary fields and gives one merged PDF",
                        },
                    ],
                    default: "allItems",
                },
                {
                    displayName: "Binary Property",
                    name: "binaryPropertyName",
                    type: "string",
                    default: "data",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                        },
                    },
                    hint: "For Merge with several fields on each item, list the fields in merge order, separated by commas",
                    description: "Name of the binary field that holds the input PDF",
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
                    displayName: "Pages",
                    name: "pages",
                    type: "string",
                    default: "",
                    required: true,
                    placeholder: "1-3,7",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["deletePages", "extractPages"],
                        },
                    },
                    description: "Page numbers and ranges separated by commas, for example 1-3,7. The first page is 1.",
                },
                {
                    displayName: "Pages",
                    name: "pages",
                    type: "string",
                    default: "",
                    placeholder: "1-3,7",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["extractText", "renderImage", "rotate"],
                        },
                    },
                    description: "Page numbers and ranges separated by commas, for example 1-3,7. Leave empty for all pages.",
                },
                {
                    displayName: "Page Ranges",
                    name: "pages",
                    type: "string",
                    default: "",
                    placeholder: "1-3,4,5-9",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["split"],
                        },
                    },
                    description: "Each range becomes one file, for example 1-3,4,5-9 gives three files. Leave empty for one file per page.",
                },
                {
                    displayName: "Angle",
                    name: "angle",
                    type: "options",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["rotate"],
                        },
                    },
                    options: [
                        { name: "90° Clockwise", value: "90" },
                        { name: "180°", value: "180" },
                        { name: "270° Clockwise (90° Counterclockwise)", value: "270" },
                    ],
                    default: "90",
                    description: "How far to turn the pages",
                },
                {
                    displayName: "Text Format",
                    name: "textFormat",
                    type: "options",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["extractText"],
                        },
                    },
                    options: [
                        {
                            name: "Plain Text",
                            value: "text",
                            description: "One string in the field \"text\", with a form feed character between pages",
                        },
                        {
                            name: "JSON per Page",
                            value: "json",
                            description: "A \"pages\" list with the text of each page, plus \"pageCount\" and \"textFound\"",
                        },
                    ],
                    default: "text",
                    description: "How the text is returned on the item",
                },
                {
                    displayName: "Keep Layout",
                    name: "keepLayout",
                    type: "boolean",
                    default: false,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["extractText"],
                        },
                    },
                    description: "Whether to keep the visual layout of the page, such as columns and tables, with spaces",
                },
                {
                    displayName: "Image Format",
                    name: "imageFormat",
                    type: "options",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["renderImage"],
                        },
                    },
                    options: [
                        { name: "JPG", value: "jpg" },
                        { name: "PNG", value: "png" },
                    ],
                    default: "png",
                    description: "File type of the rendered pages",
                },
                {
                    displayName: "Resolution (DPI)",
                    name: "dpi",
                    type: "number",
                    typeOptions: { minValue: 30, maxValue: 200 },
                    default: 100,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["renderImage"],
                        },
                    },
                    description: "Dots per inch, from 30 to 200. Higher values give sharper and larger images.",
                },
                {
                    displayName: "Output Binary Property",
                    name: "outputBinaryPropertyName",
                    type: "string",
                    default: "data",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: FILE_RESULT_OPERATIONS,
                        },
                    },
                    hint: "Split returns a ZIP. Render to Image returns the image for one page and a ZIP for several.",
                    description: "Name of the binary field to write the resulting file to",
                },
            ],
        };
    }
    async execute() {
        var _a;
        const items = this.getInputData();
        const returnData = [];
        const credentials = await this.getCredentials("quickPdfApi");
        const apiBase = String(credentials.apiBase || "https://api.quickpdftools.net").replace(/\/$/, "");
        /**
         * The PDF in a binary field of an item, as bytes ready for a multipart form.
         * The bytes are read through n8n's helper, not from `binary.data`: when n8n keeps binary data on
         * disk or in S3 (the default on n8n Cloud), `binary.data` holds only a reference to the file.
         */
        const readPdf = async (itemIndex, field) => {
            var _a;
            const binary = (_a = items[itemIndex].binary) === null || _a === void 0 ? void 0 : _a[field];
            if (!binary) {
                throw new n8n_workflow_1.NodeOperationError(this.getNode(), `No binary data on property "${field}"`, {
                    itemIndex,
                    description: "Check the Binary Property name and that the previous node outputs a file.",
                });
            }
            return { binary, buffer: await this.helpers.getBinaryDataBuffer(itemIndex, field) };
        };
        const appendFile = (form, file) => {
            form.append("file", new Blob([new Uint8Array(file.buffer)], { type: file.binary.mimeType || "application/pdf" }), file.binary.fileName || "document.pdf");
        };
        /** Send the form and return the result body, or throw the API's own error message. */
        const callApi = async (operation, form, itemIndex) => {
            var _a, _b;
            const response = await this.helpers.httpRequestWithAuthentication.call(this, "quickPdfApi", {
                method: "POST",
                url: `${apiBase}/api/v1/pdf/${OPERATIONS[operation].path}`,
                body: form,
                encoding: "arraybuffer",
                returnFullResponse: true,
                ignoreHttpStatusErrors: true,
                json: false,
            });
            const statusCode = Number(response.statusCode || 0);
            const body = Buffer.isBuffer(response.body) ? response.body : Buffer.from(response.body);
            const contentType = String(((_a = response.headers) === null || _a === void 0 ? void 0 : _a["content-type"]) || "").toLowerCase();
            const result = OPERATIONS[operation].result;
            const expectsJson = result === "info" || result === "text";
            if (statusCode >= 400 || (contentType.includes("application/json") && !expectsJson)) {
                let message = `Quick PDF API error (${statusCode || "unknown"})`;
                let code = "";
                try {
                    const parsed = JSON.parse(body.toString("utf8"));
                    message = parsed.error || parsed.code || message;
                    code = parsed.code || "";
                }
                catch {
                    /* non-JSON body */
                }
                if (statusCode === 429)
                    message = "Quick PDF Tools request limit reached";
                throw new n8n_workflow_1.NodeApiError(this.getNode(), { message, code }, {
                    message,
                    description: describeFailure(statusCode, code),
                    httpCode: statusCode ? String(statusCode) : undefined,
                    itemIndex,
                });
            }
            return { body, contentType, fileName: dispositionFileName((_b = response.headers) === null || _b === void 0 ? void 0 : _b["content-disposition"]) };
        };
        /** Turn an API result into the output item for the given source file name. */
        const buildItem = async (operation, resource, result, source, inputFileName, outputField, extra = {}) => {
            var _a;
            const spec = OPERATIONS[operation];
            const meta = { resource, operation, apiBase, bytes: result.body.length, ...extra };
            if (spec.result === "info") {
                const info = JSON.parse(result.body.toString("utf8"));
                return { json: { ...source.json, info, quickPdf: meta }, binary: source.binary };
            }
            if (spec.result === "text") {
                if (result.contentType.includes("application/json")) {
                    const parsed = JSON.parse(result.body.toString("utf8"));
                    return { json: { ...source.json, ...parsed, quickPdf: meta }, binary: source.binary };
                }
                return {
                    json: { ...source.json, text: result.body.toString("utf8"), quickPdf: meta },
                    binary: source.binary,
                };
            }
            const base = baseName(inputFileName);
            let fileName = `${base}${spec.suffix}.pdf`;
            let mimeType = "application/pdf";
            if (spec.result === "zip" || result.contentType.includes("application/zip")) {
                fileName = `${base}${spec.suffix}.zip`;
                mimeType = "application/zip";
            }
            else if (spec.result === "image") {
                const isJpg = result.contentType.includes("image/jpeg");
                mimeType = isJpg ? "image/jpeg" : "image/png";
                // The API names a single rendered page "page-<n>.<ext>"; keep the page number.
                const page = (_a = /page-(\d+)\./.exec(result.fileName)) === null || _a === void 0 ? void 0 : _a[1];
                fileName = `${base}-page${page ? `-${page}` : ""}.${isJpg ? "jpg" : "png"}`;
            }
            meta.fileName = fileName;
            meta.mimeType = mimeType;
            return {
                json: { ...source.json, quickPdf: meta },
                binary: {
                    ...(source.binary || {}),
                    [outputField]: await this.helpers.prepareBinaryData(result.body, fileName, mimeType),
                },
            };
        };
        const rethrow = (error) => {
            if (error instanceof n8n_workflow_1.NodeApiError || error instanceof n8n_workflow_1.NodeOperationError)
                throw error;
            if (httpStatusOf(error) === 429) {
                throw new n8n_workflow_1.NodeApiError(this.getNode(), error, {
                    message: "Quick PDF Tools request limit reached",
                    description: describeFailure(429, ""),
                    httpCode: "429",
                });
            }
            throw new n8n_workflow_1.NodeApiError(this.getNode(), error);
        };
        // Merge across items is one request for the whole input, so it runs before the per-item loop.
        if (items.length > 0 &&
            this.getNodeParameter("operation", 0) === "merge" &&
            this.getNodeParameter("mergeSource", 0, "allItems") === "allItems") {
            try {
                const resource = this.getNodeParameter("resource", 0);
                const field = this.getNodeParameter("binaryPropertyName", 0).split(",")[0].trim();
                const outputField = this.getNodeParameter("outputBinaryPropertyName", 0);
                if (items.length < 2) {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Merge needs at least two PDFs", {
                        description: 'Only one item arrived. Send one PDF per item, or switch "Take PDFs From" to "Several Fields on Each Item".',
                    });
                }
                const files = [];
                for (let index = 0; index < items.length; index++)
                    files.push(await readPdf(index, field));
                const form = new FormData();
                for (const file of files)
                    appendFile(form, file);
                const result = await callApi("merge", form, 0);
                const merged = await buildItem("merge", resource, result, { json: {}, binary: undefined }, "merged.pdf", outputField, { files: files.length });
                returnData.push({ ...merged, pairedItem: items.map((_, index) => ({ item: index })) });
            }
            catch (error) {
                if (!this.continueOnFail())
                    rethrow(error);
                returnData.push({
                    json: { error: error.message },
                    pairedItem: items.map((_, index) => ({ item: index })),
                });
            }
            return [returnData];
        }
        for (let i = 0; i < items.length; i++) {
            try {
                const resource = this.getNodeParameter("resource", i);
                if (resource !== "document") {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), `Unknown resource "${resource}"`, { itemIndex: i });
                }
                const operation = this.getNodeParameter("operation", i);
                const spec = OPERATIONS[operation];
                if (!spec) {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), `Unknown operation "${operation}"`, { itemIndex: i });
                }
                const binaryPropertyName = this.getNodeParameter("binaryPropertyName", i);
                const outputBinaryPropertyName = this.getNodeParameter("outputBinaryPropertyName", i, "data");
                const form = new FormData();
                const extra = {};
                let inputFileName;
                if (operation === "merge") {
                    const fields = binaryPropertyName
                        .split(",")
                        .map((name) => name.trim())
                        .filter(Boolean);
                    if (fields.length < 2) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Merge needs at least two PDFs", {
                            itemIndex: i,
                            description: 'List two or more binary fields in "Binary Property", separated by commas, for example data,data2.',
                        });
                    }
                    const files = [];
                    for (const field of fields)
                        files.push(await readPdf(i, field));
                    for (const file of files)
                        appendFile(form, file);
                    inputFileName = "merged.pdf";
                    extra.files = files.length;
                }
                else {
                    const file = await readPdf(i, binaryPropertyName);
                    appendFile(form, file);
                    inputFileName = file.binary.fileName;
                }
                if (operation === "unlock" || operation === "protect") {
                    const password = this.getNodeParameter("password", i);
                    if (!password) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Password is required for this operation", { itemIndex: i });
                    }
                    form.append("password", password);
                }
                if (["deletePages", "extractPages", "extractText", "renderImage", "rotate", "split"].includes(operation)) {
                    const pages = String((_a = this.getNodeParameter("pages", i, "")) !== null && _a !== void 0 ? _a : "").replace(/\s+/g, "");
                    if (!pages && (operation === "deletePages" || operation === "extractPages")) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Pages is required for this operation", {
                            itemIndex: i,
                            description: "List page numbers and ranges separated by commas, for example 1-3,7.",
                        });
                    }
                    if (pages)
                        form.append("pages", pages);
                }
                if (operation === "rotate") {
                    form.append("angle", String(this.getNodeParameter("angle", i, "90")));
                }
                if (operation === "extractText") {
                    form.append("format", this.getNodeParameter("textFormat", i, "text"));
                    if (this.getNodeParameter("keepLayout", i, false))
                        form.append("layout", "true");
                }
                if (operation === "renderImage") {
                    form.append("format", this.getNodeParameter("imageFormat", i, "png"));
                    form.append("dpi", String(this.getNodeParameter("dpi", i, 100)));
                }
                const result = await callApi(operation, form, i);
                const item = await buildItem(operation, resource, result, items[i], inputFileName, outputBinaryPropertyName, extra);
                returnData.push({ ...item, pairedItem: { item: i } });
            }
            catch (error) {
                if (this.continueOnFail()) {
                    returnData.push({ json: { error: error.message }, pairedItem: { item: i } });
                    continue;
                }
                rethrow(error);
            }
        }
        return [returnData];
    }
}
exports.QuickPdf = QuickPdf;
