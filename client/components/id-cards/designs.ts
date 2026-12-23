import type { IdCardDesignKey, IdCardDesignMeta, IdCardTheme } from './types';

export type DesignStructure = 'classic' | 'crest' | 'split' | 'lanyard' | 'hero' | 'banner';
export type QrPos = 'br' | 'bl' | 'bc' | 'tr';
export type QrMode = 'slot' | 'footer';
export type TitleMode = 'none' | 'header' | 'body';
export type FieldLayout = 'rows' | 'stacked';
export type PhotoPos = 'left' | 'right' | 'top';

export type DesignDef = IdCardDesignMeta & {
    structure: DesignStructure;
    theme: IdCardTheme;
    orientation: 'portrait' | 'landscape';
    photoShape: 'rounded' | 'round' | 'square';
    photoPosition: PhotoPos;
    photoW: number;
    photoH: number;
    qrSize: number;
    qrPos: QrPos;
    qrMode: QrMode;
    titleMode: TitleMode;
    fieldLayout: FieldLayout;
};

export const DEFAULT_ELEMENTS = {
    logoW: 10,
    logoH: 10,
    photoW: 20,
    photoH: 24,
    schoolSize: 10,
    schoolBold: true,
    schoolAlign: 'left' as const,
    nameSize: 13,
    nameBold: true,
    nameAlign: 'left' as const,
    roleSize: 10,
    roleBold: true,
    roleAlign: 'left' as const,
    idSize: 8.5,
    idBold: true,
    idAlign: 'left' as const,
    showAdmission: true,
    validSize: 8,
    validBold: true,
    validAlign: 'left' as const,
    qrShow: true,
    qrSize: 12,
};

const L = {
    orientation: 'landscape' as const,
    photoShape: 'rounded' as const,
    photoPosition: 'left' as const,
    photoW: 20,
    photoH: 24,
    qrSize: 10,
    qrPos: 'br' as const,
    qrMode: 'footer' as const,
    titleMode: 'none' as const,
    fieldLayout: 'stacked' as const,
};

const P = {
    orientation: 'portrait' as const,
    photoShape: 'round' as const,
    photoPosition: 'top' as const,
    photoW: 28,
    photoH: 28,
    qrSize: 11,
    qrPos: 'br' as const,
    qrMode: 'slot' as const,
    titleMode: 'none' as const,
    fieldLayout: 'stacked' as const,
};

