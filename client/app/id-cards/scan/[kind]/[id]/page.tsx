'use client';

import { useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

function mediaUrl(path?: string | null) {
    if (!path) return '';
    if (path.startsWith('data:') || path.startsWith('http')) return path;
    const api = API.replace(/\/$/, '');
    return path.startsWith('/') ? `${api}${path}` : `${api}/${path}`;
}

function fmtDate(value?: string | null) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function IdCardScanPage({ params }: { params: { kind: string; id: string } }) {
    const kind = params.kind === 'employee' ? 'employee' : 'student';
    const [data, setData] = useState<any>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        fetch(`${API}/id-cards/public/${kind}/${params.id}`)
            .then(async r => {
                const j = await r.json();
                if (!r.ok) throw new Error(j.error || 'Not found');
                setData(j);
            })
            .catch(() => setError('This card could not be verified.'));
    }, [kind, params.id]);

    if (error) {
        return (
            <div className="idc-scan-root min-vh-100 d-flex align-items-center justify-content-center p-4" style={{ background: '#f4f7f6' }}>
                <div className="text-center text-muted">{error}</div>
            </div>
        );
    }

    if (!data) {
        return (
            <div className="idc-scan-root min-vh-100 d-flex align-items-center justify-content-center" style={{ background: '#f4f7f6' }}>
                <div className="spinner-border" style={{ color: '#215E61' }} />
            </div>
        );
    }

    const logo = mediaUrl(data.logo_url);

    return (
        <div className="idc-scan-root min-vh-100 d-flex align-items-center justify-content-center p-3" style={{ background: '#f4f7f6' }}>
            <div className="bg-white shadow-sm" style={{ width: '100%', maxWidth: 420, borderRadius: 18, overflow: 'hidden', border: '1px solid #e6ecec' }}>
                <div className="d-flex align-items-center gap-3 p-3" style={{ background: '#215E61', color: '#fff' }}>
                    {logo ? <img src={logo} alt="" style={{ width: 48, height: 48, objectFit: 'contain', background: '#fff', borderRadius: '50%' }} /> : null}
                    <div>
                        <div className="fw-bold">{data.school_name}</div>
                        {data.tagline ? <div className="small" style={{ opacity: 0.85 }}>{data.tagline}</div> : null}
                    </div>
                </div>
                <div className="p-4">
                    <div className="text-uppercase small fw-bold mb-1" style={{ color: '#64748b', letterSpacing: '0.08em' }}>
                        {kind === 'student' ? 'Student card' : 'Employee card'}
                    </div>
                    <h1 className="h4 fw-bold mb-3" style={{ color: '#233D4D' }}>{data.person_name}</h1>
                    <div className="d-grid gap-2 small">
                        {kind === 'student' && (
                            <>
                                <div className="d-flex justify-content-between border-bottom pb-2">
                                    <span className="text-muted">Student ID</span>
                                    <strong>{data.student_id || '—'}</strong>
                                </div>
                                <div className="d-flex justify-content-between border-bottom pb-2">
                                    <span className="text-muted">Class-Section</span>
                                    <strong>{data.class_section || '—'}</strong>
                                </div>
                            </>
                        )}
                        {kind === 'employee' && (
                            <div className="d-flex justify-content-between border-bottom pb-2">
                                <span className="text-muted">Job role</span>
                                <strong>{data.job_role || '—'}</strong>
                            </div>
                        )}
                        <div className="d-flex justify-content-between">
                            <span className="text-muted">Valid till</span>
                            <strong>{fmtDate(data.valid_until)}</strong>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
