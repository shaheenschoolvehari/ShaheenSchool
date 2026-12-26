'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { IconBtn, PlanningShell } from '@/components/planning/PlanningShell';
import { ExportBar, Letterhead, TimetableGrid } from '@/components/planning/TimetableBoard';
import { exportTimetableCsv, exportTimetableDoc, exportTimetableXlsx, planGet } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

export default function TimetablePrintPage() {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [school, setSchool] = useState<any>({});
    const [classId, setClassId] = useState('');
    const [selected, setSelected] = useState<number[]>([]);
    const [q, setQ] = useState('');

    useEffect(() => {
        if (!user?.id) return;
        Promise.all([
            planGet<any[]>('/planning/timetables', user.id, { status: 'published' }),
            planGet<any>('/planning/meta', user.id),
        ]).then(([list, m]) => {
            setRows(list);
            setSchool(m.school || {});
        }).catch(e => showToast.error(e.message));
    }, [user?.id]);

    const filtered = useMemo(() => {
        const term = q.trim().toLowerCase();
        return rows.filter(r => {
            if (classId && String(r.class_id) !== classId) return false;
            if (!term) return true;
            return [r.name, r.class_name, r.section_name].filter(Boolean).some((v: string) => String(v).toLowerCase().includes(term));
        });
    }, [rows, classId, q]);

    const picked = filtered.filter(r => selected.includes(r.timetable_id));
    const classes = Array.from(new Map(rows.map(r => [r.class_id, r.class_name])).entries()).filter(([id]) => id);
    const list = picked.length ? picked : filtered;

    const exportAll = async (kind: 'xlsx' | 'csv' | 'doc') => {
        if (!list.length) { showToast.error('Nothing to export'); return; }
        for (const tt of list) {
            if (kind === 'xlsx') await exportTimetableXlsx(tt, school);
            else if (kind === 'csv') await exportTimetableCsv(tt, school);
            else exportTimetableDoc(tt, school);
        }
    };

    return (
        <PlanningShell
            search={q}
            onSearch={setQ}
            searchPlaceholder="Search class timetables…"
            filters={
                <select className="form-select form-select-sm" style={{ width: 160 }} value={classId} onChange={e => { setClassId(e.target.value); setSelected([]); }}>
                    <option value="">All classes</option>
                    {classes.map(([id, name]) => <option key={String(id)} value={String(id)}>{name as string}</option>)}
                </select>
            }
            actions={
                <>
                    <IconBtn icon="bi-printer" title="Print / PDF" tone="teal" onClick={() => window.print()} />
                    <IconBtn icon="bi-file-earmark-excel" title="Excel" tone="ghost" onClick={() => exportAll('xlsx')} />
                    <IconBtn icon="bi-filetype-csv" title="CSV" tone="ghost" onClick={() => exportAll('csv')} />
                    <IconBtn icon="bi-file-earmark-word" title="Word" tone="ghost" onClick={() => exportAll('doc')} />
                </>
            }
        >
            <div className="row g-3">
                <div className="col-lg-3 pln-no-print">
                    <div className="pln-card">
                        {filtered.map(r => (
                            <label key={r.timetable_id} className="d-flex gap-2 align-items-start mb-2">
                                <input type="checkbox" className="form-check-input mt-1" checked={selected.includes(r.timetable_id)}
                                    onChange={e => setSelected(e.target.checked ? [...selected, r.timetable_id] : selected.filter(id => id !== r.timetable_id))} />
                                <span>
                                    <span className="fw-semibold d-block">{r.name}</span>
                                    <span className="small text-muted">{[r.class_name, r.section_name].filter(Boolean).join(' / ')}</span>
                                </span>
                            </label>
                        ))}
                    </div>
                </div>
                <div className="col-lg-9">
                    {list.map(tt => (
                        <div key={tt.timetable_id} className="pln-card mb-3 p-2">
                            <div className="d-flex justify-content-end mb-2 pln-no-print">
                                <ExportBar tt={tt} school={school} />
                            </div>
                            <Letterhead tt={tt} school={school} />
                            <TimetableGrid days={tt.days || []} periods={tt.periods || []} slots={tt.slots || []} readOnly />
                        </div>
                    ))}
                    {filtered.length === 0 && <div className="pln-card text-muted">Publish a timetable first.</div>}
                </div>
            </div>
        </PlanningShell>
    );
}
