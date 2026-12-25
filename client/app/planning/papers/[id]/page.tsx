'use client';

import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { PlanningShell } from '@/components/planning/PlanningShell';

const PaperEditor = dynamic(() => import('@/components/planning/PaperEditor').then(m => m.PaperEditor), {
    ssr: false,
    loading: () => <div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>,
});

export default function EditPaperPage() {
    const params = useParams();
    const id = String(params?.id || '');
    return (
        <PlanningShell title="Edit paper" subtitle="Save drafts, import Word files, and submit for the school approval chain.">
            {id && <PaperEditor documentId={id} />}
        </PlanningShell>
    );
}
