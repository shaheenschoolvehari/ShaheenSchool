'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PlanningShell } from '@/components/planning/PlanningShell';
import { ExportBar, Letterhead, TimetableGrid } from '@/components/planning/TimetableBoard';
import { planGet } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

export default function TimetableViewPage() {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [meta, setMeta] = useState<any>({ school: {} });
    const [active, setActive] = useState<any>(null);
    const [q, setQ] = useState('');

    useEffect(() => {
        if (!user?.id) return;
        Promise.all([
            planGet<any[]>('/planning/timetables', user.id, { status: 'published' }),
            planGet<any>('/planning/meta', user.id),
        ]).then(([list, m]) => {
            setRows(list);
            setMeta(m);
        }).catch(e => showToast.error(e.message));
    }, [user?.id]);

    const visible = useMemo(() => {
        const term = q.trim().toLowerCase();
        if (!term) return rows;
        return rows.filter(r => [r.name, r.class_name, r.section_name]
            .filter(Boolean).some((v: string) => String(v).toLowerCase().includes(term)));
    }, [rows, q]);

    const open = async (r: any) => {
        try {
            const ctx = await planGet<any>('/planning/meta', user!.id, { class_id: r.class_id, section_id: r.section_id });
            const ct = ctx.class_teacher;
            setActive({
                ...r,
                class_teacher_name: ct ? [ct.first_name, ct.last_name].filter(Boolean).join(' ').trim() : '',
            });
            setMeta((m: any) => ({ ...m, school: ctx.school || m.school }));
        } catch {
            setActive(r);
        }
    };

    return (
        <PlanningShell search={q} onSearch={setQ} searchPlaceholder="Search published timetables…">
            <div className="row g-3">
                <div className="col-lg-3">
                    <div className="pln-card">
                        {visible.length === 0 && <div className="small text-muted">No published timetables yet.</div>}
                        {visible.map(r => (
                            <button key={r.timetable_id} type="button"
                                className={`btn w-100 text-start mb-2 ${active?.timetable_id === r.timetable_id ? 'pln-btn-teal' : 'btn-outline-secondary'}`}
                                onClick={() => open(r)}>
                                <div className="fw-bold">{r.name}</div>
                                <div className="small opacity-75">{[r.class_name, r.section_name].filter(Boolean).join(' / ')}</div>
                            </button>
                        ))}
                    </div>
                </div>
                <div className="col-lg-9">
                    {active ? (
                        <div className="pln-card p-2">
                            <div className="d-flex justify-content-end mb-2">
                                <ExportBar tt={active} school={meta.school} />
                            </div>
                            <Letterhead tt={active} school={meta.school} />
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
