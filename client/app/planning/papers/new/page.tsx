'use client';

import dynamic from 'next/dynamic';
import { PlanningShell } from '@/components/planning/PlanningShell';

const PaperEditor = dynamic(() => import('@/components/planning/PaperEditor').then(m => m.PaperEditor), {
    ssr: false,
    loading: () => <div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>,
});

export default function NewPaperPage() {
    return (
        <PlanningShell title="New paper" subtitle="Write like Word. Import a .docx, then send for Coordinator → VP → Principal → Admin approval.">
            <PaperEditor />
        </PlanningShell>
    );
}
