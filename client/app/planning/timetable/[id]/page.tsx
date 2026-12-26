'use client';

import { useParams } from 'next/navigation';
import '@/components/planning/planning.css';
import { TimetableBoard } from '@/components/planning/TimetableBoard';

export default function TimetableEditPage() {
    const params = useParams();
    const id = String(params?.id || '');
    return (
        <div className="pln-page container-fluid py-3">
            {id && <TimetableBoard timetableId={id} />}
        </div>
    );
}
