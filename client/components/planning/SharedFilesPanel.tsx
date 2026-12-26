'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { planGet } from './api';
import { Panel } from '@/components/dashboards/shared';

export function SharedFilesPanel({
    variant = 'panel',
    employeeId,
    studentId,
    path = 'my-files',
    hideIfEmpty = false,
}: {
    variant?: 'panel' | 'page';
    employeeId?: number | string | null;
    studentId?: number | string | null;
    path?: 'my-files' | 'student-files';
    hideIfEmpty?: boolean;
}) {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [active, setActive] = useState<any>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!user?.id) return;
        let alive = true;
        setLoading(true);
        planGet<any[]>(`/planning/${path}`, user.id, {
            employee_id: employeeId || undefined,
            student_id: studentId || undefined,
        })
            .then(d => { if (alive) setRows(Array.isArray(d) ? d : []); })
            .catch(() => { if (alive) setRows([]); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [user?.id, employeeId, studentId, path]);

    const openFile = async (doc: any) => {
        if (!user?.id) return;
        try {
            const full = await planGet<any>(`/planning/${path}/${doc.document_id}`, user.id, {
                employee_id: employeeId || undefined,
                student_id: studentId || undefined,
            });
            setActive(full);
        } catch {
            setActive(doc);
        }
    };

    if (hideIfEmpty && (loading || rows.length === 0)) return null;

    const grid = (
        <>
            {loading ? (
                <div className="text-center py-4 text-muted">
                    <span className="spinner-border spinner-border-sm me-2" />Loading files…
                </div>
            ) : rows.length === 0 ? (
                <div className="text-center py-4 text-muted">
                    <i className="bi bi-journal-richtext" style={{ fontSize: 28, display: 'block', marginBottom: 8, color: '#94a3b8' }} />
                    <div>No files have been shared with you yet.</div>
                </div>
            ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12, padding: variant === 'panel' ? 16 : 0 }}>
                    {rows.map(doc => (
                        <button
                            key={doc.document_id}
                            type="button"
                            onClick={() => openFile(doc)}
                            style={{
                                textAlign: 'left', border: '1px solid #e6ecec', background: '#fff',
                                borderRadius: 14, padding: 14, cursor: 'pointer',
                            }}
                        >
                            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                                <div style={{
                                    width: 36, height: 36, borderRadius: 10, background: '#ecfeff', color: '#215E61',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                                }}>
                                    <i className="bi bi-file-earmark-text-fill" />
                                </div>
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ fontWeight: 800, color: '#233D4D', fontSize: 13 }} className="text-truncate">{doc.title}</div>
                                    <div style={{ fontSize: 11, color: '#64748b', textTransform: 'capitalize' }}>{doc.paper_type || 'file'}</div>
                                    <div style={{ fontSize: 11, color: '#94a3b8' }}>{[doc.class_name, doc.section_name].filter(Boolean).join(' · ')}</div>
                                </div>
                            </div>
                        </button>
                    ))}
                </div>
            )}

            {active && (
                <>
                    <div className="modal-backdrop fade show" style={{ zIndex: 1040 }} onClick={() => setActive(null)} />
                    <div className="modal fade show d-block" tabIndex={-1} style={{ zIndex: 1050 }}>
                        <div className="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable">
                            <div className="modal-content border-0 shadow-lg">
                                <div className="modal-header" style={{ background: '#215E61', color: '#fff' }}>
                                    <h5 className="modal-title">{active.title}</h5>
                                    <button className="btn-close btn-close-white" onClick={() => setActive(null)} />
                                </div>
                                <div className="modal-body bg-light">
                                    <div className="bg-white p-4 rounded-3" dangerouslySetInnerHTML={{ __html: active.content_html || '<p class="text-muted">Open this file to read it.</p>' }} />
                                </div>
                                <div className="modal-footer">
                                    <button type="button" className="btn btn-outline-secondary" onClick={() => setActive(null)}>Close</button>
                                    {active.content_html && (
                                        <button type="button" className="btn" style={{ background: '#215E61', color: '#fff' }} onClick={() => window.print()}>Print</button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </>
    );

    if (variant === 'page') return grid;
    return (
        <div style={{ marginBottom: 20 }}>
            <Panel title="Documents" icon="bi-folder2-open" noPad={rows.length > 0 && !loading}>
                {grid}
            </Panel>
        </div>
    );
}
