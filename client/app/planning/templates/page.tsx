'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { PlanningShell } from '@/components/planning/PlanningShell';
import { planGet } from '@/components/planning/api';
import { showToast } from '@/utils/toastHelper';

const CAT_LABEL: Record<string, string> = {
    test: 'Test paper',
    exam: 'Examination',
    worksheet: 'Worksheet',
    notice: 'Notification',
    circular: 'Circular',
};

export default function TemplatesPage() {
    const { user } = useAuth();
    const router = useRouter();
    const [rows, setRows] = useState<any[]>([]);
    const [q, setQ] = useState('');
    const [cat, setCat] = useState('');

    useEffect(() => {
        if (!user?.id) return;
        planGet<any[]>('/planning/templates', user.id).then(setRows).catch(e => showToast.error(e.message));
    }, [user?.id]);

    const visible = useMemo(() => {
        const term = q.trim().toLowerCase();
        return rows.filter(t => {
            if (cat && t.category !== cat) return false;
            if (!term) return true;
            return [t.name, t.category, t.description].filter(Boolean).some((v: string) => String(v).toLowerCase().includes(term));
        });
    }, [rows, q, cat]);

    const importTpl = (t: any) => {
        router.push(`/planning/papers/new?template=${t.template_id}`);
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
        >
            <div className="pln-tpl-grid">
                {visible.length === 0 && <div className="pln-card text-muted">No templates match.</div>}
                {visible.map(t => (
                    <div key={t.template_id} className="pln-card pln-tpl-card">
                        <div className="d-flex justify-content-between align-items-start mb-2">
                            <div>
                                <div className="fw-bold" style={{ color: '#215E61' }}>{t.name}</div>
                                <div className="small text-muted">{CAT_LABEL[t.category] || t.category}</div>
                            </div>
                            {t.is_default && <span className="pln-chip" style={{ background: '#ecfeff', color: '#0e7490' }}>Default</span>}
                        </div>
                        <div className="pln-tpl-preview mb-3" dangerouslySetInnerHTML={{ __html: t.content_html || '' }} />
                        <button type="button" className="btn btn-sm pln-btn-teal w-100" onClick={() => importTpl(t)}>
                            <i className="bi bi-box-arrow-in-right me-1" /> Import
                        </button>
                    </div>
                ))}
            </div>
        </PlanningShell>
    );
}