export const ALL_DESIGN_DEFS: DesignDef[] = [
    { key: 'emerald', name: 'Emerald', hint: 'Landscape · teal header', structure: 'classic', ...L, theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#ffffff' } },
    { key: 'crest', name: 'Crest', hint: 'Portrait · centered badge', structure: 'crest', ...P, photoW: 22, photoH: 22, qrSize: 12, qrPos: 'bc', qrMode: 'footer', theme: { primary: '#215E61', accent: '#c9a227', background: '#fbf8f1', text: '#233D4D', headerText: '#215E61', footerText: '#215E61' } },
    { key: 'sunrise', name: 'Sunrise', hint: 'Landscape · orange to teal', structure: 'classic', ...L, theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#215E61' } },
    { key: 'ribbon', name: 'Ribbon', hint: 'Landscape · diagonal ribbon', structure: 'classic', ...L, theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#c2410c' } },
    { key: 'navyband', name: 'Navy Band', hint: 'Landscape · navy header', structure: 'classic', ...L, theme: { primary: '#1b2f3d', accent: '#c9a227', background: '#f7f4ea', text: '#233D4D', headerText: '#f5e6b8', footerText: '#f5e6b8' } },
    { key: 'executive', name: 'Executive', hint: 'Landscape · navy gold', structure: 'classic', ...L, theme: { primary: '#1b2f3d', accent: '#c9a227', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#c9a227' } },
    { key: 'staffsplit', name: 'Split Panel', hint: 'Landscape · side panel', structure: 'split', ...L, photoW: 18, photoH: 22, qrSize: 10, theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#215E61' } },
    { key: 'lanyard', name: 'Lanyard', hint: 'Portrait · punch-hole', structure: 'lanyard', ...P, photoW: 22, photoH: 22, qrSize: 12, qrPos: 'bc', qrMode: 'footer', theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#215E61', footerText: '#215E61' } },
    { key: 'slate', name: 'Slate', hint: 'Landscape · dark', structure: 'classic', ...L, photoShape: 'round', photoW: 22, photoH: 22, theme: { primary: '#1b2f3d', accent: '#215E61', background: '#1b2f3d', text: '#ffffff', headerText: '#ffffff', footerText: '#FE7F2D' } },
    { key: 'goldline', name: 'Gold Line', hint: 'Landscape · gold border', structure: 'classic', ...L, photoPosition: 'right', theme: { primary: '#215E61', accent: '#c9a227', background: '#ffffff', text: '#233D4D', headerText: '#1b2f3d', footerText: '#7a5c12' } },

    { key: 'archphoto', name: 'Fauget', hint: 'Landscape · arched photo right', structure: 'banner', ...L, photoShape: 'rounded', photoPosition: 'right', photoW: 22, photoH: 28, qrSize: 10, qrPos: 'bl', qrMode: 'slot', titleMode: 'body', fieldLayout: 'rows', theme: { primary: '#0f766e', accent: '#5eead4', background: '#ffffff', text: '#115e59', headerText: '#0f766e', footerText: '#115e59' } },
    { key: 'geoheader', name: 'Salford', hint: 'Landscape · geometric header', structure: 'banner', ...L, photoShape: 'round', photoW: 26, photoH: 26, qrSize: 11, qrPos: 'bl', qrMode: 'slot', titleMode: 'header', fieldLayout: 'rows', theme: { primary: '#0f766e', accent: '#5eead4', background: '#ffffff', text: '#134e4a', headerText: '#ffffff', footerText: '#134e4a' } },
    { key: 'ribbonlane', name: 'Ribbon Lane', hint: 'Landscape · side ribbons', structure: 'banner', ...L, photoShape: 'square', photoW: 20, photoH: 24, qrSize: 11, qrPos: 'bl', qrMode: 'slot', titleMode: 'none', fieldLayout: 'rows', theme: { primary: '#1d4ed8', accent: '#eab308', background: '#eef4ff', text: '#1e3a8a', headerText: '#ffffff', footerText: '#1d4ed8' } },

    { key: 'portraitglow', name: 'Boston Glow', hint: 'Portrait · large circular photo', structure: 'hero', ...P, photoW: 34, photoH: 34, qrSize: 11, qrPos: 'bc', theme: { primary: '#111827', accent: '#f59e0b', background: '#fff7ed', text: '#111827', headerText: '#111827', footerText: '#6b7280' } },
    { key: 'diagstripe', name: 'Diag Stripe', hint: 'Portrait · teal diagonals', structure: 'hero', ...P, photoShape: 'rounded', photoW: 26, photoH: 26, qrSize: 11, fieldLayout: 'rows', theme: { primary: '#0e7490', accent: '#155e75', background: '#ffffff', text: '#0f172a', headerText: '#ffffff', footerText: '#0e7490' } },
    { key: 'orangewave', name: 'Orange Wave', hint: 'Portrait · orange waves + QR', structure: 'hero', ...P, photoW: 28, photoH: 28, qrSize: 12, fieldLayout: 'rows', theme: { primary: '#f15a24', accent: '#1f2937', background: '#ffffff', text: '#111827', headerText: '#ffffff', footerText: '#111827' } },
    { key: 'waveteal', name: 'Wave Teal', hint: 'Portrait · teal / orange waves', structure: 'hero', ...P, photoShape: 'square', photoW: 22, photoH: 26, qrSize: 11, theme: { primary: '#14b8a6', accent: '#f97316', background: '#ffffff', text: '#0f766e', headerText: '#0f766e', footerText: '#0f766e' } },
    { key: 'rusafi', name: 'Rusafi', hint: 'Portrait · navy + gold ring', structure: 'hero', ...P, photoW: 28, photoH: 28, qrSize: 11, fieldLayout: 'rows', theme: { primary: '#0b1c3d', accent: '#e8a317', background: '#ffffff', text: '#1b2f3d', headerText: '#ffffff', footerText: '#0b1c3d' } },
    { key: 'cornercut', name: 'Corner Cut', hint: 'Portrait · yellow corner ring', structure: 'hero', ...P, photoW: 28, photoH: 28, qrSize: 11, fieldLayout: 'rows', theme: { primary: '#f5a623', accent: '#111827', background: '#d4d4d4', text: '#374151', headerText: '#ffffff', footerText: '#374151' } },

    { key: 'metro', name: 'Metro', hint: 'Landscape · left color bar', structure: 'classic', ...L, theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#215E61' } },
    { key: 'duotone', name: 'Duotone', hint: 'Landscape · two-tone split', structure: 'split', ...L, photoW: 18, photoH: 22, theme: { primary: '#1e3a5f', accent: '#f97316', background: '#fff7ed', text: '#1e3a5f', headerText: '#ffffff', footerText: '#1e3a5f' } },
    { key: 'frame', name: 'Frame', hint: 'Landscape · photo as left frame', structure: 'split', ...L, photoW: 24, photoH: 32, qrSize: 10, theme: { primary: '#233D4D', accent: '#215E61', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#233D4D' } },
    { key: 'badgecircle', name: 'Badge Circle', hint: 'Portrait · circular badge', structure: 'crest', ...P, photoW: 26, photoH: 26, qrSize: 12, qrPos: 'bc', qrMode: 'footer', theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#215E61', footerText: '#215E61' } },
    { key: 'aurora', name: 'Aurora', hint: 'Portrait · soft gradient', structure: 'hero', ...P, photoW: 30, photoH: 30, qrSize: 11, qrPos: 'bc', theme: { primary: '#4f46e5', accent: '#06b6d4', background: '#eef2ff', text: '#1e1b4b', headerText: '#312e81', footerText: '#4f46e5' } },
    { key: 'linen', name: 'Linen', hint: 'Landscape · cream formal', structure: 'classic', ...L, theme: { primary: '#3f6212', accent: '#ca8a04', background: '#faf6e8', text: '#3f3f2a', headerText: '#faf6e8', footerText: '#3f6212' } },
    { key: 'pulse', name: 'Pulse', hint: 'Landscape · teal accent', structure: 'banner', ...L, qrSize: 10, qrPos: 'tr', qrMode: 'slot', titleMode: 'none', fieldLayout: 'rows', theme: { primary: '#215E61', accent: '#14b8a6', background: '#ffffff', text: '#134e4a', headerText: '#ffffff', footerText: '#215E61' } },
];

export const DESIGN_KEYS = ALL_DESIGN_DEFS.map(d => d.key);

export const DEFAULT_THEMES: Record<IdCardDesignKey, IdCardTheme> = Object.fromEntries(
    ALL_DESIGN_DEFS.map(d => [d.key, d.theme])
) as Record<IdCardDesignKey, IdCardTheme>;

export function getDesign(key: string): DesignDef {
    return ALL_DESIGN_DEFS.find(d => d.key === key) || ALL_DESIGN_DEFS[0];
}

export function nativeSize(def: DesignDef) {
    if (def.orientation === 'portrait') {
        return { orientation: 'portrait' as const, widthMm: 54, heightMm: 86, sizePreset: 'cr80p' as const, cardsPerRow: 3 as const };
    }
    return { orientation: 'landscape' as const, widthMm: 86, heightMm: 54, sizePreset: 'cr80' as const, cardsPerRow: 2 as const };
}
