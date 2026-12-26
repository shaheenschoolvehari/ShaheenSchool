'use client';
import { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

type AcademicYear = { id: number; year_name: string; is_active: boolean; status: string; start_date?: string; end_date?: string };
type ClassItem = { class_id: number; class_name: string };
type SectionItem = { section_id: number; section_name: string; class_id: number };
type AvailableMonth = { value: string; label: string; months: number[] };

type CoveredStudent = {
    student_id: number;
    admission_no: string;
    roll_no?: string;
    student_name: string;
    class_name: string;
    section_name: string;
    monthly_fee: number;
};

type DefaulterFamily = {
    slip_id: number;
    family_id: string | number;
    family_name: string;
    father_name: string;
    father_phone: string;
    lead_student_name: string;
    lead_admission_no: string;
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
    status: 'unpaid' | 'partial';
};

type DefaulterStudent = {
    row_key: string;
    slip_id: number;
    student_id: number;
    admission_no: string;
    roll_no?: string;
    student_name: string;
    father_name: string;
    father_phone: string;
    family_id: string | number;
    class_name: string;
    section_name: string;
    children_count: number;
    student_fee_share: number;
    pending_months: string[];
    balance_due: number;
    total_billed_latest: number;
    paid_latest: number;
    status: 'unpaid' | 'partial';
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
    const [defaulterType, setDefaulterType] = useState<'all' | 'unpaid' | 'partial'>('all');
    const [minBalance, setMinBalance] = useState<string>('');
    const [sortBy, setSortBy] = useState<'balance_desc' | 'class_asc' | 'name_asc'>('balance_desc');
    const [viewMode, setViewMode] = useState<'family' | 'student'>('family');
    const [searchKeyword, setSearchKeyword] = useState<string>('');
    const [remarksColLabel, setRemarksColLabel] = useState<string>('Remarks / Action Notes');

    const [defaulters, setDefaulters] = useState<DefaulterFamily[]>([]);
    const [studentDefaulters, setStudentDefaulters] = useState<DefaulterStudent[]>([]);
    const [summary, setSummary] = useState<DefaulterSummary | null>(null);
    const [schoolInfo, setSchoolInfo] = useState<{ school_name?: string; school_address?: string; phone?: string }>({});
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
        fetch(`${API}/system/settings`).then(r => r.json()).then(d => { if (d && typeof d === 'object') setSchoolInfo(d); }).catch(() => {});
    }, []);

    useEffect(() => {
        if (!academicYearId) return;
        setLoadingMonths(true);
        const selYear = years.find(y => String(y.id) === academicYearId);
        const yParam = selYear?.start_date ? new Date(selYear.start_date).getFullYear().toString() : year;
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
                    const fM = list[0].months[0] || 1;
                    const lItem = list[list.length - 1];
                    const lM = lItem.months[lItem.months.length - 1] || 12;
                    const yStr = yParam || year;
                    const endDays = new Date(parseInt(yStr, 10), lM, 0).getDate();
                    setFromDate(`${yStr}-${String(fM).padStart(2, '0')}-01`);
                    setToDate(`${yStr}-${String(lM).padStart(2, '0')}-${String(endDays).padStart(2, '0')}`);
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
            } else if (periodMode === 'single' || periodMode === 'month_range') {
                if (selectedMonthParam) params.append('month', selectedMonthParam);
                if (year) params.append('year', year);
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
        if (academicYearId && (periodMode === 'all' || (periodMode === 'single' && month && year))) {
            loadReport();
        }
    }, [academicYearId, month]);

    const activeYearName = years.find(y => String(y.id) === academicYearId)?.year_name || 'All Years';
    const classLabel = classId ? classes.find(c => String(c.class_id) === classId)?.class_name || '' : 'All Classes';
    const secLabel = sectionId ? filteredSections.find(s => String(s.section_id) === sectionId)?.section_name || '' : '';

    const periodTitle = useMemo(() => {
        if (periodMode === 'all') return `All Active Pending Dues (${activeYearName})`;
        if (periodMode === 'date_range') return `${fromDate || '...'} to ${toDate || '...'}`;
        if (periodMode === 'month_range') {
            const fLbl = availableMonths.find(m => m.value === rangeFromMonth)?.label || rangeFromMonth;
            const tLbl = availableMonths.find(m => m.value === rangeToMonth)?.label || rangeToMonth;
            return `${fLbl} – ${tLbl} ${year}`;
        }
        const mLbl = availableMonths.find(m => m.value === month)?.label || month;
        return `${mLbl} ${year}`;
    }, [periodMode, activeYearName, fromDate, toDate, rangeFromMonth, rangeToMonth, month, year, availableMonths]);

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

        if (sortBy === 'balance_desc') list.sort((a, b) => b.balance_due - a.balance_due);
        else if (sortBy === 'class_asc') list.sort((a, b) => (a.class_name || '').localeCompare(b.class_name || '') || (a.father_name || '').localeCompare(b.father_name || ''));
        else list.sort((a, b) => (a.father_name || a.lead_student_name || '').localeCompare(b.father_name || b.lead_student_name || ''));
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

        if (sortBy === 'balance_desc') list.sort((a, b) => b.balance_due - a.balance_due || (a.student_name || '').localeCompare(b.student_name || ''));
        else if (sortBy === 'class_asc') list.sort((a, b) => (a.class_name || '').localeCompare(b.class_name || '') || (a.student_name || '').localeCompare(b.student_name || ''));
        else list.sort((a, b) => (a.student_name || '').localeCompare(b.student_name || ''));
        return list;
    }, [studentDefaulters, searchKeyword, sortBy]);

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

        const tableRows = viewMode === 'family'
            ? filteredDefaulters.map((d, idx) => `
                <tr>
                    <td style="text-align:center;">${idx + 1}</td>
                    <td style="white-space:nowrap;font-weight:700;">${d.family_id}</td>
                    <td>
                        <strong>${d.father_name || d.family_name || '—'}</strong>
                        <div style="font-size:9.5px;color:#475569;margin-top:2px;">
                            ${d.covered_students.map(m => `${m.student_name} (${m.class_name})`).join(', ')}
                        </div>
                    </td>
                    <td style="white-space:nowrap;">${d.father_phone || '—'}</td>
                    <td>${d.pending_months.join(', ') || '—'}</td>
                    <td style="text-align:right;">${Number(d.tuition_due).toLocaleString()}</td>
                    <td style="text-align:right;">${Number(d.prev_balance_due).toLocaleString()}</td>
                    <td style="text-align:right;">${Number(d.paid_latest).toLocaleString()}</td>
                    <td style="text-align:right;font-weight:800;color:#b91c1c;">${Number(d.balance_due).toLocaleString()}</td>
                    <td style="text-align:center;text-transform:uppercase;font-size:9.5px;font-weight:700;">${d.status}</td>
                    <td style="min-width:170px;height:28px;">&nbsp;</td>
                </tr>
            `).join('')
            : filteredStudents.map((r, idx) => `
                <tr>
                    <td style="text-align:center;">${idx + 1}</td>
                    <td style="white-space:nowrap;">${r.admission_no || '—'}</td>
                    <td><strong>${r.student_name}</strong><div style="font-size:9.5px;color:#475569;">Fam: ${r.family_id}</div></td>
                    <td>${r.father_name || '—'}</td>
                    <td style="white-space:nowrap;">${r.father_phone || '—'}</td>
                    <td>${r.class_name} (${r.section_name})</td>
                    <td>${r.pending_months.join(', ') || '—'}</td>
                    <td style="text-align:right;">${Number(r.student_fee_share).toLocaleString()}</td>
                    <td style="text-align:right;font-weight:800;color:#b91c1c;">${Number(r.balance_due).toLocaleString()}</td>
                    <td style="text-align:center;text-transform:uppercase;font-size:9.5px;font-weight:700;">${r.status}</td>
                    <td style="min-width:170px;height:28px;">&nbsp;</td>
                </tr>
            `).join('');

        const headers = viewMode === 'family'
            ? ['#', 'Family ID', 'Father & Defaulter Children', 'Contact', 'Pending Months', 'Tuition Due', 'Prev. Arrears', 'Paid', 'Balance Due', 'Status', remarkHeader]
            : ['#', 'Adm#', 'Student / Family', 'Father Name', 'Contact', 'Class / Sec', 'Pending Months', 'Fee Share', 'Family Bal Due', 'Status', remarkHeader];

        const totDue = viewMode === 'family'
            ? filteredDefaulters.reduce((s, d) => s + d.balance_due, 0)
            : dedupStudentBalanceTotal.totalDue;

        win.document.write(`
            <html>
            <head>
                <title>Fee Defaulters Report - ${periodTitle}</title>
                <style>
                    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5px; color: #0f172a; margin: 14px; }
                    .hdr { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #233D4D; padding-bottom: 8px; margin-bottom: 10px; }
                    .hdr h2 { margin: 0; color: #233D4D; font-size: 17px; }
                    .meta { font-size: 10.5px; color: #475569; margin-top: 2px; }
                    .kpis { display: flex; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
                    .kpi { border: 1px solid #cbd5e1; border-left: 3px solid #233D4D; background: #f8fafc; padding: 6px 10px; border-radius: 6px; min-width: 130px; }
                    .kpi small { display: block; font-size: 9px; color: #64748b; text-transform: uppercase; font-weight: 700; }
                    .kpi strong { font-size: 13px; color: #0f172a; }
                    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
                    th, td { border: 1px solid #94a3b8; padding: 5px 7px; vertical-align: middle; }
                    th { background: #233D4D; color: #ffffff; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.03em; text-align: left; }
                    tr:nth-child(even) td { background: #f8fafc; }
                    tfoot td { background: #e2e8f0 !important; font-weight: 800; font-size: 11px; }
                    @media print {
                        @page { size: A4 landscape; margin: 8mm; }
                        body { -webkit-print-color-adjust: exact; margin: 0; }
                        tr { page-break-inside: avoid; }
                    }
                </style>
            </head>
            <body>
                <div class="hdr">
                    <div>
                        <h2>${sName} — Fee Defaulters Register (${viewMode === 'family' ? 'Family-wise' : 'Student-wise'})</h2>
                        <div class="meta">${sSub ? sSub + ' | ' : ''}Period: <strong>${periodTitle}</strong> | Class: <strong>${classLabel}${secLabel ? ' (' + secLabel + ')' : ''}</strong> | Filter: <strong>${defaulterType.toUpperCase()}</strong></div>
                    </div>
                    <div style="text-align:right;font-size:10px;color:#475569;">
                        Printed: ${new Date().toLocaleDateString('en-PK')} ${new Date().toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                </div>
                <div class="kpis">
                    <div class="kpi"><small>Defaulter Families</small><strong>${filteredDefaulters.length}</strong></div>
                    <div class="kpi"><small>Affected Students</small><strong>${filteredStudents.length}</strong></div>
                    <div class="kpi" style="border-left-color:#dc2626;"><small>Total Balance Due</small><strong style="color:#b91c1c;">${fmtPKR(totDue)}</strong></div>
                    ${summary ? `
                        <div class="kpi"><small>Tuition Pending</small><strong>${fmtPKR(summary.total_tuition_due)}</strong></div>
                        <div class="kpi"><small>Prev. Arrears Pending</small><strong>${fmtPKR(summary.total_prev_balance_due)}</strong></div>
                        <div class="kpi"><small>Extra Pending</small><strong>${fmtPKR(summary.total_extra_due)}</strong></div>
                    ` : ''}
                </div>
                <table>
                    <thead>
                        <tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr>
                    </thead>
                    <tbody>
                        ${tableRows || `<tr><td colspan="${headers.length}" style="text-align:center;padding:18px;">No defaulters found.</td></tr>`}
                    </tbody>
                    <tfoot>
                        <tr>
                            <td colspan="${viewMode === 'family' ? 8 : 8}" style="text-align:right;">TOTAL RECEIVABLE DUE (${viewMode === 'family' ? `${filteredDefaulters.length} families` : `${dedupStudentBalanceTotal.uniqueSlips} unique vouchers`}):</td>
                            <td style="text-align:right;color:#b91c1c;">${fmtPKR(totDue)}</td>
                            <td></td>
                            <td></td>
                        </tr>
                    </tfoot>
                </table>
            </body>
            </html>
        `);
        win.document.close();
        win.focus();
        setTimeout(() => { win.print(); }, 350);
    };

    const buildExportRows = (): Record<string, string | number>[] => {
        const remarkHeader = remarksColLabel.trim() || 'Remarks / Action Notes';
        if (viewMode === 'student') {
            return filteredStudents.map((r, i) => ({
                '#': i + 1,
                'Adm#': r.admission_no || '',
                'Student Name': r.student_name,
                'Father Name': r.father_name || '',
                'Contact': r.father_phone || '',
                'Family ID': String(r.family_id || ''),
                'Class': r.class_name,
                'Section': r.section_name,
                'Pending Months': r.pending_months.join(', '),
                'Student Fee Share': r.student_fee_share,
                'Family Balance Due': r.balance_due,
                'Status': r.status.toUpperCase(),
                [remarkHeader]: '',
            }));
        }
        return filteredDefaulters.map((d, i) => ({
            '#': i + 1,
            'Family ID': String(d.family_id),
            'Father Name': d.father_name || '',
            'Contact': d.father_phone || '',
            'Covered Students': d.covered_students.map(m => `${m.student_name} (${m.class_name})`).join(', '),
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
        }));
    };

    const handleExportExcel = () => {
        const rows = buildExportRows();
        if (!rows.length) return;
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Defaulters');
        XLSX.writeFile(wb, `Defaulters_Report_${viewMode}_${periodMode}.xlsx`);
    };

    const handleExportCSV = () => {
        const rows = buildExportRows();
        if (!rows.length) return;
        const headers = Object.keys(rows[0]);
        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [headers.map(esc).join(','), ...rows.map(r => headers.map(h => esc(r[h])).join(','))].join('\n');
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
                                        {availableMonths.length > 0 ? availableMonths.map(m => <option key={m.value} value={m.value}>{m.label}</option>) : <option value="">No Slips</option>}
                                    </select>
                                </div>
                            )}

                            {periodMode === 'month_range' && (
                                <>
                                    <div className="col-6 col-md-2">
                                        <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>From Month</label>
                                        <select className="form-select form-select-sm fw-semibold" value={rangeFromMonth} onChange={e => setRangeFromMonth(e.target.value)} style={{ borderRadius: 10 }}>
                                            {availableMonths.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                                        </select>
                                    </div>
                                    <div className="col-6 col-md-2">
                                        <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, textTransform: 'uppercase' }}>To Month</label>
                                        <select className="form-select form-select-sm fw-semibold" value={rangeToMonth} onChange={e => setRangeToMonth(e.target.value)} style={{ borderRadius: 10 }}>
                                            {availableMonths.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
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
                                <select className="form-select form-select-sm" value={defaulterType} onChange={e => setDefaulterType(e.target.value as 'all' | 'unpaid' | 'partial')} style={{ borderRadius: 10 }}>
                                    <option value="all">Unpaid + Partial</option>
                                    <option value="unpaid">Unpaid Only</option>
                                    <option value="partial">Partial Only</option>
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
                                Defaulters List — {periodTitle}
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
                            <select className="form-select form-select-sm" style={{ width: 155, borderRadius: 9, fontSize: 11.5 }} value={sortBy} onChange={e => setSortBy(e.target.value as 'balance_desc' | 'class_asc' | 'name_asc')}>
                                <option value="balance_desc">Sort: Highest Due</option>
                                <option value="class_asc">Sort: Class Wise</option>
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
                                        <th style={{ background: '#334155', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', minWidth: 170 }}>{remarksColLabel || 'Remarks / Action Notes'}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredDefaulters.map((d, idx) => (
                                        <tr key={d.slip_id} style={{ background: idx % 2 === 0 ? '#fff' : '#f8fafc' }}>
                                            <td style={{ padding: '9px 12px', color: '#94a3b8', fontSize: 11 }}>{idx + 1}</td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>
                                                <div style={{ fontWeight: 700, color: '#0f172a' }}>{d.family_id}</div>
                                                <div style={{ fontSize: 10, color: '#64748b' }}>Slip #{d.slip_id} · {d.children_count} {d.children_count > 1 ? 'kids' : 'kid'}</div>
                                            </td>
                                            <td style={{ padding: '9px 12px', minWidth: 230 }}>
                                                <div style={{ fontWeight: 700, color: '#1e293b' }}>{d.father_name || d.family_name}</div>
                                                <div className="d-flex flex-wrap gap-1 mt-1">
                                                    {d.covered_students.map(m => (
                                                        <span key={m.student_id} style={{ fontSize: 10, background: '#f1f5f9', color: '#334155', padding: '1px 6px', borderRadius: 6, border: '1px solid #e2e8f0' }}>
                                                            {m.student_name} <span style={{ color: '#64748b' }}>({m.class_name})</span>
                                                        </span>
                                                    ))}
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
                                            <td style={{ padding: '9px 12px', textAlign: 'right', color: BRAND.red, fontWeight: 800, fontSize: 13 }}>{fmtPKR(d.balance_due)}</td>
                                            <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                                                <span style={{
                                                    background: d.status === 'partial' ? '#ffedd5' : '#fee2e2',
                                                    color: d.status === 'partial' ? '#c2410c' : '#b91c1c',
                                                    border: `1px solid ${d.status === 'partial' ? '#fed7aa' : '#fca5a5'}`,
                                                    padding: '3px 9px', borderRadius: 12, fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase'
                                                }}>
                                                    {d.status}
                                                </span>
                                            </td>
                                            <td style={{ padding: '9px 12px', borderLeft: '1px dashed #cbd5e1', background: '#fff' }} />
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr style={{ background: '#eef2f7' }}>
                                        <td colSpan={5} style={{ padding: '11px 12px', fontWeight: 800 }}>TOTAL ({filteredDefaulters.length} Defaulter Families)</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800 }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.tuition_due, 0))}</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, color: BRAND.amber }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.prev_balance_due, 0))}</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, color: '#0369a1' }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.extra_due, 0))}</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, color: BRAND.green }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.paid_latest, 0))}</td>
                                        <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, color: BRAND.red }}>{fmtPKR(filteredDefaulters.reduce((s, d) => s + d.balance_due, 0))}</td>
                                        <td colSpan={2} />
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
                                        <th style={{ background: '#334155', color: '#fff', padding: '10px 12px', fontSize: 11, textTransform: 'uppercase', minWidth: 170 }}>{remarksColLabel || 'Remarks / Action Notes'}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredStudents.map((r, idx) => (
                                        <tr key={r.row_key} style={{ background: idx % 2 === 0 ? '#fff' : '#f8fafc' }}>
                                            <td style={{ padding: '9px 12px', color: '#94a3b8', fontSize: 11 }}>{idx + 1}</td>
                                            <td style={{ padding: '9px 12px', fontWeight: 600 }}>{r.admission_no || '—'}</td>
                                            <td style={{ padding: '9px 12px', fontWeight: 700, color: '#1e293b' }}>
                                                {r.student_name}
                                                {r.children_count > 1 && <span className="ms-1 badge bg-light text-dark border" style={{ fontSize: 9.5 }}>{r.children_count} kids</span>}
                                            </td>
                                            <td style={{ padding: '9px 12px', color: '#475569' }}>{r.father_name || '—'}</td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap', fontWeight: 600 }}>{r.father_phone || '—'}</td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap', fontSize: 11.5 }}>{r.family_id}</td>
                                            <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>{r.class_name} ({r.section_name})</td>
                                            <td style={{ padding: '9px 12px' }}>
                                                {r.pending_months.map(pm => (
                                                    <span key={pm} className="badge me-1" style={{ background: '#fee2e2', color: '#991b1b', fontSize: 10 }}>{pm}</span>
                                                ))}
                                            </td>
                                            <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 600 }}>{fmtPKR(r.student_fee_share)}</td>
                                            <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: BRAND.red }}>{fmtPKR(r.balance_due)}</td>
                                            <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                                                <span style={{
                                                    background: r.status === 'partial' ? '#ffedd5' : '#fee2e2',
                                                    color: r.status === 'partial' ? '#c2410c' : '#b91c1c',
                                                    border: `1px solid ${r.status === 'partial' ? '#fed7aa' : '#fca5a5'}`,
                                                    padding: '3px 9px', borderRadius: 12, fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase'
                                                }}>
                                                    {r.status}
                                                </span>
                                            </td>
                                            <td style={{ padding: '9px 12px', borderLeft: '1px dashed #cbd5e1', background: '#fff' }} />
                                        </tr>
                                    ))}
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
                                        <td colSpan={2} />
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
