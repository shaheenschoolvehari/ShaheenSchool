'use client';

import {
    applyOrientation,
    applySizePreset,
    getDesign,
    patchDesignElements,
    resolveElements,
    resolveTheme,
    schoolPalette,
    SIZE_PRESETS,
    type SizePresetKey,
} from './engine';
import { SchoolIdCard, SamplePerson } from './SchoolIdCard';
import type { CardElements, IdCardDesignKey, IdCardEngine, IdCardKind, IdCardTheme, SchoolCardInfo, TextAlign } from './types';

const COLOR_FIELDS: { key: keyof IdCardTheme; label: string }[] = [
    { key: 'primary', label: 'Primary' },
    { key: 'accent', label: 'Accent' },
    { key: 'background', label: 'Background' },
    { key: 'text', label: 'Text' },
    { key: 'headerText', label: 'Header text' },
    { key: 'footerText', label: 'Footer text' },
];

function SliderField({
    label, value, min, max, step, unit, onChange,
}: {
    label: string; value: number; min: number; max: number; step?: number; unit?: string;
    onChange: (n: number) => void;
}) {
    return (
        <label className="small mb-0 idc-slider-field">
            <span className="d-flex justify-content-between"><span>{label}</span><span className="text-muted">{value}{unit || ''}</span></span>
            <div className="d-flex gap-2 align-items-center mt-1">
                <input type="range" className="form-range flex-grow-1 mb-0" min={min} max={max} step={step || 1} value={value} onChange={e => onChange(Number(e.target.value))} />
                <input type="number" className="form-control form-control-sm" style={{ width: 72 }} min={min} max={max} step={step || 1} value={value} onChange={e => onChange(Number(e.target.value))} />
            </div>
        </label>
    );
}

function AlignRow({ value, onChange }: { value: TextAlign; onChange: (v: TextAlign) => void }) {
    return (
        <div className="btn-group btn-group-sm w-100 mt-1">
            {(['left', 'center', 'right'] as TextAlign[]).map(a => (
                <button key={a} type="button" className={`btn ${value === a ? 'btn-dark' : 'btn-outline-secondary'}`} onClick={() => onChange(a)}>
                    {a[0].toUpperCase() + a.slice(1)}
                </button>
            ))}
        </div>
    );
}

