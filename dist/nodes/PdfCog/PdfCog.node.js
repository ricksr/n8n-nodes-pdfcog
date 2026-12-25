"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PdfCog = void 0;
const crypto_1 = require("crypto");
const n8n_workflow_1 = require("n8n-workflow");
const OPERATIONS = {
    addPageNumbers: { path: "page-numbers", result: "pdf", suffix: "-numbered" },
    compress: { path: "compress", result: "pdf", suffix: "-compressed" },
    convertHtml: { path: "from-html", result: "pdf", suffix: "" },
    convertImage: { path: "from-image", result: "pdf", suffix: "" },
    convertMarkdown: { path: "from-markdown", result: "pdf", suffix: "" },
    convertOffice: { path: "from-office", result: "pdf", suffix: "" },
    convertTemplate: { path: "from-template", result: "pdf", suffix: "" },
    convertUrl: { path: "from-url", result: "pdf", suffix: "" },
    deletePages: { path: "delete-pages", result: "pdf", suffix: "-pages-deleted" },
    extractPages: { path: "extract-pages", result: "pdf", suffix: "-extracted" },
    extractText: { path: "to-text", result: "text", suffix: "" },
    fillForm: { path: "fill-form", result: "pdf", suffix: "-filled" },
    getFormFields: { path: "form-fields", result: "json", suffix: "" },
    getInfo: { path: "info", result: "info", suffix: "" },
    makeBarcode: { path: "barcode", result: "barcode", suffix: "" },
    merge: { path: "merge", result: "pdf", suffix: "" },
    ocr: { path: "ocr", result: "pdf", suffix: "-ocr" },
    protect: { path: "protect", result: "pdf", suffix: "-protected" },
    readBarcodes: { path: "read-barcodes", result: "json", suffix: "" },
    // parse-document with the built-in invoice template: fields, line items and a totals check, as JSON.
    readInvoice: { path: "parse-document", result: "json", suffix: "" },
    renderImage: { path: "to-image", result: "image", suffix: "-pages" },
    repair: { path: "repair", result: "pdf", suffix: "-repaired" },
    rotate: { path: "rotate", result: "pdf", suffix: "-rotated" },
    split: { path: "split", result: "zip", suffix: "-split" },
    unlock: { path: "unlock", result: "pdf", suffix: "-unlocked" },
    watermark: { path: "watermark", result: "pdf", suffix: "-watermarked" },
};
const FILE_RESULT_OPERATIONS = [
    "addPageNumbers",
    "compress",
    "convertHtml",
    "convertImage",
    "convertMarkdown",
    "convertOffice",
    "convertTemplate",
    "convertUrl",
    "deletePages",
    "extractPages",
    "fillForm",
    "makeBarcode",
    "merge",
    "ocr",
    "protect",
    "renderImage",
    "repair",
    "rotate",
    "split",
    "unlock",
    "watermark",
];
/** Operations that print text or a web address with a browser. They read no file from the item. */
const RENDER_OPERATIONS = ["convertHtml", "convertMarkdown", "convertTemplate", "convertUrl"];
/** Operations that read their input from a binary field of the item. Make Barcode works from its fields alone. */
const FILE_INPUT_OPERATIONS = Object.keys(OPERATIONS).filter((operation) => !RENDER_OPERATIONS.includes(operation) && operation !== "makeBarcode");
/** Operations that answer with JSON, which can be split into one item per entry. */
const JSON_LIST_OPERATIONS = ["getFormFields", "readBarcodes"];
/**
 * The "Additional Options" collection of each operation. Every operation has exactly one, and every
 * one of them holds the idempotency settings; the operations not listed here use "options".
 */
const OPTIONS_COLLECTION = {
    addPageNumbers: "pageNumberOptions",
    convertHtml: "renderOptions",
    convertMarkdown: "renderOptions",
    convertTemplate: "renderOptions",
    convertUrl: "renderOptions",
    extractText: "dataOptions",
    getInfo: "dataOptions",
    fillForm: "fillFormOptions",
    makeBarcode: "barcodeOptions",
    readBarcodes: "readBarcodeOptions",
    readInvoice: "readInvoiceOptions",
    watermark: "watermarkOptions",
};
const GENERIC_OPTIONS_OPERATIONS = Object.keys(OPERATIONS).filter((operation) => !OPTIONS_COLLECTION[operation]);
/** Operations that can take several files and give one PDF: the least number of files each needs. */
const MULTI_FILE_MINIMUM = { merge: 2, convertImage: 1 };
/**
 * Waits, in milliseconds, before a request is sent again after the API answered "server busy" or
 * "too many jobs". Neither is counted against the account's allowance, and a FormData body can be
 * sent again.
 */
const BUSY_RETRY_WAITS_MS = [2000, 4000, 6000];
/**
 * Conversions run as jobs. The API answers with the file when the job finishes within about 25
 * seconds; otherwise it answers 202 and the node asks for the job until it is done.
 */
const JOB_POLL_MS = 1500;
const JOB_TIMEOUT_MS = 10 * 60 * 1000;
/**
 * Idempotency-Key: the API answers a repeat of a request (same key, same body) with the first
 * request's outcome, so a retry never makes a second job or a second charge. While the first is
 * still running it answers 409 idempotency_in_progress with Retry-After; the node waits and asks
 * again this many times.
 */
const IN_PROGRESS_RETRIES = 15;
const IN_PROGRESS_WAIT_MS = { min: 1000, max: 10000, fallback: 2000 };
const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7e]{1,255}$/;
/** The 15 symbologies Make Barcode draws, and the ones it draws in two dimensions (no bar height, no text line). */
const MATRIX_BARCODES = ["qrcode", "datamatrix", "pdf417", "azteccode"];
const KEYS_URL = "https://pdfcog.com/dashboard/?utm_source=n8n&utm_medium=node&utm_campaign=error#keys";
const PLANS_URL = "https://pdfcog.com/pricing/?utm_source=n8n&utm_medium=node&utm_campaign=error";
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
/** "report.docx" and "photo.jpeg" become "report" and "photo": for files that are turned into a PDF. */
function nameWithoutExtension(fileName, fallback) {
    return (fileName || "").replace(/\.[A-Za-z0-9]{1,5}$/, "").trim() || fallback;
}
/** The file name the API suggests in Content-Disposition, if any. */
function dispositionFileName(header) {
    const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(String(header || ""));
    return match ? decodeURIComponent(match[1]).trim() : "";
}
/**
 * A page list as people type or paste it, in the form the API takes ("1-3,7").
 * Spaces, new lines and semicolons between numbers become commas, so "1 2" is pages 1 and 2 and
 * never page 12. Dashes pasted from documents and full-width digits are accepted. "all" means
 * every page, which the API expresses as an empty list.
 */
function normalizePages(raw) {
    const text = String(raw !== null && raw !== void 0 ? raw : "")
        .normalize("NFKC")
        .trim();
    if (/^all$/i.test(text))
        return "";
    return text
        .replace(/[\u2010-\u2015\u2212]/g, "-")
        .replace(/\s*-\s*/g, "-")
        .replace(/[\s;\u3001]+/g, ",")
        .replace(/,+/g, ",")
        .replace(/^,|,$/g, "");
}
/** The address of the API without a trailing slash or a pasted "/api/v1". */
function normalizeApiBase(raw) {
    const base = String(raw !== null && raw !== void 0 ? raw : "")
        .trim()
        .replace(/\/+$/, "")
        .replace(/\/api\/v1$/i, "");
    return base || "https://api.pdfcog.com";
}
/**
 * The files of a ZIP whose entries are stored without compression, in archive order.
 * Returns null for anything else (a compressed entry, a damaged archive): unpacking those needs
 * an inflate library, and a verified community node may not carry dependencies.
 */
function readStoredZip(zip) {
    let end = -1;
    for (let at = zip.length - 22; at >= 0 && at >= zip.length - 22 - 0xffff; at--) {
        if (zip.readUInt32LE(at) === 0x06054b50) {
            end = at;
            break;
        }
    }
    if (end < 0)
        return null;
    const count = zip.readUInt16LE(end + 10);
    let entry = zip.readUInt32LE(end + 16);
    const files = [];
    for (let n = 0; n < count; n++) {
        if (entry + 46 > zip.length || zip.readUInt32LE(entry) !== 0x02014b50)
            return null;
        const method = zip.readUInt16LE(entry + 10);
        const size = zip.readUInt32LE(entry + 20);
        const nameLength = zip.readUInt16LE(entry + 28);
        const local = zip.readUInt32LE(entry + 42);
        const name = zip.toString("utf8", entry + 46, entry + 46 + nameLength);
        entry += 46 + nameLength + zip.readUInt16LE(entry + 30) + zip.readUInt16LE(entry + 32);
        if (name.endsWith("/"))
            continue;
        if (method !== 0)
            return null;
        if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50)
            return null;
        const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
        if (start + size > zip.length)
            return null;
        files.push({ name: name.split("/").pop() || name, data: zip.subarray(start, start + size) });
    }
    return files;
}
/**
 * Binary field names of an item that match a name or a pattern with "*", in natural order.
 * A pattern only takes the fields that hold the wanted kind of file, so "attachment_*" can sit
 * next to other attachments.
 */
