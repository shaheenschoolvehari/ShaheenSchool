'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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

export function AnnouncementPopup() {
  const { user, isLoggedIn } = useAuth();
  const [queue, setQueue] = useState<AnnouncementPopupItem[]>([]);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  const loadPopups = useCallback(async () => {
    if (!user?.id) return;
    try {
      const params = new URLSearchParams({ user_id: String(user.id) });
      if (user.student_id) params.append('student_id', String(user.student_id));
      if (user.family_id) params.append('family_id', String(user.family_id));
      const res = await fetch(`${API}/announcements/active-popups?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      const list: AnnouncementPopupItem[] = data.popups || [];
      setQueue(list);
      setIndex((i) => {
        const currentId = queue[i]?.announcement_id;
        if (!currentId) return 0;
        const nextIdx = list.findIndex((n) => n.announcement_id === currentId);
        return nextIdx >= 0 ? nextIdx : 0;
      });
    } catch {
      /* silent */
    }
  }, [user?.id, user?.student_id, user?.family_id]);

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    loadPopups();
    const retry = setTimeout(loadPopups, 2000);
    const interval = setInterval(loadPopups, 12000);
    return () => {
      clearTimeout(retry);
      clearInterval(interval);
    };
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

  if (!mounted || !current) return null;

  const typeMeta = getAnnouncementType(current.category);
  const remaining = queue.length;

  return createPortal(
    <div className="ann-popup-overlay" role="dialog" aria-modal="true" aria-labelledby="ann-popup-title">
      <div className="ann-popup-card">
        <div className="ann-popup-hero" style={{ borderTopColor: typeMeta.color }}>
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
    </div>,
    document.body
  );
}