export function DesignEnginePanel({
    kind, design, designName, engine, school, validUntil, onChange,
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
    const els = resolveElements(design, engine);
    const sample = SamplePerson(kind);
    const def = getDesign(design);

    const patch = (partial: Partial<IdCardEngine>) => onChange({ ...engine, ...partial });
    const setEl = (partial: Partial<CardElements>) => onChange(patchDesignElements(engine, design, partial));

    const setTheme = (partial: Partial<IdCardTheme>) => {
        onChange({
            ...engine,
            themes: { ...engine.themes, [design]: { ...theme, ...partial } },
        });
    };

    const resetDesign = () => {
        const themes = { ...engine.themes };
        const elements = { ...engine.elements };
        delete themes[design];
        delete elements[design];
        onChange({ ...engine, themes, elements });
    };

    return (
        <div className="idc-engine">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div>
                    <div className="small fw-bold text-uppercase" style={{ letterSpacing: '0.08em', color: '#64748b' }}>Design engine</div>
                    <div className="fw-semibold" style={{ color: '#233D4D' }}>
                        Editing “{designName}” · live preview
                    </div>
                    <div className="small text-muted">{def.hint}</div>
                </div>
                <div className="d-flex flex-wrap gap-2">
                    <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setTheme({ primary: schoolPalette().primary, accent: schoolPalette().accent })}>
                        Use school colors
                    </button>
                    <button type="button" className="btn btn-sm btn-outline-danger" onClick={resetDesign}>
                        Reset this design
                    </button>
                </div>
            </div>

            <div className="idc-engine-grid">
                <div className="idc-engine-preview">
                    <SchoolIdCard kind={kind} design={design} person={sample} school={school} validUntil={validUntil} layout={engine} />
                </div>

                <div className="idc-engine-controls">
                    <div className="small fw-bold mb-2">Card size</div>
                    <div className="idc-engine-fields mb-3">
                        <label className="small mb-0">
                            Orientation
                            <div className="btn-group btn-group-sm w-100 mt-1">
                                <button type="button" className={`btn ${engine.orientation === 'landscape' ? 'btn-dark' : 'btn-outline-secondary'}`} onClick={() => onChange(applyOrientation('landscape', engine))}>Landscape</button>
                                <button type="button" className={`btn ${engine.orientation === 'portrait' ? 'btn-dark' : 'btn-outline-secondary'}`} onClick={() => onChange(applyOrientation('portrait', engine))}>Portrait</button>
                            </div>
                        </label>
                        <label className="small mb-0">
                            Size preset
                            <select className="form-select form-select-sm mt-1" value={engine.sizePreset} onChange={e => onChange(applySizePreset(e.target.value as SizePresetKey, engine))}>
                                {SIZE_PRESETS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                            </select>
                        </label>
                        <SliderField label="Width" unit="mm" min={40} max={150} value={engine.widthMm} onChange={widthMm => patch({ widthMm, sizePreset: 'custom', orientation: engine.heightMm > widthMm ? 'portrait' : 'landscape' })} />
                        <SliderField label="Height" unit="mm" min={40} max={150} value={engine.heightMm} onChange={heightMm => patch({ heightMm, sizePreset: 'custom', orientation: heightMm > engine.widthMm ? 'portrait' : 'landscape' })} />
                        <SliderField label="Corner radius" unit="mm" min={0} max={16} step={0.5} value={engine.radiusMm} onChange={radiusMm => patch({ radiusMm })} />
                        <label className="small mb-0">
                            Cards per row
                            <select className="form-select form-select-sm mt-1" value={engine.cardsPerRow} onChange={e => patch({ cardsPerRow: Number(e.target.value) as 1 | 2 | 3 })}>
                                <option value={1}>1</option>
                                <option value={2}>2</option>
                                <option value={3}>3</option>
                            </select>
                        </label>
                    </div>

                    <div className="small fw-bold mb-2">Colors</div>
                    <div className="idc-engine-fields mb-3">
                        {COLOR_FIELDS.map(f => (
                            <label key={f.key} className="small mb-0">
                                {f.label}
                                <div className="idc-color-row mt-1">
                                    <input type="color" value={theme[f.key]} onChange={e => setTheme({ [f.key]: e.target.value })} />
                                    <input className="form-control form-control-sm" value={theme[f.key]} onChange={e => setTheme({ [f.key]: e.target.value })} />
                                </div>
                            </label>
                        ))}
                    </div>

                    <div className="small fw-bold mb-2">Logo & photo</div>
                    <div className="idc-engine-fields mb-3">
                        <SliderField label="Logo width" unit="mm" min={6} max={28} step={0.5} value={els.logoW} onChange={logoW => setEl({ logoW })} />
                        <SliderField label="Logo height" unit="mm" min={6} max={28} step={0.5} value={els.logoH} onChange={logoH => setEl({ logoH })} />
                        <SliderField label="Photo width" unit="mm" min={10} max={45} step={0.5} value={els.photoW} onChange={photoW => setEl({ photoW })} />
                        <SliderField label="Photo height" unit="mm" min={10} max={50} step={0.5} value={els.photoH} onChange={photoH => setEl({ photoH })} />
                        <label className="small mb-0">
                            Photo shape
                            <select className="form-select form-select-sm mt-1" value={engine.photoShape} onChange={e => patch({ photoShape: e.target.value as IdCardEngine['photoShape'] })}>
                                <option value="rounded">Rounded</option>
                                <option value="round">Circle</option>
                                <option value="square">Square</option>
                            </select>
                        </label>
                        <label className="small mb-0">
                            Photo position
                            <select className="form-select form-select-sm mt-1" value={engine.photoPosition} onChange={e => patch({ photoPosition: e.target.value as IdCardEngine['photoPosition'] })}>
                                <option value="left">Left</option>
                                <option value="right">Right</option>
                                <option value="top">Top</option>
                            </select>
                        </label>
                        <div className="form-check form-switch mt-3">
                            <input className="form-check-input" type="checkbox" id={`idc-photo-${kind}`} checked={engine.showPhoto} onChange={e => patch({ showPhoto: e.target.checked })} />
                            <label className="form-check-label small" htmlFor={`idc-photo-${kind}`}>Show photo</label>
                        </div>
                    </div>

                    <div className="small fw-bold mb-2">School name</div>
                    <div className="idc-engine-fields mb-3">
                        <SliderField label="Font size" unit="px" min={7} max={18} step={0.5} value={els.schoolSize} onChange={schoolSize => setEl({ schoolSize })} />
                        <label className="small mb-0">Alignment<AlignRow value={els.schoolAlign} onChange={schoolAlign => setEl({ schoolAlign })} /></label>
                        <div className="form-check form-switch mt-3">
                            <input className="form-check-input" type="checkbox" checked={els.schoolBold} onChange={e => setEl({ schoolBold: e.target.checked })} id={`idc-school-bold-${kind}`} />
                            <label className="form-check-label small" htmlFor={`idc-school-bold-${kind}`}>Bold</label>
                        </div>
                    </div>

                    <div className="small fw-bold mb-2">{kind === 'student' ? 'Student name' : 'Employee name'}</div>
                    <div className="idc-engine-fields mb-3">
                        <SliderField label="Font size" unit="px" min={8} max={22} step={0.5} value={els.nameSize} onChange={nameSize => setEl({ nameSize })} />
                        <label className="small mb-0">Alignment<AlignRow value={els.nameAlign} onChange={nameAlign => setEl({ nameAlign })} /></label>
                        <div className="form-check form-switch mt-3">
                            <input className="form-check-input" type="checkbox" checked={els.nameBold} onChange={e => setEl({ nameBold: e.target.checked })} id={`idc-name-bold-${kind}`} />
                            <label className="form-check-label small" htmlFor={`idc-name-bold-${kind}`}>Bold</label>
                        </div>
                    </div>

                    <div className="small fw-bold mb-2">{kind === 'student' ? 'Class-Section' : 'Job role'}</div>
                    <div className="idc-engine-fields mb-3">
                        <SliderField label="Font size" unit="px" min={7} max={16} step={0.5} value={els.roleSize} onChange={roleSize => setEl({ roleSize })} />
                        <label className="small mb-0">Alignment<AlignRow value={els.roleAlign} onChange={roleAlign => setEl({ roleAlign })} /></label>
                        <div className="form-check form-switch mt-3">
                            <input className="form-check-input" type="checkbox" checked={els.roleBold} onChange={e => setEl({ roleBold: e.target.checked })} id={`idc-role-bold-${kind}`} />
                            <label className="form-check-label small" htmlFor={`idc-role-bold-${kind}`}>Bold</label>
                        </div>
                    </div>

                    {kind === 'student' && (
                        <>
                            <div className="small fw-bold mb-2">Student ID (admission no)</div>
                            <div className="idc-engine-fields mb-3">
                                <SliderField label="Font size" unit="px" min={7} max={14} step={0.5} value={els.idSize} onChange={idSize => setEl({ idSize })} />
                                <label className="small mb-0">Alignment<AlignRow value={els.idAlign} onChange={idAlign => setEl({ idAlign })} /></label>
                                <div className="form-check form-switch mt-3">
                                    <input className="form-check-input" type="checkbox" checked={els.showAdmission} onChange={e => setEl({ showAdmission: e.target.checked })} id={`idc-adm-${kind}`} />
                                    <label className="form-check-label small" htmlFor={`idc-adm-${kind}`}>Show Student ID</label>
                                </div>
                                <div className="form-check form-switch">
                                    <input className="form-check-input" type="checkbox" checked={els.idBold} onChange={e => setEl({ idBold: e.target.checked })} id={`idc-id-bold-${kind}`} />
                                    <label className="form-check-label small" htmlFor={`idc-id-bold-${kind}`}>Bold</label>
                                </div>
                            </div>
                        </>
                    )}

                    <div className="small fw-bold mb-2">Valid date</div>
                    <div className="idc-engine-fields mb-3">
                        <SliderField label="Font size" unit="px" min={6} max={14} step={0.5} value={els.validSize} onChange={validSize => setEl({ validSize })} />
                        <label className="small mb-0">Alignment<AlignRow value={els.validAlign} onChange={validAlign => setEl({ validAlign })} /></label>
                        <div className="form-check form-switch mt-3">
                            <input className="form-check-input" type="checkbox" checked={els.validBold} onChange={e => setEl({ validBold: e.target.checked })} id={`idc-valid-bold-${kind}`} />
                            <label className="form-check-label small" htmlFor={`idc-valid-bold-${kind}`}>Bold</label>
                        </div>
                    </div>

                    <div className="small fw-bold mb-2">QR code</div>
                    <div className="idc-engine-fields mb-2">
                        <div className="form-check form-switch">
                            <input className="form-check-input" type="checkbox" checked={els.qrShow} onChange={e => setEl({ qrShow: e.target.checked })} id={`idc-qr-${kind}`} />
                            <label className="form-check-label small" htmlFor={`idc-qr-${kind}`}>Show QR code</label>
                        </div>
                        <SliderField label="QR size" unit="mm" min={8} max={32} step={0.5} value={els.qrSize} onChange={qrSize => setEl({ qrSize })} />
                    </div>
                    <div className="small text-muted">Scan opens a page with school name, person name, {kind === 'student' ? 'Student ID / class-section' : 'job role'} and valid date only.</div>
                </div>
            </div>
        </div>
    );
}