function matchBinaryFields(binary, pattern, kind = "pdf") {
    if (!pattern.includes("*"))
        return [pattern];
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    const matcher = new RegExp(`^${escaped}$`);
    const wanted = kind === "image"
        ? { mimeType: /^image\/(jpeg|jpg|png)$/i, fileName: /\.(jpe?g|png)$/i }
        : { mimeType: /^application\/pdf$/i, fileName: /\.pdf$/i };
    return Object.keys(binary || {})
        .filter((name) => matcher.test(name))
        .filter((name) => {
        const file = (binary || {})[name];
        return wanted.mimeType.test(file.mimeType || "") || wanted.fileName.test(file.fileName || "");
    })
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
/** The API tells Office files apart by the extension in the file name; this names a file that has none. */
const OFFICE_EXTENSION_BY_TYPE = {
    "application/msword": "doc",
    "application/vnd.ms-excel": "xls",
    "application/vnd.ms-powerpoint": "ppt",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
/** Operation names by API path, for messages that name another operation. */
const OPERATION_LABELS = {
    "form-fields": "Get Form Fields",
    "fill-form": "Fill Form",
    "read-barcodes": "Read Barcodes",
    "parse-document": "Read Invoice",
    barcode: "Make Barcode",
    unlock: "Unlock",
    repair: "Repair",
    split: "Split",
};
/** What the API says, without the parts that only make sense to someone calling it by hand. */
function cleanApiMessage(message) {
    return message
        .replace(/\s*(?:Unlock it first with|Try) \/api\/v1\/pdf\/[a-z-]+(?: first)?\./i, "")
        .replace(/\s*Send "pages" to group them\./i, "")
        .replace(/\s*Names are fully qualified, as \/api\/v1\/pdf\/form-fields lists them; send strict=false to skip unknown names\./i, " Names are the full names Get Form Fields lists.")
        .replace(/Call \/api\/v1\/pdf\/form-fields to list them\./i, "Get Form Fields lists them.")
        .replace(/or flatten=true to flatten/i, "or turn on Flatten to flatten")
        .replace(/\/api\/v1\/pdf\/([a-z-]+)/g, (path, name) => OPERATION_LABELS[name] || name)
        .trim();
}
/**
 * A stable fingerprint of a request body: every part of the form, in order, with its name, file
 * name, type and bytes. Two requests with the same fingerprint are the same request.
 */
async function formFingerprint(form) {
    const hash = (0, crypto_1.createHash)("sha256");
    for (const [name, value] of form.entries()) {
        hash.update(`${name}\0`);
        if (typeof value === "string") {
            hash.update(`text\0${Buffer.byteLength(value)}\0`);
            hash.update(value);
        }
        else {
            const bytes = Buffer.from(await value.arrayBuffer());
            hash.update(`file\0${value.name}\0${value.type}\0${bytes.length}\0`);
            hash.update(bytes);
        }
        hash.update("\0");
    }
    return hash.digest("hex");
}
/** "#808080", "808080" or "#ABCDEF" as the API takes it ("#808080"), or null when it is not a colour. */
function normalizeColor(raw) {
    const text = String(raw !== null && raw !== void 0 ? raw : "").trim();
    if (!/^#?[0-9a-fA-F]{6}$/.test(text))
        return null;
    return `#${text.replace(/^#/, "").toLowerCase()}`;
}
/** Plain-language help for the failures a workflow builder can act on. */
function describeFailure(statusCode, code, operation) {
    if (code === "idempotency_in_progress") {
        return "An earlier attempt of this same request is still running on the service, and the node waited for it. Run the node again in a minute: it then gets that attempt's result instead of starting a second one.";
    }
    if (code === "idempotency_mismatch") {
        return 'The Idempotency-Key was already used in the last 24 hours for a different request. A custom key must be unique per request, for example built from the item\'s ID. Clear "Custom Idempotency Key" under Additional Options to let the node make one, or turn "Send Idempotency Key" off.';
    }
    if (code === "invalid_idempotency_key") {
        return 'A custom idempotency key is 1 to 255 printable characters without spaces. Check "Custom Idempotency Key" under Additional Options.';
    }
    if (code === "job_expired") {
        return 'The result of the earlier request with this idempotency key is no longer stored. Use a new custom key, or clear "Custom Idempotency Key" under Additional Options.';
    }
    if (code === "unknown_field" || code === "no_form_fields") {
        return 'Run Get Form Fields on the same file to see the exact field names. To skip names the form does not have, turn off "Strict" under Additional Options.';
    }
    if (code === "unsupported_text") {
        return "Watermarks, page numbers and form values are set in the standard PDF fonts, which draw Latin script (Windows-1252, and Central European letters in forms). Other scripts and emoji are not supported yet.";
    }
    if (code === "unsupported_image" || (code === "image_too_large" && operation === "watermark")) {
        return 'The watermark image is read from "Image Binary Property" and must be a PNG or JPEG of up to 5 MiB and 25 megapixels.';
    }
    if (code === "unsupported_input" && operation === "readBarcodes") {
        return "Read Barcodes takes PDF, PNG and JPEG files.";
    }
    if (code === "no_text_layer") {
        return 'Read Invoice reads scanned pages by OCR, up to 10 of them in one file. List the pages to read in "Pages" under Additional Options, or run the OCR operation on the file first and read its result.';
    }
    if (code === "encrypted_pdf") {
        return "Run the file through the Unlock operation first, with its password.";
    }
    if (code === "unreadable_pdf") {
        return "The file may be damaged. Try the Repair operation on it first.";
    }
    if (code === "missing_file") {
        return "The previous node passed a file with no content.";
    }
    if (code === "too_many_parts") {
        return 'Fill in "Page Ranges" so the result has at most 100 files, for example 1-50,51-100.';
    }
    if (code === "output_too_large") {
        return undefined;
    }
    if (code === "too_many_jobs") {
        return `This account already has as many conversions running as its tier allows. The node already tried again three times. Let the running ones finish, or see the tiers at ${PLANS_URL}`;
    }
    if (code === "url_unreachable" || code === "invalid_url") {
        return "Only public http and https addresses on the standard ports can be converted. Pages behind a login, on a private network or on localhost cannot.";
    }
    if (code === "unsupported_input") {
        return "Convert Office File to PDF takes docx, doc, xlsx, xls, pptx and ppt files, and Convert Image to PDF takes JPEG and PNG images. The file name must carry its extension.";
    }
    if (code === "too_many_pages") {
        return undefined;
    }
    if (code === "server_busy") {
        return 'This is not your request allowance: the service is handling other files. The node already tried again three times. Turn on "Retry On Fail" in the node settings, or run it again in a moment.';
    }
    if (statusCode === 429) {
        return `This account has used its hourly or daily request allowance. Wait for the window to reset, or move to a higher tier at ${PLANS_URL}`;
    }
    if (statusCode === 401) {
        return `The API key was not accepted. Check the PDFCog credential, or create a key at ${KEYS_URL}`;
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
const CUSTOM_IDEMPOTENCY_KEY_OPTION = {
    displayName: "Custom Idempotency Key",
    name: "idempotencyKey",
    type: "string",
    default: "",
    description: "Leave empty for a key the node makes from the execution, this node, the item and the request. A key you set must be unique per request, for example built from the item's ID, and is remembered by the service for 24 hours.",
};
const SEND_IDEMPOTENCY_KEY_OPTION = {
    displayName: "Send Idempotency Key",
    name: "sendIdempotencyKey",
    type: "boolean",
    default: true,
    description: "Whether to send an Idempotency-Key header, so that a retry of the same item (Retry On Fail, a dropped connection) gets the first attempt's result instead of running and being charged twice",
};
/**
 * Where the result goes, offered under Additional Options of every operation that makes a file:
 * the file itself (default), a temporary download link, or a signed callback when a job finishes.
 */
const DELIVERY_OPTIONS = [
    {
        displayName: "Callback URL",
        name: "callbackUrl",
        type: "string",
        default: "",
        placeholder: "https://example.com/webhooks/pdfcog",
        description: "An https address that PDFCog calls with a signed job.completed or job.failed event when the job finishes, so the workflow does not wait. Only for operations that run as jobs. The item carries the job ID. Use a Webhook node as the receiver.",
    },
    {
        displayName: "Link Lifetime (Seconds)",
        name: "linkExpiresIn",
        type: "number",
        typeOptions: { minValue: 60, maxValue: 3600 },
        default: 900,
        description: "How long the download link works, from 60 seconds to 1 hour. Used with Return a Download Link and a Callback URL.",
    },
    {
        displayName: "Return a Download Link",
        name: "returnLink",
        type: "boolean",
        default: false,
        description: "Whether to return a temporary download address in the item instead of the file, for large results or to hand the file to another service. The item has no binary data then.",
    },
];
/** Add the delivery options to the Additional Options of every operation that makes a file. */
function withDelivery(properties) {
    const collections = new Set(FILE_RESULT_OPERATIONS.map((operation) => OPTIONS_COLLECTION[operation] || "options"));
    return properties.map((property) => {
        if (property.type !== "collection" || !collections.has(property.name))
            return property;
        const options = [...property.options, ...DELIVERY_OPTIONS];
        options.sort((a, b) => a.displayName.localeCompare(b.displayName));
        return { ...property, options };
    });
}
class PdfCog {
    constructor() {
        this.description = {
            displayName: "PDFCog",
            name: "pdfCog",
            icon: {
                light: "file:pdfcog.svg",
                dark: "file:pdfcog.dark.svg",
            },
            group: ["transform"],
            version: [1],
            subtitle: '={{$parameter["operation"]}}',
            description: "Convert HTML, web pages, Markdown, Office files and images to PDF, read invoices into fields and line items, watermark, number pages, fill forms, make and read barcodes, compress, OCR, merge, split, unlock and protect PDFs. Works on n8n Cloud.",
            defaults: { name: "PDFCog" },
            usableAsTool: true,
            inputs: ["main" /* NodeConnectionType.Main */],
            outputs: ["main" /* NodeConnectionType.Main */],
            credentials: [{ name: "pdfCogApi", required: true }],
            properties: withDelivery([
                {
                    displayName: "Resource",
                    name: "resource",
                    type: "options",
                    noDataExpression: true,
                    options: [
                        {
                            name: "Document",
                            value: "document",
                            description: "PDF file operations via PDFCog API",
                        },
                        {
                            name: "Template",
                            value: "template",
                            description: "Save HTML templates once and fill them with data from many workflows",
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
                            name: "Add Page Numbers",
                            value: "addPageNumbers",
                            description: 'Number the pages with your own wording, such as "Page {n} of {total}"',
                            action: "Add page numbers to a PDF",
                        },
                        {
                            name: "Add Watermark",
                            value: "watermark",
                            description: "Put a text or image watermark on every page or on the pages you list",
                            action: "Add a watermark to a PDF",
                        },
                        {
                            name: "Compress",
                            value: "compress",
                            description: "Make a PDF smaller: images are scaled down, text stays text",
                            action: "Compress a PDF",
                        },
                        {
                            name: "Convert HTML to PDF",
                            value: "convertHtml",
                            description: "Print an HTML document, with its CSS and JavaScript, as a PDF",
                            action: "Convert HTML to a PDF",
                        },
                        {
                            name: "Convert Image to PDF",
                            value: "convertImage",
                            description: "Put 1 to 20 JPEG or PNG images into one PDF, one page per image",
                            action: "Convert images to a PDF",
                        },
                        {
                            name: "Convert Markdown to PDF",
                            value: "convertMarkdown",
                            description: "Turn Markdown text, with tables and code blocks, into a styled PDF",
                            action: "Convert markdown text to a PDF",
                        },
                        {
                            name: "Convert Office File to PDF",
                            value: "convertOffice",
                            description: "Convert a Word, Excel or PowerPoint file to a PDF",
                            action: "Convert an office file to a PDF",
                        },
                        {
                            name: "Convert Template to PDF",
                            value: "convertTemplate",
                            description: "Fill an HTML template (Handlebars) with your data and print it as a PDF: invoices, certificates, receipts",
                            action: "Convert a template with data to a PDF",
                        },
                        {
                            name: "Convert URL to PDF",
                            value: "convertUrl",
                            description: "Print a public web page as a PDF",
                            action: "Convert a web page to a PDF",
                        },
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
                            name: "Fill Form",
                            value: "fillForm",
                            description: "Fill the fields of a PDF form, and flatten it if you like",
                            action: "Fill in a PDF form",
                        },
                        {
                            name: "Get Form Fields",
                            value: "getFormFields",
                            description: "List the fillable fields of a PDF form with their names, types, values and options",
                            action: "Get the form fields of a PDF",
                        },
                        {
                            name: "Get Info",
                            value: "getInfo",
                            description: "Read page count, page sizes, encryption status and document properties",
                            action: "Get info about a PDF",
                        },
                        {
                            name: "Make Barcode",
                            value: "makeBarcode",
                            description: "Make a QR code or one of 14 other barcodes as a PNG, SVG or PDF file",
                            action: "Make a barcode or QR code",
                        },
                        {
                            name: "Merge",
                            value: "merge",
                            description: "Join 2 to 20 PDFs into one",
                            action: "Merge several PDF files into one",
                        },
                        {
                            name: "OCR",
                            value: "ocr",
                            description: "Add a text layer to a scanned PDF of up to 20 pages, so it can be searched and copied",
                            action: "Make a scanned PDF searchable",
                        },
                        {
                            name: "Protect",
                            value: "protect",
                            description: "Encrypt a PDF with a password (AES-256)",
                            action: "Encrypt a PDF with a password",
                        },
                        {
                            name: "Read Barcodes",
                            value: "readBarcodes",
                            description: "Find and decode the barcodes and QR codes in a PDF or an image",
                            action: "Read barcodes from a PDF or image",
                        },
                        {
                            name: "Read Invoice",
                            value: "readInvoice",
                            description: "Read an invoice PDF into fields, line items and a check that the totals add up. No AI: the same file gives the same answer.",
                            action: "Read an invoice",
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
                    required: true,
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
                    displayName: "Take Images From",
                    name: "imageSource",
                    type: "options",
                    required: true,
                    noDataExpression: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["convertImage"],
                        },
                    },
                    options: [
                        {
                            name: "All Incoming Items",
                            value: "allItems",
                            description: "One image per incoming item, placed in item order into a single PDF",
                        },
                        {
                            name: "Fields on Each Item",
                            value: "fields",
                            description: "Each item gives one PDF from the image fields you list",
                        },
                    ],
                    default: "fields",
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
                            operation: FILE_INPUT_OPERATIONS,
                        },
                    },
                    hint: "Merge and Convert Image to PDF: list several fields in order, or use a pattern such as attachment_*",
                    description: "Name of the binary field that holds the input file. For Merge and Convert Image to PDF with fields on each item, list the fields in order, separated by commas. A pattern such as attachment_* takes every matching attachment of the item.",
                },
                {
                    displayName: "HTML",
                    name: "html",
                    type: "string",
                    typeOptions: { rows: 8 },
                    default: "",
                    required: true,
                    placeholder: "<h1>Invoice 42</h1><p>Thank you.</p>",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["convertHtml"],
                        },
                    },
                    description: "The HTML document to print. CSS, web fonts and JavaScript run. Images, fonts and stylesheets are loaded from public web addresses only.",
                },
                {
                    displayName: "Markdown",
                    name: "markdown",
                    type: "string",
                    typeOptions: { rows: 8 },
                    default: "",
                    required: true,
                    placeholder: "# Release notes",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["convertMarkdown"],
                        },
                    },
                    description: "The Markdown text. Tables, task lists and fenced code blocks are supported. The first heading becomes the document title.",
                },
                {
                    displayName: "URL",
                    name: "url",
                    type: "string",
                    default: "",
                    required: true,
                    placeholder: "https://example.com/report",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["convertUrl"],
                        },
                    },
                    description: "Address of the page to print. It must be a public http or https address; pages behind a login or on a private network cannot be reached.",
                },
                {
                    displayName: "Template Source",
                    name: "templateSource",
                    type: "options",
                    required: true,
                    noDataExpression: true,
                    displayOptions: { show: { resource: ["document"], operation: ["convertTemplate"] } },
                    options: [
                        { name: "Write Here", value: "inline", description: "Type or map the HTML template into this node" },
                        { name: "Saved Template", value: "saved", description: "A template saved with the Template resource, by its ID" },
                    ],
                    default: "inline",
                },
                {
                    displayName: "Template",
                    name: "template",
                    type: "string",
                    typeOptions: { rows: 10 },
                    default: "",
                    required: true,
                    placeholder: "<h1>Invoice {{number}}</h1><p>Total: {{money total currency}}</p>",
                    displayOptions: { show: { resource: ["document"], operation: ["convertTemplate"], templateSource: ["inline"] } },
                    description: "HTML with Handlebars placeholders such as {{customer.name}} and {{#each items}}…{{/each}}. Values are HTML-escaped. Number, currency and date helpers are built in.",
                },
                {
                    displayName: "Template ID",
                    name: "templateId",
                    type: "string",
                    default: "",
                    required: true,
                    placeholder: "tpl_…",
                    displayOptions: { show: { resource: ["document"], operation: ["convertTemplate"], templateSource: ["saved"] } },
                    description: "The ID of a saved template, as returned by Save Template or List Templates",
                },
                {
                    displayName: "Data (JSON)",
                    name: "templateData",
                    type: "json",
                    default: "{}",
                    required: true,
                    displayOptions: { show: { resource: ["document"], operation: ["convertTemplate"] } },
                    description: 'The values for the template as a JSON object, for example {"number": "1042", "items": [{"name": "Plan", "price": 9}]}. An expression can give an object.',
                },
                {
                    displayName: "Missing Values",
                    name: "templateMissing",
                    type: "options",
                    noDataExpression: true,
                    displayOptions: { show: { resource: ["document"], operation: ["convertTemplate"] } },
                    options: [
                        { name: "Stop With an Error", value: "error", description: "A placeholder with no value in the data is refused, with its name and line" },
                        { name: "Print Nothing", value: "empty", description: "A placeholder with no value prints as empty text" },
                    ],
                    default: "error",
                },
                {
                    displayName: "Watermark",
                    name: "watermarkSource",
                    type: "options",
                    required: true,
                    noDataExpression: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["watermark"],
                        },
                    },
                    options: [
                        { name: "Image", value: "image", description: "A PNG or JPEG from a binary field of the item, such as a logo or a stamp" },
                        { name: "Text", value: "text", description: "A line of text, such as CONFIDENTIAL or DRAFT" },
                    ],
                    default: "text",
                },
                {
                    displayName: "Text",
                    name: "watermarkText",
                    type: "string",
                    default: "",
                    required: true,
                    placeholder: "CONFIDENTIAL",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["watermark"],
                            watermarkSource: ["text"],
                        },
                    },
                    description: "The watermark text, one line of up to 200 characters. Latin letters, digits and common punctuation.",
                },
                {
                    displayName: "Image Binary Property",
                    name: "watermarkImageProperty",
                    type: "string",
                    default: "watermark",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["watermark"],
                            watermarkSource: ["image"],
                        },
                    },
                    description: "Name of the binary field of the item that holds the watermark image, a PNG or JPEG of up to 5 MiB. The PDF stays in Binary Property.",
                },
                {
                    displayName: "Format",
                    name: "pageNumberFormat",
                    type: "string",
                    default: "{n}",
                    required: true,
                    placeholder: "Page {n} of {total}",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["addPageNumbers"],
                        },
                    },
                    description: "The text of each number: {n} is the page number and {total} the number of pages, for example Page {n} of {total}. Up to 80 characters.",
                },
                {
                    displayName: "Position",
                    name: "pageNumberPosition",
                    type: "options",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["addPageNumbers"],
                        },
                    },
                    options: [
                        { name: "Bottom Center", value: "bottom-center" },
                        { name: "Bottom Left", value: "bottom-left" },
                        { name: "Bottom Right", value: "bottom-right" },
                        { name: "Top Center", value: "top-center" },
                        { name: "Top Left", value: "top-left" },
                        { name: "Top Right", value: "top-right" },
                    ],
                    default: "bottom-center",
                    description: "Where the number goes on the page as the reader sees it, rotated and cropped pages included",
                },
                {
                    displayName: "Values From",
                    name: "formValuesSource",
                    type: "options",
                    required: true,
                    noDataExpression: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["fillForm"],
                        },
                    },
                    options: [
                        {
                            name: "Field List",
                            value: "fields",
                            description: "Add the fields one by one, with a checkbox switch for checkboxes",
                        },
                        {
                            name: "JSON",
                            value: "json",
                            description: "One JSON object of field name to value, for example from an expression",
                        },
                    ],
                    default: "fields",
                },
                {
                    displayName: "Fields to Fill",
                    name: "formValues",
                    type: "fixedCollection",
                    typeOptions: { multipleValues: true, sortable: true },
                    placeholder: "Add field",
                    default: {},
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["fillForm"],
                            formValuesSource: ["fields"],
                        },
                    },
                    options: [
                        {
                            displayName: "Field",
                            name: "field",
                            values: [
                                {
                                    displayName: "Name",
                                    name: "name",
                                    type: "string",
                                    default: "",
                                    placeholder: "Applicant name",
                                    description: "The full name of the field, as Get Form Fields lists it",
                                },
                                {
                                    displayName: "Type",
                                    name: "type",
                                    type: "options",
                                    options: [
                                        { name: "Checkbox", value: "checkbox", description: "Ticked or not" },
                                        {
                                            name: "Text or Option",
                                            value: "text",
                                            description: "Text for a text field, or the option to pick in a radio group or list",
                                        },
                                    ],
                                    default: "text",
                                },
                                {
                                    displayName: "Value",
                                    name: "value",
                                    type: "string",
                                    default: "",
                                    displayOptions: { show: { type: ["text"] } },
                                    description: "The text, or the name of the option to pick",
                                },
                                {
                                    displayName: "Checked",
                                    name: "checked",
                                    type: "boolean",
                                    default: true,
                                    displayOptions: { show: { type: ["checkbox"] } },
                                    description: "Whether the checkbox is ticked",
                                },
                            ],
                        },
                    ],
                },
                {
                    displayName: "Values (JSON)",
                    name: "formValuesJson",
                    type: "json",
                    default: '{\n  "Applicant name": "Jane Doe",\n  "Agree to terms": true\n}',
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["fillForm"],
                            formValuesSource: ["json"],
                        },
                    },
                    description: "An object of field name to value. Text fields take text or a number, checkboxes true or false, radio groups and lists the name of an option. Map it from the previous node with an expression.",
                },
                {
                    displayName: "Flatten",
                    name: "flatten",
                    type: "boolean",
                    required: true,
                    default: false,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["fillForm"],
                        },
                    },
                    description: "Whether to turn the filled fields into page content that can no longer be edited, and remove the form",
                },
                {
                    displayName: "Text",
                    name: "barcodeText",
                    type: "string",
                    default: "",
                    required: true,
                    placeholder: "https://example.com/invoice/1042",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["makeBarcode"],
                        },
                    },
                    description: "The content of the code, up to 2000 characters (80 for 1D barcodes). For EAN and UPC a missing check digit is added.",
                },
                {
                    displayName: "Type",
                    name: "barcodeType",
                    type: "options",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["makeBarcode"],
                        },
                    },
                    options: [
                        { name: "Aztec Code", value: "azteccode" },
                        { name: "Codabar", value: "codabar" },
                        { name: "Code 128", value: "code128", description: "Letters, digits and punctuation (printable ASCII)" },
                        { name: "Code 39", value: "code39", description: "Capital letters, digits, space, the full stop and the signs - $ / + %" },
                        { name: "Code 93", value: "code93", description: "Capital letters, digits, space, the full stop and the signs - $ / + %" },
                        { name: "Data Matrix", value: "datamatrix" },
                        { name: "EAN-13", value: "ean13", description: "12 digits, or 13 with the check digit" },
                        { name: "EAN-8", value: "ean8", description: "7 digits, or 8 with the check digit" },
                        { name: "GS1-128", value: "gs1-128", description: "Application identifiers in brackets, e.g. (01)09521234543213(10)ABC123" },
                        { name: "Interleaved 2 of 5", value: "interleaved2of5", description: "An even number of digits" },
                        { name: "ITF-14", value: "itf14", description: "13 digits, or 14 with the check digit" },
                        { name: "PDF417", value: "pdf417" },
                        { name: "QR Code", value: "qrcode" },
                        { name: "UPC-A", value: "upca", description: "11 digits, or 12 with the check digit" },
                        { name: "UPC-E", value: "upce", description: "7 digits starting with 0 or 1, or 8 with the check digit" },
                    ],
                    default: "qrcode",
                    description: "The symbology",
                },
                {
                    displayName: "File Format",
                    name: "barcodeFormat",
                    type: "options",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["makeBarcode"],
                        },
                    },
                    options: [
                        { name: "PDF", value: "pdf", description: "A one-page vector PDF the size of the code" },
                        { name: "PNG", value: "png", description: "An image, for email, chat and web pages" },
                        { name: "SVG", value: "svg", description: "A vector image that stays sharp at any size" },
                    ],
                    default: "png",
                    description: "File type of the barcode",
                },
                {
                    displayName: "Split Into Items",
                    name: "splitIntoItems",
                    type: "boolean",
                    required: true,
                    default: false,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["getFormFields"],
                        },
                    },
                    description: "Whether to return one item per form field instead of one item with the list. A PDF without fields then gives no items.",
                },
                {
                    displayName: "Split Into Items",
                    name: "splitIntoItems",
                    type: "boolean",
                    required: true,
                    default: false,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["readBarcodes"],
                        },
                    },
                    description: "Whether to return one item per barcode found instead of one item with the list. A file without barcodes then gives no items.",
                },
                {
                    displayName: 'The item gets <code>fields</code> (invoiceNumber, invoiceDate, dueDate, poNumber, billTo, and subtotal, tax, shipping, discount and total as amount with currency), <code>items</code> (one line item each: description, quantity, unitPrice, amount) and <code>checks</code>. <code>checks.passed</code> is true when the line items add up to the printed totals to the cent, false when they do not, and null when that could not be verified. A value that was not found is null. Scanned invoices of up to 10 pages are read by OCR.',
                    name: "readInvoiceNotice",
                    type: "notice",
                    default: "",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["readInvoice"],
                        },
                    },
                },
                {
                    displayName: "Compression Level",
                    name: "compressionLevel",
                    type: "options",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["compress"],
                        },
                    },
                    options: [
                        {
                            name: "Balanced",
                            value: "balanced",
                            description: "Images at 150 dpi and JPEG quality 75. Good for reading on screen and for printing.",
                        },
                        {
                            name: "Light",
                            value: "light",
                            description: "No image is changed. Only the structure of the file is packed tighter.",
                        },
                        {
                            name: "Strong",
                            value: "strong",
                            description: "Images at 100 dpi and JPEG quality 55. Smallest file, for email and upload limits.",
                        },
                    ],
                    default: "balanced",
                    description: "How far images are reduced. Text, fonts and vector drawings are never changed.",
                },
                {
                    displayName: "Grayscale",
                    name: "grayscale",
                    type: "boolean",
                    required: true,
                    default: false,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["compress"],
                            compressionLevel: ["balanced", "strong"],
                        },
                    },
                    description: "Whether to store colour images in grey, which makes scans smaller still",
                },
                {
                    displayName: "Paper Size",
                    name: "paperSize",
                    type: "options",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: RENDER_OPERATIONS,
                        },
                    },
                    options: [
                        { name: "A3", value: "a3" },
                        { name: "A4", value: "a4" },
                        { name: "A5", value: "a5" },
                        { name: "Legal", value: "legal" },
                        { name: "Letter", value: "letter" },
                    ],
                    default: "a4",
                    description: "Size of the pages of the PDF",
                },
                {
                    displayName: "Orientation",
                    name: "orientation",
                    type: "options",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: RENDER_OPERATIONS,
                        },
                    },
                    options: [
                        { name: "Landscape", value: "landscape" },
                        { name: "Portrait", value: "portrait" },
                    ],
                    default: "portrait",
                    description: "Direction of the pages",
                },
                {
                    displayName: "Margin",
                    name: "margin",
                    type: "string",
                    default: "",
                    placeholder: "15mm",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: RENDER_OPERATIONS,
                        },
                    },
                    description: "Page margin as in CSS: one to four sizes in mm, cm, in or px, for example 15mm or 0.5in 1in. Leave empty for the default of about 10 mm.",
                },
                {
                    displayName: "Print Backgrounds",
                    name: "printBackground",
                    type: "boolean",
                    required: true,
                    default: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: RENDER_OPERATIONS,
                        },
                    },
                    description: "Whether to print background colours and images of the page",
                },
                {
                    displayName: "Additional Options",
                    name: "renderOptions",
                    type: "collection",
                    placeholder: "Add option",
                    default: {},
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: RENDER_OPERATIONS,
                        },
                    },
                    options: [
                        CUSTOM_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Footer HTML",
                            name: "footer",
                            type: "string",
                            default: "",
                            placeholder: '<span class="pageNumber"></span> / <span class="totalPages"></span>',
                            description: "HTML printed at the bottom of every page. Elements with the class pageNumber, totalPages, date, title or URL are filled in.",
                        },
                        {
                            displayName: "Header HTML",
                            name: "header",
                            type: "string",
                            default: "",
                            description: "HTML printed at the top of every page. Elements with the class pageNumber, totalPages, date, title or URL are filled in.",
                        },
                        {
                            displayName: "Media Type",
                            name: "mediaType",
                            type: "options",
                            options: [
                                { name: "Print", value: "print", description: "Use the print styles of the page" },
                                { name: "Screen", value: "screen", description: "Print the page as it looks in a browser window" },
                            ],
                            default: "print",
                            description: "Which CSS media the page is printed with",
                        },
                        {
                            displayName: "Scale",
                            name: "scale",
                            type: "number",
                            typeOptions: { minValue: 0.1, maxValue: 2, numberPrecision: 2 },
                            default: 1,
                            description: "Zoom of the content, from 0.1 to 2",
                        },
                        SEND_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Wait Before Printing (Ms)",
                            name: "waitFor",
                            type: "number",
                            typeOptions: { minValue: 0, maxValue: 10000 },
                            default: 0,
                            description: "Extra milliseconds to wait after the page has loaded, up to 10000, for content that arrives late",
                        },
                    ],
                },
                {
                    displayName: "File Name",
                    name: "outputFileName",
                    type: "string",
                    default: "document.pdf",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: RENDER_OPERATIONS,
                        },
                    },
                    description: "Name of the resulting PDF file",
                },
                {
                    displayName: "Page Size",
                    name: "imagePageSize",
                    type: "options",
                    required: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["convertImage"],
                        },
                    },
                    options: [
                        { name: "A4", value: "a4" },
                        { name: "Fit to Image", value: "auto", description: "Each page takes the shape of its image, no larger than A4" },
                        { name: "Letter", value: "letter" },
                    ],
                    default: "auto",
                    description: "Size of the pages of the PDF",
                },
                {
                    displayName: "Margin (Points)",
                    name: "imageMargin",
                    type: "number",
                    typeOptions: { minValue: 0, maxValue: 144 },
                    default: 0,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["convertImage"],
                        },
                    },
                    description: "Empty border around each image, from 0 to 144 points. 72 points are one inch.",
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
                    required: true,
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
                    required: true,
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
                    required: true,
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
                    required: true,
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
                    required: true,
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
                    displayName: "Return Files As",
                    name: "filesOutput",
                    type: "options",
                    required: true,
                    noDataExpression: true,
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["renderImage", "split"],
                        },
                    },
                    options: [
                        {
                            name: "One Item per File",
                            value: "items",
                            description: "Each page image or each part of the PDF becomes its own item, ready for the next node",
                        },
                        {
                            name: "ZIP File",
                            value: "zip",
                            description: "One item with a ZIP of all files. A single rendered page is returned as the image itself.",
                        },
                    ],
                    default: "zip",
                },
                {
                    displayName: "Operation",
                    name: "operation",
                    type: "options",
                    noDataExpression: true,
                    displayOptions: { show: { resource: ["template"] } },
                    options: [
                        { name: "Delete", value: "deleteTemplate", description: "Delete a saved template", action: "Delete a saved template" },
                        { name: "Get", value: "getTemplate", description: "Read a saved template with its sample data and defaults", action: "Get a saved template" },
                        { name: "List", value: "listTemplates", description: "List the saved templates of the account", action: "List saved templates" },
                        { name: "Save", value: "saveTemplate", description: "Save a new HTML template, to use by its ID", action: "Save a template" },
                        { name: "Update", value: "updateTemplate", description: "Change the name, HTML, sample data or defaults of a saved template", action: "Update a saved template" },
                    ],
                    default: "saveTemplate",
                    required: true,
                },
                {
                    displayName: "Template ID",
                    name: "savedTemplateId",
                    type: "string",
                    default: "",
                    required: true,
                    placeholder: "tpl_…",
                    displayOptions: { show: { resource: ["template"], operation: ["getTemplate", "updateTemplate", "deleteTemplate"] } },
                    description: "The ID of the saved template",
                },
                {
                    displayName: "Name",
                    name: "templateName",
                    type: "string",
                    default: "",
                    required: true,
                    placeholder: "Invoice",
                    displayOptions: { show: { resource: ["template"], operation: ["saveTemplate"] } },
                    description: "A name to find the template by, 1 to 100 characters on one line",
                },
                {
                    displayName: "Template",
                    name: "templateHtml",
                    type: "string",
                    typeOptions: { rows: 10 },
                    default: "",
                    required: true,
                    displayOptions: { show: { resource: ["template"], operation: ["saveTemplate"] } },
                    description: "The HTML with Handlebars placeholders. It is checked when saved.",
                },
                {
                    displayName: "Update Fields",
                    name: "templateUpdate",
                    type: "collection",
                    placeholder: "Add field",
                    default: {},
                    displayOptions: { show: { resource: ["template"], operation: ["updateTemplate"] } },
                    options: [
                        { displayName: "Defaults (JSON)", name: "defaults", type: "json", default: "{}", description: 'Page options kept with the template, for example {"pageSize": "a4", "orientation": "portrait", "missing": "empty"}' },
                        { displayName: "Name", name: "name", type: "string", default: "", description: "The new name" },
                        { displayName: "Sample Data (JSON)", name: "sample", type: "json", default: "{}", description: "Example data the template is checked against when saved" },
                        { displayName: "Template", name: "template", type: "string", typeOptions: { rows: 10 }, default: "", description: "The new HTML" },
                    ],
                },
                {
                    displayName: "Additional Fields",
                    name: "templateExtras",
                    type: "collection",
                    placeholder: "Add field",
                    default: {},
                    displayOptions: { show: { resource: ["template"], operation: ["saveTemplate"] } },
                    options: [
                        { displayName: "Defaults (JSON)", name: "defaults", type: "json", default: "{}", description: 'Page options kept with the template, for example {"pageSize": "a4", "orientation": "portrait", "missing": "empty"}' },
                        { displayName: "Sample Data (JSON)", name: "sample", type: "json", default: "{}", description: "Example data the template is checked against when saved" },
                    ],
                },
                {
                    displayName: "Additional Options",
                    name: "dataOptions",
                    type: "collection",
                    placeholder: "Add option",
                    default: {},
                    displayOptions: { show: { resource: ["document"], operation: ["extractText", "getInfo"] } },
                    options: [CUSTOM_IDEMPOTENCY_KEY_OPTION, SEND_IDEMPOTENCY_KEY_OPTION],
                },
                {
                    displayName: "Additional Options",
                    name: "options",
                    type: "collection",
                    placeholder: "Add option",
                    default: {},
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: GENERIC_OPTIONS_OPERATIONS,
                        },
                    },
                    options: [CUSTOM_IDEMPOTENCY_KEY_OPTION, SEND_IDEMPOTENCY_KEY_OPTION],
                },
                {
                    displayName: "Additional Options",
                    name: "watermarkOptions",
                    type: "collection",
                    placeholder: "Add option",
                    default: {},
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["watermark"],
                        },
                    },
                    options: [
                        {
                            displayName: "Color",
                            name: "color",
                            type: "color",
                            default: "#808080",
                            description: "Colour of a text watermark",
                        },
                        CUSTOM_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Font Size",
                            name: "fontSize",
                            type: "number",
                            typeOptions: { minValue: 6, maxValue: 300 },
                            default: 48,
                            description: "Size of a text watermark in points, from 6 to 300. Without it the text is sized to the page.",
                        },
                        {
                            displayName: "Image Scale",
                            name: "scale",
                            type: "number",
                            typeOptions: { minValue: 0.05, maxValue: 1, numberPrecision: 2 },
                            default: 0.5,
                            description: "Width of an image watermark as a share of the page width, from 0.05 to 1",
                        },
                        {
                            displayName: "Layer",
                            name: "layer",
                            type: "options",
                            options: [
                                { name: "Over the Content", value: "over" },
                                { name: "Under the Content", value: "under", description: "Behind text and images; hidden by pages that are one full scan" },
                            ],
                            default: "over",
                            description: "Whether the watermark is drawn over or under what is on the page",
                        },
                        {
                            displayName: "Opacity",
                            name: "opacity",
                            type: "number",
                            typeOptions: { minValue: 0.05, maxValue: 1, numberPrecision: 2 },
                            default: 0.3,
                            description: "From 0.05, almost invisible, to 1, solid",
                        },
                        {
                            displayName: "Pages",
                            name: "pages",
                            type: "string",
                            default: "",
                            placeholder: "1-3,7",
                            description: "Page numbers and ranges separated by commas. Leave empty for all pages.",
                        },
                        {
                            displayName: "Position",
                            name: "position",
                            type: "options",
                            options: [
                                { name: "Bottom Center", value: "bottom-center" },
                                { name: "Bottom Left", value: "bottom-left" },
                                { name: "Bottom Right", value: "bottom-right" },
                                { name: "Center", value: "center" },
                                { name: "Center Left", value: "center-left" },
                                { name: "Center Right", value: "center-right" },
                                { name: "Tiled Across the Page", value: "tile" },
                                { name: "Top Center", value: "top-center" },
                                { name: "Top Left", value: "top-left" },
                                { name: "Top Right", value: "top-right" },
                            ],
                            default: "center",
                            description: "Where the watermark goes on the page as the reader sees it",
                        },
                        {
                            displayName: "Rotation",
                            name: "rotation",
                            type: "number",
                            typeOptions: { minValue: -180, maxValue: 180 },
                            default: 45,
                            description: "Degrees anticlockwise, from -180 to 180. Without it, centred or tiled text is turned 45 degrees and the rest is level.",
                        },
                        SEND_IDEMPOTENCY_KEY_OPTION,
                    ],
                },
                {
                    displayName: "Additional Options",
                    name: "pageNumberOptions",
                    type: "collection",
                    placeholder: "Add option",
                    default: {},
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["addPageNumbers"],
                        },
                    },
                    options: [
                        {
                            displayName: "Color",
                            name: "color",
                            type: "color",
                            default: "#000000",
                            description: "Colour of the numbers",
                        },
                        CUSTOM_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Font Size",
                            name: "fontSize",
                            type: "number",
                            typeOptions: { minValue: 6, maxValue: 48 },
                            default: 10,
                            description: "Size of the numbers in points, from 6 to 48",
                        },
                        {
                            displayName: "Margin (Points)",
                            name: "margin",
                            type: "number",
                            typeOptions: { minValue: 0, maxValue: 144 },
                            default: 36,
                            description: "Distance from the edge of the page, from 0 to 144 points. 72 points are one inch.",
                        },
                        {
                            displayName: "Pages",
                            name: "pages",
                            type: "string",
                            default: "",
                            placeholder: "2-10",
                            description: "Which pages get a number, for example 2-10 to leave out a cover. Leave empty for all pages.",
                        },
                        SEND_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Start At",
                            name: "start",
                            type: "number",
                            typeOptions: { minValue: 0, maxValue: 999999 },
                            default: 1,
                            description: "The number of the first numbered page",
                        },
                    ],
                },
                {
                    displayName: "Additional Options",
                    name: "fillFormOptions",
                    type: "collection",
                    placeholder: "Add option",
                    default: {},
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["fillForm"],
                        },
                    },
                    options: [
                        CUSTOM_IDEMPOTENCY_KEY_OPTION,
                        SEND_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Strict",
                            name: "strict",
                            type: "boolean",
                            default: true,
                            description: "Whether a field name the form does not have stops the node with the closest real names. Off skips such names.",
                        },
                    ],
                },
                {
                    displayName: "Additional Options",
                    name: "barcodeOptions",
                    type: "collection",
                    placeholder: "Add option",
                    default: {},
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["makeBarcode"],
                        },
                    },
                    options: [
                        {
                            displayName: "Background Color",
                            name: "background",
                            type: "color",
                            default: "#ffffff",
                            description: "Colour behind the code",
                        },
                        {
                            displayName: "Bar Height (Mm)",
                            name: "height",
                            type: "number",
                            typeOptions: { minValue: 5, maxValue: 50, numberPrecision: 1 },
                            default: 15,
                            description: "Height of the bars of a 1D barcode in millimetres, from 5 to 50. Not used for QR, Data Matrix, PDF417 and Aztec codes.",
                        },
                        {
                            displayName: "Color",
                            name: "color",
                            type: "color",
                            default: "#000000",
                            description: "Colour of the bars or modules",
                        },
                        CUSTOM_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Error Correction",
                            name: "errorCorrection",
                            type: "options",
                            options: [
                                { name: "H (30%)", value: "H", description: "Readable with up to 30% covered, for a logo on top" },
                                { name: "L (7%)", value: "L", description: "Smallest code" },
                                { name: "M (15%)", value: "M" },
                                { name: "Q (25%)", value: "Q" },
                            ],
                            default: "M",
                            description: "How much of a QR code may be damaged and still read. QR codes only.",
                        },
                        {
                            displayName: "File Name",
                            name: "fileName",
                            type: "string",
                            default: "barcode",
                            description: "Name of the file, without or with its extension",
                        },
                        {
                            displayName: "Quiet Zone (Modules)",
                            name: "margin",
                            type: "number",
                            typeOptions: { minValue: 0, maxValue: 50 },
                            default: 4,
                            description: "Empty border around the code, in modules, from 0 to 50. Without it the code gets what its standard asks for.",
                        },
                        {
                            displayName: "Scale",
                            name: "scale",
                            type: "number",
                            typeOptions: { minValue: 1, maxValue: 10 },
                            default: 3,
                            description: "Pixels (points in a PDF) per module, from 1 to 10. QR, Data Matrix and Aztec codes draw twice that.",
                        },
                        SEND_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Show Text Under Bars",
                            name: "includeText",
                            type: "boolean",
                            default: true,
                            description: "Whether to print the content as text under a 1D barcode. Not used for 2D codes.",
                        },
                        {
                            displayName: "Transparent Background",
                            name: "transparent",
                            type: "boolean",
                            default: true,
                            description: "Whether to leave the background transparent instead of filling it with the background colour",
                        },
                    ],
                },
                {
                    displayName: "Additional Options",
                    name: "readBarcodeOptions",
                    type: "collection",
                    placeholder: "Add option",
                    default: {},
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["readBarcodes"],
                        },
                    },
                    options: [
                        {
                            displayName: "Barcode Types",
                            name: "types",
                            type: "multiOptions",
                            options: [
                                { name: "Aztec Code", value: "azteccode" },
                                { name: "Codabar", value: "codabar" },
                                { name: "Code 128", value: "code128" },
                                { name: "Code 39", value: "code39" },
                                { name: "Code 93", value: "code93" },
                                { name: "Data Matrix", value: "datamatrix" },
                                { name: "DataBar", value: "databar" },
                                { name: "DataBar Expanded", value: "databar-expanded" },
                                { name: "DataBar Limited", value: "databar-limited" },
                                { name: "EAN-13", value: "ean13" },
                                { name: "EAN-8", value: "ean8" },
                                { name: "GS1-128", value: "gs1-128" },
                                { name: "Interleaved 2 of 5", value: "interleaved2of5" },
                                { name: "ITF-14", value: "itf14" },
                                { name: "MaxiCode", value: "maxicode" },
                                { name: "Micro PDF417", value: "micropdf417" },
                                { name: "Micro QR Code", value: "microqr" },
                                { name: "PDF417", value: "pdf417" },
                                { name: "QR Code", value: "qrcode" },
                                { name: "Rectangular Micro QR Code", value: "rmqr" },
                                { name: "UPC-A", value: "upca" },
                                { name: "UPC-E", value: "upce" },
                            ],
                            default: [],
                            description: "Report only these types. Leave empty for all.",
                        },
                        CUSTOM_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Pages",
                            name: "pages",
                            type: "string",
                            default: "",
                            placeholder: "1-3,7",
                            description: "PDF only: the pages to scan, at most 20. Leave empty for the first 20 pages.",
                        },
                        {
                            displayName: "Resolution (DPI)",
                            name: "dpi",
                            type: "number",
                            typeOptions: { minValue: 100, maxValue: 300 },
                            default: 200,
                            description: "PDF only: dots per inch the pages are read at, from 100 to 300. Higher finds smaller codes.",
                        },
                        SEND_IDEMPOTENCY_KEY_OPTION,
                    ],
                },
                {
                    displayName: "Additional Options",
                    name: "readInvoiceOptions",
                    type: "collection",
                    placeholder: "Add option",
                    default: {},
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: ["readInvoice"],
                        },
                    },
                    options: [
                        CUSTOM_IDEMPOTENCY_KEY_OPTION,
                        {
                            displayName: "Pages",
                            name: "pages",
                            type: "string",
                            default: "",
                            placeholder: "1-3,7",
                            description: "The pages to read, for a file that holds more than the invoice. Leave empty for the first 100 pages. At most 10 of the pages read can be scans.",
                        },
                        SEND_IDEMPOTENCY_KEY_OPTION,
                    ],
                },
                {
                    displayName: "Output Binary Property",
                    name: "outputBinaryPropertyName",
                    type: "string",
                    required: true,
                    default: "data",
                    displayOptions: {
                        show: {
                            resource: ["document"],
                            operation: FILE_RESULT_OPERATIONS,
                        },
                    },
                    hint: 'Split and Render to Image write a ZIP here, or one file per item when "Return Files As" is set to One Item per File',
                    description: "Name of the binary field to write the resulting file to",
                },
            ]),
        };
    }
    async execute() {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
        const items = this.getInputData();
        const returnData = [];
        const credentials = await this.getCredentials("pdfCogApi");
        const apiBase = normalizeApiBase(credentials.apiBase);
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
        const appendFile = (form, file, fallbackName = "document.pdf") => {
            // The API tells Office files apart by the extension, so a file without one in its name gets it.
            const extension = String(file.binary.fileExtension || "").replace(/^\./, "") || OFFICE_EXTENSION_BY_TYPE[String(file.binary.mimeType || "").toLowerCase()] || "";
            let name = file.binary.fileName || (extension ? `document.${extension}` : fallbackName);
            if (extension && !/\.[A-Za-z0-9]{1,5}$/.test(name))
                name = `${name}.${extension}`;
            form.append("file", new Blob([new Uint8Array(file.buffer)], { type: file.binary.mimeType || "application/pdf" }), name);
        };
        /**
         * The idempotency settings of an item: off, a key the user set, or a key derived here.
         * `scope` names the request within the execution: the item index, or "all" for one request
         * made from every incoming item.
         */
        const idempotencyFor = (operation, itemIndex, scope) => {
            var _a;
            const options = this.getNodeParameter(OPTIONS_COLLECTION[operation] || "options", itemIndex, {});
            if (options.sendIdempotencyKey === false)
                return { mode: "off" };
            const custom = String((_a = options.idempotencyKey) !== null && _a !== void 0 ? _a : "").trim();
            if (custom) {
                if (!IDEMPOTENCY_KEY_PATTERN.test(custom)) {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Custom Idempotency Key must be 1 to 255 printable characters without spaces", {
                        itemIndex,
                        description: `The node received "${custom.slice(0, 60)}". Clear it to let the node make a key, or turn "Send Idempotency Key" off.`,
                    });
                }
                return { mode: "custom", key: custom };
            }
            return { mode: "auto", scope };
        };
        /**
         * The key the node sends when the user set none. It is the same for the same request in the same
         * execution, and different for anything else:
         *   - the workflow, the execution and the node name: n8n's "Retry On Fail" runs the node again in
         *     the same execution, so a retry sends the same key and gets the first attempt's job or result;
         *     a new execution sends a new key and runs again;
         *   - the item (or "all") and the operation;
         *   - a fingerprint of the whole request body: a node inside a loop runs several times in one
         *     execution with the same item index, and different files there must be different requests.
         * Without an execution id (never the case in n8n itself) no key is sent, because a key that two
         * executions share would answer the second with the first one's result.
         */
        const derivedKey = async (operation, scope, form, attempt = 0) => {
            var _a, _b, _c;
            let executionId = "";
            let workflowId = "";
            try {
                executionId = String((_a = this.getExecutionId()) !== null && _a !== void 0 ? _a : "");
                workflowId = String((_c = (_b = this.getWorkflow()) === null || _b === void 0 ? void 0 : _b.id) !== null && _c !== void 0 ? _c : "");
            }
            catch {
                executionId = "";
            }
            if (!executionId)
                return undefined;
            const parts = ["pdfcog-n8n-v1", workflowId, executionId, this.getNode().name, scope, operation, await formFingerprint(form)];
            if (attempt)
                parts.push(`renew-${attempt}`);
            return `n8n-${(0, crypto_1.createHash)("sha256").update(parts.join("\n")).digest("hex")}`;
        };
        /** Send the form and return the result body, or throw the API's own error message. */
        const callApi = async (operation, form, itemIndex, idempotency) => {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            // Where the result goes: the file (default), a download link, or a callback when the job finishes.
            const delivery = this.getNodeParameter(OPTIONS_COLLECTION[operation] || "options", itemIndex, {});
            const callbackUrl = String((_a = delivery.callbackUrl) !== null && _a !== void 0 ? _a : "").trim();
            const wantsLink = delivery.returnLink === true;
            if (FILE_RESULT_OPERATIONS.includes(operation)) {
                if (callbackUrl)
                    form.append("callback", callbackUrl);
                if (wantsLink)
                    form.append("output", "link");
                if ((wantsLink || callbackUrl) && Number(delivery.linkExpiresIn) > 0) {
                    form.append("expiresIn", String(Math.round(Number(delivery.linkExpiresIn))));
                }
            }
            let key = idempotency.mode === "custom"
                ? idempotency.key
                : idempotency.mode === "auto"
                    ? await derivedKey(operation, idempotency.scope, form)
                    : undefined;
            const send = async () => {
                const answer = await this.helpers.httpRequestWithAuthentication.call(this, "pdfCogApi", {
                    method: "POST",
                    url: `${apiBase}/api/v1/pdf/${OPERATIONS[operation].path}`,
                    body: form,
                    ...(key ? { headers: { "Idempotency-Key": key } } : {}),
                    encoding: "arraybuffer",
                    returnFullResponse: true,
                    ignoreHttpStatusErrors: true,
                    json: false,
                });
                return {
                    answer,
                    status: Number(answer.statusCode || 0),
                    bytes: Buffer.isBuffer(answer.body) ? answer.body : Buffer.from(answer.body),
                };
            };
            /** The API's error code of an answer, if it is a JSON error. */
            const codeOf = (sent) => {
                var _a;
                if (sent.status < 400)
                    return "";
                try {
                    return String((_a = JSON.parse(sent.bytes.toString("utf8")).code) !== null && _a !== void 0 ? _a : "");
                }
                catch {
                    return "";
                }
            };
            let sent = await send();
            let busyRetries = 0;
            let inProgressRetries = 0;
            let renewed = 0;
            for (;;) {
                const code = codeOf(sent);
                if (sent.status === 429 && (code === "server_busy" || code === "too_many_jobs") && busyRetries < BUSY_RETRY_WAITS_MS.length) {
                    // Not counted against the allowance, and a FormData body can be sent again.
                    await (0, n8n_workflow_1.sleep)(BUSY_RETRY_WAITS_MS[busyRetries++]);
                }
                else if (sent.status === 409 && code === "idempotency_in_progress" && inProgressRetries < IN_PROGRESS_RETRIES) {
                    // The first attempt with this key is still running (a retry after a timeout): wait for it.
                    inProgressRetries += 1;
                    const seconds = Number((_b = sent.answer.headers) === null || _b === void 0 ? void 0 : _b["retry-after"]);
                    const wait = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : IN_PROGRESS_WAIT_MS.fallback;
                    await (0, n8n_workflow_1.sleep)(Math.min(IN_PROGRESS_WAIT_MS.max, Math.max(IN_PROGRESS_WAIT_MS.min, wait)));
                }
                else if (sent.status === 410 && code === "job_expired" && idempotency.mode === "auto" && key && renewed < 1) {
                    // The first attempt's job is gone (jobs are kept 30 minutes): a key the node made is renewed,
                    // so this request runs again. A custom key is the user's, and the error is shown.
                    renewed += 1;
                    key = await derivedKey(operation, idempotency.scope, form, renewed);
                }
                else {
                    break;
                }
                sent = await send();
            }
            const replayed = String((_d = (_c = sent.answer.headers) === null || _c === void 0 ? void 0 : _c["idempotent-replayed"]) !== null && _d !== void 0 ? _d : "") === "true";
            const none = Buffer.alloc(0);
            // A link answer at once: JSON with the address instead of the file.
            if (wantsLink && !callbackUrl && sent.status === 200 && String(((_e = sent.answer.headers) === null || _e === void 0 ? void 0 : _e["content-type"]) || "").includes("application/json")) {
                return { body: none, contentType: "", fileName: "", replayed, link: JSON.parse(sent.bytes.toString("utf8")) };
            }
            // A conversion that outlasts the API's own wait answers 202 with a job: follow it to its file.
            if (sent.status === 202) {
                let job = JSON.parse(sent.bytes.toString("utf8"));
                // A callback means the workflow does not wait: the item carries the job, and the callback brings the link.
                if (callbackUrl)
                    return { body: none, contentType: "", fileName: "", replayed, job };
                const deadline = Date.now() + JOB_TIMEOUT_MS;
                while (job.status !== "ready") {
                    if (job.status === "failed" || job.status === "cancelled") {
                        const code = String(job.code || "processing_failed");
                        const message = cleanApiMessage(String(job.error || "")) || "The conversion failed";
                        throw new n8n_workflow_1.NodeApiError(this.getNode(), { message, code }, {
                            message,
                            description: describeFailure(400, code, operation),
                            httpCode: "400",
                            itemIndex,
                        });
                    }
                    if (Date.now() > deadline) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "The conversion did not finish within 10 minutes", {
                            itemIndex,
                            description: "The job may still finish on the service, but this run stopped waiting for it. Try a smaller file.",
                        });
                    }
                    await (0, n8n_workflow_1.sleep)(JOB_POLL_MS);
                    job = (await this.helpers.httpRequestWithAuthentication.call(this, "pdfCogApi", {
                        method: "GET",
                        url: `${apiBase}${String(job.statusUrl)}`,
                        json: true,
                    }));
                }
                if (wantsLink && job.result) {
                    return { body: none, contentType: "", fileName: "", replayed, link: job.result };
                }
                const fetched = await this.helpers.httpRequestWithAuthentication.call(this, "pdfCogApi", {
                    method: "GET",
                    url: `${apiBase}${String(job.resultUrl)}`,
                    encoding: "arraybuffer",
                    returnFullResponse: true,
                    ignoreHttpStatusErrors: true,
                    json: false,
                });
                // The result of a job is a file for most operations, and JSON for Read Barcodes: what it is
                // is read from its content type below, as for an answer that came at once.
                sent = {
                    answer: fetched,
                    status: Number(fetched.statusCode || 0),
                    bytes: Buffer.isBuffer(fetched.body) ? fetched.body : Buffer.from(fetched.body),
                };
            }
            const response = sent.answer;
            const statusCode = sent.status;
            const body = sent.bytes;
            const contentType = String(((_f = response.headers) === null || _f === void 0 ? void 0 : _f["content-type"]) || "").toLowerCase();
            const result = OPERATIONS[operation].result;
            const expectsJson = result === "info" || result === "text" || result === "json";
            if (statusCode >= 400 || (contentType.includes("application/json") && !expectsJson)) {
                let message = `PDFCog API error (${statusCode || "unknown"})`;
                let code = "";
                try {
                    const parsed = JSON.parse(body.toString("utf8"));
                    message = cleanApiMessage(parsed.error || "") || parsed.code || message;
                    code = parsed.code || "";
                }
                catch {
                    /* non-JSON body */
                }
                if (code === "server_busy")
                    message = "PDFCog is busy right now";
                else if (code === "too_many_jobs")
                    message = "Too many conversions are running for this account";
                else if (code === "idempotency_in_progress")
                    message = "An earlier attempt of this request is still running";
                else if (code === "idempotency_mismatch")
                    message = "This idempotency key was already used for a different request";
                else if (statusCode === 429)
                    message = "PDFCog request limit reached";
                if (code === "missing_file")
                    message = "The input file is empty";
                throw new n8n_workflow_1.NodeApiError(this.getNode(), { message, code }, {
                    message,
                    description: describeFailure(statusCode, code, operation),
                    httpCode: statusCode ? String(statusCode) : undefined,
                    itemIndex,
                });
            }
            return {
                body,
                contentType,
                fileName: dispositionFileName((_g = response.headers) === null || _g === void 0 ? void 0 : _g["content-disposition"]),
                originalBytes: Number((_h = response.headers) === null || _h === void 0 ? void 0 : _h["x-original-size"]) || 0,
                replayed,
            };
        };
        /** Turn an API result into the output item for the given source file name. */
        const buildItem = async (operation, resource, result, source, inputFileName, outputField, pairedItem, extra = {}, separateFiles = false) => {
            var _a;
            const spec = OPERATIONS[operation];
            const meta = { resource, operation, apiBase, bytes: result.body.length, ...extra };
            if (result.link) {
                // The result stays on PDFCog until the link expires: no binary data on the item.
                meta.bytes = Number(result.link.bytes) || 0;
                if (result.replayed)
                    meta.replayed = true;
                return [{ json: { ...source.json, pdfCog: meta, link: result.link }, binary: source.binary, pairedItem }];
            }
            if (result.job) {
                delete meta.bytes;
                meta.jobId = result.job.jobId;
                meta.status = result.job.status;
                if (result.replayed)
                    meta.replayed = true;
                return [{ json: { ...source.json, pdfCog: meta, job: result.job }, binary: source.binary, pairedItem }];
            }
            if (operation === "compress" && result.originalBytes) {
                meta.originalBytes = result.originalBytes;
                meta.savedPercent = Math.max(0, Math.round((1 - result.body.length / result.originalBytes) * 100));
            }
            // The answer is the outcome of an earlier attempt with the same idempotency key.
            if (result.replayed)
                meta.replayed = true;
            if (spec.result === "json") {
                const parsed = JSON.parse(result.body.toString("utf8"));
                if (!separateFiles) {
                    return [{ json: { ...source.json, ...parsed, pdfCog: meta }, binary: source.binary, pairedItem }];
                }
                // One item per form field or per barcode, each with the file it came from.
                const list = (operation === "getFormFields" ? parsed.fields : parsed.barcodes);
                const entries = Array.isArray(list) ? list : [];
                return entries.map((entry, index) => ({
                    json: { ...entry, pdfCog: { ...meta, index: index + 1, count: entries.length } },
                    binary: source.binary,
                    pairedItem,
                }));
            }
            if (spec.result === "barcode") {
                const format = result.contentType.includes("svg") ? "svg" : result.contentType.includes("pdf") ? "pdf" : "png";
                const mimeType = { svg: "image/svg+xml", pdf: "application/pdf", png: "image/png" }[format];
                const wanted = String(inputFileName || "").replace(/[\\/]/g, "-").replace(/\.(png|svg|pdf)$/i, "").trim() || "barcode";
                const fileName = `${wanted}.${format}`;
                meta.fileName = fileName;
                meta.mimeType = mimeType;
                return [
                    {
                        json: { ...source.json, pdfCog: meta },
                        binary: {
                            ...(source.binary || {}),
                            [outputField]: await this.helpers.prepareBinaryData(result.body, fileName, mimeType),
                        },
                        pairedItem,
                    },
                ];
            }
            if (spec.result === "info") {
                const info = JSON.parse(result.body.toString("utf8"));
                return [{ json: { ...source.json, info, pdfCog: meta }, binary: source.binary, pairedItem }];
            }
            if (spec.result === "text") {
                if (result.contentType.includes("application/json")) {
                    const parsed = JSON.parse(result.body.toString("utf8"));
                    return [{ json: { ...source.json, ...parsed, pdfCog: meta }, binary: source.binary, pairedItem }];
                }
                const text = result.body.toString("utf8");
                return [
                    {
                        json: { ...source.json, text, textFound: /\S/.test(text), pdfCog: meta },
                        binary: source.binary,
                        pairedItem,
                    },
                ];
            }
            const base = baseName(inputFileName);
            let fileName = `${base}${spec.suffix}.pdf`;
            let mimeType = "application/pdf";
            if (spec.result === "zip" || result.contentType.includes("application/zip")) {
                const files = separateFiles ? readStoredZip(result.body) : null;
                if (files === null || files === void 0 ? void 0 : files.length) {
                    const separate = [];
                    for (const [index, file] of files.entries()) {
                        const partName = `${base}-${file.name}`;
                        const partType = /\.png$/i.test(file.name)
                            ? "image/png"
                            : /\.jpe?g$/i.test(file.name)
                                ? "image/jpeg"
                                : "application/pdf";
                        separate.push({
                            json: {
                                ...source.json,
                                pdfCog: {
                                    ...meta,
                                    bytes: file.data.length,
                                    fileName: partName,
                                    mimeType: partType,
                                    index: index + 1,
                                    count: files.length,
                                },
                            },
                            binary: {
                                ...(source.binary || {}),
                                [outputField]: await this.helpers.prepareBinaryData(file.data, partName, partType),
                            },
                            pairedItem,
                        });
                    }
                    return separate;
                }
                if (separateFiles) {
                    meta.note = "The files could not be separated, so the ZIP is returned. Add a Compression node to unpack it.";
                }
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
            if (separateFiles && spec.result !== "pdf") {
                meta.index = 1;
                meta.count = 1;
            }
            return [
                {
                    json: { ...source.json, pdfCog: meta },
                    binary: {
                        ...(source.binary || {}),
                        [outputField]: await this.helpers.prepareBinaryData(result.body, fileName, mimeType),
                    },
                    pairedItem,
                },
            ];
        };
        const rethrow = (error) => {
            if (error instanceof n8n_workflow_1.NodeApiError || error instanceof n8n_workflow_1.NodeOperationError)
                throw error;
            if (httpStatusOf(error) === 429) {
                throw new n8n_workflow_1.NodeApiError(this.getNode(), error, {
                    message: "PDFCog request limit reached",
                    description: describeFailure(429, ""),
                    httpCode: "429",
                });
            }
            throw new n8n_workflow_1.NodeApiError(this.getNode(), error);
        };
        /** The form fields of Convert Image to PDF other than the images. */
        const appendImageOptions = (form, itemIndex) => {
            form.append("pageSize", this.getNodeParameter("imagePageSize", itemIndex, "auto"));
            const rawMargin = this.getNodeParameter("imageMargin", itemIndex, 0);
            const margin = Math.round(Number(rawMargin));
            if (rawMargin === "" || rawMargin === null || !Number.isFinite(margin) || margin < 0 || margin > 144) {
                throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Margin (Points) must be a number from 0 to 144", {
                    itemIndex,
                    description: `The node received "${String(rawMargin)}".`,
                });
            }
            if (margin)
                form.append("margin", String(margin));
        };
        /**
         * A number from an "Additional Options" collection as the API takes it, or undefined when the
         * option was not added. A value outside the range stops the item before any request.
         */
        const numberOption = (options, key, label, range, itemIndex) => {
            var _a;
            const raw = options[key];
            if (raw === undefined || raw === null || raw === "")
                return undefined;
            let value = Number(raw);
            if (range.integer)
                value = Math.round(value);
            else
                value = Number(value.toFixed((_a = range.decimals) !== null && _a !== void 0 ? _a : 6));
            if (typeof raw === "boolean" || !Number.isFinite(value) || value < range.min || value > range.max) {
                throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${label} must be ${range.integer ? "a whole number" : "a number"} from ${range.min} to ${range.max}`, {
                    itemIndex,
                    description: `The node received "${String(raw)}".`,
                });
            }
            return String(value);
        };
        /** A colour from an "Additional Options" collection as "#rrggbb", or undefined when not added. */
        const colorOption = (options, key, label, itemIndex) => {
            const raw = options[key];
            if (raw === undefined || raw === null || String(raw).trim() === "")
                return undefined;
            const color = normalizeColor(raw);
            if (!color) {
                throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${label} must be a hex colour such as #808080`, {
                    itemIndex,
                    description: `The node received "${String(raw).slice(0, 40)}".`,
                });
            }
            return color;
        };
        /** A JSON object parameter (text or an object from an expression) as JSON text. */
        const jsonObjectParameter = (itemIndex, name, label, required) => {
            let raw = this.getNodeParameter(name, itemIndex, "{}");
            if (typeof raw === "string") {
                if (!raw.trim())
                    raw = required ? {} : undefined;
                else {
                    try {
                        raw = JSON.parse(raw);
                    }
                    catch (error) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${label} is not valid JSON`, {
                            itemIndex,
                            description: `Write a JSON object, or map one with an expression. ${error.message}`,
                        });
                    }
                }
            }
            if (raw === undefined)
                return "";
            if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
                throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${label} must be a JSON object`, {
                    itemIndex,
                    description: 'For example {"customer": "Jane Doe", "total": 42}.',
                });
            }
            return JSON.stringify(raw);
        };
        /** Saved templates: JSON in, JSON out. */
        const templateCall = async (operation, itemIndex) => {
            var _a, _b, _c, _d;
            let method = "GET";
            let url = `${apiBase}/api/v1/templates`;
            let body;
            const id = String((_a = this.getNodeParameter("savedTemplateId", itemIndex, "")) !== null && _a !== void 0 ? _a : "").trim();
            const objectOf = (value, label) => {
                if (value === undefined || value === "" || value === null)
                    return undefined;
                let parsed = value;
                if (typeof value === "string") {
                    try {
                        parsed = JSON.parse(value);
                    }
                    catch {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${label} is not valid JSON`, { itemIndex });
                    }
                }
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${label} must be a JSON object`, { itemIndex });
                }
                return parsed;
            };
            if (operation === "saveTemplate") {
                method = "POST";
                const extras = this.getNodeParameter("templateExtras", itemIndex, {});
                body = {
                    name: String(this.getNodeParameter("templateName", itemIndex, "")),
                    template: String(this.getNodeParameter("templateHtml", itemIndex, "")),
                };
                const defaults = objectOf(extras.defaults, "Defaults (JSON)");
                const sample = objectOf(extras.sample, "Sample Data (JSON)");
                if (defaults)
                    body.defaults = defaults;
                if (sample)
                    body.sample = sample;
            }
            else if (operation !== "listTemplates") {
                if (!id) {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Template ID is required for this operation", {
                        itemIndex,
                        description: "Use the ID that Save Template or List Templates returns, for example tpl_…",
                    });
                }
                url += `/${encodeURIComponent(id)}`;
                if (operation === "deleteTemplate")
                    method = "DELETE";
                if (operation === "updateTemplate") {
                    method = "PUT";
                    const changes = this.getNodeParameter("templateUpdate", itemIndex, {});
                    body = {};
                    if (changes.name)
                        body.name = String(changes.name);
                    if (changes.template)
                        body.template = String(changes.template);
                    const defaults = objectOf(changes.defaults, "Defaults (JSON)");
                    const sample = objectOf(changes.sample, "Sample Data (JSON)");
                    if (defaults)
                        body.defaults = defaults;
                    if (sample)
                        body.sample = sample;
                    if (!Object.keys(body).length) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Nothing to update", {
                            itemIndex,
                            description: 'Add at least one field under "Update Fields".',
                        });
                    }
                }
            }
            const request = { method, url, returnFullResponse: true, ignoreHttpStatusErrors: true };
            request["json"] = true;
            if (body)
                request.body = body;
            const answer = await this.helpers.httpRequestWithAuthentication.call(this, "pdfCogApi", request);
            const status = Number(answer.statusCode || 0);
            const data = ((_b = answer.body) !== null && _b !== void 0 ? _b : {});
            if (status >= 400) {
                const code = String((_c = data.code) !== null && _c !== void 0 ? _c : "");
                const message = cleanApiMessage(String((_d = data.error) !== null && _d !== void 0 ? _d : "")) || `PDFCog API error (${status})`;
                throw new n8n_workflow_1.NodeApiError(this.getNode(), { message, code }, {
                    message,
                    description: code === "forbidden_scope" || status === 403
                        ? "This key may not manage templates, or the plan's template limit is reached. Check the key's scopes and plan on pdfcog.com."
                        : describeFailure(status, code),
                    httpCode: String(status),
                    itemIndex,
                });
            }
            return status === 204 || (typeof answer.body === "string" && !answer.body) ? { deleted: true, id } : data;
        };
        /**
         * The values Fill Form sends: field name to value. From the field list, checkboxes are true or
         * false and everything else is text; from JSON, the values are sent as they are, so an expression
         * can give numbers, true and false, or option names.
         */
        const formValuesOf = (itemIndex) => {
            var _a;
            const source = this.getNodeParameter("formValuesSource", itemIndex, "fields");
            if (source === "json") {
                let raw = this.getNodeParameter("formValuesJson", itemIndex, "{}");
                if (typeof raw === "string") {
                    try {
                        raw = raw.trim() ? JSON.parse(raw) : {};
                    }
                    catch (error) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Values (JSON) is not valid JSON", {
                            itemIndex,
                            description: `Write an object of field name to value, for example {"Applicant name": "Jane Doe", "Agree to terms": true}. ${error.message}`,
                        });
                    }
                }
                if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Values (JSON) must be an object of field name to value", {
                        itemIndex,
                        description: 'For example {"Applicant name": "Jane Doe", "Agree to terms": true}.',
                    });
                }
                return raw;
            }
            const list = this.getNodeParameter("formValues", itemIndex, {}).field || [];
            const values = {};
            for (const entry of list) {
                const name = String((_a = entry.name) !== null && _a !== void 0 ? _a : "").trim();
                if (!name) {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Every field to fill needs a name", {
                        itemIndex,
                        description: "Use the full names that Get Form Fields lists, for example Applicant name.",
                    });
                }
                if (entry.type === "checkbox") {
                    const checked = entry.checked;
                    values[name] = typeof checked === "string" ? !/^(false|0|no|off|)$/i.test(checked.trim()) : checked !== false;
                }
                else {
                    values[name] = entry.value === undefined || entry.value === null ? "" : String(entry.value);
                }
            }
            return values;
        };
        // Merge, or images to one PDF, across items is one request for the whole input, so it runs
        // before the per-item loop.
        const firstOperation = items.length > 0 ? this.getNodeParameter("operation", 0) : undefined;
        const acrossItems = (firstOperation === "merge" && this.getNodeParameter("mergeSource", 0, "allItems") === "allItems") ||
            (firstOperation === "convertImage" && this.getNodeParameter("imageSource", 0, "fields") === "allItems");
        if (firstOperation && acrossItems) {
            const isMerge = firstOperation === "merge";
            try {
                const resource = this.getNodeParameter("resource", 0);
                const field = this.getNodeParameter("binaryPropertyName", 0).split(",")[0].trim();
                const outputField = String(this.getNodeParameter("outputBinaryPropertyName", 0, "data") || "").trim() || "data";
                if (isMerge && items.length < 2) {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Merge needs at least two PDFs", {
                        description: 'Only one item arrived. Send one PDF per item, or switch "Take PDFs From" to "Several Fields on Each Item".',
                    });
                }
                const files = [];
                for (let index = 0; index < items.length; index++)
                    files.push(await readPdf(index, field));
                const form = new FormData();
                for (const file of files)
                    appendFile(form, file, isMerge ? "document.pdf" : "image.jpg");
                if (!isMerge)
                    appendImageOptions(form, 0);
                const result = await callApi(firstOperation, form, 0, idempotencyFor(firstOperation, 0, "all"));
                const allItems = items.map((_, index) => ({ item: index }));
                const combined = await buildItem(firstOperation, resource, result, { json: {}, pairedItem: allItems }, isMerge ? "merged.pdf" : "images.pdf", outputField, allItems, { files: files.length });
                returnData.push(...combined);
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
                if (resource === "template") {
                    const templateOperation = this.getNodeParameter("operation", i);
                    const answer = await templateCall(templateOperation, i);
                    const meta = { resource, operation: templateOperation, apiBase };
                    if (templateOperation === "listTemplates" && Array.isArray(answer.templates)) {
                        returnData.push({ json: { ...items[i].json, ...answer, pdfCog: meta }, binary: items[i].binary, pairedItem: { item: i } });
                    }
                    else {
                        returnData.push({ json: { ...items[i].json, template: answer, pdfCog: meta }, binary: items[i].binary, pairedItem: { item: i } });
                    }
                    continue;
                }
                if (resource !== "document") {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), `Unknown resource "${resource}"`, { itemIndex: i });
                }
                const operation = this.getNodeParameter("operation", i);
                const spec = OPERATIONS[operation];
                if (!spec) {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), `Unknown operation "${operation}"`, { itemIndex: i });
                }
                const binaryPropertyName = String((_a = this.getNodeParameter("binaryPropertyName", i, "")) !== null && _a !== void 0 ? _a : "").trim();
                const outputBinaryPropertyName = String(this.getNodeParameter("outputBinaryPropertyName", i, "data") || "").trim() || "data";
                const form = new FormData();
                const extra = {};
                let inputFileName;
                let inputFile;
                const minimumFiles = MULTI_FILE_MINIMUM[operation];
                if (minimumFiles) {
                    const isMerge = operation === "merge";
                    const fields = [];
                    for (const name of binaryPropertyName.split(",").map((part) => part.trim())) {
                        if (!name)
                            continue;
                        for (const field of matchBinaryFields(items[i].binary, name, isMerge ? "pdf" : "image")) {
                            // A pattern never adds a field twice; a field you list twice is used twice.
                            if (!name.includes("*") || !fields.includes(field))
                                fields.push(field);
                        }
                    }
                    if (fields.length < minimumFiles) {
                        const available = Object.keys(items[i].binary || {}).join(", ") || "none";
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), isMerge ? "Merge needs at least two PDFs" : "Convert Image to PDF needs at least one image", {
                            itemIndex: i,
                            description: isMerge
                                ? `List two or more binary fields in "Binary Property", separated by commas, for example data,data2, or use a pattern such as attachment_*. Binary fields on this item: ${available}.`
                                : `Name the binary field that holds the image in "Binary Property". Binary fields on this item: ${available}.`,
                        });
                    }
                    const files = [];
                    for (const field of fields)
                        files.push(await readPdf(i, field));
                    for (const file of files)
                        appendFile(form, file, isMerge ? "document.pdf" : "image.jpg");
                    inputFileName = isMerge ? "merged.pdf" : `${nameWithoutExtension(files[0].binary.fileName, "images")}.pdf`;
                    extra.files = files.length;
                    if (!isMerge)
                        appendImageOptions(form, i);
                }
                else if (RENDER_OPERATIONS.includes(operation)) {
                    if (operation === "convertTemplate") {
                        const saved = this.getNodeParameter("templateSource", i, "inline") === "saved";
                        const value = String((_b = this.getNodeParameter(saved ? "templateId" : "template", i, "")) !== null && _b !== void 0 ? _b : "").trim();
                        if (!value) {
                            throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${saved ? "Template ID" : "Template"} is required for this operation`, {
                                itemIndex: i,
                                description: saved
                                    ? "Paste the ID of a saved template (tpl_…), or map it with an expression."
                                    : "Write the HTML template, or map it from the previous node with an expression.",
                            });
                        }
                        form.append(saved ? "templateId" : "template", saved ? value : String(this.getNodeParameter("template", i, "")));
                        form.append("data", jsonObjectParameter(i, "templateData", "Data (JSON)", true));
                        form.append("missing", this.getNodeParameter("templateMissing", i, "error"));
                    }
                    else {
                        const source = { convertHtml: "html", convertMarkdown: "markdown", convertUrl: "url" }[operation];
                        const label = { html: "HTML", markdown: "Markdown", url: "URL" }[source];
                        const value = String((_c = this.getNodeParameter(source, i, "")) !== null && _c !== void 0 ? _c : "");
                        if (!value.trim()) {
                            throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${label} is required for this operation`, {
                                itemIndex: i,
                                description: `Fill in "${label}", or map it from the previous node with an expression.`,
                            });
                        }
                        form.append(source, source === "url" ? value.trim() : value);
                    }
                    form.append("pageSize", this.getNodeParameter("paperSize", i, "a4"));
                    form.append("orientation", this.getNodeParameter("orientation", i, "portrait"));
                    const margin = String((_d = this.getNodeParameter("margin", i, "")) !== null && _d !== void 0 ? _d : "").trim();
                    if (margin)
                        form.append("margin", margin);
                    form.append("printBackground", this.getNodeParameter("printBackground", i, true) ? "true" : "false");
                    const more = this.getNodeParameter("renderOptions", i, {});
                    if (String((_e = more.header) !== null && _e !== void 0 ? _e : "").trim())
                        form.append("header", String(more.header));
                    if (String((_f = more.footer) !== null && _f !== void 0 ? _f : "").trim())
                        form.append("footer", String(more.footer));
                    if (more.mediaType)
                        form.append("mediaType", String(more.mediaType));
                    if (more.scale !== undefined && more.scale !== "" && Number(more.scale) !== 1)
                        form.append("scale", String(more.scale));
                    if (Number(more.waitFor) > 0)
                        form.append("waitFor", String(Math.round(Number(more.waitFor))));
                    const wanted = String((_g = this.getNodeParameter("outputFileName", i, "document.pdf")) !== null && _g !== void 0 ? _g : "").trim();
                    inputFileName = `${wanted.replace(/[\\/]/g, "-").replace(/\.pdf$/i, "") || "document"}.pdf`;
                }
                else if (operation !== "makeBarcode") {
                    const file = await readPdf(i, binaryPropertyName);
                    appendFile(form, file, operation === "convertOffice" ? "document.docx" : "document.pdf");
                    inputFile = file;
                    inputFileName =
                        operation === "convertOffice" ? `${nameWithoutExtension(file.binary.fileName, "document")}.pdf` : file.binary.fileName;
                }
                if (operation === "watermark") {
                    const options = this.getNodeParameter("watermarkOptions", i, {});
                    const source = this.getNodeParameter("watermarkSource", i, "text");
                    if (source === "image") {
                        const field = String((_h = this.getNodeParameter("watermarkImageProperty", i, "watermark")) !== null && _h !== void 0 ? _h : "").trim() || "watermark";
                        if (!((_j = items[i].binary) === null || _j === void 0 ? void 0 : _j[field])) {
                            const available = Object.keys(items[i].binary || {}).join(", ") || "none";
                            throw new n8n_workflow_1.NodeOperationError(this.getNode(), `No watermark image on property "${field}"`, {
                                itemIndex: i,
                                description: `"Image Binary Property" names the binary field with the PNG or JPEG to stamp. Binary fields on this item: ${available}.`,
                            });
                        }
                        if (field === binaryPropertyName) {
                            throw new n8n_workflow_1.NodeOperationError(this.getNode(), "The watermark image and the PDF are the same binary field", {
                                itemIndex: i,
                                description: 'Put the PDF in "Binary Property" and the PNG or JPEG in another field, named in "Image Binary Property".',
                            });
                        }
                        const image = await readPdf(i, field);
                        form.append("image", new Blob([new Uint8Array(image.buffer)], { type: image.binary.mimeType || "image/png" }), image.binary.fileName || "watermark.png");
                        const scale = numberOption(options, "scale", "Image Scale", { min: 0.05, max: 1 }, i);
                        if (scale !== undefined)
                            form.append("scale", scale);
                        extra.watermark = "image";
                    }
                    else {
                        const text = String((_k = this.getNodeParameter("watermarkText", i, "")) !== null && _k !== void 0 ? _k : "");
                        if (!text.trim()) {
                            throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Text is required for a text watermark", {
                                itemIndex: i,
                                description: 'Fill in "Text", or switch "Watermark" to Image.',
                            });
                        }
                        form.append("text", text);
                        const fontSize = numberOption(options, "fontSize", "Font Size", { min: 6, max: 300 }, i);
                        if (fontSize !== undefined)
                            form.append("fontSize", fontSize);
                        const color = colorOption(options, "color", "Color", i);
                        if (color)
                            form.append("color", color);
                        extra.watermark = "text";
                    }
                    const pages = normalizePages(options.pages);
                    if (pages)
                        form.append("pages", pages);
                    if (options.position)
                        form.append("position", String(options.position));
                    const opacity = numberOption(options, "opacity", "Opacity", { min: 0.05, max: 1 }, i);
                    if (opacity !== undefined)
                        form.append("opacity", opacity);
                    const rotation = numberOption(options, "rotation", "Rotation", { min: -180, max: 180 }, i);
                    if (rotation !== undefined)
                        form.append("rotation", rotation);
                    if (options.layer)
                        form.append("layer", String(options.layer));
                }
                if (operation === "addPageNumbers") {
                    const options = this.getNodeParameter("pageNumberOptions", i, {});
                    const format = String((_l = this.getNodeParameter("pageNumberFormat", i, "{n}")) !== null && _l !== void 0 ? _l : "").trim() || "{n}";
                    if (!format.includes("{n}")) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Format must contain {n} for the page number", {
                            itemIndex: i,
                            description: `For example Page {n} of {total}. The node received "${format.slice(0, 80)}".`,
                        });
                    }
                    form.append("format", format);
                    form.append("position", this.getNodeParameter("pageNumberPosition", i, "bottom-center"));
                    const start = numberOption(options, "start", "Start At", { min: 0, max: 999999, integer: true }, i);
                    if (start !== undefined)
                        form.append("start", start);
                    const pages = normalizePages(options.pages);
                    if (pages)
                        form.append("pages", pages);
                    const fontSize = numberOption(options, "fontSize", "Font Size", { min: 6, max: 48 }, i);
                    if (fontSize !== undefined)
                        form.append("fontSize", fontSize);
                    const color = colorOption(options, "color", "Color", i);
                    if (color)
                        form.append("color", color);
                    const margin = numberOption(options, "margin", "Margin (Points)", { min: 0, max: 144 }, i);
                    if (margin !== undefined)
                        form.append("margin", margin);
                }
                if (operation === "fillForm") {
                    const options = this.getNodeParameter("fillFormOptions", i, {});
                    const flatten = this.getNodeParameter("flatten", i, false);
                    const values = formValuesOf(i);
                    if (!Object.keys(values).length && !flatten) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Fill Form needs at least one field to fill", {
                            itemIndex: i,
                            description: 'Add a field under "Fields to Fill" or in "Values (JSON)", or turn on Flatten to flatten the form as it is.',
                        });
                    }
                    form.append("fields", JSON.stringify(values));
                    if (flatten)
                        form.append("flatten", "true");
                    if (options.strict === false)
                        form.append("strict", "false");
                    extra.fields = Object.keys(values).length;
                }
                if (operation === "makeBarcode") {
                    const options = this.getNodeParameter("barcodeOptions", i, {});
                    const raw = this.getNodeParameter("barcodeText", i, "");
                    const text = typeof raw === "string" ? raw : raw === null || raw === undefined ? "" : String(raw);
                    if (!text.length) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Text is required to make a barcode", {
                            itemIndex: i,
                            description: 'Fill in "Text", or map it from the previous node with an expression.',
                        });
                    }
                    const type = this.getNodeParameter("barcodeType", i, "qrcode");
                    const format = this.getNodeParameter("barcodeFormat", i, "png");
                    const matrix = MATRIX_BARCODES.includes(type);
                    form.append("text", text);
                    form.append("type", type);
                    form.append("format", format);
                    const scale = numberOption(options, "scale", "Scale", { min: 1, max: 10, integer: true }, i);
                    if (scale !== undefined)
                        form.append("scale", scale);
                    const margin = numberOption(options, "margin", "Quiet Zone (Modules)", { min: 0, max: 50, integer: true }, i);
                    if (margin !== undefined)
                        form.append("margin", margin);
                    // Options that belong to one kind of code are left out for the others, so switching the
                    // type does not leave a setting behind that the service would refuse.
                    if (!matrix) {
                        const height = numberOption(options, "height", "Bar Height (Mm)", { min: 5, max: 50, decimals: 1 }, i);
                        if (height !== undefined)
                            form.append("height", height);
                        if (options.includeText === true)
                            form.append("includeText", "true");
                    }
                    if (type === "qrcode" && options.errorCorrection)
                        form.append("errorCorrection", String(options.errorCorrection));
                    const color = colorOption(options, "color", "Color", i);
                    if (color)
                        form.append("color", color);
                    if (options.transparent === true)
                        form.append("background", "transparent");
                    else {
                        const background = colorOption(options, "background", "Background Color", i);
                        if (background)
                            form.append("background", background);
                    }
                    inputFileName = String((_m = options.fileName) !== null && _m !== void 0 ? _m : "").trim() || "barcode";
                    extra.barcodeType = type;
                }
                if (operation === "readBarcodes" && inputFile) {
                    const options = this.getNodeParameter("readBarcodeOptions", i, {});
                    const types = Array.isArray(options.types) ? options.types : [];
                    if (types.length)
                        form.append("types", types.join(","));
                    // Pages and resolution are for PDFs; an image is read as it is.
                    if (inputFile.buffer.subarray(0, 5).toString("latin1") === "%PDF-") {
                        const pages = normalizePages(options.pages);
                        if (pages)
                            form.append("pages", pages);
                        const dpi = numberOption(options, "dpi", "Resolution (DPI)", { min: 100, max: 300, integer: true }, i);
                        if (dpi !== undefined)
                            form.append("dpi", dpi);
                    }
                }
                if (operation === "readInvoice") {
                    // The built-in invoice template of parse-document; scans are read by OCR on the service.
                    const options = this.getNodeParameter("readInvoiceOptions", i, {});
                    form.append("templateId", "invoice");
                    const pages = normalizePages(options.pages);
                    if (pages)
                        form.append("pages", pages);
                }
                if (operation === "compress") {
                    const level = this.getNodeParameter("compressionLevel", i, "balanced");
                    form.append("level", level);
                    if (level !== "light" && this.getNodeParameter("grayscale", i, false))
                        form.append("grayscale", "true");
                }
                if (operation === "unlock" || operation === "protect") {
                    const password = this.getNodeParameter("password", i);
                    if (!password) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Password is required for this operation", { itemIndex: i });
                    }
                    form.append("password", password);
                }
                if (["deletePages", "extractPages", "extractText", "renderImage", "rotate", "split"].includes(operation)) {
                    const pages = normalizePages(this.getNodeParameter("pages", i, ""));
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
                    const rawAngle = this.getNodeParameter("angle", i, "90");
                    const angle = ((Number(rawAngle) % 360) + 360) % 360;
                    if (rawAngle === "" || rawAngle === null || ![90, 180, 270].includes(angle)) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Angle must be 90, 180 or 270 degrees", {
                            itemIndex: i,
                            description: `The node received "${String(rawAngle)}".`,
                        });
                    }
                    form.append("angle", String(angle));
                }
                if (operation === "extractText") {
                    form.append("format", this.getNodeParameter("textFormat", i, "text"));
                    if (this.getNodeParameter("keepLayout", i, false))
                        form.append("layout", "true");
                }
                if (operation === "renderImage") {
                    form.append("format", this.getNodeParameter("imageFormat", i, "png"));
                    const rawDpi = this.getNodeParameter("dpi", i, 100);
                    const dpi = Math.round(Number(rawDpi));
                    if (rawDpi === "" || rawDpi === null || !Number.isFinite(dpi) || dpi < 30 || dpi > 200) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), "Resolution (DPI) must be a number from 30 to 200", {
                            itemIndex: i,
                            description: `The node received "${String(rawDpi)}".`,
                        });
                    }
                    form.append("dpi", String(dpi));
                }
                const result = await callApi(operation, form, i, idempotencyFor(operation, i, String(i)));
                const separateFiles = JSON_LIST_OPERATIONS.includes(operation)
                    ? this.getNodeParameter("splitIntoItems", i, false)
                    : (operation === "split" || operation === "renderImage") &&
                        this.getNodeParameter("filesOutput", i, "zip") === "items";
                const built = await buildItem(operation, resource, result, items[i], inputFileName, outputBinaryPropertyName, { item: i }, extra, separateFiles);
                returnData.push(...built);
            }
            catch (error) {
                if (this.continueOnFail()) {
                    // Keep the item's data and file, so an error branch can still work with them.
                    returnData.push({
                        json: { ...items[i].json, error: error.message },
                        binary: items[i].binary,
                        pairedItem: { item: i },
                    });
                    continue;
                }
                rethrow(error);
            }
        }
        return [returnData];
    }
}
exports.PdfCog = PdfCog;
