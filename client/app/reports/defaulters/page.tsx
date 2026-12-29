'use client';
import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

type AcademicYear = { id: number; year_name: string; is_active: boolean; status: string; start_date?: string; end_date?: string };
type ClassItem = { class_id: number; class_name: string };
type SectionItem = { section_id: number; section_name: string; class_id: number };
type AvailableMonth = { value: string; label: string; months: number[]; year?: number };

type CoveredStudent = {
    student_id: number;
    admission_no: string;
    roll_no?: string;
    student_name: string;
    class_name: string;
    section_name: string;
    monthly_fee: number;
    is_lead?: boolean;
    class_rank?: number;
};

type DefaulterFamily = {
    slip_id: number;
    family_id: string | number;
    family_name: string;
    father_name: string;
    father_phone: string;
    lead_student_id?: number;
    lead_student_name: string;
    lead_admission_no: string;
    lead_class_name?: string;
    lead_section_name?: string;
    lead_class_rank?: number;
    class_name: string;
    children_count: number;
    covered_students: CoveredStudent[];
    pending_months: string[];
    pending_months_count: number;
    due_date?: string | null;
    last_payment_date?: string | null;
    tuition_due: number;
    prev_balance_due: number;
    extra_due: number;
    total_billed_latest: number;
    paid_latest: number;
    paid_in_period: number;
    advance_adjusted: number;
    balance_due: number;
    status: 'unpaid' | 'partial' | 'paid' | 'settled';
};

type DefaulterStudent = {
    row_key: string;
    slip_id: number;
    student_id: number;
    is_lead?: boolean;
    admission_no: string;
    roll_no?: string;
    student_name: string;
    father_name: string;
    father_phone: string;
    family_id: string | number;
    class_name: string;
    class_rank?: number;
    section_name: string;
    children_count: number;
    student_fee_share: number;
    pending_months: string[];
    balance_due: number;
    total_billed_latest: number;
    paid_latest: number;
    status: 'unpaid' | 'partial' | 'paid' | 'settled';
};

type DefaulterSummary = {
    total_defaulter_families: number;
    total_affected_students: number;
    unpaid_families_count: number;
    partial_families_count: number;
    total_balance_due: number;
    total_tuition_due: number;
    total_prev_balance_due: number;
    total_extra_due: number;
    total_billed_latest: number;
    total_paid_in_period: number;
};

const BRAND = {
    dark: '#233D4D',
    teal: '#215E61',
    orange: '#FE7F2D',
    red: '#dc2626',
    amber: '#d97706',
    green: '#16a34a',
};

function fmtPKR(n?: number | null) {
    return 'Rs. ' + Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 0 });
}

