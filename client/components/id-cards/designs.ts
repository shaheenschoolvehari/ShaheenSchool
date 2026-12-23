import type { IdCardDesignKey, IdCardDesignMeta, IdCardTheme, CardElements } from './types';

export type DesignStructure = 'classic' | 'crest' | 'split' | 'lanyard' | 'hero' | 'banner';

export type DesignDef = IdCardDesignMeta & {
    structure: DesignStructure;
    theme: IdCardTheme;
    preferPortrait?: boolean;
};

export const DEFAULT_ELEMENTS: CardElements = {
    logoW: 11,
    logoH: 11,
    photoW: 20,
    photoH: 24,
    schoolSize: 10,
    schoolBold: true,
    schoolAlign: 'left',
    nameSize: 13,
    nameBold: true,
    nameAlign: 'left',
    roleSize: 10,
    roleBold: true,
    roleAlign: 'left',
    idSize: 9,
    idBold: true,
    idAlign: 'left',
    showAdmission: true,
    validSize: 8.5,
    validBold: true,
    validAlign: 'left',
    qrShow: true,
    qrSize: 16,
};

export const ALL_DESIGN_DEFS: DesignDef[] = [
    { key: 'emerald', name: 'Emerald', hint: 'Teal header, photo left', structure: 'classic', theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#ffffff' } },
    { key: 'crest', name: 'Crest', hint: 'Centered school badge', structure: 'crest', theme: { primary: '#215E61', accent: '#c9a227', background: '#fbf8f1', text: '#233D4D', headerText: '#215E61', footerText: '#215E61' } },
    { key: 'sunrise', name: 'Sunrise', hint: 'Orange to teal gradient band', structure: 'classic', theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#215E61' } },
    { key: 'ribbon', name: 'Ribbon', hint: 'Diagonal teal ribbon', structure: 'classic', theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#c2410c' } },
    { key: 'navyband', name: 'Navy Band', hint: 'Navy header, gold line', structure: 'classic', theme: { primary: '#1b2f3d', accent: '#c9a227', background: '#f7f4ea', text: '#233D4D', headerText: '#f5e6b8', footerText: '#f5e6b8' } },
    { key: 'executive', name: 'Executive', hint: 'Navy and gold formal', structure: 'classic', theme: { primary: '#1b2f3d', accent: '#c9a227', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#c9a227' } },
    { key: 'staffsplit', name: 'Split Panel', hint: 'Color side panel', structure: 'split', theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#215E61' } },
    { key: 'lanyard', name: 'Lanyard', hint: 'Punch-hole badge', structure: 'lanyard', preferPortrait: true, theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#215E61', footerText: '#215E61' } },
    { key: 'slate', name: 'Slate', hint: 'Dark charcoal card', structure: 'classic', theme: { primary: '#1b2f3d', accent: '#215E61', background: '#1b2f3d', text: '#ffffff', headerText: '#ffffff', footerText: '#FE7F2D' } },
    { key: 'goldline', name: 'Gold Line', hint: 'Gold border, photo right', structure: 'classic', theme: { primary: '#215E61', accent: '#c9a227', background: '#ffffff', text: '#233D4D', headerText: '#1b2f3d', footerText: '#7a5c12' } },
    { key: 'rusafi', name: 'Rusafi', hint: 'Navy header, gold ring photo', structure: 'hero', preferPortrait: true, theme: { primary: '#0b1c3d', accent: '#e8a317', background: '#ffffff', text: '#1b2f3d', headerText: '#ffffff', footerText: '#0b1c3d' } },
    { key: 'cornercut', name: 'Corner Cut', hint: 'Yellow corner, ring photo', structure: 'hero', preferPortrait: true, theme: { primary: '#f5a623', accent: '#2b2b2b', background: '#e6e6e6', text: '#333333', headerText: '#ffffff', footerText: '#333333' } },
    { key: 'waveteal', name: 'Wave Teal', hint: 'Teal and orange waves', structure: 'hero', preferPortrait: true, theme: { primary: '#1aa39a', accent: '#f07b3f', background: '#ffffff', text: '#233D4D', headerText: '#1aa39a', footerText: '#1aa39a' } },
    { key: 'orangewave', name: 'Orange Wave', hint: 'Orange waves, round photo', structure: 'hero', preferPortrait: true, theme: { primary: '#f15a24', accent: '#2b2b2b', background: '#ffffff', text: '#222222', headerText: '#ffffff', footerText: '#222222' } },
    { key: 'diagstripe', name: 'Diag Stripe', hint: 'Teal diagonal company look', structure: 'banner', theme: { primary: '#0e7490', accent: '#155e75', background: '#ffffff', text: '#0f172a', headerText: '#ffffff', footerText: '#0e7490' } },
    { key: 'portraitglow', name: 'Portrait Glow', hint: 'Large circular photo', structure: 'hero', preferPortrait: true, theme: { primary: '#111827', accent: '#f59e0b', background: '#fff7ed', text: '#111827', headerText: '#111827', footerText: '#6b7280' } },
    { key: 'ribbonlane', name: 'Ribbon Lane', hint: 'Blue and gold side ribbons', structure: 'banner', theme: { primary: '#1d4ed8', accent: '#eab308', background: '#f8fbff', text: '#1e3a8a', headerText: '#ffffff', footerText: '#1d4ed8' } },
    { key: 'geoheader', name: 'Geo Header', hint: 'Geometric teal header', structure: 'banner', theme: { primary: '#0f766e', accent: '#5eead4', background: '#ffffff', text: '#134e4a', headerText: '#ffffff', footerText: '#134e4a' } },
    { key: 'archphoto', name: 'Arch Photo', hint: 'Arched photo on the right', structure: 'banner', theme: { primary: '#0f766e', accent: '#99f6e4', background: '#ffffff', text: '#115e59', headerText: '#0f766e', footerText: '#115e59' } },
    { key: 'metro', name: 'Metro', hint: 'Bold left color bar', structure: 'classic', theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#215E61' } },
    { key: 'duotone', name: 'Duotone', hint: 'Two-tone split card', structure: 'split', theme: { primary: '#1e3a5f', accent: '#f97316', background: '#fff7ed', text: '#1e3a5f', headerText: '#ffffff', footerText: '#1e3a5f' } },
    { key: 'frame', name: 'Frame', hint: 'Photo as left frame', structure: 'split', theme: { primary: '#233D4D', accent: '#215E61', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#233D4D' } },
    { key: 'badgecircle', name: 'Badge Circle', hint: 'Circular badge portrait', structure: 'crest', preferPortrait: true, theme: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#215E61', footerText: '#215E61' } },
    { key: 'aurora', name: 'Aurora', hint: 'Soft gradient portrait', structure: 'hero', preferPortrait: true, theme: { primary: '#4f46e5', accent: '#06b6d4', background: '#eef2ff', text: '#1e1b4b', headerText: '#312e81', footerText: '#4f46e5' } },
    { key: 'linen', name: 'Linen', hint: 'Cream formal school card', structure: 'classic', theme: { primary: '#3f6212', accent: '#ca8a04', background: '#faf6e8', text: '#3f3f2a', headerText: '#faf6e8', footerText: '#3f6212' } },
    { key: 'pulse', name: 'Pulse', hint: 'Teal accent landscape', structure: 'banner', theme: { primary: '#215E61', accent: '#14b8a6', background: '#ffffff', text: '#134e4a', headerText: '#ffffff', footerText: '#215E61' } },
];

export const DESIGN_KEYS = ALL_DESIGN_DEFS.map(d => d.key);

export const DEFAULT_THEMES: Record<IdCardDesignKey, IdCardTheme> = Object.fromEntries(
    ALL_DESIGN_DEFS.map(d => [d.key, d.theme])
) as Record<IdCardDesignKey, IdCardTheme>;

export function getDesign(key: string): DesignDef {
    return ALL_DESIGN_DEFS.find(d => d.key === key) || ALL_DESIGN_DEFS[0];
}
