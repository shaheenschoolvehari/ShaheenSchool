'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import '@/components/planning/planning.css';

const PaperEditor = dynamic(() => import('@/components/planning/PaperEditor').then(m => m.PaperEditor), {
    ssr: false,
    loading: () => <div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>,
});

function NewPaperInner() {
    const templateId = useSearchParams()?.get('template') || undefined;
    return (
        <div className="pln-page container-fluid py-3">
            <PaperEditor templateId={templateId} />
        </div>
    );
}

export default function NewPaperPage() {
    return (
        <Suspense fallback={<div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>}>
            <NewPaperInner />
        </Suspense>
    );
}