function getPktYear(dateStr?: string | null): string | null {
    if (!dateStr) return null;
    const trimmed = String(dateStr).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed.slice(0, 4);
    const d = new Date(trimmed);
    if (isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Karachi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(d).slice(0, 4);
}

function getClassPriorityRank(className?: string | null): number {
    if (!className) return -50;
    const name = String(className).trim().toLowerCase();
    if (name.includes('nursery')) return -1;
    if (name.includes('reception') || name.includes('play') || name.includes('pg') || name.includes('daycare') || name.includes('montessori')) return -2;
    if (name.includes('prep') || name.includes('kg') || name.includes('kindergarten') || name.includes('pre-primary')) return 0;
    const twoDigit = name.match(/\b(1[0-2])(?:st|nd|rd|th)?\b/);
    if (twoDigit) return parseInt(twoDigit[1], 10);
    const oneDigit = name.match(/\b(\d+)(?:st|nd|rd|th)?\b/) || name.match(/(\d+)/);
    if (oneDigit) return parseInt(oneDigit[1], 10);
    if (/\bxii\b/.test(name)) return 12;
    if (/\bxi\b/.test(name)) return 11;
    if (/\bx\b/.test(name)) return 10;
    if (/\bix\b/.test(name)) return 9;
    if (/\bviii\b/.test(name)) return 8;
    if (/\bvii\b/.test(name)) return 7;
    if (/\bvi\b/.test(name)) return 6;
    if (/\bv\b/.test(name)) return 5;
    if (/\biv\b/.test(name)) return 4;
    if (/\biii\b/.test(name)) return 3;
    if (/\bii\b/.test(name)) return 2;
    if (/\bi\b/.test(name)) return 1;
    return -50;
}

function resolveSchoolLogoUrl(raw?: string | null): string {
    const fallback = typeof window !== 'undefined' ? `${window.location.origin}/icon.png` : `${API}/icon.png`;
    if (!raw || !raw.trim()) return fallback;
    const s = raw.trim();
    if (s.startsWith('data:') || s.startsWith('http://') || s.startsWith('https://')) return s;
    return `${API.replace(/\/+$/, '')}/${s.replace(/^\/+/, '')}`;
}

function getDefaulterStatusStyle(status: string) {
    if (status === 'paid') return { background: '#dcfce7', color: '#15803d', border: '#86efac' };
    if (status === 'settled') return { background: '#cffafe', color: '#0e7490', border: '#67e8f9' };
    if (status === 'partial') return { background: '#ffedd5', color: '#c2410c', border: '#fed7aa' };
    return { background: '#fee2e2', color: '#b91c1c', border: '#fca5a5' };
}

function formatClassSec(className?: string | null, sectionName?: string | null): string {
    const cls = (className || '—').trim();
    const sec = (sectionName || '').trim();
    if (!sec || sec === '—') return cls;
    return `${cls} (${sec})`;
}

function getFamilyClassGroup(d: DefaulterFamily): string {
    return (d.lead_class_name || d.covered_students?.[0]?.class_name || 'Other').trim();
}

function getFamilySectionKey(d: DefaulterFamily): string {
    return (d.lead_section_name || d.covered_students?.[0]?.section_name || '').trim();
}

export default function DefaultersReportPage() {
    const now = new Date();
    const [years, setYears] = useState<AcademicYear[]>([]);
    const [academicYearId, setAcademicYearId] = useState<string>('');
    const [classes, setClasses] = useState<ClassItem[]>([]);
    const [sections, setSections] = useState<SectionItem[]>([]);
    const [filteredSections, setFilteredSections] = useState<SectionItem[]>([]);
    const [availableMonths, setAvailableMonths] = useState<AvailableMonth[]>([]);
    const [loadingMonths, setLoadingMonths] = useState<boolean>(true);

    const [periodMode, setPeriodMode] = useState<'single' | 'month_range' | 'date_range' | 'all'>('single');
    const [month, setMonth] = useState<string>('');
    const [rangeFromMonth, setRangeFromMonth] = useState<string>('');
    const [rangeToMonth, setRangeToMonth] = useState<string>('');
    const [fromDate, setFromDate] = useState<string>('');
    const [toDate, setToDate] = useState<string>('');
    const [year, setYear] = useState<string>(String(now.getFullYear()));

    const [classId, setClassId] = useState<string>('');
    const [sectionId, setSectionId] = useState<string>('');
    const [defaulterType, setDefaulterType] = useState<'all' | 'unpaid' | 'partial' | 'all_records'>('all');
    const [minBalance, setMinBalance] = useState<string>('');
    const [sortBy, setSortBy] = useState<'class_desc' | 'balance_desc' | 'name_asc'>('class_desc');
    const [viewMode, setViewMode] = useState<'family' | 'student'>('family');
    const [searchKeyword, setSearchKeyword] = useState<string>('');
    const [remarksColLabel, setRemarksColLabel] = useState<string>('Remarks / Action Notes');

    const [defaulters, setDefaulters] = useState<DefaulterFamily[]>([]);
    const [studentDefaulters, setStudentDefaulters] = useState<DefaulterStudent[]>([]);
    const [summary, setSummary] = useState<DefaulterSummary | null>(null);
    const [schoolInfo, setSchoolInfo] = useState<{ school_name?: string; school_address?: string; phone?: string; logo_url?: string }>({});
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string>('');
    const printRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        fetch(`${API}/academic/years`)
            .then(r => r.json())
            .then((data: AcademicYear[]) => {
                if (Array.isArray(data) && data.length > 0) {
                    setYears(data);
                    const active = data.find(y => y.is_active || y.status === 'active') || data[0];
                    if (active) setAcademicYearId(String(active.id));
                }
            })
            .catch(console.error);
        fetch(`${API}/academic/classes`).then(r => r.json()).then(setClasses).catch(console.error);
        fetch(`${API}/academic/sections`).then(r => r.json()).then(setSections).catch(console.error);
        fetch(`${API}/settings`)
            .then(r => r.json())
            .then(d => {
                if (d && typeof d === 'object') {
                    setSchoolInfo({
                        school_name: d.school_name || '',
                        school_address: d.address || d.school_address || '',
                        phone: d.contact_number || d.phone || '',
                        logo_url: resolveSchoolLogoUrl(d.logo_url)
                    });
                }
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        if (!academicYearId) return;
        setLoadingMonths(true);
        const selYear = years.find(y => String(y.id) === academicYearId);
        const yParam = getPktYear(selYear?.start_date) || year;
        if (yParam) setYear(yParam);

        fetch(`${API}/fee-slips/available-months?academic_year_id=${academicYearId}`)
            .then(r => r.json())
            .then(data => {
                const list: AvailableMonth[] = data.months || [];
                setAvailableMonths(list);
                if (list.length > 0) {
                    const currentM = new Date().getMonth() + 1;
                    const exact = list.find(m => m.months.includes(currentM));
                    const defVal = exact ? exact.value : list[list.length - 1].value;
                    setMonth(defVal);
                    setRangeFromMonth(list[0].value);
                    setRangeToMonth(defVal);
                    const firstItem = list[0];
                    const fM = firstItem.months[0] || 1;
                    const fYStr = firstItem.year ? String(firstItem.year) : (yParam || year);
                    const lItem = list[list.length - 1];
                    const lM = lItem.months[lItem.months.length - 1] || 12;
                    const lYStr = lItem.year ? String(lItem.year) : (yParam || year);
                    const endDays = new Date(parseInt(lYStr, 10), lM, 0).getDate();
                    setFromDate(`${fYStr}-${String(fM).padStart(2, '0')}-01`);
                    setToDate(`${lYStr}-${String(lM).padStart(2, '0')}-${String(endDays).padStart(2, '0')}`);
                } else {
                    setMonth('');
                }
            })
            .catch(() => { setAvailableMonths([]); setMonth(''); })
            .finally(() => setLoadingMonths(false));
    }, [academicYearId, years]);

    useEffect(() => {
        setSectionId('');
        setFilteredSections(classId ? sections.filter(s => s.class_id === Number(classId)) : sections);
    }, [classId, sections]);

    const selectedMonthParam = useMemo(() => {
        if (periodMode === 'single') return month;
        if (periodMode === 'month_range') {
            if (!rangeFromMonth || !rangeToMonth) return month;
            const mNums: number[] = [];
            const idxA = availableMonths.findIndex(m => m.value === rangeFromMonth);
            const idxB = availableMonths.findIndex(m => m.value === rangeToMonth);
            if (idxA !== -1 && idxB !== -1) {
                for (let i = Math.min(idxA, idxB); i <= Math.max(idxA, idxB); i++) {
                    availableMonths[i].months.forEach(n => { if (!mNums.includes(n)) mNums.push(n); });
                }
            } else {
                const a = parseInt(rangeFromMonth.split(',')[0], 10);
                const b = parseInt(rangeToMonth.split(',')[0], 10);
                for (let n = Math.min(a, b); n <= Math.max(a, b); n++) mNums.push(n);
            }
            return mNums.join(',');
        }
        return '';
    }, [periodMode, month, rangeFromMonth, rangeToMonth, availableMonths]);

    const effectiveSingleYear = useMemo(() => {
        const matched = availableMonths.find(m => m.value === month);
        return matched?.year ? String(matched.year) : year;
    }, [availableMonths, month, year]);

    const loadReport = async () => {
        if (periodMode === 'date_range' && (!fromDate || !toDate)) {
            setError('Please select both From Date and To Date');
            return;
        }
        setLoading(true); setError('');
        try {
            const params = new URLSearchParams();
            if (academicYearId) params.append('academic_year_id', academicYearId);
            if (periodMode === 'date_range') {
                if (fromDate) params.append('from_date', fromDate);
                if (toDate) params.append('to_date', toDate);
            } else if (periodMode === 'single') {
                if (selectedMonthParam) params.append('month', selectedMonthParam);
                if (effectiveSingleYear) params.append('year', effectiveSingleYear);
            } else if (periodMode === 'month_range') {
                if (selectedMonthParam) params.append('month', selectedMonthParam);
                if (!academicYearId && year) params.append('year', year);
            }
            if (classId) params.append('class_id', classId);
            if (sectionId) params.append('section_id', sectionId);
            if (defaulterType) params.append('defaulter_type', defaulterType);
            if (minBalance && Number(minBalance) > 0) params.append('min_balance', minBalance);

            const res = await fetch(`${API}/reports/defaulters?${params}`, { cache: 'no-store' });
            if (!res.ok) throw new Error((await res.json()).error || 'Failed to load defaulters');
            const data = await res.json();
            setDefaulters(data.defaulters || []);
            setStudentDefaulters(data.studentDefaulters || []);
            setSummary(data.summary || null);
        } catch (e: any) {
            setError(e.message || 'Error fetching defaulters');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (academicYearId && (periodMode === 'all' || (periodMode === 'single' && month && effectiveSingleYear))) {
            loadReport();
        }
    }, [academicYearId, month, effectiveSingleYear]);

    const activeYearName = years.find(y => String(y.id) === academicYearId)?.year_name || 'All Years';
    const classLabel = classId ? classes.find(c => String(c.class_id) === classId)?.class_name || '' : 'All Classes';
    const secLabel = sectionId ? filteredSections.find(s => String(s.section_id) === sectionId)?.section_name || '' : '';

    const periodTitle = useMemo(() => {
        if (periodMode === 'all') return `All Active Pending Dues (${activeYearName})`;
        if (periodMode === 'date_range') return `${fromDate || '...'} to ${toDate || '...'}`;
        if (periodMode === 'month_range') {
            const fObj = availableMonths.find(m => m.value === rangeFromMonth);
            const tObj = availableMonths.find(m => m.value === rangeToMonth);
            const fLbl = fObj ? `${fObj.label}${fObj.year ? ` ${fObj.year}` : ''}` : rangeFromMonth;
            const tLbl = tObj ? `${tObj.label}${tObj.year ? ` ${tObj.year}` : ''}` : rangeToMonth;
            return `${fLbl} – ${tLbl}`;
        }
        const mObj = availableMonths.find(m => m.value === month);
        const mLbl = mObj?.label || month;
        const mYr = mObj?.year ? String(mObj.year) : effectiveSingleYear;
        return `${mLbl} ${mYr}`;
    }, [periodMode, activeYearName, fromDate, toDate, rangeFromMonth, rangeToMonth, month, effectiveSingleYear, availableMonths]);

    const filteredDefaulters = useMemo(() => {
        const q = searchKeyword.toLowerCase().trim();
        let list = q
            ? defaulters.filter(d =>
                String(d.family_id || '').toLowerCase().includes(q) ||
                (d.father_name || '').toLowerCase().includes(q) ||
                (d.father_phone || '').toLowerCase().includes(q) ||
                (d.lead_student_name || '').toLowerCase().includes(q) ||
                (d.class_name || '').toLowerCase().includes(q) ||
                d.covered_students.some(m => (m.student_name || '').toLowerCase().includes(q) || (m.admission_no || '').toLowerCase().includes(q))
            )
            : [...defaulters];

        const getFamRank = (d: DefaulterFamily) => {
            if (typeof d.lead_class_rank === 'number') return d.lead_class_rank;
            if (d.covered_students?.length) return Math.max(...d.covered_students.map(m => getClassPriorityRank(m.class_name)));
            return getClassPriorityRank(d.lead_class_name || d.class_name);
        };

        if (sortBy === 'class_desc') {
            list.sort((a, b) =>
                (getFamRank(b) - getFamRank(a)) ||
                getFamilySectionKey(a).localeCompare(getFamilySectionKey(b)) ||
                (b.balance_due - a.balance_due) ||
                (a.father_name || '').localeCompare(b.father_name || '')
            );
        } else if (sortBy === 'balance_desc') {
            list.sort((a, b) => b.balance_due - a.balance_due);
        } else {
            list.sort((a, b) => (a.father_name || a.lead_student_name || '').localeCompare(b.father_name || b.lead_student_name || ''));
        }
        return list;
    }, [defaulters, searchKeyword, sortBy]);

    const filteredStudents = useMemo(() => {
        const q = searchKeyword.toLowerCase().trim();
        let list = q
            ? studentDefaulters.filter(r =>
                (r.student_name || '').toLowerCase().includes(q) ||
                (r.admission_no || '').toLowerCase().includes(q) ||
                (r.father_name || '').toLowerCase().includes(q) ||
                (r.father_phone || '').toLowerCase().includes(q) ||
                String(r.family_id || '').toLowerCase().includes(q) ||
                (r.class_name || '').toLowerCase().includes(q)
            )
            : [...studentDefaulters];

        const getStuRank = (r: DefaulterStudent) => typeof r.class_rank === 'number' ? r.class_rank : getClassPriorityRank(r.class_name);

        if (sortBy === 'class_desc') {
            list.sort((a, b) =>
                (getStuRank(b) - getStuRank(a)) ||
                (a.section_name || '').localeCompare(b.section_name || '') ||
                (b.balance_due - a.balance_due) ||
                (a.student_name || '').localeCompare(b.student_name || '')
            );
        } else if (sortBy === 'balance_desc') {
            list.sort((a, b) => b.balance_due - a.balance_due || (a.student_name || '').localeCompare(b.student_name || ''));
        } else {
            list.sort((a, b) => (a.student_name || '').localeCompare(b.student_name || ''));
        }
        return list;
    }, [studentDefaulters, searchKeyword, sortBy]);

    const familyClassCounts = useMemo(() => {
        const m = new Map<string, number>();
        filteredDefaulters.forEach(d => {
            const k = getFamilyClassGroup(d);
            m.set(k, (m.get(k) || 0) + 1);
        });
        return m;
    }, [filteredDefaulters]);

    const studentClassCounts = useMemo(() => {
        const m = new Map<string, number>();
        filteredStudents.forEach(r => {
            const k = (r.class_name || 'Other').trim();
            m.set(k, (m.get(k) || 0) + 1);
        });
        return m;
    }, [filteredStudents]);

    const dedupStudentBalanceTotal = useMemo(() => {
        const seen = new Map<number, number>();
        filteredStudents.forEach(s => { if (!seen.has(s.slip_id)) seen.set(s.slip_id, s.balance_due); });
        let sum = 0;
        seen.forEach(v => { sum += v; });
        return { uniqueSlips: seen.size, totalDue: sum };
    }, [filteredStudents]);

    const handlePrintPDF = () => {
        const win = window.open('', '_blank');
        if (!win) return;
        const remarkHeader = remarksColLabel.trim() || 'Remarks / Action Notes';
        const sName = schoolInfo.school_name || 'Shaheen English Model School';
        const sSub = [schoolInfo.school_address, schoolInfo.phone].filter(Boolean).join(' • ');
        const sLogo = schoolInfo.logo_url || resolveSchoolLogoUrl(null);
        const filterLabel = defaulterType === 'all_records' ? 'ALL' : defaulterType === 'all' ? 'UNPAID + PARTIAL' : defaulterType.toUpperCase();

        const headers = viewMode === 'family'
            ? ['#', 'Family ID', 'Father & Defaulter Children', 'Contact', 'Pending Months', 'Tuition Due', 'Prev. Arrears', 'Paid', 'Balance Due', 'Status', remarkHeader, 'Remarks 2']
            : ['#', 'Adm#', 'Student / Family', 'Father Name', 'Contact', 'Class / Sec', 'Pending Months', 'Fee Share', 'Family Bal Due', 'Status', remarkHeader, 'Remarks 2'];

        const colTotalCount = headers.length;

        const tableRows = viewMode === 'family'
            ? filteredDefaulters.map((d, idx) => {
                const currClass = getFamilyClassGroup(d);
                const prevClass = idx > 0 ? getFamilyClassGroup(filteredDefaulters[idx - 1]) : null;
                const classStartBanner = (sortBy === 'class_desc' && (idx === 0 || currClass !== prevClass))
                    ? `<tr class="class-group-row"><td colspan="${colTotalCount}">${currClass} (${familyClassCounts.get(currClass) || 0} ${((familyClassCounts.get(currClass) || 0) === 1 ? 'Family' : 'Families')})</td></tr>`
                    : '';
                const famPrimaryClsSec = formatClassSec(d.lead_class_name || d.covered_students?.[0]?.class_name, getFamilySectionKey(d));
                return `${classStartBanner}
                <tr>
                    <td style="text-align:center;">${idx + 1}</td>
                    <td style="white-space:nowrap;">
                        <div style="font-weight:700;">${d.family_id}</div>
                        <div style="font-size:9px;color:#475569;font-weight:600;">${famPrimaryClsSec}</div>
                    </td>
                    <td>
                        <strong>${d.father_name || d.family_name || '—'}</strong>
                        <div style="font-size:9.5px;color:#475569;margin-top:2px;">
                            ${d.covered_students.map(m => {
                                const isLead = m.is_lead || Number(m.student_id) === Number(d.lead_student_id);
                                const clsSec = formatClassSec(m.class_name, m.section_name);
                                return isLead
                                    ? `<strong style="font-weight:800;color:#0f172a;">${m.student_name} (${clsSec})</strong>`
                                    : `${m.student_name} (${clsSec})`;
                            }).join(', ')}
                        </div>
                    </td>
                    <td style="white-space:nowrap;">${d.father_phone || '—'}</td>
                    <td>${d.pending_months.join(', ') || '—'}</td>
                    <td style="text-align:right;">${Number(d.tuition_due).toLocaleString()}</td>
                    <td style="text-align:right;">${Number(d.prev_balance_due).toLocaleString()}</td>
                    <td style="text-align:right;">${Number(d.paid_latest).toLocaleString()}</td>
                    <td style="text-align:right;font-weight:800;color:${Number(d.balance_due) > 0 ? '#b91c1c' : '#15803d'};">${Number(d.balance_due).toLocaleString()}</td>
                    <td style="text-align:center;text-transform:uppercase;font-size:9.5px;font-weight:700;color:${getDefaulterStatusStyle(d.status).color};">${d.status}</td>
                    <td style="min-width:115px;height:28px;">&nbsp;</td>
                    <td style="min-width:115px;height:28px;">&nbsp;</td>
                </tr>`;
            }).join('')
            : filteredStudents.map((r, idx) => {
                const currClass = (r.class_name || 'Other').trim();
                const prevClass = idx > 0 ? (filteredStudents[idx - 1].class_name || 'Other').trim() : null;
                const classStartBanner = (sortBy === 'class_desc' && (idx === 0 || currClass !== prevClass))
                    ? `<tr class="class-group-row"><td colspan="${colTotalCount}">${currClass} (${studentClassCounts.get(currClass) || 0} ${((studentClassCounts.get(currClass) || 0) === 1 ? 'Student' : 'Students')})</td></tr>`
                    : '';
                return `${classStartBanner}
                <tr>
                    <td style="text-align:center;">${idx + 1}</td>
                    <td style="white-space:nowrap;">${r.admission_no || '—'}</td>
                    <td>${r.is_lead ? `<strong style="font-weight:800;color:#0f172a;">${r.student_name}</strong>` : `<span>${r.student_name}</span>`}<div style="font-size:9.5px;color:#475569;">Fam: ${r.family_id}</div></td>
                    <td>${r.father_name || '—'}</td>
                    <td style="white-space:nowrap;">${r.father_phone || '—'}</td>
                    <td style="white-space:nowrap;">${formatClassSec(r.class_name, r.section_name)}</td>
                    <td>${r.pending_months.join(', ') || '—'}</td>
                    <td style="text-align:right;">${Number(r.student_fee_share).toLocaleString()}</td>
                    <td style="text-align:right;font-weight:800;color:${Number(r.balance_due) > 0 ? '#b91c1c' : '#15803d'};">${Number(r.balance_due).toLocaleString()}</td>
                    <td style="text-align:center;text-transform:uppercase;font-size:9.5px;font-weight:700;color:${getDefaulterStatusStyle(r.status).color};">${r.status}</td>
                    <td style="min-width:115px;height:28px;">&nbsp;</td>
                    <td style="min-width:115px;height:28px;">&nbsp;</td>
                </tr>`;
            }).join('');

        const totTuition = filteredDefaulters.reduce((s, d) => s + d.tuition_due, 0);
        const totPrev = filteredDefaulters.reduce((s, d) => s + d.prev_balance_due, 0);
        const totPaid = filteredDefaulters.reduce((s, d) => s + d.paid_latest, 0);
        const totDue = viewMode === 'family'
            ? filteredDefaulters.reduce((s, d) => s + d.balance_due, 0)
            : dedupStudentBalanceTotal.totalDue;
        const totShare = filteredStudents.reduce((s, r) => s + r.student_fee_share, 0);

        const grandTotalRow = viewMode === 'family'
            ? `<tr class="grand-total-row">
                <td colspan="5" style="text-align:right;">GRAND TOTAL (${filteredDefaulters.length} families):</td>
                <td style="text-align:right;">${fmtPKR(totTuition)}</td>
                <td style="text-align:right;">${fmtPKR(totPrev)}</td>
                <td style="text-align:right;">${fmtPKR(totPaid)}</td>
                <td style="text-align:right;color:#b91c1c;">${fmtPKR(totDue)}</td>
                <td></td>
                <td></td>
                <td></td>
            </tr>`
            : `<tr class="grand-total-row">
                <td colspan="7" style="text-align:right;">GRAND TOTAL (${dedupStudentBalanceTotal.uniqueSlips} unique vouchers / ${filteredStudents.length} students):</td>
                <td style="text-align:right;">${fmtPKR(totShare)}</td>
                <td style="text-align:right;color:#b91c1c;">${fmtPKR(totDue)}</td>
                <td></td>
                <td></td>
                <td></td>
            </tr>`;

        win.document.write(`
            <html>
            <head>
                <title>Fee Defaulters Report - ${periodTitle}</title>
                <style>
                    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5px; color: #0f172a; margin: 14px; }
                    .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #233D4D; padding-bottom: 8px; margin-bottom: 10px; }
                    .hdr-brand { display: flex; align-items: center; gap: 10px; }
                    .hdr-logo { width: 52px; height: 52px; object-fit: contain; border-radius: 6px; }
                    .hdr h2 { margin: 0; color: #233D4D; font-size: 17px; }
                    .meta { font-size: 10.5px; color: #475569; margin-top: 2px; }
                    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
                    th, td { border: 1px solid #94a3b8; padding: 5px 7px; vertical-align: middle; }
                    th { background: #233D4D; color: #ffffff; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.03em; text-align: left; }
                    tr:nth-child(even) td { background: #f8fafc; }
                    tr.class-group-row td { background: #e2e8f0 !important; color: #0f172a; font-weight: 800; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; padding: 6px 8px; border-top: 2px solid #233D4D; page-break-after: avoid; }
                    tr.grand-total-row td { background: #e2e8f0 !important; font-weight: 800; font-size: 11px; border-top: 2px solid #233D4D; }
                    @media print {
                        @page { size: A4 landscape; margin: 8mm; }
                        body { -webkit-print-color-adjust: exact; margin: 0; }
                        tr { page-break-inside: avoid; }
                    }
                </style>
            </head>
            <body>
                <div class="hdr">
                    <div class="hdr-brand">
                        <img id="schoolLogoImg" class="hdr-logo" src="${sLogo}" alt="School Logo" onerror="this.style.display='none'" />
                        <div>
                            <h2>${sName} — Fee Defaulters Register (${viewMode === 'family' ? 'Family-wise' : 'Student-wise'})</h2>
                            <div class="meta">${sSub ? sSub + ' | ' : ''}Period: <strong>${periodTitle}</strong> | Class: <strong>${classLabel}${secLabel ? ' (' + secLabel + ')' : ''}</strong> | Filter: <strong>${filterLabel}</strong></div>
                        </div>
                    </div>
                    <div style="text-align:right;font-size:10px;color:#475569;">
                        Printed: ${new Date().toLocaleDateString('en-PK')} ${new Date().toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                </div>
                <table>
                    <thead>
                        <tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr>
                    </thead>
                    <tbody>
                        ${tableRows ? tableRows + grandTotalRow : `<tr><td colspan="${headers.length}" style="text-align:center;padding:18px;">No defaulters found.</td></tr>`}
                    </tbody>
                </table>
                <script>
                    (function () {
                        var done = false;
                        function triggerPrint() {
                            if (done) return;
                            done = true;
                            window.print();
                        }
                        var img = document.getElementById('schoolLogoImg');
                        if (!img || img.complete) {
                            setTimeout(triggerPrint, 250);
                        } else {
                            img.onload = function () { setTimeout(triggerPrint, 120); };
                            img.onerror = function () { setTimeout(triggerPrint, 120); };
                            setTimeout(triggerPrint, 1400);
                        }
                    })();
                </script>
            </body>
            </html>
        `);
        win.document.close();
        win.focus();
    };

    const buildExportRows = (): { dataRow: Record<string, string | number>; groupLabel: string }[] => {
        const remarkHeader = remarksColLabel.trim() || 'Remarks / Action Notes';
        if (viewMode === 'student') {
            return filteredStudents.map((r, i) => ({
                groupLabel: (r.class_name || 'Other').trim(),
                dataRow: {
                    '#': i + 1,
                    'Adm#': r.admission_no || '',
                    'Student Name': r.is_lead ? `${r.student_name} [LEAD]` : r.student_name,
                    'Father Name': r.father_name || '',
                    'Contact': r.father_phone || '',
                    'Family ID': String(r.family_id || ''),
                    'Class / Sec': formatClassSec(r.class_name, r.section_name),
                    'Pending Months': r.pending_months.join(', '),
                    'Student Fee Share': r.student_fee_share,
                    'Family Balance Due': r.balance_due,
                    'Status': r.status.toUpperCase(),
                    [remarkHeader]: '',
                    'Remarks 2': '',
                }
            }));
        }
        return filteredDefaulters.map((d, i) => ({
            groupLabel: getFamilyClassGroup(d),
            dataRow: {
                '#': i + 1,
                'Family ID': String(d.family_id),
                'Class / Sec': formatClassSec(d.lead_class_name || d.covered_students?.[0]?.class_name, getFamilySectionKey(d)),
                'Father Name': d.father_name || '',
                'Contact': d.father_phone || '',
                'Covered Students': d.covered_students.map(m => {
                    const isLead = m.is_lead || Number(m.student_id) === Number(d.lead_student_id);
                    const clsSec = formatClassSec(m.class_name, m.section_name);
                    return isLead ? `${m.student_name} (${clsSec}) [LEAD]` : `${m.student_name} (${clsSec})`;
                }).join(', '),
                'Students Count': d.children_count,
                'Pending Months': d.pending_months.join(', '),
                'Tuition Due': d.tuition_due,
                'Prev. Arrears Due': d.prev_balance_due,
                'Extra Due': d.extra_due,
                'Latest Bill': d.total_billed_latest,
                'Paid': d.paid_latest,
                'Balance Due': d.balance_due,
                'Last Payment': d.last_payment_date || '',
                'Status': d.status.toUpperCase(),
                [remarkHeader]: '',
                'Remarks 2': '',
            }
        }));
    };

    const embedLogoInXlsxBuffer = async (xlsxBuffer: ArrayBuffer, logoUrl: string): Promise<Blob> => {
        try {
            const imgRes = await fetch(logoUrl, { cache: 'force-cache' });
            if (!imgRes.ok) throw new Error('logo fetch failed');
            const contentType = (imgRes.headers.get('content-type') || '').toLowerCase();
            const ext = contentType.includes('jpeg') || contentType.includes('jpg') || /\.jpe?g(\?|$)/i.test(logoUrl) ? 'jpeg' : 'png';
            const imgBytes = await imgRes.arrayBuffer();

            const zip = await JSZip.loadAsync(xlsxBuffer);
            zip.file(`xl/media/logo.${ext}`, imgBytes);

            zip.file(
                'xl/drawings/drawing1.xml',
                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/spreadsheetml/2006/drawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <xdr:oneCellAnchor>
    <xdr:from><xdr:col>0</xdr:col><xdr:colOff>38100</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>25400</xdr:rowOff></xdr:from>
    <xdr:ext cx="647700" cy="647700"/>
    <xdr:pic>
      <xdr:nvPicPr>
        <xdr:cNvPr id="2" name="SchoolLogo"/>
        <xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>
      </xdr:nvPicPr>
      <xdr:blipFill>
        <a:blip r:embed="rId1"/>
        <a:stretch><a:fillRect/></a:stretch>
      </xdr:blipFill>
      <xdr:spPr>
        <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="647700" cy="647700"/></xdr:xfrm>
        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      </xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:oneCellAnchor>
</xdr:wsDr>`
            );

            zip.file(
                'xl/drawings/_rels/drawing1.xml.rels',
                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.${ext}"/>
</Relationships>`
            );

            zip.file(
                'xl/worksheets/_rels/sheet1.xml.rels',
                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>
</Relationships>`
            );

            const ctXml = await zip.file('[Content_Types].xml')?.async('string');
            if (ctXml && !ctXml.includes('/xl/drawings/drawing1.xml')) {
                zip.file(
                    '[Content_Types].xml',
                    ctXml.replace(
                        '</Types>',
                        '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>'
                    )
                );
            }

            const sheetXml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
            if (sheetXml && !sheetXml.includes('<drawing ')) {
                const updatedSheet = sheetXml.includes('<extLst')
                    ? sheetXml.replace('<extLst', '<drawing r:id="rId1"/><extLst')
                    : sheetXml.replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>');
                zip.file('xl/worksheets/sheet1.xml', updatedSheet);
            }

            return await zip.generateAsync({
                type: 'blob',
                mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            });
        } catch {
            return new Blob([xlsxBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        }
    };

    const handleExportExcel = async () => {
        const items = buildExportRows();
        if (!items.length) return;
        const headers = Object.keys(items[0].dataRow);
        const sName = schoolInfo.school_name || 'Shaheen English Model School';
        const sSub = [schoolInfo.school_address, schoolInfo.phone].filter(Boolean).join(' | ');
        const sLogo = schoolInfo.logo_url || resolveSchoolLogoUrl(null);
        const filterLabel = defaulterType === 'all_records' ? 'ALL' : defaulterType === 'all' ? 'UNPAID + PARTIAL' : defaulterType.toUpperCase();
        const countsMap = viewMode === 'family' ? familyClassCounts : studentClassCounts;

        const bodyRows: (string | number)[][] = [];
        items.forEach((item, idx) => {
            if (sortBy === 'class_desc' && (idx === 0 || item.groupLabel !== items[idx - 1].groupLabel)) {
                const cnt = countsMap.get(item.groupLabel) || 0;
                const grpRow = Array(headers.length).fill('');
                grpRow[1] = `CLASS: ${item.groupLabel} (${cnt} ${viewMode === 'family' ? (cnt === 1 ? 'Family' : 'Families') : (cnt === 1 ? 'Student' : 'Students')})`;
                bodyRows.push(grpRow);
            }
            bodyRows.push(headers.map(h => item.dataRow[h]));
        });

        const totalRow: (string | number)[] = viewMode === 'family'
            ? [
                '',
                `GRAND TOTAL (${filteredDefaulters.length} Families)`,
                '', '', '', '',
                filteredDefaulters.reduce((s, d) => s + d.children_count, 0),
                '',
                filteredDefaulters.reduce((s, d) => s + d.tuition_due, 0),
                filteredDefaulters.reduce((s, d) => s + d.prev_balance_due, 0),
                filteredDefaulters.reduce((s, d) => s + d.extra_due, 0),
                filteredDefaulters.reduce((s, d) => s + d.total_billed_latest, 0),
                filteredDefaulters.reduce((s, d) => s + d.paid_latest, 0),
                filteredDefaulters.reduce((s, d) => s + d.balance_due, 0),
                '', '', '', ''
            ]
            : [
                '',
                `GRAND TOTAL (${dedupStudentBalanceTotal.uniqueSlips} Unique Vouchers / ${filteredStudents.length} Students)`,
                '', '', '', '', '', '',
                filteredStudents.reduce((s, r) => s + r.student_fee_share, 0),
                dedupStudentBalanceTotal.totalDue,
                '', '', ''
            ];

        const aoa: (string | number)[][] = [
            ['', sName],
            ['', `Fee Defaulters Register (${viewMode === 'family' ? 'Family-wise' : 'Student-wise'})`],
            ['', `${sSub ? sSub + ' | ' : ''}Period: ${periodTitle} | Class: ${classLabel}${secLabel ? ' (' + secLabel + ')' : ''} | Filter: ${filterLabel}`],
            [],
            headers,
            ...bodyRows,
            totalRow
        ];

        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!rows'] = [{ hpt: 22 }, { hpt: 18 }, { hpt: 18 }, { hpt: 8 }];
        ws['!cols'] = headers.map((h, i) => ({
            wch: i === 0 ? 11 : Math.max(h.length + 2, h.includes('Covered') ? 44 : h.includes('Name') || h.includes('Remarks') ? 22 : 14)
        }));

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Defaulters');
        const rawBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
        const blob = await embedLogoInXlsxBuffer(rawBuf, sLogo);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Defaulters_Report_${viewMode}_${periodMode}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const handleExportCSV = () => {
        const items = buildExportRows();
        if (!items.length) return;
        const headers = Object.keys(items[0].dataRow);
        const sName = schoolInfo.school_name || 'Shaheen English Model School';
        const sLogo = schoolInfo.logo_url || resolveSchoolLogoUrl(null);
        const countsMap = viewMode === 'family' ? familyClassCounts : studentClassCounts;
        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

        const bodyLines: string[] = [];
        items.forEach((item, idx) => {
            if (sortBy === 'class_desc' && (idx === 0 || item.groupLabel !== items[idx - 1].groupLabel)) {
                const cnt = countsMap.get(item.groupLabel) || 0;
                const grpRow = Array(headers.length).fill('');
                grpRow[1] = `CLASS: ${item.groupLabel} (${cnt} ${viewMode === 'family' ? (cnt === 1 ? 'Family' : 'Families') : (cnt === 1 ? 'Student' : 'Students')})`;
                bodyLines.push(grpRow.map(esc).join(','));
            }
            bodyLines.push(headers.map(h => esc(item.dataRow[h])).join(','));
        });

        const totalRow: (string | number)[] = viewMode === 'family'
            ? [
                '',
                `GRAND TOTAL (${filteredDefaulters.length} Families)`,
                '', '', '', '',
                filteredDefaulters.reduce((s, d) => s + d.children_count, 0),
                '',
                filteredDefaulters.reduce((s, d) => s + d.tuition_due, 0),
                filteredDefaulters.reduce((s, d) => s + d.prev_balance_due, 0),
                filteredDefaulters.reduce((s, d) => s + d.extra_due, 0),
                filteredDefaulters.reduce((s, d) => s + d.total_billed_latest, 0),
                filteredDefaulters.reduce((s, d) => s + d.paid_latest, 0),
                filteredDefaulters.reduce((s, d) => s + d.balance_due, 0),
                '', '', '', ''
            ]
            : [
                '',
                `GRAND TOTAL (${dedupStudentBalanceTotal.uniqueSlips} Unique Vouchers / ${filteredStudents.length} Students)`,
                '', '', '', '', '', '',
                filteredStudents.reduce((s, r) => s + r.student_fee_share, 0),
                dedupStudentBalanceTotal.totalDue,
                '', '', ''
            ];

        const metaLines = [
            [sName, `Period: ${periodTitle}`, `Class: ${classLabel}${secLabel ? ' (' + secLabel + ')' : ''}`, `Logo: ${sLogo}`].map(esc).join(','),
            ''
        ];
        const csv = [
            ...metaLines,
            headers.map(esc).join(','),
            ...bodyLines,
            totalRow.map(esc).join(',')
        ].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Defaulters_Report_${viewMode}_${periodMode}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div style={{ minHeight: '100vh', background: '#f4f7f6', padding: '0 0 48px' }}>
            {/* Top Executive Hero */}
            <div style={{
                background: 'linear-gradient(135deg, #233D4D 0%, #7f1d1d 100%)',
                padding: '22px 26px',
                borderRadius: '0 0 22px 22px',
                color: '#fff',
                marginBottom: 22,
                boxShadow: '0 6px 20px rgba(127, 29, 29, 0.2)'
            }}>
                <div className="d-flex justify-content-between align-items-center flex-wrap gap-3">
                    <div className="d-flex align-items-center gap-3">
                        <div style={{
                            width: 46, height: 46, borderRadius: 14, background: 'rgba(255,255,255,0.14)',
                            border: '1.5px solid rgba(255,255,255,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}>
                            <i className="bi bi-exclamation-diamond-fill" style={{ fontSize: 22, color: '#fca5a5' }} />
                        </div>
                        <div>
                            <h1 style={{ fontSize: 'clamp(1.2rem, 3vw, 1.45rem)', fontWeight: 800, margin: 0 }}>
                                Fee Defaulters &amp; Recovery Report
                            </h1>
                            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.78)', marginTop: 2 }}>
                                Unpaid &amp; partial accounts by month or custom date range with printable Remarks sheet
                            </div>
                        </div>
                    </div>
                    <span className="badge rounded-pill bg-white text-dark px-3 py-2 shadow-sm" style={{ fontSize: 12.5, fontWeight: 700 }}>
                        <i className="bi bi-mortarboard-fill me-1.5" style={{ color: BRAND.teal }} />
                        Academic Year: {activeYearName}
                    </span>
                </div>
            </div>

            <div style={{ padding: '0 22px' }}>
                {/* Filter Card */}
                <div style={{
                    background: '#fff', borderRadius: 18, border: '1px solid #e2e8f0',
                    boxShadow: '0 2px 14px rgba(0,0,0,0.04)', overflow: 'hidden', marginBottom: 20
                }}>
                    <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10,
                        padding: '13px 20px', borderBottom: '1px solid #f1f5f9', background: '#fafcff'
                    }}>
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                            <span style={{ fontWeight: 700, fontSize: 14, color: BRAND.dark }}>
                                <i className="bi bi-funnel-fill me-2" style={{ color: BRAND.orange }} />Defaulters Filters
                            </span>
                            <div className="btn-group btn-group-sm ms-sm-2" role="group" style={{ background: '#e2e8f0', padding: 3, borderRadius: 10 }}>
                                {[
                                    { id: 'single', label: 'Single Month' },
                                    { id: 'month_range', label: 'Month Range' },
                                    { id: 'date_range', label: 'Custom Date Range' },
                                    { id: 'all', label: 'All Active Dues' },
                                ].map(pm => (
                                    <button
                                        key={pm.id}
                                        type="button"
                                        className="btn btn-sm fw-bold"
                                        style={{
                                            borderRadius: 8, fontSize: 11, padding: '3px 10px', border: 'none',
                                            background: periodMode === pm.id ? '#b91c1c' : 'transparent',
                                            color: periodMode === pm.id ? '#fff' : '#475569'
                                        }}
                                        onClick={() => setPeriodMode(pm.id as 'single' | 'month_range' | 'date_range' | 'all')}
                                    >
                                        {pm.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="d-flex align-items-center gap-2">
                            <label className="small fw-bold text-muted mb-0" style={{ fontSize: 10.5, textTransform: 'uppercase' }}>Blank PDF Column Header:</label>
                            <input
                                type="text"
                                className="form-control form-control-sm"
                                style={{ width: 190, borderRadius: 8, fontSize: 11.5 }}
                                value={remarksColLabel}
                                onChange={e => setRemarksColLabel(e.target.value)}
                                placeholder="Remarks / Action Notes"
                            />
                        </div>
                    </div>

                    <div style={{ padding: '16px 20px' }}>
                        <div className="row g-2 g-md-3 align-items-end">
                            <div className="col-6 col-md-2">
                                <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>Academic Year</label>
                                <select className="form-select form-select-sm fw-bold" value={academicYearId} onChange={e => setAcademicYearId(e.target.value)} style={{ borderRadius: 10 }}>
                                    {years.map(y => (
                                        <option key={y.id} value={y.id}>{y.year_name} {y.is_active || y.status === 'active' ? '(Active)' : ''}</option>
                                    ))}
                                </select>
                            </div>

                            {periodMode === 'single' && (
                                <div className="col-6 col-md-2">
                                    <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>Month</label>
                                    <select className="form-select form-select-sm fw-semibold" value={month} onChange={e => setMonth(e.target.value)} disabled={loadingMonths || availableMonths.length === 0} style={{ borderRadius: 10 }}>
                                        {availableMonths.length > 0 ? availableMonths.map(m => <option key={`${m.value}-${m.year || ''}`} value={m.value}>{m.label}{m.year ? ` (${m.year})` : ''}</option>) : <option value="">No Slips</option>}
                                    </select>
                                </div>
                            )}

                            {periodMode === 'month_range' && (
                                <>
                                    <div className="col-6 col-md-2">
                                        <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>From Month</label>
                                        <select className="form-select form-select-sm fw-semibold" value={rangeFromMonth} onChange={e => setRangeFromMonth(e.target.value)} style={{ borderRadius: 10 }}>
                                            {availableMonths.map(m => <option key={`${m.value}-${m.year || ''}`} value={m.value}>{m.label}{m.year ? ` (${m.year})` : ''}</option>)}
                                        </select>
                                    </div>
                                    <div className="col-6 col-md-2">
                                        <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>To Month</label>
                                        <select className="form-select form-select-sm fw-semibold" value={rangeToMonth} onChange={e => setRangeToMonth(e.target.value)} style={{ borderRadius: 10 }}>
                                            {availableMonths.map(m => <option key={`${m.value}-${m.year || ''}`} value={m.value}>{m.label}{m.year ? ` (${m.year})` : ''}</option>)}
                                        </select>
                                    </div>
                                </>
                            )}

                            {periodMode === 'date_range' && (
                                <>
                                    <div className="col-6 col-md-2">
                                        <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>From Date</label>
                                        <input type="date" className="form-control form-control-sm" value={fromDate} onChange={e => setFromDate(e.target.value)} style={{ borderRadius: 10 }} />
                                    </div>
                                    <div className="col-6 col-md-2">
                                        <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>To Date</label>
                                        <input type="date" className="form-control form-control-sm" value={toDate} onChange={e => setToDate(e.target.value)} style={{ borderRadius: 10 }} />
                                    </div>
                                </>
                            )}

                            <div className="col-6 col-md-1.5" style={{ flex: '1 1 115px' }}>
                                <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>Class</label>
                                <select className="form-select form-select-sm" value={classId} onChange={e => setClassId(e.target.value)} style={{ borderRadius: 10 }}>
                                    <option value="">All Classes</option>
                                    {classes.map(c => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                                </select>
                            </div>
                            <div className="col-6 col-md-1.5" style={{ flex: '1 1 100px' }}>
                                <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>Section</label>
                                <select className="form-select form-select-sm" value={sectionId} onChange={e => setSectionId(e.target.value)} disabled={!classId} style={{ borderRadius: 10 }}>
                                    <option value="">All</option>
                                    {filteredSections.map(s => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                                </select>
                            </div>
                            <div className="col-6 col-md-1.5" style={{ flex: '1 1 120px' }}>
                                <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>Type</label>
                                <select className="form-select form-select-sm" value={defaulterType} onChange={e => setDefaulterType(e.target.value as 'all' | 'unpaid' | 'partial' | 'all_records')} style={{ borderRadius: 10 }}>
                                    <option value="all">Unpaid + Partial</option>
                                    <option value="unpaid">Unpaid Only</option>
                                    <option value="partial">Partial Only</option>
                                    <option value="all_records">All</option>
                                </select>
                            </div>
                            <div className="col-6 col-md-1.5" style={{ flex: '1 1 100px' }}>
                                <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>Min Due (Rs)</label>
                                <input type="number" className="form-control form-control-sm" placeholder="e.g. 500" value={minBalance} onChange={e => setMinBalance(e.target.value)} style={{ borderRadius: 10 }} />
                            </div>
                            <div className="col-12 col-md-2">
                                <button
                                    className="btn btn-sm w-100 fw-bold shadow-sm"
                                    style={{ background: 'linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)', color: '#fff', borderRadius: 10, height: 33, border: 'none' }}
                                    onClick={loadReport}
                                    disabled={loading}
                                >
                                    {loading ? <span className="spinner-border spinner-border-sm me-1" /> : <i className="bi bi-search me-1" />}
                                    Load Defaulters
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                {error && <div className="alert alert-danger rounded-3 py-2 mb-3">{error}</div>}

                {/* KPI Strip */}
                {summary && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 12, marginBottom: 18 }}>
                        {[
                            { label: 'Total Balance Due', val: fmtPKR(summary.total_balance_due), accent: BRAND.red, sub: 'Net receivable balance', icon: 'bi-exclamation-circle-fill' },
                            { label: 'Defaulter Families', val: summary.total_defaulter_families, accent: BRAND.dark, sub: `${summary.total_affected_students} Affected Students`, icon: 'bi-houses-fill' },
                            { label: 'Unpaid / Partial', val: `${summary.unpaid_families_count} / ${summary.partial_families_count}`, accent: BRAND.orange, sub: 'Zero pay vs partial', icon: 'bi-clock-history' },
                            { label: 'Tuition Pending', val: fmtPKR(summary.total_tuition_due), accent: BRAND.teal, sub: 'Current monthly tuition due', icon: 'bi-mortarboard-fill' },
                            { label: 'Prev. Arrears Due', val: fmtPKR(summary.total_prev_balance_due), accent: BRAND.amber, sub: 'Carried forward balance', icon: 'bi-arrow-repeat' },
                            { label: 'Extra Charges Due', val: fmtPKR(summary.total_extra_due), accent: '#0284c7', sub: 'Unpaid extra heads', icon: 'bi-stars' },
                        ].map(k => (
                            <div key={k.label} style={{
                                background: '#fff', borderRadius: 15, padding: '14px 16px',
                                border: '1px solid #f1f5f9', borderLeft: `4px solid ${k.accent}`,
                                boxShadow: '0 2px 10px rgba(0,0,0,0.04)'
                            }}>
                                <div className="d-flex justify-content-between align-items-center mb-1">
                                    <span style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{k.label}</span>
                                    <i className={`bi ${k.icon}`} style={{ color: k.accent, fontSize: 14 }} />
                                </div>
                                <div style={{ fontSize: typeof k.val === 'number' ? 22 : 17, fontWeight: 800, color: '#0f172a' }}>{k.val}</div>
                                <div style={{ fontSize: 10.5, color: '#94a3b8' }}>{k.sub}</div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Main Table Card */}
                <div ref={printRef} style={{
                    background: '#fff', borderRadius: 18, border: '1px solid #e2e8f0',
                    boxShadow: '0 2px 16px rgba(0,0,0,0.05)', overflow: 'hidden'
                }}>
                    <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10,
                        padding: '14px 20px', borderBottom: '1px solid #f1f5f9', background: '#fafcff'
                    }}>
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                            <span style={{ fontWeight: 800, fontSize: 14, color: BRAND.dark }}>
                                Defaulters List {periodTitle}
                            </span>
                            <div className="btn-group btn-group-sm" style={{ background: '#e2e8f0', padding: 3, borderRadius: 10 }}>
                                <button
                                    type="button"
                                    className="btn btn-sm fw-bold"
                                    style={{
                                        borderRadius: 8, fontSize: 11.5, padding: '4px 12px', border: 'none',
                                        background: viewMode === 'family' ? BRAND.dark : 'transparent',
                                        color: viewMode === 'family' ? '#fff' : '#475569'
                                    }}
                                    onClick={() => setViewMode('family')}
                                >
                                    <i className="bi bi-houses me-1" />Family-wise ({filteredDefaulters.length})
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-sm fw-bold"
                                    style={{
                                        borderRadius: 8, fontSize: 11.5, padding: '4px 12px', border: 'none',
                                        background: viewMode === 'student' ? BRAND.dark : 'transparent',
                                        color: viewMode === 'student' ? '#fff' : '#475569'
                                    }}
                                    onClick={() => setViewMode('student')}
                                >
                                    <i className="bi bi-people me-1" />Student-wise ({filteredStudents.length})
                                </button>
                            </div>
                        </div>

                        <div className="d-flex align-items-center gap-2 flex-wrap">
                            <select className="form-select form-select-sm" style={{ width: 195, borderRadius: 9, fontSize: 11.5 }} value={sortBy} onChange={e => setSortBy(e.target.value as 'class_desc' | 'balance_desc' | 'name_asc')}>
                                <option value="class_desc">Sort: Class Priority (High → Low)</option>
                                <option value="balance_desc">Sort: Highest Due</option>
                                <option value="name_asc">Sort: Name A–Z</option>
                            </select>
                            <button className="btn btn-danger btn-sm fw-bold d-flex align-items-center gap-1" style={{ borderRadius: 9, fontSize: 11.5 }} onClick={handlePrintPDF} disabled={filteredDefaulters.length === 0}>
                                <i className="bi bi-printer-fill" /> Print / PDF (with Remarks)
                            </button>
                            <button className="btn btn-outline-success btn-sm fw-bold d-flex align-items-center gap-1" style={{ borderRadius: 9, fontSize: 11.5 }} onClick={handleExportExcel} disabled={filteredDefaulters.length === 0}>
                                <i className="bi bi-file-earmark-excel" /> Excel
                            </button>
                            <button className="btn btn-outline-secondary btn-sm fw-bold d-flex align-items-center gap-1" style={{ borderRadius: 9, fontSize: 11.5 }} onClick={handleExportCSV} disabled={filteredDefaulters.length === 0}>
                                <i className="bi bi-filetype-csv" /> CSV
                            </button>
                            <div className="input-group input-group-sm" style={{ width: 220 }}>
                                <span className="input-group-text bg-light border-end-0"><i className="bi bi-search text-muted" /></span>
                                <input type="text" className="form-control bg-light border-start-0" placeholder="Search family / student / phone..." value={searchKeyword} onChange={e => setSearchKeyword(e.target.value)} />
                            </div>
                        </div>
                    </div>

                    {loading ? (
                        <div className="text-center p-5">
                            <div className="spinner-border text-danger" />
                            <div className="text-muted small mt-2 fw-semibold">Loading defaulters...</div>
                        </div>
                    ) : (viewMode === 'family' ? filteredDefaulters.length === 0 : filteredStudents.length === 0) ? (
                        <div className="text-center p-5 text-muted">
                            <i className="bi bi-check-circle fs-1 text-success d-block mb-2" />
                            No defaulters found for <strong>{periodTitle}</strong>.
                        </div>
                    ) : viewMode === 'family' ? (
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0" style={{ fontSize: 12.2, minWidth: 1120 }}>
                                <thead>
                                    <tr>
                                        {['#', 'Family ID', 'Father & Covered Students', 'Contact', 'Pending Months'].map(h => (
                                            <th key={h} style={{ background: BRAND.dark, color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                                        ))}
                                        <th style={{ background: '#1a4a5e', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', textAlign: 'right' }}>Tuition Due</th>
                                        <th style={{ background: '#1a4a5e', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', textAlign: 'right' }}>Prev. Arrears</th>
                                        <th style={{ background: '#1a4a5e', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', textAlign: 'right' }}>Extra Due</th>
                                        <th style={{ background: BRAND.dark, color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', textAlign: 'right' }}>Paid</th>
                                        <th style={{ background: '#991b1b', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', textAlign: 'right' }}>Balance Due</th>
                                        <th style={{ background: BRAND.dark, color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', textAlign: 'center' }}>Status</th>
                                        <th style={{ background: '#334155', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', minWidth: 140 }}>{remarksColLabel || 'Remarks / Action Notes'}</th>
                                        <th style={{ background: '#334155', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', minWidth: 140 }}>Remarks 2</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredDefaulters.flatMap((d, idx) => {
                                        const currClass = getFamilyClassGroup(d);
                                        const prevClass = idx > 0 ? getFamilyClassGroup(filteredDefaulters[idx - 1]) : null;
                                        const rowsOut: ReactNode[] = [];
                                        if (sortBy === 'class_desc' && (idx === 0 || currClass !== prevClass)) {
                                            const cnt = familyClassCounts.get(currClass) || 0;
                                            rowsOut.push(
                                                <tr key={`fgrp-${currClass}-${idx}`} style={{ background: '#e2e8f0' }}>
                                                    <td colSpan={13} style={{ padding: '7px 12px', fontWeight: 800, color: '#0f172a', fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.04em', borderTop: '2px solid #233D4D' }}>
                                                        <i className="bi bi-mortarboard-fill me-2" style={{ color: BRAND.teal }} />
                                                        {currClass} <span className="ms-1 text-muted" style={{ fontSize: 11, fontWeight: 600 }}>({cnt} {cnt === 1 ? 'Family' : 'Families'})</span>
                                                    </td>
                                                </tr>
                                            );
                                        }
                                        const famClsSec = formatClassSec(d.lead_class_name || d.covered_students?.[0]?.class_name, getFamilySectionKey(d));
                                        rowsOut.push(
                                        <tr key={d.slip_id} style={{ background: idx % 2 === 0 ? '#fff' : '#f8fafc' }}>
                                            <td style={{ padding: '9px 12px', color: '#94a3b8', fontSize: 11 }}>{idx + 1}</td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>
                                                <div style={{ fontWeight: 700, color: '#0f172a' }}>{d.family_id}</div>
                                                <div style={{ fontSize: 10, color: BRAND.teal, fontWeight: 700 }}>{famClsSec}</div>
                                                <div style={{ fontSize: 10, color: '#64748b' }}>Slip #{d.slip_id} · {d.children_count} {d.children_count > 1 ? 'kids' : 'kid'}</div>
                                            </td>
                                            <td style={{ padding: '9px 12px', minWidth: 230 }}>
                                                <div style={{ fontWeight: 700, color: '#1e293b' }}>{d.father_name || d.family_name}</div>
                                                <div className="d-flex flex-wrap gap-1 mt-1">
                                                    {d.covered_students.map(m => {
                                                        const isLead = m.is_lead || Number(m.student_id) === Number(d.lead_student_id);
                                                        return (
                                                            <span key={m.student_id} style={{
                                                                fontSize: 10,
                                                                fontWeight: isLead ? 800 : 400,
                                                                background: isLead ? '#e2e8f0' : '#f1f5f9',
                                                                color: isLead ? '#0f172a' : '#475569',
                                                                padding: '1px 6px',
                                                                borderRadius: 6,
                                                                border: isLead ? '1px solid #94a3b8' : '1px solid #e2e8f0'
                                                            }}>
                                                                {m.student_name} <span style={{ color: isLead ? '#334155' : '#64748b', fontWeight: isLead ? 700 : 400 }}>({formatClassSec(m.class_name, m.section_name)})</span>
                                                            </span>
                                                        );
                                                    })}
                                                </div>
                                            </td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap', color: '#334155', fontWeight: 600 }}>{d.father_phone || '—'}</td>
                                            <td style={{ padding: '9px 12px', fontSize: 11 }}>
                                                <div className="d-flex flex-wrap gap-1">
                                                    {d.pending_months.map(pm => (
                                                        <span key={pm} className="badge" style={{ background: '#fee2e2', color: '#991b1b', fontSize: 10 }}>{pm}</span>
                                                    ))}
                                                </div>
                                                {d.last_payment_date && <div style={{ fontSize: 9.5, color: '#64748b', marginTop: 2 }}>Last pay: {d.last_payment_date}</div>}
                                            </td>
                                            <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 600 }}>{fmtPKR(d.tuition_due)}</td>
                                            <td style={{ padding: '9px 12px', textAlign: 'right', color: d.prev_balance_due > 0 ? BRAND.amber : '#cbd5e1', fontWeight: d.prev_balance_due > 0 ? 700 : 400 }}>
                                                {d.prev_balance_due > 0 ? fmtPKR(d.prev_balance_due) : '—'}
                                            </td>
                                            <td style={{ padding: '9px 12px', textAlign: 'right', color: d.extra_due > 0 ? '#0369a1' : '#cbd5e1', fontWeight: d.extra_due > 0 ? 700 : 400 }}>
                                                {d.extra_due > 0 ? fmtPKR(d.extra_due) : '—'}
                                            </td>
                                            <td style={{ padding: '9px 12px', textAlign: 'right', color: BRAND.green, fontWeight: 700 }}>{fmtPKR(d.paid_latest)}</td>
                                            <td style={{ padding: '9px 12px', textAlign: 'right', color: d.balance_due > 0 ? BRAND.red : BRAND.green, fontWeight: 800, fontSize: 13 }}>{fmtPKR(d.balance_due)}</td>
                                            <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                                                {(() => {
                                                    const st = getDefaulterStatusStyle(d.status);
                                                    return (
                                                        <span style={{
                                                            background: st.background,
                                                            color: st.color,
                                                            border: `1px solid ${st.border}`,
                                                            padding: '3px 9px', borderRadius: 12, fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase'
                                                        }}>
                                                            {d.status}
                                                        </span>
                                                    );
                                                })()}
                                            </td>
                                            <td style={{ padding: '9px 12px', borderLeft: '1px dashed #cbd5e1', background: '#fff' }} />
                                            <td style={{ padding: '9px 12px', borderLeft: '1px dashed #cbd5e1', background: '#fff' }} />
                                        </tr>
                                        );
                                        return rowsOut;
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr style={{ background: '#eef2f7' }}>
                                        <td colSpan={5} style={{ padding: '11px 12px', fontWeight: 800 }}>TOTAL ({filteredDefaulters.length} Defaulter Families)</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800 }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.tuition_due, 0))}</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, color: BRAND.amber }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.prev_balance_due, 0))}</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, color: '#0369a1' }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.extra_due, 0))}</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, color: BRAND.green }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.paid_latest, 0))}</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, color: BRAND.red }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.balance_due, 0))}</td>
                                        <td colSpan={3} />
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0" style={{ fontSize: 12.2, minWidth: 1080 }}>
                                <thead>
                                    <tr>
                                        {['#', 'Adm#', 'Student Name', 'Father Name', 'Contact', 'Family ID', 'Class / Sec', 'Pending Months'].map(h => (
                                            <th key={h} style={{ background: BRAND.dark, color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                                        ))}
                                        <th style={{ background: '#1a4a5e', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', textAlign: 'right' }}>Fee Share</th>
                                        <th style={{ background: '#991b1b', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', textAlign: 'right' }}>Family Bal Due</th>
                                        <th style={{ background: BRAND.dark, color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', textAlign: 'center' }}>Status</th>
                                        <th style={{ background: '#334155', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', minWidth: 140 }}>{remarksColLabel || 'Remarks / Action Notes'}</th>
                                        <th style={{ background: '#334155', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', minWidth: 140 }}>Remarks 2</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredStudents.flatMap((r, idx) => {
                                        const currClass = (r.class_name || 'Other').trim();
                                        const prevClass = idx > 0 ? (filteredStudents[idx - 1].class_name || 'Other').trim() : null;
                                        const rowsOut: ReactNode[] = [];
                                        if (sortBy === 'class_desc' && (idx === 0 || currClass !== prevClass)) {
                                            const cnt = studentClassCounts.get(currClass) || 0;
                                            rowsOut.push(
                                                <tr key={`sgrp-${currClass}-${idx}`} style={{ background: '#e2e8f0' }}>
                                                    <td colSpan={13} style={{ padding: '7px 12px', fontWeight: 800, color: '#0f172a', fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.04em', borderTop: '2px solid #233D4D' }}>
                                                        <i className="bi bi-mortarboard-fill me-2" style={{ color: BRAND.teal }} />
                                                        {currClass} <span className="ms-1 text-muted" style={{ fontSize: 11, fontWeight: 600 }}>({cnt} {cnt === 1 ? 'Student' : 'Students'})</span>
                                                    </td>
                                                </tr>
                                            );
                                        }
                                        rowsOut.push(
                                        <tr key={r.row_key} style={{ background: idx % 2 === 0 ? '#fff' : '#f8fafc' }}>
                                            <td style={{ padding: '9px 12px', color: '#94a3b8', fontSize: 11 }}>{idx + 1}</td>
                                            <td style={{ padding: '9px 12px', fontWeight: 600 }}>{r.admission_no || '—'}</td>
                                            <td style={{ padding: '9px 12px', fontWeight: r.is_lead ? 800 : 500, color: r.is_lead ? '#0f172a' : '#334155' }}>
                                                {r.student_name}
                                                {r.is_lead && r.children_count > 1 && <span className="ms-1 badge bg-dark text-white" style={{ fontSize: 9 }}>Lead</span>}
                                                {r.children_count > 1 && <span className="ms-1 badge bg-light text-dark border" style={{ fontSize: 9.5 }}>{r.children_count} kids</span>}
                                            </td>
                                            <td style={{ padding: '9px 12px', color: '#475569' }}>{r.father_name || '—'}</td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap', fontWeight: 600 }}>{r.father_phone || '—'}</td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap', fontSize: 11.5 }}>{r.family_id}</td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap', fontWeight: 600 }}>{formatClassSec(r.class_name, r.section_name)}</td>
                                            <td style={{ padding: '9px 12px' }}>
                                                {r.pending_months.map(pm => (
                                                    <span key={pm} className="badge me-1" style={{ background: '#fee2e2', color: '#991b1b', fontSize: 10 }}>{pm}</span>
                                                ))}
                                            </td>
                                            <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 600 }}>{fmtPKR(r.student_fee_share)}</td>
                                            <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: r.balance_due > 0 ? BRAND.red : BRAND.green }}>{fmtPKR(r.balance_due)}</td>
                                            <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                                                {(() => {
                                                    const st = getDefaulterStatusStyle(r.status);
                                                    return (
                                                        <span style={{
                                                            background: st.background,
                                                            color: st.color,
                                                            border: `1px solid ${st.border}`,
                                                            padding: '3px 9px', borderRadius: 12, fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase'
                                                        }}>
                                                            {r.status}
                                                        </span>
                                                    );
                                                })()}
                                            </td>
                                            <td style={{ padding: '9px 12px', borderLeft: '1px dashed #cbd5e1', background: '#fff' }} />
                                            <td style={{ padding: '9px 12px', borderLeft: '1px dashed #cbd5e1', background: '#fff' }} />
                                        </tr>
                                        );
                                        return rowsOut;
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr style={{ background: '#eef2f7' }}>
                                        <td colSpan={8} style={{ padding: '11px 12px', fontWeight: 800 }}>
                                            TOTAL ({filteredStudents.length} Students across {dedupStudentBalanceTotal.uniqueSlips} Family Vouchers)
                                        </td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800 }}>
                                            {fmtPKR(filteredStudents.reduce((s, r) => s + r.student_fee_share, 0))}
                                        </td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, color: BRAND.red }}>
                                            <div>{fmtPKR(dedupStudentBalanceTotal.totalDue)}</div>
                                            <div style={{ fontSize: 9.5, fontWeight: 600, color: '#64748b' }}>Unique vouchers due</div>
                                        </td>
                                        <td colSpan={3} />
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
