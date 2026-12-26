'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { showToast } from '@/utils/toastHelper';
import { IconBtn } from './PlanningShell';
import {
    exportTimetableCsv, exportTimetableDoc, exportTimetableXlsx, parseTimetableFile,
    isPlanningLead, planGet, planSend, resolveLogo, type SchoolBrand,
} from './api';

const DEFAULT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DEFAULT_PERIODS = [
    { id: 'p1', label: 'Period 1', start: '08:00', end: '08:40', is_break: false },
    { id: 'p2', label: 'Period 2', start: '08:40', end: '09:20', is_break: false },
    { id: 'brk1', label: 'Short Break', start: '09:20', end: '09:35', is_break: true, break_name: 'Short Break' },
    { id: 'p3', label: 'Period 3', start: '09:35', end: '10:15', is_break: false },
    { id: 'p4', label: 'Period 4', start: '10:15', end: '10:55', is_break: false },
    { id: 'brk2', label: 'Lunch', start: '10:55', end: '11:25', is_break: true, break_name: 'Lunch' },
    { id: 'p5', label: 'Period 5', start: '11:25', end: '12:05', is_break: false },
    { id: 'p6', label: 'Period 6', start: '12:05', end: '12:45', is_break: false },
    { id: 'p7', label: 'Period 7', start: '12:45', end: '13:25', is_break: false },
];

