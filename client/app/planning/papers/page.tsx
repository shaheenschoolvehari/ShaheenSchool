'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import PermissionGuard from '@/components/PermissionGuard';
import { IconBtn, PlanningShell } from '@/components/planning/PlanningShell';
import { STATUS_STYLE, planGet, planSend } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

function PapersListPageInner() {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [status, setStatus] = useState('');
    const [q, setQ] = useState('');

    const load = async () => {
        if (!user?.id) return;
        setLoading(true);
        try {
            const data = await planGet<any[]>('/planning/documents', user.id);
            setRows(data);
        } catch (e: any) {
            showToast.error(e.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, [user?.id]);

    const visible = useMemo(() => {
        const term = q.trim().toLowerCase();
        return rows.filter(r => {
            if (status && r.status !== status) return false;
            if (!term) return true;
            return [r.title, r.class_name, r.section_name, r.subject_name, r.created_by_name, r.paper_type]
                .filter(Boolean).some((v: string) => String(v).toLowerCase().includes(term));
        });
    }, [rows, q, status]);

    return (
        <PlanningShell
            search={q}
            onSearch={setQ}
            searchPlaceholder="Search papers by title, class, subject…"
            filters={
                <select className="form-select form-select-sm" style={{ width: 150 }} value={status} onChange={e => setStatus(e.target.value)}>
                    <option value="">All statuses</option>
                    {Object.entries(STATUS_STYLE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
            }
            actions={
                <Link href="/planning/papers/new" className="pln-icon-btn teal" title="New paper"><i className="bi bi-plus-lg" /></Link>
            }
        >
            {loading ? (
                <div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>
            ) : (
                <div className="pln-card p-0 overflow-auto">
                    <table className="table table-hover mb-0 align-middle">
                        <thead style={{ background: '#f8fafc' }}>
                            <tr>
                                <th>Title</th>
                                <th>Type</th>
                                <th>Class</th>
                                <th>Subject</th>
                                <th>Status</th>
                                <th>Author</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {visible.length === 0 && <tr><td colSpan={7} className="text-center text-muted py-4">No papers found.</td></tr>}
                            {visible.map(r => {
                                const st = STATUS_STYLE[r.status] || STATUS_STYLE.draft;
                                return (
                                    <tr key={r.document_id}>
                                        <td className="fw-semibold">{r.title}</td>
                                        <td className="text-capitalize">{r.paper_type}</td>
                                        <td>{[r.class_name, r.section_name].filter(Boolean).join(' / ') || '-'}</td>
                                        <td>{r.subject_name || '-'}</td>
                                        <td><span className="pln-chip" style={{ background: st.bg, color: st.color }}>{st.label}</span></td>
                                        <td className="small">{r.created_by_name || '-'}</td>
                                        <td className="text-end">
                                            <Link href={`/planning/papers/${r.document_id}`} className="pln-icon-btn ghost me-1" title="Open"><i className="bi bi-pencil" /></Link>
                                            {['draft', 'rejected'].includes(r.status) && (
                                                <IconBtn icon="bi-trash" title="Delete" tone="danger" onClick={async () => {
                                                    if (!confirm('Delete this paper?')) return;
                                                    try {
                                                        await planSend(`/planning/documents/${r.document_id}`, 'DELETE', user!.id);
                                                        load();
                                                    } catch (e: any) { showToast.error(e.message); }
                                                }} />
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </PlanningShell>
    );
}

export default function PapersListPage() {
    return (
        <PermissionGuard module="planning.papers">
            <PapersListPageInner />
        </PermissionGuard>
    );
}
