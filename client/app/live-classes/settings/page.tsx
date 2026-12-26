'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import PermissionGuard from '@/components/PermissionGuard';
import { liveGet, liveSend, copyText } from '@/components/live/api';
import { showToast } from '@/utils/toastHelper';

type Settings = {
    client_id: string;
    client_secret_set: boolean;
    calendar_api_enabled: boolean;
    google_connected: boolean;
    google_email: string;
    redirect_uri?: string;
    zoom_client_id?: string;
    zoom_client_secret_set?: boolean;
    zoom_connected?: boolean;
    zoom_email?: string;
    zoom_teacher_credential?: boolean;
    zoom_staff_client?: 'web' | 'app';
    zoom_student_client?: 'web' | 'app';
    zoom_parent_live?: boolean;
    zoom_redirect_uri?: string;
    zoom_scopes?: string;
    zoom_can_create?: boolean;
};

function Switch({ on, onClick }: { on: boolean; onClick: () => void }) {
    return (
        <button type="button" className={`lc-switch${on ? ' on' : ''}`} onClick={onClick} aria-pressed={on}>
            <span />
        </button>
    );
}

function SettingsInner() {
    const { user } = useAuth();
    const params = useSearchParams();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [connecting, setConnecting] = useState<'google' | 'zoom' | null>(null);
    const [redirectUri, setRedirectUri] = useState('');
    const [zoomRedirect, setZoomRedirect] = useState('');
    const [form, setForm] = useState({
        client_id: '',
        client_secret: '',
        calendar_api_enabled: false,
        google_connected: false,
        google_email: '',
        client_secret_set: false,
        zoom_client_id: '',
        zoom_client_secret: '',
        zoom_connected: false,
        zoom_email: '',
        zoom_client_secret_set: false,
        zoom_teacher_credential: false,
        zoom_staff_client: 'web' as 'web' | 'app',
        zoom_student_client: 'web' as 'web' | 'app',
        zoom_parent_live: false,
        zoom_scopes: '',
        zoom_can_create: false,
    });

    const apply = (data: Settings) => {
        setRedirectUri(data.redirect_uri || '');
        setZoomRedirect(data.zoom_redirect_uri || '');
        setForm({
            client_id: data.client_id || '',
            client_secret: data.client_secret_set ? '********' : '',
            calendar_api_enabled: !!data.calendar_api_enabled,
            google_connected: !!data.google_connected,
            google_email: data.google_email || '',
            client_secret_set: !!data.client_secret_set,
            zoom_client_id: data.zoom_client_id || '',
            zoom_client_secret: data.zoom_client_secret_set ? '********' : '',
            zoom_connected: !!data.zoom_connected,
            zoom_email: data.zoom_email || '',
            zoom_client_secret_set: !!data.zoom_client_secret_set,
            zoom_teacher_credential: !!data.zoom_teacher_credential,
            zoom_staff_client: data.zoom_staff_client === 'app' ? 'app' : 'web',
            zoom_student_client: data.zoom_student_client === 'app' ? 'app' : 'web',
            zoom_parent_live: !!data.zoom_parent_live,
            zoom_scopes: data.zoom_scopes || '',
            zoom_can_create: !!data.zoom_can_create,
        });
    };

    const load = async () => {
        if (!user?.id) return;
        setLoading(true);
        try {
            apply(await liveGet<Settings>('/live-classes/settings', user.id));
        } catch (e: any) {
            showToast.error(e.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, [user?.id]);

    useEffect(() => {
        const g = params.get('google');
        const z = params.get('zoom');
        if (g === 'connected') showToast.success('Google Calendar connected');
        if (g === 'error') showToast.error(params.get('msg') || 'Google connect failed');
        if (z === 'connected') showToast.success('Zoom access token generated');
        if (z === 'error') showToast.error(params.get('msg') || 'Zoom connect failed');
    }, [params]);

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.id) return;
        setSaving(true);
        try {
            const data = await liveSend<Settings>('/live-classes/settings', 'PUT', user.id, {
                client_id: form.client_id,
                client_secret: form.client_secret.includes('*') ? '' : form.client_secret,
                calendar_api_enabled: form.calendar_api_enabled,
                zoom_client_id: form.zoom_client_id,
                zoom_client_secret: form.zoom_client_secret.includes('*') ? '' : form.zoom_client_secret,
                zoom_teacher_credential: form.zoom_teacher_credential,
                zoom_staff_client: form.zoom_staff_client,
                zoom_student_client: form.zoom_student_client,
                zoom_parent_live: form.zoom_parent_live,
            });
            apply(data);
            showToast.success('Settings saved');
        } catch (err: any) {
            showToast.error(err.message);
        } finally {
            setSaving(false);
        }
    };

    const connect = async (kind: 'google' | 'zoom') => {
        if (!user?.id) return;
        setConnecting(kind);
        try {
            const data = await liveGet<{ url: string; redirect_uri: string }>(
                kind === 'zoom' ? '/live-classes/zoom/connect' : '/live-classes/google/connect',
                user.id
            );
            if (kind === 'zoom' && data.redirect_uri) setZoomRedirect(data.redirect_uri);
            if (kind === 'google' && data.redirect_uri) setRedirectUri(data.redirect_uri);
            if (data.url) window.location.href = data.url;
        } catch (err: any) {
            showToast.error(err.message);
            setConnecting(null);
        }
    };

    const disconnect = async (kind: 'google' | 'zoom') => {
        if (!user?.id) return;
        if (!confirm(kind === 'zoom' ? 'Disconnect Zoom?' : 'Disconnect Google?')) return;
        try {
            await liveSend(kind === 'zoom' ? '/live-classes/zoom/disconnect' : '/live-classes/google/disconnect', 'POST', user.id);
            showToast.success(kind === 'zoom' ? 'Zoom disconnected' : 'Google disconnected');
            load();
        } catch (err: any) {
            showToast.error(err.message);
        }
    };

    if (loading) {
        return (
            <div className="text-center py-5">
                <div className="spinner-border" style={{ color: '#215E61' }} />
            </div>
        );
    }

    return (
        <div className="lc-form-page">
            <div className="lc-form-head">
                <div>
                    <h2>Setting</h2>
                    <p>Connect Google Meet and / or Zoom. Teachers pick either platform when they launch a class.</p>
                </div>
            </div>

            <form onSubmit={save}>
                <div className="lc-card">
                    <div className="lc-card-h">
                        <i className="bi bi-google" style={{ color: '#215E61' }} />
                        <h3>Google Meet</h3>
                    </div>
                    <div className="lc-card-b">
                        <div className="lc-row">
                            <label>API Key</label>
                            <input
                                className="lc-input"
                                value={form.client_id}
                                onChange={e => setForm({ ...form, client_id: e.target.value })}
                                placeholder="xxxxxxxx.apps.googleusercontent.com"
                                autoComplete="off"
                            />
                        </div>
                        <div className="lc-row">
                            <label>API Secret</label>
                            <input
                                className="lc-input"
                                type="password"
                                value={form.client_secret}
                                onChange={e => setForm({ ...form, client_secret: e.target.value })}
                                placeholder="Google OAuth client secret"
                                autoComplete="new-password"
                            />
                        </div>
                        <div className="lc-row">
                            <label>Use Google Calendar Api <span className="req">*</span></label>
                            <div className="lc-radios">
                                <label className="lc-radio">
                                    <input type="radio" name="calendar_api" checked={!form.calendar_api_enabled} onChange={() => setForm({ ...form, calendar_api_enabled: false })} />
                                    Disabled
                                </label>
                                <label className="lc-radio">
                                    <input type="radio" name="calendar_api" checked={form.calendar_api_enabled} onChange={() => setForm({ ...form, calendar_api_enabled: true })} />
                                    Enabled
                                </label>
                            </div>
                        </div>
                        {form.google_connected ? (
                            <p className="lc-ok mt-3 mb-2">Connected{form.google_email ? ` as ${form.google_email}` : ''}.</p>
                        ) : (
                            <p className="lc-warn mt-3 mb-2">Not connected. Save the key, enable Calendar API, then Connect Google.</p>
                        )}
                        {redirectUri && (
                            <div className="lc-linkbox mb-3">
                                <a href={redirectUri}>{redirectUri}</a>
                                <button type="button" className="lc-copy" title="Copy" onClick={async () => { await copyText(redirectUri); showToast.success('Copied'); }}>
                                    <i className="bi bi-clipboard" />
                                </button>
                            </div>
                        )}
                        <div className="d-flex gap-2 flex-wrap">
                            <button type="button" className="lc-btn orange" onClick={() => connect('google')} disabled={connecting === 'google'}>
                                {connecting === 'google' ? 'Opening Google…' : form.google_connected ? 'Reconnect Google' : 'Connect Google'}
                            </button>
                            {form.google_connected && (
                                <button type="button" className="lc-btn danger" onClick={() => disconnect('google')}>Disconnect</button>
                            )}
                        </div>
                    </div>
                </div>

                <div className="lc-card">
                    <div className="lc-card-h">
                        <i className="bi bi-camera-video-fill" style={{ color: '#2D8CFF' }} />
                        <h3>Zoom</h3>
                    </div>
                    <div className="lc-card-b">
                        {!form.zoom_connected && (
                            <div className="lc-info">Access Token not generated, Please authenticate your Account.</div>
                        )}
                        {form.zoom_connected && form.zoom_can_create && (
                            <p className="lc-ok mb-3">Access token generated{form.zoom_email ? ` for ${form.zoom_email}` : ''}. Meeting create is allowed.</p>
                        )}
                        {form.zoom_connected && !form.zoom_can_create && (
                            <div className="lc-info mb-3" style={{ background: '#fff7ed', color: '#c2410c' }}>
                                Token mil gaya lekin <strong>meeting:write:meeting</strong> scope nahi hai. Zoom Marketplace → Scopes mein yeh add karo, Save, phir
                                {' '}<a href="https://marketplace.zoom.us/user/installed" target="_blank" rel="noreferrer">Installed Apps</a> se yeh app Remove karo,
                                yahan Disconnect, phir Get Access Token.
                                {form.zoom_scopes ? ` Current scopes: ${form.zoom_scopes}` : ''}
                            </div>
                        )}
                        <div className="lc-zoom-grid">
                            <div>
                                <div className="lc-row">
                                    <label>Zoom API Key <span className="req">*</span></label>
                                    <input
                                        className="lc-input"
                                        value={form.zoom_client_id}
                                        onChange={e => setForm({ ...form, zoom_client_id: e.target.value })}
                                        placeholder="Zoom OAuth Client ID"
                                        autoComplete="off"
                                    />
                                </div>
                                <div className="lc-row">
                                    <label>Zoom API Secret <span className="req">*</span></label>
                                    <input
                                        className="lc-input"
                                        type="password"
                                        value={form.zoom_client_secret}
                                        onChange={e => setForm({ ...form, zoom_client_secret: e.target.value })}
                                        placeholder="Zoom OAuth Client Secret"
                                        autoComplete="new-password"
                                    />
                                </div>
                                <div className="lc-row">
                                    <label>Teacher Api Credential <span className="req">*</span></label>
                                    <Switch on={form.zoom_teacher_credential} onClick={() => setForm({ ...form, zoom_teacher_credential: !form.zoom_teacher_credential })} />
                                </div>
                                <div className="lc-row">
                                    <label>Use Zoom Client for Staff</label>
                                    <div className="lc-radios">
                                        <label className="lc-radio">
                                            <input type="radio" name="staff_client" checked={form.zoom_staff_client === 'web'} onChange={() => setForm({ ...form, zoom_staff_client: 'web' })} />
                                            Web
                                        </label>
                                        <label className="lc-radio">
                                            <input type="radio" name="staff_client" checked={form.zoom_staff_client === 'app'} onChange={() => setForm({ ...form, zoom_staff_client: 'app' })} />
                                            Zoom App
                                        </label>
                                    </div>
                                </div>
                                <div className="lc-row">
                                    <label>Use Zoom Client for Student</label>
                                    <div className="lc-radios">
                                        <label className="lc-radio">
                                            <input type="radio" name="stu_client" checked={form.zoom_student_client === 'web'} onChange={() => setForm({ ...form, zoom_student_client: 'web' })} />
                                            Web
                                        </label>
                                        <label className="lc-radio">
                                            <input type="radio" name="stu_client" checked={form.zoom_student_client === 'app'} onChange={() => setForm({ ...form, zoom_student_client: 'app' })} />
                                            Zoom App
                                        </label>
                                    </div>
                                </div>
                                <div className="lc-row">
                                    <label>Parent Live Class <span className="req">*</span></label>
                                    <Switch on={form.zoom_parent_live} onClick={() => setForm({ ...form, zoom_parent_live: !form.zoom_parent_live })} />
                                </div>
                            </div>
                            <div className="lc-zoom-side">
                                <div style={{ fontWeight: 900, fontSize: 42, color: '#2D8CFF', letterSpacing: -1, marginBottom: 8 }}>zoom</div>
                                <p className="lc-hint mb-2">Create an OAuth app at <a href="https://marketplace.zoom.us/" target="_blank" rel="noreferrer">marketplace.zoom.us</a>. Add this redirect URI:</p>
                                {zoomRedirect && (
                                    <div className="lc-linkbox mb-3 text-start">
                                        <a href={zoomRedirect}>{zoomRedirect}</a>
                                        <button type="button" className="lc-copy" title="Copy" onClick={async () => { await copyText(zoomRedirect); showToast.success('Copied'); }}>
                                            <i className="bi bi-clipboard" />
                                        </button>
                                    </div>
                                )}
                                <button type="button" className="lc-btn orange" onClick={() => connect('zoom')} disabled={connecting === 'zoom'}>
                                    {connecting === 'zoom' ? 'Opening Zoom…' : 'Get Access Token'}
                                </button>
                                {form.zoom_connected && (
                                    <button type="button" className="lc-btn danger mt-2" onClick={() => disconnect('zoom')}>Disconnect</button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                <div className="lc-actions">
                    <button type="submit" className="lc-btn teal" disabled={saving}>
                        {saving ? 'Saving…' : 'Save'}
                    </button>
                </div>
            </form>
        </div>
    );
}

export default function LiveSettingsPage() {
    return (
        <PermissionGuard module="live.settings">
            <Suspense fallback={<div className="text-center py-5"><div className="spinner-border" style={{ color: '#215E61' }} /></div>}>
                <SettingsInner />
            </Suspense>
        </PermissionGuard>
    );
}
