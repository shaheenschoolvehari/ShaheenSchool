import type { CSSProperties } from 'react';
import { ALL_DESIGN_DEFS, DEFAULT_ELEMENTS, DEFAULT_THEMES, DESIGN_KEYS, getDesign, nativeSize } from './designs';
import type { CardElements, IdCardDesignKey, IdCardEngine, IdCardKind, IdCardTheme, TextAlign } from './types';

export { DEFAULT_THEMES } from './designs';

export const SIZE_PRESETS = [
    { key: 'cr80', label: 'CR80 Landscape (standard ID)', orientation: 'landscape' as const, widthMm: 86, heightMm: 54 },
    { key: 'cr80p', label: 'CR80 Portrait', orientation: 'portrait' as const, widthMm: 54, heightMm: 86 },
    { key: 'badge', label: 'Badge / Lanyard', orientation: 'portrait' as const, widthMm: 64, heightMm: 89 },
    { key: 'a7', label: 'A7 Landscape', orientation: 'landscape' as const, widthMm: 105, heightMm: 74 },
    { key: 'a7p', label: 'A7 Portrait', orientation: 'portrait' as const, widthMm: 74, heightMm: 105 },
    { key: 'biz', label: 'Business card', orientation: 'landscape' as const, widthMm: 90, heightMm: 50 },
    { key: 'custom', label: 'Custom size', orientation: 'landscape' as const, widthMm: 86, heightMm: 54 },
] as const;

export type SizePresetKey = typeof SIZE_PRESETS[number]['key'];