function toMin(t?: string) {
    const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function overlap(aS?: string, aE?: string, bS?: string, bE?: string) {
    const as = toMin(aS), ae = toMin(aE), bs = toMin(bS), be = toMin(bE);
    if (as == null || ae == null || bs == null || be == null) return false;
    return as < be && bs < ae;
}
function slotKey(day: string, periodId: string) {
    return `${day}|${periodId}`;
}

export function Letterhead({ tt, school }: { tt: any; school?: SchoolBrand }) {
    const logo = resolveLogo(school?.logo_url);
    const cls = [tt?.class_name, tt?.section_name].filter(Boolean).join(' / ');
    return (
        <div className="pln-tt-letterhead">
            {logo ? <img src={logo} alt="" /> : <div style={{ width: 52, height: 52, borderRadius: 8, background: '#ecfeff' }} />}
            <div>
                <h2>{school?.school_name || 'School Timetable'}</h2>
                <p>{[school?.tagline, cls, tt?.year_name].filter(Boolean).join(' | ')}</p>
                {tt?.class_teacher_name && <p>Class Teacher: {tt.class_teacher_name}</p>}
            </div>
        </div>
    );
}

export function TimetableGrid({
    days, periods, slots, clashKeys, onSlotClick, readOnly, highlightTeacherId,
}: {
    days: string[];
    periods: any[];
    slots: any[];
    clashKeys?: Set<string>;
    onSlotClick?: (day: string, period: any) => void;
    readOnly?: boolean;
    highlightTeacherId?: number | string | null;
}) {
    const byKey = useMemo(() => {
        const m = new Map<string, any>();
        (slots || []).forEach((s: any) => m.set(s.slot_key || slotKey(s.day, s.period_id), s));
        return m;
    }, [slots]);

    return (
        <div className="table-responsive">
            <table className="pln-tt">
                <thead>
                    <tr>
                        <th className="time-col">Time</th>
                        {days.map(d => <th key={d}>{d}</th>)}
                    </tr>
                </thead>
                <tbody>
                    {periods.map((p: any) => (
                        <tr key={p.id}>
                            <td className="time-col">
                                <div>{p.label}</div>
                                <div className="fw-normal text-muted">{p.start} - {p.end}</div>
                            </td>
                            {days.map(d => {
                                if (p.is_break) {
                                    return <td key={d}><div className="pln-slot break">{p.break_name || p.label}</div></td>;
                                }
                                const key = slotKey(d, p.id);
                                const s = byKey.get(key);
                                const clash = clashKeys?.has(key);
                                const mine = highlightTeacherId != null && s && String(s.teacher_id) === String(highlightTeacherId);
                                return (
                                    <td key={d}>
                                        <div
                                            className={`pln-slot ${s ? 'filled' : ''} ${clash ? 'clash' : ''} ${mine ? 'mine' : ''}`}
                                            onClick={() => !readOnly && onSlotClick?.(d, p)}
                                            role={readOnly ? undefined : 'button'}
                                        >
                                            {s ? (
                                                <>
                                                    <div className="sub">{s.subject_name || 'Subject'}</div>
                                                    <div className="tname">{s.teacher_name || ''}</div>
                                                    {s.room ? <div className="tname">{s.room}</div> : null}
                                                </>
                                            ) : (
                                                !readOnly && <span className="text-muted">Assign</span>
                                            )}
                                        </div>
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export function ExportBar({ tt, school }: { tt: any; school?: SchoolBrand }) {
    if (!tt) return null;
    return (
        <div className="d-flex gap-1 pln-no-print">
            <IconBtn icon="bi-printer" title="Print / PDF" tone="teal" onClick={() => window.print()} />
            <IconBtn icon="bi-file-earmark-excel" title="Excel" tone="ghost" onClick={() => exportTimetableXlsx(tt, school)} />
            <IconBtn icon="bi-filetype-csv" title="CSV" tone="ghost" onClick={() => exportTimetableCsv(tt, school)} />
            <IconBtn icon="bi-file-earmark-word" title="Word" tone="ghost" onClick={() => exportTimetableDoc(tt, school)} />
        </div>
    );
}

export function TimetableBoard({ timetableId, readOnly = false }: { timetableId?: string; readOnly?: boolean }) {
    const { user } = useAuth();
    const router = useRouter();
    const [meta, setMeta] = useState<any>({ classes: [], sections: [], subjects: [], teachers: [], years: [], school: {} });
    const [tt, setTt] = useState<any>(null);
    const [all, setAll] = useState<any[]>([]);
    const [saving, setSaving] = useState(false);
    const [showPeriods, setShowPeriods] = useState(false);
    const [edit, setEdit] = useState<{ day: string; period: any } | null>(null);
    const [draft, setDraft] = useState({ subject_id: '', teacher_id: '', room: '' });

    const loadContext = useCallback(async (classId?: string | number, sectionId?: string | number) => {
        if (!user?.id) return;
        const m = await planGet<any>('/planning/meta', user.id, {
            class_id: classId || undefined,
            section_id: sectionId || undefined,
        });
        const ct = m.class_teacher;
        setMeta(m);
        setTt((prev: any) => prev ? {
            ...prev,
            class_teacher_name: ct ? [ct.first_name, ct.last_name].filter(Boolean).join(' ').trim() : prev.class_teacher_name,
        } : prev);
    }, [user?.id]);

    const load = useCallback(async () => {
        if (!user?.id || !timetableId) return;
        const row = await planGet<any>(`/planning/timetables/${timetableId}`, user.id);
        const periods = Array.isArray(row.periods) && row.periods.length ? row.periods : DEFAULT_PERIODS;
        const days = Array.isArray(row.days) && row.days.length ? row.days : DEFAULT_DAYS;
        setTt({ ...row, periods, days, slots: Array.isArray(row.slots) ? row.slots : [] });
        await loadContext(row.class_id, row.section_id);
        const list = await planGet<any[]>('/planning/timetables', user.id, { academic_year_id: row.academic_year_id || undefined });
        setAll(list);
    }, [user?.id, timetableId, loadContext]);

    useEffect(() => { load().catch(e => showToast.error(e.message)); }, [load]);

    const clashes = useMemo(() => {
        if (!tt) return [];
        const periodsByTt = new Map<number, any>();
        const pack = (row: any) => {
            const map: Record<string, any> = {};
            (row.periods || []).forEach((p: any) => { map[String(p.id)] = p; });
            periodsByTt.set(Number(row.timetable_id), map);
        };
        const source = [tt, ...all.filter((row: any) => Number(row.timetable_id) !== Number(tt.timetable_id))];
        source.forEach(pack);
        const expand = (row: any) => (row.slots || []).map((s: any) => {
            const p = periodsByTt.get(Number(row.timetable_id))?.[String(s.period_id)] || {};
            if (p.is_break) return null;
            return { ...s, timetable_id: row.timetable_id, timetable_name: row.name, class_name: row.class_name, start: p.start || s.start, end: p.end || s.end };
        }).filter(Boolean);
        const mine = expand(tt);
        const others = source.flatMap(expand);
        const found: any[] = [];
        for (const a of mine) {
            if (!a.teacher_id) continue;
            for (const b of others) {
                if (Number(a.timetable_id) === Number(b.timetable_id) && (a.slot_key || slotKey(a.day, a.period_id)) === (b.slot_key || slotKey(b.day, b.period_id))) continue;
                if (a.day !== b.day) continue;
                if (Number(a.teacher_id) !== Number(b.teacher_id)) continue;
                if (!overlap(a.start, a.end, b.start, b.end)) continue;
                found.push({
                    type: 'teacher',
                    key: slotKey(a.day, a.period_id),
                    message: `${a.teacher_name || 'Teacher'} already has ${b.subject_name || 'a lecture'} at ${b.start} - ${b.end} on ${a.day} (${b.timetable_name || b.class_name || 'another class'})`,
                    a, b,
                });
            }
        }
        return found;
    }, [tt, all]);

    const clashKeys = useMemo(() => new Set(clashes.map(c => c.key)), [clashes]);

    const persist = async (next: any) => {
        if (!user?.id || !timetableId) return null;
        setSaving(true);
        try {
            const saved = await planSend(`/planning/timetables/${timetableId}`, 'PUT', user.id, {
                name: next.name,
                academic_year_id: next.academic_year_id || null,
                class_id: next.class_id || null,
                section_id: next.section_id || null,
                days: next.days,
                periods: next.periods,
                slots: next.slots,
            });
            setTt((prev: any) => ({ ...prev, ...saved, periods: saved.periods || next.periods, days: saved.days || next.days, slots: saved.slots || next.slots, class_teacher_name: prev?.class_teacher_name }));
            return saved;
        } catch (e: any) {
            showToast.error(e.message);
            return null;
        } finally {
            setSaving(false);
        }
    };

    const assign = async (values = draft) => {
        if (!edit || !tt) return;
        const subject = (meta.subjects || []).find((s: any) => String(s.subject_id) === String(values.subject_id));
        const teacher = (meta.teachers || []).find((t: any) => String(t.employee_id) === String(values.teacher_id));
        const key = slotKey(edit.day, edit.period.id);
        const nextSlots = [
            ...(tt.slots || []).filter((s: any) => (s.slot_key || slotKey(s.day, s.period_id)) !== key),
            ...(values.subject_id || values.teacher_id ? [{
                slot_key: key,
                day: edit.day,
                period_id: edit.period.id,
                subject_id: values.subject_id || null,
                subject_name: subject?.subject_name || '',
                teacher_id: values.teacher_id || null,
                teacher_name: teacher?.full_name || '',
                room: values.room || '',
            }] : []),
        ];
        const next = { ...tt, slots: nextSlots };
        setTt(next);
        setEdit(null);
        await persist(next);
    };

    const importSheet = async (file: File) => {
        if (!tt) return;
        try {
            const parsed = await parseTimetableFile(file);
            const days: string[] = parsed.days.length ? parsed.days : (tt.days || []);
            const slots: any[] = [];
            parsed.rows.forEach(row => {
                const label = row[0];
                const period = (tt.periods || []).find((p: any) => String(p.label).toLowerCase() === String(label).toLowerCase());
                if (!period || period.is_break) return;
                days.forEach((day: string, i: number) => {
                    const cell = row[i + 2] || '';
                    if (!cell) return;
                    const [subName, teacherName, room] = cell.split('/').map((x: string) => x.trim());
                    const subject = (meta.subjects || []).find((s: any) => String(s.subject_name).toLowerCase() === subName.toLowerCase());
                    const teacher = (meta.teachers || []).find((t: any) => String(t.full_name).toLowerCase() === (teacherName || '').toLowerCase());
                    slots.push({
                        slot_key: slotKey(day, period.id),
                        day,
                        period_id: period.id,
                        subject_id: subject?.subject_id || null,
                        subject_name: subject?.subject_name || subName,
                        teacher_id: teacher?.employee_id || null,
                        teacher_name: teacher?.full_name || teacherName || '',
                        room: room || '',
                    });
                });
            });
            const next = { ...tt, days, slots };
            setTt(next);
            await persist(next);
            showToast.success('Timetable imported');
        } catch (e: any) {
            showToast.error(e.message || 'Could not import this file');
        }
    };

    const publish = async () => {
        if (!user?.id || !timetableId) return;
        const saved = await persist(tt);
        if (!saved) return;
        try {
            await planSend(`/planning/timetables/${timetableId}/publish`, 'POST', user.id, {});
            showToast.success('Timetable published');
            load();
        } catch (e: any) {
            showToast.error(e.message || 'Resolve teacher clashes first');
        }
    };

    const sendBack = async () => {
        if (!user?.id || !timetableId) return;
        if (!window.confirm('Send this published timetable back to draft so staff can edit it?')) return;
        try {
            await planSend(`/planning/timetables/${timetableId}/unpublish`, 'POST', user.id, {});
            showToast.success('Sent back to draft. Staff can edit it again.');
            load();
        } catch (e: any) {
            showToast.error(e.message);
        }
    };

    if (!tt) {
        return <div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>;
    }

    const sections = (meta.sections || []).filter((s: any) => !tt.class_id || String(s.class_id) === String(tt.class_id));
    const lead = isPlanningLead(user);
    const locked = readOnly || (tt.status === 'published' && !lead);
    const yearName = (meta.years || []).find((y: any) => String(y.id) === String(tt.academic_year_id))?.year_name || tt.year_name;
    const branded = { ...tt, year_name: yearName, class_teacher_name: tt.class_teacher_name };

    return (
        <div>
            {tt.status === 'published' && !lead && !readOnly && (
                <div className="pln-doc-banner pln-doc-banner-info mb-3 pln-no-print">This timetable is published. Only Coordinator and above can edit it, or send it back to draft.</div>
            )}
            {!readOnly && (
                <div className="pln-card mb-3 pln-no-print">
                    <div className="row g-2 align-items-end">
                        <div className="col-md-3">
                            <label className="form-label small mb-1">Name</label>
                            <input className="form-control form-control-sm" value={tt.name || ''} disabled={locked}
                                onChange={e => setTt({ ...tt, name: e.target.value })} />
                        </div>
                        <div className="col-md-2">
                            <label className="form-label small mb-1">Class</label>
                            <select className="form-select form-select-sm" value={tt.class_id || ''} disabled={locked}
                                onChange={async e => {
                                    const class_id = e.target.value;
                                    setTt({ ...tt, class_id, section_id: '' });
                                    await loadContext(class_id, '');
                                }}>
                                <option value="">Class</option>
                                {(meta.classes || []).map((c: any) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                            </select>
                        </div>
                        <div className="col-md-2">
                            <label className="form-label small mb-1">Section</label>
                            <select className="form-select form-select-sm" value={tt.section_id || ''} disabled={locked}
                                onChange={async e => {
                                    const section_id = e.target.value;
                                    setTt({ ...tt, section_id });
                                    await loadContext(tt.class_id, section_id);
                                }}>
                                <option value="">Section</option>
                                {sections.map((s: any) => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                            </select>
                        </div>
                        <div className="col-md-5 d-flex flex-wrap gap-2 align-items-center">
                            <span className="pln-year-pill"><i className="bi bi-mortarboard-fill" /> {yearName || 'Active year'}</span>
                            <IconBtn icon="bi-check2" title={saving ? 'Saving' : 'Save'} tone="teal" disabled={saving || locked} onClick={() => persist(tt).then(r => r && showToast.success('Saved'))} />
                            {tt.status !== 'published' && <IconBtn icon="bi-send" title="Publish" tone="orange" disabled={saving} onClick={publish} />}
                            {tt.status === 'published' && lead && <IconBtn icon="bi-arrow-counterclockwise" title="Send back to draft" tone="danger" disabled={saving} onClick={sendBack} />}
                            <IconBtn icon="bi-clock-history" title="Periods and breaks" tone="ghost" onClick={() => setShowPeriods(s => !s)} />
                            {!locked && (
                                <label className="pln-icon-btn ghost mb-0" title="Import Excel / CSV">
                                    <i className="bi bi-upload" />
                                    <input type="file" hidden accept=".xlsx,.xls,.csv" onChange={e => e.target.files?.[0] && importSheet(e.target.files[0])} />
                                </label>
                            )}
                            <IconBtn icon="bi-arrow-left" title="Back" tone="ghost" onClick={() => router.push('/planning/timetable')} />
                        </div>
                    </div>
                </div>
            )}

            {clashes.length > 0 && (
                <div className="pln-clash-banner pln-no-print">
                    <strong>{clashes.length} teacher clash{clashes.length === 1 ? '' : 'es'}</strong>
                    <ul className="mb-0 mt-1">
                        {clashes.slice(0, 6).map((c, i) => <li key={i}>{c.message}</li>)}
                    </ul>
                </div>
            )}

            {showPeriods && !locked && (
                <div className="pln-card mb-3 pln-no-print">
                    <div className="d-flex justify-content-between mb-2">
                        <div className="fw-bold">Periods and break times</div>
                        <div className="d-flex gap-2">
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setTt({
                                ...tt,
                                periods: [...tt.periods, { id: `p${Date.now()}`, label: `Period ${tt.periods.filter((x: any) => !x.is_break).length + 1}`, start: '13:25', end: '14:05', is_break: false }],
                            })}>+ Period</button>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setTt({
                                ...tt,
                                periods: [...tt.periods, { id: `brk${Date.now()}`, label: 'Break', start: '10:00', end: '10:15', is_break: true, break_name: 'Break' }],
                            })}>+ Break</button>
                        </div>
                    </div>
                    {tt.periods.map((p: any, idx: number) => (
                        <div className="pln-period-row" key={p.id}>
                            <input className="form-control form-control-sm" value={p.is_break ? (p.break_name || p.label) : p.label}
                                onChange={e => {
                                    const periods = [...tt.periods];
                                    periods[idx] = p.is_break ? { ...p, label: e.target.value, break_name: e.target.value } : { ...p, label: e.target.value };
                                    setTt({ ...tt, periods });
                                }} />
                            <input type="time" className="form-control form-control-sm" value={p.start} onChange={e => {
                                const periods = [...tt.periods]; periods[idx] = { ...p, start: e.target.value }; setTt({ ...tt, periods });
                            }} />
                            <input type="time" className="form-control form-control-sm" value={p.end} onChange={e => {
                                const periods = [...tt.periods]; periods[idx] = { ...p, end: e.target.value }; setTt({ ...tt, periods });
                            }} />
                            <span className="small text-muted">{p.is_break ? 'Break' : 'Lecture'}</span>
                            <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => {
                                setTt({ ...tt, periods: tt.periods.filter((x: any) => x.id !== p.id), slots: (tt.slots || []).filter((s: any) => s.period_id !== p.id) });
                            }}>x</button>
                        </div>
                    ))}
                    <div className="mt-2">
                        <span className="small me-2">Working days</span>
                        {DEFAULT_DAYS.map(d => (
                            <label key={d} className="form-check form-check-inline small">
                                <input className="form-check-input" type="checkbox" checked={(tt.days || []).includes(d)}
                                    onChange={e => {
                                        const days = e.target.checked
                                            ? [...tt.days, d]
                                            : tt.days.filter((x: string) => x !== d);
                                        setTt({ ...tt, days: DEFAULT_DAYS.filter(x => days.includes(x)) });
                                    }} />
                                {d}
                            </label>
                        ))}
                    </div>
                </div>
            )}

            <div className="pln-card p-0 overflow-auto">
                <div className="p-2 d-flex justify-content-between align-items-center pln-no-print">
                    <div className="small text-muted">{[tt.name, branded.class_teacher_name ? `Class Teacher: ${branded.class_teacher_name}` : ''].filter(Boolean).join('  |  ')}</div>
                    <ExportBar tt={branded} school={meta.school} />
                </div>
                <div className="p-2">
                    <Letterhead tt={branded} school={meta.school} />
                    <TimetableGrid
                        days={tt.days}
                        periods={tt.periods}
                        slots={tt.slots}
                        clashKeys={clashKeys}
                        readOnly={locked}
                        onSlotClick={(day, period) => {
                            const existing = (tt.slots || []).find((s: any) => (s.slot_key || slotKey(s.day, s.period_id)) === slotKey(day, period.id));
                            setDraft({
                                subject_id: existing?.subject_id ? String(existing.subject_id) : '',
                                teacher_id: existing?.teacher_id ? String(existing.teacher_id) : '',
                                room: existing?.room || '',
                            });
                            setEdit({ day, period });
                        }}
                    />
                </div>
            </div>

            {edit && (
                <div className="pln-modal-back" onClick={() => setEdit(null)}>
                    <div className="pln-modal" onClick={e => e.stopPropagation()}>
                        <div className="fw-bold mb-1">Assign lecture</div>
                        <div className="small text-muted mb-3">{edit.day}  {edit.period.label}  {edit.period.start} - {edit.period.end}</div>
                        <label className="form-label small">Subject offered in this class</label>
                        <select className="form-select form-select-sm mb-2" value={draft.subject_id} onChange={e => setDraft({ ...draft, subject_id: e.target.value })}>
                            <option value="">{(meta.subjects || []).length ? 'Choose subject' : 'No subjects offered for this class / section'}</option>
                            {(meta.subjects || []).map((s: any) => <option key={s.subject_id} value={s.subject_id}>{s.subject_name}</option>)}
                        </select>
                        <label className="form-label small">Assigned teacher</label>
                        <select className="form-select form-select-sm mb-2" value={draft.teacher_id} onChange={e => setDraft({ ...draft, teacher_id: e.target.value })}>
                            <option value="">{(meta.teachers || []).length ? 'Choose teacher' : 'No teacher assigned to this class / section'}</option>
                            {(meta.teachers || []).map((t: any) => <option key={t.employee_id} value={t.employee_id}>{t.full_name}{t.is_class_teacher ? ' (Class Teacher)' : ''}</option>)}
                        </select>
                        <label className="form-label small">Room (optional)</label>
                        <input className="form-control form-control-sm mb-3" value={draft.room} onChange={e => setDraft({ ...draft, room: e.target.value })} />
                        <div className="d-flex gap-2">
                            <button type="button" className="btn btn-sm pln-btn-teal" onClick={() => assign()}>Save slot</button>
                            <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => assign({ subject_id: '', teacher_id: '', room: '' })}>Clear</button>
                            <button type="button" className="btn btn-sm btn-outline-secondary ms-auto" onClick={() => setEdit(null)}>Cancel</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
