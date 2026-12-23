'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/contexts/AuthContext';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

type AnnouncementPopupItem = {
  announcement_id: number;
  title: string;
  body: string;
};

function hiddenKey(userId: number) {
  return `ann_popup_hidden_${userId}`;
}

function readHidden(userId: number): number[] {
  try {
    const raw = sessionStorage.getItem(hiddenKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map((n) => Number(n)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function writeHidden(userId: number, id: number) {
  const ids = [...new Set([...readHidden(userId), id])];
  sessionStorage.setItem(hiddenKey(userId), JSON.stringify(ids));
}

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
      const hidden = readHidden(user.id);
      const list: AnnouncementPopupItem[] = (data.popups || []).filter(
        (p: AnnouncementPopupItem) => !hidden.includes(p.announcement_id)
      );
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
    writeHidden(user.id, current.announcement_id);
    const nextQueue = queue.filter((q) => q.announcement_id !== current.announcement_id);
    setQueue(nextQueue);
    setIndex(0);
    setBusy(false);
  };

  if (!mounted || !current) return null;

  return createPortal(
    <div className="ann-popup-overlay" role="dialog" aria-modal="true" aria-labelledby="ann-popup-title">
      <div className="ann-popup-card">
        <button
          type="button"
          className="ann-popup-close"
          onClick={dismiss}
          disabled={busy}
          aria-label="Close announcement"
          title="Close"
        >
          <i className="bi bi-x-lg" />
        </button>
        <h3 id="ann-popup-title" className="ann-popup-title">{current.title}</h3>
        <div className="ann-popup-body">
          <div className="ann-html-body" dangerouslySetInnerHTML={{ __html: current.body || '' }} />
        </div>
      </div>
    </div>,
    document.body
  );
}
