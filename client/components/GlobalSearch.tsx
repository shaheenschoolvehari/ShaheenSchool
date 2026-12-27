'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { SEARCH_PAGES } from '@/utils/globalSearchCatalog';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

type Hit = {
    id: string | number;
    title: string;
    subtitle?: string;
    href: string;
    icon: string;
    group: string;
};

type Props = { variant: 'desktop' | 'mobile' };

function scorePage(q: string, label: string, keywords: string) {
    const n = q.toLowerCase();
    const l = label.toLowerCase();
    const k = keywords.toLowerCase();
    if (l === n) return 100;
    if (l.startsWith(n)) return 80;
    if (l.includes(n)) return 60;
    if (k.includes(n)) return 40;
    const parts = n.split(/\s+/).filter(Boolean);
    if (parts.length > 1 && parts.every((p) => l.includes(p) || k.includes(p))) return 50;
    return 0;
}

export function GlobalSearch({ variant }: Props) {
    const router = useRouter();
    const { user, hasPermission } = useAuth();
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [active, setActive] = useState(0);
    const [loading, setLoading] = useState(false);
    const [remote, setRemote] = useState<Hit[]>([]);
    const boxRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const allowedPages = useMemo(
        () => SEARCH_PAGES.filter((p) => !p.permission || hasPermission(p.permission)),
        [hasPermission]
    );

    const pageHits = useMemo(() => {
        const q = query.trim();
        if (q.length < 1) return [];
        return allowedPages
            .map((p) => ({ p, s: scorePage(q, p.label, p.keywords) }))
            .filter((x) => x.s > 0)
            .sort((a, b) => b.s - a.s)
            .slice(0, 8)
            .map((x) => ({
                id: x.p.href,
                title: x.p.label,
                subtitle: x.p.group,
                href: x.p.href,
                icon: x.p.icon,
                group: 'Pages',
            }));
    }, [query, allowedPages]);

    const hits = useMemo(() => {
        const seen = new Set<string>();
        const out: Hit[] = [];
        for (const h of [...pageHits, ...remote]) {
            const key = `${h.group}:${h.href}:${h.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(h);
        }
        return out;
    }, [pageHits, remote]);

    const fetchRemote = useCallback((q: string) => {
        if (!user?.id || q.trim().length < 2) {
            setRemote([]);
            setLoading(false);
            return;
        }
        setLoading(true);
        const params = new URLSearchParams({ q: q.trim(), user_id: String(user.id) });
        if (user.student_id) params.set('student_id', String(user.student_id));
        if (user.family_id) params.set('family_id', String(user.family_id));
        fetch(`${API}/search?${params.toString()}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (!data) { setRemote([]); return; }
                const next: Hit[] = [];
                const push = (arr: any[], group: string, icon: string) => {
                    (arr || []).forEach((item: any) => {
                        next.push({
                            id: item.id,
                            title: item.title,
                            subtitle: item.subtitle,
                            href: item.href,
                            icon,
                            group,
                        });
                    });
                };
                push(data.students, 'Students', 'bi-mortarboard-fill');
                push(data.staff, 'Staff', 'bi-person-badge-fill');
                push(data.users, 'Users', 'bi-person-gear');
                push(data.families, 'Families', 'bi-people-fill');
                push(data.classes, 'Classes', 'bi-building');
                setRemote(next);
            })
            .catch(() => setRemote([]))
            .finally(() => setLoading(false));
    }, [user]);

    useEffect(() => {
        if (timerRef.current) clearTimeout(timerRef.current);
        const q = query.trim();
        if (q.length < 2) {
            setRemote([]);
            setLoading(false);
            return;
        }
        timerRef.current = setTimeout(() => fetchRemote(q), 260);
        return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    }, [query, fetchRemote]);

    useEffect(() => { setActive(0); }, [hits.length, query]);

    useEffect(() => {
        const onDoc = (e: MouseEvent) => {
            if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', onDoc);
        return () => document.removeEventListener('mousedown', onDoc);
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                if (variant === 'mobile') {
                    setMobileOpen(true);
                    setTimeout(() => inputRef.current?.focus(), 40);
                } else {
                    setOpen(true);
                    inputRef.current?.focus();
                }
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [variant]);

    const go = (hit: Hit) => {
        setOpen(false);
        setMobileOpen(false);
        setQuery('');
        setRemote([]);
        router.push(hit.href);
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape') {
            setOpen(false);
            setMobileOpen(false);
            inputRef.current?.blur();
            return;
        }
        if (!hits.length) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => (i + 1) % hits.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => (i - 1 + hits.length) % hits.length);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            go(hits[active] || hits[0]);
        }
    };

    const showPanel = (open || mobileOpen) && query.trim().length > 0;

    const panel = (
        <div className="gs-panel" role="listbox">
            {loading && hits.length === 0 && (
                <div className="gs-empty">Searching…</div>
            )}
            {!loading && hits.length === 0 && query.trim().length > 0 && (
                <div className="gs-empty">No matches for “{query.trim()}” in your access.</div>
            )}
            {hits.map((hit, i) => (
                <button
                    key={`${hit.group}-${hit.id}-${hit.href}`}
                    type="button"
                    className={`gs-row${i === active ? ' is-active' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(hit)}
                >
                    <span className="gs-row-icon"><i className={`bi ${hit.icon}`} /></span>
                    <span className="gs-row-text">
                        <span className="gs-row-title">{hit.title}</span>
                        {hit.subtitle ? <span className="gs-row-sub">{hit.subtitle}</span> : null}
                    </span>
                    <span className="gs-row-kind">{hit.group}</span>
                </button>
            ))}
        </div>
    );

    const field = (
        <div className="gs-field">
            <i className="bi bi-search gs-ico" />
            <input
                ref={inputRef}
                type="search"
                value={query}
                placeholder="Search pages, students, staff, settings…"
                aria-label="Search the school system"
                autoComplete="off"
                onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
                onFocus={() => setOpen(true)}
                onKeyDown={onKeyDown}
            />
            {query ? (
                <button type="button" className="gs-clear" aria-label="Clear search" onClick={() => { setQuery(''); setRemote([]); inputRef.current?.focus(); }}>
                    <i className="bi bi-x-lg" />
                </button>
            ) : (
                <kbd className="gs-kbd">Ctrl K</kbd>
            )}
        </div>
    );

    if (variant === 'mobile') {
        return (
            <div className="gs-mobile-wrap" ref={boxRef}>
                <button
                    type="button"
                    className="gs-mobile-btn"
                    aria-label="Search"
                    onClick={() => {
                        setMobileOpen(true);
                        setOpen(true);
                        setTimeout(() => inputRef.current?.focus(), 50);
                    }}
                >
                    <i className="bi bi-search" />
                </button>
                {mobileOpen && (
                    <div className="gs-mobile-sheet">
                        <div className="gs-mobile-head">
                            {field}
                            <button type="button" className="gs-mobile-close" onClick={() => { setMobileOpen(false); setOpen(false); }}>
                                Cancel
                            </button>
                        </div>
                        {showPanel ? panel : (
                            <div className="gs-empty">Type to search pages and records you can access.</div>
                        )}
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="gs-desktop" ref={boxRef}>
            {field}
            {showPanel ? panel : null}
        </div>
    );
}
