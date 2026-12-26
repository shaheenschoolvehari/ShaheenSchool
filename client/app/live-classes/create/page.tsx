'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import PermissionGuard from '@/components/PermissionGuard';
import { copyText, liveGet, liveSend, toLocalInput, type LiveSession } from '@/components/live/api';
import { showToast } from '@/utils/toastHelper';

type Meta = {
    classes: { class_id: number; class_name: string }[];
    sections: { section_id: number; section_name: string; class_id: number }[];
    subjects: { subject_id: number; subject_name: string; section_id: number; class_id: number }[];
    teachers: { employee_id: number; full_name: string; designation?: string }[];
    lead: boolean;
    settings: {
        calendar_api_enabled?: boolean;
        google_connected?: boolean;
        google_ready?: boolean;
        zoom_ready?: boolean;
        zoom_connected?: boolean;
    };
};

function CreateInner() {
    const { user } = useAuth();
    const [meta, setMeta] = useState<Meta | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [created, setCreated] = useState<LiveSession | null>(null);
    const [form, setForm] = useState({
        title: '',
        class_id: '',
        section_id: '',
        subject_id: '',
        teacher_employee_id: '',
        launch_mode: 'immediate' as 'immediate' | 'scheduled',
        start_at: toLocalInput(new Date(Date.now() + 60 * 60 * 1000)),
        duration_minutes: '40',
        provider: 'google' as 'google' | 'zoom',
    });

    useEffect(() => {
        if (!user?.id) return;
        liveGet<Meta>('/live-classes/meta', user.id)
            .then((data) => {
                setMeta(data);
                const g = !!(data.settings?.google_ready ?? (data.settings?.calendar_api_enabled && data.settings?.google_connected));
                const z = !!(data.settings?.zoom_ready ?? data.settings?.zoom_connected);
                if (!g && z) setForm(prev => ({ ...prev, provider: 'zoom' }));
            })
            .catch((e) => showToast.error(e.message))
            .finally(() => setLoading(false));
    }, [user?.id]);

    const sections = useMemo(
        () => (meta?.sections || []).filter(s => !form.class_id || String(s.class_id) === form.class_id),
        [meta, form.class_id]
    );
    const subjects = useMemo(
        () => (meta?.subjects || []).filter(s => !form.section_id || String(s.section_id) === form.section_id),
        [meta, form.section_id]
    );

    const googleReady = !!(meta?.settings?.google_ready ?? (meta?.settings?.calendar_api_enabled && meta?.settings?.google_connected));
    const zoomReady = !!(meta?.settings?.zoom_ready ?? meta?.settings?.zoom_connected);
    const ready = form.provider === 'zoom' ? zoomReady : googleReady;

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.id) return;
        if (!form.class_id || !form.section_id) {
            showToast.error('Select class and section');
            return;
        }
        if (!form.subject_id) {
            showToast.error('Select the subject for this live class');
            return;
        }
        setSaving(true);
        try {
            const row = await liveSend<LiveSession>('/live-classes', 'POST', user.id, {
                title: form.title,
                class_id: Number(form.class_id),
                section_id: Number(form.section_id),
                subject_id: Number(form.subject_id),
                teacher_employee_id: form.teacher_employee_id ? Number(form.teacher_employee_id) : undefined,
                launch_mode: form.launch_mode,
                start_at: form.launch_mode === 'scheduled' ? new Date(form.start_at).toISOString() : undefined,
                duration_minutes: Number(form.duration_minutes),
                provider: form.provider,
            });
            setCreated(row);
            showToast.success(row.status === 'live' ? 'Class launched' : 'Class scheduled');
        } catch (err: any) {
            showToast.error(err.message);
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return <div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>;
    }

    return (
        <div className="lc-form-page">
            <div className="lc-form-head">
                <div>
                    <h2>Create live class</h2>
                    <p>Launch Google Meet or Zoom for your assigned class, section and subject — now or on a schedule.</p>
                </div>
                <Link href="/live-classes" className="lc-btn ghost">Class list</Link>
            </div>

            {!googleReady && !zoomReady && (
                <div className="lc-banner">
                    <h4>No platform is connected</h4>
                    <p className="mb-2 lc-hint">Connect Google Meet or Zoom in Online Class Settings before launching.</p>
                    {meta?.lead ? (
                        <Link href="/live-classes/settings" className="lc-btn teal">Open settings</Link>
                    ) : (
                        <p className="mb-0 lc-hint">Ask a coordinator or admin to connect Google or Zoom in Online Class Settings.</p>
                    )}
                </div>
            )}

            {created && created.meet_url && (
                <div className="lc-banner">
                    <h4>{created.status === 'live' ? 'Class is live' : `${created.provider === 'zoom' ? 'Zoom' : 'Meet'} link ready`}</h4>
                    <div className="lc-linkbox">
                        <a href={created.meet_url} target="_blank" rel="noreferrer">{created.meet_url}</a>
                        <button type="button" className="lc-copy" title="Copy link" onClick={async () => {
                            await copyText(created.meet_url || '');
                            showToast.success('Link copied');
                        }}>
                            <i className="bi bi-clipboard" />
                        </button>
                    </div>
                    <div className="d-flex gap-2 mt-3 flex-wrap">
                        <a className="lc-btn orange" href={created.host_url || created.meet_url} target="_blank" rel="noreferrer">
                            {created.provider === 'zoom' ? 'Start Zoom' : 'Join Meet'}
                        </a>
                        <Link className="lc-btn ghost" href="/live-classes">Go to class list</Link>
                        <button type="button" className="lc-btn teal" onClick={() => setCreated(null)}>Create another</button>
                    </div>
                </div>
            )}

            <form onSubmit={submit}>
                <div className="lc-card">
                    <div className="lc-card-h">
                        <i className="bi bi-camera-video" style={{ color: '#215E61' }} />
                        <h3>Class details</h3>
                    </div>
                    <div className="lc-card-b">
                        <div className="mb-3">
                            <label className="form-label fw-semibold">Platform</label>
                            <div className="lc-provider">
                                <button type="button" className={form.provider === 'google' ? 'on' : ''} disabled={!googleReady && zoomReady} onClick={() => setForm({ ...form, provider: 'google' })}>
                                    <strong>Google Meet</strong>
                                    <small>{googleReady ? 'Connected' : 'Not connected in Settings'}</small>
                                </button>
                                <button type="button" className={form.provider === 'zoom' ? 'on' : ''} disabled={!zoomReady && googleReady} onClick={() => setForm({ ...form, provider: 'zoom' })}>
                                    <strong>Zoom</strong>
                                    <small>{zoomReady ? 'Access token ready' : 'Get Access Token in Settings'}</small>
                                </button>
                            </div>
                        </div>
                        <div className="lc-grid-3 mb-3">
                            <div>
                                <label className="form-label fw-semibold">Class</label>
                                <select className="lc-select" value={form.class_id} onChange={e => setForm({ ...form, class_id: e.target.value, section_id: '', subject_id: '' })}>
                                    <option value="">Select class</option>
                                    {(meta?.classes || []).map(c => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="form-label fw-semibold">Section</label>
                                <select className="lc-select" value={form.section_id} onChange={e => setForm({ ...form, section_id: e.target.value, subject_id: '' })} disabled={!form.class_id}>
                                    <option value="">Select section</option>
                                    {sections.map(s => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="form-label fw-semibold">Subject</label>
                                <select className="lc-select" value={form.subject_id} onChange={e => setForm({ ...form, subject_id: e.target.value })} disabled={!form.section_id}>
                                    <option value="">Select subject</option>
                                    {subjects.map(s => <option key={s.subject_id} value={s.subject_id}>{s.subject_name}</option>)}
                                </select>
                            </div>
                        </div>
                        <div className="mb-3">
                            <label className="form-label fw-semibold">Title <span className="text-muted fw-normal">(optional)</span></label>
                            <input className="lc-input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Auto-filled from subject, class and section" />
                        </div>
                        {meta?.lead && (meta.teachers || []).length > 0 && (
                            <div className="mb-3">
                                <label className="form-label fw-semibold">Teacher</label>
                                <select className="lc-select" value={form.teacher_employee_id} onChange={e => setForm({ ...form, teacher_employee_id: e.target.value })}>
                                    <option value="">Myself / default</option>
                                    {meta.teachers.map(t => <option key={t.employee_id} value={t.employee_id}>{t.full_name}{t.designation ? ` · ${t.designation}` : ''}</option>)}
                                </select>
                            </div>
                        )}
                    </div>
                </div>

                <div className="lc-card">
                    <div className="lc-card-h">
                        <i className="bi bi-clock-history" style={{ color: '#FE7F2D' }} />
                        <h3>Schedule</h3>
                    </div>
                    <div className="lc-card-b">
                        <div className="lc-radios mb-3">
                            <label className="lc-radio">
                                <input type="radio" checked={form.launch_mode === 'immediate'} onChange={() => setForm({ ...form, launch_mode: 'immediate' })} />
                                Immediate launch
                            </label>
                            <label className="lc-radio">
                                <input type="radio" checked={form.launch_mode === 'scheduled'} onChange={() => setForm({ ...form, launch_mode: 'scheduled' })} />
                                Schedule
                            </label>
                        </div>
                        <div className="lc-grid-2">
                            {form.launch_mode === 'scheduled' && (
                                <div>
                                    <label className="form-label fw-semibold">Start date & time</label>
                                    <input type="datetime-local" className="lc-input" value={form.start_at} onChange={e => setForm({ ...form, start_at: e.target.value })} />
                                </div>
                            )}
                            <div>
                                <label className="form-label fw-semibold">Duration</label>
                                <select className="lc-select" value={form.duration_minutes} onChange={e => setForm({ ...form, duration_minutes: e.target.value })}>
                                    {[30, 40, 45, 60, 90, 120].map(n => <option key={n} value={n}>{n} minutes</option>)}
                                </select>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="lc-actions">
                    <Link href="/live-classes" className="lc-btn ghost">Cancel</Link>
                    <button type="submit" className="lc-btn orange" disabled={saving || !ready}>
                        {saving ? 'Creating class…' : form.launch_mode === 'immediate' ? 'Launch now' : 'Schedule class'}
                    </button>
                </div>
            </form>
        </div>
    );
}

export default function CreateLiveClassPage() {
    return (
        <PermissionGuard module="live.create">
            <CreateInner />
        </PermissionGuard>
    );
}
