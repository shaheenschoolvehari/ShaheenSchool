export const LIVE_API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

export function isLiveLead(user: { role_name?: string; role_level?: number } | null | undefined) {
    if (!user) return false;
    if ((user.role_level || 0) >= 75) return true;
    const n = String(user.role_name || '').toLowerCase();
    return n.includes('admin') || n.includes('principal') || n.includes('vice') || n.includes('coordinator');
}

export function liveUrl(path: string, userId?: number | string, extra?: Record<string, string | number | undefined>) {
    const q = new URLSearchParams();
    if (userId) q.set('user_id', String(userId));
    if (typeof window !== 'undefined' && window.location?.origin) q.set('origin', window.location.origin);
    if (extra) {
        Object.entries(extra).forEach(([k, v]) => {
            if (v != null && v !== '') q.set(k, String(v));
        });
    }
    const qs = q.toString();
    return `${LIVE_API}${path}${qs ? `?${qs}` : ''}`;
}

export async function liveGet<T = any>(path: string, userId?: number | string, extra?: Record<string, string | number | undefined>): Promise<T> {
    const res = await fetch(liveUrl(path, userId, extra), { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data as T;
}

export async function liveSend<T = any>(path: string, method: string, userId: number | string, body?: object): Promise<T> {
    const res = await fetch(liveUrl(path, userId), {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(body || {}), user_id: userId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data as T;
}

export const LIVE_STATUS: Record<string, { bg: string; color: string; label: string }> = {
    scheduled: { bg: '#fff7ed', color: '#c2410c', label: 'Scheduled' },
    live: { bg: '#ecfdf5', color: '#047857', label: 'Live' },
    ended: { bg: '#f1f5f9', color: '#475569', label: 'Ended' },
    cancelled: { bg: '#fef2f2', color: '#dc2626', label: 'Cancelled' },
};

export function fmtWhen(iso?: string | null) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-GB', {
        timeZone: 'Asia/Karachi',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export function toLocalInput(d: Date) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function copyText(text: string) {
    await navigator.clipboard.writeText(text);
}

export type LiveSession = {
    session_id: number;
    title: string;
    class_id: number;
    section_id: number;
    subject_id: number | null;
    class_name?: string;
    section_name?: string;
    subject_name?: string;
    teacher_name?: string;
    teacher_employee_id?: number;
    created_by?: number;
    launch_mode: string;
    status: string;
    start_at: string;
    end_at?: string;
    duration_minutes?: number;
    provider?: 'google' | 'zoom' | string;
    meet_url?: string | null;
    host_url?: string | null;
    zoom_meeting_id?: string | null;
    closing_remarks?: string | null;
    syllabus_covered?: string | null;
    class_strength?: number | null;
    attended_count?: number | null;
    ended_at?: string | null;
};
