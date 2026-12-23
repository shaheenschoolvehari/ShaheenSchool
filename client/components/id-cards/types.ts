export type IdCardKind = 'student' | 'employee';

export type StudentDesignKey = 'emerald' | 'crest' | 'sunrise' | 'ribbon' | 'navyband';
export type EmployeeDesignKey = 'executive' | 'staffsplit' | 'lanyard' | 'slate' | 'goldline';
export type IdCardDesignKey = StudentDesignKey | EmployeeDesignKey;

export type IdCardTheme = {
    primary: string;
    accent: string;
    background: string;
    text: string;
    headerText: string;
    footerText: string;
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
};

/** @deprecated use IdCardEngine */
export type IdCardLayout = IdCardEngine;

export type IdCardPerson = {
    id: string | number;
    name: string;
    subtitle: string;
    photoUrl?: string | null;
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

export const STUDENT_DESIGNS: IdCardDesignMeta[] = [
    { key: 'emerald', name: 'Emerald', hint: 'Teal header, photo left' },
    { key: 'crest', name: 'Crest', hint: 'Centered school badge' },
    { key: 'sunrise', name: 'Sunrise', hint: 'Orange band, overlapping photo' },
    { key: 'ribbon', name: 'Ribbon', hint: 'Diagonal teal ribbon' },
    { key: 'navyband', name: 'Navy Band', hint: 'Navy header, gold line' },
];

export const EMPLOYEE_DESIGNS: IdCardDesignMeta[] = [
    { key: 'executive', name: 'Executive', hint: 'Navy & gold staff card' },
    { key: 'staffsplit', name: 'Split Panel', hint: 'Navy side panel' },
    { key: 'lanyard', name: 'Lanyard', hint: 'Punch-hole staff badge' },
    { key: 'slate', name: 'Slate', hint: 'Dark charcoal staff ID' },
    { key: 'goldline', name: 'Gold Line', hint: 'White card, gold border' },
];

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
};

export function defaultDesign(kind: IdCardKind): IdCardDesignKey {
    return kind === 'employee' ? 'executive' : 'emerald';
}

export function designsFor(kind: IdCardKind): IdCardDesignMeta[] {
    return kind === 'employee' ? EMPLOYEE_DESIGNS : STUDENT_DESIGNS;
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
