'use client';

import { useParams } from 'next/navigation';
import { PlanningShell } from '@/components/planning/PlanningShell';
import { TimetableBoard } from '@/components/planning/TimetableBoard';

export default function TimetableEditPage() {
    const params = useParams();
    const id = String(params?.id || '');
    return (
        <PlanningShell title="Edit timetable" subtitle="Customize every period and break. Red cells mean the same teacher is already teaching at that time.">
            {id && <TimetableBoard timetableId={id} />}
        </PlanningShell>
    );
}
