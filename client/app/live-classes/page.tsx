'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import PermissionGuard from '@/components/PermissionGuard';
import { IconBtn, PlanningShell } from '@/components/planning/PlanningShell';
import {
    LIVE_STATUS, copyText, fmtWhen, liveGet, liveSend, type LiveSession,
} from '@/components/live/api';
import { showToast } from '@/utils/toastHelper';

type Stats = { total: number; live_now: number; scheduled: number; ended: number; strength: number; attended: number };
type Meta = {
    classes: { class_id: number; class_name: string }[];
    teachers: { employee_id: number; full_name: string }[];
    lead: boolean;
};

function EndModal({
    row, onClose, onSaved, userId,
}: { row: LiveSession; onClose: () => void; onSaved: () => void; userId: number }) {
    const [remarks, setRemarks] = useState(row.closing_remarks || '');
    const [syllabus, setSyllabus] = useState(row.syllabus_covered || '');
    const [strength, setStrength] = useState(String(row.class_strength ?? ''));
    const [attended, setAttended] = useState(String(row.attended_count ?? ''));
    const [saving, setSaving] = useState(false);

    const save = async () => {
        if (!remarks.trim()) { showToast.error('Add closing remarks'); return; }
        if (attended === '') { showToast.error('Enter students who attended'); return; }
        setSaving(true);
        try {
            await liveSend(`/live-classes/${row.session_id}/end`, 'POST', userId, {
                closing_remarks: remarks,
                syllabus_covered: syllabus,
                class_strength: strength === '' ? undefined : Number(strength),
                attended_count: Number(attended),
            });
            showToast.success('Class closed');
            onSaved();
            onClose();
        } catch (e: any) {
            showToast.error(e.message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="lc-modal-bg" onClick={onClose}>
            <div className="lc-modal" onClick={e => e.stopPropagation()}>
                <div className="lc-modal-h">
                    <h3>End class · {row.title}</h3>
                    <button className="lc-copy" onClick={onClose}><i className="bi bi-x-lg" /></button>
                </div>
                <div className="lc-modal-b">
                    <div className="lc-field">
                        <label>Closing remarks *</label>
                        <textarea className="lc-area" value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="What was covered, homework, next class…" />
                    </div>
                    <div className="lc-field">
                        <label>Syllabus covered</label>
                        <textarea className="lc-area" value={syllabus} onChange={e => setSyllabus(e.target.value)} placeholder="Chapter / topics completed" />
                    </div>
                    <div className="lc-grid-2">
                        <div className="lc-field">
                            <label>Class strength</label>
                            <input className="lc-input" type="number" min={0} value={strength} onChange={e => setStrength(e.target.value)} />
                        </div>
                        <div className="lc-field">
                            <label>Students attended *</label>
                            <input className="lc-input" type="number" min={0} value={attended} onChange={e => setAttended(e.target.value)} />
                        </div>
                    </div>
                    <div className="d-flex justify-content-end gap-2">
                        <button className="lc-btn ghost" type="button" onClick={onClose}>Cancel</button>
                        <button className="lc-btn orange" type="button" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'End class'}</button>
                    </div>
                </div>
            </div>
        </div>
    );
}

function ListInner() {
    const { user, hasPermission } = useAuth();
    const [rows, setRows] = useState<LiveSession[]>([]);
    const [stats, setStats] = useState<Stats | null>(null);
    const [meta, setMeta] = useState<Meta | null>(null);
    const [loading, setLoading] = useState(true);
    const [q, setQ] = useState('');
    const [status, setStatus] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [classId, setClassId] = useState('');
    const [teacherId, setTeacherId] = useState('');
    const [ending, setEnding] = useState<LiveSession | null>(null);
    const [detail, setDetail] = useState<LiveSession | null>(null);

    const load = async () => {
        if (!user?.id) return;
        setLoading(true);
        try {
            const data = await liveGet<{ rows: LiveSession[]; stats: Stats; lead: boolean }>('/live-classes', user.id, {
                q, status, from, to, class_id: classId, teacher_id: teacherId,
            });
            setRows(data.rows || []);
            setStats(data.stats);
        } catch (e: any) {
            showToast.error(e.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!user?.id) return;
        liveGet<Meta>('/live-classes/meta', user.id).then(setMeta).catch(() => {});
    }, [user?.id]);

    useEffect(() => { load(); }, [user?.id, status, from, to, classId, teacherId]);

    const visible = useMemo(() => {
        const term = q.trim().toLowerCase();
        if (!term) return rows;
        return rows.filter(r =>
            [r.title, r.class_name, r.section_name, r.subject_name, r.teacher_name]
                .filter(Boolean).some(v => String(v).toLowerCase().includes(term))
        );
    }, [rows, q]);

    const start = async (id: number) => {
        try {
            await liveSend(`/live-classes/${id}/start`, 'POST', user!.id);
            showToast.success('Class is live. Students have been notified.');
            load();
        } catch (e: any) { showToast.error(e.message); }
    };
    const cancel = async (id: number) => {
        if (!confirm('Cancel this class?')) return;
        try {
            await liveSend(`/live-classes/${id}/cancel`, 'POST', user!.id);
            load();
        } catch (e: any) { showToast.error(e.message); }
    };

    return (
        <PlanningShell
            search={q}
            onSearch={setQ}
            searchPlaceholder="Search title, class, subject…"
            filters={
                <>
                    <select className="form-select form-select-sm" style={{ width: 140 }} value={status} onChange={e => setStatus(e.target.value)}>
                        <option value="">All status</option>
                        {Object.entries(LIVE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                    <select className="form-select form-select-sm" style={{ width: 140 }} value={classId} onChange={e => setClassId(e.target.value)}>
                        <option value="">All classes</option>
                        {(meta?.classes || []).map(c => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                    </select>
                    {meta?.lead && (
                        <select className="form-select form-select-sm" style={{ width: 170 }} value={teacherId} onChange={e => setTeacherId(e.target.value)}>
                            <option value="">All teachers</option>
                            {(meta.teachers || []).map(t => <option key={t.employee_id} value={t.employee_id}>{t.full_name}</option>)}
                        </select>
                    )}
                    <input type="date" className="form-control form-control-sm" style={{ width: 140 }} value={from} onChange={e => setFrom(e.target.value)} />
                    <input type="date" className="form-control form-control-sm" style={{ width: 140 }} value={to} onChange={e => setTo(e.target.value)} />
                </>
            }
            actions={
                <>
                    <IconBtn icon="bi-search" title="Apply search" onClick={load} />
                    {hasPermission('live.create') && (
                        <Link href="/live-classes/create" className="pln-icon-btn orange" title="Create live class"><i className="bi bi-plus-lg" /></Link>
                    )}
                </>
            }
        >
            {stats && (
                <div className="lc-stats">
                    <div className="lc-stat live"><div className="k">Live now</div><div className="v">{stats.live_now}</div></div>
                    <div className="lc-stat orange"><div className="k">Scheduled</div><div className="v">{stats.scheduled}</div></div>
                    <div className="lc-stat"><div className="k">Ended</div><div className="v">{stats.ended}</div></div>
                    <div className="lc-stat"><div className="k">Attendance</div><div className="v">{stats.attended}<span style={{ fontSize: 13, color: '#64748b', fontWeight: 600 }}> / {stats.strength}</span></div></div>
                </div>
            )}

            {loading ? (
                <div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>
            ) : (
                <div className="pln-card p-0 overflow-auto">
                    <table className="table table-hover mb-0 align-middle">
                        <thead style={{ background: '#f8fafc' }}>
                            <tr>
                                <th>Class</th>
                                <th>Subject</th>
                                <th>Teacher</th>
                                <th>When</th>
                                <th>Status</th>
                                <th>Platform</th>
                                <th>Link</th>
                                <th>Attendance</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {visible.length === 0 && (
                                <tr><td colSpan={9} className="text-center text-muted py-4">No live classes in this range.</td></tr>
                            )}
                            {visible.map(r => {
                                const st = LIVE_STATUS[r.status] || LIVE_STATUS.scheduled;
                                return (
                                    <tr key={r.session_id}>
                                        <td>
                                            <div className="fw-semibold">{r.class_name} {r.section_name}</div>
                                            <div className="text-muted" style={{ fontSize: 12 }}>{r.title}</div>
                                        </td>
                                        <td>{r.subject_name || '—'}</td>
                                        <td>{r.teacher_name || '—'}</td>
                                        <td style={{ whiteSpace: 'nowrap' }}>{fmtWhen(r.start_at)}</td>
                                        <td>
                                            <span className="pln-chip" style={{ background: st.bg, color: st.color }}>{st.label}</span>
                                        </td>
                                        <td>
                                            <span className="pln-chip" style={{
                                                background: r.provider === 'zoom' ? '#e8f1ff' : '#ecfeff',
                                                color: r.provider === 'zoom' ? '#2D8CFF' : '#215E61',
                                            }}>{r.provider === 'zoom' ? 'Zoom' : 'Meet'}</span>
                                        </td>
                                        <td>
                                            {r.meet_url || r.host_url ? (
                                                <div className="d-flex align-items-center gap-1">
                                                    <a href={r.host_url || r.meet_url || '#'} target="_blank" rel="noreferrer" className="lc-copy" title="Join as host"><i className="bi bi-box-arrow-up-right" /></a>
                                                    <button className="lc-copy" title="Copy student link" onClick={async () => {
                                                        await copyText(r.meet_url || r.host_url || '');
                                                        showToast.success('Link copied');
                                                    }}><i className="bi bi-clipboard" /></button>
                                                </div>
                                            ) : '—'}
                                        </td>
                                        <td>
                                            {r.status === 'ended'
                                                ? `${r.attended_count ?? 0} / ${r.class_strength ?? 0}`
                                                : r.class_strength ?? '—'}
                                        </td>
                                        <td className="text-end" style={{ whiteSpace: 'nowrap' }}>
                                            {r.status === 'scheduled' && (
                                                <IconBtn icon="bi-play-fill" title="Start now" tone="orange" onClick={() => start(r.session_id)} />
                                            )}
                                            {(r.status === 'live' || r.status === 'scheduled') && (
                                                <IconBtn icon="bi-stop-circle" title="End class" tone="teal" onClick={() => setEnding(r)} />
                                            )}
                                            {r.status === 'scheduled' && (
                                                <IconBtn icon="bi-x-lg" title="Cancel" tone="danger" onClick={() => cancel(r.session_id)} />
                                            )}
                                            {r.status === 'ended' && (
                                                <IconBtn icon="bi-journal-text" title="Closing report" onClick={() => setDetail(r)} />
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {ending && user?.id && (
                <EndModal row={ending} userId={user.id} onClose={() => setEnding(null)} onSaved={load} />
            )}
            {detail && (
                <div className="lc-modal-bg" onClick={() => setDetail(null)}>
                    <div className="lc-modal" onClick={e => e.stopPropagation()}>
                        <div className="lc-modal-h">
                            <h3>Closing report</h3>
                            <button className="lc-copy" onClick={() => setDetail(null)}><i className="bi bi-x-lg" /></button>
                        </div>
                        <div className="lc-modal-b">
                            <p className="fw-bold mb-1">{detail.title}</p>
                            <p className="text-muted" style={{ fontSize: 13 }}>{detail.class_name} {detail.section_name} · {fmtWhen(detail.start_at)}</p>
                            <p><strong>Strength:</strong> {detail.class_strength ?? 0} &nbsp; <strong>Attended:</strong> {detail.attended_count ?? 0}</p>
                            <p><strong>Syllabus:</strong><br />{detail.syllabus_covered || '—'}</p>
                            <p><strong>Closing remarks:</strong><br />{detail.closing_remarks || '—'}</p>
                        </div>
                    </div>
                </div>
            )}
        </PlanningShell>
    );
}

export default function LiveClassListPage() {
    return (
        <PermissionGuard module="live.classes">
            <ListInner />
        </PermissionGuard>
    );
}
