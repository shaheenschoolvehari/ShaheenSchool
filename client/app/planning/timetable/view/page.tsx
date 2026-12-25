'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PlanningShell } from '@/components/planning/PlanningShell';
import { ExportBar, TimetableGrid } from '@/components/planning/TimetableBoard';
import { planGet } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

export default function TimetableViewPage() {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [active, setActive] = useState<any>(null);

    useEffect(() => {
        if (!user?.id) return;
        planGet<any[]>('/planning/timetables', user.id, { status: 'published' })
            .then(setRows)
            .catch(e => showToast.error(e.message));
    }, [user?.id]);

    return (
        <PlanningShell title="Timetable view" subtitle="Published class timetables. Use Print Timetable for Excel, CSV, Word and PDF.">
            <div className="row g-3">
                <div className="col-lg-3">
                    <div className="pln-card">
                        {rows.length === 0 && <div className="small text-muted">No published timetables yet.</div>}
                        {rows.map(r => (
                            <button key={r.timetable_id} type="button"
                                className={`btn w-100 text-start mb-2 ${active?.timetable_id === r.timetable_id ? 'pln-btn-teal' : 'btn-outline-secondary'}`}
                                onClick={() => setActive(r)}>
                                <div className="fw-bold">{r.name}</div>
                                <div className="small opacity-75">{[r.class_name, r.section_name].filter(Boolean).join(' — ')}</div>
                            </button>
                        ))}
                    </div>
                </div>
                <div className="col-lg-9">
                    {active ? (
                        <div className="pln-card p-2">
                            <div className="d-flex justify-content-between mb-2">
                                <div>
                                    <div className="fw-bold">{active.name}</div>
                                    <div className="small text-muted">{[active.class_name, active.section_name, active.year_name].filter(Boolean).join(' · ')}</div>
                                </div>
                                <ExportBar tt={active} />
                            </div>
                            <TimetableGrid
                                days={active.days || []}
                                periods={active.periods || []}
                                slots={active.slots || []}
                                readOnly
                            />
                        </div>
                    ) : (
                        <div className="pln-card text-muted">Select a published timetable.</div>
                    )}
                </div>
            </div>
        </PlanningShell>
    );
}
