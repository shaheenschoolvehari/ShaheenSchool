'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'react-toastify';
import { useAuth } from '@/contexts/AuthContext';

const API = (process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com').replace(/\/+$/, '');

type QrSettings = {
    qr_auto_attendance: boolean;
    qr_allow_gun: boolean;
    qr_allow_camera: boolean;
    qr_camera_facing: 'environment' | 'user';
};

export default function QrAttendanceSettingsPage() {
    const { hasPermission } = useAuth();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [activeYear, setActiveYear] = useState<string>('');
    const [form, setForm] = useState<QrSettings>({
        qr_auto_attendance: true,
        qr_allow_gun: true,
        qr_allow_camera: true,
        qr_camera_facing: 'environment'
    });

    useEffect(() => {
        (async () => {
            try {
                const [setRes, yearRes] = await Promise.all([
                    fetch(`${API}/attendance/settings`),
                    fetch(`${API}/attendance/academic-years`).catch(() => null)
                ]);
                if (setRes.ok) {
                    const data = await setRes.json();
                    const s = data.settings || {};
                    setForm({
                        qr_auto_attendance: s.qr_auto_attendance !== false,
                        qr_allow_gun: s.qr_allow_gun !== false,
                        qr_allow_camera: s.qr_allow_camera !== false,
                        qr_camera_facing: s.qr_camera_facing === 'user' ? 'user' : 'environment'
                    });
                }
                if (yearRes && yearRes.ok) {
                    const y = await yearRes.json();
                    const act = y?.active_year || (Array.isArray(y?.years) ? y.years.find((r: any) => r.is_active) : null);
                    if (act?.year_name) setActiveYear(act.year_name);
                }
            } catch {
                toast.error('Failed to load QR attendance settings');
            } finally {
                setLoading(false);
            }
        })();
    }, []);

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.qr_allow_gun && !form.qr_allow_camera) {
            toast.error('Select at least one scanner device type.');
            return;
        }
        setSaving(true);
        try {
            const res = await fetch(`${API}/attendance/settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(form)
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to save');
            toast.success('QR attendance settings saved');
        } catch (err: any) {
            toast.error(err.message || 'Failed to save settings');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="container-fluid px-3 px-md-4 py-3 animate__animated animate__fadeIn">
            <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-4">
                <div>
                    <div className="d-flex align-items-center gap-2 mb-1">
                        <Link href="/attendance/settings" className="text-muted small text-decoration-none">
                            <i className="bi bi-arrow-left me-1" /> Settings
                        </Link>
                    </div>
                    <h2 className="fw-bold mb-1" style={{ color: 'var(--primary-dark)' }}>
                        <i className="bi bi-qr-code-scan me-2" style={{ color: 'var(--accent-orange)' }} />
                        QR Code Attendance Setting
                    </h2>
                    <div className="d-flex align-items-center gap-2 flex-wrap">
                        <p className="text-muted mb-0 small">Configure auto-marking, scanner gun / camera, and which camera is used on scan.</p>
                        {activeYear && (
                            <span className="badge rounded-pill border px-3 py-1 fw-semibold" style={{ color: 'var(--primary-dark)' }}>
                                Academic Year: <strong>{activeYear}</strong>
                            </span>
                        )}
                    </div>
                </div>
                <Link href="/attendance/scan" className="btn btn-primary-custom shadow-sm">
                    <i className="bi bi-upc-scan me-2" /> Open Scan Page
                </Link>
            </div>

            <div className="card border-0 shadow-sm rounded-4" style={{ maxWidth: 820 }}>
                <div className="card-body p-4 p-md-5">
                    {loading ? (
                        <div className="text-center py-5"><div className="spinner-border" style={{ color: 'var(--primary-teal)' }} /></div>
                    ) : (
                        <form onSubmit={save}>
                            <div className="row g-4 align-items-center mb-4 pb-3 border-bottom">
                                <div className="col-12 col-md-4">
                                    <label className="fw-bold mb-0" style={{ color: 'var(--primary-dark)' }}>
                                        Auto Attendance <span className="text-danger">*</span>
                                    </label>
                                    <div className="text-muted small">On scan, verify the ID and mark attendance immediately</div>
                                </div>
                                <div className="col-12 col-md-8">
                                    <div className="form-check form-switch">
                                        <input
                                            className="form-check-input"
                                            type="checkbox"
                                            role="switch"
                                            id="qrAuto"
                                            checked={form.qr_auto_attendance}
                                            onChange={e => setForm({ ...form, qr_auto_attendance: e.target.checked })}
                                            style={{ width: 46, height: 24, cursor: 'pointer' }}
                                        />
                                        <label className="form-check-label fw-semibold ms-2" htmlFor="qrAuto">
                                            {form.qr_auto_attendance ? 'Enabled' : 'Confirm before marking'}
                                        </label>
                                    </div>
                                </div>
                            </div>

                            <div className="row g-4 align-items-start mb-4 pb-3 border-bottom">
                                <div className="col-12 col-md-4">
                                    <label className="fw-bold mb-0" style={{ color: 'var(--primary-dark)' }}>
                                        Scanner Device Type <span className="text-danger">*</span>
                                    </label>
                                    <div className="text-muted small">Gun uses this system GPS. Camera / phone / webcam captures that device GPS.</div>
                                </div>
                                <div className="col-12 col-md-8">
                                    <div className="form-check mb-2">
                                        <input
                                            className="form-check-input"
                                            type="checkbox"
                                            id="qrGun"
                                            checked={form.qr_allow_gun}
                                            onChange={e => setForm({ ...form, qr_allow_gun: e.target.checked })}
                                        />
                                        <label className="form-check-label" htmlFor="qrGun">
                                            Sensor-based device like a scanning gun
                                        </label>
                                    </div>
                                    <div className="form-check">
                                        <input
                                            className="form-check-input"
                                            type="checkbox"
                                            id="qrCam"
                                            checked={form.qr_allow_camera}
                                            onChange={e => setForm({ ...form, qr_allow_camera: e.target.checked })}
                                        />
                                        <label className="form-check-label" htmlFor="qrCam">
                                            Camera-based device, like a mobile phone or webcam
                                        </label>
                                    </div>
                                </div>
                            </div>

                            <div className="row g-4 align-items-center mb-4">
                                <div className="col-12 col-md-4">
                                    <label className="fw-bold mb-0" style={{ color: 'var(--primary-dark)' }}>
                                        Select Camera <span className="text-danger">*</span>
                                    </label>
                                    <div className="text-muted small">Used when camera scanning is enabled</div>
                                </div>
                                <div className="col-12 col-md-8">
                                    <div className="d-flex flex-wrap gap-3">
                                        <div className="form-check">
                                            <input
                                                className="form-check-input"
                                                type="radio"
                                                name="facing"
                                                id="camBack"
                                                disabled={!form.qr_allow_camera}
                                                checked={form.qr_camera_facing === 'environment'}
                                                onChange={() => setForm({ ...form, qr_camera_facing: 'environment' })}
                                            />
                                            <label className="form-check-label" htmlFor="camBack">Primary (Back)</label>
                                        </div>
                                        <div className="form-check">
                                            <input
                                                className="form-check-input"
                                                type="radio"
                                                name="facing"
                                                id="camFront"
                                                disabled={!form.qr_allow_camera}
                                                checked={form.qr_camera_facing === 'user'}
                                                onChange={() => setForm({ ...form, qr_camera_facing: 'user' })}
                                            />
                                            <label className="form-check-label" htmlFor="camFront">Secondary (Front)</label>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {hasPermission('attendance', 'write') && (
                                <div className="pt-3">
                                    <button type="submit" className="btn btn-primary-custom px-5" disabled={saving}>
                                        {saving ? <span className="spinner-border spinner-border-sm me-2" /> : <i className="bi bi-check2 me-2" />}
                                        Save
                                    </button>
                                </div>
                            )}
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
}
