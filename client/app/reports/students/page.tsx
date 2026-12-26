'use client';
import { useState, useEffect, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';

type AcademicYear = { id: number; year_name: string; is_active: boolean; status: string; start_date?: string; end_date?: string };
type Class = { class_id: number; class_name: string };
type Section = { section_id: number; section_name: string; class_id: number };
type Student = {
    student_id: number; admission_no: string; roll_no: string;
    student_name: string; gender: string; father_name: string;
    father_phone: string; status: string; category?: string;
    family_id?: string | null; class_name: string;
    section_name: string; admission_date: string;
    monthly_fee: number; family_fee?: number; family_kids_count?: number;
};
type Summary = { total: number; active: number; inactive: number; trusted?: number };

export default function StudentReportPage() {
    const [years, setYears] = useState<AcademicYear[]>([]);
    const [academicYearId, setAcademicYearId] = useState<string>('');
    const [classes, setClasses] = useState<Class[]>([]);
    const [sections, setSections] = useState<Section[]>([]);
    const [filteredSections, setFilteredSections] = useState<Section[]>([]);
    const [classId, setClassId] = useState('');
    const [sectionId, setSectionId] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
    const [searchKeyword, setSearchKeyword] = useState('');
    const [students, setStudents] = useState<Student[]>([]);
    const [summary, setSummary] = useState<Summary | null>(null);
    const [dataSource, setDataSource] = useState<'live' | 'snapshot' | ''>('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const printRef = useRef<HTMLDivElement>(null);

    const loadReport = async (overrides?: { yId?: string; cId?: string; sId?: string; st?: string }) => {
        setLoading(true); setError('');
        try {
            const yId = overrides?.yId !== undefined ? overrides.yId : academicYearId;
            const cId = overrides?.cId !== undefined ? overrides.cId : classId;
            const sId = overrides?.sId !== undefined ? overrides.sId : sectionId;
            const st = overrides?.st !== undefined ? overrides.st : statusFilter;

            const params = new URLSearchParams();
            if (yId) params.append('academic_year_id', yId);
            if (cId) params.append('class_id', cId);
            if (sId) params.append('section_id', sId);
            if (st && st !== 'all') params.append('status', st);

            const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || "https://shaheenschool.onrender.com"}/reports/students?${params}`);
            if (!res.ok) throw new Error((await res.json()).error || 'Failed');
            const data = await res.json();
            setStudents((data.students || []).map((x: Student) => ({
                ...x,
                monthly_fee: Number(x.monthly_fee || 0),
                family_fee: Number(x.family_fee ?? x.monthly_fee ?? 0),
                family_kids_count: Number(x.family_kids_count || 1),
            })));
            setSummary(data.summary);
            setDataSource(data.source || 'live');
        } catch (e: any) { setError(e.message); }
        finally { setLoading(false); }
    };

    useEffect(() => {
        fetch(`${process.env.NEXT_PUBLIC_API_URL || "https://shaheenschool.onrender.com"}/academic/years`)
            .then(r => r.json())
            .then((data: AcademicYear[]) => {
                if (Array.isArray(data) && data.length > 0) {
                    setYears(data);
                    const active = data.find(y => y.is_active || y.status === 'active') || data[0];
                    if (active) {
                        const yId = String(active.id);
                        setAcademicYearId(yId);
                        loadReport({ yId });
                    }
                }
            })
            .catch(console.error);

        fetch(`${process.env.NEXT_PUBLIC_API_URL || "https://shaheenschool.onrender.com"}/academic/classes`).then(r => r.json()).then(setClasses).catch(console.error);
        fetch(`${process.env.NEXT_PUBLIC_API_URL || "https://shaheenschool.onrender.com"}/academic/sections`).then(r => r.json()).then(setSections).catch(console.error);
    }, []);

    useEffect(() => {
        setSectionId('');
        if (classId) setFilteredSections(sections.filter(s => s.class_id === Number(classId)));
        else setFilteredSections(sections);
    }, [classId, sections]);

    const filteredStudents = useMemo(() => {
        if (!searchKeyword.trim()) return students;
        const q = searchKeyword.toLowerCase().trim();
        return students.filter(s =>
            (s.student_name || '').toLowerCase().includes(q) ||
            (s.father_name || '').toLowerCase().includes(q) ||
            (s.admission_no || '').toLowerCase().includes(q) ||
            (s.family_id || '').toLowerCase().includes(q) ||
            (s.father_phone || '').toLowerCase().includes(q) ||
            (s.class_name || '').toLowerCase().includes(q)
        );
    }, [students, searchKeyword]);

    // Deduplicated fee summary across unique families so sibling rows do not double-count consolidated family_fee
    const feeTotals = useMemo(() => {
        const seenFam = new Set<string>();
        let uniqueMonthlyBilling = 0;
        let trustedStudents = 0;
        filteredStudents.forEach(s => {
            if ((s.category || '').toLowerCase() === 'trusted') {
                trustedStudents += 1;
                return;
            }
            if (s.status !== 'active') return;
            const key = s.family_id ? `fam_${s.family_id}` : `stu_${s.student_id}`;
            if (!seenFam.has(key)) {
                seenFam.add(key);
                uniqueMonthlyBilling += Number(s.family_fee ?? s.monthly_fee ?? 0);
            }
        });
        return { uniqueUnits: seenFam.size, uniqueMonthlyBilling, trustedStudents };
    }, [filteredStudents]);

    const handleExportExcel = () => {
        if (!filteredStudents.length) return;
        const rows = filteredStudents.map((s, i) => ({
            '#': i + 1,
            'Admission#': s.admission_no,
            'Roll#': s.roll_no || '',
            'Student Name': s.student_name,
            'Gender': s.gender || '',
            'Class': s.class_name || '',
            'Section': s.section_name || '',
            'Family ID': s.family_id || '',
            'Category': s.category || 'Regular',
            'Father Name': s.father_name || '',
            'Contact': s.father_phone || '',
            'Fee Model': (s.family_kids_count || 1) > 1 ? `Family (${s.family_kids_count} kids)` : 'Single',
            'Family / Student Fee': (s.category || '').toLowerCase() === 'trusted' ? 0 : Number(s.family_fee ?? s.monthly_fee ?? 0),
            'Status': s.status,
        }));
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Students');
        XLSX.writeFile(wb, 'Student_Report.xlsx');
    };

    const handleExportCSV = () => {
        if (!filteredStudents.length) return;
        const headers = ['#', 'Admission#', 'Roll#', 'Student Name', 'Gender', 'Class', 'Section', 'Family ID', 'Category', 'Father Name', 'Contact', 'Fee Model', 'Family / Student Fee', 'Status'];
        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [
            headers.map(esc).join(','),
            ...filteredStudents.map((s, i) => [
                i + 1, s.admission_no, s.roll_no || '', s.student_name, s.gender || '',
                s.class_name || '', s.section_name || '', s.family_id || '', s.category || 'Regular',
                s.father_name || '', s.father_phone || '',
                (s.family_kids_count || 1) > 1 ? `Family (${s.family_kids_count} kids)` : 'Single',
                (s.category || '').toLowerCase() === 'trusted' ? 0 : Number(s.family_fee ?? s.monthly_fee ?? 0),
                s.status
            ].map(esc).join(','))
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'Student_Report.csv';
        a.click();
        URL.revokeObjectURL(url);
    };

    const handlePrint = () => {
        const content = printRef.current;
        if (!content) return;
        const win = window.open('', '_blank');
        if (!win) return;
        win.document.write(`
            <html><head><title>Student Report</title>
            <style>
                body { font-family: Arial, sans-serif; font-size: 12px; margin: 20px; }
                h2 { text-align: center; margin-bottom: 4px; }
                .subtitle { text-align: center; color: #666; margin-bottom: 16px; font-size: 11px; }
                table { width: 100%; border-collapse: collapse; }
                th { background: #233D4D; color: white; padding: 7px 8px; text-align: left; font-size: 11px; }
                td { padding: 6px 8px; border-bottom: 1px solid #e0e0e0; font-size: 11px; }
                tr:nth-child(even) { background: #f9f9f9; }
                .summary-box { display: flex; gap: 20px; margin-bottom: 14px; }
                .summary-item { background: #f0f4f8; padding: 8px 16px; border-radius: 6px; }
                .summary-item strong { display: block; font-size: 18px; color: #233D4D; }
                .badge-active { background: #d4edda; color: #155724; padding: 2px 8px; border-radius: 10px; }
                .badge-inactive { background: #f8d7da; color: #721c24; padding: 2px 8px; border-radius: 10px; }
                @media print { body { margin: 10px; } }
            </style></head><body>${content.innerHTML}</body></html>
        `);
        win.document.close();
        win.focus();
        setTimeout(() => { win.print(); win.close(); }, 400);
    };

    return (
        <div className="container-fluid p-2 p-sm-3 p-md-4" style={{ backgroundColor: 'var(--bg-main)', minHeight: '100vh' }}>
            {/* Custom Responsive Styles */}
            <style jsx>{`
                @media (max-width: 575.98px) {
                    .student-report-table {
                        min-width: 820px;
                    }
                    .summary-stat-box {
                        padding: 8px 10px !important;
                    }
                }
            `}</style>

            {/* Header */}
            <div className="d-flex flex-column flex-md-row align-items-start align-items-md-center justify-content-between gap-3 mb-3 mb-md-4">
                <div>
                    <h4 className="mb-1 fw-bold" style={{ color: 'var(--primary-dark)', fontSize: 'clamp(1.25rem, 3vw, 1.6rem)' }}>
                        <i className="bi bi-people-fill me-2" style={{ color: 'var(--accent-orange)' }} />
                        Student Report
                    </h4>
                    <div className="text-muted small">Class &amp; Section wise student list</div>
                </div>
                <div>
                    <span className="badge rounded-pill bg-light text-dark border px-3 py-2 shadow-sm d-inline-flex align-items-center gap-1.5" style={{ fontSize: '13px', fontWeight: 600 }}>
                        <i className="bi bi-mortarboard-fill text-primary"></i>
                        Academic Year: {years.find(y => String(y.id) === academicYearId)?.year_name || years.find(y => y.is_active)?.year_name || '—'}
                    </span>
                </div>
            </div>

            {/* Filters */}
            <div className="card border-0 shadow-sm mb-3 mb-md-4" style={{ borderRadius: 16 }}>
                <div className="card-header bg-white border-bottom py-3" style={{ borderLeft: '4px solid var(--primary-teal)', borderRadius: '16px 16px 0 0' }}>
                    <h6 className="mb-0 fw-bold"><i className="bi bi-funnel me-2 text-muted" />Filters</h6>
                </div>
                <div className="card-body">
                    <div className="row g-2 g-md-3 align-items-end">
                        <div className="col-12 col-sm-6 col-md-2">
                            <label className="form-label fw-semibold small mb-1">
                                <i className="bi bi-mortarboard-fill me-1 text-primary"></i>Academic Year
                            </label>
                            <select className="form-select form-select-sm" value={academicYearId} onChange={e => { setAcademicYearId(e.target.value); loadReport({ yId: e.target.value }); }}>
                                <option value="all">All Years</option>
                                {years.map(y => (
                                    <option key={y.id} value={y.id}>
                                        {y.year_name} {y.is_active || y.status === 'active' ? '(Active)' : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="col-6 col-sm-6 col-md-2">
                            <label className="form-label fw-semibold small mb-1">Class</label>
                            <select className="form-select form-select-sm" value={classId} onChange={e => setClassId(e.target.value)}>
                                <option value="">All Classes</option>
                                {classes.map(c => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                            </select>
                        </div>
                        <div className="col-6 col-sm-6 col-md-2">
                            <label className="form-label fw-semibold small mb-1">Section</label>
                            <select className="form-select form-select-sm" value={sectionId} onChange={e => setSectionId(e.target.value)} disabled={!classId}>
                                <option value="">All Sections</option>
                                {filteredSections.map(s => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                            </select>
                        </div>
                        <div className="col-6 col-sm-6 col-md-2">
                            <label className="form-label fw-semibold small mb-1">Status</label>
                            <select className="form-select form-select-sm" value={statusFilter} onChange={e => { const v = e.target.value as 'all' | 'active' | 'inactive'; setStatusFilter(v); loadReport({ st: v }); }}>
                                <option value="all">All Status</option>
                                <option value="active">Active Only</option>
                                <option value="inactive">Inactive Only</option>
                            </select>
                        </div>
                        <div className="col-6 col-sm-6 col-md-2">
                            <label className="form-label fw-semibold small mb-1">Quick Search</label>
                            <input type="text" className="form-control form-control-sm" placeholder="Name / Adm# / FAM..." value={searchKeyword} onChange={e => setSearchKeyword(e.target.value)} />
                        </div>
                        <div className="col-12 col-md-2 d-flex gap-1.5">
                            <button className="btn btn-sm fw-bold px-3 flex-grow-1" style={{ background: 'var(--primary-teal)', color: '#fff', height: 32, borderRadius: 10 }} onClick={() => loadReport()} disabled={loading}>
                                {loading ? <span className="spinner-border spinner-border-sm me-1" /> : <i className="bi bi-search me-1" />}
                                Generate
                            </button>
                            {filteredStudents.length > 0 && (
                                <>
                                    <button className="btn btn-outline-success btn-sm px-2" style={{ borderRadius: 10 }} title="Export Excel" onClick={handleExportExcel}>
                                        <i className="bi bi-file-earmark-excel" />
                                    </button>
                                    <button className="btn btn-outline-secondary btn-sm px-2" style={{ borderRadius: 10 }} title="Export CSV" onClick={handleExportCSV}>
                                        <i className="bi bi-filetype-csv" />
                                    </button>
                                    <button className="btn btn-outline-secondary btn-sm px-2" style={{ borderRadius: 10 }} title="Print" onClick={handlePrint}>
                                        <i className="bi bi-printer" />
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {error && <div className="alert alert-danger">{error}</div>}

            {/* Report Content */}
            {filteredStudents.length > 0 && (
                <div className="card border-0 shadow-sm" style={{ borderRadius: 16, overflow: 'hidden' }}>
                    <div className="card-body p-0">
                        <div ref={printRef}>
                            <h2 style={{ textAlign: 'center', padding: '16px 0 4px', color: '#233D4D' }}>Student Report</h2>
                            <div className="text-center text-muted small mb-3">
                                {classId ? classes.find(c => String(c.class_id) === classId)?.class_name : 'All Classes'}
                                {sectionId ? ` ${filteredSections.find(s => String(s.section_id) === sectionId)?.section_name}` : ''}
                                {dataSource === 'snapshot' ? ' · Archived Snapshot' : ' · Live Directory'}
                                {' | '} Generated: {new Date().toLocaleDateString('en-PK')}
                            </div>

                            {/* Summary */}
                            {summary && (
                                <div className="row g-2 g-md-3 px-2 px-md-4 mb-3">
                                    {[
                                        { label: 'Shown Students', val: filteredStudents.length, color: '#233D4D', bg: '#eaf0f6' },
                                        { label: 'Active', val: filteredStudents.filter(s => s.status === 'active').length, color: '#198754', bg: '#e8f5ee' },
                                        { label: 'Inactive', val: filteredStudents.filter(s => s.status !== 'active').length, color: '#dc3545', bg: '#fdecea' },
                                        { label: `Unique Billing (${feeTotals.uniqueUnits} units)`, val: `Rs. ${feeTotals.uniqueMonthlyBilling.toLocaleString()}`, color: '#0f766e', bg: '#f0fdfa' },
                                    ].map(s => (
                                        <div key={s.label} className="col-6 col-md-3">
                                            <div className="summary-stat-box" style={{ background: s.bg, padding: '10px 14px', borderRadius: 12, borderTop: `3px solid ${s.color}` }}>
                                                <div style={{ fontSize: 'clamp(1.05rem, 3vw, 1.35rem)', fontWeight: 800, color: s.color }}>{s.val}</div>
                                                <div style={{ fontSize: 11, color: '#666' }} className="text-truncate">{s.label}</div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <div className="table-responsive">
                                <table className="table table-hover mb-0 student-report-table" style={{ fontSize: 13 }}>
                                    <thead style={{ background: '#233D4D' }}>
                                        <tr>
                                            {['#', 'Admission#', 'Roll#', 'Student Name', 'Gender', 'Class', 'Section', 'Family ID', 'Father Name', 'Contact', 'Fee (Family / Share)', 'Status'].map(h => (
                                                <th key={h} style={{ background: '#233D4D', color: 'white', padding: '10px 12px', whiteSpace: 'nowrap' }}>{h}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredStudents.map((s, i) => {
                                            const isTrusted = (s.category || '').toLowerCase() === 'trusted';
                                            const isFamilyCombined = (s.family_kids_count || 1) > 1;
                                            const famFee = Number(s.family_fee ?? s.monthly_fee ?? 0);
                                            const perChildApprox = isFamilyCombined && famFee > 0 ? Math.round(famFee / (s.family_kids_count || 1)) : famFee;
                                            return (
                                                <tr key={s.student_id}>
                                                    <td className="text-center text-muted small">{i + 1}</td>
                                                    <td>{s.admission_no}</td>
                                                    <td>{s.roll_no || '-'}</td>
                                                    <td className="fw-semibold">
                                                        {s.student_name}
                                                        {isTrusted && (
                                                            <span className="badge ms-1" style={{ background: '#f0fdfa', color: '#0f766e', border: '1px solid #99f6e4', fontSize: 10 }}>
                                                                Trusted
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td>{s.gender || '-'}</td>
                                                    <td>{s.class_name}</td>
                                                    <td>{s.section_name}</td>
                                                    <td className="small text-muted">{s.family_id || '-'}</td>
                                                    <td>{s.father_name}</td>
                                                    <td>{s.father_phone || '-'}</td>
                                                    <td>
                                                        {isTrusted ? (
                                                            <span className="badge bg-light text-teal border" style={{ color: '#0f766e' }}>Fee-Free</span>
                                                        ) : isFamilyCombined ? (
                                                            <div>
                                                                <span className="fw-bold">Rs. {famFee.toLocaleString()}</span>
                                                                <div className="text-muted" style={{ fontSize: 10 }}>
                                                                    Family ({s.family_kids_count} kids · ~Rs. {perChildApprox.toLocaleString()}/kid)
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <span>Rs. {famFee.toLocaleString()}</span>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <span className={`badge ${s.status === 'active' ? 'bg-success' : 'bg-danger'}`}>
                                                            {s.status}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {!loading && filteredStudents.length === 0 && (
                <div className="card border-0 shadow-sm">
                    <div className="card-body text-center py-5 text-muted">
                        <i className="bi bi-people fs-1 d-block mb-2" />
                        {summary === null ? 'Select filters and click "Generate"' : 'No student records matched the selected Academic Year / filter.'}
                    </div>
                </div>
            )}
        </div>
    );
}
