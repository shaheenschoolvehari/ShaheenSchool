'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { planGet } from './api';

export type SharePayload = {
    share_with_students: boolean;
    share_with_staff: boolean;
    share_scope?: 'all' | 'class' | 'section';
    share_class_id?: number | string;
    share_section_id?: number | string;
    staff_scope?: 'all' | 'custom';
    staff_employee_ids?: number[];
    visible_when?: 'now' | 'scheduled';
    student_visible_at?: string;
};

type StaffRow = {
    employee_id: number;
    full_name: string;
    designation?: string;
    department_name?: string;
};

export function PublishFileModal({
    open,
    file,
    classes: classesProp = [],
    sections: sectionsProp = [],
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
    const { user } = useAuth();
    const defaultScope = file?.section_id ? 'section' : file?.class_id ? 'class' : 'all';
    const [shareStudents, setShareStudents] = useState(false);
    const [shareStaff, setShareStaff] = useState(false);
    const [scope, setScope] = useState<'all' | 'class' | 'section'>(defaultScope);
    const [classId, setClassId] = useState(String(file?.class_id || ''));
    const [sectionId, setSectionId] = useState(String(file?.section_id || ''));
    const [staffScope, setStaffScope] = useState<'all' | 'custom'>('all');
    const [staffIds, setStaffIds] = useState<number[]>([]);
    const [staffQ, setStaffQ] = useState('');
    const [when, setWhen] = useState<'now' | 'scheduled'>('now');
    const [at, setAt] = useState('');
    const [classes, setClasses] = useState(classesProp);
    const [sections, setSections] = useState(sectionsProp);
    const [staff, setStaff] = useState<StaffRow[]>([]);
    const [loadingOpts, setLoadingOpts] = useState(false);

    useEffect(() => {
        if (!open) return;
        setShareStudents(false);
        setShareStaff(false);
        setScope(file?.section_id ? 'section' : file?.class_id ? 'class' : 'all');
        setClassId(String(file?.class_id || ''));
        setSectionId(String(file?.section_id || ''));
        setStaffScope('all');
        setStaffIds([]);
        setStaffQ('');
        setWhen('now');
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        setAt(d.toISOString().slice(0, 16));
    }, [open, file?.class_id, file?.section_id, file?.document_id]);

    useEffect(() => {
        if (!open || !user?.id) return;
        let alive = true;
        setLoadingOpts(true);
        planGet<any>('/planning/share-options', user.id)
            .then((d) => {
                if (!alive) return;
                const cls = (d.classes || []).map((c: any) => ({
                    class_id: c.class_id || c.id,
                    class_name: c.class_name || c.name,
                })).filter((c: any) => c.class_id && c.class_name);
                const secs = (d.sections || []).map((s: any) => ({
                    section_id: s.section_id || s.id,
                    section_name: s.section_name || s.name,
                    class_id: s.class_id,
                })).filter((s: any) => s.section_id);
                setClasses(cls.length ? cls : classesProp);
                setSections(secs.length ? secs : sectionsProp);
                setStaff(d.staff || []);
            })
            .catch(() => {
                if (alive) {
                    setClasses(classesProp);
                    setSections(sectionsProp);
                }
            })
            .finally(() => { if (alive) setLoadingOpts(false); });
        return () => { alive = false; };
    }, [open, user?.id]);

    const classSections = useMemo(
        () => (sections || []).filter(s => !classId || String(s.class_id) === String(classId)),
        [sections, classId]
    );

    const filteredStaff = useMemo(() => {
        const term = staffQ.trim().toLowerCase();
        if (!term) return staff;
        return staff.filter(s => [s.full_name, s.designation, s.department_name]
            .filter(Boolean).some(v => String(v).toLowerCase().includes(term)));
    }, [staff, staffQ]);

    const selectedStaff = useMemo(
        () => staff.filter(s => staffIds.includes(Number(s.employee_id))),
        [staff, staffIds]
    );

    if (!open || !file) return null;

    const sharing = shareStudents || shareStaff;
    const canSubmit = !sharing
        || (
            (!shareStudents || scope === 'all' || (scope === 'class' && !!classId) || (scope === 'section' && !!classId && !!sectionId))
            && (!shareStaff || staffScope === 'all' || staffIds.length > 0)
            && (when !== 'scheduled' || !!at)
        );

    const toggleStaff = (id: number) => {
        setStaffIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
    };

    const submit = () => {
        if (!sharing) {
            onConfirm({ share_with_students: false, share_with_staff: false });
            return;
        }
        if (!canSubmit) return;
        onConfirm({
            share_with_students: shareStudents,
            share_with_staff: shareStaff,
            share_scope: shareStudents ? scope : undefined,
            share_class_id: shareStudents && scope !== 'all' ? classId : undefined,
            share_section_id: shareStudents && scope === 'section' ? sectionId : undefined,
            staff_scope: shareStaff ? staffScope : undefined,
            staff_employee_ids: shareStaff && staffScope === 'custom' ? staffIds : undefined,
            visible_when: when,
            student_visible_at: when === 'scheduled' ? new Date(at).toISOString() : undefined,
        });
    };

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

                <p className="small text-muted mb-3">Publish for print, then choose who should also receive it on their portal. Students and staff can both be selected.</p>

                <div className="pln-pub-choice">
                    <button type="button" className={`pln-pub-opt ${shareStudents ? 'on' : ''}`} onClick={() => setShareStudents(v => !v)}>
                        <i className="bi bi-mortarboard" />
                        <span>
                            <strong>Share with students</strong>
                            <em>Class, section, or all students. Shows on the student Documents tab.</em>
                        </span>
                    </button>
                    <button type="button" className={`pln-pub-opt ${shareStaff ? 'on' : ''}`} onClick={() => setShareStaff(v => !v)}>
                        <i className="bi bi-person-badge" />
                        <span>
                            <strong>Share with staff</strong>
                            <em>All staff, or pick specific people. Shows on their profile Documents tab.</em>
                        </span>
                    </button>
                </div>

                {shareStudents && (
                    <>
                        <div className="fw-bold small mt-3 mb-2" style={{ color: '#233D4D' }}>Which students?</div>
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
                                        <option value="">{loadingOpts ? 'Loading classes…' : 'Select class'}</option>
                                        {classes.map(c => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                                    </select>
                                </div>
                                {scope === 'section' && (
                                    <div className="col-sm-6">
                                        <label className="form-label small fw-bold mb-1">Section</label>
                                        <select className="form-select form-select-sm" value={sectionId} onChange={e => setSectionId(e.target.value)} disabled={!classId}>
                                            <option value="">{!classId ? 'Select class first' : 'Select section'}</option>
                                            {classSections.map(s => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                                        </select>
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                )}

                {shareStaff && (
                    <>
                        <div className="fw-bold small mt-3 mb-2" style={{ color: '#233D4D' }}>Which staff?</div>
                        <div className="d-flex flex-wrap gap-2 mb-2">
                            <button type="button" className={`pln-pub-pill ${staffScope === 'all' ? 'on' : ''}`} onClick={() => setStaffScope('all')}>All staff</button>
                            <button type="button" className={`pln-pub-pill ${staffScope === 'custom' ? 'on' : ''}`} onClick={() => setStaffScope('custom')}>Selected people</button>
                        </div>
                        {staffScope === 'custom' && (
                            <div className="pln-staff-pick">
                                <input
                                    className="form-control form-control-sm mb-2"
                                    placeholder="Search staff by name, designation…"
                                    value={staffQ}
                                    onChange={e => setStaffQ(e.target.value)}
                                />
                                {selectedStaff.length > 0 && (
                                    <div className="d-flex flex-wrap gap-1 mb-2">
                                        {selectedStaff.map(s => (
                                            <button key={s.employee_id} type="button" className="pln-pub-chip" onClick={() => toggleStaff(s.employee_id)}>
                                                {s.full_name} <i className="bi bi-x" />
                                            </button>
                                        ))}
                                    </div>
                                )}
                                <div className="pln-staff-list">
                                    {loadingOpts && <div className="small text-muted p-2">Loading staff…</div>}
                                    {!loadingOpts && filteredStaff.length === 0 && <div className="small text-muted p-2">No matching staff.</div>}
                                    {filteredStaff.map(s => {
                                        const on = staffIds.includes(Number(s.employee_id));
                                        return (
                                            <label key={s.employee_id} className={`pln-staff-row ${on ? 'on' : ''}`}>
                                                <input type="checkbox" checked={on} onChange={() => toggleStaff(Number(s.employee_id))} />
                                                <span>
                                                    <strong>{s.full_name}</strong>
                                                    <em>{[s.designation, s.department_name].filter(Boolean).join(' · ')}</em>
                                                </span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </>
                )}

                {sharing && (
                    <>
                        <div className="fw-bold small mt-3 mb-2" style={{ color: '#233D4D' }}>When should it appear?</div>
                        <div className="d-flex flex-wrap gap-2 mb-2">
                            <button type="button" className={`pln-pub-pill ${when === 'now' ? 'on' : ''}`} onClick={() => setWhen('now')}>Show immediately</button>
                            <button type="button" className={`pln-pub-pill ${when === 'scheduled' ? 'on' : ''}`} onClick={() => setWhen('scheduled')}>Schedule for later</button>
                        </div>
                        {when === 'scheduled' ? (
                            <div className="mb-1">
                                <label className="form-label small fw-bold mb-1">Visible from</label>
                                <input type="datetime-local" className="form-control form-control-sm" value={at} onChange={e => setAt(e.target.value)} />
                                <div className="form-text">App and system notifications go out at this time.</div>
                            </div>
                        ) : (
                            <div className="small text-muted">Recipients get an in-app alert and a system notification as soon as you publish.</div>
                        )}
                    </>
                )}

                {!sharing && (
                    <div className="small text-muted mt-3">No portal share selected. The file will stay on Print File for staff use only.</div>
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
