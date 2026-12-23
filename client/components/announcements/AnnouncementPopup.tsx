'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { getAnnouncementType } from '@/components/announcements/announcementMeta';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

type AnnouncementPopupItem = {
  announcement_id: number;
  title: string;
  body: string;
  priority: 'info' | 'normal' | 'important' | 'urgent' | string;
  category: string;
  allow_dismiss: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
  published_at?: string | null;
  created_by_name?: string;
  created_by_role_name?: string;
};

const PRIORITY_META: Record<string, { label: string; color: string; bg: string; icon: string }> = {
  urgent: { label: 'Urgent', color: '#dc2626', bg: '#fef2f2', icon: 'bi-exclamation-octagon-fill' },
  important: { label: 'Important', color: '#c2410c', bg: '#fff7ed', icon: 'bi-exclamation-triangle-fill' },
  normal: { label: 'Notice', color: '#215E61', bg: '#ecfeff', icon: 'bi-megaphone-fill' },
  info: { label: 'Info', color: '#0284c7', bg: '#e0f2fe', icon: 'bi-info-circle-fill' },
};

export function AnnouncementPopup() {
  const { user, isLoggedIn } = useAuth();
  const [queue, setQueue] = useState<AnnouncementPopupItem[]>([]);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);

  const loadPopups = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await fetch(`${API}/announcements/active-popups?user_id=${user.id}`);
      if (!res.ok) return;
      const data = await res.json();
      const list: AnnouncementPopupItem[] = data.popups || [];
      setQueue(list);
      setIndex(0);
    } catch {
      /* silent */
    }
  }, [user?.id]);

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    loadPopups();
    const t = setInterval(loadPopups, 20000);
    return () => clearInterval(t);
  }, [isLoggedIn, user?.id, loadPopups]);

  const current = queue[index] || null;

  const dismiss = async () => {
    if (!current || !user?.id || busy) return;
    setBusy(true);
    try {
      await fetch(`${API}/announcements/${current.announcement_id}/dismiss`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id }),
      });
    } catch {
      /* continue locally even if network fails */
    }
    const nextQueue = queue.filter((q) => q.announcement_id !== current.announcement_id);
    setQueue(nextQueue);
    setIndex(0);
    setBusy(false);
  };

  if (!current) return null;

  const typeMeta = getAnnouncementType(current.category);
  const meta = PRIORITY_META[current.priority] || { label: typeMeta.label, color: typeMeta.color, bg: typeMeta.bg, icon: typeMeta.icon };
  const remaining = queue.length;

  return (
    <div className="ann-popup-overlay" role="dialog" aria-modal="true" aria-labelledby="ann-popup-title">
      <div className="ann-popup-card">
        <div className="ann-popup-hero" style={{ borderTopColor: meta.color }}>
          <div className="ann-popup-hero-row">
            <div className="ann-popup-badge" style={{ background: typeMeta.bg, color: typeMeta.color }}>
              <i className={`bi ${typeMeta.icon}`} />
              {typeMeta.label}
            </div>
            {remaining > 1 && (
              <span className="ann-popup-count">{index + 1} of {remaining}</span>
            )}
          </div>
          <div className="ann-popup-kicker">School Announcement</div>
          <h3 id="ann-popup-title">{current.title}</h3>
          <div className="ann-popup-meta">
            {current.created_by_name && <span><i className="bi bi-person-fill" /> {current.created_by_name}</span>}
            {current.created_by_role_name && <span>{current.created_by_role_name}</span>}
            <span>{typeMeta.label}{current.priority ? ` · ${current.priority}` : ''}</span>
          </div>
        </div>
        <div className="ann-popup-body">
          <div className="ann-html-body" dangerouslySetInnerHTML={{ __html: current.body || '' }} />
          {(current.starts_at || current.ends_at) && (
            <div className="ann-popup-window">
              <i className="bi bi-calendar-range" />
              {current.starts_at ? new Date(current.starts_at).toLocaleString() : 'Now'}
              {' — '}
              {current.ends_at ? new Date(current.ends_at).toLocaleString() : 'No end date'}
            </div>
          )}
        </div>
        <div className="ann-popup-actions">
          <button type="button" className="btn btn-primary-custom px-4" onClick={dismiss} disabled={busy}>
            {busy ? 'Saving…' : remaining > 1 ? 'Got it, next' : 'Got it'}
          </button>
        </div>
      </div>
      <style jsx>{`
        .ann-popup-overlay {
          position: fixed;
          inset: 0;
          z-index: 4000;
          background: rgba(15, 23, 42, 0.55);
          backdrop-filter: blur(6px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 16px;
        }
        .ann-popup-card {
          width: min(560px, 100%);
          background: #fff;
          border-radius: 20px;
          overflow: hidden;
          box-shadow: 0 24px 60px rgba(0,0,0,0.28);
          animation: annPopIn 0.22s ease-out;
        }
        .ann-popup-hero {
          background: linear-gradient(135deg, #1e3644 0%, #195053 100%);
          color: #fff;
          padding: 22px 22px 18px;
          border-top: 6px solid #215E61;
        }
        .ann-popup-hero-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 10px;
        }
        .ann-popup-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          padding: 4px 10px;
          border-radius: 999px;
        }
        .ann-popup-count {
          font-size: 11px;
          color: rgba(255,255,255,0.75);
          font-weight: 600;
        }
        .ann-popup-kicker {
          font-size: 11px;
          letter-spacing: 0.12em;
          text-transform: uppercase;
          opacity: 0.72;
          font-weight: 700;
        }
        .ann-popup-hero h3 {
          font-size: 1.35rem;
          font-weight: 800;
          margin: 6px 0 10px;
          line-height: 1.3;
        }
        .ann-popup-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          font-size: 12px;
          opacity: 0.85;
        }
        .ann-popup-body {
          padding: 20px 22px 8px;
          max-height: min(42vh, 360px);
          overflow-y: auto;
        }
        .ann-popup-body p {
          white-space: pre-wrap;
          color: #334155;
          font-size: 14.5px;
          line-height: 1.55;
          margin: 0;
        }
        .ann-popup-window {
          margin-top: 14px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          padding: 8px 12px;
          font-size: 12px;
          color: #475569;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .ann-popup-actions {
          padding: 16px 22px 20px;
          display: flex;
          justify-content: flex-end;
        }
        @keyframes annPopIn {
          from { transform: translateY(12px) scale(0.98); opacity: 0; }
          to { transform: none; opacity: 1; }
        }
      `}</style>
    </div>
  );
}
