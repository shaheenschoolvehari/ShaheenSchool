import '@tiptap/core';

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        fontSize: {
            setFontSize: (fontSize: string) => ReturnType;
            unsetFontSize: () => ReturnType;
        };
        lineHeight: {
            setLineHeight: (lineHeight: string) => ReturnType;
            unsetLineHeight: () => ReturnType;
        };
        indent: {
            indent: () => ReturnType;
            outdent: () => ReturnType;
        };
        pageBreak: {
            setPageBreak: () => ReturnType;
        };
    }
}

declare module 'mammoth' {
    const mammoth: {
        convertToHtml: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string; messages?: unknown[] }>;
    };
    export default mammoth;
}
