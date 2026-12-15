import type { ICredentialTestRequest, ICredentialType, INodeProperties } from "n8n-workflow";

export class QuickPdfApi implements ICredentialType {
  name = "quickPdfApi";

  displayName = "Quick PDF Tools API";

  documentationUrl = "https://quickpdftools.net/developers/n8n/?utm_source=n8n&utm_medium=node&utm_campaign=credential";

  icon = {
    light: "file:quickpdf.svg",
    dark: "file:quickpdf.svg",
  } as const;

  supportedNodes = ["n8n-nodes-quickpdf.quickPdf"];

  properties: INodeProperties[] = [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      typeOptions: { password: true },
      default: "",
      required: true,
      description:
        'Key starting with qpdf_live_. Create one at <a href="https://quickpdftools.net/developers/?utm_source=n8n&utm_medium=node&utm_campaign=credential#keys" target="_blank">quickpdftools.net/developers</a>.',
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

  authenticate = {
    type: "generic" as const,
    properties: {
      headers: {
        // trim(): a key pasted with a space or a line break would make an invalid header.
        Authorization: '=Bearer {{$credentials.apiKey.trim()}}',
      },
    },
  };

  // The usage endpoint needs a valid key and does not count against the request allowance.
  test: ICredentialTestRequest = {
    request: {
      baseURL: "={{$credentials.apiBase.replace(/\\/$/, '')}}",
      url: "/api/v1/usage",
      method: "GET",
    },
  };
}