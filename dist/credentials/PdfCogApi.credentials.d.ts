import type { ICredentialTestRequest, ICredentialType, INodeProperties } from "n8n-workflow";
export declare class PdfCogApi implements ICredentialType {
    name: string;
    displayName: string;
    documentationUrl: string;
    icon: {
        readonly light: "file:pdfcog.svg";
        readonly dark: "file:pdfcog.svg";
    };
    supportedNodes: string[];
    properties: INodeProperties[];
    authenticate: {
        type: "generic";
        properties: {
            headers: {
                Authorization: string;
            };
        };
    };
    test: ICredentialTestRequest;
}
