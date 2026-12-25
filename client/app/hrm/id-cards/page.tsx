'use client';

import { useEffect, useMemo, useState } from 'react';
import { IdCardStudio } from '@/components/id-cards/IdCardStudio';
import type { IdCardGroup, SchoolCardInfo } from '@/components/id-cards/types';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

type Employee = {
    employee_id: number;
    first_name: string;
    last_name: string;
    designation?: string;
    department_name?: string;
    status?: string;
    image_url?: string;
};

function mediaUrl(path?: string | null) {
    if (!path) return '';
    if (path.startsWith('data:') || path.startsWith('http')) return path;
    const api = API.replace(/\/$/, '');
    return path.startsWith('/') ? `${api}${path}` : `${api}/${path}`;
}

function fullName(e: Employee) {
    return [e.first_name, e.last_name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export default function EmployeeIdCardsPage() {
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [loading, setLoading] = useState(false);
    const [fetchingList, setFetchingList] = useState(true);
    const [loaded, setLoaded] = useState(false);
    const [school, setSchool] = useState<SchoolCardInfo>({ schoolName: 'School', logoUrl: '' });
    const [filters, setFilters] = useState({ designation: '', keyword: '', status: 'Active' });
    const [applied, setApplied] = useState(filters);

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

        setFetchingList(true);
        fetch(`${API}/hrm/employees`)
            .then(r => r.ok ? r.json() : [])
            .then(setEmployees)
            .catch(() => setEmployees([]))
            .finally(() => setFetchingList(false));
    }, []);

    const designations = useMemo(() => {
        const set = new Set<string>();
        employees.forEach(e => { if (e.designation?.trim()) set.add(e.designation.trim()); });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [employees]);

    const loadCards = () => {
        setLoading(true);
        setApplied({ ...filters });
        setLoaded(true);
        setLoading(false);
    };

    const groups = useMemo<IdCardGroup[]>(() => {
        if (!loaded) return [];
        const kw = applied.keyword.trim().toLowerCase();
        const filtered = employees.filter(e => {
            if (applied.status && (e.status || 'Active') !== applied.status) return false;
            if (applied.designation && (e.designation || '').trim() !== applied.designation) return false;
            if (kw) {
                const blob = `${fullName(e)} ${e.designation || ''} ${e.department_name || ''}`.toLowerCase();
                if (!blob.includes(kw)) return false;
            }
            return true;
        });

        const map = new Map<string, IdCardGroup>();
        for (const e of filtered) {
            const role = (e.designation || '').trim() || 'Unassigned designation';
            const key = role.toLowerCase();
            if (!map.has(key)) {
                map.set(key, {
                    key,
                    title: role,
                    subtitle: e.department_name ? `${e.department_name} · Job role` : 'Job role / designation',
                    people: [],
                });
            }
            map.get(key)!.people.push({
                id: e.employee_id,
                name: fullName(e) || 'Employee',
                subtitle: role,
                photoUrl: mediaUrl(e.image_url),
            });
        }
        const list = Array.from(map.values());
        list.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
        for (const g of list) {
            g.people.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        }
        return list;
    }, [employees, applied, loaded]);

    return (
        <IdCardStudio
            kind="employee"
            title="Employee ID Cards"
            groups={groups}
            loading={fetchingList || loading}
            awaitingLoad={!loaded}
            school={school}
            filters={
                <div className="idc-filters">
                    <div>
                        <label className="form-label small fw-semibold mb-1">Designation</label>
                        <select
                            className="form-select form-select-sm"
                            value={filters.designation}
                            onChange={e => setFilters({ ...filters, designation: e.target.value })}
                        >
                            <option value="">All designations</option>
                            {designations.map(d => <option key={d} value={d}>{d}</option>)}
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
                            <option value="Inactive">Inactive</option>
                        </select>
                    </div>
                    <div>
                        <label className="form-label small fw-semibold mb-1">Search</label>
                        <input
                            className="form-control form-control-sm"
                            placeholder="Name or job role"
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
                            disabled={fetchingList || loading}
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
