'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { AnnouncementForm } from '@/components/announcements/AnnouncementForm';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

export default function EditAnnouncementPage() {
    const params = useParams();
    const { user } = useAuth();
    const [data, setData] = useState<any>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!user?.id || !params?.id) return;
        fetch(`${API}/announcements/${params.id}?user_id=${user.id}`)
            .then(async (r) => {
                const json = await r.json();
                if (!r.ok) throw new Error(json.error || 'Failed to load');
                setData(json);
            })
            .catch((e) => setError(e.message));
    }, [user?.id, params?.id]);

    if (error) {
        return <div className="container-fluid p-4"><div className="alert alert-danger">{error}</div></div>;
    }
    if (!data) {
        return (
            <div className="d-flex justify-content-center py-5">
                <div className="spinner-border text-secondary" role="status" />
            </div>
        );
    }

    return <AnnouncementForm initial={data} />;
}
