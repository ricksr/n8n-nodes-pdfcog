"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PdfCogApi = void 0;
class PdfCogApi {
    constructor() {
        this.name = "pdfCogApi";
        this.displayName = "PDFCog API";
        this.documentationUrl = "https://pdfcog.com/integrations/n8n/?utm_source=n8n&utm_medium=node&utm_campaign=credential";
        this.icon = {
            light: "file:pdfcog.svg",
            dark: "file:pdfcog.svg",
        };
        this.supportedNodes = ["n8n-nodes-quickpdf.pdfCog"];
        this.properties = [
            {
                displayName: "API Key",
                name: "apiKey",
                type: "string",
                typeOptions: { password: true },
                default: "",
                required: true,
                description: 'Key starting with pdfcog_live_. Create one at <a href="https://pdfcog.com/dashboard/?utm_source=n8n&utm_medium=node&utm_campaign=credential#keys" target="_blank">pdfcogtools.net/developers</a>.',
            },
            {
                displayName: "API Base URL",
                name: "apiBase",
                type: "string",
                default: "https://api.pdfcog.com",
                required: true,
                description: "Leave as is unless PDFCog support gave you a different address",
            },
        ];
        this.authenticate = {
            type: "generic",
            properties: {
                headers: {
                    // trim(): a key pasted with a space or a line break would make an invalid header.
                    Authorization: '=Bearer {{$credentials.apiKey.trim()}}',
                },
            },
        };
        // The usage endpoint needs a valid key and does not count against the request allowance.
        this.test = {
            request: {
                baseURL: "={{$credentials.apiBase.replace(/\\/$/, '')}}",
                url: "/api/v1/usage",
                method: "GET",
            },
        };
    }
}
exports.PdfCogApi = PdfCogApi;
