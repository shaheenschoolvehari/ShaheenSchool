'use client';
import { useState, useEffect, useRef } from 'react';

type AcademicYear = { id: number; year_name: string; is_active: boolean; status: string; start_date?: string; end_date?: string };

type ScheduledAdjustment = {
    adjustment_id: number;
    head_name: string;
    amount: number;
    target_month?: number | null;
    target_year?: number | null;
    reason?: string | null;
};

type MonthlySlipRef = {
    slip_id: number;
    month: number;
    year: number;
    total_amount: number;
    paid_amount: number;
    status: string;
    generation_source?: string | null;
};

type AdmissionFee = {
    ledger_id: number;
    student_id: number;
    family_id?: string | null;
    admission_no: string;
    student_name: string;
    father_name?: string;
    contact_no?: string;
    class_name: string;
    section_name: string;
    total_amount: number;
    paid_amount: number;
    remaining_amount: number;
    discount_amount: number;
    status: string;
    annual_total?: number;
    annual_paid?: number;
    annual_discount?: number;
    annual_remaining?: number;
    annual_status?: string;
    annual_billed_slip_id?: number | null;
    annual_slip_month?: number | null;
    annual_slip_year?: number | null;
    combined_billed?: number;
    combined_collected?: number;
    combined_discount?: number;
    combined_remaining?: number;
    combined_status?: string;
    pending_adjustments?: ScheduledAdjustment[];
    scheduled_next_total?: number;
    latest_monthly_slip?: MonthlySlipRef | null;
    admission_date: string;
    admission_date_pkt?: string;
};

type MonthlyStat = {
    month: string;
    admissions: number;
    adm_billed?: number;
    adm_collected?: number;
    adm_pending?: number;
    annual_billed?: number;
    annual_collected?: number;
    annual_pending?: number;
    total_amount: number;
    paid_amount: number;
    discount_amount: number;
    remaining_amount: number;
};

type Summary = {
    total_admissions: number;
    adm_billed?: number;
    adm_collected?: number;
    adm_discount?: number;
    adm_pending?: number;
    annual_billed?: number;
    annual_collected?: number;
    annual_discount?: number;
    annual_pending?: number;
    annual_transferred?: number;
    scheduled_next_total?: number;
    total_billed: number;
    total_collected: number;
    total_discount: number;
    total_pending: number;
};

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatPktDate(raw?: string | null): string {
    if (!raw) return '—';
    const trimmed = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const [y, m, d] = trimmed.split('-');
        return `${d}/${m}/${y}`;
    }
    const dt = new Date(trimmed);
    if (isNaN(dt.getTime())) return trimmed;
    return dt.toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: '2-digit', year: 'numeric' });
}

