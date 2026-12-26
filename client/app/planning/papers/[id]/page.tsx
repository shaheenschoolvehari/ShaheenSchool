'use client';

import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import '@/components/planning/planning.css';

const PaperEditor = dynamic(() => import('@/components/planning/PaperEditor').then(m => m.PaperEditor), {
    ssr: false,
    loading: () => <div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>,
});

export default function EditPaperPage() {
    const params = useParams();
    const id = String(params?.id || '');
    return (
        <div className="pln-page container-fluid py-3">
            {id && <PaperEditor documentId={id} />}
        </div>
    );
}