export const DEFAULT_ENGINE: IdCardEngine = {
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

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const ALIGNS = new Set<TextAlign>(['left', 'center', 'right']);

export function isHex(v: unknown): v is string {
    return typeof v === 'string' && HEX.test(v.trim());
}

export function clampNum(n: unknown, fallback: number, min: number, max: number): number {
    const x = Number(n);
    if (!Number.isFinite(x)) return fallback;
    return Math.round(Math.min(max, Math.max(min, x)) * 10) / 10;
}

export function clampMm(n: unknown, fallback: number, min = 40, max = 150): number {
    return clampNum(n, fallback, min, max);
}

export function designsFor(_kind: IdCardKind) {
    return ALL_DESIGN_DEFS;
}

export function isDesignKey(v: unknown): v is IdCardDesignKey {
    return typeof v === 'string' && DESIGN_KEYS.includes(v as IdCardDesignKey);
}

export function resolveTheme(design: IdCardDesignKey, override?: Partial<IdCardTheme> | null): IdCardTheme {
    const base = DEFAULT_THEMES[design] || DEFAULT_THEMES.emerald;
    if (!override) return { ...base };
    return {
        primary: isHex(override.primary) ? override.primary.trim() : base.primary,
        accent: isHex(override.accent) ? override.accent.trim() : base.accent,
        background: isHex(override.background) ? override.background.trim() : base.background,
        text: isHex(override.text) ? override.text.trim() : base.text,
        headerText: isHex(override.headerText) ? override.headerText.trim() : base.headerText,
        footerText: isHex(override.footerText) ? override.footerText.trim() : base.footerText,
    };
}

export function resolveElements(design: IdCardDesignKey, engine: IdCardEngine): CardElements {
    const over = engine.elements?.[design] || {};
    const def = getDesign(design);
    const compact = engine.nameSize === 'compact';
    return {
        logoW: clampNum(over.logoW, DEFAULT_ELEMENTS.logoW, 6, 28),
        logoH: clampNum(over.logoH, DEFAULT_ELEMENTS.logoH, 6, 28),
        photoW: clampNum(over.photoW, def.photoW, 10, 45),
        photoH: clampNum(over.photoH, def.photoH, 10, 50),
        schoolSize: clampNum(over.schoolSize, DEFAULT_ELEMENTS.schoolSize, 7, 18),
        schoolBold: over.schoolBold !== false,
        schoolAlign: ALIGNS.has(over.schoolAlign as TextAlign) ? over.schoolAlign as TextAlign : DEFAULT_ELEMENTS.schoolAlign,
        nameSize: clampNum(over.nameSize, compact ? 11 : DEFAULT_ELEMENTS.nameSize, 8, 22),
        nameBold: over.nameBold !== false,
        nameAlign: ALIGNS.has(over.nameAlign as TextAlign) ? over.nameAlign as TextAlign : DEFAULT_ELEMENTS.nameAlign,
        roleSize: clampNum(over.roleSize, DEFAULT_ELEMENTS.roleSize, 7, 16),
        roleBold: over.roleBold !== false,
        roleAlign: ALIGNS.has(over.roleAlign as TextAlign) ? over.roleAlign as TextAlign : DEFAULT_ELEMENTS.roleAlign,
        idSize: clampNum(over.idSize, DEFAULT_ELEMENTS.idSize, 7, 14),
        idBold: over.idBold !== false,
        idAlign: ALIGNS.has(over.idAlign as TextAlign) ? over.idAlign as TextAlign : DEFAULT_ELEMENTS.idAlign,
        showAdmission: over.showAdmission !== false,
        validSize: clampNum(over.validSize, DEFAULT_ELEMENTS.validSize, 6, 14),
        validBold: over.validBold !== false,
        validAlign: ALIGNS.has(over.validAlign as TextAlign) ? over.validAlign as TextAlign : DEFAULT_ELEMENTS.validAlign,
        qrShow: over.qrShow !== false,
        qrSize: clampNum(over.qrSize, def.qrSize, 8, 32),
    };
}

export function applyDesignNative(design: IdCardDesignKey, engine: IdCardEngine): IdCardEngine {
    const def = getDesign(design);
    return {
        ...engine,
        ...nativeSize(def),
        photoShape: def.photoShape,
        photoPosition: def.photoPosition,
    };
}

export function matchPreset(widthMm: number, heightMm: number): SizePresetKey {
    const found = SIZE_PRESETS.find(p => p.key !== 'custom' && p.widthMm === widthMm && p.heightMm === heightMm);
    return found?.key || 'custom';
}

export function applySizePreset(preset: SizePresetKey, engine: IdCardEngine): IdCardEngine {
    const p = SIZE_PRESETS.find(x => x.key === preset) || SIZE_PRESETS[0];
    if (p.key === 'custom') return { ...engine, sizePreset: 'custom' };
    return {
        ...engine,
        sizePreset: p.key,
        orientation: p.orientation,
        widthMm: p.widthMm,
        heightMm: p.heightMm,
        cardsPerRow: p.orientation === 'portrait' ? 3 : 2,
    };
}

export function applyOrientation(orientation: 'landscape' | 'portrait', engine: IdCardEngine): IdCardEngine {
    let { widthMm, heightMm } = engine;
    if (orientation === 'landscape' && widthMm < heightMm) [widthMm, heightMm] = [heightMm, widthMm];
    if (orientation === 'portrait' && heightMm < widthMm) [widthMm, heightMm] = [heightMm, widthMm];
    return {
        ...engine,
        orientation,
        widthMm,
        heightMm,
        sizePreset: matchPreset(widthMm, heightMm),
        cardsPerRow: orientation === 'portrait' ? 3 : engine.cardsPerRow,
    };
}

export function schoolPalette(): { primary: string; accent: string } {
    if (typeof window === 'undefined') return { primary: '#215E61', accent: '#FE7F2D' };
    const s = getComputedStyle(document.documentElement);
    const primary = (s.getPropertyValue('--primary-teal') || '#215E61').trim() || '#215E61';
    const accent = (s.getPropertyValue('--accent-orange') || '#FE7F2D').trim() || '#FE7F2D';
    return {
        primary: isHex(primary) ? primary : '#215E61',
        accent: isHex(accent) ? accent : '#FE7F2D',
    };
}

function mergeElementsMap(raw?: IdCardEngine['elements']): IdCardEngine['elements'] {
    const out: IdCardEngine['elements'] = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [key, value] of Object.entries(raw)) {
        if (!isDesignKey(key) || !value) continue;
        out[key] = { ...value };
    }
    return out;
}

