"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuickPdfApi = void 0;
class QuickPdfApi {
    constructor() {
        this.name = "quickPdfApi";
        this.displayName = "Quick PDF Tools API";
        this.documentationUrl = "https://quickpdftools.net/developers/n8n/?utm_source=n8n&utm_medium=node&utm_campaign=credential";
        this.icon = {
            light: "file:quickpdf.svg",
            dark: "file:quickpdf.svg",
        };
        this.supportedNodes = ["n8n-nodes-quickpdf.quickPdf"];
        this.properties = [
            {
                displayName: "API Key",
                name: "apiKey",
                type: "string",
                typeOptions: { password: true },
                default: "",
                required: true,
                description: 'Key starting with qpdf_live_. Create one at <a href="https://quickpdftools.net/developers/?utm_source=n8n&utm_medium=node&utm_campaign=credential#keys" target="_blank">quickpdftools.net/developers</a>.',
            },
            {
                displayName: "API Base URL",
                name: "apiBase",
                type: "string",
                default: "https://api.quickpdftools.net",
                required: true,
                description: "Leave as is unless Quick PDF Tools support gave you a different address",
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
exports.QuickPdfApi = QuickPdfApi;
