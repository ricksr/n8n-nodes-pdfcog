"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuickPdf = void 0;
const n8n_workflow_1 = require("n8n-workflow");
const OPERATIONS = {
    compress: { path: "compress", result: "pdf", suffix: "-compressed" },
    convertHtml: { path: "from-html", result: "pdf", suffix: "" },
    convertImage: { path: "from-image", result: "pdf", suffix: "" },
    convertMarkdown: { path: "from-markdown", result: "pdf", suffix: "" },
    convertOffice: { path: "from-office", result: "pdf", suffix: "" },
    convertUrl: { path: "from-url", result: "pdf", suffix: "" },
    deletePages: { path: "delete-pages", result: "pdf", suffix: "-pages-deleted" },
    extractPages: { path: "extract-pages", result: "pdf", suffix: "-extracted" },
    extractText: { path: "to-text", result: "text", suffix: "" },
    getInfo: { path: "info", result: "info", suffix: "" },
    merge: { path: "merge", result: "pdf", suffix: "" },
    ocr: { path: "ocr", result: "pdf", suffix: "-ocr" },
    protect: { path: "protect", result: "pdf", suffix: "-protected" },
    renderImage: { path: "to-image", result: "image", suffix: "-pages" },
    repair: { path: "repair", result: "pdf", suffix: "-repaired" },
    rotate: { path: "rotate", result: "pdf", suffix: "-rotated" },
    split: { path: "split", result: "zip", suffix: "-split" },
    unlock: { path: "unlock", result: "pdf", suffix: "-unlocked" },
};
const FILE_RESULT_OPERATIONS = [
    "compress",
    "convertHtml",
    "convertImage",
    "convertMarkdown",
    "convertOffice",
    "convertUrl",
    "deletePages",
    "extractPages",
    "merge",
    "ocr",
    "protect",
    "renderImage",
    "repair",
    "rotate",
    "split",
    "unlock",
];
/** Operations that print text or a web address with a browser. They read no file from the item. */
const RENDER_OPERATIONS = ["convertHtml", "convertMarkdown", "convertUrl"];
/** Operations that read their input from a binary field of the item. */
const FILE_INPUT_OPERATIONS = Object.keys(OPERATIONS).filter((operation) => !RENDER_OPERATIONS.includes(operation));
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
    return base || "https://api.quickpdftools.net";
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
/** What the API says, without the parts that only make sense to someone calling it by hand. */
function cleanApiMessage(message) {
    return message
        .replace(/\s*(?:Unlock it first with|Try) \/api\/v1\/pdf\/[a-z-]+(?: first)?\./i, "")
        .replace(/\s*Send "pages" to group them\./i, "")
        .trim();
}
/** Plain-language help for the failures a workflow builder can act on. */
function describeFailure(statusCode, code) {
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
            description: "Convert HTML, web pages, Markdown, Office files and images to PDF, compress, OCR, merge, split, rotate, unlock, protect and repair PDFs. Works on n8n Cloud.",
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
                            name: "Get Info",
                            value: "getInfo",
                            description: "Read page count, page sizes, encryption status and document properties",
                            action: "Get info about a PDF",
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
            ],
        };
    }
    async execute() {
        var _a, _b, _c, _d, _e, _f;
        const items = this.getInputData();
        const returnData = [];
        const credentials = await this.getCredentials("quickPdfApi");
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
        /** Send the form and return the result body, or throw the API's own error message. */
        const callApi = async (operation, form, itemIndex) => {
            var _a, _b, _c;
            const send = async () => {
                const answer = await this.helpers.httpRequestWithAuthentication.call(this, "quickPdfApi", {
                    method: "POST",
                    url: `${apiBase}/api/v1/pdf/${OPERATIONS[operation].path}`,
                    body: form,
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
            let sent = await send();
            for (const wait of BUSY_RETRY_WAITS_MS) {
                if (sent.status !== 429 || !(sent.bytes.includes("server_busy") || sent.bytes.includes("too_many_jobs")))
                    break;
                await (0, n8n_workflow_1.sleep)(wait);
                sent = await send();
            }
            // A conversion that outlasts the API's own wait answers 202 with a job: follow it to its file.
            if (sent.status === 202) {
                let job = JSON.parse(sent.bytes.toString("utf8"));
                const deadline = Date.now() + JOB_TIMEOUT_MS;
                while (job.status !== "ready") {
                    if (job.status === "failed" || job.status === "cancelled") {
                        const code = String(job.code || "processing_failed");
                        const message = cleanApiMessage(String(job.error || "")) || "The conversion failed";
                        throw new n8n_workflow_1.NodeApiError(this.getNode(), { message, code }, {
                            message,
                            description: describeFailure(400, code),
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
                    job = (await this.helpers.httpRequestWithAuthentication.call(this, "quickPdfApi", {
                        method: "GET",
                        url: `${apiBase}${String(job.statusUrl)}`,
                        json: true,
                    }));
                }
                const fetched = await this.helpers.httpRequestWithAuthentication.call(this, "quickPdfApi", {
                    method: "GET",
                    url: `${apiBase}${String(job.resultUrl)}`,
                    encoding: "arraybuffer",
                    returnFullResponse: true,
                    ignoreHttpStatusErrors: true,
                    json: false,
                });
                sent = {
                    answer: fetched,
                    status: Number(fetched.statusCode || 0),
                    bytes: Buffer.isBuffer(fetched.body) ? fetched.body : Buffer.from(fetched.body),
                };
            }
            const response = sent.answer;
            const statusCode = sent.status;
            const body = sent.bytes;
            const contentType = String(((_a = response.headers) === null || _a === void 0 ? void 0 : _a["content-type"]) || "").toLowerCase();
            const result = OPERATIONS[operation].result;
            const expectsJson = result === "info" || result === "text";
            if (statusCode >= 400 || (contentType.includes("application/json") && !expectsJson)) {
                let message = `Quick PDF API error (${statusCode || "unknown"})`;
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
                    message = "Quick PDF Tools is busy right now";
                else if (code === "too_many_jobs")
                    message = "Too many conversions are running for this account";
                else if (statusCode === 429)
                    message = "Quick PDF Tools request limit reached";
                if (code === "missing_file")
                    message = "The input file is empty";
                throw new n8n_workflow_1.NodeApiError(this.getNode(), { message, code }, {
                    message,
                    description: describeFailure(statusCode, code),
                    httpCode: statusCode ? String(statusCode) : undefined,
                    itemIndex,
                });
            }
            return {
                body,
                contentType,
                fileName: dispositionFileName((_b = response.headers) === null || _b === void 0 ? void 0 : _b["content-disposition"]),
                originalBytes: Number((_c = response.headers) === null || _c === void 0 ? void 0 : _c["x-original-size"]) || 0,
            };
        };
        /** Turn an API result into the output item for the given source file name. */
        const buildItem = async (operation, resource, result, source, inputFileName, outputField, pairedItem, extra = {}, separateFiles = false) => {
            var _a;
            const spec = OPERATIONS[operation];
            const meta = { resource, operation, apiBase, bytes: result.body.length, ...extra };
            if (operation === "compress" && result.originalBytes) {
                meta.originalBytes = result.originalBytes;
                meta.savedPercent = Math.max(0, Math.round((1 - result.body.length / result.originalBytes) * 100));
            }
            if (spec.result === "info") {
                const info = JSON.parse(result.body.toString("utf8"));
                return [{ json: { ...source.json, info, quickPdf: meta }, binary: source.binary, pairedItem }];
            }
            if (spec.result === "text") {
                if (result.contentType.includes("application/json")) {
                    const parsed = JSON.parse(result.body.toString("utf8"));
                    return [{ json: { ...source.json, ...parsed, quickPdf: meta }, binary: source.binary, pairedItem }];
                }
                const text = result.body.toString("utf8");
                return [
                    {
                        json: { ...source.json, text, textFound: /\S/.test(text), quickPdf: meta },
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
                                quickPdf: {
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
                    json: { ...source.json, quickPdf: meta },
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
                    message: "Quick PDF Tools request limit reached",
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
                const result = await callApi(firstOperation, form, 0);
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
                    const source = { convertHtml: "html", convertMarkdown: "markdown", convertUrl: "url" }[operation];
                    const label = { html: "HTML", markdown: "Markdown", url: "URL" }[source];
                    const value = String((_b = this.getNodeParameter(source, i, "")) !== null && _b !== void 0 ? _b : "");
                    if (!value.trim()) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${label} is required for this operation`, {
                            itemIndex: i,
                            description: `Fill in "${label}", or map it from the previous node with an expression.`,
                        });
                    }
                    form.append(source, source === "url" ? value.trim() : value);
                    form.append("pageSize", this.getNodeParameter("paperSize", i, "a4"));
                    form.append("orientation", this.getNodeParameter("orientation", i, "portrait"));
                    const margin = String((_c = this.getNodeParameter("margin", i, "")) !== null && _c !== void 0 ? _c : "").trim();
                    if (margin)
                        form.append("margin", margin);
                    form.append("printBackground", this.getNodeParameter("printBackground", i, true) ? "true" : "false");
                    const more = this.getNodeParameter("renderOptions", i, {});
                    if (String((_d = more.header) !== null && _d !== void 0 ? _d : "").trim())
                        form.append("header", String(more.header));
                    if (String((_e = more.footer) !== null && _e !== void 0 ? _e : "").trim())
                        form.append("footer", String(more.footer));
                    if (more.mediaType)
                        form.append("mediaType", String(more.mediaType));
                    if (more.scale !== undefined && more.scale !== "" && Number(more.scale) !== 1)
                        form.append("scale", String(more.scale));
                    if (Number(more.waitFor) > 0)
                        form.append("waitFor", String(Math.round(Number(more.waitFor))));
                    const wanted = String((_f = this.getNodeParameter("outputFileName", i, "document.pdf")) !== null && _f !== void 0 ? _f : "").trim();
                    inputFileName = `${wanted.replace(/[\\/]/g, "-").replace(/\.pdf$/i, "") || "document"}.pdf`;
                }
                else {
                    const file = await readPdf(i, binaryPropertyName);
                    appendFile(form, file, operation === "convertOffice" ? "document.docx" : "document.pdf");
                    inputFileName =
                        operation === "convertOffice" ? `${nameWithoutExtension(file.binary.fileName, "document")}.pdf` : file.binary.fileName;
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
                const result = await callApi(operation, form, i);
                const separateFiles = (operation === "split" || operation === "renderImage") &&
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
exports.QuickPdf = QuickPdf;
