'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { IconBtn, PlanningShell } from '@/components/planning/PlanningShell';
import { exportHtmlAsWord, planGet, planSend } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

const CAT_LABEL: Record<string, string> = {
    test: 'Test paper',
    exam: 'Examination',
    worksheet: 'Worksheet',
    notice: 'Notification',
    circular: 'Circular',
};

function canLeadTemplates(user: { role_name?: string } | null) {
    if (!user) return false;
    const n = String(user.role_name || '').toLowerCase();
    return n.includes('admin') || n.includes('principal') || n.includes('vice') || n.includes('coordinator');
}

function guessCategory(name: string) {
    const n = name.toLowerCase();
    if (n.includes('exam') || n.includes('mid') || n.includes('final')) return 'exam';
    if (n.includes('work')) return 'worksheet';
    if (n.includes('notice') || n.includes('notif') || n.includes('parent')) return 'notice';
    if (n.includes('circular') || n.includes('staff')) return 'circular';
    return 'test';
}

export default function TemplatesPage() {
    const { user } = useAuth();
    const router = useRouter();
    const fileRef = useRef<HTMLInputElement>(null);
    const [rows, setRows] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [q, setQ] = useState('');
    const [cat, setCat] = useState('');
    const [saving, setSaving] = useState(false);
    const [draft, setDraft] = useState<{ name: string; category: string; content_html: string } | null>(null);
    const [pendingDelete, setPendingDelete] = useState<any | null>(null);
    const canManage = canLeadTemplates(user);

    const load = async () => {
        if (!user?.id) return;
        setLoading(true);
        try {
            setRows(await planGet<any[]>('/planning/templates', user.id));
        } catch (e: any) {
            showToast.error(e.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, [user?.id]);

    const visible = useMemo(() => {
        const term = q.trim().toLowerCase();
        return rows.filter(t => {
            if (cat && t.category !== cat) return false;
            if (!term) return true;
            return [t.name, t.category, t.description].filter(Boolean).some((v: string) => String(v).toLowerCase().includes(term));
        });
    }, [rows, q, cat]);

    const importWord = async (file: File) => {
        try {
            const mammothMod: any = await import('mammoth');
            const mammoth = mammothMod.default || mammothMod;
            const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
            const name = file.name.replace(/\.(docx?|DOCX?)$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported template';
            setDraft({
                name,
                category: guessCategory(name),
                content_html: result.value || '<p></p>',
            });
        } catch {
            showToast.error('Could not read this file. Save it as .docx and try again.');
        }
    };

    const saveImported = async () => {
        if (!user?.id || !draft?.name.trim()) return;
        setSaving(true);
        try {
            await planSend('/planning/templates', 'POST', user.id, {
                name: draft.name.trim(),
                category: draft.category,
                content_html: draft.content_html,
            });
            setDraft(null);
            showToast.success('Template saved');
            await load();
        } catch (e: any) {
            showToast.error(e.message);
        } finally {
            setSaving(false);
        }
    };

    const exportWord = (t: any, ext: 'doc' | 'docx') => {
        exportHtmlAsWord(t.content_html || '<p></p>', t.name, ext);
    };

    const remove = async () => {
        if (!user?.id || !pendingDelete) return;
        try {
            await planSend(`/planning/templates/${pendingDelete.template_id}`, 'DELETE', user.id);
            setPendingDelete(null);
            showToast.success('Template deleted');
            await load();
        } catch (e: any) {
            showToast.error(e.message);
        }
    };

    return (
        <PlanningShell
            search={q}
            onSearch={setQ}
            searchPlaceholder="Search templates…"
            filters={
                <select className="form-select form-select-sm" style={{ width: 160 }} value={cat} onChange={e => setCat(e.target.value)}>
                    <option value="">All types</option>
                    {Object.entries(CAT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
            }
            actions={
                canManage ? (
                    <>
                        <input
                            ref={fileRef}
                            type="file"
                            hidden
                            accept=".doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                            onChange={e => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) importWord(file);
                            }}
                        />
                        <button type="button" className="btn btn-sm pln-btn-teal" onClick={() => fileRef.current?.click()}>
                            <i className="bi bi-upload me-1" /> Import Word
                        </button>
                    </>
                ) : null
            }
        >
            {loading ? (
                <div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>
            ) : (
                <div className="pln-tpl-grid">
                    {visible.length === 0 && (
                        <div className="pln-card text-muted">
                            No templates match.
                            {canManage && ' Import a .doc or .docx file to add one.'}
                        </div>
                    )}
                    {visible.map(t => (
                        <article key={t.template_id} className="pln-card pln-tpl-card">
                            <div className="d-flex justify-content-between align-items-start mb-2 gap-2">
                                <div className="min-w-0">
                                    <div className="fw-bold text-truncate" style={{ color: '#215E61' }}>{t.name}</div>
                                    <div className="small text-muted">{CAT_LABEL[t.category] || t.category}</div>
                                </div>
                                {t.is_default && <span className="pln-chip" style={{ background: '#ecfeff', color: '#0e7490' }}>Default</span>}
                            </div>
                            <div className="pln-tpl-preview mb-3" dangerouslySetInnerHTML={{ __html: t.content_html || '' }} />
                            <div className="pln-tpl-actions">
                                <button type="button" className="btn btn-sm pln-btn-teal" onClick={() => router.push(`/planning/papers/new?template=${t.template_id}`)}>
                                    Use
                                </button>
                                <div className="pln-tpl-actions-end">
                                    <IconBtn icon="bi-file-earmark-word" title="Export DOC" onClick={() => exportWord(t, 'doc')} />
                                    <IconBtn icon="bi-file-earmark-richtext" title="Export DOCX" onClick={() => exportWord(t, 'docx')} />
                                    {canManage && (
                                        <IconBtn icon="bi-trash" title="Delete template" tone="danger" onClick={() => setPendingDelete(t)} />
                                    )}
                                </div>
                            </div>
                        </article>
                    ))}
                </div>
            )}

            {draft && (
                <div className="pln-modal-back" onClick={() => !saving && setDraft(null)}>
                    <div className="pln-modal" onClick={e => e.stopPropagation()}>
                        <div className="fw-bold mb-1" style={{ color: '#215E61' }}>Save Word file as template</div>
                        <p className="small text-muted mb-3">Name this layout so staff can reuse it for new papers.</p>
                        <label className="pln-doc-field">
                            <span>Template name</span>
                            <input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
                        </label>
                        <label className="pln-doc-field">
                            <span>Type</span>
                            <select value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}>
                                {Object.entries(CAT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                        </label>
                        <div className="d-flex justify-content-end gap-2 mt-2">
                            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={saving} onClick={() => setDraft(null)}>Cancel</button>
                            <button type="button" className="btn btn-sm pln-btn-teal" disabled={saving || !draft.name.trim()} onClick={saveImported}>
                                {saving ? 'Saving...' : 'Save template'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {pendingDelete && (
                <div className="pln-modal-back" onClick={() => setPendingDelete(null)}>
                    <div className="pln-modal" onClick={e => e.stopPropagation()}>
                        <div className="fw-bold mb-1" style={{ color: '#991b1b' }}>Delete template</div>
                        <p className="small text-muted mb-3">
                            Delete <strong>{pendingDelete.name}</strong>? Papers that used it will stay, but this layout cannot be recovered.
                        </p>
                        <div className="d-flex justify-content-end gap-2">
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setPendingDelete(null)}>Cancel</button>
                            <button type="button" className="btn btn-sm btn-danger" onClick={remove}>Delete</button>
                        </div>
                    </div>
                </div>
            )}
        </PlanningShell>
    );
}