export default function AdmissionFeeReportPage() {
    const [years, setYears] = useState<AcademicYear[]>([]);
    const [academicYearId, setAcademicYearId] = useState<string>('');
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [status, setStatus] = useState('');
    const [search, setSearch] = useState('');
    const [fees, setFees] = useState<AdmissionFee[]>([]);
    const [monthlyStats, setMonthlyStats] = useState<MonthlyStat[]>([]);
    const [summary, setSummary] = useState<Summary>({
        total_admissions: 0,
        total_billed: 0,
        total_collected: 0,
        total_discount: 0,
        total_pending: 0
    });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const printRef = useRef<HTMLDivElement>(null);

    const loadReport = async (overrides?: { yearId?: string; fDate?: string; tDate?: string; st?: string }) => {
        setLoading(true);
        setError('');
        try {
            const yId = overrides?.yearId !== undefined ? overrides.yearId : academicYearId;
            const fD = overrides?.fDate !== undefined ? overrides.fDate : fromDate;
            const tD = overrides?.tDate !== undefined ? overrides.tDate : toDate;
            const st = overrides?.st !== undefined ? overrides.st : status;

            const params = new URLSearchParams();
            if (yId) params.append('academic_year_id', yId);
            if (fD) params.append('from_date', fD);
            if (tD) params.append('to_date', tD);
            if (st) params.append('status', st);

            const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || "https://shaheenschool.onrender.com"}/reports/admission-fee?${params}`);
            if (!res.ok) throw new Error((await res.json()).error || 'Failed to fetch report');

            const data = await res.json();
            setFees(data.admission_fees || []);
            setMonthlyStats(data.monthlyStats || []);
            setSummary(data.summary || { total_admissions: 0, total_billed: 0, total_collected: 0, total_discount: 0, total_pending: 0 });
        } catch (e: any) {
            setError(e.message);
        } finally {
            setLoading(false);
        }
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
                        let fD = '';
                        let tD = '';
                        setAcademicYearId(yId);
                        if (active.start_date && active.end_date) {
                            fD = active.start_date.slice(0, 10);
                            tD = active.end_date.slice(0, 10);
                            setFromDate(fD);
                            setToDate(tD);
                        }
                        loadReport({ yearId: yId, fDate: fD, tDate: tD });
                    }
                }
            })
            .catch(console.error);
    }, []);

    const handleYearChange = (id: string) => {
        setAcademicYearId(id);
        const sel = years.find(y => String(y.id) === id);
        let fD = '';
        let tD = '';
        if (sel && sel.start_date && sel.end_date) {
            fD = sel.start_date.slice(0, 10);
            tD = sel.end_date.slice(0, 10);
            setFromDate(fD);
            setToDate(tD);
        } else {
            setFromDate('');
            setToDate('');
        }
        loadReport({ yearId: id, fDate: fD, tDate: tD });
    };

    const statusMeta = (raw: string) => {
        const st = (raw || '').trim().toLowerCase();
        if (st === 'paid') return { cls: 'bg-success', label: 'Paid' };
        if (st === 'partial') return { cls: 'bg-warning text-dark', label: 'Partial' };
        return { cls: 'bg-danger', label: raw ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase() : 'Unpaid' };
    };

    const filteredFees = fees.filter(f => {
        if (!search.trim()) return true;
        const q = search.trim().toLowerCase();
        return (
            (f.student_name || '').toLowerCase().includes(q) ||
            (f.admission_no || '').toLowerCase().includes(q) ||
            (f.father_name || '').toLowerCase().includes(q) ||
            (f.contact_no || '').toLowerCase().includes(q) ||
            (f.class_name || '').toLowerCase().includes(q) ||
            (f.section_name || '').toLowerCase().includes(q)
        );
    });

    const handlePrint = () => {
        const content = printRef.current;
        if (!content) return;
        const win = window.open('', '_blank');
        if (!win) return;
        const printedAtPkt = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        win.document.write(`
            <html>
            <head>
                <title>Admission & Annual Fee Report</title>
                <style>
                    body { font-family: Arial, sans-serif; font-size: 12px; margin: 20px; }
                    h2, h3, h4 { text-align: center; margin-bottom: 4px; }
                    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; page-break-inside: avoid; }
                    th { background: #233D4D; color: white; padding: 7px 8px; text-align: left; font-size: 11px; }
                    td { padding: 6px 8px; border-bottom: 1px solid #e0e0e0; font-size: 11px; }
                    tr:nth-child(even) { background: #f9f9f9; }
                    .summary-grid { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 20px; }
                    .summary-box { border: 1px solid #ccc; padding: 8px; flex: 1; min-width: 120px; text-align: center; font-weight: bold; }
                    .d-print-none { display: none !important; }
                    @media print { body { margin: 10px; } }
                </style>
            </head>
            <body>
                <div style="text-align:right;font-size:10px;color:#666;margin-bottom:4px;">Printed (PKT): ${printedAtPkt}</div>
                ${content.innerHTML}
            </body>
            </html>
        `);
        win.document.close();
        win.focus();
        setTimeout(() => { win.print(); win.close(); }, 400);
    };

    return (
        <div className="container-fluid p-2 p-sm-3 p-md-4" style={{ backgroundColor: 'var(--bg-main)', minHeight: '100vh' }}>
            <style jsx>{`
                @media (max-width: 575.98px) {
                    .admission-table {
                        min-width: 760px;
                    }
                    .summary-box {
                        padding: 8px 10px !important;
                    }
                }
            `}</style>

            <div className="d-flex flex-column flex-md-row align-items-start align-items-md-center justify-content-between gap-3 mb-3 mb-md-4">
                <div>
                    <h4 className="mb-1 fw-bold" style={{ color: 'var(--primary-dark)', fontSize: 'clamp(1.25rem, 3vw, 1.6rem)' }}>
                        <i className="bi bi-person-lines-fill me-2" style={{ color: 'var(--accent-orange)' }} />
                        Admission &amp; Annual Fee Report
                    </h4>
                    <div className="text-muted small">Admission fees, annual funds, next-month queued fees &amp; monthly voucher linkage (PKT)</div>
                </div>
                <div>
                    <span className="badge rounded-pill bg-light text-dark border px-3 py-2 shadow-sm d-inline-flex align-items-center gap-1.5" style={{ fontSize: '13px', fontWeight: 600 }}>
                        <i className="bi bi-mortarboard-fill text-primary"></i>
                        Academic Year: {years.find(y => String(y.id) === academicYearId)?.year_name || years.find(y => y.is_active)?.year_name || '—'}
                    </span>
                </div>
            </div>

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
                            <select className="form-select form-select-sm" value={academicYearId} onChange={e => handleYearChange(e.target.value)}>
                                {years.map(y => (
                                    <option key={y.id} value={y.id}>
                                        {y.year_name} {y.is_active || y.status === 'active' ? '(Active)' : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="col-6 col-sm-6 col-md-2">
                            <label className="form-label fw-semibold small mb-1">From Date</label>
                            <input type="date" className="form-control form-control-sm" value={fromDate} onChange={e => setFromDate(e.target.value)} />
                        </div>
                        <div className="col-6 col-sm-6 col-md-2">
                            <label className="form-label fw-semibold small mb-1">To Date</label>
                            <input type="date" className="form-control form-control-sm" value={toDate} onChange={e => setToDate(e.target.value)} />
                        </div>
                        <div className="col-6 col-sm-6 col-md-2">
                            <label className="form-label fw-semibold small mb-1">Status</label>
                            <select className="form-select form-select-sm" value={status} onChange={e => setStatus(e.target.value)}>
                                <option value="">All Status</option>
                                <option value="Paid">Paid</option>
                                <option value="Unpaid">Unpaid</option>
                                <option value="Partial">Partial</option>
                            </select>
                        </div>
                        <div className="col-6 col-sm-6 col-md-2">
                            <label className="form-label fw-semibold small mb-1">Quick Search</label>
                            <input type="text" className="form-control form-control-sm" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name / Adm# / Class..." />
                        </div>
                        <div className="col-12 col-md-2 d-flex gap-2">
                            <button className="btn btn-sm fw-bold px-3 flex-grow-1" style={{ background: 'var(--primary-teal)', color: '#fff', height: 34, borderRadius: 10 }} onClick={() => loadReport()} disabled={loading}>
                                {loading ? <span className="spinner-border spinner-border-sm me-2" /> : <i className="bi bi-search me-1" />}
                                Generate
                            </button>
                            <button className="btn btn-sm btn-outline-secondary" style={{ borderRadius: 10 }} onClick={handlePrint} disabled={!filteredFees.length}>
                                <i className="bi bi-printer" />
                            </button>
                        </div>
                    </div>
                    {error && <div className="alert alert-danger mt-3 mb-0 py-2 small">{error}</div>}
                </div>
            </div>

            <div className="card border-0 shadow-sm" style={{ borderRadius: 16, overflow: 'hidden' }}>
                <div className="card-body p-0">
                    {filteredFees.length === 0 ? (
                        <div className="text-center p-5 text-muted">
                            <i className="bi bi-inbox fs-1 d-block mb-3 opacity-50" />
                            No report generated or no matching records found.
                        </div>
                    ) : (
                        <div className="p-3 p-md-4" ref={printRef}>
                            <div className="d-none d-print-block">
                                <h2>Admission &amp; Annual Fee Report</h2>
                                <h4>From: {fromDate || 'Start'} To: {toDate || 'End'}</h4>
                            </div>

                            <div className="row g-2 g-md-3 mb-3 mb-md-4 summary-grid">
                                <div className="col-6 col-sm-4 col-md summary-box">
                                    <div className="small text-muted mb-1 d-print-none text-truncate" style={{ fontSize: '0.72rem' }}>Total Admissions</div>
                                    <div className="d-none d-print-block">Total Admissions</div>
                                    <div className="fs-5 fw-bold text-primary">{summary.total_admissions}</div>
                                </div>
                                <div className="col-6 col-sm-4 col-md summary-box">
                                    <div className="small text-muted mb-1 d-print-none text-truncate" style={{ fontSize: '0.72rem' }}>Billed Revenue</div>
                                    <div className="d-none d-print-block">Billed Revenue</div>
                                    <div className="fs-5 fw-bold text-dark">Rs {Number(summary.total_billed || 0).toLocaleString()}</div>
                                    <div className="text-muted d-print-none" style={{ fontSize: '0.68rem' }}>
                                        Adm: {(summary.adm_billed || 0).toLocaleString()} · Ann: {(summary.annual_billed || 0).toLocaleString()}
                                    </div>
                                </div>
                                <div className="col-6 col-sm-4 col-md summary-box">
                                    <div className="small text-muted mb-1 d-print-none text-truncate" style={{ fontSize: '0.72rem' }}>Collected</div>
                                    <div className="d-none d-print-block">Collected</div>
                                    <div className="fs-5 fw-bold text-success">Rs {Number(summary.total_collected || 0).toLocaleString()}</div>
                                    <div className="text-muted d-print-none" style={{ fontSize: '0.68rem' }}>
                                        Adm: {(summary.adm_collected || 0).toLocaleString()} · Ann: {(summary.annual_collected || 0).toLocaleString()}
                                    </div>
                                </div>
                                <div className="col-6 col-sm-4 col-md summary-box">
                                    <div className="small text-muted mb-1 d-print-none text-truncate" style={{ fontSize: '0.72rem' }}>Next-Month Queued</div>
                                    <div className="d-none d-print-block">Next-Mo Queued</div>
                                    <div className="fs-5 fw-bold" style={{ color: '#4338ca' }}>Rs {Number(summary.scheduled_next_total || 0).toLocaleString()}</div>
                                    <div className="text-muted d-print-none" style={{ fontSize: '0.68rem' }}>
                                        Disc: Rs {Number(summary.total_discount || 0).toLocaleString()}
                                    </div>
                                </div>
                                <div className="col-12 col-sm-4 col-md summary-box">
                                    <div className="small text-muted mb-1 d-print-none text-truncate" style={{ fontSize: '0.72rem' }}>Outstanding Dues</div>
                                    <div className="d-none d-print-block">Outstanding</div>
                                    <div className="fs-5 fw-bold text-danger">Rs {Number(summary.total_pending || 0).toLocaleString()}</div>
                                </div>
                            </div>

                            <h6 className="fw-bold mb-3 border-bottom pb-2" style={{ color: 'var(--primary-dark)' }}>Monthly Breakdown</h6>
                            <div className="table-responsive mb-4">
                                <table className="table table-bordered table-sm align-middle admission-table">
                                    <thead className="table-light">
                                        <tr>
                                            <th>Month (YYYY-MM)</th>
                                            <th className="text-center">Admissions</th>
                                            <th className="text-end">Admission Fee</th>
                                            <th className="text-end">Annual Fee</th>
                                            <th className="text-end">Total Billed</th>
                                            <th className="text-end">Collected</th>
                                            <th className="text-end">Discount</th>
                                            <th className="text-end">Outstanding</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {monthlyStats.map(stat => (
                                            <tr key={stat.month}>
                                                <td className="fw-semibold">{stat.month}</td>
                                                <td className="text-center">{stat.admissions}</td>
                                                <td className="text-end">Rs {Number(stat.adm_billed || 0).toLocaleString()}</td>
                                                <td className="text-end">Rs {Number(stat.annual_billed || 0).toLocaleString()}</td>
                                                <td className="text-end text-dark fw-semibold">Rs {Number(stat.total_amount).toLocaleString()}</td>
                                                <td className="text-end text-success fw-semibold">Rs {Number(stat.paid_amount).toLocaleString()}</td>
                                                <td className="text-end text-warning">Rs {Number(stat.discount_amount).toLocaleString()}</td>
                                                <td className="text-end text-danger fw-bold">Rs {Number(stat.remaining_amount).toLocaleString()}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            <h6 className="fw-bold mb-3 border-bottom pb-2" style={{ color: 'var(--primary-dark)' }}>Student Wise Details ({filteredFees.length})</h6>
                            <div className="table-responsive">
                                <table className="table table-hover table-sm align-middle admission-table">
                                    <thead className="table-light">
                                        <tr>
                                            <th>Adm.Date</th>
                                            <th>Adm.No</th>
                                            <th>Student Name</th>
                                            <th>Class/Section</th>
                                            <th className="text-end">Adm Fee</th>
                                            <th className="text-end">Annual Fee</th>
                                            <th className="text-end">Paid</th>
                                            <th className="text-end">Due</th>
                                            <th>Monthly Link / Next-Mo</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredFees.map(f => {
                                            const sm = statusMeta(f.combined_status || f.status);
                                            const schedCount = (f.pending_adjustments || []).length;
                                            return (
                                                <tr key={f.ledger_id}>
                                                    <td className="text-nowrap">{formatPktDate(f.admission_date_pkt || f.admission_date)}</td>
                                                    <td className="text-nowrap">{f.admission_no}</td>
                                                    <td>
                                                        <div className="fw-semibold">{f.student_name}</div>
                                                        {f.father_name && <div className="text-muted" style={{ fontSize: '0.7rem' }}>S/D of {f.father_name}</div>}
                                                    </td>
                                                    <td>{f.class_name} {f.section_name}</td>
                                                    <td className="text-end">Rs {Number(f.total_amount).toLocaleString()}</td>
                                                    <td className="text-end">
                                                        {Number(f.annual_total || 0) > 0 ? (
                                                            <div>
                                                                <div>Rs {Number(f.annual_total).toLocaleString()}</div>
                                                                {f.annual_billed_slip_id && (
                                                                    <span className="badge bg-info bg-opacity-15 text-primary border border-info" style={{ fontSize: '0.62rem' }}>
                                                                        Voucher #{f.annual_billed_slip_id}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        ) : <span className="text-muted">—</span>}
                                                    </td>
                                                    <td className="text-end text-success fw-semibold">Rs {Number(f.combined_collected ?? f.paid_amount).toLocaleString()}</td>
                                                    <td className="text-end text-danger fw-bold">Rs {Number(f.combined_remaining ?? f.remaining_amount).toLocaleString()}</td>
                                                    <td className="small">
                                                        {f.latest_monthly_slip ? (
                                                            <div className="text-dark">
                                                                Slip #{f.latest_monthly_slip.slip_id} ({SHORT_MONTHS[(f.latest_monthly_slip.month - 1) % 12]} {f.latest_monthly_slip.year}) · <span className="fw-semibold">{f.latest_monthly_slip.status}</span>
                                                            </div>
                                                        ) : null}
                                                        {schedCount > 0 ? (
                                                            <div className="text-primary" style={{ fontSize: '0.68rem' }}>
                                                                +{schedCount} queued (Rs {Number(f.scheduled_next_total || 0).toLocaleString()})
                                                            </div>
                                                        ) : (!f.latest_monthly_slip ? <span className="text-muted">—</span> : null)}
                                                    </td>
                                                    <td>
                                                        <span className={`badge ${sm.cls}`}>{sm.label}</span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
