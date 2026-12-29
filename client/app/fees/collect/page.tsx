'use client';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { notify } from '@/app/utils/notify';

const API = process.env.NEXT_PUBLIC_API_URL || "https://shaheenschool.onrender.com";


const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type SearchMode = 'all' | 'family' | 'admission' | 'contact' | 'name';

const SEARCH_MODES: {
    key: Exclude<SearchMode, 'all'>;
    label: string;
    prefix: string;
    color: string;
    bg: string;
    border: string;
    placeholder: string;
    icon: string;
}[] = [
        {
            key: 'family',
            label: 'Family ID',
            prefix: 'FAM-20',
            color: '#16a34a',
            bg: '#f0fdf4',
            border: '#86efac',
            placeholder: 'Type Family ID (e.g. FAM-2026-0012)...',
            icon: 'bi-people-fill'
        },
        {
            key: 'admission',
            label: 'Admission No',
            prefix: '',
            color: '#2563eb',
            bg: '#eff6ff',
            border: '#93c5fd',
            placeholder: 'Type Admission No (e.g. AUG102026006)...',
            icon: 'bi-person-vcard-fill'
        },
        {
            key: 'contact',
            label: 'Contact No',
            prefix: '03',
            color: '#FE7F2D',
            bg: '#fff7ed',
            border: '#fdba74',
            placeholder: 'Type Contact No (e.g. 03003720180)...',
            icon: 'bi-telephone-fill'
        },
        {
            key: 'name',
            label: 'Student / Father Name',
            prefix: '',
            color: '#7c3aed',
            bg: '#f5f3ff',
            border: '#c4b5fd',
            placeholder: 'Type Student or Father Name...',
            icon: 'bi-person-fill'
        }
    ];

interface AccountGroup {
    key: string; student_id: number; first_name: string; last_name: string;
    admission_no: string; father_name: string | null; father_phone: string | null;
    class_name: string; section_name?: string; family_id: string | null; is_family_slip: boolean;
    family_members?: any[];
    latest_slip: SlipRow;
    latest_unpaid: SlipRow;
    latest_paid: SlipRow | null;
    has_payments: boolean;
    balance: number;
    is_trusted: boolean;
    advance_balance: number;
    slips: SlipRow[]; status: 'paid' | 'partial' | 'unpaid' | 'satteled' | 'advanced';
}

interface SlipRow {
    category?: string;
    slip_id: number;
    student_id: number;
    first_name: string; last_name: string;
    admission_no: string;
    father_name: string | null;
    father_phone: string | null;
    class_name: string;
    section_name?: string;
    family_id: string | null;
    is_family_slip: boolean;
    total_amount: number;
    paid_amount: number;
    status: 'paid' | 'partial' | 'unpaid' | 'satteled' | 'advanced';
    advance_balance?: number;
    advance_adjusted?: number;
    due_date: string | null;
    issue_date: string | null;
    month: number;
    year: number;
    line_items: {
        item_id: number;
        head_name: string;
        amount: number;
        paid_amount?: number;
        note?: string;
        class_collected_amount?: number;
        class_collected_students?: {
            student_id: number;
            name: string;
            admission_no?: string;
            class_name?: string;
            amount: number;
            collector_name?: string;
            collection_date?: string;
        }[];
        original_amount?: number;
        head_id?: number | null;
        is_carried_forward?: boolean;
        is_waived?: boolean;
        fine_after_day?: number | null;
        head_type?: string | null;
    }[];
    pending_adjustments?: {
        adjustment_id: number;
        head_id?: number | null;
        head_name: string;
        amount: number;
        reason?: string | null;
        target_month?: number | null;
        target_year?: number | null;
        target_first_name?: string | null;
        target_last_name?: string | null;
    }[];
    family_members?: { student_id: number; first_name: string; last_name: string; class_name: string; admission_no: string; section_name?: string; father_name?: string; }[];
    academic_year_id?: number;
    academic_year_name?: string;
    is_active_year?: boolean;
    class_collected_amount?: number;
    class_collected_students?: {
        student_id: number;
        name: string;
        admission_no?: string;
        class_name?: string;
        amount: number;
        collector_name?: string;
        collection_date?: string;
    }[];
    original_total_amount?: number;
}
interface Stats {
    total_students: number; total_amount: number; paid_amount: number;
    paid_count: number; unpaid_count: number; partial_count: number;
    settled_count?: number;
    advance_count?: number; advance_total?: number;
}
interface Payment {
    payment_id: number; amount_paid: number; payment_date: string;
    payment_method: string; received_by: string; reference_no: string; notes: string;
    is_printed?: boolean;
}
interface SchoolInfo {
    school_name: string; school_address: string;
    phone_number: string; school_phone2: string; school_phone3: string; school_logo_url: string;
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

function getTodayDateStr() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Karachi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date());
}

function getPktYearMonth(): { year: number; month: number } {
    const [y, m] = getTodayDateStr().split('-').map(Number);
    return { year: y, month: m };
}

function fmt(n: number) { return `PKR ${Number(n || 0).toLocaleString('en-PK')}`; }
function fmtDate(d: string | null) {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric' });
}

function StatusBadge({ status }: { status: string }) {
    const map: Record<string, { bg: string; label: string }> = {
        advanced: { bg: '#6366f1', label: 'Advanced' },
        advance: { bg: '#6366f1', label: 'Advanced' },
        paid: { bg: '#198754', label: 'Paid' },
        satteled: { bg: '#0891b2', label: 'Settled / Trusted' },
        settled: { bg: '#0891b2', label: 'Settled / Trusted' },
        partial: { bg: '#fd7e14', label: 'Partial' },
        unpaid: { bg: '#dc3545', label: 'Unpaid' },
    };
    const s = map[(status || '').toLowerCase()] || { bg: '#6c757d', label: status };
    return <span className="badge rounded-pill" style={{ backgroundColor: s.bg, fontSize: '0.7rem' }}>{s.label}</span>;
}

function getClassRank(className?: string, classList?: { class_id: number; class_name: string }[]): number {
    if (!className) return -999;
    const name = className.trim().toLowerCase();

    // 1. Direct digit matching (e.g. "Class 10", "Grade 10", "10th", "10")
    const match = name.match(/(\d+)/);
    if (match) return parseInt(match[1], 10);

    // 2. Roman numerals
    if (/\b(xii|12th)\b/.test(name)) return 12;
    if (/\b(xi|11th)\b/.test(name)) return 11;
    if (/\b(x|10th)\b/.test(name)) return 10;
    if (/\b(ix|9th)\b/.test(name)) return 9;
    if (/\b(viii|8th)\b/.test(name)) return 8;
    if (/\b(vii|7th)\b/.test(name)) return 7;
    if (/\b(vi|6th)\b/.test(name)) return 6;
    if (/\b(v|5th)\b/.test(name)) return 5;
    if (/\b(iv|4th)\b/.test(name)) return 4;
    if (/\b(iii|3rd)\b/.test(name)) return 3;
    if (/\b(ii|2nd)\b/.test(name)) return 2;
    if (/\b(i|1st)\b/.test(name)) return 1;

    // 3. Early childhood / Pre-primary
    if (name.includes('prep') || name.includes('pre-primary')) return 0;
    if (name.includes('kg') || name.includes('kindergarten')) return -1;
    if (name.includes('nursery')) return -2;
    if (name.includes('reception')) return -3;
    if (name.includes('playgroup') || name.includes('pg') || name.includes('toddler')) return -4;

    // 4. Fallback: match from classes array by class_id
    if (classList && classList.length > 0) {
        const found = classList.find(c => c.class_name.trim().toLowerCase() === name);
        if (found) {
            return -50 + found.class_id;
        }
    }

    return -100;
}

function normalizeSlips(rawSlips: any[]): SlipRow[] {
    return (rawSlips || []).map((s: any) => {
        const isTrustedCat = (cat?: string) => {
            const c = (cat || '').trim().toLowerCase();
            return c === 'trusted' || c === 'trusted category';
        };
        let isTrusted = false;
        if (s.family_members && s.family_members.length > 0) {
            const active = s.family_members.filter((m: any) => (m.status || 'Active').toLowerCase() === 'active');
            const cohort = active.length > 0 ? active : s.family_members;
            isTrusted = cohort.every((m: any) => isTrustedCat(m.category));
        } else {
            isTrusted = Boolean(s.is_trusted) || isTrustedCat(s.category);
        }

        if (isTrusted) {
            let nonTuitionTotal = 0;
            if (s.line_items && s.line_items.length > 0) {
                const extraItems = s.line_items.filter((li: any) => {
                    const hn = (li.head_name || '').toLowerCase();
                    return !hn.includes('tuition') &&
                        !hn.includes('family monthly fee') &&
                        !hn.includes('monthly fee') &&
                        !hn.includes('previous balance');
                });
                nonTuitionTotal = extraItems.reduce((sum: number, li: any) => sum + parseFloat(li.amount as any || 0), 0);
            } else {
                nonTuitionTotal = parseFloat(s.total_amount as any || 0);
            }

            const paid = parseFloat(s.paid_amount as any || 0);
            const status: 'paid' | 'partial' | 'unpaid' | 'satteled' =
                nonTuitionTotal <= 0
                    ? 'satteled'
                    : (paid >= nonTuitionTotal ? 'paid' : (paid > 0 ? 'partial' : 'unpaid'));

            return {
                ...s,
                is_trusted: true,
                total_amount: nonTuitionTotal,
                status
            };
        }
        return s;
    });
}

