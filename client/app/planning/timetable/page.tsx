'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import PermissionGuard from '@/components/PermissionGuard';
import { IconBtn, PlanningShell } from '@/components/planning/PlanningShell';
import { planGet, planSend } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

function TimetableListPageInner() {
    const { user } = useAuth();
    const router = useRouter();
    const [rows, setRows] = useState<any[]>([]);
    const [meta, setMeta] = useState<any>({ classes: [], sections: [], years: [], active_year: null });
    const [form, setForm] = useState({ name: '', class_id: '', section_id: '' });
    const [q, setQ] = useState('');

    const load = async () => {
        if (!user?.id) return;
        const [m, list] = await Promise.all([
            planGet<any>('/planning/meta', user.id),
            planGet<any[]>('/planning/timetables', user.id),
        ]);
        setMeta(m);
        setRows(list);
    };

    useEffect(() => { load().catch(e => showToast.error(e.message)); }, [user?.id]);

    const activeYear = meta.active_year || (meta.years || []).find((y: any) => y.is_active);

    const create = async () => {
        if (!user?.id || !form.name.trim()) { showToast.error('Give this timetable a name'); return; }
        if (!activeYear?.id) { showToast.error('No active academic year'); return; }
        try {
            const saved = await planSend('/planning/timetables', 'POST', user.id, {
                ...form,
                academic_year_id: activeYear.id,
            });
            showToast.success('Timetable created');
            router.push(`/planning/timetable/${saved.timetable_id}`);
        } catch (e: any) { showToast.error(e.message); }
    };

    const sections = (meta.sections || []).filter((s: any) => !form.class_id || String(s.class_id) === String(form.class_id));
    const visible = useMemo(() => {
        const term = q.trim().toLowerCase();
        if (!term) return rows;
        return rows.filter(r => [r.name, r.class_name, r.section_name, r.status]
            .filter(Boolean).some((v: string) => String(v).toLowerCase().includes(term)));
    }, [rows, q]);

    return (
        <PlanningShell search={q} onSearch={setQ} searchPlaceholder="Search timetables…">
            <div className="row g-3">
                <div className="col-lg-4">
                    <div className="pln-card">
                        <div className="fw-bold mb-2">New class timetable</div>
                        {activeYear && (
                            <div className="pln-year-pill mb-2">
                                <i className="bi bi-mortarboard-fill" />
                                {activeYear.year_name}
                                <span className="pln-chip" style={{ background: '#dcfce7', color: '#166534' }}>Active</span>
                            </div>
                        )}
                        <input className="form-control form-control-sm mb-2" placeholder="e.g. Grade 5-A Weekly" value={form.name}
                            onChange={e => setForm({ ...form, name: e.target.value })} />
                        <select className="form-select form-select-sm mb-2" value={form.class_id} onChange={e => setForm({ ...form, class_id: e.target.value, section_id: '' })}>
                            <option value="">Class</option>
                            {(meta.classes || []).map((c: any) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                        </select>
                        <select className="form-select form-select-sm mb-2" value={form.section_id} onChange={e => setForm({ ...form, section_id: e.target.value })}>
                            <option value="">Section</option>
                            {sections.map((s: any) => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                        </select>
                        <button type="button" className="btn btn-sm pln-btn-teal" onClick={create}>Create and open grid</button>
                    </div>
                </div>
                <div className="col-lg-8">
                    <div className="pln-card p-0 overflow-auto">
                        <table className="table mb-0 align-middle">
                            <thead style={{ background: '#f8fafc' }}>
                                <tr>
                                    <th>Name</th>
                                    <th>Class</th>
                                    <th>Year</th>
                                    <th>Status</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {visible.length === 0 && <tr><td colSpan={5} className="text-center text-muted py-4">No timetables yet.</td></tr>}
                                {visible.map(r => (
                                    <tr key={r.timetable_id}>
                                        <td className="fw-semibold">{r.name}</td>
                                        <td>{[r.class_name, r.section_name].filter(Boolean).join(' / ') || '-'}</td>
                                        <td>{r.year_name || '-'}</td>
                                        <td className="text-capitalize">{r.status}</td>
                                        <td className="text-end">
                                            <Link href={`/planning/timetable/${r.timetable_id}`} className="pln-icon-btn teal me-1" title="Edit">
                                                <i className="bi bi-pencil" />
                                            </Link>
                                            {r.status !== 'published' && (
                                                <IconBtn icon="bi-trash" title="Delete" tone="danger" onClick={async () => {
                                                    if (!confirm('Delete this timetable?')) return;
                                                    await planSend(`/planning/timetables/${r.timetable_id}`, 'DELETE', user!.id);
                                                    load();
                                                }} />
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </PlanningShell>
    );
}

export default function TimetableListPage() {
    return (
        <PermissionGuard module="planning.timetable">
            <TimetableListPageInner />
        </PermissionGuard>
    );
}
