'use client';

import { useEffect, useMemo, useState } from 'react';

type SharePayload = {
    share_with_students: boolean;
    share_scope?: 'all' | 'class' | 'section';
    share_class_id?: number | string;
    share_section_id?: number | string;
    visible_when?: 'now' | 'scheduled';
    student_visible_at?: string;
};

export function PublishFileModal({
    open,
    file,
    classes = [],
    sections = [],
    busy,
    onClose,
    onConfirm,
}: {
    open: boolean;
    file: any;
    classes?: { class_id: number; class_name: string }[];
    sections?: { section_id: number; section_name: string; class_id: number }[];
    busy?: boolean;
    onClose: () => void;
    onConfirm: (payload: SharePayload) => void;
}) {
    const defaultScope = file?.section_id ? 'section' : file?.class_id ? 'class' : 'all';
    const [share, setShare] = useState(false);
    const [scope, setScope] = useState<'all' | 'class' | 'section'>(defaultScope);
    const [classId, setClassId] = useState(String(file?.class_id || ''));
    const [sectionId, setSectionId] = useState(String(file?.section_id || ''));
    const [when, setWhen] = useState<'now' | 'scheduled'>('now');
    const [at, setAt] = useState('');

    useEffect(() => {
        if (!open) return;
        setShare(false);
        setScope(file?.section_id ? 'section' : file?.class_id ? 'class' : 'all');
        setClassId(String(file?.class_id || ''));
        setSectionId(String(file?.section_id || ''));
        setWhen('now');
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        setAt(d.toISOString().slice(0, 16));
    }, [open, file?.class_id, file?.section_id, file?.document_id]);

    const classSections = useMemo(
        () => (sections || []).filter(s => !classId || String(s.class_id) === String(classId)),
        [sections, classId]
    );

    if (!open || !file) return null;

    const submit = () => {
        if (!share) {
            onConfirm({ share_with_students: false });
            return;
        }
        if ((scope === 'class' || scope === 'section') && !classId) return;
        if (scope === 'section' && !sectionId) return;
        if (when === 'scheduled' && !at) return;
        onConfirm({
            share_with_students: true,
            share_scope: scope,
            share_class_id: scope === 'all' ? undefined : classId,
            share_section_id: scope === 'section' ? sectionId : undefined,
            visible_when: when,
            student_visible_at: when === 'scheduled' ? new Date(at).toISOString() : undefined,
        });
    };

    const canSubmit = !share
        || scope === 'all'
        || (scope === 'class' && !!classId)
        || (scope === 'section' && !!classId && !!sectionId);

    return (
        <div className="pln-modal-back" onClick={onClose} role="presentation">
            <div className="pln-modal pln-publish-modal" onClick={e => e.stopPropagation()} role="dialog" aria-labelledby="pln-pub-title">
                <div className="d-flex align-items-start justify-content-between gap-2 mb-2">
                    <div>
                        <div id="pln-pub-title" className="fw-bold" style={{ fontSize: 16, color: '#215E61' }}>Publish file</div>
                        <div className="small text-muted mt-1">
                            <strong style={{ color: '#233D4D' }}>{file.title}</strong>
                            {file.class_name || file.section_name ? (
                                <span> · {[file.class_name, file.section_name].filter(Boolean).join(' / ')}</span>
                            ) : null}
                        </div>
                    </div>
                    <button type="button" className="pln-icon-btn ghost" title="Close" onClick={onClose}><i className="bi bi-x-lg" /></button>
                </div>

                <p className="small text-muted mb-3">The file will be published for staff print. Choose whether students should also receive it on their portal.</p>

                <div className="pln-pub-choice">
                    <button type="button" className={`pln-pub-opt ${!share ? 'on' : ''}`} onClick={() => setShare(false)}>
                        <i className="bi bi-printer" />
                        <span>
                            <strong>Staff only</strong>
                            <em>Keep it for print. Students will not see this file.</em>
                        </span>
                    </button>
                    <button type="button" className={`pln-pub-opt ${share ? 'on' : ''}`} onClick={() => setShare(true)}>
                        <i className="bi bi-mortarboard" />
                        <span>
                            <strong>Share with students</strong>
                            <em>Show it on the student dashboard and send notifications.</em>
                        </span>
                    </button>
                </div>

                {share && (
                    <>
                        <div className="fw-bold small mt-3 mb-2" style={{ color: '#233D4D' }}>Who should receive it?</div>
                        <div className="d-flex flex-wrap gap-2 mb-2">
                            {([
                                ['all', 'All students'],
                                ['class', 'One class'],
                                ['section', 'One class section'],
                            ] as const).map(([k, label]) => (
                                <button key={k} type="button" className={`pln-pub-pill ${scope === k ? 'on' : ''}`} onClick={() => setScope(k)}>
                                    {label}
                                </button>
                            ))}
                        </div>
                        {scope !== 'all' && (
                            <div className="row g-2 mb-2">
                                <div className="col-sm-6">
                                    <label className="form-label small fw-bold mb-1">Class</label>
                                    <select className="form-select form-select-sm" value={classId} onChange={e => { setClassId(e.target.value); setSectionId(''); }}>
                                        <option value="">Select class</option>
                                        {classes.map(c => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                                    </select>
                                </div>
                                {scope === 'section' && (
                                    <div className="col-sm-6">
                                        <label className="form-label small fw-bold mb-1">Section</label>
                                        <select className="form-select form-select-sm" value={sectionId} onChange={e => setSectionId(e.target.value)} disabled={!classId}>
                                            <option value="">Select section</option>
                                            {classSections.map(s => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                                        </select>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="fw-bold small mt-3 mb-2" style={{ color: '#233D4D' }}>When should students see it?</div>
                        <div className="d-flex flex-wrap gap-2 mb-2">
                            <button type="button" className={`pln-pub-pill ${when === 'now' ? 'on' : ''}`} onClick={() => setWhen('now')}>Show immediately</button>
                            <button type="button" className={`pln-pub-pill ${when === 'scheduled' ? 'on' : ''}`} onClick={() => setWhen('scheduled')}>Schedule for later</button>
                        </div>
                        {when === 'scheduled' && (
                            <div className="mb-1">
                                <label className="form-label small fw-bold mb-1">Visible from</label>
                                <input type="datetime-local" className="form-control form-control-sm" value={at} onChange={e => setAt(e.target.value)} />
                                <div className="form-text">Students get an in-app alert and a system notification at this time.</div>
                            </div>
                        )}
                        {when === 'now' && (
                            <div className="small text-muted">Students will be notified in the app and on their device as soon as you publish.</div>
                        )}
                    </>
                )}

                <div className="d-flex justify-content-end gap-2 mt-4">
                    <button type="button" className="btn btn-sm btn-outline-secondary" onClick={onClose} disabled={busy}>Cancel</button>
                    <button type="button" className="btn btn-sm pln-btn-teal" onClick={submit} disabled={busy || !canSubmit}>
                        {busy ? 'Publishing…' : 'Publish'}
                    </button>
                </div>
            </div>
        </div>
    );
}
