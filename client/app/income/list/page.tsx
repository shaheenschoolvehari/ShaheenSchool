'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';

interface Head {
    head_id: number;
    head_name: string;
}

interface AcademicYear {
    id: number;
    year_name: string;
    is_active: boolean;
}

interface Income {
    income_id: number;
    income_date: string;
    income_title: string;
    head_name: string;
    amount: number;
    received_from?: string;
    description?: string;
    payment_method?: string;
    reference_no?: string;
    academic_year_id?: number;
    academic_year_name?: string;
    is_active_year?: boolean;
}

interface Summary {
    total_incomes: number;
    total_amount: number;
    avg_amount?: number;
    heads_count?: number;
    highest_income?: number;
}

interface Filters {
    head_id: string;
    academic_year_id: string;
    from_date: string;
    to_date: string;
    search: string;
    month: string;
}

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

function toYM(d: Date) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthBounds(ym: string) {
    const [y, m] = ym.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    return {
        from_date: `${ym}-01`,
        to_date: `${ym}-${String(last).padStart(2, '0')}`
    };
}

function labelMonth(ym: string) {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-PK', { month: 'short', year: 'numeric' });
}

export default function IncomeListPage() {
    const router = useRouter();
    const { hasPermission } = useAuth();
    const now = new Date();
    const thisMonth = toYM(now);
    const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonth = toYM(lastMonthDate);
    const thisBounds = monthBounds(thisMonth);

    const [incomes, setIncomes] = useState<Income[]>([]);
    const [heads, setHeads] = useState<Head[]>([]);
    const [years, setYears] = useState<AcademicYear[]>([]);
    const [activeYear, setActiveYear] = useState<AcademicYear | null>(null);
    const [summary, setSummary] = useState<Summary>({ total_incomes: 0, total_amount: 0 });
    const [filters, setFilters] = useState<Filters>({
        head_id: '',
        academic_year_id: 'active',
        from_date: thisBounds.from_date,
        to_date: thisBounds.to_date,
        search: '',
        month: thisMonth
    });
    const [loading, setLoading] = useState(true);
    const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 0 });
    const [showViewModal, setShowViewModal] = useState(false);
    const [selectedIncome, setSelectedIncome] = useState<Income | null>(null);

    useEffect(() => {
        fetchHeads();
        fetchActiveYear();
    }, []);

    const fetchActiveYear = async () => {
        try {
            let response = await fetch(`${API}/academic/active-year`);
            let data = await response.json();
            if (!data?.year_name) {
                response = await fetch(`${API}/incomes?limit=1`);
                data = await response.json();
                data = data.active_year;
            }
            if (data?.year_name) setActiveYear(data);
        } catch (err) {
            console.error('Failed to fetch active academic year', err);
        }
    };

    useEffect(() => {
        fetchIncomes();
        fetchSummary();
    }, [filters, pagination.page]);

    const fetchHeads = async () => {
        try {
            const response = await fetch(`${API}/income-heads/active`);
            const data = await response.json();
            setHeads(Array.isArray(data) ? data : []);
        } catch {
            console.error('Failed to fetch income heads');
        }
    };

    const fetchIncomes = async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            params.append('page', pagination.page.toString());
            params.append('limit', pagination.limit.toString());
            (Object.keys(filters) as (keyof Filters)[]).forEach(key => {
                if (key === 'month') return;
                const value = filters[key];
                if (value) params.append(key, value);
            });
            if (filters.month) params.append('month', filters.month);

            const response = await fetch(`${API}/incomes?${params}`);
            const data = await response.json();
            setIncomes(data.incomes || []);
            if (data.years && data.years.length > 0) setYears(data.years);
            if (data.active_year?.year_name) setActiveYear(data.active_year);
            setPagination(prev => ({
                ...prev,
                total: data.total || 0,
                totalPages: data.totalPages || 0
            }));
        } catch {
            console.error('Failed to fetch incomes');
        } finally {
            setLoading(false);
        }
    };

    const fetchSummary = async () => {
        try {
            const params = new URLSearchParams();
            (Object.keys(filters) as (keyof Filters)[]).forEach(key => {
                if (key === 'month') return;
                const value = filters[key];
                if (value) params.append(key, value);
            });
            if (filters.month) params.append('month', filters.month);
            const response = await fetch(`${API}/incomes/stats/summary?${params}`);
            const data = await response.json();
            setSummary(data);
        } catch {
            console.error('Failed to fetch summary');
        }
    };

    const applyMonth = (ym: string) => {
        const bounds = monthBounds(ym);
        setFilters(prev => ({ ...prev, month: ym, from_date: bounds.from_date, to_date: bounds.to_date }));
        setPagination(prev => ({ ...prev, page: 1 }));
    };

    const handleFilterChange = (field: keyof Filters, value: string) => {
        setFilters(prev => {
            const next = { ...prev, [field]: value };
            if (field === 'from_date' || field === 'to_date') next.month = '';
            if (field === 'month' && value) {
                const bounds = monthBounds(value);
                next.from_date = bounds.from_date;
                next.to_date = bounds.to_date;
            }
            return next;
        });
        setPagination(prev => ({ ...prev, page: 1 }));
    };

    const resetFilters = () => {
        const bounds = monthBounds(thisMonth);
        setFilters({
            head_id: '',
            academic_year_id: 'active',
            from_date: bounds.from_date,
            to_date: bounds.to_date,
            search: '',
            month: thisMonth
        });
        setPagination(prev => ({ ...prev, page: 1 }));
    };

    const handleDelete = async (id: number, isActiveYear?: boolean, yearName?: string) => {
        if (isActiveYear === false) {
            alert(`Fiscal/Academic Year (${yearName || 'Closed'}) is closed. Income from previous years is read-only and cannot be deleted.`);
            return;
        }
        if (!confirm('Are you sure you want to delete this income?')) return;
        try {
            const response = await fetch(`${API}/incomes/${id}`, { method: 'DELETE' });
            if (response.ok) {
                fetchIncomes();
                fetchSummary();
            } else {
                const data = await response.json();
                alert(data.error || 'Failed to delete income');
            }
        } catch (err) {
            console.error('Error deleting income:', err);
            alert('Error deleting income');
        }
    };

    const formatCurrency = (amount: number) =>
        new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR' }).format(amount);

    const chipActive = (ym: string) => filters.month === ym;

    return (
        <div className="container-fluid p-2 p-sm-3 p-md-4 animate__animated animate__fadeIn">
            <style jsx>{`
                @media (max-width: 767.98px) {
                    .income-stat-card .fw-bold.mb-0 { font-size: 1.15rem !important; }
                    .income-stat-card { padding: 10px !important; }
                }
                @media (max-width: 575.98px) {
                    .income-table { min-width: 650px; }
                }
            `}</style>

            <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-3 mb-md-4">
                <div>
                    <h2 className="fw-bold mb-1" style={{ color: 'var(--primary-dark)', fontSize: 'clamp(1.3rem, 3vw, 1.75rem)' }}>
                        <i className="bi bi-cash-stack me-2" style={{ color: '#16a34a' }}></i> Income Management
                    </h2>
                    <div className="text-muted small">Track receipts by month, custom dates, heads and fiscal year</div>
                </div>
                <div className="d-flex align-items-center gap-2 flex-wrap">
                    <span className="badge rounded-pill bg-light text-dark border px-3 py-2 shadow-sm d-inline-flex align-items-center gap-1.5" style={{ fontSize: '13px', fontWeight: 600 }}>
                        <i className="bi bi-mortarboard-fill text-primary"></i>
                        Academic Year: {activeYear?.year_name || '—'}
                    </span>
                    {hasPermission('income', 'write') && (
                        <button
                            className="btn btn-primary-custom shadow-sm d-flex align-items-center gap-2 px-3"
                            onClick={() => router.push('/income/add')}
                        >
                            <i className="bi bi-plus-lg"></i> Add New Income
                        </button>
                    )}
                </div>
            </div>

            <div className="row g-2 g-md-3 mb-3 mb-md-4">
                <div className="col-6 col-md-3">
                    <div className="card shadow-sm border-0 h-100 income-stat-card" style={{ borderLeft: '4px solid var(--primary-teal)', borderRadius: 16 }}>
                        <div className="card-body p-2.5 p-md-3">
                            <h6 className="text-muted text-uppercase small fw-bold mb-1" style={{ fontSize: '0.68rem' }}>Total Receipts</h6>
                            <h3 className="mb-0 fw-bold" style={{ color: 'var(--primary-teal)' }}>{summary?.total_incomes || 0}</h3>
                            <small className="text-muted d-block text-truncate" style={{ fontSize: 10 }}>In selected range</small>
                        </div>
                    </div>
                </div>
                <div className="col-6 col-md-3">
                    <div className="card shadow-sm border-0 h-100 income-stat-card" style={{ borderLeft: '4px solid #16a34a', borderRadius: 16 }}>
                        <div className="card-body p-2.5 p-md-3">
                            <h6 className="text-muted text-uppercase small fw-bold mb-1" style={{ fontSize: '0.68rem' }}>Total Received</h6>
                            <h3 className="mb-0 fw-bold text-truncate" style={{ color: '#16a34a' }}>{formatCurrency(summary?.total_amount || 0)}</h3>
                            <small className="text-muted d-block text-truncate" style={{ fontSize: 10 }}>Net inflows</small>
                        </div>
                    </div>
                </div>
                <div className="col-6 col-md-3">
                    <div className="card shadow-sm border-0 h-100 income-stat-card" style={{ borderLeft: '4px solid var(--primary-dark)', borderRadius: 16 }}>
                        <div className="card-body p-2.5 p-md-3">
                            <h6 className="text-muted text-uppercase small fw-bold mb-1" style={{ fontSize: '0.68rem' }}>Avg / Receipt</h6>
                            <h3 className="mb-0 fw-bold text-truncate" style={{ color: 'var(--primary-dark)' }}>
                                {formatCurrency(Number(summary?.avg_amount || (summary?.total_incomes ? summary.total_amount / summary.total_incomes : 0)))}
                            </h3>
                            <small className="text-muted d-block text-truncate" style={{ fontSize: 10 }}>Average size</small>
                        </div>
                    </div>
                </div>
                <div className="col-6 col-md-3">
                    <div className="card shadow-sm border-0 h-100 income-stat-card" style={{ borderLeft: '4px solid #f97316', borderRadius: 16 }}>
                        <div className="card-body p-2.5 p-md-3">
                            <h6 className="text-muted text-uppercase small fw-bold mb-1" style={{ fontSize: '0.68rem' }}>Active Heads</h6>
                            <h3 className="mb-0 fw-bold" style={{ color: '#f97316' }}>{summary?.heads_count || 0}</h3>
                            <small className="text-muted d-block text-truncate" style={{ fontSize: 10 }}>Income heads used</small>
                        </div>
                    </div>
                </div>
            </div>

            <div className="card shadow-sm mb-4 border-0 animate__animated animate__fadeInUp" style={{ animationDelay: '0.2s' }}>
                <div className="card-body bg-white rounded">
                    <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
                        <span className="small fw-bold text-muted text-uppercase" style={{ letterSpacing: '0.04em', fontSize: 11 }}>Period</span>
                        <button
                            type="button"
                            className={`btn btn-sm ${chipActive(thisMonth) ? 'btn-primary-custom' : 'btn-light border'}`}
                            onClick={() => applyMonth(thisMonth)}
                        >
                            This Month
                        </button>
                        <button
                            type="button"
                            className={`btn btn-sm ${chipActive(lastMonth) ? 'btn-primary-custom' : 'btn-light border'}`}
                            onClick={() => applyMonth(lastMonth)}
                        >
                            Last Month
                        </button>
                        <div className="input-group input-group-sm" style={{ width: 170 }}>
                            <span className="input-group-text bg-light"><i className="bi bi-calendar3"></i></span>
                            <input
                                type="month"
                                className="form-control"
                                value={filters.month}
                                onChange={e => handleFilterChange('month', e.target.value)}
                                title="Select month"
                            />
                        </div>
                        {filters.month && (
                            <span className="badge rounded-pill bg-success-subtle text-success border border-success-subtle px-3 py-2">
                                {labelMonth(filters.month)}
                            </span>
                        )}
                        {!filters.month && (filters.from_date || filters.to_date) && (
                            <span className="badge rounded-pill bg-warning-subtle text-dark border px-3 py-2">
                                Custom dates
                            </span>
                        )}
                    </div>
                    <div className="row g-2 align-items-center">
                        <div className="col-12 col-md-3">
                            <div className="input-group">
                                <span className="input-group-text bg-light border-end-0"><i className="bi bi-search text-muted"></i></span>
                                <input
                                    type="text"
                                    className="form-control border-start-0 ps-0"
                                    placeholder="Search title / source..."
                                    value={filters.search}
                                    onChange={(e) => handleFilterChange('search', e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="col-12 col-sm-6 col-md-2">
                            <select
                                className="form-select"
                                value={filters.academic_year_id}
                                onChange={(e) => handleFilterChange('academic_year_id', e.target.value)}
                            >
                                <option value="active">Active Session Only</option>
                                <option value="all">All Academic Years</option>
                                {years.map(y => (
                                    <option key={y.id} value={String(y.id)}>
                                        {y.year_name} {y.is_active ? '(Active)' : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="col-12 col-sm-6 col-md-2">
                            <select
                                className="form-select"
                                value={filters.head_id}
                                onChange={(e) => handleFilterChange('head_id', e.target.value)}
                            >
                                <option value="">All Heads</option>
                                {heads.map(h => (
                                    <option key={h.head_id} value={h.head_id}>{h.head_name}</option>
                                ))}
                            </select>
                        </div>
                        <div className="col-12 col-sm-6 col-md-2">
                            <input type="date" className="form-control" value={filters.from_date} onChange={e => handleFilterChange('from_date', e.target.value)} title="From Date" />
                        </div>
                        <div className="col-12 col-sm-6 col-md-2">
                            <input type="date" className="form-control" value={filters.to_date} onChange={e => handleFilterChange('to_date', e.target.value)} title="To Date" />
                        </div>
                        <div className="col-12 col-md-1 d-grid">
                            <button className="btn btn-secondary-custom" title="Reset Filters" onClick={resetFilters}>
                                <i className="bi bi-arrow-counterclockwise"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div className="card shadow-sm border-0 animate__animated animate__fadeInUp" style={{ animationDelay: '0.3s' }}>
                <div className="card-body p-0">
                    <div className="table-responsive">
                        <table className="table table-hover align-middle mb-0 income-table">
                            <thead className="bg-light">
                                <tr>
                                    <th className="ps-4 py-3 text-secondary">Date</th>
                                    <th className="py-3 text-secondary">Title & Head</th>
                                    <th className="py-3 text-secondary">Details</th>
                                    <th className="py-3 text-secondary">Amount</th>
                                    <th className="pe-4 py-3 text-end text-secondary">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading ? (
                                    <tr>
                                        <td colSpan={5} className="text-center py-5">
                                            <div className="spinner-border text-primary" role="status">
                                                <span className="visually-hidden">Loading...</span>
                                            </div>
                                        </td>
                                    </tr>
                                ) : incomes.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="text-center py-5 text-muted">
                                            <i className="bi bi-inbox fs-1 d-block mb-2"></i>
                                            No income found for this period
                                        </td>
                                    </tr>
                                ) : (
                                    incomes.map((row) => {
                                        const isClosed = row.is_active_year === false;
                                        return (
                                            <tr key={row.income_id} style={{ opacity: isClosed ? 0.85 : 1 }}>
                                                <td className="ps-4 fw-medium text-nowrap">
                                                    <i className="bi bi-calendar3 me-2 text-muted"></i>
                                                    {new Date(row.income_date).toLocaleDateString()}
                                                </td>
                                                <td>
                                                    <div className="fw-bold text-dark d-flex align-items-center gap-1">
                                                        {row.income_title}
                                                        {isClosed && (
                                                            <span className="badge bg-secondary text-white ms-1" style={{ fontSize: '0.68rem' }}>
                                                                <i className="bi bi-lock-fill me-1"></i>Closed Year
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="d-flex align-items-center gap-1 mt-1">
                                                        <span className="badge bg-light text-secondary border rounded-pill">{row.head_name}</span>
                                                        {row.academic_year_name && (
                                                            <span className="badge bg-light text-dark border" style={{ fontSize: '0.68rem' }}>{row.academic_year_name}</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td>
                                                    <div className="small text-muted">
                                                        {row.received_from && <div><i className="bi bi-person me-1"></i> {row.received_from}</div>}
                                                        {row.payment_method && <div><i className="bi bi-credit-card me-1"></i> {row.payment_method}</div>}
                                                    </div>
                                                </td>
                                                <td className="fw-bold" style={{ color: '#16a34a' }}>
                                                    {formatCurrency(row.amount)}
                                                </td>
                                                <td className="pe-4 text-end">
                                                    <div className="btn-group">
                                                        <button className="btn btn-sm btn-light text-primary" title="View Details" onClick={() => { setSelectedIncome(row); setShowViewModal(true); }}>
                                                            <i className="bi bi-eye"></i>
                                                        </button>
                                                        {hasPermission('income', 'write') && (
                                                            isClosed ? (
                                                                <button className="btn btn-sm btn-light text-muted opacity-50" title="Closed Fiscal Year (Read-Only)" disabled>
                                                                    <i className="bi bi-lock-fill"></i>
                                                                </button>
                                                            ) : (
                                                                <button className="btn btn-sm btn-light text-warning" title="Edit Income" onClick={() => router.push(`/income/edit/${row.income_id}`)}>
                                                                    <i className="bi bi-pencil"></i>
                                                                </button>
                                                            )
                                                        )}
                                                        {hasPermission('income', 'delete') && !isClosed && (
                                                            <button className="btn btn-sm btn-light text-danger" title="Delete Income" onClick={() => handleDelete(row.income_id, row.is_active_year, row.academic_year_name)}>
                                                                <i className="bi bi-trash"></i>
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
                <div className="card-footer bg-white py-3 border-top-0 d-flex justify-content-between align-items-center">
                    <span className="text-muted small">Showing {incomes.length} of {pagination.total} entries</span>
                    <nav>
                        <ul className="pagination pagination-sm mb-0">
                            <li className={`page-item ${pagination.page === 1 ? 'disabled' : ''}`}>
                                <button className="page-link border-0 text-dark" onClick={() => setPagination(p => ({ ...p, page: p.page - 1 }))}>
                                    <i className="bi bi-chevron-left"></i>
                                </button>
                            </li>
                            <li className="page-item active">
                                <span className="page-link border-0" style={{ backgroundColor: 'var(--primary-teal)' }}>{pagination.page}</span>
                            </li>
                            <li className={`page-item ${pagination.page >= pagination.totalPages ? 'disabled' : ''}`}>
                                <button className="page-link border-0 text-dark" onClick={() => setPagination(p => ({ ...p, page: p.page + 1 }))}>
                                    <i className="bi bi-chevron-right"></i>
                                </button>
                            </li>
                        </ul>
                    </nav>
                </div>
            </div>

            {showViewModal && selectedIncome && (
                <div className="modal fade show d-block" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
                    <div className="modal-dialog modal-dialog-centered">
                        <div className="modal-content border-0 shadow">
                            <div className="modal-header bg-light">
                                <h5 className="modal-title fw-bold">
                                    <i className="bi bi-cash-stack me-2"></i>Income Details
                                </h5>
                                <button type="button" className="btn-close" onClick={() => setShowViewModal(false)}></button>
                            </div>
                            <div className="modal-body">
                                {selectedIncome.is_active_year === false && (
                                    <div className="alert alert-secondary py-2 px-3 small d-flex align-items-center mb-3">
                                        <i className="bi bi-lock-fill me-2 fs-5"></i>
                                        <span>This income belongs to a closed Fiscal/Academic Year (<strong>{selectedIncome.academic_year_name}</strong>) and is Read-Only.</span>
                                    </div>
                                )}
                                <div className="mb-3">
                                    <label className="text-muted small d-block">Title</label>
                                    <span className="fw-bold fs-5">{selectedIncome.income_title}</span>
                                </div>
                                <div className="row g-3 mb-3">
                                    <div className="col-6">
                                        <label className="text-muted small d-block">Amount</label>
                                        <span className="fw-bold fs-5" style={{ color: '#16a34a' }}>{formatCurrency(selectedIncome.amount)}</span>
                                    </div>
                                    <div className="col-6">
                                        <label className="text-muted small d-block">Head</label>
                                        <span className="badge bg-light text-dark border">{selectedIncome.head_name}</span>
                                    </div>
                                </div>
                                <div className="row g-3 mb-3">
                                    <div className="col-6">
                                        <label className="text-muted small d-block">Date</label>
                                        <span>{new Date(selectedIncome.income_date).toLocaleDateString()}</span>
                                    </div>
                                    <div className="col-6">
                                        <label className="text-muted small d-block">Payment Method</label>
                                        <span>{selectedIncome.payment_method || 'N/A'}</span>
                                    </div>
                                </div>
                                {selectedIncome.received_from && (
                                    <div className="mb-3">
                                        <label className="text-muted small d-block">Received From</label>
                                        <span>{selectedIncome.received_from}</span>
                                    </div>
                                )}
                                {selectedIncome.reference_no && (
                                    <div className="mb-3">
                                        <label className="text-muted small d-block">Reference</label>
                                        <span>{selectedIncome.reference_no}</span>
                                    </div>
                                )}
                                {selectedIncome.description && (
                                    <div className="mb-3">
                                        <label className="text-muted small d-block">Description</label>
                                        <p className="mb-0 bg-light p-2 rounded small">{selectedIncome.description}</p>
                                    </div>
                                )}
                            </div>
                            <div className="modal-footer bg-light">
                                <button type="button" className="btn btn-secondary" onClick={() => setShowViewModal(false)}>Close</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