export default function CollectFeePage() {
    // Filters
    const [classes, setClasses] = useState<{ class_id: number; class_name: string }[]>([]);
    const { hasPermission } = useAuth();
    const [selectedClass, setSelectedClass] = useState('');
    const [year, setYear] = useState(() => String(getPktYearMonth().year));
    const [selectedMonth, setSelectedMonth] = useState<string>(() => String(getPktYearMonth().month));
    const [availableMonths, setAvailableMonths] = useState<{ value: string; label: string; months: number[]; year?: number }[]>([]);
    const [classAvailableMonths, setClassAvailableMonths] = useState<{ value: string; label: string; months: number[]; year?: number }[]>([]);
    const [academicYears, setAcademicYears] = useState<{ id: number; year_name: string; is_active: boolean }[]>([]);
    const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>('all');
    const [activeYear, setActiveYear] = useState<{ id: number; year_name: string; is_active: boolean } | null>(null);
    const [statusFilter, setStatusFilter] = useState('all');
    const [search, setSearch] = useState('');
    const [searchMode, setSearchMode] = useState<SearchMode>('all');
    const searchInputRef = useRef<HTMLInputElement | null>(null);

    const activeSearchMeta = useMemo(
        () => SEARCH_MODES.find(m => m.key === searchMode) || null,
        [searchMode]
    );

    const handleSearchModeSelect = (modeKey: Exclude<SearchMode, 'all'>) => {
        const meta = SEARCH_MODES.find(m => m.key === modeKey);
        if (!meta) return;

        if (searchMode === modeKey) {
            // Clicking active toggle turns it off back to All
            setSearchMode('all');
            if (meta.prefix && search.trim().toUpperCase() === meta.prefix.toUpperCase()) {
                setSearch('');
            }
        } else {
            setSearchMode(modeKey);
            const isOnlyAutoPrefix = SEARCH_MODES.some(
                m => m.prefix && search.trim().toUpperCase() === m.prefix.toUpperCase()
            );
            if (meta.prefix) {
                if (!search.trim() || isOnlyAutoPrefix || !search.trim().toUpperCase().startsWith(meta.prefix.toUpperCase())) {
                    setSearch(meta.prefix);
                }
            } else if (isOnlyAutoPrefix) {
                setSearch('');
            }
        }

        setTimeout(() => {
            const el = searchInputRef.current;
            if (el) {
                el.focus();
                const len = el.value.length;
                el.setSelectionRange(len, len);
            }
        }, 0);
    };

    // Data
    const [slips, setSlips] = useState<SlipRow[]>([]);
    const [stats, setStats] = useState<Stats | null>(null);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState(false);

    // Payment Modal
    const [payModal, setPayModal] = useState(false);
    const [activeSlip, setActiveSlip] = useState<SlipRow | null>(null);
    const [slipPayments, setSlipPayments] = useState<Payment[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [deletingPaymentId, setDeletingPaymentId] = useState<number | null>(null);

    // Slip Breakdown Modal (when a student has single or multiple months)
    const [slipPickerGroup, setSlipPickerGroup] = useState<{ first_name: string; last_name: string; admission_no?: string; class_name?: string; is_trusted?: boolean; slips: SlipRow[] } | null>(null);

    // Adjust Tuition Fee Modal
    const [adjustFeeModal, setAdjustFeeModal] = useState<{
        isOpen: boolean;
        slip: SlipRow;
        currentTuition: number;
        newTuition: string;
        updatePermanently: boolean;
        reason: string;
        saving: boolean;
        error: string | null;
    } | null>(null);

    // Extra Charge Modal (Same Month Cases A/B + Next Month Scheduling)
    const [feeHeads, setFeeHeads] = useState<{ head_id: number; head_name: string; head_type?: string; default_amount?: number }[]>([]);
    const [extraChargeModal, setExtraChargeModal] = useState<{
        isOpen: boolean;
        slip: SlipRow;
        mode: 'same_month' | 'next_month';
        headId: string;
        customHeadName: string;
        amount: string;
        targetStudentId: string;
        targetMonth: number;
        targetYear: number;
        note: string;
        openCollectAfterSave: boolean;
        saving: boolean;
        error: string | null;
    } | null>(null);

    const [headPayVals, setHeadPayVals] = useState<Record<string, string>>({});
    const [waivedItemIds, setWaivedItemIds] = useState<number[]>([]);
    const [payMethod, setPayMethod] = useState('cash');
    const [payDate, setPayDate] = useState(getTodayDateStr());
    const [receivedBy, setReceivedBy] = useState('');
    const [refNo, setRefNo] = useState('');
    const [notes, setNotes] = useState('');
    const [paying, setPaying] = useState(false);
    const [school, setSchool] = useState<SchoolInfo>({ school_name: '', school_address: '', phone_number: '', school_phone2: '', school_phone3: '', school_logo_url: '' });

    const buildSlipsQueryParams = ({
        targetYear,
        targetMonth,
        targetClass = '',
        targetAcademicYearId = ''
    }: {
        targetYear: string;
        targetMonth?: string;
        targetClass?: string;
        targetAcademicYearId?: string;
    }) => {
        const params = new URLSearchParams({ active_only: 'true' });
        if (targetYear) params.append('year', targetYear);
        if (targetClass) params.append('class_id', targetClass);
        if (targetMonth && targetMonth !== 'all') params.append('month', targetMonth);
        if (targetAcademicYearId) params.append('academic_year_id', targetAcademicYearId);
        return params;
    };

    useEffect(() => {
        const init = async () => {
            try {
                const [acadRes, yearsRes, activeYearRes, settingsRes, headsRes] = await Promise.allSettled([
                    fetch(`${API}/academic`).then(r => r.json()),
                    fetch(`${API}/academic/years`).then(r => r.json()),
                    fetch(`${API}/academic/active-year`).then(r => r.json()),
                    fetch(`${API}/settings`).then(r => r.json()),
                    fetch(`${API}/fee-heads/active`).then(r => r.json())
                ]);

                if (headsRes.status === 'fulfilled' && Array.isArray(headsRes.value)) {
                    setFeeHeads(headsRes.value);
                }

                if (acadRes.status === 'fulfilled' && Array.isArray(acadRes.value)) {
                    setClasses(acadRes.value);
                }

                let currentActiveYear: any = null;
                let resolvedYear = String(getPktYearMonth().year);

                if (yearsRes.status === 'fulfilled' && Array.isArray(yearsRes.value)) {
                    setAcademicYears(yearsRes.value);
                    const active = yearsRes.value.find((y: any) => y.is_active);
                    if (active) {
                        currentActiveYear = active;
                        setActiveYear(active);
                        setSelectedAcademicYear(active.id.toString());
                    }
                }

                if (activeYearRes.status === 'fulfilled' && activeYearRes.value && activeYearRes.value.id) {
                    const data = activeYearRes.value;
                    currentActiveYear = data;
                    setActiveYear(data);
                    setSelectedAcademicYear(data.id.toString());
                    const startY = getPktYear(data.start_date) || (data.year_name ? data.year_name.split('-')[0].trim() : resolvedYear);
                    if (startY && !isNaN(parseInt(startY))) {
                        resolvedYear = startY;
                        setYear(startY);
                    }
                }

                if (settingsRes.status === 'fulfilled' && settingsRes.value && typeof settingsRes.value === 'object' && !Array.isArray(settingsRes.value)) {
                    const data = settingsRes.value;
                    const getLogo = (raw?: string) => {
                        const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://shaheenschool.onrender.com").replace(/\/+$/, '');
                        if (!raw || !raw.trim()) return `${API_URL}/icon.png`;
                        const s = raw.trim();
                        if (s.startsWith('data:') || s.startsWith('http://') || s.startsWith('https://')) return s;
                        return `${API_URL}/${s.replace(/^\/+/, '')}`;
                    };
                    setSchool({
                        school_name: data.school_name || '',
                        school_address: data.address || '',
                        phone_number: data.contact_number || '',
                        school_phone2: '',
                        school_phone3: '',
                        school_logo_url: getLogo(data.logo_url)
                    });
                }

                // Check URL params for search queries or month
                if (typeof window !== 'undefined') {
                    const urlParams = new URLSearchParams(window.location.search);
                    const querySearch = urlParams.get('search') || urlParams.get('student') || urlParams.get('family_id') || urlParams.get('student_id') || '';
                    if (querySearch) {
                        setSearch(querySearch);
                    }
                    const urlMonth = urlParams.get('month');
                    if (urlMonth) {
                        setSelectedMonth(urlMonth);
                    }
                }
            } catch (err) {
                console.error('Error initializing collect page:', err);
            }
        };

        init();
    }, []);

    // Fetch available generated months for the selected academic year (or year fallback)
    useEffect(() => {
        const targetYearId = (selectedAcademicYear && selectedAcademicYear !== 'all') ? selectedAcademicYear : (activeYear ? activeYear.id.toString() : '');
        const url = targetYearId
            ? `${API}/fee-slips/available-months?academic_year_id=${targetYearId}`
            : `${API}/fee-slips/available-months?year=${year}`;
        fetch(url)
            .then(r => r.json())
            .then(data => {
                if (data && Array.isArray(data.months)) {
                    setAvailableMonths(data.months);
                    if (data.months.length > 0) {
                        const latestGenerated = [...data.months].sort((a: any, b: any) => {
                            const ta = a.last_generated ? new Date(a.last_generated).getTime() : 0;
                            const tb = b.last_generated ? new Date(b.last_generated).getTime() : 0;
                            if (ta !== tb) return ta - tb;
                            return ((a.year || 0) - (b.year || 0)) || ((a.months?.[0] || 0) - (b.months?.[0] || 0));
                        });
                        const autoValue = latestGenerated[latestGenerated.length - 1].value;
                        setSelectedMonth(prev => {
                            const urlMonth = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('month') : null;
                            if (urlMonth === 'all') return 'all';
                            if (urlMonth && data.months.some((m: any) => m.value === urlMonth)) return urlMonth;
                            if (prev === 'all') return prev;
                            return autoValue;
                        });
                    }
                }
            })
            .catch(() => { });
    }, [year, selectedAcademicYear, activeYear]);

    // Fetch class-specific available months when a class filter is active so per-class rollout stays accurate
    useEffect(() => {
        if (!selectedClass) {
            setClassAvailableMonths([]);
            return;
        }
        const targetYearId = (selectedAcademicYear && selectedAcademicYear !== 'all') ? selectedAcademicYear : (activeYear ? activeYear.id.toString() : '');
        const url = targetYearId
            ? `${API}/fee-slips/available-months?class_id=${selectedClass}&academic_year_id=${targetYearId}`
            : `${API}/fee-slips/available-months?year=${year}&class_id=${selectedClass}`;
        fetch(url)
            .then(r => r.json())
            .then(data => {
                if (data && Array.isArray(data.months)) {
                    setClassAvailableMonths(data.months);
                } else {
                    setClassAvailableMonths([]);
                }
            })
            .catch(() => setClassAvailableMonths([]));
    }, [selectedClass, year, selectedAcademicYear, activeYear]);

    const latestGeneratedPeriod = useMemo<{ year: number; month: number } | null>(() => {
        const sourceList = (selectedClass && classAvailableMonths.length > 0) ? classAvailableMonths : availableMonths;
        if (!sourceList || sourceList.length === 0) return null;
        let best: { year: number; month: number } | null = null;
        for (const item of sourceList) {
            const itemYear = item.year || parseInt(year, 10) || 0;
            const itemMaxMonth = item.months && item.months.length > 0
                ? Math.max(...item.months)
                : (parseInt(item.value, 10) || 0);
            if (!best || itemYear > best.year || (itemYear === best.year && itemMaxMonth > best.month)) {
                best = { year: itemYear, month: itemMaxMonth };
            }
        }
        return best;
    }, [availableMonths, classAvailableMonths, selectedClass, year]);

    const getSlipPeriod = (slip: SlipRow) => {
        const sYear = Number(slip.year) || 0;
        const mList = Array.isArray((slip as any).months_list) && (slip as any).months_list.length > 0
            ? (slip as any).months_list.map(Number)
            : [Number(slip.month) || 1];
        return { year: sYear, month: Math.max(...mList) };
    };

    const isSlipSuperseded = (slip?: SlipRow | null, groupLatestSlip?: SlipRow | null): boolean => {
        if (!slip) return false;
        const slipPeriod = getSlipPeriod(slip);

        if (groupLatestSlip && groupLatestSlip.slip_id !== slip.slip_id) {
            const grpPeriod = getSlipPeriod(groupLatestSlip);
            if (grpPeriod.year > slipPeriod.year || (grpPeriod.year === slipPeriod.year && grpPeriod.month > slipPeriod.month)) {
                return true;
            }
        }

        if (latestGeneratedPeriod) {
            const targetYearId = (selectedAcademicYear && selectedAcademicYear !== 'all') ? selectedAcademicYear : (activeYear ? activeYear.id.toString() : '');
            const sameAcadYear = !targetYearId || !slip.academic_year_id || String(slip.academic_year_id) === String(targetYearId);
            if (sameAcadYear && (
                latestGeneratedPeriod.year > slipPeriod.year ||
                (latestGeneratedPeriod.year === slipPeriod.year && latestGeneratedPeriod.month > slipPeriod.month)
            )) {
                return true;
            }
        }

        return false;
    };

    const isSlipReadOnly = (slip?: SlipRow | null, groupLatestSlip?: SlipRow | null): boolean => {
        if (!slip) return true;
        return slip.is_active_year === false || isSlipSuperseded(slip, groupLatestSlip);
    };

    const effectiveYear = useMemo(() => {
        if (selectedMonth === 'all') return activeYear?.year_name || year;
        const found = availableMonths.find(m => m.value === selectedMonth);
        return found?.year ? found.year.toString() : year;
    }, [availableMonths, selectedMonth, activeYear, year]);

    const getSelectedMonthLabel = () => {
        if (!selectedMonth || selectedMonth === 'all') return 'All Months';
        const found = availableMonths.find(m => m.value === selectedMonth);
        if (found) {
            const mNum = found.months && found.months.length > 0 ? found.months[0] : parseInt(found.value, 10);
            const name = MONTHS[mNum - 1];
            return found.label + (name && !found.label.toLowerCase().includes(name.toLowerCase()) ? ` (${name})` : '');
        }
        const idx = parseInt(selectedMonth, 10);
        return MONTHS[idx - 1] || `Month ${selectedMonth}`;
    };

    const loadSlips = async (monthOverride?: string) => {
        if (!year) {
            notify.error('Please enter a Year.');
            return;
        }
        setLoading(true); setSlips([]); setStats(null); setLoaded(false);
        try {
            const activeMonth = monthOverride !== undefined ? monthOverride : selectedMonth;
            const targetYearId = (selectedAcademicYear && selectedAcademicYear !== 'all') ? selectedAcademicYear : (activeYear ? activeYear.id.toString() : '');
            const matchedMonth = availableMonths.find(m => m.value === activeMonth);
            const resolvedQueryYear = activeMonth === 'all'
                ? (targetYearId ? '' : year)
                : (matchedMonth?.year ? matchedMonth.year.toString() : year);
            const params = buildSlipsQueryParams({
                targetYear: resolvedQueryYear,
                targetMonth: activeMonth,
                targetClass: selectedClass,
                targetAcademicYearId: targetYearId
            });
            const r = await fetch(`${API}/fee-slips?${params.toString()}`);
            const data = await r.json();
            if (!r.ok) throw new Error(data.error);
            setSlips(normalizeSlips(data.slips));
            setStats(data.stats || null);
            setLoaded(true);
        } catch (e: any) { notify.error(e.message); }
        finally { setLoading(false); }
    };

    // Silent reload re-fetches all slips in the background without clearing UI or spinner.
    // Called after payment/reversal so waterfall-updated old slips also reflect their new state.
    const silentReload = async () => {
        if (!year) return;
        try {
            const targetYearId = (selectedAcademicYear && selectedAcademicYear !== 'all') ? selectedAcademicYear : (activeYear ? activeYear.id.toString() : '');
            const matchedMonth = availableMonths.find(m => m.value === selectedMonth);
            const resolvedQueryYear = selectedMonth === 'all'
                ? (targetYearId ? '' : year)
                : (matchedMonth?.year ? matchedMonth.year.toString() : year);
            const params = buildSlipsQueryParams({
                targetYear: resolvedQueryYear,
                targetMonth: selectedMonth,
                targetClass: selectedClass,
                targetAcademicYearId: targetYearId
            });
            const r = await fetch(`${API}/fee-slips?${params.toString()}`);
            const data = await r.json();
            if (r.ok) {
                setSlips(normalizeSlips(data.slips));
                setStats(data.stats || null);
            }
        } catch { }
    };

    // Strict due-date late payment fine check so custom fines (e.g. Lab Breakage Fine) are not locked as late fines
    const isLateFineHead = (headName?: string | null, fineAfterDay?: any) => {
        if (fineAfterDay && parseInt(fineAfterDay, 10) > 0) return true;
        const hn = (headName || '').trim().toLowerCase();
        return (
            hn === 'fine' ||
            hn === 'late' ||
            hn.includes('late fee') ||
            hn.includes('late fine') ||
            hn.includes('late payment') ||
            hn.includes('after due')
        );
    };

    // Helper to calculate initial head pay values
    const calculateInitialHeads = (targetSlip: SlipRow, currentPayDate: string) => {
        const initialHeads: Record<string, string> = {};
        const isTrustedCat = (cat?: string) => {
            const c = (cat || '').trim().toLowerCase();
            return c === 'trusted' || c === 'trusted category';
        };
        let isTrusted = false;
        if (targetSlip.family_members && targetSlip.family_members.length > 0) {
            const active = targetSlip.family_members.filter((m: any) => (m.status || 'Active').toLowerCase() === 'active');
            const cohort = active.length > 0 ? active : targetSlip.family_members;
            isTrusted = cohort.every((m: any) => isTrustedCat(m.category));
        } else {
            isTrusted = Boolean((targetSlip as any).is_trusted) || isTrustedCat(targetSlip.category);
        }

        if (targetSlip.line_items && targetSlip.line_items.length > 0) {
            targetSlip.line_items.forEach((item: any) => {
                const headId = item.item_id ? item.item_id.toString() : item.head_name;
                const isTuitionOrPb = (item.head_name || '').toLowerCase().includes('tuition') ||
                    (item.head_name || '').toLowerCase().includes('family monthly fee') ||
                    (item.head_name || '').toLowerCase().includes('monthly fee') ||
                    (item.head_name || '').toLowerCase().includes('previous balance');

                if (isTrusted && isTuitionOrPb) {
                    initialHeads[headId] = '';
                    return;
                }

                const rem = Math.max(0, parseFloat(item.amount as any || 0) - parseFloat(item.paid_amount as any || 0));
                const isLateFine = isLateFineHead(item.head_name, item.fine_after_day);

                if (isLateFine && targetSlip.due_date) {
                    let cutoff = new Date(targetSlip.due_date);
                    if (item.fine_after_day && parseInt(item.fine_after_day) > 0) {
                        cutoff.setDate(parseInt(item.fine_after_day));
                    }
                    const payD = new Date(currentPayDate);
                    if (payD <= cutoff) {
                        initialHeads[headId] = '';
                        return;
                    }
                }

                initialHeads[headId] = rem > 0 ? rem.toString() : '';
            });
        } else {
            const balance = Math.max(0, parseFloat(targetSlip.total_amount as any) - parseFloat(targetSlip.paid_amount as any));
            initialHeads['fallback'] = balance > 0 ? balance.toString() : '';
        }
        return initialHeads;
    };

    // Open Adjust Fee Modal
    const openAdjustFeeModal = async (slip: SlipRow, lineItem?: any) => {
        if (isSlipReadOnly(slip)) {
            notify.error('Previous month vouchers are locked (History & Print Only).');
            return;
        }
        let targetSlip = slip;
        let items = slip.line_items;
        if (!items || items.length === 0) {
            try {
                const res = await fetch(`${API}/fee-slips/${slip.slip_id}`);
                const data = await res.json();
                if (data.slip) {
                    targetSlip = data.slip;
                    items = data.slip.line_items;
                }
            } catch (e) {
                console.error('Failed to fetch slip details', e);
            }
        }

        let tItem = lineItem;
        if (!tItem && items && items.length > 0) {
            tItem = items.find((li: any) => {
                const n = (li.head_name || '').toLowerCase();
                return n.includes('tuition') || n.includes('family monthly fee') || n.includes('monthly fee');
            });
        }

        const currentAmt = tItem ? parseFloat(tItem.amount as any || 0) : parseFloat(targetSlip.total_amount as any || 0);
        setAdjustFeeModal({
            isOpen: true,
            slip: targetSlip,
            currentTuition: currentAmt,
            newTuition: currentAmt > 0 ? currentAmt.toString() : '',
            updatePermanently: true,
            reason: '',
            saving: false,
            error: null
        });
    };

    // Save Fee Adjustment
    const handleSaveAdjustFee = async () => {
        if (!adjustFeeModal) return;
        const newAmt = parseFloat(adjustFeeModal.newTuition);
        if (isNaN(newAmt) || newAmt < 0) {
            setAdjustFeeModal(prev => prev ? { ...prev, error: 'Please enter a valid fee amount (>= 0).' } : null);
            return;
        }

        setAdjustFeeModal(prev => prev ? { ...prev, saving: true, error: null } : null);

        try {
            const res = await fetch(`${API}/fee-slips/${adjustFeeModal.slip.slip_id}/adjust-tuition`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    new_amount: newAmt,
                    update_family_permanently: adjustFeeModal.updatePermanently,
                    reason: adjustFeeModal.reason.trim() || undefined
                })
            });

            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Failed to adjust fee');
            }

            notify.success(
                adjustFeeModal.updatePermanently
                    ? `Fee adjusted to PKR ${newAmt.toLocaleString('en-PK')} (Slip & Master Family Profile updated).`
                    : `Fee adjusted to PKR ${newAmt.toLocaleString('en-PK')} for this slip.`
            );

            // Update activeSlip if open in Pay Modal
            if (activeSlip && activeSlip.slip_id === adjustFeeModal.slip.slip_id) {
                const updatedActiveSlip: SlipRow = {
                    ...activeSlip,
                    total_amount: data.new_total,
                    status: data.slip.status,
                    line_items: data.line_items
                };
                setActiveSlip(updatedActiveSlip);

                const pDate = payDate || getTodayDateStr();
                setHeadPayVals(calculateInitialHeads(updatedActiveSlip, pDate));
            }

            // Update slip in Breakdown Modal if open
            if (slipPickerGroup) {
                setSlipPickerGroup({
                    ...slipPickerGroup,
                    slips: slipPickerGroup.slips.map(s => {
                        if (s.slip_id === adjustFeeModal.slip.slip_id) {
                            return {
                                ...s,
                                total_amount: data.new_total,
                                status: data.slip.status,
                                line_items: data.line_items
                            };
                        }
                        return s;
                    })
                });
            }

            // Close modal
            setAdjustFeeModal(null);

            // Silently reload table
            silentReload();
        } catch (err: any) {
            setAdjustFeeModal(prev => prev ? { ...prev, saving: false, error: err.message || 'Error updating fee' } : null);
        }
    };

    // Open Extra Charge Modal (Same Month Cases A/B + Next Month Scheduling)
    const openExtraChargeModal = async (slip: SlipRow, defaultMode: 'same_month' | 'next_month' = 'same_month') => {
        if (isSlipReadOnly(slip)) {
            notify.error('Previous month vouchers are locked (History & Print Only). Extra charges can only be added on the current month.');
            return;
        }
        let hydratedSlip = slip;
        if (slip.is_family_slip && (!slip.family_members || slip.family_members.length === 0)) {
            try {
                const r = await fetch(`${API}/fee-slips/${slip.slip_id}`);
                const d = await r.json();
                if (d.slip) hydratedSlip = d.slip;
            } catch { }
        }
        const selectableHeads = feeHeads.filter(h => {
            const ht = (h.head_type || '').toLowerCase();
            const hn = (h.head_name || '').trim().toLowerCase();
            return ht !== 'prev_balance' && hn !== 'tuition fee' && hn !== 'family monthly fee' && hn !== 'monthly fee';
        });
        const firstHead = selectableHeads[0];
        const nextM = hydratedSlip.month === 12 ? 1 : (hydratedSlip.month + 1);
        const nextY = hydratedSlip.month === 12 ? (hydratedSlip.year + 1) : hydratedSlip.year;

        setExtraChargeModal({
            isOpen: true,
            slip: hydratedSlip,
            mode: defaultMode,
            headId: firstHead ? firstHead.head_id.toString() : 'custom',
            customHeadName: '',
            amount: firstHead && Number(firstHead.default_amount) > 0 ? String(firstHead.default_amount) : '',
            targetStudentId: '',
            targetMonth: nextM,
            targetYear: nextY,
            note: '',
            openCollectAfterSave: defaultMode === 'same_month' && !payModal,
            saving: false,
            error: null
        });
    };

    const handleSaveExtraCharge = async () => {
        if (!extraChargeModal) return;
        const { slip, mode, headId, customHeadName, amount, targetStudentId, targetMonth, targetYear, note, openCollectAfterSave } = extraChargeModal;
        const parsedAmt = parseFloat(amount);
        if (isNaN(parsedAmt) || parsedAmt <= 0) {
            setExtraChargeModal(prev => prev ? { ...prev, error: 'Please enter a valid positive amount.' } : null);
            return;
        }

        const isCustom = headId === 'custom';
        const chosenHead = !isCustom ? feeHeads.find(h => h.head_id.toString() === headId) : null;
        const finalHeadName = isCustom ? customHeadName.trim() : (chosenHead?.head_name || '').trim();
        if (!finalHeadName) {
            setExtraChargeModal(prev => prev ? { ...prev, error: 'Please select or enter a fee head name.' } : null);
            return;
        }

        setExtraChargeModal(prev => prev ? { ...prev, saving: true, error: null } : null);
        try {
            const res = await fetch(`${API}/fee-slips/${slip.slip_id}/extra-charge`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    mode,
                    head_id: isCustom ? null : parseInt(headId, 10),
                    head_name: finalHeadName,
                    amount: parsedAmt,
                    target_student_id: targetStudentId ? parseInt(targetStudentId, 10) : null,
                    target_month: mode === 'next_month' ? targetMonth : null,
                    target_year: mode === 'next_month' ? targetYear : null,
                    note: note.trim() || null
                })
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Failed to add extra charge');
            }

            notify.success(
                mode === 'next_month'
                    ? `${finalHeadName} (PKR ${parsedAmt.toLocaleString('en-PK')}) scheduled for ${MONTHS[(targetMonth - 1) % 12]} ${targetYear}.`
                    : `${finalHeadName} (PKR ${parsedAmt.toLocaleString('en-PK')}) added to current voucher.`
            );

            // Re-fetch slip details cleanly to sync line_items & pending_adjustments
            let refreshedSlip: SlipRow = {
                ...slip,
                total_amount: data.new_total !== undefined ? data.new_total : slip.total_amount,
                status: data.new_status || slip.status,
                line_items: data.line_items || slip.line_items
            };
            try {
                const detailRes = await fetch(`${API}/fee-slips/${slip.slip_id}`);
                const detailData = await detailRes.json();
                if (detailData.slip) {
                    refreshedSlip = detailData.slip;
                    if (payModal && activeSlip?.slip_id === slip.slip_id) {
                        setSlipPayments(detailData.payments || []);
                    }
                }
            } catch { }

            if (payModal && activeSlip?.slip_id === slip.slip_id) {
                setActiveSlip(refreshedSlip);
                setHeadPayVals(calculateInitialHeads(refreshedSlip, payDate || getTodayDateStr()));
            }
            if (slipPickerGroup) {
                setSlipPickerGroup({
                    ...slipPickerGroup,
                    slips: slipPickerGroup.slips.map(s => s.slip_id === slip.slip_id ? refreshedSlip : s)
                });
            }

            setExtraChargeModal(null);
            silentReload();

            if (mode === 'same_month' && openCollectAfterSave && !payModal) {
                openPayModal(refreshedSlip);
            }
        } catch (err: any) {
            setExtraChargeModal(prev => prev ? { ...prev, saving: false, error: err.message || 'Error adding extra charge' } : null);
        }
    };

    const handleRemoveLineItem = async (slipId: number, itemId: number, headName: string) => {
        if (activeSlip && activeSlip.slip_id === slipId && isSlipReadOnly(activeSlip)) {
            notify.error('Previous month vouchers are locked (History & Print Only).');
            return;
        }
        if (!window.confirm(`Remove unpaid "${headName}" from this voucher?`)) return;
        try {
            const res = await fetch(`${API}/fee-slips/${slipId}/line-items/${itemId}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to remove line item');
            notify.success(`Removed "${headName}" from voucher.`);

            const detailRes = await fetch(`${API}/fee-slips/${slipId}`);
            const detailData = await detailRes.json();
            if (detailData.slip) {
                if (activeSlip && activeSlip.slip_id === slipId) {
                    setActiveSlip(detailData.slip);
                    setHeadPayVals(calculateInitialHeads(detailData.slip, payDate || getTodayDateStr()));
                }
                if (slipPickerGroup) {
                    setSlipPickerGroup({
                        ...slipPickerGroup,
                        slips: slipPickerGroup.slips.map(s => s.slip_id === slipId ? detailData.slip : s)
                    });
                }
            }
            silentReload();
        } catch (err: any) {
            notify.error(err.message || 'Could not remove item');
        }
    };

    const handleCancelPendingAdjustment = async (adjustmentId: number, headName: string) => {
        if (activeSlip && isSlipReadOnly(activeSlip)) {
            notify.error('Previous month vouchers are locked (History & Print Only).');
            return;
        }
        if (!window.confirm(`Cancel scheduled next-month charge "${headName}"?`)) return;
        try {
            const res = await fetch(`${API}/fee-slips/pending-adjustments/${adjustmentId}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to cancel scheduled charge');
            notify.success(`Cancelled scheduled charge "${headName}".`);
            if (activeSlip) {
                setActiveSlip({
                    ...activeSlip,
                    pending_adjustments: (activeSlip.pending_adjustments || []).filter(a => a.adjustment_id !== adjustmentId)
                });
            }
        } catch (err: any) {
            notify.error(err.message || 'Could not cancel scheduled charge');
        }
    };

    const openPayModal = async (slip: SlipRow) => {
        setActiveSlip(slip);
        setWaivedItemIds([]);
        const pDate = getTodayDateStr();
        setPayDate(pDate);

        // (calculateInitialHeads moved to component scope)

        setHeadPayVals(calculateInitialHeads(slip, pDate));
        setPayMethod('cash');
        setReceivedBy(''); setRefNo(''); setNotes('');
        setPayModal(true);
        setLoadingHistory(true); setSlipPayments([]);
        try {
            const r = await fetch(`${API}/fee-slips/${slip.slip_id}`);
            const d = await r.json();
            setSlipPayments(d.payments || []);
            if (d.slip) {
                setActiveSlip(d.slip);
                if (d.slip.line_items && d.slip.line_items.length > 0) {
                    setHeadPayVals(calculateInitialHeads(d.slip, pDate));
                }
            }
        } catch { setSlipPayments([]); }
        finally { setLoadingHistory(false); }
    };

    const sortPaymentsAsc = (list: Payment[]) => {
        return [...list].sort((a, b) => {
            const ta = new Date(a.payment_date || 0).getTime();
            const tb = new Date(b.payment_date || 0).getTime();
            if (ta !== tb) return ta - tb;
            return (a.payment_id || 0) - (b.payment_id || 0);
        });
    };

    const getPriorPaymentsBeforePayment = (targetPayment: Payment, paymentsList: Payment[]): Payment[] => {
        if (!paymentsList || paymentsList.length === 0) return [];
        const idx = paymentsList.findIndex(x => x.payment_id === targetPayment.payment_id);
        if (idx < 0) return [];
        const targetTime = new Date(targetPayment.payment_date || 0).getTime();
        const priorPayments = paymentsList.filter((x, i) => {
            if (x.payment_id === targetPayment.payment_id) return false;
            const xTime = new Date(x.payment_date || 0).getTime();
            if (xTime !== targetTime) return xTime < targetTime;
            return i > idx;
        });
        return sortPaymentsAsc(priorPayments);
    };

    const getPrevPaidBeforePayment = (targetSlip: SlipRow, targetPayment: Payment, paymentsList: Payment[]) => {
        if (paymentsList && paymentsList.length > 0) {
            const idx = paymentsList.findIndex(x => x.payment_id === targetPayment.payment_id);
            if (idx >= 0) {
                return getPriorPaymentsBeforePayment(targetPayment, paymentsList)
                    .reduce((sum, x) => sum + (parseFloat(x.amount_paid as any) || 0), 0);
            }
        }
        return Math.max(0, parseFloat(targetSlip.paid_amount as any || 0) - parseFloat(targetPayment.amount_paid as any || 0));
    };

    // Helper to print latest receiving invoice / receipt
    const printLatestReceipt = (customSlip?: SlipRow, customPayment?: Payment) => {
        const targetSlip = customSlip || activeSlip;
        if (!targetSlip) return;

        if (customPayment) {
            const p = customPayment;
            const priorList = getPriorPaymentsBeforePayment(p, slipPayments);
            const prevPaid = getPrevPaidBeforePayment(targetSlip, p, slipPayments);
            openReceiptWindow(targetSlip, parseFloat(p.amount_paid as any || 0), p.payment_date, prevPaid, priorList);
            if (!p.is_printed) {
                fetch(`${API}/fee-slips/payments/${p.payment_id}/print`, { method: 'PUT' })
                    .then(() => {
                        setSlipPayments(prev => prev.map(x => x.payment_id === p.payment_id ? { ...x, is_printed: true } : x));
                    }).catch(() => { });
            }
            return;
        }

        if (slipPayments && slipPayments.length > 0) {
            const sortedAsc = sortPaymentsAsc(slipPayments);
            const lastP = sortedAsc[sortedAsc.length - 1];
            const priorList = sortedAsc.slice(0, -1);
            const prevPaid = priorList.reduce((sum, x) => sum + (parseFloat(x.amount_paid as any) || 0), 0);
            openReceiptWindow(targetSlip, parseFloat(lastP.amount_paid as any || 0), lastP.payment_date, prevPaid, priorList);
            if (!lastP.is_printed) {
                fetch(`${API}/fee-slips/payments/${lastP.payment_id}/print`, { method: 'PUT' })
                    .then(() => {
                        setSlipPayments(prev => prev.map(x => x.payment_id === lastP.payment_id ? { ...x, is_printed: true } : x));
                    }).catch(() => { });
            }
        } else {
            const totalPaid = parseFloat(targetSlip.paid_amount as any || 0);
            const pDate = payDate || getTodayDateStr();
            openReceiptWindow(targetSlip, totalPaid, pDate, 0, []);
        }
    };

    /* ============================================================================
       PREVIOUS OPEN RECEIPT WINDOW (PRESERVED IN COMMENTS)
       ============================================================================
    const oldOpenReceiptWindow = (
        slip: SlipRow,
        receivingAmt: number,
        submissionDate: string,
        prevPaid: number
    ) => {
        const total = parseFloat(slip.total_amount as any);
        const balance = Math.max(0, total - prevPaid - receivingAmt);
        const fmtR = (n: number) => `${Number(n || 0).toLocaleString('en-PK')}/-`;
        const fmtD = (d: string | null) => { if (!d) return '\u2014'; try { return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return d; } };
        const zeroPad = (n: number) => String(n).padStart(8, '0');

        const members: any[] = (slip.family_members && slip.family_members.length > 0)
            ? slip.family_members
            : [{ first_name: slip.first_name, last_name: slip.last_name, father_name: slip.father_name || '', class_name: slip.class_name, section_name: slip.section_name }];
        const rows9 = [...members];
        while (rows9.length < 9) rows9.push({ first_name: '', last_name: '', father_name: '', class_name: '' });

        let feeBody = (slip.line_items || []).map((li) =>
            `<tr><td>${li.head_name.replace('Family Monthly Fee', 'Monthly Fee')}${li.note ? ` (${li.note})` : ''}</td><td>${fmtR(parseFloat(li.amount as any))}</td></tr>`
        ).join('');
        if (prevPaid > 0) feeBody += `<tr><td>Previous Payment (Credit)</td><td>\u2212 ${fmtR(prevPaid)}</td></tr>`;
        feeBody += `<tr><td><strong>Total Payable Amount</strong></td><td><strong>${fmtR(total)}</strong></td></tr>`;
        feeBody += `<tr class="thick"><td><strong>Receiving Amount</strong></td><td><strong>${fmtR(receivingAmt)}</strong></td></tr>`;
        feeBody += `<tr class="thick"><td><strong>Balance Amount</strong></td><td><strong>${fmtR(balance)}</strong></td></tr>`;

        const studentBody = rows9.map(m =>
            `<tr><td>${m.first_name || ''} ${m.last_name || ''}</td><td>${m.father_name || ''}</td><td>${m.class_name || ''} ${m.section_name ? m.section_name : ''}</td></tr>`
        ).join('');

        const phones = [school.phone_number, school.school_phone2, school.school_phone3].filter(Boolean).join(' ; ');
        const logoHtml = school.school_logo_url
            ? `<img src="${school.school_logo_url}" style="width:16mm;height:16mm;object-fit:contain;margin-right:3mm;flex-shrink:0;" />`
            : `<div style="width:16mm;height:16mm;background-color:#007bff;margin-right:3mm;flex-shrink:0;"></div>`;

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Fee Receipt</title>
  <style>
    @page { margin: 0; }
    html, body { margin: 0; padding: 0; width: 72mm; box-sizing: border-box; font-family: Arial, sans-serif; color: #000; }
    .voucher { width: 100%; padding: 3mm; display: flex; flex-direction: column; box-sizing: border-box; }
    .header { display: flex; flex-direction: column; align-items: center; justify-content: center; margin-bottom: 2mm; }
    .school-name { font-size: 12pt; font-weight: bold; line-height: 1.2; text-transform: uppercase; text-align: center; margin-top: 1mm; }
    .address-block { text-align: center; font-size: 8.5pt; margin-bottom: 1mm; line-height: 1.3; }
    .address-block p { margin: 0; }
    hr { border: 0; border-top: 1px dashed #000; margin: 1.5mm 0; }
    .voucher-title { text-align: center; font-size: 11pt; font-weight: bold; text-transform: uppercase; margin: 1mm 0; }
    .info { font-size: 8.5pt; margin-bottom: 2mm; line-height: 1.4; }
    .info-row { display: flex; justify-content: space-between; margin-bottom: 0.5mm; }
    .info-row2 { margin-bottom: 0.5mm; }
    .section-label { font-size: 10pt; font-weight: bold; margin-bottom: 0; margin-top: 3mm; text-align: center; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; padding: 1mm 0; }
    table { width: 100%; border-collapse: collapse; font-size: 8.5pt; margin-bottom: 3mm; table-layout: fixed; word-wrap: break-word; }
    th, td { padding: 1.5mm 0.5mm; text-align: center; }
    th { border-bottom: 1.5px solid #000; font-weight: bold; }
    td { border-bottom: 1px dotted #ccc; }
    .details tbody td:nth-child(1) { text-align: left; }
    .details tbody td:nth-child(2) { text-align: right; }
    tr.thick td { border-top: 1.5px dashed #000; border-bottom: none; font-weight: bold; padding-top: 1.5mm; }
    .students th:nth-child(1), .students td:nth-child(1) { text-align: left; }
    .students th:nth-child(2), .students td:nth-child(2) { text-align: left; }
    .students th:nth-child(3), .students td:nth-child(3) { text-align: right; }
    .spacer { flex-grow: 1; }
    .thank-you { text-align: center; font-size: 10pt; font-weight: bold; margin-top: 3mm; margin-bottom: 2mm; }
    .print-btn { display: block; width: 100%; margin-top: 4mm; padding: 2mm; font-size: 10pt; font-weight: bold; background: #007bff; color: #fff; border: none; border-radius: 2mm; cursor: pointer; }
    @media print { .print-btn { display: none; } }
  </style>
</head>
<body>
  <div class="voucher">
    <div class="header">${logoHtml}<div class="school-name">${school.school_name || 'SCHOOL NAME'}</div></div>
    <div class="address-block"><p>${school.school_address || ''}</p><p>${phones}</p></div>
    <hr><div class="voucher-title">Fee Receipt</div><hr>
    <div class="info">
      <div class="info-row">
        <div>Voucher No: <strong><u>${zeroPad(slip.slip_id)}</u></strong></div>
        <div>Family ID: <strong><u>${slip.family_id || '\u2014'}</u></strong></div>
      </div>
      <div class="info-row2">Fee Submission Date: <strong><u>${fmtD(submissionDate)}</u></strong></div>
    </div>
    <div class="section-label">Students Details</div>
    <table class="students"><thead><tr><th>Student Name</th><th>Father Name</th><th>Class</th></tr></thead><tbody>${studentBody}</tbody></table>
    <div class="section-label">Fee Details</div>
    <table class="details"><thead><tr><th>Fee Description</th><th>Amount</th></tr></thead><tbody>${feeBody}</tbody></table>
    <div class="thank-you">Thank You</div>
    <div class="spacer"></div>
  </div>
  <button class="print-btn" onclick="window.print()">&#128438; Print Receipt</button>
</body>
</html>`;

        const w = window.open('', '_blank', 'width=420,height=680,toolbar=0,menubar=0,scrollbars=1');
        if (w) {
            w.document.write(html);
            w.document.close();
            w.focus();
            setTimeout(() => w.print(), 250);
        }
    };
       ============================================================================ */

    /* ============================================================================
       NEW THERMAL FEE RECEIPT (Strictly matching fee-voucher thermal printer.html)
       ============================================================================ */
    const openReceiptWindow = (
        slip: SlipRow,
        receivingAmt: number,
        submissionDate: string,
        prevPaid: number,
        priorPayments: Payment[] = []
    ) => {
        const escStr = (text: unknown): string => {
            return String(text ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        };

        const toOrdinal = (n: number) => {
            const mod100 = n % 100;
            if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
            switch (n % 10) {
                case 1: return `${n}st`;
                case 2: return `${n}nd`;
                case 3: return `${n}rd`;
                default: return `${n}th`;
            }
        };

        const totalPayable = parseFloat(slip.total_amount as any) || 0;
        const totalReceivedBefore = prevPaid || 0;
        const totalReceivedNow = totalReceivedBefore + receivingAmt;
        const remainingBalance = Math.max(0, totalPayable - totalReceivedNow);

        const fmtMoney = (n: number) => {
            const num = Number(n) || 0;
            return num.toLocaleString('en-PK') + '/-';
        };

        const fmtD = (d: string | Date | null) => {
            if (!d) return '\u2014';
            try {
                if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim())) {
                    const parts = d.trim().split('-');
                    return `${parts[2]}-${parts[1]}-${parts[0]}`;
                }
                const dt = new Date(d);
                return ("0" + dt.getDate()).slice(-2) + "-" + ("0" + (dt.getMonth() + 1)).slice(-2) + "-" + dt.getFullYear();
            } catch {
                return String(d);
            }
        };

        const zeroPad = (n: number) => String(n).padStart(5, '0');

        // Students list: exactly 1 row per student, no blank filler rows
        const members: any[] = (slip.family_members && slip.family_members.length > 0)
            ? slip.family_members
            : [{
                first_name: slip.first_name,
                last_name: slip.last_name,
                father_name: slip.father_name || '',
                class_name: slip.class_name,
                section_name: slip.section_name
            }];

        const studentRows = members.map(m => {
            const stuName = `${m.first_name || ''} ${m.last_name || ''}`.trim() || '—';
            const fName = (m.father_name || slip.father_name || '').trim();
            const cls = `${m.class_name || ''}${m.section_name ? ` (${m.section_name})` : ''}`.trim();
            return `<tr>
                <td>${escStr(stuName)}</td>
                <td>${escStr(fName)}</td>
                <td>${escStr(cls)}</td>
            </tr>`;
        }).join('');

        // Fee Details: 1 row per fee head with Sr.#
        const lineItems = slip.line_items || [];
        let feeRows = '';
        let srNo = 0;

        if (lineItems.length > 0) {
            lineItems.forEach(li => {
                srNo++;
                let desc = li.head_name.replace('Family Monthly Fee', 'Monthly Fee') + (li.note ? ` (${li.note})` : '');
                if (li.class_collected_amount && li.class_collected_amount > 0) {
                    desc += ` [Class Coll: PKR ${li.class_collected_amount.toLocaleString('en-PK')}]`;
                }
                feeRows += `<tr>
                    <td>${srNo}</td>
                    <td>${escStr(desc)}</td>
                    <td>${fmtMoney(parseFloat(li.amount as any) || 0)}</td>
                </tr>`;
            });
        } else {
            srNo++;
            feeRows += `<tr>
                <td>${srNo}</td>
                <td>Monthly Fee</td>
                <td>${fmtMoney(totalPayable)}</td>
            </tr>`;
        }

        // Subtotal row (Total Payable)
        srNo++;
        feeRows += `<tr class="subtotal-row">
            <td>${srNo}</td>
            <td>Total Payable</td>
            <td>${fmtMoney(totalPayable)}</td>
        </tr>`;

        // Prior Payable Installment(s) + Current Receiving Amount & Remaining Balance
        const surplusAdvance = Math.max(0, totalReceivedNow - totalPayable);
        const orderedPrior = priorPayments && priorPayments.length > 0 ? priorPayments : [];
        const hasPriorPayments = orderedPrior.length > 0 || totalReceivedBefore > 0;

        if (orderedPrior.length === 1) {
            const p1 = orderedPrior[0];
            const p1Amt = parseFloat(p1.amount_paid as any) || 0;
            const p1Date = p1.payment_date ? ` (${fmtD(p1.payment_date)})` : '';
            feeRows += `
            <tr class="divider-row">
                <td colspan="2">First Payable Amount${escStr(p1Date)}</td>
                <td>- ${fmtMoney(p1Amt)}</td>
            </tr>`;
            feeRows += `
            <tr class="payment-row">
                <td colspan="2">2nd Payable Amount Received</td>
                <td>${fmtMoney(receivingAmt)}</td>
            </tr>`;
        } else if (orderedPrior.length >= 2) {
            orderedPrior.forEach((p, idx) => {
                const pAmt = parseFloat(p.amount_paid as any) || 0;
                const pDate = p.payment_date ? ` (${fmtD(p.payment_date)})` : '';
                feeRows += `
            <tr class="${idx === 0 ? 'divider-row' : 'payment-row'}">
                <td colspan="2">${toOrdinal(idx + 1)} Payable Amount${escStr(pDate)}</td>
                <td>- ${fmtMoney(pAmt)}</td>
            </tr>`;
            });
            feeRows += `
            <tr class="payment-row">
                <td colspan="2">${toOrdinal(orderedPrior.length + 1)} Payable Amount Received</td>
                <td>${fmtMoney(receivingAmt)}</td>
            </tr>`;
        } else if (totalReceivedBefore > 0) {
            feeRows += `
            <tr class="divider-row">
                <td colspan="2">First Payable Amount</td>
                <td>- ${fmtMoney(totalReceivedBefore)}</td>
            </tr>`;
            feeRows += `
            <tr class="payment-row">
                <td colspan="2">2nd Payable Amount Received</td>
                <td>${fmtMoney(receivingAmt)}</td>
            </tr>`;
        } else {
            feeRows += `
            <tr class="${hasPriorPayments ? 'payment-row' : 'divider-row'}">
                <td colspan="2">Receiving Amount</td>
                <td>${fmtMoney(receivingAmt)}</td>
            </tr>`;
        }
        feeRows += `
            <tr class="bold-row">
                <td colspan="2">Remaining Balance</td>
                <td>${fmtMoney(remainingBalance)}</td>
            </tr>`;
        if (surplusAdvance > 0) {
            feeRows += `
            <tr class="bold-row" style="color: #0369a1;">
                <td colspan="2">Advance Fee Receiving</td>
                <td>+ ${fmtMoney(surplusAdvance)}</td>
            </tr>`;
        }

        // School details & contacts
        const phoneParts: string[] = [];
        if (school.phone_number) {
            phoneParts.push(...school.phone_number.split(/[\/,;]+/).map(p => p.trim()).filter(Boolean));
        }
        if (school.school_phone2) {
            phoneParts.push(...school.school_phone2.split(/[\/,;]+/).map(p => p.trim()).filter(Boolean));
        }
        if (school.school_phone3) {
            phoneParts.push(...school.school_phone3.split(/[\/,;]+/).map(p => p.trim()).filter(Boolean));
        }
        const phones = phoneParts.length > 0
            ? phoneParts.join(' ; ')
            : '0300-7730141 ; 0308-7696430 ; 067-3366383';

        const logoUrl = school.school_logo_url || '';
        const rawSchoolName = (school.school_name || 'Shaheen English Model School\nVehari').trim();
        let schoolNameFormatted = escStr(rawSchoolName);
        if (schoolNameFormatted.includes('\n')) {
            schoolNameFormatted = schoolNameFormatted.split('\n').join('<br>');
        } else if (/Vehari$/i.test(schoolNameFormatted)) {
            schoolNameFormatted = schoolNameFormatted.replace(/\s+(Vehari)$/i, '<br>$1');
        }
        const schoolAddress = school.school_address || '83/M Madina Colony Vehari';

        const logoImgHtml = logoUrl
            ? `<img src="${escStr(logoUrl)}" alt="Logo" style="width:16mm;height:16mm;max-width:100%;max-height:100%;object-fit:contain;display:block;" />`
            : '';

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Fee Receipt</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  html {
    margin: 0;
    padding: 0;
    width: 80mm;
    max-width: 80mm;
    background: #fff;
  }
  body {
    margin: 0 auto;
    padding: 1.5mm 5.5mm;
    width: 80mm;
    max-width: 80mm;
    font-family: Arial, Helvetica, sans-serif;
    font-weight: 400;
    color: #000;
    background: #fff;
    text-rendering: geometricPrecision;
  }
  .voucher {
    width: 100%;
    padding: 1.5px;
    box-sizing: border-box;
    border: 2px solid #000;
    border-radius: 3.5mm;
    background: #fff;
  }
  .voucher-inner {
    width: 100%;
    padding: 2.4mm 1.8mm;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    border: 1.2px solid #000;
    border-radius: 2.8mm;
    background: #fff;
  }

  .header { display: flex; align-items: center; gap: 2.2mm; margin-bottom: 2mm; }
  .logo-box { width: 16mm; height: 16mm; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
  .logo-box.empty { border: 1.4px solid #000; border-radius: 2mm; }
  .school-name { font-size: 10.5pt; font-weight: 700; line-height: 1.22; text-transform: uppercase; color: #000; }

  .address-block { text-align: center; font-size: 8pt; font-weight: 400; margin-bottom: 1.2mm; line-height: 1.32; color: #000; }
  .address-block p { margin: 0; }
  hr { border: 0; border-top: 1.5px dashed #000; margin: 1.5mm 0; }
  .voucher-title { text-align: center; font-size: 10.5pt; font-weight: 700; text-transform: uppercase; margin: 1mm 0; letter-spacing: 0.4px; color: #000; }

  .info { font-size: 8pt; font-weight: 400; margin-bottom: 2mm; line-height: 1.45; color: #000; }
  .info-row { display: flex; justify-content: space-between; align-items: baseline; gap: 1mm; white-space: nowrap; font-size: 6.8pt; margin-bottom: 0.6mm; width: 100%; }
  .info-row .voucher-no { flex-shrink: 0; white-space: nowrap; }
  .info-row .family-id { flex-shrink: 0; white-space: nowrap; text-align: right; padding-right: 0.5mm; }
  .info-row2 { margin-bottom: 0.6mm; }
  .info strong { font-weight: 700; }

  .section-label { font-size: 9pt; font-weight: 700; margin: 2.8mm 0 1mm; color: #000; }

  table { width: 100%; border-collapse: collapse; font-size: 8pt; font-weight: 400; margin-bottom: 2.8mm; table-layout: fixed; word-wrap: break-word; color: #000; }
  th, td { border: 1.3px solid #000; padding: 1.2mm 0.9mm; text-align: center; color: #000; }
  th { font-weight: 700; }

  .students th:nth-child(1), .students td:nth-child(1) { text-align: left; }
  .students th:nth-child(2), .students td:nth-child(2) { text-align: left; }

  .details th:nth-child(1), .details td:nth-child(1) { width: 12%; }
  .details th:nth-child(2), .details td:nth-child(2) { text-align: left; }
  .details th:nth-child(3), .details td:nth-child(3) { text-align: right; }
  .details tr.subtotal-row td { font-weight: 700; }
  .details tr.divider-row td { font-weight: 700; border-top: 2px solid #000; }
  .details tr.bold-row td { font-weight: 700; }
  .details tr.divider-row td:first-child,
  .details tr.payment-row td:first-child,
  .details tr.bold-row td:first-child { text-align: left; }

  .thank-you { text-align: center; font-size: 9.5pt; font-weight: 700; margin-top: 2.8mm; margin-bottom: 2mm; color: #000; }
  .spacer { flex-grow: 1; }

  .dev-branding {
    margin-top: 2.2mm;
    padding-top: 1.8mm;
    border-top: 1.2px dashed #000;
    text-align: center;
    font-size: 5.8pt;
    font-weight: 400;
    line-height: 1.38;
    letter-spacing: 0;
    color: #000;
  }
  .dev-branding .dev-title {
    margin: 0 0 0.6mm 0;
    font-weight: 400;
  }
  .dev-branding .dev-title strong {
    font-weight: 700;
    letter-spacing: 0.1px;
  }
  .dev-branding .dev-website {
    margin: 0 0 0.4mm 0;
    font-size: 7pt;
    font-weight: 400;
    letter-spacing: 0;
  }
  .dev-branding .dev-contact {
    margin: 0;
    font-size: 7.8pt;
    font-weight: 700;
    letter-spacing: 0;
  }

  .no-print { margin-top: 4mm; text-align: center; padding-bottom: 6mm; }
  .print-btn {
    display: inline-block;
    padding: 7px 18px;
    font-size: 9pt;
    font-weight: bold;
    font-family: Arial, sans-serif;
    background: #000;
    color: #fff;
    border: none;
    border-radius: 4px;
    cursor: pointer;
  }
  .print-btn:hover { background: #333; }

  @media print {
    @page { size: 80mm auto; margin: 0; }
    html {
      width: 80mm !important;
      max-width: 80mm !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #fff !important;
    }
    body {
      width: 80mm !important;
      max-width: 80mm !important;
      margin: 0 !important;
      padding: 1.5mm 5.5mm !important;
      background: #fff !important;
      color: #000 !important;
      text-rendering: geometricPrecision !important;
    }
    .no-print { display: none !important; }
  }
</style>
</head>
<body>
  <div class="voucher">
    <div class="voucher-inner">
      <div class="header">
        <div class="logo-box${logoUrl ? '' : ' empty'}">
          ${logoImgHtml}
        </div>
        <div class="school-name">${schoolNameFormatted}</div>
      </div>
      <div class="address-block">
        <p>${escStr(schoolAddress)}</p>
        <p>${escStr(phones)}</p>
      </div>
      <hr><div class="voucher-title">Fee Receipt</div><hr>
      <div class="info">
        <div class="info-row">
          <div class="voucher-no">Voucher No: <strong><u>${zeroPad(slip.slip_id)}</u></strong></div>
          <div class="family-id">Family ID: <strong><u>${escStr(slip.family_id || '—')}</u></strong></div>
        </div>
        <div class="info-row2">Fee Submission Date: <strong><u>${fmtD(submissionDate)}</u></strong></div>
      </div>

      <div class="section-label">Students Details</div>
      <table class="students">
        <thead><tr><th>Student Name</th><th>Father Name</th><th>Class (Sec)</th></tr></thead>
        <tbody>${studentRows}</tbody>
      </table>

      <div class="section-label">Fee Details</div>
      <table class="details">
        <thead><tr><th>Sr.#</th><th>Fee Description</th><th>Amount</th></tr></thead>
        <tbody>${feeRows}</tbody>
      </table>

      <div class="thank-you">Thank You</div>
      <div class="spacer"></div>

      <div class="dev-branding">
        <p class="dev-title">Software Designed &amp; Developed by <strong>FALCON SWIFT PVT. LTD.</strong></p>
        <p class="dev-website">Website: www.falconswift.online</p>
        <p class="dev-contact">Contact: 03208624173, 03263392082</p>
      </div>
    </div>
  </div>

  <div class="no-print">
    <button class="print-btn" onclick="window.print()">🖨️ Print Receipt</button>
  </div>

  <script>
    window.onload = function() {
      var img = document.querySelector('.logo-box img');
      if (img && !img.complete) {
        img.onload = function() { window.print(); };
        img.onerror = function() { window.print(); };
      } else {
        setTimeout(function() { window.print(); }, 120);
      }
    };
  </script>
</body>
</html>`;

        const w = window.open('', '_blank', 'width=440,height=720,toolbar=0,menubar=0,scrollbars=1');
        if (w) {
            w.document.write(html);
            w.document.close();
            w.focus();
        }
    };

    const deletePayment = async (paymentId: number) => {
        if (isSlipReadOnly(activeSlip)) {
            notify.error('Previous month vouchers are locked (History & Print Only). Payment reversal is disabled.');
            return;
        }
        if (!window.confirm('Reverse this payment? The collection will be removed and slip balance recalculated.')) return;
        setDeletingPaymentId(paymentId);
        try {
            const r = await fetch(`${API}/fee-slips/payments/${paymentId}`, { method: 'DELETE' });
            const d = await r.json();
            if (!r.ok) throw new Error(d.error);
            // Refresh payments list
            const rh = await fetch(`${API}/fee-slips/${activeSlip!.slip_id}`);
            const dh = await rh.json();
            setSlipPayments(dh.payments || []);
            // Update slip in list + active slip
            setSlips(prev => prev.map(s => s.slip_id === activeSlip!.slip_id
                ? { ...s, paid_amount: d.slip.paid_amount, status: d.slip.status } : s));
            setActiveSlip(prev => prev ? { ...prev, paid_amount: d.slip.paid_amount, status: d.slip.status } : null);
            // Re-fetch all slips silently OPB reversal may have updated older slips in DB
            silentReload();

            // Broadcast fee payment change so Dashboard Cards, Recent Fee Payments, and Reports update instantly
            if (typeof window !== 'undefined') {
                const ts = Date.now().toString();
                localStorage.setItem('fee_payment_last_updated', ts);
                window.dispatchEvent(new CustomEvent('fee-payment-updated', { detail: { action: 'reverse', paymentId } }));
            }
        } catch (e: any) { alert('Error: ' + e.message); }
        finally { setDeletingPaymentId(null); }
    };

    const handlePay = async (shouldPrint = false) => {
        if (isSlipReadOnly(activeSlip)) {
            notify.error('Previous month vouchers are locked (History & Print Only). Collect & Advance are disabled.');
            return;
        }
        const activeVals = { ...headPayVals };
        waivedItemIds.forEach(id => {
            delete activeVals[id.toString()];
        });

        const receivingSnap = Object.values(activeVals).reduce((sum, v) => sum + (parseFloat(v as string) || 0), 0);
        if (receivingSnap <= 0 && waivedItemIds.length === 0) { notify.error('Enter a valid amount or waive fine.'); return; }

        // Snapshot before state changes (needed for receipt after async updates)
        const prevPaidSnap = parseFloat(activeSlip!.paid_amount as any);
        const prevPaymentIdsSnap = new Set(slipPayments.map(p => p.payment_id));
        const priorPaymentsSnap = sortPaymentsAsc(slipPayments);
        const slipSnap = { ...activeSlip! };
        const payDateSnap = payDate;
        setPaying(true);
        try {
            const r = await fetch(`${API}/fee-slips/${activeSlip!.slip_id}/pay`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    amount_paid: receivingSnap,
                    head_breakdown: activeVals,
                    payment_method: payMethod,
                    payment_date: payDateSnap,
                    received_by: receivedBy,
                    reference_no: refNo,
                    notes,
                    is_printed: shouldPrint,
                    waived_item_ids: waivedItemIds
                })
            });
            const d = await r.json();
            if (!r.ok) throw new Error(d.error);
            if (d.advance_surplus && d.advance_surplus > 0) {
                notify.success(`Payment recorded! Rs. ${Number(d.advance_surplus).toLocaleString()} surplus credited to Advance Wallet.`);
            } else {
                notify.success(waivedItemIds.length > 0 ? 'Payment & fine waiver recorded successfully!' : 'Payment recorded successfully!');
            }
            // Refresh history
            const rh = await fetch(`${API}/fee-slips/${activeSlip!.slip_id}`);
            const dh = await rh.json();
            const refreshedPayments: Payment[] = dh.payments || [];
            setSlipPayments(refreshedPayments);
            // Update slip in list
            setSlips(prev => prev.map(s => s.slip_id === activeSlip!.slip_id ? { ...s, total_amount: d.slip.total_amount, paid_amount: d.slip.paid_amount, status: d.slip.status } : s));
            setStats(prev => prev ? {
                ...prev,
                paid_amount: (prev.paid_amount || 0) + receivingSnap,
                paid_count: d.slip.status === 'paid' && !['satteled', 'settled'].includes(d.slip.status) ? (prev.paid_count + 1) : prev.paid_count,
                unpaid_count: d.slip.status !== 'unpaid' && activeSlip?.status === 'unpaid' ? Math.max(0, prev.unpaid_count - 1) : prev.unpaid_count,
                partial_count: d.slip.status === 'partial' ? (activeSlip?.status === 'unpaid' ? prev.partial_count + 1 : prev.partial_count) :
                    d.slip.status === 'paid' && (activeSlip?.status === 'partial') ? Math.max(0, prev.partial_count - 1) : prev.partial_count,
                settled_count: prev.settled_count || 0
            } : null);
            setActiveSlip(prev => prev ? { ...prev, total_amount: d.slip.total_amount, paid_amount: d.slip.paid_amount, status: d.slip.status, line_items: dh.line_items || prev.line_items, advance_balance: dh.advance_balance ?? (prev as any).advance_balance } : null);
            setHeadPayVals({});
            setWaivedItemIds([]);
            // Open receipt in new window after successful payment
            if (shouldPrint && receivingSnap > 0) {
                let priorForReceipt = priorPaymentsSnap;
                if (prevPaymentIdsSnap.size > 0 && refreshedPayments.length > 0) {
                    const matchedPrior = refreshedPayments.filter(p => prevPaymentIdsSnap.has(p.payment_id));
                    if (matchedPrior.length > 0) priorForReceipt = sortPaymentsAsc(matchedPrior);
                } else if (refreshedPayments.length > 1) {
                    const newestPayment = refreshedPayments.reduce((best, cur) => cur.payment_id > best.payment_id ? cur : best, refreshedPayments[0]);
                    priorForReceipt = sortPaymentsAsc(refreshedPayments.filter(p => p.payment_id !== newestPayment.payment_id));
                }
                openReceiptWindow(slipSnap, receivingSnap, payDateSnap, prevPaidSnap, priorForReceipt);
            }
            // Re-fetch all slips silently waterfall may have updated older slips in DB
            silentReload();

            // Broadcast fee payment change so Dashboard Cards, Recent Fee Payments, and Reports update instantly
            if (typeof window !== 'undefined') {
                const ts = Date.now().toString();
                localStorage.setItem('fee_payment_last_updated', ts);
                window.dispatchEvent(new CustomEvent('fee-payment-updated', { detail: { action: 'pay' } }));
            }
        } catch (e: any) { notify.error(e.message); }
        finally { setPaying(false); }
    };

    // Filtered slips (Search filter across slips, scoped by active color toggle if selected)
    const filtered = slips.filter(s => {
        if (search && search.trim()) {
            const rawQ = search.toLowerCase().trim();
            const qTokens = rawQ.split(/\s+/).filter(Boolean);
            if (qTokens.length === 0) return true;

            const studentName = `${s.first_name || ''} ${s.last_name || ''}`;
            const fatherName = s.father_name || '';
            const admno = s.admission_no || '';
            const famId = s.family_id || '';
            const fPhone = s.father_phone || '';
            const className = s.class_name || '';
            const sectionName = s.section_name || '';
            const slipNo = s.slip_id ? String(s.slip_id) : '';
            const slipMonth = s.month ? (MONTHS[s.month - 1] || '') : '';
            const slipYear = s.year ? String(s.year) : '';

            const membersNameText = (s.family_members || []).map((m: any) =>
                `${m.first_name || ''} ${m.last_name || ''} ${m.father_name || ''}`
            ).join(' ');

            const membersAdmText = (s.family_members || []).map((m: any) =>
                `${m.admission_no || ''}`
            ).join(' ');

            const membersText = (s.family_members || []).map((m: any) =>
                `${m.first_name || ''} ${m.last_name || ''} ${m.father_name || ''} ${m.admission_no || ''} ${m.class_name || ''} ${m.section_name || ''}`
            ).join(' ');

            if (searchMode === 'family') {
                const famLower = famId.toLowerCase();
                return qTokens.every(token => famLower.includes(token));
            }
            if (searchMode === 'admission') {
                const admCorpus = `${admno} ${membersAdmText}`.toLowerCase();
                return qTokens.every(token => admCorpus.includes(token));
            }
            if (searchMode === 'contact') {
                const normalizedPhone = fPhone.replace(/[\s-]+/g, '').toLowerCase();
                const phoneCorpus = `${fPhone.toLowerCase()} ${normalizedPhone}`;
                return qTokens.every(token => phoneCorpus.includes(token.replace(/[\s-]+/g, '')));
            }
            if (searchMode === 'name') {
                const nameCorpus = `${studentName} ${fatherName} ${membersNameText}`.toLowerCase();
                return qTokens.every(token => nameCorpus.includes(token));
            }

            const fullCorpus = `${studentName} ${fatherName} ${admno} ${famId} ${fPhone} ${className} ${sectionName} ${slipNo} ${slipMonth} ${slipYear} ${membersText}`.toLowerCase();

            return qTokens.every(token => fullCorpus.includes(token));
        }
        return true;
    });

    // Group slips by student/family one row per student
    // NOTE: Each slip already embeds previous months' unpaid balance as "Previous Balance" line item.
    //       So we NEVER sum across slips we only look at the LATEST slip per student.
    const allGroups: AccountGroup[] = (() => {
        const map = new Map<string, AccountGroup>();
        filtered.forEach(slip => {
            const key = slip.family_id ? `fam_${slip.family_id}` : `stu_${slip.student_id}`;
            if (!map.has(key)) {
                map.set(key, {
                    key, student_id: slip.student_id,
                    first_name: slip.first_name, last_name: slip.last_name,
                    admission_no: slip.admission_no, father_name: slip.father_name,
                    father_phone: slip.father_phone, class_name: slip.class_name, section_name: slip.section_name,
                    family_id: slip.family_id, is_family_slip: Boolean(slip.is_family_slip || slip.family_id),
                    family_members: slip.family_members,
                    latest_slip: slip, latest_unpaid: slip,
                    latest_paid: null, has_payments: false,
                    balance: 0, is_trusted: false, slips: [], status: 'paid',
                    advance_balance: parseFloat((slip as any).advance_balance || 0),
                });
            }
            const g = map.get(key)!;
            if (slip.family_members && slip.family_members.length > 0) {
                g.family_members = slip.family_members;
            }
            if (slip.is_family_slip || slip.family_id) {
                g.is_family_slip = true;
            }
            g.advance_balance = Math.max(g.advance_balance || 0, parseFloat((slip as any).advance_balance || 0));
            // Track latest slip (highest year, then highest month)
            const isNewer = slip.year > g.latest_slip.year ||
                (slip.year === g.latest_slip.year && slip.month > g.latest_slip.month);
            if (isNewer) g.latest_slip = slip;
            // Track latest slip with payments (paid_amount > 0)
            if (parseFloat(slip.paid_amount as any) > 0) {
                g.has_payments = true;
                if (!g.latest_paid ||
                    slip.year > g.latest_paid.year ||
                    (slip.year === g.latest_paid.year && slip.month > g.latest_paid.month)) {
                    g.latest_paid = slip;
                }
            }
            g.slips.push(slip);
        });
        // After collecting all slips, find the latest unpaid/partial per group
        map.forEach(g => {
            // For family groups, ensure primary student info reflects the ACTIVE family lead
            if (g.is_family_slip && g.family_members && g.family_members.length > 0) {
                const activeMembers = g.family_members.filter((m: any) => (m.status || 'Active').toLowerCase() === 'active');
                const activeLead = activeMembers.length > 0 ? activeMembers[0] : null;
                if (activeLead) {
                    g.first_name = activeLead.first_name;
                    g.last_name = activeLead.last_name;
                    g.admission_no = activeLead.admission_no;
                    g.class_name = activeLead.class_name;
                    g.student_id = activeLead.student_id;
                    if (activeLead.section_name) g.section_name = activeLead.section_name;
                    if (activeLead.father_name) g.father_name = activeLead.father_name;
                }
            }

            const isTrustedCat = (cat?: string) => {
                const c = (cat || '').trim().toLowerCase();
                return c === 'trusted' || c === 'trusted category';
            };
            const memberList = g.family_members || [];
            let isTrustedGroup = false;
            if (memberList.length > 0) {
                const activeMembers = memberList.filter((m: any) => (m.status || 'Active').toLowerCase() === 'active');
                const cohort = activeMembers.length > 0 ? activeMembers : memberList;
                isTrustedGroup = cohort.every((m: any) => isTrustedCat(m.category));
            } else {
                isTrustedGroup = Boolean(
                    (g.latest_slip as any)?.is_trusted ||
                    isTrustedCat(g.latest_slip?.category)
                );
            }
            g.is_trusted = isTrustedGroup;

            // Find any slip with a positive unpaid balance
            const unpaid = g.slips
                .filter(s => {
                    const tot = parseFloat(s.total_amount as any || 0);
                    const paid = parseFloat(s.paid_amount as any || 0);
                    return (tot - paid) > 0;
                })
                .sort((a, b) => (b.year - a.year) || (b.month - a.month));

            const hasAdvance = g.advance_balance > 0;
            const hasAdvanceAdjusted = g.slips.some(s =>
                parseFloat((s as any).advance_adjusted || 0) > 0 ||
                (s.line_items || []).some(li =>
                    (li.head_name || '').toLowerCase().includes('advance fee adjusted') &&
                    Math.abs(parseFloat(li.amount as any || 0)) > 0
                )
            );

            if (unpaid.length > 0) {
                g.latest_unpaid = unpaid[0];
                const tot = parseFloat(g.latest_unpaid.total_amount as any || 0);
                const paid = parseFloat(g.latest_unpaid.paid_amount as any || 0);
                g.balance = Math.max(0, tot - paid);
            } else {
                g.latest_unpaid = g.latest_slip;
                const tot = parseFloat(g.latest_slip.total_amount as any || 0);
                const paid = parseFloat(g.latest_slip.paid_amount as any || 0);
                g.balance = Math.max(0, tot - paid);
            }

            const isSettledStatus = ['satteled', 'settled'].includes((g.latest_slip?.status || '').toLowerCase()) ||
                ['satteled', 'settled'].includes((g.latest_unpaid?.status || '').toLowerCase());
            const isTrustedSettled = isTrustedGroup && g.balance <= 0 && parseFloat(g.latest_slip?.total_amount as any || 0) <= 0;

            // Primary status categorization
            // Families with prior advance adjusted or wallet advance + remaining balance > 0 are classified as 'partial' instead of 'unpaid'
            if (isTrustedGroup && (isTrustedSettled || isSettledStatus)) {
                g.status = 'satteled';
            } else if (hasAdvance && g.balance <= 0) {
                g.status = 'advanced';
            } else if (g.balance <= 0) {
                g.status = 'paid';
            } else if (g.has_payments || hasAdvanceAdjusted || hasAdvance || (unpaid.length > 0 && parseFloat(g.latest_unpaid.paid_amount as any || 0) > 0)) {
                g.status = 'partial';
            } else {
                g.status = 'unpaid';
            }
        });
        return Array.from(map.values());
    })();

    // Stats breakdown calculated from all loaded accounts
    const statsBreakdown = useMemo(() => {
        const total = allGroups.length;
        const settled = allGroups.filter(g => ['satteled', 'settled'].includes((g.status || '').toLowerCase())).length;
        const paid = allGroups.filter(g => g.status === 'paid').length;
        const partial = allGroups.filter(g => g.status === 'partial').length;
        const unpaid = allGroups.filter(g => g.status === 'unpaid').length;
        const advanced = allGroups.filter(g => g.status === 'advanced' || g.advance_balance > 0).length;
        return { total, settled, paid, partial, unpaid, advanced };
    }, [allGroups]);

    const groupedFiltered: AccountGroup[] = useMemo(() => {
        let result: AccountGroup[] = [...allGroups];
        if (statusFilter !== 'all') {
            if (statusFilter === 'advanced') {
                result = allGroups.filter(g => g.status === 'advanced' || g.advance_balance > 0);
            } else if (statusFilter === 'satteled' || statusFilter === 'settled') {
                result = allGroups.filter(g => ['satteled', 'settled'].includes((g.status || '').toLowerCase()) || g.is_trusted);
            } else {
                result = allGroups.filter(g => (g.status || '').toLowerCase() === statusFilter && !g.is_trusted && !['satteled', 'settled'].includes((g.status || '').toLowerCase()));
            }
        }

        // Sort: 1. Higher class to lower (10, 9, 8... 1, Prep, Nursery, Reception)
        //       2. Section alphabetical sequence (A, B, C...)
        //       3. Student name alphabetical (A to Z)
        result.sort((a, b) => {
            const rankA = getClassRank(a.class_name, classes);
            const rankB = getClassRank(b.class_name, classes);
            if (rankA !== rankB) {
                return rankB - rankA;
            }

            const secA = (a.section_name || '').trim().toUpperCase();
            const secB = (b.section_name || '').trim().toUpperCase();
            if (secA !== secB) {
                if (!secA) return 1;
                if (!secB) return -1;
                return secA.localeCompare(secB, undefined, { sensitivity: 'base' });
            }

            const nameA = `${a.first_name || ''} ${a.last_name || ''}`.trim().toLowerCase();
            const nameB = `${b.first_name || ''} ${b.last_name || ''}`.trim().toLowerCase();
            if (nameA !== nameB) {
                return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
            }
            return (a.admission_no || '').localeCompare(b.admission_no || '');
        });

        return result;
    }, [allGroups, statusFilter, classes]);

    const printVouchersList = () => {
        if (!groupedFiltered || groupedFiltered.length === 0) {
            notify.warning('No vouchers found to print.');
            return;
        }

        const printWindow = window.open('', '_blank', 'width=1100,height=800,scrollbars=yes,resizable=yes');
        if (!printWindow) {
            notify.error('Please allow popups to print report.');
            return;
        }

        const dateStr = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric' });
        const timeStr = new Date().toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit' });

        let totalBill = 0;
        let totalPaid = 0;
        let totalPending = 0;

        const tableRowsHtml = groupedFiltered.map((g, idx) => {
            const isSettled = ['satteled', 'settled'].includes((g.status || '').toLowerCase()) || g.is_trusted;
            const pending = isSettled ? 0 : (g.balance || 0);
            const paid = g.slips.reduce((sum, s) => sum + parseFloat(s.paid_amount as any || 0), 0);
            const bill = isSettled ? paid : (paid + pending);

            totalBill += bill;
            totalPaid += paid;
            totalPending += pending;

            const slipDesc = g.slips.length === 1
                ? `${MONTHS[(g.slips[0].month ?? 1) - 1]?.slice(0, 3)} ${g.slips[0].year}`
                : `${g.slips.length} months (${g.slips.map(s => MONTHS[(s.month ?? 1) - 1]?.slice(0, 3)).filter(Boolean).join(', ')})`;

            const studentDisplayName = `${g.first_name || ''} ${g.last_name || ''}`.trim();
            const classSec = `${g.class_name || '—'}${g.section_name ? ` (${g.section_name})` : ''}`;

            const statusColors: Record<string, { bg: string; text: string; label: string }> = {
                paid: { bg: '#e8f5e9', text: '#198754', label: 'Paid' },
                partial: { bg: '#fff3cd', text: '#d97706', label: 'Partial' },
                unpaid: { bg: '#fde8e8', text: '#dc3545', label: 'Unpaid' },
                satteled: { bg: '#e0f2fe', text: '#0284c7', label: 'Settled / Trusted' },
                settled: { bg: '#e0f2fe', text: '#0284c7', label: 'Settled / Trusted' },
                advanced: { bg: '#ede9fe', text: '#7c3aed', label: 'Advanced' }
            };
            const stBadge = statusColors[(g.status || '').toLowerCase()] || { bg: '#f3f4f6', text: '#4b5563', label: g.status };

            const familyBadge = g.is_family_slip ? '<span style="background:#e8f5f5;color:#215E61;padding:1px 4px;border-radius:3px;font-size:7pt;margin-left:4px;font-weight:bold;">Family</span>' : '';
            const trustedBadge = g.is_trusted ? '<span style="background:#e0f2fe;color:#0369a1;padding:1px 4px;border-radius:3px;font-size:7pt;margin-left:4px;font-weight:bold;">Trusted</span>' : '';

            return `
                <tr style="border-bottom: 1px solid #e5e7eb; font-size: 8.5pt;">
                    <td style="text-align: center; padding: 6px 4px; color: #555;">${idx + 1}</td>
                    <td style="padding: 6px 8px; font-weight: 600; color: #111;">
                        ${studentDisplayName} ${familyBadge} ${trustedBadge}
                        <div style="font-size: 7.5pt; color: #666; font-weight: normal;">Adm: ${g.admission_no || '—'}${g.family_id ? ` · Fam: ${g.family_id}` : ''}</div>
                    </td>
                    <td style="padding: 6px 8px; font-size: 8pt; color: #333;">
                        ${g.father_name || '—'}
                        ${g.father_phone ? `<div style="font-size: 7.5pt; color: #666;">${g.father_phone}</div>` : ''}
                    </td>
                    <td style="text-align: center; padding: 6px 6px; font-weight: bold; color: #215E61; font-size: 8.5pt;">
                        ${classSec}
                    </td>
                    <td style="text-align: center; padding: 6px 6px; font-size: 8pt; color: #555;">
                        ${slipDesc}
                    </td>
                    <td style="text-align: right; padding: 6px 8px; font-weight: 600; color: #111;">
                        PKR ${bill.toLocaleString('en-PK')}
                    </td>
                    <td style="text-align: right; padding: 6px 8px; font-weight: 600; color: #198754;">
                        ${paid > 0 ? `PKR ${paid.toLocaleString('en-PK')}` : '—'}
                    </td>
                    <td style="text-align: right; padding: 6px 8px; font-weight: 700; color: ${isSettled ? '#0284c7' : pending > 0 ? '#dc3545' : '#198754'};">
                        ${isSettled ? '0 (Settled)' : pending > 0 ? `PKR ${pending.toLocaleString('en-PK')}` : '0 (Clear)'}
                    </td>
                    <td style="text-align: center; padding: 6px 6px;">
                        <span style="background:${stBadge.bg};color:${stBadge.text};padding:2px 6px;border-radius:10px;font-size:7.5pt;font-weight:bold;display:inline-block;">
                            ${stBadge.label}
                        </span>
                        ${g.advance_balance > 0 ? `<div style="font-size:7pt;color:#4338ca;margin-top:2px;font-weight:bold;">+PKR ${Number(g.advance_balance).toLocaleString('en-PK')} Adv</div>` : ''}
                    </td>
                </tr>
            `;
        }).join('');

        const selectedClassName = selectedClass ? (classes.find(c => c.class_id.toString() === selectedClass)?.class_name || selectedClass) : 'All Classes';

        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8" />
                <title>Fee Vouchers List - ${school.school_name || 'School'}</title>
                <style>
                    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; margin: 8mm 8mm; color: #111; background: #fff; }
                    .header { display: flex; align-items: center; justify-content: center; gap: 14px; margin-bottom: 8px; }
                    .logo { width: 55px; height: 55px; object-fit: contain; }
                    .school-name { font-size: 16pt; font-weight: bold; text-transform: uppercase; color: #215E61; text-align: center; margin: 0; line-height: 1.2; }
                    .school-sub { font-size: 8.5pt; text-align: center; margin-top: 3px; color: #555; }
                    .title-bar { background-color: #215E61; color: #fff; text-align: center; padding: 6px 10px; font-size: 10.5pt; font-weight: bold; text-transform: uppercase; margin: 8px 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; border-radius: 4px; letter-spacing: 0.5px; }
                    .meta-info { display: flex; justify-content: space-between; flex-wrap: wrap; font-size: 8.5pt; margin-bottom: 8px; border-bottom: 1px solid #ddd; padding-bottom: 5px; color: #333; }
                    .meta-item { margin-right: 15px; }
                    table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
                    th { background-color: #f1f5f9; border: 1px solid #cbd5e1; padding: 7px 6px; font-weight: 700; text-align: center; color: #1e293b; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                    td { border: 1px solid #e2e8f0; }
                    .totals-row td { background-color: #f8fafc; font-weight: bold; border-top: 2px solid #215E61; padding: 8px 6px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                    .action-bar { margin-bottom: 10px; display: flex; justify-content: flex-end; gap: 8px; }
                    .btn-print { background: #215E61; color: #fff; border: none; padding: 6px 14px; border-radius: 4px; font-weight: bold; cursor: pointer; font-size: 9pt; }
                    .btn-close { background: #e5e7eb; color: #374151; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer; font-size: 9pt; }
                    @media print {
                        .action-bar { display: none !important; }
                        body { margin: 5mm; }
                        @page { size: A4 landscape; margin: 8mm; }
                    }
                </style>
            </head>
            <body>
                <div class="action-bar">
                    <button class="btn-print" onclick="window.print()">🖨️ Print List</button>
                    <button class="btn-close" onclick="window.close()">Close</button>
                </div>
                <div class="header">
                    ${school.school_logo_url ? `<img src="${school.school_logo_url}" class="logo" alt="Logo" />` : ''}
                    <div>
                        <h1 class="school-name">${school.school_name || 'Smart School System'}</h1>
                        <div class="school-sub">${school.school_address || ''} ${school.phone_number ? `| Ph: ${school.phone_number}` : ''}</div>
                    </div>
                </div>
                <div class="title-bar">
                    FEE VOUCHERS LIST / COLLECTION REPORT ${statusFilter !== 'all' ? `(${statusFilter.toUpperCase()})` : ''}
                </div>
                <div class="meta-info">
                    <div>
                        <span class="meta-item"><strong>Academic Session:</strong> ${activeYear?.year_name || year}</span>
                        <span class="meta-item"><strong>Class:</strong> ${selectedClassName}</span>
                        <span class="meta-item"><strong>Status:</strong> ${statusFilter.toUpperCase()}</span>
                        ${search ? `<span class="meta-item"><strong>Search:</strong> "${search}"</span>` : ''}
                    </div>
                    <div>
                        <span class="meta-item"><strong>Total Records:</strong> ${groupedFiltered.length}</span>
                        <span class="meta-item"><strong>Generated:</strong> ${dateStr} ${timeStr}</span>
                    </div>
                </div>
                <table>
                    <thead>
                        <tr>
                            <th style="width: 4%;">Sr.#</th>
                            <th style="width: 22%; text-align: left;">Student / Family</th>
                            <th style="width: 17%; text-align: left;">Father Name & Phone</th>
                            <th style="width: 10%;">Class (Sec)</th>
                            <th style="width: 12%;">Month / Slips</th>
                            <th style="width: 11%; text-align: right;">Bill (PKR)</th>
                            <th style="width: 11%; text-align: right;">Paid (PKR)</th>
                            <th style="width: 11%; text-align: right;">Pending (PKR)</th>
                            <th style="width: 8%;">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tableRowsHtml}
                        <tr class="totals-row">
                            <td colspan="5" style="text-align: right; padding-right: 12px; font-weight: bold; color: #215E61;">
                                TOTAL SUMMARY (${groupedFiltered.length} Vouchers):
                            </td>
                            <td style="text-align: right; font-weight: bold; color: #111;">
                                PKR ${totalBill.toLocaleString('en-PK')}
                            </td>
                            <td style="text-align: right; font-weight: bold; color: #198754;">
                                PKR ${totalPaid.toLocaleString('en-PK')}
                            </td>
                            <td style="text-align: right; font-weight: bold; color: ${totalPending > 0 ? '#dc3545' : '#198754'};">
                                PKR ${totalPending.toLocaleString('en-PK')}
                            </td>
                            <td style="text-align: center; font-size: 8pt; color: #555;">
                                —
                            </td>
                        </tr>
                    </tbody>
                </table>
                <script>
                    window.onload = function() {
                        var img = document.querySelector('.logo');
                        if (img && !img.complete) {
                            img.onload = function() { window.print(); };
                            img.onerror = function() { window.print(); };
                        } else {
                            setTimeout(function() { window.print(); }, 250);
                        }
                    };
                </script>
            </body>
            </html>
        `;

        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
    };

    const totalDue = stats ? Math.max(0, stats.total_amount - stats.paid_amount) : 0;
    const collectionPct = stats && stats.total_amount > 0 ? Math.min(100, Math.max(0, Math.round((stats.paid_amount / stats.total_amount) * 100))) : 0;

    const isModalSlipSettled = !!(activeSlip && (activeSlip as any).is_trusted && parseFloat(activeSlip.total_amount as any || 0) <= 0);
    const modalSlipBalance = isModalSlipSettled ? 0 : (activeSlip ? Math.max(0, parseFloat(activeSlip.total_amount as any || 0) - parseFloat(activeSlip.paid_amount as any || 0)) : 0);
    const isModalSlipSuperseded = Boolean(activeSlip && isSlipSuperseded(activeSlip));
    const isModalSlipLocked = Boolean(activeSlip && (activeSlip.is_active_year === false || isModalSlipSuperseded));

    return (
        <div className="page-wrap" style={{ backgroundColor: 'var(--bg-main)', minHeight: '100vh' }}>
            {/* Page Header */}
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center align-items-start gap-3 mb-4">
                <div className="d-flex align-items-center gap-3">
                    <div style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: 'var(--primary-teal)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <i className="bi bi-cash-coin" style={{ fontSize: 22, color: '#fff' }}></i>
                    </div>
                    <div>
                        <h4 className="mb-0 fw-bold d-flex align-items-center flex-wrap gap-2" style={{ color: 'var(--primary-dark)' }}>
                            Collect Fee
                            <span className="badge rounded-pill bg-light text-dark border ms-2" style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                                Academic Year: {activeYear?.year_name || '—'}
                            </span>
                        </h4>
                        <div className="text-muted small">Record fee payments against monthly vouchers</div>
                    </div>
                </div>
            </div>

            {/* ── Filter Card ── */}
            <div className="card border-0 shadow-sm mb-4 collect-filter-card">
                <div
                    className="card-header bg-white border-bottom py-3 d-flex flex-wrap align-items-center justify-content-between gap-2"
                    style={{ borderLeft: `4px solid ${activeSearchMeta ? activeSearchMeta.color : 'var(--primary-teal)'}` }}
                >
                    <h6 className="mb-0 fw-bold d-flex align-items-center gap-2" style={{ color: 'var(--primary-dark)' }}>
                        <i className="bi bi-funnel" style={{ color: activeSearchMeta ? activeSearchMeta.color : 'var(--primary-teal)' }}></i>
                        <span>Search Vouchers</span>
                        {activeSearchMeta && (
                            <span
                                className="badge rounded-pill px-2.5 py-1 fw-semibold"
                                style={{
                                    backgroundColor: activeSearchMeta.bg,
                                    color: activeSearchMeta.color,
                                    border: `1px solid ${activeSearchMeta.border}`,
                                    fontSize: '0.7rem'
                                }}
                            >
                                {activeSearchMeta.label}
                            </span>
                        )}
                    </h6>

                    {/* Right-corner Color Radio Toggles */}
                    <div className="d-flex align-items-center gap-2" role="radiogroup" aria-label="Search filter mode">
                        {SEARCH_MODES.map(m => {
                            const isActive = searchMode === m.key;
                            return (
                                <button
                                    key={m.key}
                                    type="button"
                                    role="radio"
                                    aria-checked={isActive}
                                    aria-label={m.label}
                                    onClick={() => handleSearchModeSelect(m.key)}
                                    className={`search-mode-toggle p-0 d-inline-flex align-items-center justify-content-center${isActive ? ' active' : ''}`}
                                    title={m.prefix ? `${m.label} (auto-fills "${m.prefix}")` : m.label}
                                    style={{
                                        width: 22,
                                        height: 22,
                                        borderRadius: '50%',
                                        backgroundColor: m.color,
                                        border: isActive ? '2px solid #ffffff' : '2px solid transparent',
                                        boxShadow: isActive
                                            ? `0 0 0 2.5px ${m.color}, 0 3px 8px ${m.color}44`
                                            : '0 1px 4px rgba(0,0,0,0.18)',
                                        transform: isActive ? 'scale(1.12)' : 'scale(1)',
                                        cursor: 'pointer',
                                        outline: 'none'
                                    }}
                                >
                                    {isActive && (
                                        <span
                                            style={{
                                                width: 7,
                                                height: 7,
                                                borderRadius: '50%',
                                                backgroundColor: '#ffffff',
                                                display: 'block'
                                            }}
                                        />
                                    )}
                                </button>
                            );
                        })}
                        {searchMode !== 'all' && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchMode('all');
                                    setSearch('');
                                    setTimeout(() => searchInputRef.current?.focus(), 0);
                                }}
                                className="btn btn-sm p-0 d-inline-flex align-items-center justify-content-center text-muted"
                                style={{
                                    width: 22,
                                    height: 22,
                                    borderRadius: '50%',
                                    border: '1.5px solid #cbd5e1',
                                    backgroundColor: '#f8fafc',
                                    fontSize: '0.68rem'
                                }}
                                title="Reset filter"
                                aria-label="Reset filter"
                            >
                                <i className="bi bi-x-lg" />
                            </button>
                        )}
                    </div>
                </div>
                <div className="card-body p-4">
                    {/* Row 1: Search bar always visible */}
                    <div className="mb-3">
                        <div
                            className="input-group collect-search-group"
                            style={activeSearchMeta ? {
                                borderColor: activeSearchMeta.color,
                                boxShadow: `0 0 0 3px ${activeSearchMeta.color}22`
                            } : undefined}
                        >
                            <span
                                className="input-group-text border-0"
                                style={{ backgroundColor: activeSearchMeta ? activeSearchMeta.bg : '#f8fafc' }}
                            >
                                <i
                                    className={`bi ${activeSearchMeta ? activeSearchMeta.icon : 'bi-search'}`}
                                    style={{ color: activeSearchMeta ? activeSearchMeta.color : 'var(--primary-teal)' }}
                                ></i>
                            </span>
                            <input
                                ref={searchInputRef}
                                type="text"
                                className="form-control border-0 shadow-none"
                                placeholder={activeSearchMeta ? activeSearchMeta.placeholder : 'Search student name, father name, phone, family ID, admission no...'}
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                style={{ fontSize: '0.88rem' }}
                            />
                            {(search || searchMode !== 'all') && (
                                <button
                                    type="button"
                                    className="btn btn-light border-0 text-muted px-3"
                                    onClick={() => { setSearch(''); setSearchMode('all'); }}
                                    title="Clear search & filter mode"
                                >
                                    <i className="bi bi-x-lg"></i>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Row 2: Class (optional), Month, Year, Status, Load button */}
                    <div className="row g-3 align-items-end">
                        <div className="col-md-3">
                            <label className="form-label fw-bold small text-muted">
                                <i className="bi bi-mortarboard me-1"></i>Class
                                <span className="text-muted fw-normal ms-1" style={{ fontSize: '0.7rem' }}>(optional)</span>
                            </label>
                            <select className="form-select collect-filter-control" value={selectedClass} onChange={e => setSelectedClass(e.target.value)}>
                                <option value="">All Classes</option>
                                {classes.map(c => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                            </select>
                        </div>
                        <div className="col-md-3">
                            <label className="form-label fw-bold small text-muted">
                                <i className="bi bi-calendar-month me-1"></i>Month <span className="text-danger">*</span>
                            </label>
                            <select
                                className="form-select fw-semibold collect-filter-control"
                                value={selectedMonth}
                                onChange={e => {
                                    const newM = e.target.value;
                                    setSelectedMonth(newM);
                                    if (loaded) loadSlips(newM);
                                }}
                            >
                                {availableMonths.length > 0 ? (
                                    <>
                                        {availableMonths.map(m => {
                                            const mNum = m.months && m.months.length > 0 ? m.months[0] : parseInt(m.value, 10);
                                            const fullMonthName = MONTHS[mNum - 1] || m.label;
                                            const yrSuffix = m.year ? ` ${m.year}` : '';
                                            return (
                                                <option key={`${m.value}-${m.year || ''}`} value={m.value}>
                                                    {fullMonthName} {m.label !== fullMonthName ? `(${m.label}${yrSuffix})` : (yrSuffix ? `(${yrSuffix.trim()})` : '')}
                                                </option>
                                            );
                                        })}
                                        <option value="all">All Months (Overall)</option>
                                    </>
                                ) : (
                                    <>
                                        {MONTHS.map((name, idx) => (
                                            <option key={idx + 1} value={(idx + 1).toString()}>{name}</option>
                                        ))}
                                        <option value="all">All Months (Overall)</option>
                                    </>
                                )}
                            </select>
                        </div>
                        <div className="col-md-2">
                            <label className="form-label fw-bold small text-muted">
                                <i className="bi bi-calendar3 me-1"></i>Year <span className="text-danger">*</span>
                            </label>
                            <input
                                type="text"
                                className="form-control bg-light text-dark fw-semibold"
                                value={activeYear?.year_name || year}
                                readOnly
                                disabled
                                style={{ cursor: 'not-allowed' }}
                            />
                        </div>
                        <div className="col-md-2">
                            <label className="form-label fw-bold small text-muted">
                                <i className="bi bi-circle-half me-1"></i>Status
                            </label>
                            <select className="form-select collect-filter-control" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                                <option value="all">All Statuses</option>
                                <option value="unpaid">Unpaid</option>
                                <option value="partial">Partial</option>
                                <option value="paid">Paid</option>
                                <option value="advanced">Advanced</option>
                                <option value="satteled">Settled / Trusted</option>
                            </select>
                        </div>
                        <div className="col-md-2">
                            <button className="btn w-100 fw-bold collect-load-btn" onClick={() => loadSlips()} disabled={loading}
                                style={{ backgroundColor: 'var(--primary-teal)', color: '#fff', borderRadius: 8, height: 38 }}>
                                {loading ? <span className="spinner-border spinner-border-sm me-1" /> : <i className="bi bi-search me-1"></i>}
                                {loading ? 'Loading...' : 'Load'}
                            </button>
                        </div>
                    </div>

                    {/* Result count hint when loaded */}
                    {loaded && (
                        <div className="mt-2" style={{ fontSize: '0.8rem', color: '#888' }}>
                            <i className="bi bi-info-circle me-1"></i>
                            {filtered.length} voucher{filtered.length !== 1 ? 's' : ''} shown
                            {search ? ` matching "${search}"` : ''}
                            {` · ${getSelectedMonthLabel()} ${effectiveYear}`}
                            {selectedClass ? ` · ${classes.find(c => c.class_id.toString() === selectedClass)?.class_name || ''}` : ' · All Classes'}
                        </div>
                    )}

                    {/* Search fallback when no vouchers found in active month */}
                    {loaded && filtered.length === 0 && search && selectedMonth !== 'all' && (
                        <div className="alert alert-light border mt-3 text-center small text-muted py-2">
                            No vouchers found for &quot;{search}&quot; in {getSelectedMonthLabel()}.
                            <button
                                className="btn btn-link btn-sm p-0 ms-2 text-decoration-none fw-bold"
                                onClick={() => {
                                    setSelectedMonth('all');
                                    loadSlips('all');
                                }}
                            >
                                Search in All Months <i className="bi bi-arrow-right"></i>
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* ── Ready / Not Loaded Prompt ── */}
            {!loaded && !loading && (
                <div className="card border-0 shadow-sm mb-4">
                    <div className="card-body text-center py-5 text-muted">
                        <div className="mx-auto mb-3 d-flex align-items-center justify-content-center rounded-circle"
                            style={{ width: 64, height: 64, backgroundColor: 'rgba(33, 94, 97, 0.08)' }}>
                            <i className="bi bi-receipt-cutoff fs-2" style={{ color: 'var(--primary-teal)' }}></i>
                        </div>
                        <h6 className="fw-bold mb-1" style={{ color: 'var(--primary-dark)' }}>Ready to Load Fee Vouchers</h6>
                        <p className="small mb-3">
                            Select Month, Class, or Status above and click <strong>Load</strong> to view fee vouchers.
                        </p>
                        <button
                            type="button"
                            className="btn fw-bold px-4 collect-load-btn"
                            onClick={() => loadSlips()}
                            style={{ backgroundColor: 'var(--primary-teal)', color: '#fff', borderRadius: 8 }}
                        >
                            <i className="bi bi-search me-2"></i>Load Vouchers
                        </button>
                    </div>
                </div>
            )}

            {/* ── Stats Cards ── */}
            {stats && loaded && (
                <div className="row g-3 mb-4">
                    {[
                        { label: 'Total Vouchers', value: allGroups.length, icon: 'bi-receipt', color: 'var(--primary-teal)', sub: `${slips.length} slips · ${getSelectedMonthLabel()} ${effectiveYear}` },
                        { label: 'Total Amount', value: fmt(stats.total_amount), icon: 'bi-currency-exchange', color: 'var(--primary-dark)', sub: `${statsBreakdown.total} student(s)` },
                        { label: 'Collected', value: fmt(stats.paid_amount), icon: 'bi-check-circle-fill', color: '#198754', sub: `${collectionPct}% of total` },
                        { label: 'Pending', value: fmt(totalDue), icon: 'bi-hourglass-split', color: '#dc3545', sub: `${statsBreakdown.unpaid} unpaid · ${statsBreakdown.partial} partial${statsBreakdown.settled ? ` · ${statsBreakdown.settled} settled/trusted` : ''}` },
                    ].map((s, i) => (
                        <div className="col-md-3" key={i}>
                            <div className="card border-0 shadow-sm h-100" style={{ borderLeft: `4px solid ${s.color}` }}>
                                <div className="card-body py-3 px-3">
                                    <div className="d-flex align-items-center gap-3">
                                        <div style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: `${s.color}18`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                            <i className={`bi ${s.icon}`} style={{ fontSize: 20, color: s.color }}></i>
                                        </div>
                                        <div>
                                            <div className="text-muted small">{s.label}</div>
                                            <div className="fw-bold fs-6" style={{ color: 'var(--primary-dark)' }}>{s.value}</div>
                                            <div style={{ fontSize: '0.72rem', color: '#888' }}>{s.sub}</div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    ))}
                    {/* Progress bar row */}
                    <div className="col-12">
                        <div className="card border-0 shadow-sm">
                            <div className="card-body py-2 px-4">
                                <div className="d-flex justify-content-between small text-muted mb-1">
                                    <span className="fw-semibold">
                                        Collection Progress
                                        {selectedMonth && selectedMonth !== 'all' && (
                                            <span className="badge bg-light text-dark border ms-2 fw-medium" style={{ fontSize: '0.75rem' }}>
                                                <i className="bi bi-calendar-check me-1 text-teal"></i>
                                                {getSelectedMonthLabel()} {effectiveYear}
                                            </span>
                                        )}
                                        {selectedMonth === 'all' && (
                                            <span className="badge bg-light text-muted border ms-2 fw-medium" style={{ fontSize: '0.75rem' }}>
                                                All Months · {effectiveYear}
                                            </span>
                                        )}
                                    </span>
                                    <span className="fw-bold" style={{ color: 'var(--primary-teal)' }}>
                                        {collectionPct}% <span className="fw-normal text-muted" style={{ fontSize: '0.72rem' }}>({fmt(stats.paid_amount)} / {fmt(stats.total_amount)})</span>
                                    </span>
                                </div>
                                <div className="progress" style={{ height: 10, borderRadius: 8, backgroundColor: '#e9ecef', overflow: 'hidden' }}>
                                    <div
                                        className="progress-bar bg-success"
                                        style={{ width: `${statsBreakdown.total > 0 ? (statsBreakdown.paid / statsBreakdown.total) * 100 : 0}%` }}
                                        title={`${statsBreakdown.paid} Paid`}
                                    />
                                    <div
                                        className="progress-bar"
                                        style={{ width: `${statsBreakdown.total > 0 ? (statsBreakdown.partial / statsBreakdown.total) * 100 : 0}%`, backgroundColor: '#fd7e14' }}
                                        title={`${statsBreakdown.partial} Partial`}
                                    />
                                    <div
                                        className="progress-bar"
                                        style={{ width: `${statsBreakdown.total > 0 ? (statsBreakdown.settled / statsBreakdown.total) * 100 : 0}%`, backgroundColor: '#0891b2' }}
                                        title={`${statsBreakdown.settled} Settled / Trusted`}
                                    />
                                </div>
                                <div className="d-flex gap-3 mt-2 flex-wrap" style={{ fontSize: '0.75rem', color: '#666' }}>
                                    <span><span className="badge bg-success me-1">●</span><strong>{statsBreakdown.paid}</strong> Paid</span>
                                    <span><span className="badge me-1" style={{ backgroundColor: '#fd7e14' }}>●</span><strong>{statsBreakdown.partial}</strong> Partial</span>
                                    <span><span className="badge bg-danger me-1">●</span><strong>{statsBreakdown.unpaid}</strong> Unpaid</span>
                                    <span><span className="badge me-1" style={{ backgroundColor: '#0891b2' }}>●</span><strong>{statsBreakdown.settled}</strong> Settled / Trusted</span>
                                    {statsBreakdown.advanced > 0 && (
                                        <span><span className="badge me-1" style={{ backgroundColor: '#6366f1' }}>●</span><strong>{statsBreakdown.advanced}</strong> Advanced (PKR {Number(stats.advance_total || 0).toLocaleString('en-PK')})</span>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Slips Table ── */}
            {loaded && (
                <div className="card border-0 shadow-sm">
                    <div className="card-header bg-white border-bottom py-3 d-flex align-items-center justify-content-between flex-wrap gap-2"
                        style={{ borderLeft: '4px solid var(--accent-orange)' }}>
                        <h6 className="mb-0 fw-bold" style={{ color: 'var(--primary-dark)' }}>
                            <i className="bi bi-list-ul me-2"></i>Fee Vouchers
                            <span className="badge rounded-pill ms-2" style={{ backgroundColor: 'var(--primary-teal)', fontSize: '0.7rem' }}>
                                {groupedFiltered.length}
                            </span>
                            {groupedFiltered.length !== filtered.length && (
                                <span className="text-muted ms-2" style={{ fontSize: '0.7rem', fontWeight: 400 }}>
                                    ({filtered.length} slips)
                                </span>
                            )}
                        </h6>
                        <div className="d-flex align-items-center gap-2">
                            <div style={{ width: 220 }}>
                                <div className="input-group input-group-sm collect-search-group">
                                    <span className="input-group-text bg-white border-0"><i className="bi bi-search text-muted"></i></span>
                                    <input type="text" className="form-control border-0 shadow-none"
                                        placeholder={activeSearchMeta ? activeSearchMeta.placeholder : 'Search by name or adm no...'}
                                        value={search} onChange={e => setSearch(e.target.value)} />
                                    {(search || searchMode !== 'all') && <button className="btn btn-outline-secondary border-0 btn-sm" onClick={() => { setSearch(''); setSearchMode('all'); }}><i className="bi bi-x"></i></button>}
                                </div>
                            </div>
                            <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1 shadow-sm px-2.5 py-1"
                                onClick={printVouchersList}
                                title="Print Vouchers List"
                                style={{ borderRadius: 6, height: 31, borderColor: '#dee2e6', background: '#fff' }}
                            >
                                <i className="bi bi-printer-fill" style={{ color: 'var(--primary-teal)', fontSize: '0.9rem' }}></i>
                                <span className="d-none d-sm-inline small fw-semibold" style={{ color: 'var(--primary-dark)' }}>Print</span>
                            </button>
                        </div>
                    </div>
                    <div className="card-body p-0">
                        {groupedFiltered.length === 0 ? (
                            <div className="text-center py-5 text-muted">
                                <i className="bi bi-inbox fs-1 d-block mb-2"></i>
                                No vouchers found{search ? ` for "${search}"` : ''}.
                            </div>
                        ) : (
                            <div className="table-responsive">
                                <table className="table table-hover align-middle mb-0" style={{ fontSize: '0.875rem' }}>
                                    <thead style={{ backgroundColor: '#f0f9f9', color: 'var(--primary-dark)' }}>
                                        <tr>
                                            <th className="py-3 px-3" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>#</th>
                                            <th className="py-3 px-2" style={{ fontWeight: 600 }}>Student / Family</th>
                                            <th className="py-3 px-2" style={{ fontWeight: 600 }}>Class</th>
                                            <th className="py-3 px-2 text-center" style={{ fontWeight: 600 }}>Slips</th>
                                            <th className="py-3 px-2 text-end" style={{ fontWeight: 600 }}>Total Bill</th>
                                            <th className="py-3 px-2 text-end" style={{ fontWeight: 600 }}>Paid</th>
                                            <th className="py-3 px-2 text-end" style={{ fontWeight: 600 }}>Pending</th>
                                            <th className="py-3 px-2 text-center" style={{ fontWeight: 600 }}>Status</th>
                                            <th className="py-3 px-2 text-center" style={{ fontWeight: 600 }}>Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {groupedFiltered.map((g, idx) => {
                                            const isFam = g.is_family_slip;
                                            const isTrustedGroup = g.is_trusted;
                                            const members = g.family_members || [];
                                            const groupTotalPaid = g.slips.reduce((sum, s) => sum + parseFloat(s.paid_amount as any || 0), 0);
                                            const isSettledAccount = ['satteled', 'settled'].includes((g.status || '').toLowerCase());
                                            const groupNetBilled = isSettledAccount ? groupTotalPaid : (groupTotalPaid + g.balance);
                                            const isRowSuperseded = isSlipSuperseded(g.latest_unpaid, g.latest_slip);
                                            const isRowLocked = g.latest_unpaid.is_active_year === false || isRowSuperseded;
                                            return (
                                                <tr key={g.key} style={{ borderBottom: '1px solid #f0f0f0' }}>
                                                    <td className="px-3 text-muted" style={{ fontSize: '0.78rem' }}>{idx + 1}</td>
                                                    <td className="px-2">
                                                        <div className="d-flex align-items-start gap-2">
                                                            <div style={{
                                                                width: 34, height: 34, borderRadius: 8, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                                backgroundColor: isFam ? '#e8f5f5' : '#fff3ea'
                                                            }}>
                                                                <i className={`bi ${isFam ? 'bi-people-fill' : 'bi-person-fill'}`}
                                                                    style={{ color: isFam ? 'var(--primary-teal)' : 'var(--accent-orange)', fontSize: 16 }}></i>
                                                            </div>
                                                            <div>
                                                                <div className="fw-bold" style={{ color: 'var(--primary-dark)', lineHeight: 1.3 }}>
                                                                    {g.first_name} {g.last_name}
                                                                    {isFam && <span className="badge ms-1 rounded-pill" style={{ backgroundColor: 'var(--primary-teal)', fontSize: '0.65rem' }}>Family</span>}
                                                                    {isTrustedGroup && <span className="badge ms-1 rounded-pill" style={{ backgroundColor: '#0891b2', fontSize: '0.65rem' }}>Trusted</span>}
                                                                </div>
                                                                <div style={{ fontSize: '0.72rem', color: '#888' }}>Adm: {g.admission_no}</div>
                                                                {g.father_name && (
                                                                    <div style={{ fontSize: '0.72rem', color: '#666' }}>
                                                                        <i className="bi bi-person-lines-fill me-1" style={{ color: 'var(--primary-teal)', opacity: 0.7 }}></i>
                                                                        {g.father_name}{g.father_phone ? <span className="ms-2 text-muted">{g.father_phone}</span> : null}
                                                                    </div>
                                                                )}
                                                                {isFam && members.length > 0 && (
                                                                    <div className="d-flex flex-wrap gap-1 mt-1">
                                                                        {members.map((m, mi) => {
                                                                            const isMInactive = (m.status || 'Active').toLowerCase() !== 'active';
                                                                            return (
                                                                                <span key={mi} style={{
                                                                                    fontSize: '0.7rem',
                                                                                    backgroundColor: isMInactive ? '#f8d7da' : '#f0f9f9',
                                                                                    color: isMInactive ? '#842029' : 'var(--primary-teal)',
                                                                                    border: `1px solid ${isMInactive ? '#f5c2c7' : '#c5e8e8'}`,
                                                                                    borderRadius: 4,
                                                                                    padding: '1px 5px'
                                                                                }}>
                                                                                    {m.first_name} {m.last_name}{isMInactive ? ' (Inactive)' : ''}
                                                                                </span>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-2">
                                                        <span className="badge bg-light text-dark border" style={{ fontSize: '0.72rem' }}>{g.class_name} {g.section_name ? g.section_name : ''}</span>
                                                    </td>
                                                    <td className="px-2 text-center">
                                                        {g.slips.length === 1 ? (
                                                            <button className="btn btn-sm py-1 px-2 fw-semibold" title="Click to view full fee breakdown"
                                                                style={{ backgroundColor: '#e8f5f5', color: 'var(--primary-teal)', border: '1px solid #c5e8e8', fontSize: '0.72rem', borderRadius: 6 }}
                                                                onClick={() => setSlipPickerGroup({ first_name: g.first_name, last_name: g.last_name, admission_no: g.admission_no, class_name: g.class_name, is_trusted: g.is_trusted, slips: g.slips })}>
                                                                {MONTHS[(g.slips[0].month ?? 1) - 1]?.slice(0, 3)} {g.slips[0].year}
                                                            </button>
                                                        ) : (
                                                            <button className="btn btn-sm fw-bold" title="Click to view all months breakdown"
                                                                style={{ fontSize: '0.72rem', backgroundColor: '#e8f5f5', color: 'var(--primary-teal)', border: '1.5px solid #215E61', borderRadius: 6 }}
                                                                onClick={() => setSlipPickerGroup({ first_name: g.first_name, last_name: g.last_name, admission_no: g.admission_no, class_name: g.class_name, is_trusted: g.is_trusted, slips: g.slips })}>
                                                                <i className="bi bi-calendar3 me-1"></i>{g.slips.length} months
                                                            </button>
                                                        )}
                                                    </td>
                                                    <td className="px-2 text-end" style={{ color: 'var(--primary-dark)' }}>
                                                        <div className="fw-bold d-flex align-items-center justify-content-end gap-1">
                                                            <span>{fmt(groupNetBilled)}</span>
                                                            {!isRowLocked && hasPermission('fees', 'write') && g.latest_unpaid.status !== 'paid' && (
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-sm btn-link p-0 text-muted"
                                                                    title="Edit / Adjust Tuition Fee"
                                                                    onClick={() => openAdjustFeeModal(g.latest_unpaid)}
                                                                    style={{ textDecoration: 'none', lineHeight: 1 }}>
                                                                    <i className="bi bi-pencil" style={{ fontSize: '0.75rem' }}></i>
                                                                </button>
                                                            )}
                                                        </div>
                                                        <div style={{ fontSize: '0.68rem', color: isTrustedGroup ? '#0891b2' : '#888' }}>
                                                            {isTrustedGroup && parseFloat(g.latest_unpaid.total_amount as any) <= 0 ? 'Free Tuition • ' : ''}
                                                            {g.slips.length > 1 ? `Latest: ${fmt(parseFloat(g.latest_unpaid.total_amount as any))} (${MONTHS[(g.latest_unpaid.month ?? 1) - 1]?.slice(0, 3)})` : `${MONTHS[(g.latest_unpaid.month ?? 1) - 1]?.slice(0, 3)} ${g.latest_unpaid.year} Slip`}
                                                        </div>
                                                        {g.latest_unpaid.class_collected_amount && g.latest_unpaid.class_collected_amount > 0 ? (
                                                            <div className="mt-0.5">
                                                                <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle py-0.5 px-1" style={{ fontSize: '0.62rem' }} title={`PKR ${g.latest_unpaid.class_collected_amount} Exam Fee collected by teacher in class`}>
                                                                    <i className="bi bi-mortarboard-fill me-1"></i>PKR {g.latest_unpaid.class_collected_amount.toLocaleString('en-PK')} in Class
                                                                </span>
                                                            </div>
                                                        ) : null}
                                                    </td>
                                                    <td className="px-2 text-end fw-bold" style={{ color: '#198754' }}>
                                                        {groupTotalPaid > 0
                                                            ? fmt(groupTotalPaid)
                                                            : <span className="text-muted">—</span>}
                                                    </td>
                                                    <td className="px-2 text-end fw-bold" style={{ color: ['satteled', 'settled'].includes((g.status || '').toLowerCase()) ? '#0891b2' : g.balance > 0 ? '#dc3545' : '#198754' }}>
                                                        {['satteled', 'settled'].includes((g.status || '').toLowerCase()) ? (
                                                            <span className="badge rounded-pill px-2 py-0.5" style={{ backgroundColor: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', fontSize: '0.72rem' }}>
                                                                ✓ Settled (Nill)
                                                            </span>
                                                        ) : g.balance > 0 ? (
                                                            fmt(g.balance)
                                                        ) : (
                                                            <span className="text-success">✓ Clear</span>
                                                        )}
                                                    </td>
                                                    <td className="px-2 text-center">
                                                        <div className="d-flex flex-column align-items-center gap-1">
                                                            <StatusBadge status={g.status} />
                                                            {g.advance_balance > 0 && (
                                                                <span className="badge rounded-pill" style={{ backgroundColor: '#e0e7ff', color: '#4338ca', border: '1px solid #c7d2fe', fontSize: '0.66rem', fontWeight: 700 }} title="Advance Fee Wallet Surplus">
                                                                    <i className="bi bi-wallet2 me-1"></i>+PKR {g.advance_balance.toLocaleString('en-PK')}
                                                                </span>
                                                            )}
                                                            {g.latest_unpaid.is_active_year === false ? (
                                                                <span className="badge bg-secondary" style={{ fontSize: '0.62rem' }}>
                                                                    <i className="bi bi-lock-fill me-1"></i>Closed Session
                                                                </span>
                                                            ) : isRowSuperseded ? (
                                                                <span className="badge bg-light text-secondary border" style={{ fontSize: '0.62rem' }} title="A newer month's fee has already been generated">
                                                                    <i className="bi bi-lock-fill me-1"></i>Previous Month
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                    </td>
                                                    <td className="px-2 text-center">
                                                        {isRowLocked || g.balance <= 0 ? (
                                                            <div className="d-flex gap-1 justify-content-center">
                                                                <button className="btn btn-sm" style={{ fontSize: '0.72rem', backgroundColor: '#e8f5e9', color: '#198754', border: '1px solid #c3e6cb', borderRadius: 6 }}
                                                                    onClick={() => openPayModal(g.balance > 0 ? g.latest_unpaid : (g.latest_paid || g.latest_slip))}>
                                                                    <i className={`bi ${isRowLocked ? 'bi-clock-history' : 'bi-eye'} me-1`}></i>
                                                                    {g.latest_unpaid.is_active_year === false ? 'View Slip' : 'History'}
                                                                </button>
                                                                {!isRowLocked && hasPermission('fees', 'write') && g.latest_slip.is_active_year !== false && (
                                                                    <button className="btn btn-sm fw-semibold" title="Add Extra Charge (Same Month or Next Month)"
                                                                        style={{ fontSize: '0.72rem', backgroundColor: '#eef2ff', color: '#4338ca', border: '1px solid #c7d2fe', borderRadius: 6 }}
                                                                        onClick={() => openExtraChargeModal(g.latest_slip)}>
                                                                        <i className="bi bi-plus-circle me-1"></i>Extra
                                                                    </button>
                                                                )}
                                                            </div>
                                                        ) : (
                                                            <div className="d-flex gap-1 justify-content-center">
                                                                <button className="btn btn-sm fw-bold" style={{ fontSize: '0.72rem', backgroundColor: 'var(--accent-orange)', color: '#fff', borderRadius: 6, border: 'none' }}
                                                                    onClick={() => openPayModal(g.latest_unpaid)}>
                                                                    <i className="bi bi-cash me-1"></i>Collect
                                                                </button>
                                                                {hasPermission('fees', 'write') && (
                                                                    <button className="btn btn-sm fw-semibold" title="Add Extra Charge (Same Month or Next Month)"
                                                                        style={{ fontSize: '0.72rem', backgroundColor: '#eef2ff', color: '#4338ca', border: '1px solid #c7d2fe', borderRadius: 6 }}
                                                                        onClick={() => openExtraChargeModal(g.latest_unpaid)}>
                                                                        <i className="bi bi-plus-circle me-1"></i>Extra
                                                                    </button>
                                                                )}
                                                                {g.has_payments && (
                                                                    <button className="btn btn-sm" title="Reverse a payment" style={{ fontSize: '0.72rem', backgroundColor: '#fff0f0', color: '#dc3545', border: '1px solid #f5c2c7', borderRadius: 6 }}
                                                                        onClick={() => openPayModal(g.latest_paid || g.latest_slip)}>
                                                                        <i className="bi bi-arrow-counterclockwise"></i>
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ── Monthly Breakdown Modal ── */}
            {slipPickerGroup && (
                <>
                    <div className="modal-backdrop fade show" style={{ zIndex: 1040 }} onClick={() => setSlipPickerGroup(null)} />
                    <div className="modal fade show d-block" style={{ zIndex: 1045 }} tabIndex={-1}>
                        <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
                            <div className="modal-content border-0 shadow-lg" style={{ borderRadius: 16 }}>
                                <div className="modal-header border-0 px-4 pt-4 pb-3"
                                    style={{ background: 'linear-gradient(135deg, var(--primary-dark) 0%, var(--primary-teal) 100%)', borderRadius: '16px 16px 0 0' }}>
                                    <div className="text-white">
                                        <h5 className="mb-1 fw-bold d-flex align-items-center gap-2">
                                            <i className="bi bi-receipt-cutoff"></i>
                                            Monthly Fee Breakdown
                                        </h5>
                                        <div style={{ fontSize: '0.85rem', opacity: 0.9 }}>
                                            <span className="fw-semibold">{slipPickerGroup.first_name} {slipPickerGroup.last_name}</span>
                                            {slipPickerGroup.admission_no && <span className="ms-2 badge bg-light text-dark">Adm: {slipPickerGroup.admission_no}</span>}
                                            {slipPickerGroup.class_name && <span className="ms-2 badge bg-light text-dark">{slipPickerGroup.class_name}</span>}
                                            <span className="ms-2 badge bg-info text-dark">{slipPickerGroup.slips.length} {slipPickerGroup.slips.length === 1 ? 'Month' : 'Months'}</span>
                                        </div>
                                    </div>
                                    <button className="btn-close btn-close-white ms-auto" onClick={() => setSlipPickerGroup(null)} />
                                </div>

                                <div className="modal-body px-4 py-3 bg-light">
                                    {/* Overall Totals Summary Banner if multi-month */}
                                    {slipPickerGroup.slips.length > 1 && (() => {
                                        const sortedSlips = [...slipPickerGroup.slips].sort((a, b) => (a.year - b.year) || (a.month - b.month));
                                        const latestSlip = sortedSlips[sortedSlips.length - 1];
                                        const isSettled = Boolean(slipPickerGroup.is_trusted) && (
                                            ['satteled', 'settled'].includes((latestSlip?.status || '').toLowerCase()) ||
                                            parseFloat(latestSlip?.total_amount as any || 0) <= 0
                                        );

                                        const totalPaid = slipPickerGroup.slips.reduce((s, sl) => s + parseFloat(sl.paid_amount as any || 0), 0);
                                        const totalPending = isSettled ? 0 : Math.max(0, parseFloat(latestSlip.total_amount as any || 0) - parseFloat(latestSlip.paid_amount as any || 0));
                                        const totalBilled = totalPaid + totalPending;

                                        return (
                                            <div className="card border-0 shadow-sm mb-3 bg-white">
                                                <div className="card-body p-3">
                                                    <div className="row text-center g-2">
                                                        <div className="col-4 border-end">
                                                            <div className="text-muted small fw-bold">TOTAL BILLED</div>
                                                            <div className="fw-bold fs-6" style={{ color: 'var(--primary-dark)' }}>{fmt(totalBilled)}</div>
                                                            <div style={{ fontSize: '0.68rem', color: '#888' }}>Session Net Dues</div>
                                                        </div>
                                                        <div className="col-4 border-end">
                                                            <div className="text-muted small fw-bold">TOTAL PAID</div>
                                                            <div className="fw-bold fs-6 text-success">{fmt(totalPaid)}</div>
                                                            <div style={{ fontSize: '0.68rem', color: '#888' }}>All Months Paid</div>
                                                        </div>
                                                        <div className="col-4">
                                                            <div className="text-muted small fw-bold">TOTAL BALANCE</div>
                                                            <div className="fw-bold fs-6" style={{ color: totalPending > 0 ? '#dc3545' : '#198754' }}>
                                                                {totalPending > 0 ? fmt(totalPending) : '✓ Cleared'}
                                                            </div>
                                                            <div style={{ fontSize: '0.68rem', color: '#888' }}>Latest Active Dues</div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })()}

                                    {/* Month by Month Cards */}
                                    <div className="d-flex flex-column gap-3">
                                        {slipPickerGroup.slips.map((slip) => {
                                            const slipTotal = parseFloat(slip.total_amount as any || 0);
                                            const slipPaid = parseFloat(slip.paid_amount as any || 0);
                                            const slipBal = Math.max(0, slipTotal - slipPaid);
                                            const isPaidOrSatteled = ['paid', 'satteled'].includes(slip.status) || slipBal === 0;
                                            const isCardSuperseded = isSlipSuperseded(slip);
                                            const isCardLocked = slip.is_active_year === false || isCardSuperseded;

                                            return (
                                                <div key={slip.slip_id} className="card border-0 shadow-sm bg-white overflow-hidden"
                                                    style={{ borderLeft: `4px solid ${isPaidOrSatteled ? '#198754' : slipPaid > 0 ? '#fd7e14' : '#dc3545'}` }}>
                                                    {/* Month Header */}
                                                    <div className="card-header bg-white py-2 px-3 d-flex justify-content-between align-items-center border-bottom">
                                                        <div className="d-flex align-items-center gap-2">
                                                            <div style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: 'var(--primary-teal)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 13 }}>
                                                                <i className="bi bi-calendar-event"></i>
                                                            </div>
                                                            <div>
                                                                <span className="fw-bold" style={{ color: 'var(--primary-dark)', fontSize: '0.95rem' }}>
                                                                    {MONTHS[(slip.month ?? 1) - 1]} {slip.year}
                                                                </span>
                                                                {slip.is_family_slip && (
                                                                    <span className="badge rounded-pill ms-2" style={{ backgroundColor: 'var(--primary-teal)', fontSize: '0.65rem' }}>
                                                                        Family Slip
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="d-flex align-items-center gap-2">
                                                            <StatusBadge status={slip.status} />
                                                            {isCardSuperseded && slip.is_active_year !== false && (
                                                                <span className="badge bg-light text-secondary border" style={{ fontSize: '0.65rem' }}>
                                                                    <i className="bi bi-lock-fill me-1"></i>Previous Month
                                                                </span>
                                                            )}
                                                            {slip.due_date && (
                                                                <span className="text-muted" style={{ fontSize: '0.75rem' }}>
                                                                    Due: {fmtDate(slip.due_date)}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Line Items Breakdown */}
                                                    <div className="card-body p-3">
                                                        <div className="table-responsive">
                                                            <table className="table table-sm table-borderless align-middle mb-0" style={{ fontSize: '0.82rem' }}>
                                                                <thead className="border-bottom text-muted" style={{ fontSize: '0.75rem' }}>
                                                                    <tr>
                                                                        <th className="py-1">FEE HEAD / DESCRIPTION</th>
                                                                        <th className="py-1 text-end">BILLED AMOUNT</th>
                                                                        <th className="py-1 text-end">PAID</th>
                                                                        <th className="py-1 text-end">REMAINING</th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody>
                                                                    {(!slip.line_items || slip.line_items.length === 0) ? (
                                                                        <tr>
                                                                            <td colSpan={4} className="text-muted py-2 text-center">
                                                                                Tuition / General Fee: {fmt(slipTotal)}
                                                                            </td>
                                                                        </tr>
                                                                    ) : (
                                                                        slip.line_items.map((item, itemIdx) => {
                                                                            const itemAmt = parseFloat(item.amount as any || 0);
                                                                            const itemPaid = parseFloat(item.paid_amount as any || 0);
                                                                            const itemRem = Math.max(0, itemAmt - itemPaid);
                                                                            const isTuition = item.head_name.toLowerCase().includes('tuition') || item.head_name.toLowerCase().includes('family');
                                                                            const isPB = item.head_name.toLowerCase().includes('previous') || item.head_name.toLowerCase().includes('opening');

                                                                            return (
                                                                                <tr key={itemIdx} className="border-bottom border-light">
                                                                                    <td className="py-1 text-dark">
                                                                                        <div className="fw-semibold d-flex align-items-center flex-wrap gap-1">
                                                                                            {isTuition && <i className="bi bi-mortarboard me-1 text-primary"></i>}
                                                                                            {isPB && <i className="bi bi-clock-history me-1 text-warning"></i>}
                                                                                            {!isTuition && !isPB && <i className="bi bi-tag me-1 text-secondary"></i>}
                                                                                            <span>{item.head_name}</span>
                                                                                            {isTuition && hasPermission('fees', 'write') && slip.is_active_year !== false && slip.status !== 'paid' && (
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className="btn btn-sm btn-link p-0 text-primary d-inline-flex align-items-center ms-1"
                                                                                                    title="Edit / Adjust Fee (Billed amount change karein)"
                                                                                                    onClick={() => openAdjustFeeModal(slip, item)}
                                                                                                    style={{ textDecoration: 'none', lineHeight: 1 }}>
                                                                                                    <i className="bi bi-pencil-square" style={{ fontSize: '0.85rem' }}></i>
                                                                                                    <span className="ms-0.5 text-decoration-underline" style={{ fontSize: '0.72rem', fontWeight: 600 }}>Edit</span>
                                                                                                </button>
                                                                                            )}
                                                                                        </div>
                                                                                        {item.note && <div className="text-muted" style={{ fontSize: '0.72rem' }}>{item.note}</div>}
                                                                                        {item.class_collected_amount && item.class_collected_amount > 0 ? (
                                                                                            <div className="text-warning-emphasis fw-semibold mt-0.5" style={{ fontSize: '0.7rem' }}>
                                                                                                <i className="bi bi-mortarboard-fill text-warning me-1"></i>
                                                                                                PKR {item.class_collected_amount.toLocaleString('en-PK')} collected in class
                                                                                                {item.class_collected_students && item.class_collected_students.length > 0 && (
                                                                                                    <span className="text-muted ms-1">
                                                                                                        ({item.class_collected_students.map((st: any) => `${st.name}${st.class_name ? ` - ${st.class_name}` : ''}`).join(', ')})
                                                                                                    </span>
                                                                                                )}
                                                                                            </div>
                                                                                        ) : null}
                                                                                    </td>
                                                                                    <td className="py-1 text-end fw-semibold" style={{ color: 'var(--primary-dark)' }}>
                                                                                        {fmt(itemAmt)}
                                                                                    </td>
                                                                                    <td className="py-1 text-end text-success fw-semibold">
                                                                                        {itemPaid > 0 ? fmt(itemPaid) : '—'}
                                                                                    </td>
                                                                                    <td className="py-1 text-end fw-bold" style={{ color: itemRem > 0 ? '#dc3545' : '#198754' }}>
                                                                                        {itemRem > 0 ? fmt(itemRem) : '✓'}
                                                                                    </td>
                                                                                </tr>
                                                                            );
                                                                        })
                                                                    )}
                                                                </tbody>
                                                            </table>
                                                        </div>

                                                        {/* Month Summary & Action Footer */}
                                                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-3 pt-2 border-top">
                                                            <div className="d-flex gap-3 align-items-center">
                                                                <div>
                                                                    <span className="text-muted small">Total: </span>
                                                                    <span className="fw-bold" style={{ color: 'var(--primary-dark)' }}>{fmt(slipTotal)}</span>
                                                                </div>
                                                                <div>
                                                                    <span className="text-muted small">Paid: </span>
                                                                    <span className="fw-bold text-success">{fmt(slipPaid)}</span>
                                                                </div>
                                                                <div>
                                                                    <span className="text-muted small">Balance: </span>
                                                                    <span className="fw-bold" style={{ color: slipBal > 0 ? '#dc3545' : '#198754' }}>
                                                                        {slipBal > 0 ? fmt(slipBal) : '✓ Clear'}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                            <div className="d-flex gap-2 align-items-center">
                                                                {!isCardLocked && hasPermission('fees', 'write') && (
                                                                    <button className="btn btn-sm fw-semibold"
                                                                        style={{ fontSize: '0.74rem', backgroundColor: '#eef2ff', color: '#4338ca', border: '1px solid #c7d2fe', borderRadius: 6 }}
                                                                        onClick={() => openExtraChargeModal(slip)}>
                                                                        <i className="bi bi-plus-circle me-1"></i>Extra
                                                                    </button>
                                                                )}
                                                                {isCardLocked ? (
                                                                    <button className="btn btn-sm btn-outline-success fw-semibold"
                                                                        onClick={() => { setSlipPickerGroup(null); openPayModal(slip); }}>
                                                                        <i className="bi bi-clock-history me-1"></i>History / Print
                                                                    </button>
                                                                ) : isPaidOrSatteled ? (
                                                                    <button className="btn btn-sm btn-outline-success fw-semibold"
                                                                        onClick={() => { setSlipPickerGroup(null); openPayModal(slip); }}>
                                                                        <i className="bi bi-printer me-1"></i>Invoice / History
                                                                    </button>
                                                                ) : (
                                                                    <button className="btn btn-sm fw-bold"
                                                                        style={{ backgroundColor: 'var(--accent-orange)', color: '#fff', border: 'none', borderRadius: 6 }}
                                                                        onClick={() => { setSlipPickerGroup(null); openPayModal(slip); }}>
                                                                        <i className="bi bi-cash me-1"></i>Collect / Invoice
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="modal-footer border-0 px-4 py-3 bg-white" style={{ borderRadius: '0 0 16px 16px' }}>
                                    <button className="btn btn-secondary px-4" onClick={() => setSlipPickerGroup(null)}>
                                        Close
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </>
            )}

            {/* ── Payment Modal ── */}
            {payModal && activeSlip && (
                <>
                    <div className="modal-backdrop fade show" style={{ zIndex: 1040 }} onClick={() => setPayModal(false)} />
                    <div className="modal fade show d-block" style={{ zIndex: 1045 }} tabIndex={-1}>
                        <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
                            <div className="modal-content border-0 shadow-lg" style={{ borderRadius: 16 }}>
                                {/* Modal Header */}
                                <div className="modal-header border-0 pb-3 px-4 pt-4" style={{ background: 'linear-gradient(135deg, var(--primary-dark) 0%, var(--primary-teal) 100%)', borderRadius: '16px 16px 0 0' }}>
                                    <div className="text-white flex-grow-1 pe-2">
                                        <h5 className="modal-title fw-bold mb-1">
                                            <i className={`bi ${isModalSlipLocked ? 'bi-clock-history' : 'bi-cash-coin'} me-2`}></i>
                                            {activeSlip.is_active_year === false
                                                ? 'Voucher Details (Closed Session)'
                                                : isModalSlipSuperseded
                                                    ? 'Payment History & Receipts'
                                                    : ['paid', 'satteled'].includes(activeSlip.status)
                                                        ? 'Payment History'
                                                        : 'Collect Fee Payment'}
                                        </h5>
                                        <div style={{ fontSize: '0.82rem', opacity: 0.85 }}>
                                            {activeSlip.is_family_slip ? (
                                                <><i className="bi bi-people-fill me-1"></i>Family Voucher · {activeSlip.first_name} {activeSlip.last_name}</>
                                            ) : (
                                                <><i className="bi bi-person me-1"></i>{activeSlip.first_name} {activeSlip.last_name} · Adm# {activeSlip.admission_no}</>
                                            )}
                                            <span className="ms-3">· {activeSlip.class_name}</span>
                                            {activeSlip.academic_year_name && (
                                                <span className="badge bg-light text-dark ms-2" style={{ fontSize: '0.7rem' }}>
                                                    <i className="bi bi-calendar3 me-1"></i>{activeSlip.academic_year_name}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="d-flex align-items-center gap-2">
                                        {!isModalSlipLocked && hasPermission('fees', 'write') && (
                                            <button
                                                type="button"
                                                className="btn btn-sm fw-bold d-flex align-items-center gap-1 shadow-sm"
                                                style={{ fontSize: '0.78rem', borderRadius: 8, padding: '5px 12px', backgroundColor: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe' }}
                                                title="Add Extra Fee Head (Same Month or Next Month)"
                                                onClick={() => openExtraChargeModal(activeSlip)}
                                            >
                                                <i className="bi bi-plus-circle-fill"></i>
                                                <span>+ Extra Charge</span>
                                            </button>
                                        )}
                                        {(parseFloat(activeSlip.paid_amount as any || 0) > 0 || slipPayments.length > 0) && (
                                            <button
                                                type="button"
                                                className="btn btn-sm btn-light fw-bold text-success d-flex align-items-center gap-1 shadow-sm"
                                                style={{ fontSize: '0.78rem', borderRadius: 8, padding: '5px 12px' }}
                                                title="Print Latest Receiving Invoice"
                                                onClick={() => printLatestReceipt()}
                                            >
                                                <i className="bi bi-printer-fill fs-6"></i>
                                                <span>Print Invoice</span>
                                            </button>
                                        )}
                                        <button className="btn-close btn-close-white" onClick={() => setPayModal(false)} />
                                    </div>
                                </div>

                                <div className="modal-body px-4 py-3">
                                    {/* Closed Fiscal Year / Previous Month Read-Only Alert */}
                                    {activeSlip.is_active_year === false ? (
                                        <div className="alert alert-warning border-0 shadow-sm d-flex align-items-center gap-2 mb-3 py-2">
                                            <i className="bi bi-lock-fill fs-5"></i>
                                            <div className="small">
                                                <strong>Fiscal Year Closed (Read-Only):</strong> This voucher belongs to a closed academic session ({activeSlip.academic_year_name || 'Closed'}). Payment collection and reversals are locked.
                                            </div>
                                        </div>
                                    ) : isModalSlipSuperseded ? (
                                        <div className="alert alert-info border-0 shadow-sm d-flex align-items-center gap-2 mb-3 py-2" style={{ backgroundColor: '#f1f5f9', color: '#334155', borderLeft: '4px solid #64748b' }}>
                                            <i className="bi bi-lock-fill fs-5 text-secondary"></i>
                                            <div className="small">
                                                <strong>Previous Month (History &amp; Print Only):</strong> Next month&apos;s fee has already been generated, so collection, reversal, extra charges, and advance deposits are only available on the active running month.
                                            </div>
                                        </div>
                                    ) : null}
                                    {/* Slip summary bar */}
                                    <div className="row g-2 mb-3">
                                        {[
                                            { label: 'Total Amount', value: fmt(parseFloat(activeSlip.total_amount as any)), color: 'var(--primary-dark)' },
                                            { label: 'Paid So Far', value: fmt(parseFloat(activeSlip.paid_amount as any)), color: '#198754' },
                                            { label: 'Balance Due', value: isModalSlipSettled ? 'PKR 0 (Settled)' : fmt(modalSlipBalance), color: isModalSlipSettled ? '#0891b2' : (modalSlipBalance > 0 ? '#dc3545' : '#198754') },
                                        ].map((s, i) => (
                                            <div className="col-4" key={i}>
                                                <div className="text-center py-2 px-1 rounded" style={{ backgroundColor: '#f8f9fa', border: '1px solid #e9ecef' }}>
                                                    <div style={{ fontSize: '0.68rem', color: '#888', fontWeight: 600 }}>{s.label}</div>
                                                    <div className="fw-bold" style={{ fontSize: '0.9rem', color: s.color }}>{s.value}</div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Advance Wallet Balance Banner */}
                                    {Boolean((activeSlip as any).advance_balance && (activeSlip as any).advance_balance > 0) && (
                                        <div className="alert alert-info border-0 shadow-sm py-2 px-3 mb-3 d-flex align-items-center justify-content-between" style={{ backgroundColor: '#e0f2fe', color: '#0369a1', borderRadius: '8px' }}>
                                            <div className="d-flex align-items-center gap-2">
                                                <i className="bi bi-wallet2 fs-5 text-primary"></i>
                                                <div>
                                                    <strong className="d-block" style={{ fontSize: '13px' }}>Advance Wallet Credit</strong>
                                                    <span style={{ fontSize: '11px', opacity: 0.85 }}>Credit balance ready for automated deduction on next fee billing</span>
                                                </div>
                                            </div>
                                            <div className="fs-6 fw-bold text-primary">
                                                {fmt((activeSlip as any).advance_balance)}
                                            </div>
                                        </div>
                                    )}

                                    {/* Family members list */}
                                    {activeSlip.is_family_slip && (activeSlip.family_members || []).length > 0 && (
                                        <div className="mb-3 p-2 rounded" style={{ backgroundColor: '#e8f5f5', border: '1px solid #c5e8e8' }}>
                                            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--primary-teal)', marginBottom: 4 }}>
                                                <i className="bi bi-people-fill me-1"></i>Students Covered ({activeSlip.family_members!.length})
                                            </div>
                                            <div className="d-flex flex-wrap gap-1">
                                                {activeSlip.family_members!.map((m, i) => (
                                                    <span key={i} style={{ fontSize: '0.72rem', backgroundColor: '#fff', color: 'var(--primary-dark)', border: '1px solid #b8dede', borderRadius: 5, padding: '2px 7px' }}>
                                                        {m.first_name} {m.last_name} <span style={{ color: '#888' }}>({m.class_name})</span>
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Payment history always visible so Delete and Print buttons are always accessible */}
                                    <div className="mb-3">
                                        <div className="d-flex justify-content-between align-items-center mb-2">
                                            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--primary-dark)' }}>
                                                <i className="bi bi-clock-history me-1 text-teal"></i>Payment History &amp; Receipts
                                            </div>
                                            {(slipPayments.length > 0 || parseFloat(activeSlip.paid_amount as any || 0) > 0) && (
                                                <button
                                                    type="button"
                                                    className="btn btn-sm btn-outline-success fw-bold py-1 px-2.5 d-flex align-items-center gap-1"
                                                    style={{ fontSize: '0.72rem', borderRadius: 6 }}
                                                    onClick={() => printLatestReceipt()}
                                                >
                                                    <i className="bi bi-printer-fill"></i>Print Latest Invoice
                                                </button>
                                            )}
                                        </div>
                                        {loadingHistory ? (
                                            <div className="text-center py-2"><div className="spinner-border spinner-border-sm text-secondary" /></div>
                                        ) : slipPayments.length === 0 ? (
                                            <div className="text-muted small py-2 px-3 rounded d-flex justify-content-between align-items-center" style={{ backgroundColor: '#f8f9fa', border: '1px solid #e9ecef' }}>
                                                <span><i className="bi bi-info-circle me-1"></i>No individual payment records yet.</span>
                                                {parseFloat(activeSlip.paid_amount as any || 0) > 0 && (
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm btn-success fw-bold py-1 px-2.5 d-flex align-items-center gap-1"
                                                        style={{ fontSize: '0.72rem', borderRadius: 6 }}
                                                        onClick={() => printLatestReceipt()}
                                                    >
                                                        <i className="bi bi-printer-fill"></i>Print Invoice ({fmt(parseFloat(activeSlip.paid_amount as any))})
                                                    </button>
                                                )}
                                            </div>
                                        ) : (
                                            <div className="rounded overflow-hidden" style={{ border: '1px solid #e9ecef' }}>
                                                {slipPayments.map((p, i) => (
                                                    <div key={p.payment_id} className="d-flex justify-content-between align-items-center px-3 py-2"
                                                        style={{ backgroundColor: i % 2 === 0 ? '#f0fff7' : '#f8f9fa', fontSize: '0.78rem', borderBottom: i < slipPayments.length - 1 ? '1px solid #e9ecef' : 'none' }}>
                                                        <div className="flex-grow-1">
                                                            <span className="fw-bold" style={{ color: '#198754' }}>{fmt(parseFloat(p.amount_paid as any))}</span>
                                                            <span className="text-muted ms-2">via {p.payment_method}</span>
                                                            {p.received_by && <span className="text-muted ms-2">· {p.received_by}</span>}
                                                            {p.reference_no && <span className="text-muted ms-2">· Ref: {p.reference_no}</span>}
                                                            <span className={`ms-2 px-1 rounded text-white ${p.is_printed ? 'bg-success' : 'bg-warning text-dark'}`} style={{ fontSize: '0.65rem' }}>{p.is_printed ? 'Printed' : 'Not Printed'}</span>
                                                            {p.notes && <div style={{ fontSize: '0.7rem', color: '#888' }}>{p.notes}</div>}
                                                        </div>
                                                        <div className="d-flex align-items-center gap-2">
                                                            <span style={{ fontSize: '0.72rem', color: '#888' }}>{fmtDate(p.payment_date)}</span>
                                                            <button
                                                                className="btn btn-sm fw-semibold d-flex align-items-center gap-1"
                                                                title="Print Receiving Invoice"
                                                                onClick={() => printLatestReceipt(activeSlip, p)}
                                                                style={{ fontSize: '0.72rem', backgroundColor: '#e8f5e9', color: '#198754', border: '1px solid #c3e6cb', borderRadius: 6, padding: '3px 8px' }}>
                                                                <i className="bi bi-printer-fill"></i> Print Invoice
                                                            </button>
                                                            {!isModalSlipLocked && hasPermission('fees', 'delete') && (
                                                                <button
                                                                    className="btn btn-sm"
                                                                    title="Reverse this payment"
                                                                    disabled={deletingPaymentId === p.payment_id}
                                                                    onClick={() => deletePayment(p.payment_id)}
                                                                    style={{ fontSize: '0.7rem', backgroundColor: '#fff0f0', color: '#dc3545', border: '1px solid #f5c2c7', borderRadius: 6, padding: '2px 7px' }}>
                                                                    {deletingPaymentId === p.payment_id
                                                                        ? <span className="spinner-border spinner-border-sm" />
                                                                        : <><i className="bi bi-arrow-counterclockwise me-1"></i>Reverse</>}
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    {/* Scheduled Next-Month Extra Charges */}
                                    {activeSlip.pending_adjustments && activeSlip.pending_adjustments.length > 0 && (
                                        <div className="mb-3 p-2.5 rounded-3" style={{ backgroundColor: '#eef2ff', border: '1px solid #c7d2fe' }}>
                                            <div className="d-flex justify-content-between align-items-center mb-1.5">
                                                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#3730a3' }}>
                                                    <i className="bi bi-calendar-plus me-1"></i>Scheduled Next-Month Extra Charges ({activeSlip.pending_adjustments.length})
                                                </span>
                                            </div>
                                            <div className="d-flex flex-column gap-1.5">
                                                {activeSlip.pending_adjustments.map(adj => (
                                                    <div key={adj.adjustment_id} className="d-flex justify-content-between align-items-center bg-white rounded px-2.5 py-1.5 border" style={{ fontSize: '0.76rem' }}>
                                                        <div>
                                                            <span className="fw-bold text-dark">{adj.head_name}</span>
                                                            {adj.target_month && adj.target_year && (
                                                                <span className="badge bg-indigo-subtle text-primary border ms-2" style={{ fontSize: '0.68rem' }}>
                                                                    {MONTHS[(adj.target_month - 1) % 12]} {adj.target_year}
                                                                </span>
                                                            )}
                                                            {adj.reason && <span className="text-muted ms-2">· {adj.reason}</span>}
                                                        </div>
                                                        <div className="d-flex align-items-center gap-2">
                                                            <span className="fw-bold text-primary">{fmt(parseFloat(adj.amount as any || 0))}</span>
                                                            {!isModalSlipLocked && hasPermission('fees', 'write') && (
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-sm btn-outline-danger py-0 px-1.5"
                                                                    style={{ fontSize: '0.7rem', borderRadius: 5 }}
                                                                    title="Cancel scheduled charge"
                                                                    onClick={() => handleCancelPendingAdjustment(adj.adjustment_id, adj.head_name)}
                                                                >
                                                                    <i className="bi bi-x-lg"></i>
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Read-Only Fee Breakdown when locked to History & Print Only */}
                                    {isModalSlipLocked && activeSlip.line_items && activeSlip.line_items.length > 0 && (
                                        <div className="mb-3 rounded p-3 bg-light border">
                                            <div className="d-flex justify-content-between align-items-center mb-2">
                                                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--primary-dark)' }}>
                                                    <i className="bi bi-list-check me-1"></i>Fee Heads Breakdown (Read-Only)
                                                </span>
                                            </div>
                                            <div className="table-responsive bg-white rounded border">
                                                <table className="table table-sm mb-0 align-middle" style={{ fontSize: '0.78rem' }}>
                                                    <thead className="table-light text-muted" style={{ fontSize: '0.7rem' }}>
                                                        <tr>
                                                            <th className="py-1.5 px-2">Fee Head</th>
                                                            <th className="py-1.5 px-2 text-end">Billed</th>
                                                            <th className="py-1.5 px-2 text-end">Paid</th>
                                                            <th className="py-1.5 px-2 text-end">Balance</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {activeSlip.line_items.map((item: any, idx: number) => {
                                                            const amtB = parseFloat(item.amount || 0);
                                                            const paidB = parseFloat(item.paid_amount || 0);
                                                            const remB = Math.max(0, amtB - paidB);
                                                            return (
                                                                <tr key={item.item_id || idx}>
                                                                    <td className="py-1.5 px-2 fw-semibold text-dark">
                                                                        {item.head_name}
                                                                        {item.note && <div className="text-muted fw-normal" style={{ fontSize: '0.68rem' }}>{item.note}</div>}
                                                                    </td>
                                                                    <td className="py-1.5 px-2 text-end">{fmt(amtB)}</td>
                                                                    <td className="py-1.5 px-2 text-end text-success">{paidB > 0 ? fmt(paidB) : '—'}</td>
                                                                    <td className="py-1.5 px-2 text-end fw-bold" style={{ color: remB > 0 ? '#dc3545' : '#198754' }}>
                                                                        {amtB < 0 ? '—' : remB > 0 ? fmt(remB) : '✓'}
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    )}

                                    {/* Payment Form */}
                                    {!isModalSlipLocked && !isModalSlipSettled && activeSlip.status !== 'paid' && (
                                        <div className="rounded p-3" style={{ backgroundColor: '#fffbf5', border: '1px solid #ffe5cc' }}>
                                            <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-orange)', marginBottom: 10 }}>
                                                <i className="bi bi-plus-circle me-1"></i>Record New Payment
                                            </div>

                                            <div className="row g-2 mt-2">
                                                <div className="col-12 w-100 mb-2">
                                                    <label className="form-label small fw-bold text-muted mb-2">Amount Breakdown <span className="text-danger">*</span></label>
                                                    <div className="d-flex flex-column gap-2 p-2 bg-light border rounded" style={{ maxHeight: '250px', overflowY: 'auto' }}>
                                                        {(!activeSlip.line_items || activeSlip.line_items.length === 0) ? (
                                                            <div className="d-flex flex-wrap justify-content-between align-items-center bg-white p-2.5 rounded-3 border shadow-sm gap-2">
                                                                <span className="small fw-bold text-dark">Total Balance</span>
                                                                <div className="input-group input-group-sm w-auto" style={{ width: '130px', maxWidth: '140px' }}>
                                                                    <span className="input-group-text bg-light text-muted small px-2 fw-bold" style={{ fontSize: '0.78rem' }}>PKR</span>
                                                                    <input type="number" className="form-control form-control-sm text-end fw-bold no-spinner" placeholder="0"
                                                                        onKeyDown={e => ['e', 'E', '+', '-', '.', 'ArrowUp', 'ArrowDown'].includes(e.key) && e.preventDefault()}
                                                                        onWheel={e => (e.target as HTMLElement).blur()}
                                                                        value={headPayVals['fallback'] || ''}
                                                                        onChange={(e) => {
                                                                            const vStr = e.target.value;
                                                                            if (vStr === '') { setHeadPayVals({ ...headPayVals, fallback: '' }); return; }
                                                                            const val = Math.max(0, parseFloat(vStr) || 0);
                                                                            setHeadPayVals({ ...headPayVals, fallback: val > 0 ? val.toString() : '' });
                                                                        }}
                                                                        style={{ fontSize: '0.9rem', fontWeight: 600, padding: '4px 8px' }}
                                                                        min="0" />
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            (() => {
                                                                const isTuition = (name: string) => (name || '').toLowerCase().includes('tuition') || (name || '').toLowerCase().includes('family monthly fee');
                                                                const isPrevBal = (name: string) => !name || (name || '').toLowerCase().includes('previous balance') || (name || '').toLowerCase().includes('opening balance');

                                                                let tItem: any = null, pbItem: any = null;
                                                                const others: any[] = [];

                                                                activeSlip.line_items.forEach((item: any) => {
                                                                    if (isTuition(item.head_name)) tItem = item;
                                                                    else if (isPrevBal(item.head_name)) pbItem = item;
                                                                    else others.push(item);
                                                                });

                                                                const elements: any[] = [];
                                                                let keyIdx = 0;
                                                                const isTrustedCat = (cat?: string) => {
                                                                    const c = (cat || '').trim().toLowerCase();
                                                                    return c === 'trusted' || c === 'trusted category';
                                                                };
                                                                let isTrustedSlip = false;
                                                                if (activeSlip.family_members && activeSlip.family_members.length > 0) {
                                                                    const activeMem = activeSlip.family_members.filter((m: any) => (m.status || 'Active').toLowerCase() === 'active');
                                                                    const cohort = activeMem.length > 0 ? activeMem : activeSlip.family_members;
                                                                    isTrustedSlip = cohort.every((m: any) => isTrustedCat(m.category));
                                                                } else {
                                                                    isTrustedSlip = Boolean((activeSlip as any).is_trusted) || isTrustedCat(activeSlip.category);
                                                                }

                                                                if (tItem || pbItem) {
                                                                    const tAmtB = parseFloat(tItem?.amount || 0);
                                                                    const tPaid = parseFloat(tItem?.paid_amount || 0);
                                                                    const tRem = +(tAmtB - tPaid).toFixed(2);
                                                                    const tId = tItem ? (tItem.item_id ? tItem.item_id.toString() : tItem.head_name) : null;

                                                                    const pbAmtB = parseFloat(pbItem?.amount || 0);
                                                                    const pbPaid = parseFloat(pbItem?.paid_amount || 0);
                                                                    const pbRem = +(pbAmtB - pbPaid).toFixed(2);
                                                                    const pbId = pbItem ? (pbItem.item_id ? pbItem.item_id.toString() : pbItem.head_name || 'Previous Balance') : null;

                                                                    const combAmtB = tAmtB + pbAmtB;
                                                                    const combPaid = tPaid + pbPaid;
                                                                    const combRem = (combAmtB - combPaid).toFixed(2);

                                                                    const currentTVal = parseFloat(headPayVals[tId as string] || '0');
                                                                    const currentPbVal = parseFloat(headPayVals[pbId as string] || '0');
                                                                    const currentAdvVal = parseFloat(headPayVals['advance_deposit'] || '0');
                                                                    const combInputVal = currentTVal + currentPbVal + currentAdvVal;

                                                                    if (isTrustedSlip) {
                                                                        elements.push(
                                                                            <div key={'comb-' + (keyIdx++)} className="d-flex flex-wrap justify-content-between align-items-center bg-white p-2.5 rounded-3 border shadow-sm gap-2">
                                                                                <div className="d-flex flex-column flex-grow-1 min-w-0 me-2" style={{ maxWidth: '100%' }}>
                                                                                    <span className="text-dark fw-bold text-truncate" style={{ fontSize: '0.88rem' }}>
                                                                                        {tItem ? (tItem.head_name || 'Tuition Fee') : 'Tuition Fee'}
                                                                                    </span>
                                                                                    <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                                        Regular Fee: PKR {combAmtB.toLocaleString('en-PK')} • <span className="text-info fw-semibold">100% Concession (Trusted)</span>
                                                                                    </span>
                                                                                </div>
                                                                                <div className="d-flex align-items-center gap-2 flex-wrap ms-auto">
                                                                                    <span className="badge rounded-pill" style={{ backgroundColor: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', fontSize: '0.75rem', padding: '4px 8px' }}>
                                                                                        ✓ Free Tuition (Nill)
                                                                                    </span>
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    } else {
                                                                        elements.push(
                                                                            <div key={'comb-' + (keyIdx++)} className="d-flex flex-wrap justify-content-between align-items-center bg-white p-2.5 rounded-3 border shadow-sm gap-2">
                                                                                <div className="d-flex flex-column flex-grow-1 min-w-0 me-2" style={{ maxWidth: '100%' }}>
                                                                                    <div className="d-flex align-items-center flex-wrap gap-1">
                                                                                        <span className="text-dark fw-bold text-truncate" style={{ fontSize: '0.88rem' }}>
                                                                                            {(tItem && pbItem) ? 'Tuition Fee + Prev. Balance' : (tItem ? (tItem.head_name || 'Tuition Fee') : (pbItem?.head_name || 'Previous Balance'))}
                                                                                        </span>
                                                                                        {tItem && hasPermission('fees', 'write') && (
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-sm btn-link p-0 text-primary d-inline-flex align-items-center ms-1"
                                                                                                title="Edit / Adjust Tuition Fee (Fee kam ya zyada karein)"
                                                                                                onClick={() => openAdjustFeeModal(activeSlip, tItem)}
                                                                                                style={{ textDecoration: 'none', lineHeight: 1 }}>
                                                                                                <i className="bi bi-pencil-square" style={{ fontSize: '0.85rem' }}></i>
                                                                                                <span className="ms-0.5 text-decoration-underline" style={{ fontSize: '0.72rem', fontWeight: 600 }}>Edit</span>
                                                                                            </button>
                                                                                        )}
                                                                                    </div>
                                                                                    <span className="text-muted" style={{ fontSize: '0.72rem' }}>Billed: {combAmtB.toLocaleString('en-PK')} {combPaid > 0 ? ' • Paid: ' + combPaid.toLocaleString('en-PK') : ''}</span>
                                                                                    {(tItem && pbItem) && (
                                                                                        <span className="text-muted fw-semibold" style={{ fontSize: '0.68rem' }}>
                                                                                            (Remaining Tuition: {tRem.toLocaleString('en-PK')} | Prev: {pbRem.toLocaleString('en-PK')})
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                                <div className="d-flex align-items-center gap-2 flex-wrap ms-auto">
                                                                                    {combAmtB > 0 && (
                                                                                        parseFloat(combRem) > 0 ? (
                                                                                            <span className="badge bg-danger-subtle text-danger border border-danger-subtle fw-bold py-1.5 px-2" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                                                                                                Bal: {combRem}
                                                                                            </span>
                                                                                        ) : (
                                                                                            <span className="badge bg-success-subtle text-success border border-success-subtle fw-bold py-1.5 px-2" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                                                                                                ✓ Settled
                                                                                            </span>
                                                                                        )
                                                                                    )}
                                                                                    <div className="input-group input-group-sm w-auto" style={{ width: '130px', maxWidth: '140px' }}>
                                                                                        <span className="input-group-text bg-light text-muted small px-2 fw-bold" style={{ fontSize: '0.78rem' }}>PKR</span>
                                                                                        <input type="number" className="form-control form-control-sm text-end fw-bold no-spinner" placeholder="0"
                                                                                            onKeyDown={e => ['e', 'E', '+', '-', '.', 'ArrowUp', 'ArrowDown'].includes(e.key) && e.preventDefault()}
                                                                                            onWheel={e => (e.target as HTMLElement).blur()}
                                                                                            value={combInputVal > 0 ? combInputVal : ''}
                                                                                            onChange={(e) => {
                                                                                                const vStr = e.target.value;
                                                                                                if (vStr === '') {
                                                                                                    setHeadPayVals({
                                                                                                        ...headPayVals,
                                                                                                        ...(pbId ? { [pbId]: '' } : {}),
                                                                                                        ...(tId ? { [tId]: '' } : {}),
                                                                                                        advance_deposit: ''
                                                                                                    });
                                                                                                    return;
                                                                                                }
                                                                                                const val = Math.max(0, parseFloat(vStr) || 0);
                                                                                                let newPb = 0, newT = 0, newAdv = 0;
                                                                                                if (pbRem > 0) {
                                                                                                    if (val <= pbRem) {
                                                                                                        newPb = val;
                                                                                                    } else {
                                                                                                        newPb = pbRem;
                                                                                                        const remAfterPb = val - pbRem;
                                                                                                        if (tRem > 0) {
                                                                                                            if (remAfterPb <= tRem) {
                                                                                                                newT = remAfterPb;
                                                                                                            } else {
                                                                                                                newT = tRem;
                                                                                                                newAdv = remAfterPb - tRem;
                                                                                                            }
                                                                                                        } else {
                                                                                                            newAdv = remAfterPb;
                                                                                                        }
                                                                                                    }
                                                                                                } else {
                                                                                                    if (tRem > 0) {
                                                                                                        if (val <= tRem) {
                                                                                                            newT = val;
                                                                                                        } else {
                                                                                                            newT = tRem;
                                                                                                            newAdv = val - tRem;
                                                                                                        }
                                                                                                    } else {
                                                                                                        newAdv = val;
                                                                                                    }
                                                                                                }

                                                                                                setHeadPayVals({
                                                                                                    ...headPayVals,
                                                                                                    ...(pbId ? { [pbId]: newPb > 0 ? newPb.toString() : '' } : {}),
                                                                                                    ...(tId ? { [tId]: newT > 0 ? newT.toString() : '' } : {}),
                                                                                                    advance_deposit: newAdv > 0 ? newAdv.toString() : ''
                                                                                                });
                                                                                            }}
                                                                                            style={{ fontSize: '0.9rem', fontWeight: 600, padding: '4px 8px' }}
                                                                                            min="0" />
                                                                                    </div>
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    }
                                                                }

                                                                others.forEach((item: any) => {
                                                                    const headId = item.item_id ? item.item_id.toString() : item.head_name;
                                                                    const amtB = parseFloat(item.amount || 0);
                                                                    const paid = parseFloat(item.paid_amount || 0);
                                                                    const rem = (amtB - paid).toFixed(2);
                                                                    const remNum = Math.max(0, parseFloat(rem) || 0);

                                                                    const isLateFine = isLateFineHead(item.head_name, item.fine_after_day);
                                                                    const isWaived = item.item_id ? waivedItemIds.includes(item.item_id) : false;
                                                                    const hnLower = (item.head_name || '').trim().toLowerCase();
                                                                    const isDeletableExtraItem = Boolean(
                                                                        item.item_id &&
                                                                        paid <= 0 &&
                                                                        amtB > 0 &&
                                                                        !item.class_collected_amount &&
                                                                        item.head_type !== 'prev_balance' &&
                                                                        !hnLower.includes('advance fee adjusted') &&
                                                                        !hnLower.includes('previous balance') &&
                                                                        !hnLower.includes('opening balance') &&
                                                                        !hnLower.includes('tuition') &&
                                                                        !hnLower.includes('family monthly fee') &&
                                                                        !hnLower.includes('monthly fee') &&
                                                                        activeSlip.is_active_year !== false &&
                                                                        hasPermission('fees', 'write')
                                                                    );

                                                                    let isFineDatePassed = true;
                                                                    if (isLateFine && activeSlip.due_date) {
                                                                        let cutoff = new Date(activeSlip.due_date);
                                                                        if (item.fine_after_day && parseInt(item.fine_after_day) > 0) {
                                                                            cutoff.setDate(parseInt(item.fine_after_day));
                                                                        }
                                                                        const pDate = new Date(payDate || getTodayDateStr());
                                                                        if (pDate <= cutoff) {
                                                                            isFineDatePassed = false;
                                                                        }
                                                                    }

                                                                    const toggleWaive = (itemId: number) => {
                                                                        if (waivedItemIds.includes(itemId)) {
                                                                            setWaivedItemIds(waivedItemIds.filter(id => id !== itemId));
                                                                            setHeadPayVals(prev => ({ ...prev, [itemId.toString()]: remNum > 0 ? remNum.toString() : '' }));
                                                                        } else {
                                                                            setWaivedItemIds([...waivedItemIds, itemId]);
                                                                            setHeadPayVals(prev => ({ ...prev, [itemId.toString()]: '' }));
                                                                        }
                                                                    };

                                                                    elements.push(
                                                                        <div key={'other-' + (keyIdx++)} className="d-flex flex-wrap justify-content-between align-items-center bg-white p-2.5 rounded-3 border shadow-sm gap-2">
                                                                            <div className="d-flex flex-column flex-grow-1 min-w-0 me-2" style={{ maxWidth: '100%' }}>
                                                                                <div className="d-flex align-items-center gap-1.5 flex-wrap">
                                                                                    <span className="text-dark fw-bold text-truncate" style={{ fontSize: '0.88rem' }}>
                                                                                        {item.head_name || 'Previous Balance'}
                                                                                    </span>
                                                                                    {isDeletableExtraItem && (
                                                                                        <button
                                                                                            type="button"
                                                                                            className="btn btn-sm btn-link text-danger p-0 ms-1"
                                                                                            title="Remove unpaid extra charge"
                                                                                            onClick={() => handleRemoveLineItem(activeSlip.slip_id, item.item_id, item.head_name)}
                                                                                            style={{ lineHeight: 1 }}
                                                                                        >
                                                                                            <i className="bi bi-trash3" style={{ fontSize: '0.8rem' }}></i>
                                                                                        </button>
                                                                                    )}
                                                                                </div>
                                                                                <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                                    Billed: {amtB.toLocaleString('en-PK')} {paid > 0 ? ' • Paid: ' + paid.toLocaleString('en-PK') : ''}
                                                                                    {item.is_waived ? ' • Waived off' : ''}
                                                                                    {item.note ? ` · ${item.note}` : ''}
                                                                                </span>
                                                                                {item.class_collected_amount && item.class_collected_amount > 0 ? (
                                                                                    <div className="mt-1.5 p-2 rounded-2 border border-warning-subtle bg-warning-subtle text-dark" style={{ fontSize: '0.74rem', maxWidth: '100%' }}>
                                                                                        <div className="d-flex align-items-center gap-1 fw-bold text-warning-emphasis">
                                                                                            <i className="bi bi-mortarboard-fill text-warning"></i>
                                                                                            <span>Collected in Class (PKR {item.class_collected_amount.toLocaleString('en-PK')} deducted):</span>
                                                                                        </div>
                                                                                        {item.class_collected_students && item.class_collected_students.length > 0 && (
                                                                                            <div className="d-flex flex-wrap gap-1 mt-1">
                                                                                                {item.class_collected_students.map((st: any, sIdx: number) => (
                                                                                                    <span key={sIdx} className="badge bg-white text-dark border border-warning-subtle py-1 px-1.5 fw-semibold" style={{ fontSize: '0.68rem' }}>
                                                                                                        <i className="bi bi-person-check text-success me-1"></i>
                                                                                                        {st.name} {st.class_name ? `(${st.class_name})` : ''} PKR {st.amount.toLocaleString('en-PK')}
                                                                                                    </span>
                                                                                                ))}
                                                                                            </div>
                                                                                        )}
                                                                                    </div>
                                                                                ) : null}
                                                                            </div>
                                                                            <div className="d-flex align-items-center gap-2 flex-wrap ms-auto">
                                                                                {isLateFine && (
                                                                                    <>
                                                                                        {!isFineDatePassed ? (
                                                                                            <span className="badge bg-success-subtle text-success border border-success-subtle fw-bold py-1.5 px-2" style={{ fontSize: '0.72rem', whiteSpace: 'nowrap' }}>
                                                                                                Within Due Date (Fine Not Charged)
                                                                                            </span>
                                                                                        ) : (
                                                                                            <button
                                                                                                type="button"
                                                                                                className={`btn btn-sm fw-bold ${isWaived ? 'btn-success' : 'btn-outline-danger'}`}
                                                                                                style={{ fontSize: '0.75rem', padding: '3px 8px', whiteSpace: 'nowrap', borderRadius: 6 }}
                                                                                                title={isWaived ? "Click to cancel waiver" : "Click to waive off late fine (Maaf karein)"}
                                                                                                onClick={() => item.item_id && toggleWaive(item.item_id)}
                                                                                            >
                                                                                                {isWaived ? (
                                                                                                    <><i className="bi bi-check-circle-fill me-1"></i>Waived (معاف)</>
                                                                                                ) : (
                                                                                                    <><i className="bi bi-slash-circle me-1"></i>Waive Fine (معاف کریں)</>
                                                                                                )}
                                                                                            </button>
                                                                                        )}
                                                                                    </>
                                                                                )}

                                                                                {amtB > 0 && !isWaived && isFineDatePassed && (
                                                                                    <span className="badge bg-danger-subtle text-danger border border-danger-subtle fw-bold py-1.5 px-2" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                                                                                        Bal: {rem}
                                                                                    </span>
                                                                                )}

                                                                                {remNum <= 0 && item.class_collected_amount && item.class_collected_amount > 0 && (
                                                                                    <span className="badge bg-success-subtle text-success border border-success-subtle fw-bold py-1.5 px-2" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                                                                                        <i className="bi bi-check-circle-fill me-1"></i>Class Paid
                                                                                    </span>
                                                                                )}

                                                                                <div className="input-group input-group-sm w-auto" style={{ width: '130px', maxWidth: '140px' }}>
                                                                                    <span className="input-group-text bg-light text-muted small px-2 fw-bold" style={{ fontSize: '0.78rem' }}>PKR</span>
                                                                                    <input type="number" className="form-control form-control-sm text-end fw-bold no-spinner" placeholder="0"
                                                                                        onKeyDown={e => ['e', 'E', '+', '-', '.', 'ArrowUp', 'ArrowDown'].includes(e.key) && e.preventDefault()}
                                                                                        onWheel={e => (e.target as HTMLElement).blur()}
                                                                                        value={isWaived || (!isFineDatePassed && isLateFine) ? '' : (headPayVals[headId] || '')}
                                                                                        onChange={(e) => {
                                                                                            const vStr = e.target.value;
                                                                                            if (vStr === '') {
                                                                                                setHeadPayVals({ ...headPayVals, [headId]: '' });
                                                                                                return;
                                                                                            }
                                                                                            let val = Math.max(0, parseFloat(vStr) || 0);
                                                                                            if (remNum > 0 && val > remNum) {
                                                                                                val = remNum; // Cap at remaining balance
                                                                                            }
                                                                                            setHeadPayVals({ ...headPayVals, [headId]: val > 0 ? val.toString() : '' });
                                                                                        }}
                                                                                        style={{ fontSize: '0.9rem', fontWeight: 600, padding: '4px 8px' }}
                                                                                        disabled={(remNum <= 0) || isWaived || (!isFineDatePassed && isLateFine)}
                                                                                        min="0" />
                                                                                </div>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                });

                                                                // Explicit Advance Fee Deposit (اضافی ایڈوانس فیس) row
                                                                const currentAdvVal = parseFloat(headPayVals['advance_deposit'] || '0');
                                                                elements.push(
                                                                    <div key={'adv-' + (keyIdx++)} className="d-flex flex-wrap justify-content-between align-items-center p-2.5 rounded-3 border shadow-sm gap-2"
                                                                        style={{ borderColor: currentAdvVal > 0 ? '#86efac' : '#e2e8f0', backgroundColor: currentAdvVal > 0 ? '#f0fdf4' : '#ffffff' }}>
                                                                        <div className="d-flex flex-column flex-grow-1 min-w-0 me-2" style={{ maxWidth: '100%' }}>
                                                                            <span className="text-dark fw-bold text-truncate" style={{ fontSize: '0.88rem' }}>
                                                                                <i className="bi bi-wallet2 text-success me-1.5"></i> Advance Fee Deposit   
                                                                            </span>
                                                                            <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                                Extra payment saved in Advance Wallet & auto-deducted next month
                                                                            </span>
                                                                        </div>
                                                                        <div className="d-flex align-items-center gap-2 flex-wrap ms-auto">
                                                                            {currentAdvVal > 0 && (
                                                                                <span className="badge bg-success-subtle text-success border border-success-subtle fw-bold py-1 px-2" style={{ fontSize: '0.72rem', whiteSpace: 'nowrap' }}>
                                                                                    +PKR {currentAdvVal.toLocaleString('en-PK')}
                                                                                </span>
                                                                            )}
                                                                            <div className="input-group input-group-sm w-auto" style={{ width: '130px', maxWidth: '140px' }}>
                                                                                <span className="input-group-text bg-light text-muted small px-2 fw-bold" style={{ fontSize: '0.78rem' }}>PKR</span>
                                                                                <input type="number" className="form-control form-control-sm text-end fw-bold no-spinner" placeholder="0"
                                                                                    onKeyDown={e => ['e', 'E', '+', '-', '.', 'ArrowUp', 'ArrowDown'].includes(e.key) && e.preventDefault()}
                                                                                    onWheel={e => (e.target as HTMLElement).blur()}
                                                                                    value={currentAdvVal > 0 ? currentAdvVal : ''}
                                                                                    onChange={(e) => {
                                                                                        const vStr = e.target.value;
                                                                                        const advVal = Math.max(0, parseFloat(vStr) || 0);
                                                                                        setHeadPayVals({
                                                                                            ...headPayVals,
                                                                                            advance_deposit: advVal > 0 ? advVal.toString() : ''
                                                                                        });
                                                                                    }}
                                                                                    style={{ fontSize: '0.9rem', fontWeight: 600, padding: '4px 8px' }}
                                                                                    min="0" />
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                );

                                                                return elements;
                                                            })()
                                                        )}
                                                    </div>
                                                    <div className="d-flex justify-content-between fw-bold text-dark mt-2 mb-1 px-1 small">
                                                        <span>Grand Total:</span>
                                                        <span>PKR {Object.entries(headPayVals).filter(([k]) => !waivedItemIds.map(String).includes(k)).reduce((sum, [, v]) => sum + (parseFloat(v as string) || 0), 0).toLocaleString('en-PK')}</span>
                                                    </div>
                                                    {(() => {
                                                        const totalPayVal = Object.entries(headPayVals)
                                                            .filter(([k]) => !waivedItemIds.map(String).includes(k))
                                                            .reduce((sum, [, v]) => sum + (parseFloat(v as string) || 0), 0);
                                                        const slipRem = activeSlip ? Math.max(0, parseFloat(activeSlip.total_amount as any || 0) - parseFloat(activeSlip.paid_amount as any || 0)) : 0;
                                                        const surplusVal = Math.max(0, totalPayVal - slipRem);

                                                        if (surplusVal > 0) {
                                                            return (
                                                                <div className="p-2.5 rounded-3 border mt-2" style={{ backgroundColor: '#f0fdf4', borderColor: '#bbf7d0', color: '#166534' }}>
                                                                    <div className="d-flex justify-content-between align-items-center">
                                                                        <span className="fw-bold" style={{ fontSize: '0.84rem' }}>
                                                                            <i className="bi bi-wallet2 text-success me-1.5"></i> Advance Wallet Surplus (اضافی ایڈوانس):
                                                                        </span>
                                                                        <span className="badge bg-success fw-bold px-2 py-1" style={{ fontSize: '0.82rem' }}>
                                                                            + PKR {surplusVal.toLocaleString('en-PK')}
                                                                        </span>
                                                                    </div>
                                                                    <div className="text-muted mt-1" style={{ fontSize: '0.73rem', lineHeight: 1.35 }}>
                                                                        Current slip balance (PKR {slipRem.toLocaleString('en-PK')}) will be <strong>100% Settled</strong>. The surplus <strong>PKR {surplusVal.toLocaleString('en-PK')}</strong> will be safely deposited into the student's Advance Fee Wallet and automatically deducted on the next monthly fee slip.
                                                                    </div>
                                                                </div>
                                                            );
                                                        }
                                                        return null;
                                                    })()}
                                                </div>
                                            </div>
                                            <div className="row g-2 mt-0">
                                                <div className="col-md-4">
                                                    <label className="form-label small fw-bold text-muted mb-1">Payment Method</label>
                                                    <select className="form-select form-select-sm" value={payMethod} onChange={e => setPayMethod(e.target.value)}>
                                                        <option value="cash">Cash</option>
                                                        <option value="bank_transfer">Bank Transfer</option>
                                                        <option value="cheque">Cheque</option>
                                                        <option value="online">Online</option>
                                                    </select>
                                                </div>
                                                <div className="col-md-4">
                                                    <label className="form-label small fw-bold text-muted mb-1">Payment Date</label>
                                                    <input type="date" className="form-control form-control-sm"
                                                        value={payDate} onChange={e => {
                                                            const newDate = e.target.value;
                                                            setPayDate(newDate);
                                                            // Re-evaluate fine cutoff for all items
                                                            if (activeSlip && activeSlip.line_items) {
                                                                const updatedHeads = { ...headPayVals };
                                                                activeSlip.line_items.forEach((item: any) => {
                                                                    const headId = item.item_id ? item.item_id.toString() : item.head_name;
                                                                    const isLateFine = isLateFineHead(item.head_name, item.fine_after_day);
                                                                    if (isLateFine && activeSlip.due_date) {
                                                                        let cutoff = new Date(activeSlip.due_date);
                                                                        if (item.fine_after_day && parseInt(item.fine_after_day) > 0) {
                                                                            cutoff.setDate(parseInt(item.fine_after_day));
                                                                        }
                                                                        const pDate = new Date(newDate);
                                                                        const rem = Math.max(0, parseFloat(item.amount as any || 0) - parseFloat(item.paid_amount as any || 0));
                                                                        if (pDate <= cutoff) {
                                                                            updatedHeads[headId] = '';
                                                                        } else if (!waivedItemIds.includes(item.item_id) && rem > 0) {
                                                                            updatedHeads[headId] = rem.toString();
                                                                        }
                                                                    }
                                                                });
                                                                setHeadPayVals(updatedHeads);
                                                            }
                                                        }} />
                                                </div>
                                                <div className="col-md-6">
                                                    <label className="form-label small fw-bold text-muted mb-1">Received By</label>
                                                    <input type="text" className="form-control form-control-sm" placeholder="Staff name"
                                                        value={receivedBy} onChange={e => setReceivedBy(e.target.value)} />
                                                </div>
                                                <div className="col-md-6">
                                                    <label className="form-label small fw-bold text-muted mb-1">Reference No.</label>
                                                    <input type="text" className="form-control form-control-sm" placeholder="Cheque / TXN No."
                                                        value={refNo} onChange={e => setRefNo(e.target.value)} />
                                                </div>
                                                <div className="col-12">
                                                    <label className="form-label small fw-bold text-muted mb-1">Notes</label>
                                                    <textarea className="form-control form-control-sm" rows={2} placeholder="Optional remarks..."
                                                        value={notes} onChange={e => setNotes(e.target.value)} />
                                                </div>
                                                <div className="col-12 mt-1">
                                                    <div className="d-flex gap-2">
                                                        {hasPermission('fees', 'write') && (
                                                            <>
                                                                <button className="btn fw-bold" style={{ flex: 1, backgroundColor: '#e8f5f5', color: 'var(--primary-teal)', border: '1.5px solid var(--primary-teal)', borderRadius: 8 }}
                                                                    disabled={paying || (Object.entries(headPayVals).filter(([k]) => !waivedItemIds.map(String).includes(k)).reduce((sum, [, v]) => sum + (parseFloat(v as string) || 0), 0) <= 0 && waivedItemIds.length === 0)}
                                                                    onClick={() => handlePay(false)}>
                                                                    {paying ? <><span className="spinner-border spinner-border-sm me-1" />...</> : <><i className="bi bi-check-circle me-1"></i>Confirm</>}
                                                                </button>
                                                                <button className="btn fw-bold" onClick={() => handlePay(true)} disabled={paying || (Object.entries(headPayVals).filter(([k]) => !waivedItemIds.map(String).includes(k)).reduce((sum, [, v]) => sum + (parseFloat(v as string) || 0), 0) <= 0 && waivedItemIds.length === 0)}
                                                                    style={{ flex: 2, backgroundColor: 'var(--accent-orange)', color: '#fff', borderRadius: 8, border: 'none' }}>
                                                                    {paying ? <><span className="spinner-border spinner-border-sm me-2" />Processing...</> : <><i className="bi bi-check-lg me-1" />Confirm &amp; Print</>}
                                                                </button>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {isModalSlipSettled ? (
                                        <div className="text-center py-2">
                                            <div className="rounded-3 p-3 border" style={{ backgroundColor: '#f0f9ff', borderColor: '#bae6fd' }}>
                                                <i className="bi bi-shield-check text-info d-block mb-1" style={{ fontSize: 30 }}></i>
                                                <div className="fw-bold fs-6 mb-1" style={{ color: '#0369a1' }}>Voucher Settled (Trusted Category)</div>
                                                <div className="text-muted small">
                                                    Yeh voucher trusted category ka hai aur settled consider kiya gaya hai. Is voucher par new payment entry locked hai.
                                                </div>
                                            </div>
                                        </div>
                                    ) : activeSlip.status === 'paid' ? (
                                        <div className="text-center py-2">
                                            <div className="rounded p-3" style={{ backgroundColor: '#e8f5e9', border: '1px solid #c3e6cb' }}>
                                                <i className="bi bi-patch-check-fill text-success d-block mb-1" style={{ fontSize: 28 }}></i>
                                                <div className="fw-bold text-success mb-1">Fee Fully Paid</div>
                                                <div className="text-muted small mb-2">This voucher has been cleared.</div>
                                                <button className="btn btn-sm fw-bold" style={{ backgroundColor: 'var(--primary-teal)', color: '#fff', borderRadius: 6, border: 'none' }}
                                                    onClick={() => printLatestReceipt()}>
                                                    <i className="bi bi-printer-fill me-1"></i>Print Receiving Invoice
                                                </button>
                                            </div>
                                        </div>
                                    ) : null}
                                </div>

                                <div className="modal-footer border-0 px-4 py-3 bg-light d-flex justify-content-between align-items-center flex-wrap gap-2" style={{ borderRadius: '0 0 16px 16px' }}>
                                    {(parseFloat(activeSlip.paid_amount as any || 0) > 0 || slipPayments.length > 0) ? (
                                        <button
                                            type="button"
                                            className="btn btn-success fw-bold d-flex align-items-center gap-2"
                                            style={{ borderRadius: 8, padding: '7px 16px', fontSize: '0.85rem' }}
                                            onClick={() => printLatestReceipt()}
                                        >
                                            <i className="bi bi-printer-fill fs-6"></i>
                                            <span>Print Receiving Invoice (رسید پرنٹ کریں)</span>
                                        </button>
                                    ) : (
                                        <span className="text-muted small">
                                            <i className="bi bi-info-circle me-1"></i>{isModalSlipLocked ? 'History & receipt viewing only.' : 'Enter payment amount and click Confirm & Print to generate receipt.'}
                                        </span>
                                    )}
                                    <button className="btn btn-outline-secondary px-4 fw-semibold" style={{ borderRadius: 8, fontSize: '0.85rem' }} onClick={() => setPayModal(false)}>
                                        Close
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <style jsx global>{`
                        /* Hide spinner arrows for Chrome, Safari, Edge, Opera */
                        input.no-spinner::-webkit-outer-spin-button,
                        input.no-spinner::-webkit-inner-spin-button {
                            -webkit-appearance: none !important;
                            margin: 0 !important;
                        }
                        /* Hide spinner arrows for Firefox */
                        input.no-spinner[type=number] {
                            -moz-appearance: textfield !important;
                        }
                    `}</style>
                </>
            )}

            {/* ── Adjust Tuition Fee Modal ── */}
            {adjustFeeModal && adjustFeeModal.isOpen && (
                <>
                    <div className="modal-backdrop fade show" style={{ zIndex: 1060 }} onClick={() => !adjustFeeModal.saving && setAdjustFeeModal(null)} />
                    <div className="modal fade show d-block" style={{ zIndex: 1065 }} tabIndex={-1}>
                        <div className="modal-dialog modal-dialog-centered" style={{ maxWidth: 460 }}>
                            <div className="modal-content border-0 shadow-lg" style={{ borderRadius: 16 }}>
                                <div className="modal-header border-0 px-4 pt-4 pb-2" style={{ background: '#f8fafc', borderRadius: '16px 16px 0 0' }}>
                                    <div className="d-flex align-items-center gap-2">
                                        <div style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: '#e0f2fe', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0369a1', fontSize: 18 }}>
                                            <i className="bi bi-pencil-square"></i>
                                        </div>
                                        <div>
                                            <h6 className="mb-0 fw-bold text-dark" style={{ fontSize: '1rem' }}>Adjust Monthly / Tuition Fee</h6>
                                            <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                                                {adjustFeeModal.slip.family_id ? `Family: ${adjustFeeModal.slip.family_id}` : `Student: ${adjustFeeModal.slip.first_name} ${adjustFeeModal.slip.last_name}`}
                                                {adjustFeeModal.slip.month && ` • ${MONTHS[(adjustFeeModal.slip.month ?? 1) - 1]} ${adjustFeeModal.slip.year}`}
                                            </div>
                                        </div>
                                    </div>
                                    <button type="button" className="btn-close" disabled={adjustFeeModal.saving} onClick={() => setAdjustFeeModal(null)} />
                                </div>

                                <div className="modal-body px-4 py-3">
                                    {adjustFeeModal.error && (
                                        <div className="alert alert-danger py-2 px-3 small d-flex align-items-center gap-2 mb-3" style={{ borderRadius: 8 }}>
                                            <i className="bi bi-exclamation-triangle-fill"></i>
                                            <span>{adjustFeeModal.error}</span>
                                        </div>
                                    )}

                                    {/* Current Fee Info */}
                                    <div className="p-2.5 rounded-3 mb-3 d-flex justify-content-between align-items-center" style={{ backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0' }}>
                                        <span className="small text-muted fw-semibold">Current Billed Fee:</span>
                                        <span className="fw-bold fs-6 text-dark">PKR {adjustFeeModal.currentTuition.toLocaleString('en-PK')}</span>
                                    </div>

                                    {/* New Fee Input */}
                                    <div className="mb-3">
                                        <label className="form-label small fw-bold text-dark mb-1">
                                            New Monthly Fee (PKR) <span className="text-danger">*</span>
                                        </label>
                                        <div className="input-group">
                                            <span className="input-group-text bg-light text-muted small fw-bold">PKR</span>
                                            <input
                                                type="number"
                                                className="form-control fw-bold"
                                                placeholder="Enter new fee amount, e.g. 2500"
                                                value={adjustFeeModal.newTuition}
                                                onChange={(e) => setAdjustFeeModal({ ...adjustFeeModal, newTuition: e.target.value })}
                                                onKeyDown={(e) => e.key === 'Enter' && handleSaveAdjustFee()}
                                                autoFocus
                                                min="0"
                                                disabled={adjustFeeModal.saving}
                                                style={{ fontSize: '1rem' }}
                                            />
                                        </div>
                                        <div className="form-text text-muted" style={{ fontSize: '0.73rem' }}>
                                            Billed voucher amount will update immediately. Difference will NOT go to pending/arrears.
                                        </div>
                                    </div>

                                    {/* Permanent Update Checkbox */}
                                    <div className="p-3 rounded-3 mb-3 border" style={{ backgroundColor: adjustFeeModal.updatePermanently ? '#f0fdf4' : '#fff', borderColor: adjustFeeModal.updatePermanently ? '#bbf7d0' : '#e2e8f0' }}>
                                        <div className="form-check">
                                            <input
                                                className="form-check-input"
                                                type="checkbox"
                                                id="updatePermCheck"
                                                checked={adjustFeeModal.updatePermanently}
                                                onChange={(e) => setAdjustFeeModal({ ...adjustFeeModal, updatePermanently: e.target.checked })}
                                                disabled={adjustFeeModal.saving}
                                            />
                                            <label className="form-check-label fw-bold text-dark small" htmlFor="updatePermCheck" style={{ cursor: 'pointer' }}>
                                                Also update Family Monthly Fee permanently
                                            </label>
                                        </div>
                                        <div className="text-muted ms-4 mt-1" style={{ fontSize: '0.72rem' }}>
                                            (Aglay maheenon maslan Dec, Jan waghera ke liye bhi yeh naya fee master profile mein set ho jaye ga)
                                        </div>
                                    </div>

                                    {/* Optional Reason */}
                                    <div className="mb-2">
                                        <label className="form-label small fw-semibold text-muted mb-1">
                                            Reason / Note <span className="text-muted" style={{ fontSize: '0.7rem' }}>(Optional)</span>
                                        </label>
                                        <input
                                            type="text"
                                            className="form-control form-control-sm"
                                            placeholder="e.g. Principal concession / Fee revised"
                                            value={adjustFeeModal.reason}
                                            onChange={(e) => setAdjustFeeModal({ ...adjustFeeModal, reason: e.target.value })}
                                            disabled={adjustFeeModal.saving}
                                            style={{ fontSize: '0.82rem' }}
                                        />
                                    </div>
                                </div>

                                <div className="modal-footer border-0 px-4 pb-4 pt-1 d-flex justify-content-end gap-2" style={{ background: '#f8fafc', borderRadius: '0 0 16px 16px' }}>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-secondary px-3"
                                        disabled={adjustFeeModal.saving}
                                        onClick={() => setAdjustFeeModal(null)}
                                        style={{ borderRadius: 8 }}>
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm px-4 fw-bold text-white"
                                        disabled={adjustFeeModal.saving}
                                        onClick={handleSaveAdjustFee}
                                        style={{ backgroundColor: 'var(--primary-teal)', borderRadius: 8 }}>
                                        {adjustFeeModal.saving ? (
                                            <><span className="spinner-border spinner-border-sm me-1" />Saving...</>
                                        ) : (
                                            <><i className="bi bi-check-circle me-1"></i>Save & Update Fee</>
                                        )}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </>
            )}

            {/* ── Extra Charge Modal (Same Month Cases A/B + Next Month Scheduling) ── */}
            {extraChargeModal && extraChargeModal.isOpen && (
                <>
                    <div className="modal-backdrop fade show" style={{ zIndex: 1060 }} onClick={() => !extraChargeModal.saving && setExtraChargeModal(null)} />
                    <div className="modal fade show d-block" style={{ zIndex: 1065 }} tabIndex={-1}>
                        <div className="modal-dialog modal-dialog-centered">
                            <div className="modal-content border-0 shadow-lg" style={{ borderRadius: 16 }}>
                                <div className="modal-header border-0 pb-2 pt-3 px-4" style={{ background: 'linear-gradient(135deg, #312e81 0%, #4338ca 100%)', borderRadius: '16px 16px 0 0' }}>
                                    <div className="text-white">
                                        <h6 className="modal-title fw-bold mb-0">
                                            <i className="bi bi-plus-circle-fill me-2"></i>Add Extra Fee Charge
                                        </h6>
                                        <div style={{ fontSize: '0.76rem', opacity: 0.85 }}>
                                            {extraChargeModal.slip.first_name} {extraChargeModal.slip.last_name} · {MONTHS[(extraChargeModal.slip.month - 1) % 12]} {extraChargeModal.slip.year} (Slip #{extraChargeModal.slip.slip_id})
                                        </div>
                                    </div>
                                    <button type="button" className="btn-close btn-close-white" disabled={extraChargeModal.saving} onClick={() => setExtraChargeModal(null)} />
                                </div>

                                <div className="modal-body px-4 py-3" style={{ background: '#f8fafc' }}>
                                    {extraChargeModal.error && (
                                        <div className="alert alert-danger py-2 px-3 small mb-3 border-0 shadow-sm">
                                            <i className="bi bi-exclamation-triangle-fill me-1"></i>{extraChargeModal.error}
                                        </div>
                                    )}

                                    {/* Mode selector */}
                                    <div className="mb-3">
                                        <label className="form-label small fw-bold text-muted mb-1.5">When to Apply Charge?</label>
                                        <div className="row g-2">
                                            <div className="col-6">
                                                <button
                                                    type="button"
                                                    disabled={extraChargeModal.saving}
                                                    onClick={() => setExtraChargeModal({ ...extraChargeModal, mode: 'same_month', error: null })}
                                                    className={`btn btn-sm w-100 text-start p-2.5 border ${extraChargeModal.mode === 'same_month' ? 'border-primary bg-primary-subtle text-primary-emphasis fw-bold' : 'bg-white text-dark'}`}
                                                    style={{ borderRadius: 10 }}
                                                >
                                                    <div style={{ fontSize: '0.8rem' }}><i className="bi bi-receipt me-1"></i>Same Month</div>
                                                    <div className="text-muted fw-normal" style={{ fontSize: '0.7rem' }}>
                                                        {MONTHS[(extraChargeModal.slip.month - 1) % 12]} {extraChargeModal.slip.year} Voucher
                                                    </div>
                                                </button>
                                            </div>
                                            <div className="col-6">
                                                <button
                                                    type="button"
                                                    disabled={extraChargeModal.saving}
                                                    onClick={() => setExtraChargeModal({ ...extraChargeModal, mode: 'next_month', openCollectAfterSave: false, error: null })}
                                                    className={`btn btn-sm w-100 text-start p-2.5 border ${extraChargeModal.mode === 'next_month' ? 'border-primary bg-primary-subtle text-primary-emphasis fw-bold' : 'bg-white text-dark'}`}
                                                    style={{ borderRadius: 10 }}
                                                >
                                                    <div style={{ fontSize: '0.8rem' }}><i className="bi bi-calendar-plus me-1"></i>Next Month</div>
                                                    <div className="text-muted fw-normal" style={{ fontSize: '0.7rem' }}>
                                                        Auto-add on future slip
                                                    </div>
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    {extraChargeModal.mode === 'same_month' && extraChargeModal.slip.status === 'paid' && (
                                        <div className="alert alert-info py-2 px-3 small mb-3 border-0" style={{ backgroundColor: '#e0f2fe', color: '#075985' }}>
                                            <i className="bi bi-info-circle-fill me-1"></i>
                                            This voucher is currently <strong>Paid</strong>. Adding this charge will reopen it as <strong>Partial</strong> with the new extra balance (previous payment history stays intact).
                                        </div>
                                    )}

                                    {/* Next month target month/year */}
                                    {extraChargeModal.mode === 'next_month' && (
                                        <div className="row g-2 mb-3">
                                            <div className="col-7">
                                                <label className="form-label small fw-bold text-muted mb-1">Target Month</label>
                                                <select
                                                    className="form-select form-select-sm"
                                                    disabled={extraChargeModal.saving}
                                                    value={extraChargeModal.targetMonth}
                                                    onChange={e => setExtraChargeModal({ ...extraChargeModal, targetMonth: parseInt(e.target.value, 10) })}
                                                >
                                                    {MONTHS.map((mName, idx) => (
                                                        <option key={idx + 1} value={idx + 1}>{mName}</option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="col-5">
                                                <label className="form-label small fw-bold text-muted mb-1">Target Year</label>
                                                <input
                                                    type="number"
                                                    className="form-control form-control-sm"
                                                    disabled={extraChargeModal.saving}
                                                    value={extraChargeModal.targetYear}
                                                    onChange={e => setExtraChargeModal({ ...extraChargeModal, targetYear: parseInt(e.target.value, 10) || extraChargeModal.slip.year })}
                                                />
                                            </div>
                                        </div>
                                    )}

                                    {/* Fee Head Selection */}
                                    <div className="mb-3">
                                        <label className="form-label small fw-bold text-muted mb-1">Fee Head <span className="text-danger">*</span></label>
                                        <select
                                            className="form-select form-select-sm"
                                            disabled={extraChargeModal.saving}
                                            value={extraChargeModal.headId}
                                            onChange={e => {
                                                const val = e.target.value;
                                                const matched = feeHeads.find(h => h.head_id.toString() === val);
                                                setExtraChargeModal({
                                                    ...extraChargeModal,
                                                    headId: val,
                                                    amount: matched && Number(matched.default_amount) > 0 ? String(matched.default_amount) : extraChargeModal.amount,
                                                    error: null
                                                });
                                            }}
                                        >
                                            {feeHeads
                                                .filter(h => {
                                                    const ht = (h.head_type || '').toLowerCase();
                                                    const hn = (h.head_name || '').trim().toLowerCase();
                                                    return ht !== 'prev_balance' && hn !== 'tuition fee' && hn !== 'family monthly fee' && hn !== 'monthly fee';
                                                })
                                                .map(h => (
                                                    <option key={h.head_id} value={h.head_id.toString()}>
                                                        {h.head_name} {Number(h.default_amount) > 0 ? `(Default: PKR ${Number(h.default_amount).toLocaleString('en-PK')})` : ''}
                                                    </option>
                                                ))}
                                            <option value="custom">+ Custom / Other Head Name...</option>
                                        </select>
                                    </div>

                                    {extraChargeModal.headId === 'custom' && (
                                        <div className="mb-3">
                                            <label className="form-label small fw-bold text-muted mb-1">Custom Head Name <span className="text-danger">*</span></label>
                                            <input
                                                type="text"
                                                className="form-control form-control-sm"
                                                placeholder="e.g. Lab Breakage Fine, Tour Fee, Practical Fee"
                                                disabled={extraChargeModal.saving}
                                                value={extraChargeModal.customHeadName}
                                                onChange={e => setExtraChargeModal({ ...extraChargeModal, customHeadName: e.target.value })}
                                            />
                                        </div>
                                    )}

                                    {/* Target child selector on multi-child family slips */}
                                    {extraChargeModal.slip.is_family_slip && extraChargeModal.slip.family_members && extraChargeModal.slip.family_members.length > 1 && (
                                        <div className="mb-3">
                                            <label className="form-label small fw-bold text-muted mb-1">Specific Child? (Optional)</label>
                                            <select
                                                className="form-select form-select-sm"
                                                disabled={extraChargeModal.saving}
                                                value={extraChargeModal.targetStudentId}
                                                onChange={e => setExtraChargeModal({ ...extraChargeModal, targetStudentId: e.target.value })}
                                            >
                                                <option value="">Whole Family / General</option>
                                                {extraChargeModal.slip.family_members.map(m => (
                                                    <option key={m.student_id} value={m.student_id.toString()}>
                                                        {m.first_name} {m.last_name} ({m.class_name})
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    )}

                                    <div className="row g-2 mb-2">
                                        <div className="col-5">
                                            <label className="form-label small fw-bold text-muted mb-1">Amount (PKR) <span className="text-danger">*</span></label>
                                            <input
                                                type="number"
                                                min="1"
                                                className="form-control form-control-sm fw-bold"
                                                placeholder="e.g. 500"
                                                disabled={extraChargeModal.saving}
                                                value={extraChargeModal.amount}
                                                onChange={e => setExtraChargeModal({ ...extraChargeModal, amount: e.target.value })}
                                            />
                                        </div>
                                        <div className="col-7">
                                            <label className="form-label small fw-bold text-muted mb-1">Note / Reason (Optional)</label>
                                            <input
                                                type="text"
                                                className="form-control form-control-sm"
                                                placeholder="e.g. Science lab glassware"
                                                disabled={extraChargeModal.saving}
                                                value={extraChargeModal.note}
                                                onChange={e => setExtraChargeModal({ ...extraChargeModal, note: e.target.value })}
                                            />
                                        </div>
                                    </div>

                                    {extraChargeModal.mode === 'same_month' && !payModal && (
                                        <div className="form-check mt-2">
                                            <input
                                                id="openCollectAfterSaveCheck"
                                                type="checkbox"
                                                className="form-check-input"
                                                checked={extraChargeModal.openCollectAfterSave}
                                                onChange={e => setExtraChargeModal({ ...extraChargeModal, openCollectAfterSave: e.target.checked })}
                                                disabled={extraChargeModal.saving}
                                            />
                                            <label htmlFor="openCollectAfterSaveCheck" className="form-check-label small text-dark fw-semibold">
                                                Open Collect / Print Receipt right after saving
                                            </label>
                                        </div>
                                    )}
                                </div>

                                <div className="modal-footer border-0 px-4 pb-3 pt-1 d-flex justify-content-end gap-2" style={{ background: '#f8fafc', borderRadius: '0 0 16px 16px' }}>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-secondary px-3"
                                        disabled={extraChargeModal.saving}
                                        onClick={() => setExtraChargeModal(null)}
                                        style={{ borderRadius: 8 }}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm px-4 fw-bold text-white"
                                        disabled={extraChargeModal.saving}
                                        onClick={handleSaveExtraCharge}
                                        style={{ backgroundColor: '#4338ca', borderRadius: 8 }}
                                    >
                                        {extraChargeModal.saving ? (
                                            <><span className="spinner-border spinner-border-sm me-1" />Saving...</>
                                        ) : extraChargeModal.mode === 'next_month' ? (
                                            <><i className="bi bi-calendar-check me-1"></i>Schedule for Next Month</>
                                        ) : (
                                            <><i className="bi bi-check-circle me-1"></i>Add to Current Voucher</>
                                        )}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}











