'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import './planning.css';

const TABS = [
    { href: '/planning', label: 'Overview', match: (p: string) => p === '/planning' },
    { href: '/planning/papers', label: 'Test Papers', match: (p: string) => p.startsWith('/planning/papers') && !p.includes('approvals') && !p.includes('print') },
    { href: '/planning/papers/approvals', label: 'Approvals', match: (p: string) => p.includes('/approvals') },
    { href: '/planning/papers/print', label: 'Print Papers', match: (p: string) => p.includes('/papers/print') },
    { href: '/planning/templates', label: 'Templates', match: (p: string) => p.startsWith('/planning/templates') },
    { href: '/planning/timetable', label: 'Timetable Builder', match: (p: string) => p === '/planning/timetable' || p.startsWith('/planning/timetable/') && !p.includes('/view') && !p.includes('/print') },
    { href: '/planning/timetable/view', label: 'Timetable View', match: (p: string) => p.includes('/timetable/view') },
    { href: '/planning/timetable/print', label: 'Print Timetable', match: (p: string) => p.includes('/timetable/print') },
];

export function PlanningShell({
    title, subtitle, children, actions,
}: {
    title: string;
    subtitle?: string;
    children: React.ReactNode;
    actions?: React.ReactNode;
}) {
    const pathname = usePathname() || '/planning';
    return (
        <div className="pln-page container-fluid py-3">
            <div className="pln-hero pln-no-print">
                <div className="d-flex justify-content-between align-items-start flex-wrap gap-2">
                    <div>
                        <h1><i className="bi bi-journal-richtext me-2" />{title}</h1>
                        {subtitle && <p>{subtitle}</p>}
                    </div>
                    {actions}
                </div>
                <div className="pln-tabs">
                    {TABS.map(t => (
                        <Link key={t.href} href={t.href} className={`pln-tab ${t.match(pathname) ? 'active' : ''}`}>
                            {t.label}
                        </Link>
                    ))}
                </div>
            </div>
            {children}
        </div>
    );
}
