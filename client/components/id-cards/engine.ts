import type { CSSProperties } from 'react';
import type { IdCardDesignKey, IdCardEngine, IdCardTheme } from './types';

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

export const DEFAULT_THEMES: Record<IdCardDesignKey, IdCardTheme> = {
    emerald: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#ffffff' },
    crest: { primary: '#215E61', accent: '#c9a227', background: '#fbf8f1', text: '#233D4D', headerText: '#215E61', footerText: '#215E61' },
    sunrise: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#215E61' },
    ribbon: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#c2410c' },
    navyband: { primary: '#1b2f3d', accent: '#c9a227', background: '#f7f4ea', text: '#233D4D', headerText: '#f5e6b8', footerText: '#f5e6b8' },
    executive: { primary: '#1b2f3d', accent: '#c9a227', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#c9a227' },
    staffsplit: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#ffffff', footerText: '#215E61' },
    lanyard: { primary: '#215E61', accent: '#FE7F2D', background: '#ffffff', text: '#233D4D', headerText: '#215E61', footerText: '#215E61' },
    slate: { primary: '#1b2f3d', accent: '#215E61', background: '#1b2f3d', text: '#ffffff', headerText: '#ffffff', footerText: '#FE7F2D' },
    goldline: { primary: '#215E61', accent: '#c9a227', background: '#ffffff', text: '#233D4D', headerText: '#1b2f3d', footerText: '#7a5c12' },
};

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
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHex(v: unknown): v is string {
    return typeof v === 'string' && HEX.test(v.trim());
}

export function clampMm(n: unknown, fallback: number, min = 40, max = 150): number {
    const x = Number(n);
    if (!Number.isFinite(x)) return fallback;
    return Math.round(Math.min(max, Math.max(min, x)) * 10) / 10;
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

export function matchPreset(widthMm: number, heightMm: number): SizePresetKey {
    const found = SIZE_PRESETS.find(p => p.key !== 'custom' && p.widthMm === widthMm && p.heightMm === heightMm);
    return found?.key || 'custom';
}

export function applySizePreset(preset: SizePresetKey, engine: IdCardEngine): IdCardEngine {
    const p = SIZE_PRESETS.find(x => x.key === preset) || SIZE_PRESETS[0];
    if (p.key === 'custom') {
        return { ...engine, sizePreset: 'custom' };
    }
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

export function mergeEngine(raw?: Partial<IdCardEngine> | null): IdCardEngine {
    const base = { ...DEFAULT_ENGINE, themes: {} as IdCardEngine['themes'] };
    if (!raw || typeof raw !== 'object') return base;
    const widthMm = clampMm(raw.widthMm, DEFAULT_ENGINE.widthMm);
    const heightMm = clampMm(raw.heightMm, DEFAULT_ENGINE.heightMm);
    const orientation = raw.orientation === 'portrait' || heightMm > widthMm ? 'portrait' : 'landscape';
    const sizePreset = (SIZE_PRESETS.some(p => p.key === raw.sizePreset) ? raw.sizePreset : matchPreset(widthMm, heightMm)) as SizePresetKey;
    const themes: IdCardEngine['themes'] = {};
    if (raw.themes && typeof raw.themes === 'object') {
        for (const [key, value] of Object.entries(raw.themes)) {
            if (DEFAULT_THEMES[key as IdCardDesignKey] && value) {
                themes[key as IdCardDesignKey] = resolveTheme(key as IdCardDesignKey, value);
            }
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
    };
}

export function themeToCssVars(theme: IdCardTheme, engine: IdCardEngine): CSSProperties {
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
    } as CSSProperties;
}
