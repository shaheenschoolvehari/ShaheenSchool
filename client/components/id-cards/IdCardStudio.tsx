'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { showToast } from '@/utils/toastHelper';
import { DesignEnginePanel } from './DesignEnginePanel';
import { applyDesignNative, DEFAULT_ENGINE, designsFor, mergeEngine } from './engine';
import { getDesign } from './designs';
import { SchoolIdCard, SamplePerson } from './SchoolIdCard';
import {
    defaultDesign,
    toDateInputValue,
    type IdCardDesignKey,
    type IdCardEngine,
    type IdCardGroup,
    type IdCardKind,
    type SchoolCardInfo,
} from './types';
import './id-cards.css';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

export function IdCardStudio({
    kind,
    title,
    groups,
    loading,
    school,
    filters,
    extraActions,
}: {
    kind: IdCardKind;
    title: string;
    groups: IdCardGroup[];
    loading: boolean;
    school: SchoolCardInfo;
    filters?: React.ReactNode;
    extraActions?: React.ReactNode;
}) {
    const designs = designsFor(kind);
    const [design, setDesign] = useState<IdCardDesignKey>(defaultDesign(kind));
    const [validUntil, setValidUntil] = useState('');
    const [engine, setEngine] = useState<IdCardEngine>(DEFAULT_ENGINE);
    const [saving, setSaving] = useState(false);
    const [savedFlash, setSavedFlash] = useState(false);
    const [editorOpen, setEditorOpen] = useState(true);
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const totalPeople = useMemo(() => groups.reduce((n, g) => n + g.people.length, 0), [groups]);
    const sample = useMemo(() => SamplePerson(kind), [kind]);
    const activeMeta = designs.find(d => d.key === design) || designs[0];

    useEffect(() => {
        let cancelled = false;
        const boot = async () => {
            try {
                const [setRes, yearRes] = await Promise.all([
                    fetch(`${API}/id-cards/settings/${kind}`),
                    fetch(`${API}/academic/active-year`),
                ]);
                const settings = setRes.ok ? await setRes.json() : null;
                const year = yearRes.ok ? await yearRes.json() : null;
                if (cancelled) return;
                const key = (settings?.design_key || defaultDesign(kind)) as IdCardDesignKey;
                const merged = mergeEngine(settings?.layout);
                setDesign(key);
                setEngine(applyDesignNative(key, merged));
                const savedDate = toDateInputValue(settings?.valid_until);
                const yearEnd = toDateInputValue(year?.end_date);
                setValidUntil(savedDate || yearEnd);
            } catch {
                /* keep defaults */
            }
        };
        boot();
        return () => { cancelled = true; };
    }, [kind]);

    const persist = async (next?: { design?: IdCardDesignKey; validUntil?: string; engine?: IdCardEngine }) => {
        const payload = {
            design_key: next?.design ?? design,
            valid_until: (next?.validUntil ?? validUntil) || null,
            layout: next?.engine ?? engine,
        };
        setSaving(true);
        try {
            const res = await fetch(`${API}/id-cards/settings/${kind}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (!res.ok) throw new Error('Failed to save');
            setSavedFlash(true);
        } catch {
            showToast.error('Could not save card settings');
        } finally {
            setSaving(false);
        }
    };

    const queueSave = (next?: { design?: IdCardDesignKey; validUntil?: string; engine?: IdCardEngine }) => {
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => persist(next), 400);
    };

    const chooseDesign = (key: IdCardDesignKey) => {
        const next = applyDesignNative(key, engine);
        setDesign(key);
        setEngine(next);
        queueSave({ design: key, engine: next });
    };

    const changeValid = (value: string) => {
        setValidUntil(value);
        queueSave({ validUntil: value });
    };

    const changeEngine = (next: IdCardEngine) => {
        setEngine(next);
        queueSave({ engine: next });
    };

    const printCards = () => window.print();

    return (
        <div className="idc-studio container-fluid py-3">
            <div className="idc-toolbar idc-no-print mb-3">
                <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-3">
                    <div>
                        <h2 className="h4 idc-title mb-1">
                            <i className="bi bi-person-badge me-2" style={{ color: '#215E61' }} />
                            {title}
                        </h2>
                        <p className="idc-sub mb-2">26 designs, live editor, QR scan page, and per-element size / align / bold controls.</p>
                        <div className="d-flex flex-wrap gap-2">
                            <span className="idc-chip"><i className="bi bi-people" /> {totalPeople} cards</span>
                            <span className="idc-chip"><i className="bi bi-collection" /> {groups.length} groups</span>
                            <span className="idc-chip"><i className="bi bi-aspect-ratio" /> {engine.widthMm}×{engine.heightMm}mm · {engine.orientation}</span>
                            {saving && <span className="idc-chip"><i className="bi bi-cloud-arrow-up" /> Saving…</span>}
                            {savedFlash && !saving && <span className="idc-chip"><i className="bi bi-check2-circle" /> Settings saved</span>}
                        </div>
                    </div>
                    <div className="d-flex flex-wrap gap-2">
                        {extraActions}
                        <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary"
                            onClick={() => setEditorOpen(v => !v)}
                        >
                            <i className="bi bi-sliders me-1" />
                            {editorOpen ? 'Hide editor' : 'Edit design'}
                        </button>
                        <button className="btn btn-sm px-3" style={{ background: '#215E61', color: '#fff' }} onClick={printCards} disabled={!totalPeople}>
                            <i className="bi bi-printer me-1" /> Print cards
                        </button>
                    </div>
                </div>

                <div className="mb-3">
                    <div className="small fw-bold text-uppercase mb-2" style={{ letterSpacing: '0.08em', color: '#64748b' }}>Card design</div>
                    <div className="idc-designs">
                        {designs.map(d => {
                            const def = getDesign(d.key);
                            const tw = def.orientation === 'portrait' ? 54 : 86;
                            const th = def.orientation === 'portrait' ? 86 : 54;
                            const mm = 3.779527559;
                            const scale = Math.min(148 / (tw * mm), 118 / (th * mm));
                            const wrapW = tw * mm * scale;
                            const wrapH = th * mm * scale;
                            return (
                            <button
                                key={d.key}
                                type="button"
                                className={`idc-design-btn ${design === d.key ? 'active' : ''} idc-thumb-${def.orientation}`}
                                onClick={() => chooseDesign(d.key)}
                            >
                                <div className="idc-thumb">
                                    <div className="idc-thumb-frame" style={{ width: wrapW, height: wrapH }}>
                                        <div className="idc-thumb-inner" style={{ transform: `scale(${scale})` }}>
                                            <SchoolIdCard
                                                kind={kind}
                                                design={d.key}
                                                person={sample}
                                                school={school}
                                                validUntil={validUntil}
                                                layout={engine}
                                                nativeSize
                                            />
                                        </div>
                                    </div>
                                </div>
                                <div className="idc-design-name">{d.name}</div>
                                <div className="idc-design-hint">{d.hint}</div>
                            </button>
                            );
                        })}
                    </div>
                </div>

                <div className="row g-2 align-items-end">
                    <div className="col-md-3">
                        <label className="form-label small fw-semibold mb-1">Valid until</label>
                        <input type="date" className="form-control form-control-sm" value={validUntil} onChange={e => changeValid(e.target.value)} />
                    </div>
                </div>

                {editorOpen && (
                    <DesignEnginePanel
                        kind={kind}
                        design={design}
                        designName={activeMeta.name}
                        engine={engine}
                        school={school}
                        validUntil={validUntil}
                        onChange={changeEngine}
                    />
                )}

                {filters && <div className="mt-3 pt-3 border-top">{filters}</div>}
            </div>

            {loading ? (
                <div className="d-flex justify-content-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>
            ) : groups.length === 0 ? (
                <div className="text-center py-5 text-muted">
                    <i className="bi bi-person-vcard fs-1 d-block mb-2" />
                    No records found for the current filters.
                </div>
            ) : (
                groups.map(group => (
                    <section key={group.key} className="idc-group">
                        <div className="idc-group-head">
                            <div>
                                <h3 className="idc-group-title">{group.title}</h3>
                                {group.subtitle && <div className="idc-group-sub">{group.subtitle}</div>}
                            </div>
                            <span className="idc-chip">{group.people.length}</span>
                        </div>
                        <div
                            className="idc-grid"
                            style={{ gridTemplateColumns: `repeat(${engine.cardsPerRow}, max-content)` }}
                        >
                            {group.people.map(person => (
                                <div key={person.id} className="idc-card-wrap">
                                    <SchoolIdCard
                                        kind={kind}
                                        design={design}
                                        person={person}
                                        school={school}
                                        validUntil={validUntil}
                                        layout={engine}
                                    />
                                </div>
                            ))}
                        </div>
                    </section>
                ))
            )}
        </div>
    );
}
