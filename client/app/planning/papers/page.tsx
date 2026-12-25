'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import PermissionGuard from '@/components/PermissionGuard';
import { PlanningShell } from '@/components/planning/PlanningShell';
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
            const data = await planGet<any[]>('/planning/documents', user.id, { status: status || undefined, q: q || undefined });
            setRows(data);
        } catch (e: any) {
            showToast.error(e.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, [user?.id]);

    return (
        <PlanningShell
            title="Test Papers"
            subtitle="Create papers in the Word-like editor, then send them up the approval chain."
            actions={
                <Link href="/planning/papers/new" className="btn btn-sm pln-btn-teal">
                    <i className="bi bi-plus-lg me-1" /> New paper
                </Link>
            }
        >
            <div className="pln-card mb-3">
                <div className="d-flex flex-wrap gap-2 align-items-end">
                    <div>
                        <label className="form-label small mb-1">Status</label>
                        <select className="form-select form-select-sm" value={status} onChange={e => setStatus(e.target.value)}>
                            <option value="">All</option>
                            {Object.entries(STATUS_STYLE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="form-label small mb-1">Search</label>
                        <input className="form-control form-control-sm" value={q} onChange={e => setQ(e.target.value)} placeholder="Title" />
                    </div>
                    <button type="button" className="btn btn-sm pln-btn-teal" onClick={load}>Load</button>
                </div>
            </div>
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
                            {rows.length === 0 && <tr><td colSpan={7} className="text-center text-muted py-4">No papers yet. Create one.</td></tr>}
                            {rows.map(r => {
                                const st = STATUS_STYLE[r.status] || STATUS_STYLE.draft;
                                return (
                                    <tr key={r.document_id}>
                                        <td className="fw-semibold">{r.title}</td>
                                        <td className="text-capitalize">{r.paper_type}</td>
                                        <td>{[r.class_name, r.section_name].filter(Boolean).join(' — ') || '—'}</td>
                                        <td>{r.subject_name || '—'}</td>
                                        <td><span className="pln-chip" style={{ background: st.bg, color: st.color }}>{st.label}</span></td>
                                        <td className="small">{r.created_by_name || '—'}</td>
                                        <td className="text-end">
                                            <Link href={`/planning/papers/${r.document_id}`} className="btn btn-sm btn-outline-secondary">Open</Link>
                                            {['draft', 'rejected'].includes(r.status) && (
                                                <button type="button" className="btn btn-sm btn-outline-danger ms-1" onClick={async () => {
                                                    if (!confirm('Delete this paper?')) return;
                                                    try {
                                                        await planSend(`/planning/documents/${r.document_id}`, 'DELETE', user!.id);
                                                        load();
                                                    } catch (e: any) { showToast.error(e.message); }
                                                }}>Delete</button>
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
