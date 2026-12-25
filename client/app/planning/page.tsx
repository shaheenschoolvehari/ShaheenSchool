'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PlanningShell } from '@/components/planning/PlanningShell';
import { planGet } from '@/components/planning/api';

const CARDS = [
    { href: '/planning/papers', icon: 'bi-file-earmark-text', title: 'Test Papers', desc: 'Write tests, exams and school documents in a Word-like editor. Import .docx and export Word or PDF.', color: '#215E61' },
    { href: '/planning/papers/approvals', icon: 'bi-shield-check', title: 'Approvals', desc: 'Coordinator → Vice Principal → Principal → Admin. Rejected papers notify the author to make changes.', color: '#FE7F2D' },
    { href: '/planning/papers/print', icon: 'bi-printer', title: 'Print Papers', desc: 'Only published papers appear here for clean, high-quality printing.', color: '#0e7490' },
    { href: '/planning/templates', icon: 'bi-file-earmark-richtext', title: 'Templates', desc: 'Reusable layouts for class tests, mid-terms, notices and worksheets.', color: '#7c3aed' },
    { href: '/planning/timetable', icon: 'bi-calendar3', title: 'Timetable Builder', desc: 'Arrange periods and breaks. Same teacher cannot take two lectures at the same time.', color: '#c2410c' },
    { href: '/planning/timetable/view', icon: 'bi-grid-3x3-gap', title: 'Timetable View', desc: 'Browse published class timetables without editing.', color: '#047857' },
    { href: '/planning/timetable/print', icon: 'bi-file-earmark-spreadsheet', title: 'Print Timetable', desc: 'Class-wise export to Excel, CSV, Word and PDF.', color: '#1d4ed8' },
];

export default function PlanningHomePage() {
    const { user } = useAuth();
    const [counts, setCounts] = useState({ papers: 0, pending: 0, timetables: 0 });

    useEffect(() => {
        if (!user?.id) return;
        Promise.all([
            planGet<any[]>('/planning/documents', user.id).catch(() => []),
            planGet<any[]>('/planning/timetables', user.id).catch(() => []),
        ]).then(([docs, tts]) => {
            setCounts({
                papers: docs.length,
                pending: docs.filter((d: any) => ['submitted', 'in_review'].includes(d.status)).length,
                timetables: tts.length,
            });
        });
    }, [user?.id]);

    return (
        <PlanningShell title="Planning" subtitle="Prepare school papers, send them for approval, and build clash-safe class timetables.">
            <div className="row g-3 mb-3">
                <div className="col-md-4">
                    <div className="pln-card"><div className="small text-muted">Papers</div><div className="fs-3 fw-bold" style={{ color: '#215E61' }}>{counts.papers}</div></div>
                </div>
                <div className="col-md-4">
                    <div className="pln-card"><div className="small text-muted">Waiting for approval</div><div className="fs-3 fw-bold" style={{ color: '#FE7F2D' }}>{counts.pending}</div></div>
                </div>
                <div className="col-md-4">
                    <div className="pln-card"><div className="small text-muted">Timetables</div><div className="fs-3 fw-bold" style={{ color: '#215E61' }}>{counts.timetables}</div></div>
                </div>
            </div>
            <div className="row g-3">
                {CARDS.map(c => (
                    <div className="col-md-6 col-xl-4" key={c.href}>
                        <Link href={c.href} className="text-decoration-none">
                            <div className="pln-card h-100" style={{ borderTop: `4px solid ${c.color}` }}>
                                <div className="d-flex gap-3">
                                    <div className="rounded-circle d-flex align-items-center justify-content-center" style={{ width: 48, height: 48, background: `${c.color}18`, color: c.color, flexShrink: 0 }}>
                                        <i className={`bi ${c.icon} fs-4`} />
                                    </div>
                                    <div>
                                        <h3 className="h6 fw-bold mb-1" style={{ color: '#233D4D' }}>{c.title}</h3>
                                        <p className="small text-muted mb-0">{c.desc}</p>
                                    </div>
                                </div>
                            </div>
                        </Link>
                    </div>
                ))}
            </div>
        </PlanningShell>
    );
}
