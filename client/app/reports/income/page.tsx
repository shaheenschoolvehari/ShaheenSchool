'use client';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
    ResponsiveContainer,
    PieChart,
    Pie,
    Cell,
    Tooltip as RechartsTooltip
} from 'recharts';

type Head = { head_id: number; head_name: string };
type AcademicYear = { id: number; year_name: string; is_active: boolean; status: string; start_date?: string; end_date?: string };
type Income = {
    income_id: number;
    income_title: string;
    amount: number;
    income_date: string;
    payment_method: string;
    received_from: string;
    status: string;
    head_name: string;
    head_id?: number;
    academic_year_id?: number;
    academic_year_name?: string;
};
type HeadSummary = { head_id?: number | null; head: string; total: number; count: number; percentage: number };

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

const BRAND = {
    dark: '#233D4D',
    teal: '#215E61',
    orange: '#FE7F2D',
    green: '#16a34a',
    red: '#dc2626',
    amber: '#d97706',
    purple: '#7c3aed',
    indigo: '#4f46e5',
    cyan: '#0891b2',
    pink: '#db2777'
};

const CHART_PALETTE = [BRAND.green, BRAND.teal, BRAND.orange, BRAND.dark, BRAND.indigo, BRAND.amber, BRAND.purple, BRAND.cyan, BRAND.pink];

function fmtPKR(n: number) {
    return 'Rs. ' + Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 0 });
}

function fmtShort(n: number) {
    if (n >= 1_000_000) return 'Rs. ' + (n / 1_000_000).toFixed(1) + 'M';
    if (n >= 1_000) return 'Rs. ' + (n / 1_000).toFixed(0) + 'k';
    return 'Rs. ' + n;
}

function toYM(d: Date) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthBounds(ym: string) {
    const [y, m] = ym.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}

