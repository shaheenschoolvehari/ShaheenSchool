'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PlanningShell } from '@/components/planning/PlanningShell';
import { ExportBar, TimetableGrid } from '@/components/planning/TimetableBoard';
import { exportTimetableCsv, exportTimetableDoc, exportTimetableXlsx, planGet } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

export default function TimetablePrintPage() {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [classId, setClassId] = useState('');
    const [selected, setSelected] = useState<number[]>([]);

    useEffect(() => {
        if (!user?.id) return;
        planGet<any[]>('/planning/timetables', user.id, { status: 'published' })
            .then(setRows)
            .catch(e => showToast.error(e.message));
    }, [user?.id]);

    const visible = rows.filter(r => !classId || String(r.class_id) === classId);
    const picked = visible.filter(r => selected.includes(r.timetable_id));
    const classes = Array.from(new Map(rows.map(r => [r.class_id, r.class_name])).entries()).filter(([id]) => id);

    const exportAll = async (kind: 'xlsx' | 'csv' | 'doc') => {
        const list = picked.length ? picked : visible;
        if (!list.length) { showToast.error('Nothing to export'); return; }
        for (const tt of list) {
            if (kind === 'xlsx') await exportTimetableXlsx(tt);
            else if (kind === 'csv') await exportTimetableCsv(tt);
            else exportTimetableDoc(tt);
        }
    };

    return (
        <PlanningShell
            title="Print timetable"
            subtitle="Class-wise Excel, CSV, Word and PDF. Select one class or specific sections."
            actions={
                <div className="d-flex flex-wrap gap-2">
                    <button type="button" className="btn btn-sm pln-btn-teal" onClick={() => window.print()}>Print / PDF</button>
                    <button type="button" className="btn btn-sm btn-outline-light border-light text-white" onClick={() => exportAll('xlsx')}>Excel</button>
                    <button type="button" className="btn btn-sm btn-outline-light border-light text-white" onClick={() => exportAll('csv')}>CSV</button>
                    <button type="button" className="btn btn-sm btn-outline-light border-light text-white" onClick={() => exportAll('doc')}>Word</button>
                </div>
            }
        >
            <div className="pln-card mb-3 pln-no-print">
                <div className="d-flex flex-wrap gap-2 align-items-end">
                    <div>
                        <label className="form-label small mb-1">Class</label>
                        <select className="form-select form-select-sm" value={classId} onChange={e => { setClassId(e.target.value); setSelected([]); }}>
                            <option value="">All classes</option>
                            {classes.map(([id, name]) => <option key={String(id)} value={String(id)}>{name as string}</option>)}
                        </select>
                    </div>
                    <div className="small text-muted pb-1">{visible.length} published timetable{visible.length === 1 ? '' : 's'}</div>
                </div>
            </div>
            <div className="row g-3">
                <div className="col-lg-3 pln-no-print">
                    <div className="pln-card">
                        {visible.map(r => (
                            <label key={r.timetable_id} className="d-flex gap-2 align-items-start mb-2">
                                <input type="checkbox" className="form-check-input mt-1" checked={selected.includes(r.timetable_id)}
                                    onChange={e => setSelected(e.target.checked ? [...selected, r.timetable_id] : selected.filter(id => id !== r.timetable_id))} />
                                <span>
                                    <span className="fw-semibold d-block">{r.name}</span>
                                    <span className="small text-muted">{[r.class_name, r.section_name].filter(Boolean).join(' — ')}</span>
                                </span>
                            </label>
                        ))}
                    </div>
                </div>
                <div className="col-lg-9">
                    {(picked.length ? picked : visible).map(tt => (
                        <div key={tt.timetable_id} className="pln-card mb-3 p-2">
                            <div className="d-flex justify-content-between mb-2">
                                <div>
                                    <div className="fw-bold">{tt.name}</div>
                                    <div className="small text-muted">{[tt.class_name, tt.section_name, tt.year_name].filter(Boolean).join(' · ')}</div>
                                </div>
                                <ExportBar tt={tt} />
                            </div>
                            <TimetableGrid days={tt.days || []} periods={tt.periods || []} slots={tt.slots || []} readOnly />
                        </div>
                    ))}
                    {visible.length === 0 && <div className="pln-card text-muted">Publish a timetable first.</div>}
                </div>
            </div>
        </PlanningShell>
    );
}
