'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Panel } from './shared';
import { planGet } from '@/components/planning/api';
import { TimetableGrid } from '@/components/planning/TimetableBoard';
import '@/components/planning/planning.css';

const DEFAULT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function asArr(v: any, fallback: any[] = []) {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') {
        try {
            const p = JSON.parse(v);
            return Array.isArray(p) ? p : fallback;
        } catch {
            return fallback;
        }
    }
    return fallback;
}

export default function DashboardTimetable({
    studentId,
    classId,
    sectionId,
    variant = 'staff',
}: {
    studentId?: number | string | null;
    classId?: number | string | null;
    sectionId?: number | string | null;
    variant?: 'staff' | 'student';
}) {
    const { user } = useAuth();
    const [payload, setPayload] = useState<any>(null);
    const [idx, setIdx] = useState(0);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!user?.id) return;
        let alive = true;
        setLoading(true);
        planGet<any>('/planning/my-timetable', user.id, {
            student_id: studentId || undefined,
            class_id: classId || undefined,
            section_id: sectionId || undefined,
        })
            .then(d => {
                if (!alive) return;
                setPayload(d);
                setIdx(0);
            })
            .catch(() => {
                if (!alive) return;
                setPayload({ timetables: [] });
            })
            .finally(() => {
                if (alive) setLoading(false);
            });
        return () => { alive = false; };
    }, [user?.id, studentId, classId, sectionId]);

    const rows = payload?.timetables || [];
    const tt = rows[idx] || rows[0] || null;
    const days = useMemo(() => asArr(tt?.days, DEFAULT_DAYS), [tt]);
    const periods = useMemo(() => asArr(tt?.periods, []), [tt]);
    const slots = useMemo(() => asArr(tt?.slots, []), [tt]);
    const highlightTeacherId = payload?.role === 'teacher' ? payload?.employee_id : null;

    if (loading) {
        if (variant === 'staff') return null;
        return (
            <div className="text-center py-5 text-muted">
                <span className="spinner-border spinner-border-sm me-2" />Loading timetable…
            </div>
        );
    }

    if (!tt) {
        if (variant === 'staff') return null;
        return (
            <div className="bg-white p-5 rounded-4 shadow-sm text-center text-muted">
                <i className="bi bi-calendar3" style={{ fontSize: 36, display: 'block', marginBottom: 10, color: '#94a3b8' }} />
                <div className="fw-bold" style={{ color: '#334155' }}>No published timetable yet</div>
                <div className="small mt-1">Your class timetable will appear here once it is published.</div>
            </div>
        );
    }

    const heading = [tt.class_name, tt.section_name].filter(Boolean).join(' · ') || tt.name || 'Timetable';
    const switcher = rows.length > 1 ? (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {rows.map((r: any, i: number) => (
                <button
                    key={r.timetable_id || i}
                    type="button"
                    onClick={() => setIdx(i)}
                    style={{
                        border: i === idx ? '1px solid #215E61' : '1px solid #e2e8f0',
                        background: i === idx ? '#215E61' : '#fff',
                        color: i === idx ? '#fff' : '#475569',
                        borderRadius: 20,
                        padding: '4px 12px',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                    }}
                >
                    {[r.class_name, r.section_name].filter(Boolean).join(' · ') || r.name}
                </button>
            ))}
        </div>
    ) : null;

    const grid = (
        <div style={{ overflowX: 'auto' }}>
            {tt.year_name && (
                <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600, marginBottom: 10 }}>
                    {tt.name ? `${tt.name} · ` : ''}{tt.year_name}
                    {highlightTeacherId ? ' · Your periods are highlighted' : ''}
                </div>
            )}
            <TimetableGrid
                days={days}
                periods={periods}
                slots={slots}
                readOnly
                highlightTeacherId={highlightTeacherId}
            />
        </div>
    );

    if (variant === 'student') {
        return (
            <div>
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                    <h5 className="fw-bold mb-0 text-dark border-start border-4 border-primary ps-3">{heading}</h5>
                    {switcher}
                </div>
                <div className="bg-white p-3 p-md-4 rounded-4 shadow-sm">{grid}</div>
            </div>
        );
    }

    return (
        <div style={{ marginBottom: 20 }}>
            <Panel title={`My Timetable · ${heading}`} icon="bi-calendar3" action={switcher} noPad>
                <div style={{ padding: 16 }}>{grid}</div>
            </Panel>
        </div>
    );
}
