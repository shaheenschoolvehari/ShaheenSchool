export type IdCardKind = 'student' | 'employee';

export type IdCardDesignKey =
    | 'emerald' | 'crest' | 'sunrise' | 'ribbon' | 'navyband'
    | 'executive' | 'staffsplit' | 'lanyard' | 'slate' | 'goldline'
    | 'rusafi' | 'cornercut' | 'waveteal' | 'orangewave' | 'diagstripe'
    | 'portraitglow' | 'ribbonlane' | 'geoheader' | 'archphoto'
    | 'metro' | 'duotone' | 'frame' | 'badgecircle' | 'aurora' | 'linen' | 'pulse';

export type TextAlign = 'left' | 'center' | 'right';

export type IdCardTheme = {
    primary: string;
    accent: string;
    background: string;
    text: string;
    headerText: string;
    footerText: string;
};

export type CardElements = {
    logoW: number;
    logoH: number;
    photoW: number;
    photoH: number;
    schoolSize: number;
    schoolBold: boolean;
    schoolAlign: TextAlign;
    nameSize: number;
    nameBold: boolean;
    nameAlign: TextAlign;
    roleSize: number;
    roleBold: boolean;
    roleAlign: TextAlign;
    idSize: number;
    idBold: boolean;
    idAlign: TextAlign;
    showAdmission: boolean;
    validSize: number;
    validBold: boolean;
    validAlign: TextAlign;
    qrShow: boolean;
    qrSize: number;
};

export type IdCardEngine = {
    showPhoto: boolean;
    cardsPerRow: 1 | 2 | 3;
    nameSize: 'regular' | 'compact';
    orientation: 'landscape' | 'portrait';
    sizePreset: 'cr80' | 'cr80p' | 'badge' | 'a7' | 'a7p' | 'biz' | 'custom';
    widthMm: number;
    heightMm: number;
    radiusMm: number;
    photoShape: 'rounded' | 'round' | 'square';
    photoPosition: 'left' | 'right' | 'top';
    showKindChip: boolean;
    themes: Partial<Record<IdCardDesignKey, Partial<IdCardTheme>>>;
    elements: Partial<Record<IdCardDesignKey, Partial<CardElements>>>;
};

export type IdCardLayout = IdCardEngine;

export type IdCardPerson = {
    id: string | number;
    name: string;
    subtitle: string;
    photoUrl?: string | null;
    admissionNo?: string | null;
};

export type IdCardGroup = {
    key: string;
    title: string;
    subtitle?: string;
    people: IdCardPerson[];
};

export type SchoolCardInfo = {
    schoolName: string;
    logoUrl: string;
};

export type IdCardDesignMeta = {
    key: IdCardDesignKey;
    name: string;
    hint: string;
};

export const DEFAULT_LAYOUT: IdCardLayout = {
    showPhoto: true,
    cardsPerRow: 2,
    nameSize: 'regular',
    orientation: 'landscape',
    sizePreset: 'cr80',
    widthMm: 86,
    heightMm: 54,
    radiusMm: 4,
    photoShape: 'rounded',
    photoPosition: 'left',
    showKindChip: true,
    themes: {},
    elements: {},
};

export function defaultDesign(kind: IdCardKind): IdCardDesignKey {
    return kind === 'employee' ? 'executive' : 'emerald';
}

export function formatValidUntil(value?: string | null): string {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function toDateInputValue(value?: string | null): string {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
}
