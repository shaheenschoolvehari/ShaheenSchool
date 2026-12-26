'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';

interface Head {
    head_id: number;
    head_name: string;
}

interface IncomeFormData {
    head_id: string;
    income_title: string;
    amount: string;
    income_date: string;
    payment_method: string;
    reference_no: string;
    received_from: string;
    description: string;
}

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

export default function AddIncomePage() {
    const router = useRouter();
    const { hasPermission } = useAuth();
    const [heads, setHeads] = useState<Head[]>([]);
    const [formData, setFormData] = useState<IncomeFormData>({
        head_id: '',
        income_title: '',
        amount: '',
        income_date: new Date().toISOString().split('T')[0],
        payment_method: '',
        reference_no: '',
        received_from: '',
        description: ''
    });
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [activeYearName, setActiveYearName] = useState('');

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
            if (data?.year_name) setActiveYearName(data.year_name);
        } catch (err) {
            console.error('Failed to fetch active academic year', err);
        }
    };

    const fetchHeads = async () => {
        try {
            const response = await fetch(`${API}/income-heads/active`);
            const data = await response.json();
            setHeads(Array.isArray(data) ? data : []);
        } catch (err) {
            console.error('Failed to fetch income heads');
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setLoading(true);

        try {
            const response = await fetch(`${API}/incomes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...formData,
                    amount: parseFloat(formData.amount)
                })
            });

            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Failed to add income');
            router.push('/income/list');
        } catch (err: any) {
            setError(err.message);
            setLoading(false);
        }
    };

    const handleChange = (field: keyof IncomeFormData, value: string) => {
        setFormData({ ...formData, [field]: value });
    };

    return (
        <div className="container-fluid p-2 p-sm-3 p-md-4 animate__animated animate__fadeIn">
            <div className="row justify-content-center">
                <div className="col-12 col-lg-8">
                    <div className="d-flex flex-column flex-sm-row justify-content-between align-items-start align-items-sm-center gap-3 mb-3 mb-md-4">
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                            <h2 className="fw-bold mb-0" style={{ color: 'var(--primary-dark)', fontSize: 'clamp(1.3rem, 3vw, 1.75rem)' }}>
                                <i className="bi bi-plus-circle me-2"></i>Add New Income
                            </h2>
                            <span className="badge rounded-pill bg-light text-dark border">
                                Academic Year: {activeYearName || '—'}
                            </span>
                        </div>
                        <button
                            className="btn btn-secondary-custom shadow-sm d-flex align-items-center"
                            onClick={() => router.push('/income/list')}
                        >
                            <i className="bi bi-arrow-left me-2"></i> Back to List
                        </button>
                    </div>

                    <div className="card shadow-lg border-0 animate__animated animate__fadeInUp" style={{ borderRadius: 16, overflow: 'hidden' }}>
                        <div className="card-body p-3 p-sm-4 p-md-5 position-relative" style={{ borderTop: '5px solid #16a34a' }}>
                            {error && (
                                <div className="alert alert-danger d-flex align-items-center mb-4 animate__animated animate__headShake" role="alert">
                                    <i className="bi bi-exclamation-triangle-fill me-2"></i>
                                    <div>{error}</div>
                                </div>
                            )}

                            <form onSubmit={handleSubmit} className="row g-3 g-md-4">
                                <h5 className="text-muted border-bottom pb-2 mb-3">
                                    <i className="bi bi-info-circle me-2"></i>Basic Information
                                </h5>

                                <div className="col-md-6">
                                    <label className="form-label fw-bold small text-muted">Income Title <span className="text-danger">*</span></label>
                                    <div className="input-group">
                                        <span className="input-group-text bg-light"><i className="bi bi-type"></i></span>
                                        <input
                                            type="text"
                                            className="form-control"
                                            value={formData.income_title}
                                            onChange={(e) => handleChange('income_title', e.target.value)}
                                            placeholder="e.g. Annual Day Donation"
                                            required
                                        />
                                    </div>
                                </div>

                                <div className="col-md-6">
                                    <label className="form-label fw-bold small text-muted">Income Head <span className="text-danger">*</span></label>
                                    <div className="input-group">
                                        <span className="input-group-text bg-light"><i className="bi bi-tag"></i></span>
                                        <select
                                            className="form-select"
                                            value={formData.head_id}
                                            onChange={(e) => handleChange('head_id', e.target.value)}
                                            required
                                        >
                                            <option value="">Select Head</option>
                                            {heads.map(h => (
                                                <option key={h.head_id} value={h.head_id}>{h.head_name}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                <div className="col-md-6">
                                    <label className="form-label fw-bold small text-muted">Amount <span className="text-danger">*</span></label>
                                    <div className="input-group">
                                        <span className="input-group-text bg-light fw-bold">PKR</span>
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            className="form-control"
                                            value={formData.amount}
                                            onKeyDown={e => ['e', 'E', '+', '-'].includes(e.key) && e.preventDefault()}
                                            onChange={(e) => handleChange('amount', e.target.value)}
                                            placeholder="0.00"
                                            required
                                        />
                                    </div>
                                </div>

                                <div className="col-md-6">
                                    <label className="form-label fw-bold small text-muted">Date <span className="text-danger">*</span></label>
                                    <div className="input-group">
                                        <span className="input-group-text bg-light"><i className="bi bi-calendar-event"></i></span>
                                        <input
                                            type="date"
                                            className="form-control"
                                            value={formData.income_date}
                                            onChange={(e) => handleChange('income_date', e.target.value)}
                                            required
                                        />
                                    </div>
                                </div>

                                <h5 className="text-muted border-bottom pb-2 mb-3 mt-4">
                                    <i className="bi bi-cash-stack me-2"></i>Receipt Details
                                </h5>

                                <div className="col-md-6">
                                    <label className="form-label fw-bold small text-muted">Payment Method</label>
                                    <select
                                        className="form-select"
                                        value={formData.payment_method}
                                        onChange={(e) => handleChange('payment_method', e.target.value)}
                                    >
                                        <option value="">Select Method</option>
                                        <option value="Cash">Cash</option>
                                        <option value="Bank Transfer">Bank Transfer</option>
                                        <option value="Check">Check</option>
                                        <option value="Online">Online</option>
                                    </select>
                                </div>

                                <div className="col-md-6">
                                    <label className="form-label fw-bold small text-muted">Received From</label>
                                    <input
                                        type="text"
                                        className="form-control"
                                        value={formData.received_from}
                                        onChange={(e) => handleChange('received_from', e.target.value)}
                                        placeholder="Donor, sponsor or source"
                                    />
                                </div>

                                <div className="col-md-6">
                                    <label className="form-label fw-bold small text-muted">Reference No</label>
                                    <input
                                        type="text"
                                        className="form-control"
                                        value={formData.reference_no}
                                        onChange={(e) => handleChange('reference_no', e.target.value)}
                                        placeholder="Cheque / transaction ID"
                                    />
                                </div>

                                <div className="col-12">
                                    <label className="form-label fw-bold small text-muted">Description/Notes</label>
                                    <textarea
                                        className="form-control"
                                        rows={3}
                                        value={formData.description}
                                        onChange={(e) => handleChange('description', e.target.value)}
                                        placeholder="Additional details about this income..."
                                    ></textarea>
                                </div>

                                <div className="col-12 mt-5 d-flex justify-content-end gap-3">
                                    <button
                                        type="button"
                                        className="btn btn-secondary-custom px-4"
                                        onClick={() => router.push('/income/list')}
                                    >
                                        Cancel
                                    </button>
                                    {hasPermission('income', 'write') && (
                                        <button
                                            type="submit"
                                            className="btn btn-primary-custom px-5 shadow-sm"
                                            disabled={loading}
                                        >
                                            {loading ? (
                                                <>
                                                    <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>
                                                    Saving...
                                                </>
                                            ) : (
                                                <>
                                                    <i className="bi bi-check-lg me-2"></i> Save Income
                                                </>
                                            )}
                                        </button>
                                    )}
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
