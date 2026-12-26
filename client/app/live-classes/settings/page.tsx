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
};

function SettingsInner() {
    const { user } = useAuth();
    const params = useSearchParams();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [connecting, setConnecting] = useState(false);
    const [redirectUri, setRedirectUri] = useState('');
    const [form, setForm] = useState({
        client_id: '',
        client_secret: '',
        calendar_api_enabled: false,
        google_connected: false,
        google_email: '',
        client_secret_set: false,
    });

    const load = async () => {
        if (!user?.id) return;
        setLoading(true);
        try {
            const data = await liveGet<Settings>('/live-classes/settings', user.id);
            setRedirectUri(data.redirect_uri || '');
            setForm({
                client_id: data.client_id || '',
                client_secret: data.client_secret_set ? '********' : '',
                calendar_api_enabled: !!data.calendar_api_enabled,
                google_connected: !!data.google_connected,
                google_email: data.google_email || '',
                client_secret_set: !!data.client_secret_set,
            });
        } catch (e: any) {
            showToast.error(e.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, [user?.id]);

    useEffect(() => {
        const g = params.get('google');
        if (g === 'connected') showToast.success('Google Calendar connected');
        if (g === 'error') showToast.error(params.get('msg') || 'Google connect failed');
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
            });
            setForm(prev => ({
                ...prev,
                client_id: data.client_id || '',
                client_secret: data.client_secret_set ? '********' : '',
                calendar_api_enabled: !!data.calendar_api_enabled,
                google_connected: !!data.google_connected,
                google_email: data.google_email || '',
                client_secret_set: !!data.client_secret_set,
            }));
            showToast.success('Settings saved');
        } catch (err: any) {
            showToast.error(err.message);
        } finally {
            setSaving(false);
        }
    };

    const connect = async () => {
        if (!user?.id) return;
        setConnecting(true);
        try {
            const data = await liveGet<{ url: string; redirect_uri: string }>('/live-classes/google/connect', user.id);
            if (data.redirect_uri) setRedirectUri(data.redirect_uri);
            if (data.url) window.location.href = data.url;
        } catch (err: any) {
            showToast.error(err.message);
            setConnecting(false);
        }
    };

    const disconnect = async () => {
        if (!user?.id) return;
        if (!confirm('Disconnect the school Google account? New Meet links cannot be created until you reconnect.')) return;
        try {
            await liveSend('/live-classes/google/disconnect', 'POST', user.id);
            showToast.success('Google disconnected');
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
                    <p>Google Meet credentials for school-wide live classes. Do not share the API secret.</p>
                </div>
            </div>

            <form onSubmit={save}>
                <div className="lc-card">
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
                                    <input
                                        type="radio"
                                        name="calendar_api"
                                        checked={!form.calendar_api_enabled}
                                        onChange={() => setForm({ ...form, calendar_api_enabled: false })}
                                    />
                                    Disabled
                                </label>
                                <label className="lc-radio">
                                    <input
                                        type="radio"
                                        name="calendar_api"
                                        checked={form.calendar_api_enabled}
                                        onChange={() => setForm({ ...form, calendar_api_enabled: true })}
                                    />
                                    Enabled
                                </label>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="lc-card">
                    <div className="lc-card-h">
                        <i className="bi bi-google" style={{ color: '#215E61' }} />
                        <h3>Google account</h3>
                    </div>
                    <div className="lc-card-b">
                        {form.google_connected ? (
                            <p className="lc-ok mb-3">
                                Connected{form.google_email ? ` as ${form.google_email}` : ''}. Meet links will be created on this Calendar.
                            </p>
                        ) : (
                            <p className="lc-warn mb-3">Not connected. Enable Calendar API, save the key, then connect a school Google account.</p>
                        )}
                        <p className="lc-hint mb-3">
                            In Google Cloud, create an OAuth Web client, enable Calendar API, and add this redirect URI:
                        </p>
                        {redirectUri && (
                            <div className="lc-linkbox mb-3">
                                <a href={redirectUri}>{redirectUri}</a>
                                <button type="button" className="lc-copy" title="Copy" onClick={async () => {
                                    await copyText(redirectUri);
                                    showToast.success('Redirect URI copied');
                                }}>
                                    <i className="bi bi-clipboard" />
                                </button>
                            </div>
                        )}
                        <div className="d-flex gap-2 flex-wrap">
                            <button type="button" className="lc-btn orange" onClick={connect} disabled={connecting}>
                                {connecting ? 'Opening Google…' : form.google_connected ? 'Reconnect Google' : 'Connect Google'}
                            </button>
                            {form.google_connected && (
                                <button type="button" className="lc-btn danger" onClick={disconnect}>Disconnect</button>
                            )}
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
