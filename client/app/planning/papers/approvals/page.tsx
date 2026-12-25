'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PlanningShell } from '@/components/planning/PlanningShell';
import { STATUS_STYLE, planGet, planSend } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

export default function PaperApprovalsPage() {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [reason, setReason] = useState('');
    const [active, setActive] = useState<any>(null);

    const load = async () => {
        if (!user?.id) return;
        const all = await planGet<any[]>('/planning/documents', user.id);
        setRows(all.filter(d => ['submitted', 'in_review', 'approved'].includes(d.status)));
    };

    useEffect(() => { load().catch(e => showToast.error(e.message)); }, [user?.id]);

    const act = async (id: number, action: 'approve' | 'reject' | 'publish') => {
        if (!user?.id) return;
        try {
            if (action === 'reject') {
                if (!reason.trim()) { showToast.error('Write why it was rejected'); return; }
                await planSend(`/planning/documents/${id}/reject`, 'POST', user.id, { reason });
                showToast.success('Rejected — author has been notified');
            } else if (action === 'publish') {
                await planSend(`/planning/documents/${id}/publish`, 'POST', user.id, {});
                showToast.success('Published — ready to print');
            } else {
                await planSend(`/planning/documents/${id}/approve`, 'POST', user.id, { comment: reason });
                showToast.success('Approved — moved to the next reviewer');
            }
            setReason('');
            setActive(null);
            load();
        } catch (e: any) {
            showToast.error(e.message);
        }
    };

    return (
        <PlanningShell title="Paper approvals" subtitle="Chain: Coordinator → Vice Principal → Principal → Admin. Rejected papers notify the sender to make changes.">
            <div className="pln-card p-0 overflow-auto">
                <table className="table mb-0 align-middle">
                    <thead style={{ background: '#f8fafc' }}>
                        <tr>
                            <th>Title</th>
                            <th>Class</th>
                            <th>Waiting on</th>
                            <th>Status</th>
                            <th>Author</th>
                            <th />
                        </tr>
                    </thead>
                    <tbody>
                        {rows.length === 0 && <tr><td colSpan={6} className="text-center text-muted py-4">Nothing in the approval queue.</td></tr>}
                        {rows.map(r => {
                            const st = STATUS_STYLE[r.status] || STATUS_STYLE.draft;
                            return (
                                <tr key={r.document_id}>
                                    <td className="fw-semibold">{r.title}</td>
                                    <td>{[r.class_name, r.section_name].filter(Boolean).join(' — ') || '—'}</td>
                                    <td>{r.step_label || '—'}</td>
                                    <td><span className="pln-chip" style={{ background: st.bg, color: st.color }}>{st.label}</span></td>
                                    <td className="small">{r.created_by_name}</td>
                                    <td className="text-end">
                                        <Link href={`/planning/papers/${r.document_id}`} className="btn btn-sm btn-outline-secondary me-1">Review</Link>
                                        {r.status !== 'approved' && (
                                            <button type="button" className="btn btn-sm pln-btn-teal me-1" onClick={() => act(r.document_id, 'approve')}>Approve</button>
                                        )}
                                        {r.status === 'approved' && (
                                            <button type="button" className="btn btn-sm pln-btn-teal me-1" onClick={() => act(r.document_id, 'publish')}>Publish</button>
                                        )}
                                        <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => setActive(r)}>Reject</button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {active && (
                <div className="pln-card mt-3">
                    <div className="fw-bold mb-2">Reject “{active.title}”</div>
                    <textarea className="form-control mb-2" rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="Tell the author what to change" />
                    <button type="button" className="btn btn-sm btn-danger me-2" onClick={() => act(active.document_id, 'reject')}>Send rejection</button>
                    <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setActive(null)}>Cancel</button>
                </div>
            )}
        </PlanningShell>
    );
}
