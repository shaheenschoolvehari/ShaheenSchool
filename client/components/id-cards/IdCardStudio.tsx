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
    type IdCardPerson,
    type SchoolCardInfo,
} from './types';
import './id-cards.css';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';
const PAGE_SIZE = 12;

function personKey(id: string | number) {
    return String(id);
}

export function IdCardStudio({
    kind,
    title,
    groups,
    loading,
    awaitingLoad,
    school,
    filters,
    extraActions,
}: {
    kind: IdCardKind;
    title: string;
    groups: IdCardGroup[];
    loading: boolean;
    awaitingLoad?: boolean;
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
    const [editorOpen, setEditorOpen] = useState(false);
    const [page, setPage] = useState(1);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [printing, setPrinting] = useState(false);
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const allPeople = useMemo(() => {
        const list: { group: IdCardGroup; person: IdCardPerson }[] = [];
        for (const group of groups) {
            for (const person of group.people) list.push({ group, person });
        }
        return list;
    }, [groups]);

    const totalPeople = allPeople.length;
    const idsSig = useMemo(() => allPeople.map(p => personKey(p.person.id)).join(','), [allPeople]);
    const sample = useMemo(() => SamplePerson(kind), [kind]);
    const activeMeta = designs.find(d => d.key === design) || designs[0];

    useEffect(() => {
        setPage(1);
        setSelected(new Set());
    }, [idsSig]);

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

    const totalPages = Math.max(1, Math.ceil(totalPeople / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageSlice = allPeople.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
    const pageGroups = useMemo(() => {
        const map = new Map<string, IdCardGroup>();
        for (const row of pageSlice) {
            if (!map.has(row.group.key)) {
                map.set(row.group.key, { ...row.group, people: [] });
            }
            map.get(row.group.key)!.people.push(row.person);
        }
        return Array.from(map.values());
    }, [pageSlice]);

    const pageIds = pageSlice.map(r => personKey(r.person.id));
    const selectedOnPage = pageIds.filter(id => selected.has(id)).length;
    const allPageSelected = pageIds.length > 0 && selectedOnPage === pageIds.length;

    const toggleOne = (id: string) => {
        setSelected(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const togglePage = () => {
        setSelected(prev => {
            const next = new Set(prev);
            if (allPageSelected) pageIds.forEach(id => next.delete(id));
            else pageIds.forEach(id => next.add(id));
            return next;
        });
    };

    const selectAllLoaded = () => {
        setSelected(new Set(allPeople.map(r => personKey(r.person.id))));
    };

    const clearSelected = () => setSelected(new Set());

    const selectedPeople = useMemo(
        () => allPeople.filter(r => selected.has(personKey(r.person.id))).map(r => r.person),
        [allPeople, selected]
    );

    useEffect(() => {
        if (!printing) return;
        let cancelled = false;
        const run = async () => {
            const root = document.querySelector('.idc-print-sheet');
            const imgs = root ? Array.from(root.querySelectorAll('img')) : [];
            await Promise.all(imgs.map(img => (
                img.complete ? Promise.resolve() : new Promise<void>(resolve => {
                    img.onload = () => resolve();
                    img.onerror = () => resolve();
                })
            )));
            if (cancelled) return;
            window.print();
            if (!cancelled) setPrinting(false);
        };
        const t = window.setTimeout(run, 80);
        return () => {
            cancelled = true;
            window.clearTimeout(t);
        };
    }, [printing]);

    const printSelected = () => {
        if (!selected.size) {
            showToast.error('Select cards to print');
            return;
        }
        setPrinting(true);
    };

    const renderCard = (person: IdCardPerson, opts?: { selectable?: boolean }) => {
        const id = personKey(person.id);
        const isOn = selected.has(id);
        return (
            <div key={id} className={`idc-card-wrap ${opts?.selectable ? '' : ''}`}>
                {opts?.selectable && (
                    <label className="idc-select">
                        <input type="checkbox" checked={isOn} onChange={() => toggleOne(id)} />
                        <span>Select</span>
                    </label>
                )}
                <SchoolIdCard
                    kind={kind}
                    design={design}
                    person={person}
                    school={school}
                    validUntil={validUntil}
                    layout={engine}
                />
            </div>
        );
    };

    return (
        <div className="idc-studio container-fluid py-3">
            <div className="idc-toolbar idc-no-print mb-3">
                <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-3">
                    <div>
                        <h2 className="h4 idc-title mb-1">
                            <i className="bi bi-person-badge me-2" style={{ color: '#215E61' }} />
                            {title}
                        </h2>
                        <p className="idc-sub mb-2">Pick a design, set filters, then load cards. Print only the cards you select.</p>
                        <div className="d-flex flex-wrap gap-2">
                            <span className="idc-chip"><i className="bi bi-people" /> {awaitingLoad ? '—' : totalPeople} loaded</span>
                            <span className="idc-chip"><i className="bi bi-check2-square" /> {selected.size} selected</span>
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
                                                hideQr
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
                <div className="d-flex justify-content-center py-5 idc-no-print"><div className="spinner-border" style={{ color: '#215E61' }} /></div>
            ) : awaitingLoad ? (
                <div className="text-center py-5 text-muted idc-no-print">
                    <i className="bi bi-funnel fs-1 d-block mb-2" />
                    Set filters, then click <strong>Load cards</strong>.
                </div>
            ) : groups.length === 0 ? (
                <div className="text-center py-5 text-muted idc-no-print">
                    <i className="bi bi-person-vcard fs-1 d-block mb-2" />
                    No records found for the current filters.
                </div>
            ) : (
                <div className="idc-no-print">
                    <div className="idc-results-bar">
                        <div className="d-flex flex-wrap align-items-center gap-2">
                            <label className="idc-select-inline mb-0">
                                <input type="checkbox" checked={allPageSelected} onChange={togglePage} />
                                Select this page
                            </label>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={selectAllLoaded}>
                                Select all {totalPeople}
                            </button>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={clearSelected} disabled={!selected.size}>
                                Clear
                            </button>
                            <span className="small text-muted">{selected.size} selected · page {safePage} of {totalPages}</span>
                        </div>
                        <button
                            type="button"
                            className="btn btn-sm px-3"
                            style={{ background: '#215E61', color: '#fff' }}
                            onClick={printSelected}
                            disabled={!selected.size || printing}
                        >
                            <i className="bi bi-printer me-1" />
                            {printing ? 'Preparing print…' : `Print selected (${selected.size})`}
                        </button>
                    </div>

                    {pageGroups.map(group => (
                        <section key={group.key} className="idc-group">
                            <div className="idc-group-head">
                                <div>
                                    <h3 className="idc-group-title">{group.title}</h3>
                                    {group.subtitle && <div className="idc-group-sub">{group.subtitle}</div>}
                                </div>
                                <span className="idc-chip">{group.people.length} on this page</span>
                            </div>
                            <div
                                className="idc-grid"
                                style={{ gridTemplateColumns: `repeat(${engine.cardsPerRow}, max-content)` }}
                            >
                                {group.people.map(person => renderCard(person, { selectable: true }))}
                            </div>
                        </section>
                    ))}

                    {totalPages > 1 && (
                        <div className="idc-pager">
                            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={safePage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>
                                Previous
                            </button>
                            <span className="small fw-semibold">Page {safePage} / {totalPages}</span>
                            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={safePage >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>
                                Next
                            </button>
                        </div>
                    )}
                </div>
            )}

            {printing && (
                <div className="idc-print-sheet" aria-hidden>
                    <div
                        className="idc-print-grid"
                        style={{ gridTemplateColumns: `repeat(${engine.cardsPerRow}, max-content)` }}
                    >
                        {selectedPeople.map(person => (
                            <div key={personKey(person.id)} className="idc-print-item">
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
                </div>
            )}
        </div>
    );
}
