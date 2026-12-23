'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { showToast } from '@/utils/toastHelper';
import { getAnnouncementType, htmlToPlain } from '@/components/announcements/announcementMeta';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

type AnnouncementRow = {
    announcement_id: number;
    title: string;
    body: string;
    priority: string;
    category: string;
    status: string;
    starts_at?: string | null;
    ends_at?: string | null;
    scheduled_at?: string | null;
    published_at?: string | null;
    created_at?: string;
    created_by_name?: string;
    created_by_role_name?: string;
    audience_summary?: string;
    is_pinned?: boolean;
    delivered_count?: number;
    dismissed_count?: number;
    show_as_popup?: boolean;
    show_as_notification?: boolean;
};

const PRIORITY_STYLE: Record<string, { bg: string; color: string }> = {
    urgent: { bg: '#fef2f2', color: '#dc2626' },
    important: { bg: '#fff7ed', color: '#c2410c' },
    normal: { bg: '#ecfeff', color: '#215E61' },
    info: { bg: '#e0f2fe', color: '#0284c7' },
};

const STATUS_STYLE: Record<string, string> = {
    published: 'bg-success',
    scheduled: 'bg-warning text-dark',
    draft: 'bg-secondary',
    expired: 'bg-dark',
    cancelled: 'bg-danger',
};

export default function AnnouncementsPage() {
    return (
        <Suspense fallback={<div className="d-flex justify-content-center py-5"><div className="spinner-border text-secondary" /></div>}>
            <AnnouncementsBoard />
        </Suspense>
    );
}

