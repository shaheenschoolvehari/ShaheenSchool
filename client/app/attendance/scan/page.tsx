'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { captureScanLocation, locationErrorMessage } from '@/utils/geoLocation';

const API = (process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com').replace(/\/+$/, '');

type QrSettings = {
    qr_auto_attendance: boolean;
    qr_allow_gun: boolean;
    qr_allow_camera: boolean;
    qr_camera_facing: 'environment' | 'user';
};

type Person = {
    kind: 'student' | 'staff';
    id: number;
    name: string;
    extra?: string;
    photo?: string | null;
    class_name?: string;
    section_name?: string;
    admission_no?: string;
    designation?: string;
    already_marked?: boolean;
    session?: string;
};

type LogItem = {
    at: string;
    ok: boolean;
    title: string;
    detail: string;
};

export default function QrAttendanceScanPage() {
    const { user } = useAuth();
    const videoRef = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const gunInputRef = useRef<HTMLInputElement>(null);
    const gunBuffer = useRef('');
    const lastCodeRef = useRef({ code: '', at: 0 });
    const busyRef = useRef(false);

    const [settings, setSettings] = useState<QrSettings | null>(null);
    const [camError, setCamError] = useState('');
    const [locError, setLocError] = useState('');
    const [busy, setBusy] = useState(false);
    const [pending, setPending] = useState<{ person: Person; scanner_type: 'camera' | 'gun' } | null>(null);
    const [flash, setFlash] = useState<{ type: 'success' | 'danger' | 'warning'; msg: string } | null>(null);
    const [logs, setLogs] = useState<LogItem[]>([]);
    const [gunArmed, setGunArmed] = useState(true);

    const showFlash = (type: 'success' | 'danger' | 'warning', msg: string) => {
        setFlash({ type, msg });
        setTimeout(() => setFlash(null), 4500);
    };

    const pushLog = (item: LogItem) => {
        setLogs(prev => [item, ...prev].slice(0, 12));
    };

    useEffect(() => {
        fetch(`${API}/attendance/settings`)
            .then(r => r.json())
            .then(d => {
                const s = d.settings || {};
                setSettings({
                    qr_auto_attendance: s.qr_auto_attendance !== false,
                    qr_allow_gun: s.qr_allow_gun !== false,
                    qr_allow_camera: s.qr_allow_camera !== false,
                    qr_camera_facing: s.qr_camera_facing === 'user' ? 'user' : 'environment'
                });
            })
            .catch(() => setSettings({
                qr_auto_attendance: true,
                qr_allow_gun: true,
                qr_allow_camera: true,
                qr_camera_facing: 'environment'
            }));
    }, []);

    const stopCamera = () => {
        streamRef.current?.getTracks().forEach(t => t.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
    };

    const startCamera = useCallback(async (facing: 'environment' | 'user') => {
        stopCamera();
        setCamError('');
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: facing } },
                audio: false
            });
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play().catch(() => { });
            }
        } catch {
            setCamError('Camera could not be started. Allow camera permission, or use a scanning gun.');
        }
    }, []);

    useEffect(() => {
        if (settings?.qr_allow_camera) startCamera(settings.qr_camera_facing);
        else stopCamera();
        return () => stopCamera();
    }, [settings?.qr_allow_camera, settings?.qr_camera_facing, startCamera]);

    useEffect(() => {
        if (!settings?.qr_allow_camera) return;
        let cancelled = false;
        let raf = 0;
        const Detector = typeof window !== 'undefined' ? (window as any).BarcodeDetector : null;
        if (!Detector) {
            setCamError(prev => prev || 'This browser has no QR camera detector. Use Chrome/Edge, the mobile app, or a scanning gun.');
            return;
        }
        const detector = new Detector({ formats: ['qr_code'] });
        const tick = async () => {
            if (cancelled) return;
            const video = videoRef.current;
            if (video && video.readyState >= 2) {
                try {
                    const codes = await detector.detect(video);
                    const raw = codes?.[0]?.rawValue;
                    if (raw) handleRaw(String(raw), 'camera');
                } catch { /* keep looping */ }
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => {
            cancelled = true;
            cancelAnimationFrame(raf);
        };
    }, [settings?.qr_allow_camera]);

    useEffect(() => {
        const focusGun = () => {
            if (settings?.qr_allow_gun && gunArmed) gunInputRef.current?.focus();
        };
        focusGun();
        const t = setInterval(focusGun, 1200);
        return () => clearInterval(t);
    }, [settings?.qr_allow_gun, gunArmed]);

    const requireLocation = async () => {
        setLocError('');
        try {
            return await captureScanLocation();
        } catch (err: any) {
            const msg = locationErrorMessage(err?.message || 'LOCATION_UNAVAILABLE');
            setLocError(msg);
            showFlash('danger', msg);
            throw err;
        }
    };

    const lookup = async (code: string) => {
        const res = await fetch(`${API}/attendance/qr/lookup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'QR could not be verified');
        return data.person as Person;
    };

    const mark = async (person: Person, scanner_type: 'camera' | 'gun') => {
        const loc = await requireLocation();
        const res = await fetch(`${API}/attendance/qr/scan`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                kind: person.kind,
                id: person.id,
                scanner_type,
                latitude: loc.latitude,
                longitude: loc.longitude,
                accuracy: loc.accuracy,
                location_label: loc.location_label,
                user_id: user?.id,
                employee_id: user?.employee_id
            })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to mark attendance');
        return data;
    };

    const handleRaw = async (code: string, scanner_type: 'camera' | 'gun') => {
        const cleaned = String(code || '').trim();
        if (!cleaned || cleaned.length < 3) return;
        const now = Date.now();
        if (lastCodeRef.current.code === cleaned && now - lastCodeRef.current.at < 3500) return;
        if (busyRef.current) return;
        lastCodeRef.current = { code: cleaned, at: now };
        busyRef.current = true;
        setBusy(true);
        try {
            const person = await lookup(cleaned);
            if (settings?.qr_auto_attendance) {
                const result = await mark(person, scanner_type);
                const msg = result.message || `${person.name} marked ${result.session || 'Present'}`;
                showFlash(result.already_marked ? 'warning' : 'success', msg);
                pushLog({ at: new Date().toLocaleTimeString(), ok: true, title: person.name, detail: msg });
            } else {
                setPending({ person, scanner_type });
                showFlash('warning', `${person.name} verified. Confirm to mark attendance.`);
            }
        } catch (err: any) {
            const msg = err?.message === 'LOCATION_DENIED' || err?.message === 'LOCATION_UNAVAILABLE'
                ? locationErrorMessage(err.message)
                : (err.message || 'Scan failed');
            showFlash('danger', msg);
            pushLog({ at: new Date().toLocaleTimeString(), ok: false, title: 'Scan failed', detail: msg });
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    };

    const confirmPending = async () => {
        if (!pending) return;
        busyRef.current = true;
        setBusy(true);
        try {
            const result = await mark(pending.person, pending.scanner_type);
            const msg = result.message || `${pending.person.name} marked`;
            showFlash(result.already_marked ? 'warning' : 'success', msg);
            pushLog({ at: new Date().toLocaleTimeString(), ok: true, title: pending.person.name, detail: msg });
            setPending(null);
        } catch (err: any) {
            const msg = err?.message === 'LOCATION_DENIED' || err?.message === 'LOCATION_UNAVAILABLE'
                ? locationErrorMessage(err.message)
                : (err.message || 'Failed to mark');
            showFlash('danger', msg);
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    };

    const onGunKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!settings?.qr_allow_gun) return;
        if (e.key === 'Enter') {
            e.preventDefault();
            const value = gunBuffer.current || (e.target as HTMLInputElement).value;
            gunBuffer.current = '';
            (e.target as HTMLInputElement).value = '';
            handleRaw(value, 'gun');
            return;
        }
        if (e.key.length === 1) gunBuffer.current += e.key;
    };

    return (
        <div className="container-fluid px-3 px-md-4 py-3 animate__animated animate__fadeIn">
            <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-4">
                <div>
                    <h2 className="fw-bold mb-1" style={{ color: 'var(--primary-dark)' }}>
                        <i className="bi bi-qr-code-scan me-2" style={{ color: 'var(--accent-orange)' }} />
                        QR Attendance Scan
                    </h2>
                    <p className="text-muted mb-0 small">
                        Scan student or staff ID card. Location is required — camera/phone uses this device GPS; a scanning gun uses this system GPS.
                    </p>
                </div>
                <Link href="/attendance/settings/qr" className="btn btn-secondary-custom">
                    <i className="bi bi-sliders me-2" /> QR Settings
                </Link>
            </div>

            {flash && (
                <div className={`alert alert-${flash.type === 'success' ? 'success' : flash.type === 'warning' ? 'warning' : 'danger'} rounded-3 d-flex align-items-center gap-2`}>
                    <i className={`bi ${flash.type === 'success' ? 'bi-check-circle-fill' : 'bi-exclamation-triangle-fill'}`} />
                    <span>{flash.msg}</span>
                </div>
            )}
            {locError && (
                <div className="alert alert-danger rounded-3">
                    <i className="bi bi-geo-alt-fill me-2" />{locError}
                </div>
            )}

            <div className="row g-4">
                <div className="col-12 col-lg-7">
                    <div className="card border-0 shadow-sm rounded-4 overflow-hidden">
                        <div className="card-body p-0 position-relative" style={{ background: '#111' }}>
                            {settings?.qr_allow_camera ? (
                                <video ref={videoRef} muted playsInline autoPlay className="w-100" style={{ minHeight: 280, maxHeight: 420, objectFit: 'cover' }} />
                            ) : (
                                <div className="d-flex flex-column align-items-center justify-content-center text-white py-5" style={{ minHeight: 280 }}>
                                    <i className="bi bi-upc-scan" style={{ fontSize: 48, color: 'var(--accent-orange)' }} />
                                    <div className="mt-3 fw-semibold">Gun / HID scanner mode</div>
                                    <div className="small text-white-50">Focus stays on the scan field. Pull the trigger on the gun.</div>
                                </div>
                            )}
                            {busy && (
                                <div className="position-absolute top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center" style={{ background: 'rgba(0,0,0,0.35)' }}>
                                    <div className="spinner-border text-light" />
                                </div>
                            )}
                        </div>
                        {camError && settings?.qr_allow_camera && (
                            <div className="px-3 py-2 small text-danger bg-white">{camError}</div>
                        )}
                    </div>

                    {settings?.qr_allow_gun && (
                        <div className="card border-0 shadow-sm rounded-4 mt-3">
                            <div className="card-body">
                                <label className="form-label fw-bold small text-muted text-uppercase">Scanning gun input</label>
                                <input
                                    ref={gunInputRef}
                                    className="form-control form-control-lg"
                                    placeholder="Ready for gun / keyboard wedge…"
                                    onKeyDown={onGunKey}
                                    onFocus={() => setGunArmed(true)}
                                    autoComplete="off"
                                />
                                <div className="form-text">HID guns type the QR then Enter. This system location will be stored with the attendance.</div>
                            </div>
                        </div>
                    )}
                </div>

                <div className="col-12 col-lg-5">
                    {pending && (
                        <div className="card border-0 shadow-sm rounded-4 mb-3" style={{ borderTop: '4px solid var(--accent-orange)' }}>
                            <div className="card-body">
                                <div className="small text-muted text-uppercase fw-bold mb-1">Verified</div>
                                <h4 className="fw-bold mb-1" style={{ color: 'var(--primary-dark)' }}>{pending.person.name}</h4>
                                <div className="text-muted small mb-3">
                                    {pending.person.kind === 'student'
                                        ? `${pending.person.class_name || ''} ${pending.person.section_name || ''} · ${pending.person.admission_no || ''}`
                                        : pending.person.designation || 'Staff'}
                                </div>
                                <div className="d-flex gap-2">
                                    <button className="btn btn-primary-custom" disabled={busy} onClick={confirmPending}>
                                        Confirm &amp; Mark
                                    </button>
                                    <button className="btn btn-light border" onClick={() => setPending(null)}>Cancel</button>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="card border-0 shadow-sm rounded-4">
                        <div className="card-header bg-white border-0 pt-3">
                            <span className="fw-bold" style={{ color: 'var(--primary-dark)' }}>Recent scans</span>
                        </div>
                        <div className="card-body pt-0">
                            {logs.length === 0 ? (
                                <div className="text-muted small py-3">No scans yet today on this station.</div>
                            ) : logs.map((l, i) => (
                                <div key={i} className="d-flex gap-2 py-2 border-bottom">
                                    <i className={`bi ${l.ok ? 'bi-check-circle-fill text-success' : 'bi-x-circle-fill text-danger'} mt-1`} />
                                    <div>
                                        <div className="fw-semibold" style={{ color: 'var(--primary-dark)' }}>{l.title}</div>
                                        <div className="small text-muted">{l.at} · {l.detail}</div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
