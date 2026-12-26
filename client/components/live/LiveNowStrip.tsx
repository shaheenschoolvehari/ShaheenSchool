'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { copyText, fmtWhen, liveGet, LIVE_STATUS, type LiveSession } from './api';
import { showToast } from '@/utils/toastHelper';

export function LiveNowStrip() {
    const { user } = useAuth();
    const [rows, setRows] = useState<LiveSession[]>([]);

    useEffect(() => {
        if (!user?.id) return;
        liveGet<{ rows: LiveSession[] }>('/live-classes', user.id, { status: '' })
            .then((d) => {
                const list = (d.rows || []).filter(r => r.status === 'live' || r.status === 'scheduled').slice(0, 4);
                setRows(list);
            })
            .catch(() => {});
    }, [user?.id]);

    if (!rows.length) return null;

    return (
        <div style={{
            background: '#fff', border: '1px solid #e6ecec', borderRadius: 16, padding: 14, marginBottom: 16,
            boxShadow: '0 8px 24px rgba(35,61,77,0.05)',
        }}>
            <div style={{ fontWeight: 800, color: '#215E61', marginBottom: 10, fontSize: 14 }}>
                <i className="bi bi-camera-video-fill me-2" />Online classes
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
                {rows.map(r => {
                    const st = LIVE_STATUS[r.status] || LIVE_STATUS.scheduled;
                    return (
                        <div key={r.session_id} style={{
                            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                            background: '#f8fafc', borderRadius: 12, padding: '10px 12px',
                        }}>
                            <span className="pln-chip" style={{ background: st.bg, color: st.color, borderRadius: 999, padding: '2px 10px', fontSize: 11, fontWeight: 800 }}>{st.label}</span>
                            <div style={{ flex: 1, minWidth: 160 }}>
                                <div style={{ fontWeight: 700, color: '#233D4D', fontSize: 13 }}>{r.title}</div>
                                <div style={{ fontSize: 12, color: '#64748b' }}>{r.class_name} {r.section_name} · {fmtWhen(r.start_at)}</div>
                            </div>
                            {(r.meet_url || r.host_url) && (
                                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                    <span style={{ fontSize: 11, fontWeight: 800, color: r.provider === 'zoom' ? '#2D8CFF' : '#215E61' }}>{r.provider === 'zoom' ? 'Zoom' : 'Meet'}</span>
                                    <a href={r.host_url || r.meet_url || '#'} target="_blank" rel="noreferrer" className="btn btn-sm" style={{ background: '#FE7F2D', color: '#fff', fontWeight: 700, borderRadius: 8 }}>Join</a>
                                    <button type="button" className="btn btn-sm btn-light" title="Copy link" onClick={async () => {
                                        await copyText(r.meet_url || r.host_url || '');
                                        showToast.success('Link copied');
                                    }}><i className="bi bi-clipboard" /></button>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