export default function IncomeReportPage() {
    const [years, setYears] = useState<AcademicYear[]>([]);
    const [academicYearId, setAcademicYearId] = useState<string>('');
    const [heads, setHeads] = useState<Head[]>([]);
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [headId, setHeadId] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [searchKeyword, setSearchKeyword] = useState('');
    const [monthKey, setMonthKey] = useState('');

    const [incomes, setIncomes] = useState<Income[]>([]);
    const [headSummary, setHeadSummary] = useState<HeadSummary[]>([]);
    const [grandTotal, setGrandTotal] = useState(0);
    const [receivedTotal, setReceivedTotal] = useState(0);
    const [pendingTotal, setPendingTotal] = useState(0);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
    const printRef = useRef<HTMLDivElement>(null);

    const now = new Date();
    const thisMonth = toYM(now);
    const lastMonth = toYM(new Date(now.getFullYear(), now.getMonth() - 1, 1));

    const loadReport = useCallback(async (overrides?: { yearId?: string; fDate?: string; tDate?: string; hId?: string; month?: string }) => {
        setLoading(true);
        setError('');
        try {
            const yId = overrides?.yearId !== undefined ? overrides.yearId : academicYearId;
            const fD = overrides?.fDate !== undefined ? overrides.fDate : fromDate;
            const tD = overrides?.tDate !== undefined ? overrides.tDate : toDate;
            const hId = overrides?.hId !== undefined ? overrides.hId : headId;
            const month = overrides?.month !== undefined ? overrides.month : monthKey;

            const params = new URLSearchParams();
            if (yId) params.append('academic_year_id', yId);
            if (month) params.append('month', month);
            else {
                if (fD) params.append('from_date', fD);
                if (tD) params.append('to_date', tD);
            }
            if (hId) params.append('head_id', hId);

            const res = await fetch(`${API}/reports/income?${params}`);
            if (!res.ok) throw new Error((await res.json()).error || 'Failed to load income report');
            const data = await res.json();

            setIncomes((data.incomes || []).map((e: Income) => ({ ...e, amount: Number(e.amount || 0) })));
            setHeadSummary(data.headSummary || []);
            setGrandTotal(Number(data.grandTotal || 0));
            setReceivedTotal(Number(data.receivedTotal || 0));
            setPendingTotal(Number(data.pendingTotal || 0));
            setHasLoadedOnce(true);
        } catch (e: any) {
            setError(e.message);
        } finally {
            setLoading(false);
        }
    }, [academicYearId, fromDate, toDate, headId, monthKey]);

    useEffect(() => {
        let initialYearId = '';
        let initialFromDate = '';
        let initialToDate = '';

        Promise.all([
            fetch(`${API}/academic/years`).then(r => r.json()),
            fetch(`${API}/reports/income-heads`).then(r => r.json())
        ])
            .then(([yearsData, headsData]) => {
                if (Array.isArray(yearsData) && yearsData.length > 0) {
                    setYears(yearsData);
                    const active = yearsData.find((y: AcademicYear) => y.is_active || y.status === 'active') || yearsData[0];
                    if (active) {
                        initialYearId = String(active.id);
                        setAcademicYearId(initialYearId);
                        if (active.start_date && active.end_date) {
                            initialFromDate = active.start_date.slice(0, 10);
                            initialToDate = active.end_date.slice(0, 10);
                            setFromDate(initialFromDate);
                            setToDate(initialToDate);
                        }
                    }
                }
                if (Array.isArray(headsData)) setHeads(headsData);
                loadReport({ yearId: initialYearId, fDate: initialFromDate, tDate: initialToDate });
            })
            .catch(() => setError('Failed to connect to server.'));
    }, []);

    const applyMonth = (ym: string) => {
        const b = monthBounds(ym);
        setMonthKey(ym);
        setFromDate(b.from);
        setToDate(b.to);
        loadReport({ month: ym, fDate: b.from, tDate: b.to });
    };

    const handleYearChange = (id: string) => {
        setAcademicYearId(id);
        setMonthKey('');
        const sel = years.find(y => String(y.id) === id);
        let fD = '';
        let tD = '';
        if (sel && sel.start_date && sel.end_date) {
            fD = sel.start_date.slice(0, 10);
            tD = sel.end_date.slice(0, 10);
            setFromDate(fD);
            setToDate(tD);
        }
        loadReport({ yearId: id, fDate: fD, tDate: tD, month: '' });
    };

    const filteredIncomes = useMemo(() => {
        return incomes.filter(e => {
            if (statusFilter && e.status?.toLowerCase() !== statusFilter.toLowerCase()) return false;
            if (searchKeyword.trim()) {
                const q = searchKeyword.toLowerCase().trim();
                return (
                    (e.income_title || '').toLowerCase().includes(q) ||
                    (e.received_from || '').toLowerCase().includes(q) ||
                    (e.head_name || '').toLowerCase().includes(q) ||
                    (e.payment_method || '').toLowerCase().includes(q)
                );
            }
            return true;
        });
    }, [incomes, statusFilter, searchKeyword]);

    const filteredTotals = useMemo(() => {
        if (!statusFilter && !searchKeyword.trim()) {
            return { grand: grandTotal, received: receivedTotal, pending: pendingTotal, count: incomes.length };
        }
        let grand = 0, received = 0, pending = 0;
        filteredIncomes.forEach(e => {
            grand += e.amount;
            const st = (e.status || '').toLowerCase();
            if (st === 'received' || st === 'approved' || st === 'paid' || st === 'completed') received += e.amount;
            else if (st === 'pending') pending += e.amount;
        });
        return { grand, received, pending, count: filteredIncomes.length };
    }, [filteredIncomes, statusFilter, searchKeyword, grandTotal, receivedTotal, pendingTotal, incomes.length]);

    const handleHeadRowClick = (c: HeadSummary) => {
        const nextId = c.head_id ? String(c.head_id) : '';
        if (!nextId) return;
        const toggled = headId === nextId ? '' : nextId;
        setHeadId(toggled);
        loadReport({ hId: toggled });
    };

    const activeYearName = years.find(y => String(y.id) === academicYearId)?.year_name || years.find(y => y.is_active)?.year_name || '';

    const handlePrint = () => {
        const content = printRef.current;
        if (!content) return;
        const win = window.open('', '_blank');
        if (!win) return;
        win.document.write(`<html><head><title>Income Report - ${activeYearName}</title>
            <style>
                body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11.5px; margin: 20px; color: #1e293b; }
                h2, h3 { margin: 0 0 6px 0; color: #233D4D; }
                table { width: 100%; border-collapse: collapse; margin-bottom: 16px; margin-top: 10px; }
                th { background: #215E61; color: white; padding: 7px 8px; text-align: left; font-size: 10.5px; text-transform: uppercase; }
                td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; font-size: 11px; }
                tr:nth-child(even) { background: #f8fafc; }
                .grand-total { font-size: 14px; font-weight: bold; text-align: right; margin-top: 8px; color: #16a34a; }
                @media print { body { margin: 10mm; } -webkit-print-color-adjust: exact; }
            </style></head><body>${content.innerHTML}</body></html>`);
        win.document.close(); win.focus();
        setTimeout(() => { win.print(); win.close(); }, 400);
    };

    const statusBadge = (s: string) => {
        const st = (s || '').toLowerCase();
        if (st === 'received' || st === 'approved' || st === 'paid' || st === 'completed') {
            return { bg: '#dcfce7', text: '#15803d', border: '#bbf7d0', label: 'Received' };
        }
        if (st === 'pending') {
            return { bg: '#fef3c7', text: '#b45309', border: '#fde68a', label: 'Pending' };
        }
        return { bg: '#fee2e2', text: '#b91c1c', border: '#fca5a5', label: s || 'Cancelled' };
    };

    const CustomPieTooltip = ({ active, payload }: any) => {
        if (active && payload && payload.length) {
            const data: HeadSummary = payload[0].payload;
            return (
                <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '10px 16px', boxShadow: '0 10px 28px rgba(0,0,0,0.12)', minWidth: 200 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: '#1e293b', marginBottom: 4, display: 'flex', justifyContent: 'space-between' }}>
                        <span>{data.head}</span>
                        <span style={{ color: BRAND.green }}>{data.percentage}%</span>
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b', display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                        <span>Total Received:</span>
                        <strong style={{ color: '#1e293b' }}>{fmtPKR(data.total)}</strong>
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b', display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                        <span>Receipt Count:</span>
                        <strong style={{ color: BRAND.teal }}>{data.count} Entries</strong>
                    </div>
                </div>
            );
        }
        return null;
    };

    return (
        <div style={{ minHeight: '100vh', background: '#f4f7f6', padding: '0 0 48px' }}>
            <style jsx>{`
                .income-hero-header {
                    background: linear-gradient(135deg, #1e3644 0%, #195053 100%);
                    padding: 24px 28px;
                    border-radius: 0 0 24px 24px;
                    box-shadow: 0 6px 20px rgba(33,94,97,0.18);
                    color: #fff;
                    margin-bottom: 24px;
                }
                .income-content-container { padding: 0 28px; }
                .income-kpi-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
                    gap: 14px;
                    margin-bottom: 24px;
                }
                @media (max-width: 767.98px) {
                    .income-hero-header { padding: 18px 16px; border-radius: 0 0 18px 18px; margin-bottom: 16px; }
                    .income-content-container { padding: 0 12px; }
                    .income-kpi-grid { grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 16px; }
                    .income-kpi-val { font-size: 1.15rem !important; }
                }
            `}</style>

            <div className="income-hero-header">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <div style={{
                            width: 46, height: 46, borderRadius: 14,
                            background: 'rgba(255,255,255,0.15)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            border: '1.5px solid rgba(255,255,255,0.25)'
                        }}>
                            <i className="bi bi-graph-up-arrow" style={{ fontSize: 22, color: '#86efac' }} />
                        </div>
                        <div>
                            <h1 style={{ fontSize: 'clamp(1.2rem, 3vw, 1.4rem)', fontWeight: 800, color: '#fff', margin: 0, letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                                Institutional Income Report
                            </h1>
                            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)', marginTop: 3, display: 'flex', alignItems: 'center', gap: 6 }}>
                                <i className="bi bi-pie-chart-fill" style={{ color: '#5eead4' }} />
                                Head-wise inflow distribution &amp; receipts
                            </div>
                        </div>
                    </div>
                    <span className="badge rounded-pill bg-white text-dark px-3 py-2 shadow-sm d-inline-flex align-items-center gap-1.5" style={{ fontSize: '13px', fontWeight: 700 }}>
                        <i className="bi bi-mortarboard-fill" style={{ color: BRAND.teal }}></i>
                        Academic Year: {activeYearName || '—'}
                    </span>
                </div>
            </div>

            <div className="income-content-container">
                <div style={{
                    background: '#fff', borderRadius: 18,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.05), 0 4px 20px rgba(35,61,77,0.06)',
                    border: '1px solid #f1f5f9', overflow: 'hidden', marginBottom: 24
                }}>
                    <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '14px 22px', borderBottom: '1px solid #f1f5f9',
                        background: 'linear-gradient(135deg, #fafcff 0%, #f0fdf4 100%)', flexWrap: 'wrap', gap: 10
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                            <div style={{ width: 28, height: 28, borderRadius: 8, background: 'rgba(22,163,74,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <i className="bi bi-funnel-fill" style={{ fontSize: 13, color: BRAND.green }} />
                            </div>
                            <span style={{ fontWeight: 700, fontSize: 14, color: '#1a2e3b' }}>Income Report Filters</span>
                        </div>
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                            <button type="button" className={`btn btn-sm ${monthKey === thisMonth ? 'btn-success' : 'btn-light border'}`} onClick={() => applyMonth(thisMonth)}>This Month</button>
                            <button type="button" className={`btn btn-sm ${monthKey === lastMonth ? 'btn-success' : 'btn-light border'}`} onClick={() => applyMonth(lastMonth)}>Last Month</button>
                            <input
                                type="month"
                                className="form-control form-control-sm"
                                style={{ width: 150, borderRadius: 10 }}
                                value={monthKey}
                                onChange={e => { if (e.target.value) applyMonth(e.target.value); }}
                            />
                            {headId && (
                                <span className="badge bg-success text-white px-2.5 py-1 rounded-pill" style={{ fontSize: '11px', fontWeight: 600 }}>
                                    {heads.find(c => String(c.head_id) === headId)?.head_name}
                                    <button className="btn-close btn-close-white ms-2" style={{ fontSize: '8px' }} onClick={() => { setHeadId(''); loadReport({ hId: '' }); }}></button>
                                </span>
                            )}
                        </div>
                    </div>

                    <div style={{ padding: '18px 22px' }}>
                        <div className="row g-2 g-md-3 align-items-end">
                            <div className="col-12 col-sm-6 col-md-3">
                                <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, letterSpacing: '0.05em', textTransform: 'uppercase' }}>Academic Year</label>
                                <select className="form-select form-select-sm fw-bold" value={academicYearId} onChange={e => handleYearChange(e.target.value)} style={{ borderRadius: 10, borderColor: '#cbd5e1' }}>
                                    {years.map(y => (
                                        <option key={y.id} value={y.id}>{y.year_name} {y.is_active || y.status === 'active' ? '(Active)' : ''}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="col-6 col-sm-3 col-md-2">
                                <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, letterSpacing: '0.05em', textTransform: 'uppercase' }}>From Date</label>
                                <input type="date" className="form-control form-control-sm" value={fromDate} onChange={e => { setFromDate(e.target.value); setMonthKey(''); }} style={{ borderRadius: 10, borderColor: '#cbd5e1' }} />
                            </div>
                            <div className="col-6 col-sm-3 col-md-2">
                                <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, letterSpacing: '0.05em', textTransform: 'uppercase' }}>To Date</label>
                                <input type="date" className="form-control form-control-sm" value={toDate} onChange={e => { setToDate(e.target.value); setMonthKey(''); }} style={{ borderRadius: 10, borderColor: '#cbd5e1' }} />
                            </div>
                            <div className="col-12 col-sm-6 col-md-3">
                                <label className="form-label fw-bold text-muted small mb-1" style={{ fontSize: 10, letterSpacing: '0.05em', textTransform: 'uppercase' }}>Income Head</label>
                                <select className="form-select form-select-sm fw-semibold" value={headId} onChange={e => setHeadId(e.target.value)} style={{ borderRadius: 10, borderColor: '#cbd5e1' }}>
                                    <option value="">All Heads</option>
                                    {heads.map(c => <option key={c.head_id} value={c.head_id}>{c.head_name}</option>)}
                                </select>
                            </div>
                            <div className="col-12 col-sm-6 col-md-2 d-flex gap-2">
                                <button
                                    className="btn btn-sm w-100 fw-bold shadow-sm d-flex align-items-center justify-content-center gap-1.5"
                                    style={{ background: 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)', color: '#fff', borderRadius: 10, height: 33, border: 'none' }}
                                    onClick={() => loadReport()}
                                    disabled={loading}
                                >
                                    {loading ? <span className="spinner-border spinner-border-sm" /> : <i className="bi bi-search" />}
                                    Generate
                                </button>
                                {incomes.length > 0 && (
                                    <button className="btn btn-light btn-sm border shadow-sm px-2.5" onClick={handlePrint} title="Print Income Report" style={{ borderRadius: 10 }}>
                                        <i className="bi bi-printer text-dark" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                {error && <div className="alert alert-danger py-2 rounded-3 mb-4"><i className="bi bi-exclamation-triangle me-2" />{error}</div>}

                {hasLoadedOnce && (
                    <div className="income-kpi-grid">
                        {[
                            { label: 'Total Income', val: fmtPKR(filteredTotals.grand), icon: 'bi-cash-coin', accent: BRAND.green, sub: `${filteredTotals.count} Receipts` },
                            { label: 'Received', val: fmtPKR(filteredTotals.received), icon: 'bi-check-circle-fill', accent: BRAND.teal, sub: 'Cleared inflows' },
                            { label: 'Pending', val: fmtPKR(filteredTotals.pending), icon: 'bi-clock-history', accent: BRAND.orange, sub: 'Awaiting receipt' },
                            { label: 'Income Records', val: filteredTotals.count, icon: 'bi-receipt', accent: BRAND.dark, sub: `${headSummary.length} Active Heads` },
                            { label: 'Top Income Head', val: headSummary[0]?.head || 'None', icon: 'bi-award-fill', accent: BRAND.indigo, sub: headSummary[0] ? `${headSummary[0].percentage}% of total` : '—' }
                        ].map(card => (
                            <div key={card.label} style={{
                                background: '#fff', borderRadius: 16, padding: '14px 16px',
                                boxShadow: '0 1px 3px rgba(0,0,0,0.05), 0 4px 20px rgba(35,61,77,0.06)',
                                border: '1px solid #f1f5f9', borderLeft: '4px solid ' + card.accent
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                    <span style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{card.label}</span>
                                    <div style={{ width: 28, height: 28, borderRadius: 8, background: card.accent + '15', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                        <i className={'bi ' + card.icon} style={{ fontSize: 14, color: card.accent }} />
                                    </div>
                                </div>
                                <div className="income-kpi-val" style={{ fontSize: typeof card.val === 'number' ? 22 : 16, fontWeight: 800, color: '#1a2e3b', lineHeight: 1.15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {card.val}
                                </div>
                                <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 4, fontWeight: 500 }} className="text-truncate">{card.sub}</div>
                            </div>
                        ))}
                    </div>
                )}

                {!loading && hasLoadedOnce && incomes.length === 0 && (
                    <div style={{ background: '#fff', borderRadius: 18, padding: '60px 20px', textAlign: 'center', border: '1px solid #f1f5f9', boxShadow: '0 4px 20px rgba(35,61,77,0.06)' }}>
                        <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(22,163,74,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                            <i className="bi bi-cash-stack fs-2" style={{ color: BRAND.green }} />
                        </div>
                        <h5 style={{ fontWeight: 800, color: '#1a2e3b' }}>No Income Records Found</h5>
                        <p style={{ color: '#64748b', fontSize: 13, maxWidth: 450, margin: '0 auto' }}>
                            No income recorded for <strong>{activeYearName}</strong> {fromDate && toDate ? `between ${fromDate} and ${toDate}` : ''}. Try broadening your date filter or head selection.
                        </p>
                    </div>
                )}

                {incomes.length > 0 && (
                    <div ref={printRef}>
                        <div className="row g-3 mb-4">
                            <div className="col-12 col-lg-5">
                                <div style={{ background: '#fff', borderRadius: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.05), 0 4px 20px rgba(35,61,77,0.06)', border: '1px solid #f1f5f9', overflow: 'hidden', height: '100%', display: 'flex', flexDirection: 'column' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 20px', borderBottom: '1px solid #f1f5f9', background: 'linear-gradient(135deg, #fafcff 0%, #f0fdf4 100%)' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                            <div style={{ width: 28, height: 28, borderRadius: 8, background: 'rgba(22,163,74,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                <i className="bi bi-pie-chart-fill" style={{ fontSize: 13, color: BRAND.green }} />
                                            </div>
                                            <span style={{ fontWeight: 700, fontSize: 14, color: '#1a2e3b' }}>Income Head Share</span>
                                        </div>
                                        <span style={{ fontSize: 11, fontWeight: 700, color: BRAND.teal, background: 'rgba(33,94,97,0.1)', padding: '2px 8px', borderRadius: 12 }}>
                                            {headSummary.length} Heads
                                        </span>
                                    </div>
                                    <div style={{ padding: '16px', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                                        {headSummary.length > 0 ? (
                                            <>
                                                <div style={{ position: 'relative', width: 220, height: 220 }}>
                                                    <ResponsiveContainer width="100%" height="100%">
                                                        <PieChart>
                                                            <Pie data={headSummary} dataKey="total" nameKey="head" cx="50%" cy="50%" innerRadius={68} outerRadius={98} paddingAngle={3} cornerRadius={5} animationDuration={900}>
                                                                {headSummary.map((_, index) => (
                                                                    <Cell key={`cell-${index}`} fill={CHART_PALETTE[index % CHART_PALETTE.length]} stroke="#ffffff" strokeWidth={2} />
                                                                ))}
                                                            </Pie>
                                                            <RechartsTooltip content={<CustomPieTooltip />} />
                                                        </PieChart>
                                                    </ResponsiveContainer>
                                                    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                                                        <span style={{ fontSize: 18, fontWeight: 800, color: BRAND.green, lineHeight: 1 }}>{fmtShort(grandTotal)}</span>
                                                        <span style={{ fontSize: 9.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 3 }}>Total Inflow</span>
                                                    </div>
                                                </div>
                                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 6, width: '100%', marginTop: 12, borderTop: '1px solid #f1f5f9', paddingTop: 12 }}>
                                                    {headSummary.map((c, idx) => (
                                                        <div key={c.head} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#475569' }}>
                                                            <span style={{ width: 8, height: 8, borderRadius: '50%', background: CHART_PALETTE[idx % CHART_PALETTE.length], flexShrink: 0 }} />
                                                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{c.head}</span>
                                                            <span style={{ marginLeft: 'auto', fontWeight: 700, color: '#1e293b' }}>{c.percentage}%</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </>
                                        ) : (
                                            <div className="text-muted p-4 text-center">No head data</div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="col-12 col-lg-7">
                                <div style={{ background: '#fff', borderRadius: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.05), 0 4px 20px rgba(35,61,77,0.06)', border: '1px solid #f1f5f9', overflow: 'hidden', height: '100%', display: 'flex', flexDirection: 'column' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 20px', borderBottom: '1px solid #f1f5f9', background: 'linear-gradient(135deg, #fafcff 0%, #f0fdf4 100%)' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                            <div style={{ width: 28, height: 28, borderRadius: 8, background: 'rgba(33,94,97,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                <i className="bi bi-bar-chart-steps" style={{ fontSize: 13, color: BRAND.teal }} />
                                            </div>
                                            <span style={{ fontWeight: 700, fontSize: 14, color: '#1a2e3b' }}>Head Inflow Matrix</span>
                                        </div>
                                        <span style={{ fontSize: 11, color: '#94a3b8' }}>Click row to filter</span>
                                    </div>
                                    <div className="table-responsive" style={{ maxHeight: 310, overflowY: 'auto' }}>
                                        <table className="table table-hover align-middle mb-0" style={{ fontSize: 12 }}>
                                            <thead className="sticky-top bg-light">
                                                <tr>
                                                    <th style={{ background: '#f8fafc', color: '#64748b', padding: '9px 14px', fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Head</th>
                                                    <th style={{ background: '#f8fafc', color: '#64748b', padding: '9px 14px', textAlign: 'center', fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Receipts</th>
                                                    <th style={{ background: '#f8fafc', color: '#64748b', padding: '9px 14px', textAlign: 'right', fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Total Received</th>
                                                    <th style={{ background: '#f8fafc', color: '#64748b', padding: '9px 14px', width: 140, fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Share %</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {headSummary.map((c, idx) => {
                                                    const isSelected = Boolean(c.head_id && String(c.head_id) === headId);
                                                    return (
                                                        <tr key={c.head} onClick={() => handleHeadRowClick(c)} style={{ cursor: c.head_id ? 'pointer' : 'default', background: isSelected ? '#dcfce7' : undefined }}>
                                                            <td style={{ padding: '10px 14px', fontWeight: 600 }}>
                                                                <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: CHART_PALETTE[idx % CHART_PALETTE.length], marginRight: 8 }} />
                                                                {c.head}
                                                                {isSelected && <span className="badge bg-success ms-2" style={{ fontSize: 9 }}>Active</span>}
                                                            </td>
                                                            <td style={{ padding: '10px 14px', textAlign: 'center', color: '#64748b' }}>{c.count}</td>
                                                            <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: BRAND.green }}>{fmtPKR(c.total)}</td>
                                                            <td style={{ padding: '10px 14px' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                                    <div style={{ flex: 1, background: '#f1f5f9', borderRadius: 10, height: 6, overflow: 'hidden' }}>
                                                                        <div style={{ width: `${Math.min(100, c.percentage)}%`, height: '100%', background: CHART_PALETTE[idx % CHART_PALETTE.length], borderRadius: 10 }} />
                                                                    </div>
                                                                    <span style={{ fontSize: 11, fontWeight: 700, minWidth: 30, color: '#334155' }}>{c.percentage}%</span>
                                                                </div>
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

                        <div style={{ background: '#fff', borderRadius: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.05), 0 4px 20px rgba(35,61,77,0.06)', border: '1px solid #f1f5f9', overflow: 'hidden', marginBottom: 24 }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 22px', borderBottom: '1px solid #f1f5f9', background: 'linear-gradient(135deg, #fafcff 0%, #f0fdf4 100%)', flexWrap: 'wrap', gap: 12 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                                    <div style={{ width: 28, height: 28, borderRadius: 8, background: 'rgba(35,61,77,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                        <i className="bi bi-table" style={{ fontSize: 13, color: BRAND.dark }} />
                                    </div>
                                    <span style={{ fontWeight: 700, fontSize: 14, color: '#1a2e3b' }}>Income Ledger &amp; Receipts</span>
                                    <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', background: '#f1f5f9', padding: '2px 8px', borderRadius: 12 }}>{filteredIncomes.length} Records</span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <select className="form-select form-select-sm" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ width: 130, borderRadius: 10, borderColor: '#cbd5e1' }}>
                                        <option value="">All Status</option>
                                        <option value="received">Received</option>
                                        <option value="pending">Pending</option>
                                    </select>
                                    <div className="input-group input-group-sm" style={{ width: 220 }}>
                                        <span className="input-group-text bg-light border-end-0" style={{ borderRadius: '10px 0 0 10px' }}><i className="bi bi-search text-muted"></i></span>
                                        <input type="text" className="form-control border-start-0 bg-light" placeholder="Search title / source..." value={searchKeyword} onChange={e => setSearchKeyword(e.target.value)} style={{ borderRadius: '0 10px 10px 0' }} />
                                    </div>
                                </div>
                            </div>
                            <div className="table-responsive">
                                <table className="table table-hover align-middle mb-0" style={{ fontSize: 12.5, minWidth: 850 }}>
                                    <thead>
                                        <tr>
                                            {['#', 'Date', 'Income Title', 'Head', 'Received From', 'Payment Method', 'Amount', 'Status'].map((h, idx) => (
                                                <th key={h} style={{ background: BRAND.teal, color: '#fff', padding: '10px 12px', whiteSpace: 'nowrap', fontSize: 11, textTransform: 'uppercase', textAlign: idx === 6 ? 'right' : idx === 7 ? 'center' : 'left' }}>{h}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredIncomes.map((e, i) => {
                                            const badge = statusBadge(e.status);
                                            const dateFormatted = e.income_date ? new Date(e.income_date).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
                                            return (
                                                <tr key={e.income_id} style={{ background: i % 2 === 0 ? '#fff' : '#f8fafc' }}>
                                                    <td style={{ padding: '9px 12px', color: '#94a3b8', fontSize: 11 }}>{i + 1}</td>
                                                    <td style={{ padding: '9px 12px', fontWeight: 600, color: '#334155', whiteSpace: 'nowrap' }}>{dateFormatted}</td>
                                                    <td style={{ padding: '9px 12px', fontWeight: 700, color: '#1e293b' }}>{e.income_title}</td>
                                                    <td style={{ padding: '9px 12px' }}>
                                                        <span className="badge bg-light text-dark border px-2 py-1" style={{ fontSize: 11, fontWeight: 600 }}>{e.head_name || 'Uncategorized'}</span>
                                                    </td>
                                                    <td style={{ padding: '9px 12px', color: '#64748b' }}>{e.received_from || '—'}</td>
                                                    <td style={{ padding: '9px 12px', color: '#475569' }}>
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><i className="bi bi-wallet2 text-muted" /> {e.payment_method || 'Cash'}</span>
                                                    </td>
                                                    <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: BRAND.green }}>{fmtPKR(e.amount)}</td>
                                                    <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                                                        <span style={{ background: badge.bg, color: badge.text, border: `1px solid ${badge.border}`, padding: '3px 9px', borderRadius: 12, fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase' }}>{badge.label}</span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot>
                                        <tr style={{ background: '#ecfdf5' }}>
                                            <td colSpan={6} style={{ padding: '11px 12px', fontWeight: 800, fontSize: 13 }}>TOTAL INCOME ({filteredIncomes.length} records)</td>
                                            <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 800, fontSize: 14, color: BRAND.green }}>{fmtPKR(filteredIncomes.reduce((sum, e) => sum + e.amount, 0))}</td>
                                            <td />
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
