const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../db');
const { getActorContext } = require('../utils/announcementsEngine');
const { notifyUser } = require('../utils/notify');

const TZ = 'Asia/Karachi';
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const GOOGLE_USERINFO = 'https://www.googleapis.com/oauth2/v2/userinfo';
const SCOPES = [
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

function parseUserId(req) {
    const raw = req.query.user_id || req.body?.user_id || req.headers['x-user-id'];
    const id = parseInt(raw, 10);
    return id || null;
}

async function requireActor(req, res) {
    const userId = parseUserId(req);
    if (!userId) {
        res.status(400).json({ error: 'user_id is required' });
        return null;
    }
    const ctx = await getActorContext(userId, pool);
    if (!ctx || !ctx.isActive) {
        res.status(401).json({ error: 'Invalid or inactive user' });
        return null;
    }
    return ctx;
}

function isLiveLead(ctx) {
    if (!ctx) return false;
    if (ctx.isSuperAdmin || (ctx.roleLevel || 0) >= 75) return true;
    const n = String(ctx.roleName || '').toLowerCase();
    return n.includes('admin') || n.includes('principal') || n.includes('vice') || n.includes('coordinator');
}

function hasLive(ctx, key) {
    if (!ctx) return false;
    if (ctx.isSuperAdmin || (ctx.roleLevel || 0) >= 95) return true;
    const k = String(key).toLowerCase();
    if (ctx.permissions.has(k)) return true;
    if (ctx.permissions.has('live')) return true;
    return ctx.permissions.has(k.split('.')[0]);
}

function intOrNull(v) {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : null;
}

function apiPublicBase(req) {
    if (process.env.API_PUBLIC_URL) return String(process.env.API_PUBLIC_URL).replace(/\/+$/, '');
    const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = req.headers['x-forwarded-host'] || req.get('host');
    return `${proto}://${host}`;
}

function frontendBase(req) {
    const fromQuery = String(req?.query?.origin || req?.body?.origin || '').trim();
    if (fromQuery.startsWith('http')) return fromQuery.replace(/\/+$/, '');
    return String(process.env.FRONTEND_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

function encodeOAuthState(userId, origin) {
    return Buffer.from(JSON.stringify({ u: userId, o: origin, n: crypto.randomBytes(6).toString('hex') })).toString('base64url');
}

function decodeOAuthState(state) {
    try {
        const json = JSON.parse(Buffer.from(String(state || ''), 'base64url').toString('utf8'));
        return { userId: parseInt(json.u, 10), origin: String(json.o || '').replace(/\/+$/, '') };
    } catch {
        const userId = parseInt(String(state || '').split('.')[0], 10);
        return { userId, origin: '' };
    }
}

async function ensureTables() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS live_class_settings (
            id INTEGER PRIMARY KEY DEFAULT 1,
            client_id TEXT,
            client_secret TEXT,
            calendar_api_enabled BOOLEAN DEFAULT FALSE,
            refresh_token TEXT,
            access_token TEXT,
            token_expiry TIMESTAMP,
            google_email TEXT,
            updated_by INTEGER,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO live_class_settings (id) SELECT 1
        WHERE NOT EXISTS (SELECT 1 FROM live_class_settings WHERE id = 1);

        CREATE TABLE IF NOT EXISTS live_classes (
            session_id SERIAL PRIMARY KEY,
            title VARCHAR(240) NOT NULL,
            class_id INTEGER REFERENCES classes(class_id) ON DELETE SET NULL,
            section_id INTEGER REFERENCES sections(section_id) ON DELETE SET NULL,
            subject_id INTEGER REFERENCES subjects(subject_id) ON DELETE SET NULL,
            teacher_employee_id INTEGER REFERENCES employees(employee_id) ON DELETE SET NULL,
            created_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
            launch_mode VARCHAR(20) NOT NULL DEFAULT 'immediate',
            status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
            start_at TIMESTAMP NOT NULL,
            end_at TIMESTAMP,
            duration_minutes INTEGER DEFAULT 40,
            meet_url TEXT,
            google_event_id TEXT,
            closing_remarks TEXT,
            syllabus_covered TEXT,
            class_strength INTEGER,
            attended_count INTEGER,
            ended_at TIMESTAMP,
            cancelled_at TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_live_classes_start ON live_classes(start_at DESC);
        CREATE INDEX IF NOT EXISTS idx_live_classes_teacher ON live_classes(teacher_employee_id, start_at DESC);
        CREATE INDEX IF NOT EXISTS idx_live_classes_status ON live_classes(status);

        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_client_id TEXT;
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_client_secret TEXT;
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_refresh_token TEXT;
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_access_token TEXT;
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_token_expiry TIMESTAMP;
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_email TEXT;
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_teacher_credential BOOLEAN DEFAULT FALSE;
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_staff_client VARCHAR(20) DEFAULT 'web';
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_student_client VARCHAR(20) DEFAULT 'web';
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_parent_live BOOLEAN DEFAULT FALSE;
        ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS provider VARCHAR(20) DEFAULT 'google';
        ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS zoom_meeting_id TEXT;
        ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS host_url TEXT;
        ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_scopes TEXT;
    `);
}

let tablesReady = false;
async function ready() {
    if (tablesReady) return;
    await ensureTables();
    tablesReady = true;
}

router.use(async (_req, _res, next) => {
    try { await ready(); } catch (e) { console.error('live class tables', e.message); }
    next();
});

async function loadSettings() {
    const r = await pool.query(`SELECT * FROM live_class_settings WHERE id = 1`);
    return r.rows[0] || {};
}

function publicSettings(row) {
    const s = row || {};
    return {
        client_id: s.client_id || '',
        client_secret_set: !!s.client_secret,
        calendar_api_enabled: !!s.calendar_api_enabled,
        google_connected: !!s.refresh_token,
        google_email: s.google_email || '',
        zoom_client_id: s.zoom_client_id || '',
        zoom_client_secret_set: !!s.zoom_client_secret,
        zoom_connected: !!s.zoom_refresh_token,
        zoom_email: s.zoom_email || '',
        zoom_teacher_credential: !!s.zoom_teacher_credential,
        zoom_staff_client: s.zoom_staff_client === 'app' ? 'app' : 'web',
        zoom_student_client: s.zoom_student_client === 'app' ? 'app' : 'web',
        zoom_parent_live: !!s.zoom_parent_live,
        google_ready: !!s.calendar_api_enabled && !!s.refresh_token,
        zoom_ready: !!s.zoom_refresh_token,
        zoom_scopes: s.zoom_scopes || '',
        zoom_can_create: hasZoomMeetingScope(parseZoomScopes(s.zoom_access_token, s.zoom_scopes)),
    };
}

function parseZoomScopes(accessToken, scopeStr) {
    const fromStr = String(scopeStr || '').split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
    try {
        const part = String(accessToken || '').split('.')[1];
        if (!part) return fromStr;
        const json = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        const scp = json.scp || json.scope;
        if (Array.isArray(scp)) return scp.map(String);
        if (typeof scp === 'string') return scp.split(/[\s,]+/).filter(Boolean);
    } catch { /* opaque token */ }
    return fromStr;
}

function hasZoomMeetingScope(scopes) {
    return (scopes || []).some((x) => {
        const s = String(x).toLowerCase();
        return s === 'meeting:write:meeting'
            || s === 'meeting:write:meeting:admin'
            || s === 'meeting:write'
            || s === 'meeting:write:admin';
    });
}

async function zoomRevoke(settings) {
    if (!settings.zoom_client_id || !settings.zoom_client_secret) return;
    const token = settings.zoom_access_token || settings.zoom_refresh_token;
    if (!token) return;
    try {
        const basic = Buffer.from(`${settings.zoom_client_id}:${settings.zoom_client_secret}`).toString('base64');
        await fetch('https://zoom.us/oauth/revoke', {
            method: 'POST',
            headers: {
                Authorization: `Basic ${basic}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({ token }),
        });
    } catch { /* ignore */ }
}

function zoomAppJoin(meetingId, password) {
    if (!meetingId) return null;
    const pwd = password ? `&pwd=${encodeURIComponent(password)}` : '';
    return `zoommtg://zoom.us/join?confno=${meetingId}${pwd}`;
}

async function getAccessToken(settings) {
    if (!settings.refresh_token || !settings.client_id || !settings.client_secret) {
        throw new Error('Connect Google in Online Class Settings first');
    }
    const expiry = settings.token_expiry ? new Date(settings.token_expiry).getTime() : 0;
    if (settings.access_token && expiry > Date.now() + 60000) {
        return settings.access_token;
    }
    const body = new URLSearchParams({
        client_id: settings.client_id,
        client_secret: settings.client_secret,
        refresh_token: settings.refresh_token,
        grant_type: 'refresh_token',
    });
    const res = await fetch(GOOGLE_TOKEN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
        throw new Error(data.error_description || data.error || 'Google token refresh failed. Reconnect Google.');
    }
    const tokenExpiry = new Date(Date.now() + (Number(data.expires_in) || 3500) * 1000);
    await pool.query(
        `UPDATE live_class_settings SET access_token = $1, token_expiry = $2, updated_at = NOW() WHERE id = 1`,
        [data.access_token, tokenExpiry]
    );
    return data.access_token;
}

async function createMeetEvent({ title, startAt, endAt, description }) {
    const settings = await loadSettings();
    if (!settings.calendar_api_enabled) {
        throw new Error('Enable Google Calendar API in Online Class Settings');
    }
    const token = await getAccessToken(settings);
    const payload = {
        summary: title,
        description: description || 'Shaheen School live class',
        start: { dateTime: new Date(startAt).toISOString(), timeZone: TZ },
        end: { dateTime: new Date(endAt).toISOString(), timeZone: TZ },
        conferenceData: {
            createRequest: {
                requestId: crypto.randomBytes(16).toString('hex'),
                conferenceSolutionKey: { type: 'hangoutsMeet' },
            },
        },
    };
    const res = await fetch(`${GOOGLE_EVENTS}?conferenceDataVersion=1`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
        throw new Error(data.error?.message || 'Could not create Google Meet. Check Calendar API and reconnect Google.');
    }
    const meetUrl =
        data.hangoutLink
        || data.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri
        || null;
    if (!meetUrl) throw new Error('Google did not return a Meet link. Confirm Calendar API is enabled on the Google Cloud project.');
    return { meetUrl, eventId: data.id };
}

async function getZoomAccessToken(settings) {
    if (!settings.zoom_refresh_token || !settings.zoom_client_id || !settings.zoom_client_secret) {
        throw new Error('Get Zoom Access Token in Online Class Settings first');
    }
    const expiry = settings.zoom_token_expiry ? new Date(settings.zoom_token_expiry).getTime() : 0;
    if (settings.zoom_access_token && expiry > Date.now() + 60000) {
        return settings.zoom_access_token;
    }
    const basic = Buffer.from(`${settings.zoom_client_id}:${settings.zoom_client_secret}`).toString('base64');
    const res = await fetch('https://zoom.us/oauth/token', {
        method: 'POST',
        headers: {
            Authorization: `Basic ${basic}`,
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: settings.zoom_refresh_token,
        }),
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
        throw new Error(data.reason || data.error_description || data.error || 'Zoom token expired. Get Access Token again.');
    }
    const tokenExpiry = new Date(Date.now() + (Number(data.expires_in) || 3500) * 1000);
    await pool.query(
        `UPDATE live_class_settings
         SET zoom_access_token = $1, zoom_token_expiry = $2, zoom_refresh_token = COALESCE($3, zoom_refresh_token),
             zoom_scopes = COALESCE($4, zoom_scopes), updated_at = NOW()
         WHERE id = 1`,
        [data.access_token, tokenExpiry, data.refresh_token || null, data.scope || null]
    );
    return data.access_token;
}

async function createZoomMeeting({ title, startAt, duration, immediate }) {
    const settings = await loadSettings();
    const token = await getZoomAccessToken(settings);
    const scopes = parseZoomScopes(token, settings.zoom_scopes);
    if (!hasZoomMeetingScope(scopes)) {
        throw new Error(
            'Zoom token has no meeting permission. In Zoom Marketplace open Scopes, add "meeting:write:meeting", Save, then in Zoom go to App Marketplace → Manage → Installed Apps and remove this app. After that Disconnect and Get Access Token again.'
        );
    }
    const payload = {
        topic: title.slice(0, 200),
        type: immediate ? 1 : 2,
        duration: Math.max(10, duration || 40),
        timezone: TZ,
        settings: {
            join_before_host: true,
            waiting_room: false,
            host_video: true,
            participant_video: true,
            mute_upon_entry: true,
            approval_type: 2,
        },
    };
    if (!immediate) {
        payload.start_time = new Date(startAt).toISOString();
    }
    let userKey = 'me';
    try {
        const meRes = await fetch('https://api.zoom.us/v2/users/me', {
            headers: { Authorization: `Bearer ${token}` },
        });
        const me = await meRes.json();
        if (meRes.ok && (me.id || me.userId)) userKey = encodeURIComponent(me.id || me.userId);
    } catch { /* use me */ }
    const res = await fetch(`https://api.zoom.us/v2/users/${userKey}/meetings`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
        const msg = data.message || data.reason || 'Could not create Zoom meeting.';
        if (/does not contain scopes/i.test(msg)) {
            throw new Error(
                'Zoom still has the old token without meeting scopes. Add meeting:write:meeting in Marketplace Scopes, remove the app from https://marketplace.zoom.us/user/installed, then Disconnect and Get Access Token again.'
            );
        }
        throw new Error(msg);
    }
    return {
        joinUrl: data.join_url,
        startUrl: data.start_url,
        meetingId: data.id != null ? String(data.id) : null,
        password: data.password || '',
    };
}

function sessionRow(r) {
    if (!r) return r;
    return {
        ...r,
        teacher_name: [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || r.created_by_name || '',
    };
}

const SESSION_SELECT = `
    SELECT lc.*, c.class_name, s.section_name, sub.subject_name,
           e.first_name, e.last_name, u.full_name AS created_by_name
    FROM live_classes lc
    LEFT JOIN classes c ON lc.class_id = c.class_id
    LEFT JOIN sections s ON lc.section_id = s.section_id
    LEFT JOIN subjects sub ON lc.subject_id = sub.subject_id
    LEFT JOIN employees e ON lc.teacher_employee_id = e.employee_id
    LEFT JOIN app_users u ON lc.created_by = u.id
`;

async function classStrength(classId, sectionId) {
    if (!classId) return 0;
    const params = [classId];
    let sql = `SELECT COUNT(*)::int AS n FROM students
               WHERE class_id = $1 AND LOWER(COALESCE(status, 'Active')) = 'active'`;
    if (sectionId) {
        params.push(sectionId);
        sql += ` AND section_id = $2`;
    }
    const r = await pool.query(sql, params);
    return r.rows[0]?.n || 0;
}

async function notifyClassStudents(session, settings) {
    if (!session.class_id) return;
    const cfg = settings || await loadSettings();
    const platform = session.provider === 'zoom' ? 'Zoom' : 'Google Meet';
    const title = 'Live class started';
    const message = `"${session.title}" is live on ${platform}. Tap to join.`;
    let link = session.meet_url || '/live-classes';
    if (session.provider === 'zoom' && cfg.zoom_student_client === 'app' && session.zoom_meeting_id) {
        link = zoomAppJoin(session.zoom_meeting_id) || link;
    }
    const params = [title, message, link, session.class_id];
    let where = `s.class_id = $4 AND LOWER(COALESCE(s.status, 'Active')) = 'active'`;
    if (session.section_id) {
        params.push(session.section_id);
        where += ` AND s.section_id = $${params.length}`;
    }
    await pool.query(
        `INSERT INTO notifications
            (user_id, family_id, student_id, role, required_permission, type, title, message, link, is_read, created_at)
         SELECT s.user_id, NULL, s.student_id, 'student', NULL, 'live_class', $1, $2, $3, FALSE, NOW()
         FROM students s
         WHERE ${where}`,
        params
    );
    if (cfg.zoom_parent_live) {
        const famParams = [title, message, link, session.class_id];
        let famWhere = `s.class_id = $4 AND s.family_id IS NOT NULL AND TRIM(s.family_id) <> '' AND LOWER(COALESCE(s.status, 'Active')) = 'active'`;
        if (session.section_id) {
            famParams.push(session.section_id);
            famWhere += ` AND s.section_id = $${famParams.length}`;
        }
        await pool.query(
            `INSERT INTO notifications
                (user_id, family_id, student_id, role, required_permission, type, title, message, link, is_read, created_at)
             SELECT NULL, s.family_id, s.student_id, 'student', NULL, 'live_class', $1, $2, $3, FALSE, NOW()
             FROM students s
             WHERE ${famWhere}`,
            famParams
        );
    }
}

async function teacherOptions(ctx) {
    if (isLiveLead(ctx)) {
        const classes = await pool.query(`SELECT class_id, class_name FROM classes ORDER BY class_name, class_id`);
        const sections = await pool.query(`SELECT section_id, section_name, class_id FROM sections ORDER BY section_name`);
        const subjects = await pool.query(`
            SELECT sub.subject_id, sub.subject_name, sub.section_id, sec.class_id
            FROM subjects sub
            JOIN sections sec ON sub.section_id = sec.section_id
            ORDER BY sub.subject_name
        `);
        const teachers = await pool.query(`
            SELECT DISTINCT e.employee_id, e.first_name, e.last_name, e.designation
            FROM employees e
            WHERE LOWER(COALESCE(e.status, 'Active')) = 'active'
            ORDER BY e.first_name, e.last_name
        `);
        return {
            classes: classes.rows,
            sections: sections.rows,
            subjects: subjects.rows,
            teachers: teachers.rows.map((t) => ({
                ...t,
                full_name: [t.first_name, t.last_name].filter(Boolean).join(' ').trim(),
            })),
        };
    }
    if (!ctx.employeeId) {
        return { classes: [], sections: [], subjects: [], teachers: [] };
    }
    const classes = await pool.query(
        `SELECT DISTINCT c.class_id, c.class_name
         FROM teacher_class_assignment tca
         JOIN classes c ON c.class_id = tca.class_id
         WHERE tca.employee_id = $1
         UNION
         SELECT DISTINCT c.class_id, c.class_name
         FROM teacher_subject_assignment tsa
         JOIN subjects sub ON sub.subject_id = tsa.subject_id
         JOIN sections sec ON sec.section_id = sub.section_id
         JOIN classes c ON c.class_id = sec.class_id
         WHERE tsa.employee_id = $1
         ORDER BY class_name`,
        [ctx.employeeId]
    );
    const sections = await pool.query(
        `SELECT DISTINCT sec.section_id, sec.section_name, sec.class_id
         FROM teacher_class_assignment tca
         JOIN sections sec ON sec.section_id = tca.section_id OR (tca.section_id IS NULL AND sec.class_id = tca.class_id)
         WHERE tca.employee_id = $1
         UNION
         SELECT DISTINCT sec.section_id, sec.section_name, sec.class_id
         FROM teacher_subject_assignment tsa
         JOIN subjects sub ON sub.subject_id = tsa.subject_id
         JOIN sections sec ON sec.section_id = sub.section_id
         WHERE tsa.employee_id = $1
         ORDER BY section_name`,
        [ctx.employeeId]
    );
    const subjects = await pool.query(
        `SELECT sub.subject_id, sub.subject_name, sub.section_id, sec.class_id
         FROM teacher_subject_assignment tsa
         JOIN subjects sub ON sub.subject_id = tsa.subject_id
         JOIN sections sec ON sec.section_id = sub.section_id
         WHERE tsa.employee_id = $1
         ORDER BY sub.subject_name`,
        [ctx.employeeId]
    );
    return { classes: classes.rows, sections: sections.rows, subjects: subjects.rows, teachers: [] };
}

async function assertCanTeach(ctx, classId, sectionId, subjectId) {
    if (isLiveLead(ctx)) return true;
    if (!ctx.employeeId) throw new Error('Your staff profile is not linked. Ask admin to assign your employee account.');
    const r = await pool.query(
        `SELECT 1
         FROM teacher_class_assignment tca
         WHERE tca.employee_id = $1 AND tca.class_id = $2
           AND ($3::int IS NULL OR tca.section_id IS NULL OR tca.section_id = $3)
         UNION
         SELECT 1
         FROM teacher_subject_assignment tsa
         JOIN subjects sub ON sub.subject_id = tsa.subject_id
         JOIN sections sec ON sec.section_id = sub.section_id
         WHERE tsa.employee_id = $1 AND sec.class_id = $2
           AND ($3::int IS NULL OR sub.section_id = $3)
           AND ($4::int IS NULL OR tsa.subject_id = $4)
         LIMIT 1`,
        [ctx.employeeId, classId, sectionId, subjectId]
    );
    if (!r.rows[0]) throw new Error('You can only create live classes for classes and subjects assigned to you');
    return true;
}

router.get('/settings', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasLive(ctx, 'live.settings') && !isLiveLead(ctx)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const s = await loadSettings();
        const base = apiPublicBase(req);
        res.json({
            ...publicSettings(s),
            redirect_uri: `${base}/live-classes/google/callback`,
            zoom_redirect_uri: `${base}/live-classes/zoom/callback`,
        });
    } catch (err) {
        console.error('GET /live-classes/settings', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.put('/settings', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasLive(ctx, 'live.settings') && !isLiveLead(ctx)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const existing = await loadSettings();
        const clientId = String(req.body.client_id || '').trim();
        let secret = String(req.body.client_secret || '').trim();
        if (!secret || secret.includes('*')) secret = existing.client_secret || '';
        const enabled = req.body.calendar_api_enabled === true || req.body.calendar_api_enabled === 'true';
        const zoomClientId = String(req.body.zoom_client_id != null ? req.body.zoom_client_id : existing.zoom_client_id || '').trim();
        let zoomSecret = String(req.body.zoom_client_secret || '').trim();
        if (!zoomSecret || zoomSecret.includes('*')) zoomSecret = existing.zoom_client_secret || '';
        const staffClient = String(req.body.zoom_staff_client || existing.zoom_staff_client || 'web') === 'app' ? 'app' : 'web';
        const studentClient = String(req.body.zoom_student_client || existing.zoom_student_client || 'web') === 'app' ? 'app' : 'web';
        const teacherCred = req.body.zoom_teacher_credential === true || req.body.zoom_teacher_credential === 'true';
        const parentLive = req.body.zoom_parent_live === true || req.body.zoom_parent_live === 'true';
        await pool.query(
            `UPDATE live_class_settings
             SET client_id = $1, client_secret = $2, calendar_api_enabled = $3,
                 zoom_client_id = $4, zoom_client_secret = $5,
                 zoom_teacher_credential = $6, zoom_staff_client = $7, zoom_student_client = $8, zoom_parent_live = $9,
                 updated_by = $10, updated_at = NOW()
             WHERE id = 1`,
            [clientId || null, secret || null, enabled,
                zoomClientId || null, zoomSecret || null,
                teacherCred, staffClient, studentClient, parentLive, ctx.userId]
        );
        const fresh = await loadSettings();
        const base = apiPublicBase(req);
        res.json({
            ...publicSettings(fresh),
            redirect_uri: `${base}/live-classes/google/callback`,
            zoom_redirect_uri: `${base}/live-classes/zoom/callback`,
        });
    } catch (err) {
        console.error('PUT /live-classes/settings', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/google/connect', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasLive(ctx, 'live.settings') && !isLiveLead(ctx)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const s = await loadSettings();
        if (!s.client_id || !s.client_secret) {
            return res.status(400).json({ error: 'Save API Key and API Secret first' });
        }
        const redirectUri = `${apiPublicBase(req)}/live-classes/google/callback`;
        const state = encodeOAuthState(ctx.userId, frontendBase(req));
        const url = new URL(GOOGLE_AUTH);
        url.searchParams.set('client_id', s.client_id);
        url.searchParams.set('redirect_uri', redirectUri);
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('scope', SCOPES);
        url.searchParams.set('access_type', 'offline');
        url.searchParams.set('prompt', 'consent');
        url.searchParams.set('state', state);
        res.json({ url: url.toString(), redirect_uri: redirectUri });
    } catch (err) {
        console.error('GET /live-classes/google/connect', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/google/callback', async (req, res) => {
    const parsed = decodeOAuthState(req.query.state);
    const front = parsed.origin || frontendBase(req);
    try {
        const { code, error } = req.query;
        if (error) {
            return res.redirect(`${front}/live-classes/settings?google=error&msg=${encodeURIComponent(String(error))}`);
        }
        const userId = parsed.userId;
        if (!code || !userId) {
            return res.redirect(`${front}/live-classes/settings?google=error&msg=${encodeURIComponent('Missing code')}`);
        }
        const s = await loadSettings();
        const redirectUri = `${apiPublicBase(req)}/live-classes/google/callback`;
        const body = new URLSearchParams({
            code: String(code),
            client_id: s.client_id,
            client_secret: s.client_secret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
        });
        const tokenRes = await fetch(GOOGLE_TOKEN, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body,
        });
        const tokens = await tokenRes.json();
        if (!tokenRes.ok || !tokens.refresh_token) {
            const msg = tokens.error_description || 'Google did not return a refresh token. Remove the app from Google Account permissions and connect again.';
            return res.redirect(`${front}/live-classes/settings?google=error&msg=${encodeURIComponent(msg)}`);
        }
        let email = '';
        try {
            const me = await fetch(GOOGLE_USERINFO, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
            const info = await me.json();
            email = info.email || '';
        } catch { /* optional */ }
        const tokenExpiry = new Date(Date.now() + (Number(tokens.expires_in) || 3500) * 1000);
        await pool.query(
            `UPDATE live_class_settings
             SET refresh_token = $1, access_token = $2, token_expiry = $3, google_email = $4, updated_by = $5, updated_at = NOW()
             WHERE id = 1`,
            [tokens.refresh_token, tokens.access_token, tokenExpiry, email || null, userId]
        );
        res.redirect(`${front}/live-classes/settings?google=connected`);
    } catch (err) {
        console.error('GET /live-classes/google/callback', err.message);
        res.redirect(`${front}/live-classes/settings?google=error&msg=${encodeURIComponent(err.message)}`);
    }
});

router.get('/zoom/connect', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasLive(ctx, 'live.settings') && !isLiveLead(ctx)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const s = await loadSettings();
        if (!s.zoom_client_id || !s.zoom_client_secret) {
            return res.status(400).json({ error: 'Save Zoom API Key and API Secret first' });
        }
        const redirectUri = `${apiPublicBase(req)}/live-classes/zoom/callback`;
        const state = encodeOAuthState(ctx.userId, frontendBase(req));
        const url = new URL('https://zoom.us/oauth/authorize');
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('client_id', s.zoom_client_id);
        url.searchParams.set('redirect_uri', redirectUri);
        url.searchParams.set('state', state);
        res.json({ url: url.toString(), redirect_uri: redirectUri });
    } catch (err) {
        console.error('GET /live-classes/zoom/connect', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/zoom/callback', async (req, res) => {
    const parsed = decodeOAuthState(req.query.state);
    const front = parsed.origin || frontendBase(req);
    try {
        const { code, error } = req.query;
        if (error) {
            return res.redirect(`${front}/live-classes/settings?zoom=error&msg=${encodeURIComponent(String(error))}`);
        }
        const userId = parsed.userId;
        if (!code || !userId) {
            return res.redirect(`${front}/live-classes/settings?zoom=error&msg=${encodeURIComponent('Missing code')}`);
        }
        const s = await loadSettings();
        const redirectUri = `${apiPublicBase(req)}/live-classes/zoom/callback`;
        const basic = Buffer.from(`${s.zoom_client_id}:${s.zoom_client_secret}`).toString('base64');
        const tokenRes = await fetch('https://zoom.us/oauth/token', {
            method: 'POST',
            headers: {
                Authorization: `Basic ${basic}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code: String(code),
                redirect_uri: redirectUri,
            }),
        });
        const tokens = await tokenRes.json();
        if (!tokenRes.ok || !tokens.access_token) {
            const msg = tokens.reason || tokens.error_description || tokens.error || 'Zoom did not return an access token.';
            return res.redirect(`${front}/live-classes/settings?zoom=error&msg=${encodeURIComponent(msg)}`);
        }
        let email = '';
        try {
            const me = await fetch('https://api.zoom.us/v2/users/me', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
            const info = await me.json();
            email = info.email || info.user_email || '';
        } catch { /* optional */ }
        const tokenExpiry = new Date(Date.now() + (Number(tokens.expires_in) || 3500) * 1000);
        const granted = parseZoomScopes(tokens.access_token, tokens.scope).join(' ');
        await pool.query(
            `UPDATE live_class_settings
             SET zoom_refresh_token = $1, zoom_access_token = $2, zoom_token_expiry = $3, zoom_email = $4, zoom_scopes = $5, updated_by = $6, updated_at = NOW()
             WHERE id = 1`,
            [tokens.refresh_token || s.zoom_refresh_token || null, tokens.access_token, tokenExpiry, email || null, granted || tokens.scope || null, userId]
        );
        if (!hasZoomMeetingScope(parseZoomScopes(tokens.access_token, tokens.scope))) {
            return res.redirect(`${front}/live-classes/settings?zoom=error&msg=${encodeURIComponent('Token generated but meeting:write:meeting is missing. Add that scope in Zoom Marketplace, remove the app from Installed Apps, then Get Access Token again.')}`);
        }
        res.redirect(`${front}/live-classes/settings?zoom=connected`);
    } catch (err) {
        console.error('GET /live-classes/zoom/callback', err.message);
        res.redirect(`${front}/live-classes/settings?zoom=error&msg=${encodeURIComponent(err.message)}`);
    }
});

router.post('/zoom/disconnect', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasLive(ctx, 'live.settings') && !isLiveLead(ctx)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const existing = await loadSettings();
        await zoomRevoke(existing);
        await pool.query(
            `UPDATE live_class_settings
             SET zoom_refresh_token = NULL, zoom_access_token = NULL, zoom_token_expiry = NULL, zoom_email = NULL, zoom_scopes = NULL, updated_by = $1, updated_at = NOW()
             WHERE id = 1`,
            [ctx.userId]
        );
        res.json({ ok: true });
    } catch (err) {
        console.error('POST /live-classes/zoom/disconnect', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/google/disconnect', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasLive(ctx, 'live.settings') && !isLiveLead(ctx)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        await pool.query(
            `UPDATE live_class_settings
             SET refresh_token = NULL, access_token = NULL, token_expiry = NULL, google_email = NULL, updated_by = $1, updated_at = NOW()
             WHERE id = 1`,
            [ctx.userId]
        );
        res.json({ ok: true });
    } catch (err) {
        console.error('POST /live-classes/google/disconnect', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/meta', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasLive(ctx, 'live.classes') && !hasLive(ctx, 'live.create') && !isLiveLead(ctx) && (ctx.roleLevel || 0) < 50) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const opts = await teacherOptions(ctx);
        const settings = publicSettings(await loadSettings());
        res.json({
            ...opts,
            lead: isLiveLead(ctx),
            employee_id: ctx.employeeId,
            settings,
        });
    } catch (err) {
        console.error('GET /live-classes/meta', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (ctx.isStudent) {
            if (!ctx.classId) return res.json({ rows: [], stats: { total: 0, live_now: 0, scheduled: 0, ended: 0, strength: 0, attended: 0 }, lead: false });
        } else if (!hasLive(ctx, 'live.classes') && !isLiveLead(ctx) && (ctx.roleLevel || 0) < 50) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const lead = isLiveLead(ctx);
        const params = [];
        const where = ['1=1'];
        if (ctx.isStudent) {
            params.push(ctx.classId);
            where.push(`lc.class_id = $${params.length}`);
            if (ctx.sectionId) {
                params.push(ctx.sectionId);
                where.push(`lc.section_id = $${params.length}`);
            }
            where.push(`lc.status IN ('live', 'scheduled')`);
        } else if (!lead) {
            if (ctx.employeeId) {
                params.push(ctx.employeeId, ctx.userId);
                where.push(`(lc.teacher_employee_id = $${params.length - 1} OR lc.created_by = $${params.length})`);
            } else {
                params.push(ctx.userId);
                where.push(`lc.created_by = $${params.length}`);
            }
        }
        const teacherId = intOrNull(req.query.teacher_id);
        if (lead && teacherId) {
            params.push(teacherId);
            where.push(`lc.teacher_employee_id = $${params.length}`);
        }
        const classId = intOrNull(req.query.class_id);
        if (classId) {
            params.push(classId);
            where.push(`lc.class_id = $${params.length}`);
        }
        const status = String(req.query.status || '').trim();
        if (['scheduled', 'live', 'ended', 'cancelled'].includes(status)) {
            params.push(status);
            where.push(`lc.status = $${params.length}`);
        }
        if (req.query.from) {
            params.push(req.query.from);
            where.push(`lc.start_at >= $${params.length}::date`);
        }
        if (req.query.to) {
            params.push(req.query.to);
            where.push(`lc.start_at < ($${params.length}::date + INTERVAL '1 day')`);
        }
        const q = String(req.query.q || '').trim();
        if (q) {
            params.push(`%${q}%`);
            where.push(`(lc.title ILIKE $${params.length} OR c.class_name ILIKE $${params.length} OR sub.subject_name ILIKE $${params.length})`);
        }
        const rows = await pool.query(
            `${SESSION_SELECT} WHERE ${where.join(' AND ')} ORDER BY lc.start_at DESC LIMIT 400`,
            params
        );
        const statsRes = await pool.query(
            `SELECT
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE lc.status = 'live')::int AS live_now,
                COUNT(*) FILTER (WHERE lc.status = 'scheduled')::int AS scheduled,
                COUNT(*) FILTER (WHERE lc.status = 'ended')::int AS ended,
                COALESCE(SUM(lc.class_strength), 0)::int AS strength,
                COALESCE(SUM(lc.attended_count), 0)::int AS attended
             FROM live_classes lc
             LEFT JOIN classes c ON lc.class_id = c.class_id
             LEFT JOIN subjects sub ON lc.subject_id = sub.subject_id
             WHERE ${where.join(' AND ')}`,
            params
        );
        res.json({ rows: rows.rows.map(sessionRow), stats: statsRes.rows[0], lead });
    } catch (err) {
        console.error('GET /live-classes', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const r = await pool.query(`${SESSION_SELECT} WHERE lc.session_id = $1`, [req.params.id]);
        if (!r.rows[0]) return res.status(404).json({ error: 'Not found' });
        const row = r.rows[0];
        const lead = isLiveLead(ctx);
        if (ctx.isStudent) {
            if (Number(row.class_id) !== Number(ctx.classId)) return res.status(403).json({ error: 'Forbidden' });
            if (ctx.sectionId && Number(row.section_id) !== Number(ctx.sectionId)) return res.status(403).json({ error: 'Forbidden' });
        } else if (!lead && Number(row.created_by) !== Number(ctx.userId) && Number(row.teacher_employee_id) !== Number(ctx.employeeId)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        res.json(sessionRow(row));
    } catch (err) {
        console.error('GET /live-classes/:id', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasLive(ctx, 'live.create') && !isLiveLead(ctx) && (ctx.roleLevel || 0) < 50) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const b = req.body || {};
        const classId = intOrNull(b.class_id);
        const sectionId = intOrNull(b.section_id);
        const subjectId = intOrNull(b.subject_id);
        if (!classId || !sectionId) return res.status(400).json({ error: 'Select class and section' });
        await assertCanTeach(ctx, classId, sectionId, subjectId);

        const launchMode = String(b.launch_mode || 'immediate') === 'scheduled' ? 'scheduled' : 'immediate';
        const duration = Math.max(10, intOrNull(b.duration_minutes) || 40);
        let startAt = new Date();
        if (launchMode === 'scheduled') {
            if (!b.start_at) return res.status(400).json({ error: 'Choose a start date and time' });
            startAt = new Date(b.start_at);
            if (Number.isNaN(startAt.getTime())) return res.status(400).json({ error: 'Invalid start time' });
        }
        const endAt = new Date(startAt.getTime() + duration * 60000);

        const classRow = await pool.query(`SELECT class_name FROM classes WHERE class_id = $1`, [classId]);
        const secRow = await pool.query(`SELECT section_name FROM sections WHERE section_id = $1`, [sectionId]);
        const subRow = subjectId
            ? await pool.query(`SELECT subject_name FROM subjects WHERE subject_id = $1`, [subjectId])
            : { rows: [] };
        const title = String(b.title || '').trim()
            || [subRow.rows[0]?.subject_name, classRow.rows[0]?.class_name, secRow.rows[0]?.section_name].filter(Boolean).join(' · ')
            || 'Live class';

        let teacherId = intOrNull(b.teacher_employee_id) || ctx.employeeId;
        if (!isLiveLead(ctx)) teacherId = ctx.employeeId;

        const settings = await loadSettings();
        const provider = String(b.provider || 'google').toLowerCase() === 'zoom' ? 'zoom' : 'google';
        let meetUrl = null;
        let hostUrl = null;
        let googleEventId = null;
        let zoomMeetingId = null;

        if (provider === 'zoom') {
            if (!settings.zoom_refresh_token) {
                return res.status(400).json({ error: 'Get Zoom Access Token in Online Class Settings before launching a Zoom class' });
            }
            const zoom = await createZoomMeeting({
                title,
                startAt,
                duration,
                immediate: launchMode === 'immediate',
            });
            meetUrl = (settings.zoom_student_client === 'app' && zoom.meetingId)
                ? (zoomAppJoin(zoom.meetingId, zoom.password) || zoom.joinUrl)
                : zoom.joinUrl;
            hostUrl = zoom.startUrl;
            zoomMeetingId = zoom.meetingId;
        } else {
            if (!settings.calendar_api_enabled || !settings.refresh_token) {
                return res.status(400).json({ error: 'Connect Google Calendar in Online Class Settings before launching a Meet class' });
            }
            const meet = await createMeetEvent({
                title,
                startAt,
                endAt,
                description: `${title}\nClass: ${classRow.rows[0]?.class_name || ''} ${secRow.rows[0]?.section_name || ''}`,
            });
            meetUrl = meet.meetUrl;
            googleEventId = meet.eventId;
        }

        const strength = await classStrength(classId, sectionId);
        const status = launchMode === 'immediate' ? 'live' : 'scheduled';
        const ins = await pool.query(
            `INSERT INTO live_classes
                (title, class_id, section_id, subject_id, teacher_employee_id, created_by,
                 launch_mode, status, start_at, end_at, duration_minutes, meet_url, google_event_id, class_strength,
                 provider, zoom_meeting_id, host_url)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
             RETURNING session_id`,
            [title, classId, sectionId, subjectId, teacherId, ctx.userId,
                launchMode, status, startAt, endAt, duration, meetUrl, googleEventId, strength,
                provider, zoomMeetingId, hostUrl]
        );
        const full = await pool.query(`${SESSION_SELECT} WHERE lc.session_id = $1`, [ins.rows[0].session_id]);
        const row = full.rows[0];
        if (status === 'live') {
            try { await notifyClassStudents(row); } catch (e) { console.error('live notify', e.message); }
        }
        res.json(sessionRow(row));
    } catch (err) {
        console.error('POST /live-classes', err.message);
        res.status(400).json({ error: err.message || 'Server Error' });
    }
});

router.post('/:id/start', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const existing = await pool.query(`SELECT * FROM live_classes WHERE session_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        const doc = existing.rows[0];
        const lead = isLiveLead(ctx);
        if (!lead && Number(doc.created_by) !== Number(ctx.userId) && Number(doc.teacher_employee_id) !== Number(ctx.employeeId)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (!['scheduled', 'live'].includes(doc.status)) {
            return res.status(400).json({ error: 'This class cannot be started' });
        }
        await pool.query(
            `UPDATE live_classes SET status = 'live', start_at = CASE WHEN start_at > NOW() THEN NOW() ELSE start_at END, updated_at = NOW()
             WHERE session_id = $1`,
            [req.params.id]
        );
        const full = await pool.query(`${SESSION_SELECT} WHERE lc.session_id = $1`, [req.params.id]);
        try { await notifyClassStudents(full.rows[0]); } catch (e) { console.error('live start notify', e.message); }
        res.json(sessionRow(full.rows[0]));
    } catch (err) {
        console.error('POST /live-classes/:id/start', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/:id/end', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const existing = await pool.query(`SELECT * FROM live_classes WHERE session_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        const doc = existing.rows[0];
        const lead = isLiveLead(ctx);
        if (!lead && Number(doc.created_by) !== Number(ctx.userId) && Number(doc.teacher_employee_id) !== Number(ctx.employeeId)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (doc.status === 'cancelled') return res.status(400).json({ error: 'This class was cancelled' });
        const remarks = String(req.body?.closing_remarks || '').trim();
        const syllabus = String(req.body?.syllabus_covered || '').trim();
        if (!remarks) return res.status(400).json({ error: 'Add closing remarks before ending the class' });
        let attended = intOrNull(req.body?.attended_count);
        if (attended == null) return res.status(400).json({ error: 'Enter how many students attended' });
        if (attended < 0) attended = 0;
        let strength = intOrNull(req.body?.class_strength);
        if (strength == null) strength = doc.class_strength || await classStrength(doc.class_id, doc.section_id);
        if (attended > strength && strength > 0) attended = strength;
        await pool.query(
            `UPDATE live_classes
             SET status = 'ended', closing_remarks = $2, syllabus_covered = $3,
                 attended_count = $4, class_strength = $5, ended_at = NOW(), updated_at = NOW()
             WHERE session_id = $1`,
            [req.params.id, remarks, syllabus || null, attended, strength]
        );
        if (doc.created_by && Number(doc.created_by) !== Number(ctx.userId)) {
            try {
                await notifyUser(doc.created_by, {
                    type: 'live_class',
                    title: 'Live class closed',
                    message: `"${doc.title}" was closed. Attendance ${attended} of ${strength}.`,
                    link: '/live-classes',
                });
            } catch { /* optional */ }
        }
        const full = await pool.query(`${SESSION_SELECT} WHERE lc.session_id = $1`, [req.params.id]);
        res.json(sessionRow(full.rows[0]));
    } catch (err) {
        console.error('POST /live-classes/:id/end', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/:id/cancel', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const existing = await pool.query(`SELECT * FROM live_classes WHERE session_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        const doc = existing.rows[0];
        const lead = isLiveLead(ctx);
        if (!lead && Number(doc.created_by) !== Number(ctx.userId) && Number(doc.teacher_employee_id) !== Number(ctx.employeeId)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (doc.status === 'ended') return res.status(400).json({ error: 'Ended classes cannot be cancelled' });
        await pool.query(
            `UPDATE live_classes SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW() WHERE session_id = $1`,
            [req.params.id]
        );
        const full = await pool.query(`${SESSION_SELECT} WHERE lc.session_id = $1`, [req.params.id]);
        res.json(sessionRow(full.rows[0]));
    } catch (err) {
        console.error('POST /live-classes/:id/cancel', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

module.exports = router;
