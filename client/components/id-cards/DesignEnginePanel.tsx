'use client';

import {
    applyOrientation,
    applySizePreset,
    DEFAULT_THEMES,
    resolveTheme,
    schoolPalette,
    SIZE_PRESETS,
    type SizePresetKey,
} from './engine';
import { SchoolIdCard, SamplePerson } from './SchoolIdCard';
import type { IdCardDesignKey, IdCardEngine, IdCardKind, IdCardTheme, SchoolCardInfo } from './types';

const COLOR_FIELDS: { key: keyof IdCardTheme; label: string }[] = [
    { key: 'primary', label: 'Primary' },
    { key: 'accent', label: 'Accent' },
    { key: 'background', label: 'Background' },
    { key: 'text', label: 'Text' },
    { key: 'headerText', label: 'Header text' },
    { key: 'footerText', label: 'Footer text' },
];

export function DesignEnginePanel({
    kind,
    design,
    designName,
    engine,
    school,
    validUntil,
    onChange,
}: {
    kind: IdCardKind;
    design: IdCardDesignKey;
    designName: string;
    engine: IdCardEngine;
    school: SchoolCardInfo;
    validUntil?: string | null;
    onChange: (next: IdCardEngine) => void;
}) {
    const theme = resolveTheme(design, engine.themes?.[design]);
    const sample = SamplePerson(kind);

    const patch = (partial: Partial<IdCardEngine>) => onChange({ ...engine, ...partial });

    const setTheme = (partial: Partial<IdCardTheme>) => {
        onChange({
            ...engine,
            themes: {
                ...engine.themes,
                [design]: { ...theme, ...partial },
            },
        });
    };

    const resetTheme = () => {
        const themes = { ...engine.themes };
        delete themes[design];
        onChange({ ...engine, themes });
    };

    const applySchool = () => {
        const pal = schoolPalette();
        setTheme({
            primary: pal.primary,
            accent: pal.accent,
            headerText: theme.headerText,
        });
    };

    return (
        <div className="idc-engine">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div>
                    <div className="small fw-bold text-uppercase" style={{ letterSpacing: '0.08em', color: '#64748b' }}>Design engine</div>
                    <div className="fw-semibold" style={{ color: '#233D4D' }}>Editing “{designName}” — colors, size and layout</div>
                </div>
                <div className="d-flex flex-wrap gap-2">
                    <button type="button" className="btn btn-sm btn-outline-secondary" onClick={applySchool}>
                        Use school colors
                    </button>
                    <button type="button" className="btn btn-sm btn-outline-danger" onClick={resetTheme}>
                        Reset this design
                    </button>
                </div>
            </div>

            <div className="idc-engine-grid">
                <div className="idc-engine-preview">
                    <SchoolIdCard
                        kind={kind}
                        design={design}
                        person={sample}
                        school={school}
                        validUntil={validUntil}
                        layout={engine}
                    />
                </div>

                <div>
                    <div className="small fw-bold mb-2">Colors</div>
                    <div className="idc-engine-fields mb-3">
                        {COLOR_FIELDS.map(f => (
                            <label key={f.key} className="small mb-0">
                                {f.label}
                                <div className="idc-color-row mt-1">
                                    <input type="color" value={theme[f.key]} onChange={e => setTheme({ [f.key]: e.target.value })} />
                                    <input
                                        className="form-control form-control-sm"
                                        value={theme[f.key]}
                                        onChange={e => setTheme({ [f.key]: e.target.value })}
                                    />
                                </div>
                            </label>
                        ))}
                    </div>

                    <div className="small fw-bold mb-2">Size & orientation</div>
                    <div className="idc-engine-fields mb-3">
                        <label className="small mb-0">
                            Orientation
                            <div className="btn-group btn-group-sm w-100 mt-1" role="group">
                                <button
                                    type="button"
                                    className={`btn ${engine.orientation === 'landscape' ? 'btn-dark' : 'btn-outline-secondary'}`}
                                    onClick={() => onChange(applyOrientation('landscape', engine))}
                                >
                                    Landscape
                                </button>
                                <button
                                    type="button"
                                    className={`btn ${engine.orientation === 'portrait' ? 'btn-dark' : 'btn-outline-secondary'}`}
                                    onClick={() => onChange(applyOrientation('portrait', engine))}
                                >
                                    Portrait
                                </button>
                            </div>
                        </label>
                        <label className="small mb-0">
                            Size preset
                            <select
                                className="form-select form-select-sm mt-1"
                                value={engine.sizePreset}
                                onChange={e => onChange(applySizePreset(e.target.value as SizePresetKey, engine))}
                            >
                                {SIZE_PRESETS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                            </select>
                        </label>
                        <label className="small mb-0">
                            Width (mm)
                            <input
                                type="number" min={40} max={150} step={1}
                                className="form-control form-control-sm mt-1"
                                value={engine.widthMm}
                                onChange={e => {
                                    const widthMm = Number(e.target.value);
                                    patch({
                                        widthMm,
                                        sizePreset: 'custom',
                                        orientation: engine.heightMm > widthMm ? 'portrait' : 'landscape',
                                    });
                                }}
                            />
                        </label>
                        <label className="small mb-0">
                            Height (mm)
                            <input
                                type="number" min={40} max={150} step={1}
                                className="form-control form-control-sm mt-1"
                                value={engine.heightMm}
                                onChange={e => {
                                    const heightMm = Number(e.target.value);
                                    patch({
                                        heightMm,
                                        sizePreset: 'custom',
                                        orientation: heightMm > engine.widthMm ? 'portrait' : 'landscape',
                                    });
                                }}
                            />
                        </label>
                        <label className="small mb-0">
                            Corner radius (mm)
                            <input
                                type="number" min={0} max={16} step={0.5}
                                className="form-control form-control-sm mt-1"
                                value={engine.radiusMm}
                                onChange={e => patch({ radiusMm: Number(e.target.value) })}
                            />
                        </label>
                        <label className="small mb-0">
                            Cards per row
                            <select
                                className="form-select form-select-sm mt-1"
                                value={engine.cardsPerRow}
                                onChange={e => patch({ cardsPerRow: Number(e.target.value) as 1 | 2 | 3 })}
                            >
                                <option value={1}>1</option>
                                <option value={2}>2</option>
                                <option value={3}>3</option>
                            </select>
                        </label>
                    </div>

                    <div className="small fw-bold mb-2">Photo & type</div>
                    <div className="idc-engine-fields">
                        <label className="small mb-0">
                            Photo shape
                            <select
                                className="form-select form-select-sm mt-1"
                                value={engine.photoShape}
                                onChange={e => patch({ photoShape: e.target.value as IdCardEngine['photoShape'] })}
                            >
                                <option value="rounded">Rounded</option>
                                <option value="round">Circle</option>
                                <option value="square">Square</option>
                            </select>
                        </label>
                        <label className="small mb-0">
                            Photo position
                            <select
                                className="form-select form-select-sm mt-1"
                                value={engine.photoPosition}
                                onChange={e => patch({ photoPosition: e.target.value as IdCardEngine['photoPosition'] })}
                            >
                                <option value="left">Left</option>
                                <option value="right">Right</option>
                                <option value="top">Top</option>
                            </select>
                        </label>
                        <label className="small mb-0">
                            Name size
                            <select
                                className="form-select form-select-sm mt-1"
                                value={engine.nameSize}
                                onChange={e => patch({ nameSize: e.target.value === 'compact' ? 'compact' : 'regular' })}
                            >
                                <option value="regular">Regular</option>
                                <option value="compact">Compact</option>
                            </select>
                        </label>
                        <div className="small">
                            <div className="form-check form-switch mt-4">
                                <input className="form-check-input" type="checkbox" id={`idc-photo-${kind}`} checked={engine.showPhoto} onChange={e => patch({ showPhoto: e.target.checked })} />
                                <label className="form-check-label" htmlFor={`idc-photo-${kind}`}>Show photo</label>
                            </div>
                            <div className="form-check form-switch">
                                <input className="form-check-input" type="checkbox" id={`idc-chip-${kind}`} checked={engine.showKindChip} onChange={e => patch({ showKindChip: e.target.checked })} />
                                <label className="form-check-label" htmlFor={`idc-chip-${kind}`}>Show ID label</label>
                            </div>
                        </div>
                    </div>
                    <div className="small text-muted mt-2">
                        Factory default for this layout uses {DEFAULT_THEMES[design].primary} / {DEFAULT_THEMES[design].accent}. Changes save for this school only.
                    </div>
                </div>
            </div>
        </div>
    );
}
