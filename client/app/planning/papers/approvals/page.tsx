'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PlanningShell } from '@/components/planning/PlanningShell';
import { STATUS_STYLE, planGet, planSend } from '@/components/planning/api';
import { PublishFileModal } from '@/components/planning/PublishFileModal';
import { showToast } from '@/utils/toastHelper';

export default function PaperApprovalsPage() {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [reason, setReason] = useState('');
    const [active, setActive] = useState<any>(null);
    const [publishTarget, setPublishTarget] = useState<any>(null);
    const [publishing, setPublishing] = useState(false);
    const [meta, setMeta] = useState<any>({ classes: [], sections: [] });
    const [q, setQ] = useState('');

    const load = async () => {
        if (!user?.id) return;
        const all = await planGet<any[]>('/planning/documents', user.id);
        setRows(all.filter(d => ['submitted', 'in_review', 'approved', 'published'].includes(d.status)));
    };

    useEffect(() => {
        load().catch(e => showToast.error(e.message));
        if (!user?.id) return;
        planGet<any>('/planning/meta', user.id).then(setMeta).catch(() => {});
    }, [user?.id]);

    const visible = useMemo(() => {
        const term = q.trim().toLowerCase();
        if (!term) return rows;
        return rows.filter(r => [r.title, r.class_name, r.created_by_name, r.step_label]
            .filter(Boolean).some((v: string) => String(v).toLowerCase().includes(term)));
    }, [rows, q]);

    const act = async (id: number, action: 'approve' | 'reject') => {
        if (!user?.id) return;
        try {
            if (action === 'reject') {
                if (!reason.trim()) { showToast.error('Write why it was rejected'); return; }
                await planSend(`/planning/documents/${id}/reject`, 'POST', user.id, { reason });
                showToast.success('Rejected. Author has been notified.');
            } else {
                await planSend(`/planning/documents/${id}/approve`, 'POST', user.id, { comment: reason });
                showToast.success('Approved. Moved to the next reviewer.');
            }
            setReason('');
            setActive(null);
            load();
        } catch (e: any) {
            showToast.error(e.message);
        }
    };

    return (
        <PlanningShell search={q} onSearch={setQ} searchPlaceholder="Search pending papers…">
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
                        {visible.length === 0 && <tr><td colSpan={6} className="text-center text-muted py-4">Nothing in the approval queue.</td></tr>}
                        {visible.map(r => {
                            const st = STATUS_STYLE[r.status] || STATUS_STYLE.draft;
                            return (
                                <tr key={r.document_id}>
                                    <td className="fw-semibold">
                                        {r.title}
                                        {(r.share_with_students || r.share_with_staff) && (
                                            <span className="pln-chip ms-2" style={{ background: '#ecfeff', color: '#0e7490' }}>
                                                {r.share_with_students && r.share_with_staff
                                                    ? 'Students + staff'
                                                    : r.share_with_staff ? 'Staff' : 'Students'}
                                            </span>
                                        )}
                                    </td>
                                    <td>{[r.class_name, r.section_name].filter(Boolean).join(' / ') || '-'}</td>
                                    <td>{r.step_label || '-'}</td>
                                    <td><span className="pln-chip" style={{ background: st.bg, color: st.color }}>{st.label}</span></td>
                                    <td className="small">{r.created_by_name}</td>
                                    <td className="text-end text-nowrap">
                                        <Link href={`/planning/papers/${r.document_id}`} className="pln-icon-btn ghost me-1" title="Review"><i className="bi bi-eye" /></Link>
                                        {r.status !== 'approved' && r.status !== 'published' && (
                                            <button type="button" className="btn btn-sm pln-btn-teal me-1" onClick={() => act(r.document_id, 'approve')}>Approve</button>
                                        )}
                                        {r.status === 'approved' && (
                                            <button type="button" className="btn btn-sm pln-btn-teal me-1" onClick={() => setPublishTarget(r)}>Publish</button>
                                        )}
                                        <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => setActive(r)}>
                                            {r.status === 'published' ? 'Send back' : 'Reject'}
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {active && (
                <div className="pln-card mt-3">
                    <div className="fw-bold mb-2">Reject "{active.title}"</div>
                    <textarea className="form-control mb-2" rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="Tell the author what to change" />
                    <button type="button" className="btn btn-sm btn-danger me-2" onClick={() => act(active.document_id, 'reject')}>Send rejection</button>
                    <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setActive(null)}>Cancel</button>
                </div>
            )}
            <PublishFileModal
                open={!!publishTarget}
                file={publishTarget}
                classes={meta.classes || []}
                sections={meta.sections || []}
                busy={publishing}
                onClose={() => !publishing && setPublishTarget(null)}
                onConfirm={async (payload) => {
                    if (!user?.id || !publishTarget) return;
                    setPublishing(true);
                    try {
                        await planSend(`/planning/documents/${publishTarget.document_id}/publish`, 'POST', user.id, payload);
                        const shared = payload.share_with_students || payload.share_with_staff;
                        showToast.success(
                            shared
                                ? (payload.visible_when === 'scheduled'
                                    ? 'Published. Recipients will see it at the scheduled time.'
                                    : 'Published. Recipients have been notified.')
                                : 'Published. Ready to print.'
                        );
                        setPublishTarget(null);
                        load();
                    } catch (e: any) {
                        showToast.error(e.message);
                    } finally {
                        setPublishing(false);
                    }
                }}
            />
        </PlanningShell>
    );
}
