'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PlanningShell } from '@/components/planning/PlanningShell';
import { planGet, planSend } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

export default function TemplatesPage() {
    const { user } = useAuth();
    const [rows, setRows] = useState<any[]>([]);
    const [form, setForm] = useState({ name: '', category: 'test', description: '', content_html: '<h1>Title</h1><p>Start here…</p>' });

    const load = () => {
        if (!user?.id) return;
        planGet<any[]>('/planning/templates', user.id).then(setRows).catch(e => showToast.error(e.message));
    };
    useEffect(() => { load(); }, [user?.id]);

    const save = async () => {
        if (!user?.id || !form.name.trim()) { showToast.error('Name is required'); return; }
        try {
            await planSend('/planning/templates', 'POST', user.id, form);
            setForm({ name: '', category: 'test', description: '', content_html: '<h1>Title</h1><p>Start here…</p>' });
            load();
            showToast.success('Template saved');
        } catch (e: any) { showToast.error(e.message); }
    };

    return (
        <PlanningShell title="Paper templates" subtitle="Default layouts teachers can insert into a new paper.">
            <div className="row g-3">
                <div className="col-lg-5">
                    <div className="pln-card">
                        <div className="fw-bold mb-2">New template</div>
                        <input className="form-control form-control-sm mb-2" placeholder="Name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                        <select className="form-select form-select-sm mb-2" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                            <option value="test">Test</option>
                            <option value="exam">Exam</option>
                            <option value="worksheet">Worksheet</option>
                            <option value="notice">Notice</option>
                        </select>
                        <input className="form-control form-control-sm mb-2" placeholder="Description" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
                        <textarea className="form-control font-monospace mb-2" rows={8} value={form.content_html} onChange={e => setForm({ ...form, content_html: e.target.value })} />
                        <button type="button" className="btn btn-sm pln-btn-teal" onClick={save}>Save template</button>
                    </div>
                </div>
                <div className="col-lg-7">
                    {rows.map(t => (
                        <div key={t.template_id} className="pln-card mb-2">
                            <div className="d-flex justify-content-between">
                                <div>
                                    <div className="fw-bold">{t.name} {t.is_default && <span className="pln-chip" style={{ background: '#ecfeff', color: '#0e7490' }}>Default</span>}</div>
                                    <div className="small text-muted text-capitalize">{t.category} · {t.description}</div>
                                </div>
                                {!t.is_default && (
                                    <button type="button" className="btn btn-sm btn-outline-danger" onClick={async () => {
                                        await planSend(`/planning/templates/${t.template_id}`, 'DELETE', user!.id);
                                        load();
                                    }}>Delete</button>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </PlanningShell>
    );
}
