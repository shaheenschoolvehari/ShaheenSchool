'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { IconBtn, PlanningShell } from '@/components/planning/PlanningShell';
import { exportHtmlAsDoc, planGet } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

export default function PrintPapersPage() {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [active, setActive] = useState<any>(null);
    const [q, setQ] = useState('');

    useEffect(() => {
        if (!user?.id) return;
        planGet<any[]>('/planning/documents', user.id, { status: 'published' })
            .then(setRows)
            .catch(e => showToast.error(e.message));
    }, [user?.id]);

    const visible = useMemo(() => {
        const term = q.trim().toLowerCase();
        if (!term) return rows;
        return rows.filter(r => [r.title, r.class_name, r.subject_name]
            .filter(Boolean).some((v: string) => String(v).toLowerCase().includes(term)));
    }, [rows, q]);

    return (
        <PlanningShell search={q} onSearch={setQ} searchPlaceholder="Search published papers…">
            <div className="row g-3">
                <div className="col-lg-4 pln-no-print">
                    <div className="pln-card">
                        {visible.length === 0 && <div className="text-muted small">No published papers yet.</div>}
                        {visible.map(r => (
                            <button key={r.document_id} type="button" className={`btn w-100 text-start mb-2 ${active?.document_id === r.document_id ? 'pln-btn-teal' : 'btn-outline-secondary'}`}
                                onClick={async () => {
                                    try {
                                        const full = await planGet<any>(`/planning/documents/${r.document_id}`, user!.id);
                                        setActive(full);
                                    } catch (e: any) { showToast.error(e.message); }
                                }}>
                                <div className="fw-bold">{r.title}</div>
                                <div className="small opacity-75">{[r.class_name, r.subject_name].filter(Boolean).join('  |  ')}</div>
                            </button>
                        ))}
                    </div>
                </div>
                <div className="col-lg-8">
                    {active ? (
                        <>
                            <div className="d-flex justify-content-end gap-1 mb-2 pln-no-print">
                                <IconBtn icon="bi-printer" title="Print / PDF" tone="teal" onClick={() => window.print()} />
                                <IconBtn icon="bi-file-earmark-word" title="Export Word" tone="ghost" onClick={() => exportHtmlAsDoc(active.content_html || '', active.title)} />
                            </div>
                            <div className="pln-page-sheet pln-print-paper" dangerouslySetInnerHTML={{ __html: active.content_html || '' }} />
                        </>
                    ) : (
                        <div className="pln-card text-muted">Select a published paper to print.</div>
                    )}
                </div>
            </div>
        </PlanningShell>
    );
}