function AnnouncementsBoard() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { user, hasPermission } = useAuth();
    const canCreate = hasPermission('announcements.create', 'write');
    const canDelete = hasPermission('announcements.manage', 'delete') || hasPermission('announcements.create', 'delete');

    const [tab, setTab] = useState<'inbox' | 'manage'>('manage');
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState<AnnouncementRow[]>([]);
    const [inbox, setInbox] = useState<AnnouncementRow[]>([]);
    const [stats, setStats] = useState({ total: 0, active: 0, scheduled: 0, draft: 0, expired: 0 });
    const [filters, setFilters] = useState({ status: 'all', priority: 'all', search: '' });
    const [viewing, setViewing] = useState<AnnouncementRow | null>(null);

    const highlightId = searchParams?.get('highlight');

    const loadManage = async () => {
        if (!user?.id) return;
        setLoading(true);
        try {
            const params = new URLSearchParams({ user_id: String(user.id), status: filters.status, priority: filters.priority, search: filters.search, limit: '40' });
            const res = await fetch(`${API}/announcements?${params.toString()}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to load');
            setRows(data.announcements || []);
            if (data.stats) setStats(data.stats);
        } catch (e: any) {
            showToast.error(e.message || 'Failed to load announcements');
        } finally {
            setLoading(false);
        }
    };

    const loadInbox = async () => {
        if (!user?.id) return;
        try {
            const res = await fetch(`${API}/announcements/inbox?user_id=${user.id}&limit=40`);
            const data = await res.json();
            setInbox(data.announcements || []);
        } catch {
            setInbox([]);
        }
    };

    useEffect(() => {
        loadManage();
        loadInbox();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id, filters.status, filters.priority]);

    useEffect(() => {
        const t = setTimeout(() => { if (user?.id) loadManage(); }, 350);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filters.search]);

    useEffect(() => {
        if (!highlightId) return;
        const found = [...rows, ...inbox].find((r) => String(r.announcement_id) === String(highlightId));
        if (found) setViewing(found);
    }, [highlightId, rows, inbox]);

    const list = tab === 'inbox' ? inbox : rows;

    const filteredInbox = useMemo(() => {
        if (tab !== 'inbox') return list;
        return list.filter((r) => {
            if (filters.priority !== 'all' && r.priority !== filters.priority) return false;
            if (filters.search && !(`${r.title} ${r.body}`.toLowerCase().includes(filters.search.toLowerCase()))) return false;
            return true;
        });
    }, [tab, list, filters.priority, filters.search]);

    const shown = tab === 'inbox' ? filteredInbox : list;

    const cancel = async (id: number) => {
        if (!confirm('Cancel this announcement? Recipients will no longer see the popup.')) return;
        try {
            const res = await fetch(`${API}/announcements/${id}/cancel`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: user?.id }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to cancel');
            showToast.success('Announcement cancelled');
            loadManage();
            loadInbox();
        } catch (e: any) {
            showToast.error(e.message);
        }
    };

    const remove = async (id: number) => {
        if (!confirm('Delete this announcement permanently?')) return;
        try {
            const res = await fetch(`${API}/announcements/${id}?user_id=${user?.id}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to delete');
            showToast.success('Announcement deleted');
            loadManage();
        } catch (e: any) {
            showToast.error(e.message);
        }
    };

    const publishNow = async (id: number) => {
        try {
            const res = await fetch(`${API}/announcements/${id}/publish`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: user?.id }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to publish');
            showToast.success('Announcement published');
            loadManage();
        } catch (e: any) {
            showToast.error(e.message);
        }
    };

    return (
        <div className="container-fluid p-2 p-sm-3 p-md-4 animate__animated animate__fadeIn">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-3 mb-md-4">
                <div>
                    <h2 className="fw-bold mb-1" style={{ color: 'var(--primary-dark)', fontSize: 'clamp(1.3rem, 3vw, 1.75rem)' }}>
                        <i className="bi bi-megaphone-fill me-2" style={{ color: 'var(--accent-orange)' }} />
                        Announcements
                    </h2>
                    <div className="text-muted small">Create, schedule and target school notices by role, department, class or person</div>
                </div>
                {canCreate && (
                    <button className="btn btn-primary-custom shadow-sm d-flex align-items-center gap-2 px-3" onClick={() => router.push('/announcements/create')}>
                        <i className="bi bi-plus-lg" /> Create Announcement
                    </button>
                )}
            </div>

            <div className="row g-2 g-md-3 mb-3 mb-md-4">
                {[
                    { label: 'Active', value: stats.active, color: '#215E61' },
                    { label: 'Scheduled', value: stats.scheduled, color: '#d97706' },
                    { label: 'Drafts', value: stats.draft, color: '#64748b' },
                    { label: 'Expired', value: stats.expired, color: '#0f172a' },
                ].map((card) => (
                    <div className="col-6 col-md-3" key={card.label}>
                        <div className="card shadow-sm border-0 h-100" style={{ borderLeft: `4px solid ${card.color}`, borderRadius: 16 }}>
                            <div className="card-body p-3">
                                <h6 className="text-muted text-uppercase small fw-bold mb-1" style={{ fontSize: '0.68rem' }}>{card.label}</h6>
                                <h3 className="mb-0 fw-bold" style={{ color: card.color }}>{card.value}</h3>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            <div className="card shadow-sm mb-3 border-0">
                <div className="card-body">
                    <div className="d-flex flex-wrap gap-2 mb-3">
                        <button className={`btn btn-sm ${tab === 'manage' ? 'btn-primary-custom' : 'btn-outline-secondary'}`} onClick={() => setTab('manage')}>
                            Sent / Manage
                        </button>
                        <button className={`btn btn-sm ${tab === 'inbox' ? 'btn-primary-custom' : 'btn-outline-secondary'}`} onClick={() => setTab('inbox')}>
                            Inbox ({inbox.length})
                        </button>
                    </div>
                    <div className="row g-2">
                        <div className="col-12 col-md-5">
                            <div className="input-group">
                                <span className="input-group-text bg-light border-end-0"><i className="bi bi-search text-muted" /></span>
                                <input className="form-control border-start-0 ps-0" placeholder="Search title or message…" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
                            </div>
                        </div>
                        {tab === 'manage' && (
                            <div className="col-6 col-md-3">
                                <select className="form-select" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
                                    <option value="all">All statuses</option>
                                    <option value="published">Published</option>
                                    <option value="scheduled">Scheduled</option>
                                    <option value="draft">Draft</option>
                                    <option value="expired">Expired</option>
                                    <option value="cancelled">Cancelled</option>
                                </select>
                            </div>
                        )}
                        <div className="col-6 col-md-2">
                            <select className="form-select" value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })}>
                                <option value="all">All priorities</option>
                                <option value="urgent">Urgent</option>
                                <option value="important">Important</option>
                                <option value="normal">Normal</option>
                                <option value="info">Info</option>
                            </select>
                        </div>
                    </div>
                </div>
            </div>

            <div className="card shadow-sm border-0">
                <div className="card-body p-0">
                    <div className="table-responsive">
                        <table className="table table-hover align-middle mb-0">
                            <thead className="bg-light">
                                <tr>
                                    <th className="ps-4 py-3 text-secondary">Announcement</th>
                                    <th className="py-3 text-secondary">Audience</th>
                                    <th className="py-3 text-secondary">Schedule</th>
                                    <th className="py-3 text-secondary">Status</th>
                                    <th className="pe-4 py-3 text-end text-secondary">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading && tab === 'manage' ? (
                                    <tr><td colSpan={5} className="text-center py-5"><div className="spinner-border text-primary" /></td></tr>
                                ) : shown.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="text-center py-5 text-muted">
                                            <i className="bi bi-megaphone fs-1 d-block mb-2" />
                                            No announcements found
                                        </td>
                                    </tr>
                                ) : shown.map((row) => {
                                    const typeMeta = getAnnouncementType(row.category);
                                    const pri = PRIORITY_STYLE[row.priority] || PRIORITY_STYLE.normal;
                                    return (
                                        <tr key={row.announcement_id} className={String(row.announcement_id) === String(highlightId) ? 'table-success' : ''}>
                                            <td className="ps-4">
                                                <div className="fw-bold d-flex align-items-center gap-2">
                                                    {row.is_pinned && <i className="bi bi-pin-angle-fill" style={{ color: 'var(--accent-orange)' }} />}
                                                    {row.title}
                                                </div>
                                                <div className="d-flex flex-wrap gap-1 mt-1">
                                                    <span className="badge rounded-pill" style={{ background: typeMeta.bg, color: typeMeta.color }}>
                                                        <i className={`bi ${typeMeta.icon} me-1`} />{typeMeta.label}
                                                    </span>
                                                    <span className="badge rounded-pill" style={{ background: pri.bg, color: pri.color }}>{row.priority}</span>
                                                    {row.show_as_popup && <span className="badge bg-light text-dark border">Popup</span>}
                                                    {row.show_as_notification && <span className="badge bg-light text-dark border">Notification</span>}
                                                </div>
                                                <div className="small text-muted mt-1 text-truncate" style={{ maxWidth: 420 }}>{htmlToPlain(row.body)}</div>
                                            </td>
                                            <td>
                                                <div className="small">{row.audience_summary || '—'}</div>
                                                {typeof row.delivered_count === 'number' && tab === 'manage' && (
                                                    <div className="text-muted" style={{ fontSize: 11 }}>{row.delivered_count} notified</div>
                                                )}
                                            </td>
                                            <td className="small text-nowrap">
                                                {row.scheduled_at && <div><i className="bi bi-clock me-1" />{new Date(row.scheduled_at).toLocaleString()}</div>}
                                                {row.starts_at && <div>From {new Date(row.starts_at).toLocaleString()}</div>}
                                                {row.ends_at && <div>Until {new Date(row.ends_at).toLocaleString()}</div>}
                                                {!row.scheduled_at && !row.starts_at && row.created_at && <div>{new Date(row.created_at).toLocaleString()}</div>}
                                            </td>
                                            <td>
                                                <span className={`badge ${STATUS_STYLE[row.status] || 'bg-secondary'}`}>{row.status}</span>
                                                {row.created_by_name && <div className="text-muted mt-1" style={{ fontSize: 11 }}>{row.created_by_name}</div>}
                                            </td>
                                            <td className="pe-4 text-end">
                                                <div className="btn-group">
                                                    <button className="btn btn-sm btn-light text-primary" title="View" onClick={() => setViewing(row)}><i className="bi bi-eye" /></button>
                                                    {tab === 'manage' && canCreate && row.status !== 'cancelled' && (
                                                        <button className="btn btn-sm btn-light text-warning" title="Edit" onClick={() => router.push(`/announcements/edit/${row.announcement_id}`)}><i className="bi bi-pencil" /></button>
                                                    )}
                                                    {tab === 'manage' && canCreate && (row.status === 'draft' || row.status === 'scheduled') && (
                                                        <button className="btn btn-sm btn-light text-success" title="Publish now" onClick={() => publishNow(row.announcement_id)}><i className="bi bi-send-fill" /></button>
                                                    )}
                                                    {tab === 'manage' && canCreate && row.status === 'published' && (
                                                        <button className="btn btn-sm btn-light text-danger" title="Cancel" onClick={() => cancel(row.announcement_id)}><i className="bi bi-x-circle" /></button>
                                                    )}
                                                    {tab === 'manage' && (canDelete || row.status === 'draft') && (
                                                        <button className="btn btn-sm btn-light text-danger" title="Delete" onClick={() => remove(row.announcement_id)}><i className="bi bi-trash" /></button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {viewing && (
                <div className="ann-view-overlay" onClick={() => setViewing(null)}>
                    <div className="ann-view-card" onClick={(e) => e.stopPropagation()}>
                        <div className="d-flex justify-content-between align-items-start mb-3">
                            <div>
                                <div className="badge mb-2" style={{ background: getAnnouncementType(viewing.category).bg, color: getAnnouncementType(viewing.category).color }}>
                                    <i className={`bi ${getAnnouncementType(viewing.category).icon} me-1`} />
                                    {getAnnouncementType(viewing.category).label} · {viewing.priority}
                                </div>
                                <h4 className="fw-bold mb-1" style={{ color: 'var(--primary-dark)' }}>{viewing.title}</h4>
                                <div className="small text-muted">{viewing.created_by_name} {viewing.audience_summary ? `· ${viewing.audience_summary}` : ''}</div>
                            </div>
                            <button className="btn btn-sm btn-light" onClick={() => setViewing(null)}><i className="bi bi-x-lg" /></button>
                        </div>
                        <div className="ann-html-body" dangerouslySetInnerHTML={{ __html: viewing.body || '' }} />
                    </div>
                    <style jsx>{`
                        .ann-view-overlay {
                            position: fixed; inset: 0; background: rgba(15,23,42,.45); z-index: 3500;
                            display: flex; align-items: center; justify-content: center; padding: 16px;
                        }
                        .ann-view-card {
                            background: #fff; border-radius: 16px; width: min(640px, 100%);
                            padding: 22px; box-shadow: 0 20px 50px rgba(0,0,0,.2); max-height: 80vh; overflow: auto;
                        }
                    `}</style>
                </div>
            )}
        </div>
    );
}
