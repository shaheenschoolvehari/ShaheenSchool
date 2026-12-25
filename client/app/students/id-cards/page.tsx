'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { IdCardStudio } from '@/components/id-cards/IdCardStudio';
import type { IdCardGroup, SchoolCardInfo } from '@/components/id-cards/types';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

type Student = {
    student_id: number;
    first_name: string;
    last_name: string;
    class_id?: number;
    section_id?: number;
    class_name?: string;
    section_name?: string;
    image_url?: string;
    admission_no?: string;
    status?: string;
};

type ClassItem = { class_id: number; class_name: string };
type SectionItem = { section_id: number; section_name: string; class_id: number };

function mediaUrl(path?: string | null) {
    if (!path) return '';
    if (path.startsWith('data:') || path.startsWith('http')) return path;
    const api = API.replace(/\/$/, '');
    return path.startsWith('/') ? `${api}${path}` : `${api}/${path}`;
}

function fullName(s: Student) {
    return [s.first_name, s.last_name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export default function StudentIdCardsPage() {
    const { user } = useAuth();
    const isClassTeacher = user?.role_name?.toLowerCase() === 'teacher' && user?.incharge_class;

    const [students, setStudents] = useState<Student[]>([]);
    const [classes, setClasses] = useState<ClassItem[]>([]);
    const [sections, setSections] = useState<SectionItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [school, setSchool] = useState<SchoolCardInfo>({ schoolName: 'School', logoUrl: '' });
    const [filters, setFilters] = useState({ class_id: '', section_id: '', keyword: '', status: 'Active' });

    useEffect(() => {
        if (isClassTeacher && user?.incharge_class) {
            setFilters(prev => ({
                ...prev,
                class_id: String(user.incharge_class!.class_id),
                section_id: String(user.incharge_class!.section_id),
            }));
        }
    }, [isClassTeacher, user]);

    useEffect(() => {
        fetch(`${API}/settings`)
            .then(r => r.ok ? r.json() : null)
            .then(d => {
                if (!d) return;
                setSchool({
                    schoolName: d.school_name || 'School',
                    logoUrl: mediaUrl(d.logo_url),
                });
            })
            .catch(() => {});

        fetch(`${API}/academic`)
            .then(r => r.ok ? r.json() : [])
            .then(setClasses)
            .catch(() => {});
    }, []);

    useEffect(() => {
        if (!filters.class_id) { setSections([]); return; }
        fetch(`${API}/academic/sections`)
            .then(r => r.ok ? r.json() : [])
            .then((all: SectionItem[]) => setSections(all.filter(s => s.class_id === Number(filters.class_id))))
            .catch(() => setSections([]));
    }, [filters.class_id]);

    const loadCards = async () => {
        setLoading(true);
        try {
            const q = new URLSearchParams();
            if (filters.class_id) q.set('class_id', filters.class_id);
            if (filters.section_id) q.set('section_id', filters.section_id);
            if (filters.keyword) q.set('keyword', filters.keyword);
            if (filters.status) q.set('status', filters.status);
            const res = await fetch(`${API}/students?${q.toString()}`);
            setStudents(res.ok ? await res.json() : []);
            setLoaded(true);
        } catch {
            setStudents([]);
            setLoaded(true);
        } finally {
            setLoading(false);
        }
    };

    const groups = useMemo<IdCardGroup[]>(() => {
        const map = new Map<string, IdCardGroup & { classId: number; sectionId: number }>();
        for (const s of students) {
            const className = s.class_name || 'Unassigned class';
            const sectionName = s.section_name || 'No section';
            const key = `${s.class_id || 0}-${s.section_id || 0}`;
            if (!map.has(key)) {
                map.set(key, {
                    key,
                    title: className,
                    subtitle: `Section ${sectionName} · Class-Section`,
                    people: [],
                    classId: s.class_id || 0,
                    sectionId: s.section_id || 0,
                });
            }
            map.get(key)!.people.push({
                id: s.student_id,
                name: fullName(s) || 'Student',
                subtitle: `${className} — ${sectionName}`,
                photoUrl: mediaUrl(s.image_url),
                admissionNo: s.admission_no || '',
            });
        }
        const list = Array.from(map.values());
        list.sort((a, b) => a.classId - b.classId || a.sectionId - b.sectionId || a.title.localeCompare(b.title));
        for (const g of list) {
            g.people.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        }
        return list;
    }, [students]);

    const lockClass = Boolean(isClassTeacher);

    return (
        <IdCardStudio
            kind="student"
            title="Student School Cards"
            groups={loaded ? groups : []}
            loading={loading}
            awaitingLoad={!loaded}
            school={school}
            filters={
                <div className="idc-filters">
                    <div>
                        <label className="form-label small fw-semibold mb-1">Class</label>
                        <select
                            className="form-select form-select-sm"
                            value={filters.class_id}
                            disabled={lockClass}
                            onChange={e => setFilters({ ...filters, class_id: e.target.value, section_id: lockClass ? filters.section_id : '' })}
                        >
                            <option value="">All classes</option>
                            {classes.map(c => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="form-label small fw-semibold mb-1">Section</label>
                        <select
                            className="form-select form-select-sm"
                            value={filters.section_id}
                            disabled={lockClass || !filters.class_id}
                            onChange={e => setFilters({ ...filters, section_id: e.target.value })}
                        >
                            <option value="">All sections</option>
                            {sections.map(s => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="form-label small fw-semibold mb-1">Status</label>
                        <select
                            className="form-select form-select-sm"
                            value={filters.status}
                            onChange={e => setFilters({ ...filters, status: e.target.value })}
                        >
                            <option value="Active">Active</option>
                            <option value="">All</option>
                            <option value="Left">Left</option>
                        </select>
                    </div>
                    <div>
                        <label className="form-label small fw-semibold mb-1">Search</label>
                        <input
                            className="form-control form-control-sm"
                            placeholder="Name or admission no"
                            value={filters.keyword}
                            onChange={e => setFilters({ ...filters, keyword: e.target.value })}
                            onKeyDown={e => { if (e.key === 'Enter') loadCards(); }}
                        />
                    </div>
                    <div>
                        <button
                            type="button"
                            className="btn btn-sm px-3"
                            style={{ background: '#215E61', color: '#fff' }}
                            onClick={loadCards}
                            disabled={loading}
                        >
                            <i className="bi bi-search me-1" />
                            {loading ? 'Loading…' : 'Load cards'}
                        </button>
                    </div>
                </div>
            }
        />
    );
}