export function mergeEngine(raw?: Partial<IdCardEngine> | null): IdCardEngine {
    const base = { ...DEFAULT_ENGINE, themes: {} as IdCardEngine['themes'], elements: {} as IdCardEngine['elements'] };
    if (!raw || typeof raw !== 'object') return base;
    const widthMm = clampMm(raw.widthMm, DEFAULT_ENGINE.widthMm);
    const heightMm = clampMm(raw.heightMm, DEFAULT_ENGINE.heightMm);
    const orientation = raw.orientation === 'portrait' || heightMm > widthMm ? 'portrait' : 'landscape';
    const sizePreset = (SIZE_PRESETS.some(p => p.key === raw.sizePreset) ? raw.sizePreset : matchPreset(widthMm, heightMm)) as SizePresetKey;
    const themes: IdCardEngine['themes'] = {};
    if (raw.themes && typeof raw.themes === 'object') {
        for (const [key, value] of Object.entries(raw.themes)) {
            if (isDesignKey(key) && value) themes[key] = resolveTheme(key, value);
        }
    }
    return {
        showPhoto: raw.showPhoto !== false,
        cardsPerRow: Number(raw.cardsPerRow) === 3 ? 3 : Number(raw.cardsPerRow) === 1 ? 1 : 2,
        nameSize: raw.nameSize === 'compact' ? 'compact' : 'regular',
        orientation,
        sizePreset,
        widthMm,
        heightMm,
        radiusMm: clampMm(raw.radiusMm, 4, 0, 16),
        photoShape: raw.photoShape === 'round' || raw.photoShape === 'square' ? raw.photoShape : 'rounded',
        photoPosition: raw.photoPosition === 'right' || raw.photoPosition === 'top' ? raw.photoPosition : 'left',
        showKindChip: raw.showKindChip !== false,
        themes,
        elements: mergeElementsMap(raw.elements),
    };
}

export function themeToCssVars(theme: IdCardTheme, engine: IdCardEngine, design: IdCardDesignKey): CSSProperties {
    const el = resolveElements(design, engine);
    return {
        ['--idc-primary' as string]: theme.primary,
        ['--idc-accent' as string]: theme.accent,
        ['--idc-bg' as string]: theme.background,
        ['--idc-text' as string]: theme.text,
        ['--idc-header-text' as string]: theme.headerText,
        ['--idc-footer-text' as string]: theme.footerText,
        ['--idc-w' as string]: `${engine.widthMm}mm`,
        ['--idc-h' as string]: `${engine.heightMm}mm`,
        ['--idc-radius' as string]: `${engine.radiusMm}mm`,
        ['--idc-logo-w' as string]: `${el.logoW}mm`,
        ['--idc-logo-h' as string]: `${el.logoH}mm`,
        ['--idc-photo-w' as string]: `${el.photoW}mm`,
        ['--idc-photo-h' as string]: `${el.photoH}mm`,
        ['--idc-school-size' as string]: `${el.schoolSize}px`,
        ['--idc-school-weight' as string]: el.schoolBold ? '800' : '500',
        ['--idc-school-align' as string]: el.schoolAlign,
        ['--idc-name-size' as string]: `${el.nameSize}px`,
        ['--idc-name-weight' as string]: el.nameBold ? '800' : '500',
        ['--idc-name-align' as string]: el.nameAlign,
        ['--idc-role-size' as string]: `${el.roleSize}px`,
        ['--idc-role-weight' as string]: el.roleBold ? '700' : '500',
        ['--idc-role-align' as string]: el.roleAlign,
        ['--idc-id-size' as string]: `${el.idSize}px`,
        ['--idc-id-weight' as string]: el.idBold ? '700' : '500',
        ['--idc-id-align' as string]: el.idAlign,
        ['--idc-valid-size' as string]: `${el.validSize}px`,
        ['--idc-valid-weight' as string]: el.validBold ? '700' : '500',
        ['--idc-valid-align' as string]: el.validAlign,
        ['--idc-qr-size' as string]: `${el.qrSize}mm`,
    } as CSSProperties;
}

export function patchDesignElements(engine: IdCardEngine, design: IdCardDesignKey, patch: Partial<CardElements>): IdCardEngine {
    const current = resolveElements(design, engine);
    return {
        ...engine,
        elements: {
            ...engine.elements,
            [design]: { ...current, ...patch },
        },
    };
}

export { getDesign };
