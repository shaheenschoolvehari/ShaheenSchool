'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';

interface Head {
    head_id: number;
    head_name: string;
    description: string;
    is_active: boolean;
}

const API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

export default function IncomeHeadsPage() {
    const [heads, setHeads] = useState<Head[]>([]);
    const [showModal, setShowModal] = useState(false);
    const [editMode, setEditMode] = useState(false);
    const [currentHead, setCurrentHead] = useState<Head>({
        head_id: 0,
        head_name: '',
        description: '',
        is_active: true
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const { hasPermission } = useAuth();

    useEffect(() => {
        fetchHeads();
    }, []);

    const fetchHeads = async () => {
        try {
            const response = await fetch(`${API}/income-heads`);
            const data = await response.json();
            setHeads(Array.isArray(data) ? data : []);
            setLoading(false);
        } catch {
            setError('Failed to fetch income heads');
            setLoading(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');

        try {
            const url = editMode
                ? `${API}/income-heads/${currentHead.head_id}`
                : `${API}/income-heads`;

            const response = await fetch(url, {
                method: editMode ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    head_name: currentHead.head_name,
                    description: currentHead.description,
                    is_active: currentHead.is_active
                })
            });

            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Failed to save income head');

            setShowModal(false);
            fetchHeads();
            resetForm();
        } catch (err: any) {
            setError(err.message);
        }
    };

    const handleEdit = (head: Head) => {
        setCurrentHead(head);
        setEditMode(true);
        setShowModal(true);
    };

    const handleDelete = async (id: number) => {
        if (!confirm('Are you sure you want to delete this income head?')) return;
        try {
            const response = await fetch(`${API}/income-heads/${id}`, { method: 'DELETE' });
            const data = await response.json();
            if (!response.ok) {
                alert(data.error);
                return;
            }
            fetchHeads();
        } catch {
            alert('Failed to delete income head');
        }
    };

    const resetForm = () => {
        setCurrentHead({ head_id: 0, head_name: '', description: '', is_active: true });
        setEditMode(false);
        setError('');
    };

    const closeModal = () => {
        setShowModal(false);
        resetForm();
    };

    return (
        <div className="container-fluid p-2 p-sm-3 p-md-4 animate__animated animate__fadeIn">
            <style jsx>{`
                @media (max-width: 575.98px) {
                    .heads-table { min-width: 500px; }
                }
            `}</style>

            <div className="d-flex flex-column flex-sm-row justify-content-between align-items-start align-items-sm-center gap-3 mb-3 mb-md-4">
                <div>
                    <h2 className="fw-bold mb-1" style={{ color: 'var(--primary-dark)', fontSize: 'clamp(1.3rem, 3vw, 1.75rem)' }}>
                        <i className="bi bi-tags me-2" style={{ color: 'var(--accent-orange)' }}></i> Income Heads
                    </h2>
                    <div className="text-muted small">Define inflow categories used on Add Income and reports</div>
                </div>
                {hasPermission('income', 'write') && (
                    <button
                        className="btn btn-primary-custom shadow-sm d-flex align-items-center gap-2"
                        onClick={() => setShowModal(true)}
                    >
                        <i className="bi bi-plus-lg"></i> Add New Head
                    </button>
                )}
            </div>

            <div className="card shadow-md border-0" style={{ borderRadius: 16 }}>
                <div className="card-body p-0">
                    <div className="table-responsive">
                        <table className="table table-hover align-middle mb-0 heads-table">
                            <thead className="bg-light">
                                <tr>
                                    <th className="ps-4 py-3 text-secondary">Head Name</th>
                                    <th className="py-3 text-secondary">Description</th>
                                    <th className="py-3 text-secondary">Status</th>
                                    <th className="pe-4 py-3 text-end text-secondary">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading ? (
                                    <tr><td colSpan={4} className="text-center py-5">
                                        <div className="spinner-border text-primary" role="status"></div>
                                    </td></tr>
                                ) : heads.length === 0 ? (
                                    <tr><td colSpan={4} className="text-center py-5 text-muted">No income heads found</td></tr>
                                ) : (
                                    heads.map((head) => (
                                        <tr key={head.head_id}>
                                            <td className="ps-4 fw-bold text-dark">{head.head_name}</td>
                                            <td className="text-muted small">{head.description || '-'}</td>
                                            <td>
                                                <span className={`badge rounded-pill ${head.is_active ? 'bg-success' : 'bg-secondary'}`}>
                                                    {head.is_active ? 'Active' : 'Inactive'}
                                                </span>
                                            </td>
                                            <td className="pe-4 text-end">
                                                {hasPermission('income', 'write') && (
                                                    <button
                                                        className="btn btn-sm btn-light text-primary me-2"
                                                        onClick={() => handleEdit(head)}
                                                        title="Edit"
                                                    >
                                                        <i className="bi bi-pencil"></i>
                                                    </button>
                                                )}
                                                {hasPermission('income', 'delete') && (
                                                    <button
                                                        className="btn btn-sm btn-light text-danger"
                                                        onClick={() => handleDelete(head.head_id)}
                                                        title="Delete"
                                                    >
                                                        <i className="bi bi-trash"></i>
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {showModal && (
                <>
                    <div className="modal-backdrop fade show"></div>
                    <div className="modal fade show d-block animate__animated animate__fadeInDown" tabIndex={-1} role="dialog">
                        <div className="modal-dialog modal-dialog-centered">
                            <div className="modal-content border-0 shadow-lg">
                                <div className="modal-header text-white" style={{ backgroundColor: 'var(--primary-dark)' }}>
                                    <h5 className="modal-title">
                                        {editMode ? 'Edit Income Head' : 'Add New Income Head'}
                                    </h5>
                                    <button type="button" className="btn-close btn-close-white" onClick={closeModal}></button>
                                </div>
                                <div className="modal-body p-4">
                                    {error && <div className="alert alert-danger">{error}</div>}
                                    <form onSubmit={handleSubmit}>
                                        <div className="mb-3">
                                            <label className="form-label fw-bold small text-muted">Head Name <span className="text-danger">*</span></label>
                                            <input
                                                type="text"
                                                className="form-control"
                                                value={currentHead.head_name}
                                                onChange={(e) => setCurrentHead({ ...currentHead, head_name: e.target.value })}
                                                required
                                                placeholder="e.g. Donations"
                                            />
                                        </div>
                                        <div className="mb-3">
                                            <label className="form-label fw-bold small text-muted">Description</label>
                                            <textarea
                                                className="form-control"
                                                rows={3}
                                                value={currentHead.description}
                                                onChange={(e) => setCurrentHead({ ...currentHead, description: e.target.value })}
                                                placeholder="Optional description..."
                                            ></textarea>
                                        </div>
                                        <div className="mb-3 form-check">
                                            <input
                                                type="checkbox"
                                                className="form-check-input"
                                                id="isActiveHead"
                                                checked={currentHead.is_active}
                                                onChange={(e) => setCurrentHead({ ...currentHead, is_active: e.target.checked })}
                                            />
                                            <label className="form-check-label" htmlFor="isActiveHead">Active Head</label>
                                        </div>
                                        <div className="d-flex justify-content-end gap-2 mt-4">
                                            <button type="button" className="btn btn-light" onClick={closeModal}>Cancel</button>
                                            {hasPermission('income', 'write') && <button type="submit" className="btn btn-primary-custom px-4">Save Head</button>}
                                        </div>
                                    </form>
                                </div>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
