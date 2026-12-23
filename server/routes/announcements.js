const express = require('express');
const router = express.Router();
const pool = require('../db');
const {
    getActorContext,
    isBroadcaster,
    audienceMatchSql,
    normalizeAudience,
    audienceHasTargets,
    assertAudienceAllowed,
    saveTargets,
    previewAudience,
    publishAnnouncementRow,
    formatAudienceSummary,
    stripHtml,
    sanitizeAnnouncementHtml,
} = require('../utils/announcementsEngine');

const VALID_PRIORITIES = ['info', 'normal', 'important', 'urgent'];
const VALID_CATEGORIES = ['general', 'notice', 'info', 'alert', 'urgent', 'emergency', 'reminder', 'academic', 'exam', 'event', 'holiday', 'fee', 'circular'];
const VALID_PUBLISH_MODES = ['now', 'scheduled', 'draft'];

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
    const ctx = await getActorContext(userId, pool, {
        studentId: req.query.student_id || req.body?.student_id,
        familyId: req.query.family_id || req.body?.family_id,
    });
    if (!ctx || !ctx.isActive) {
        res.status(401).json({ error: 'Invalid or inactive user' });
        return null;
    }
    return ctx;
}

function canManageAll(ctx) {
    return ctx.isSuperAdmin || ctx.roleLevel >= 90 || ctx.permissions.has('announcements.manage');
}

function canWrite(ctx) {
    if (ctx.isStudent) return false;
    return canManageAll(ctx) || ctx.permissions.has('announcements.create') || ctx.permissions.has('announcements');
}

function canReadModule(ctx) {
    if (ctx.isStudent) return false;
    return canManageAll(ctx) || ctx.permissions.has('announcements.list') || ctx.permissions.has('announcements') || ctx.permissions.has('announcements.create');
}

function parseDate(value) {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
}

function computeStatus({ publish_mode, scheduled_at, starts_at, ends_at }) {
    const now = new Date();
    if (publish_mode === 'draft') return 'draft';
    if (publish_mode === 'scheduled') {
        if (scheduled_at && scheduled_at > now) return 'scheduled';
        return 'published';
    }
    if (ends_at && ends_at < now) return 'expired';
    if (starts_at && starts_at > now) return 'scheduled';
    return 'published';
}

async function loadTargets(announcementId) {
    const res = await pool.query(
        `SELECT t.*,
                r.role_name,
                d.department_name,
                c.class_name,
                sec.section_name,
                TRIM(COALESCE(s.first_name, '') || ' ' || COALESCE(s.last_name, '')) AS student_name,
                u.full_name AS user_name
         FROM announcement_targets t
         LEFT JOIN app_roles r ON t.role_id = r.id
         LEFT JOIN departments d ON t.department_id = d.department_id
         LEFT JOIN classes c ON t.class_id = c.class_id
         LEFT JOIN sections sec ON t.section_id = sec.section_id
         LEFT JOIN students s ON t.student_id = s.student_id
         LEFT JOIN app_users u ON t.user_id = u.id
         WHERE t.announcement_id = $1
         ORDER BY t.target_id`,
        [announcementId]
    );
    return res.rows;
}

function toAudiencePayload(targets) {
    const audience = { presets: [], role_ids: [], department_ids: [], classes: [], student_ids: [], user_ids: [] };
    for (const t of targets) {
        if (['all_school', 'all_staff', 'all_students'].includes(t.target_type)) audience.presets.push(t.target_type);
        else if (t.target_type === 'role' && t.role_id) audience.role_ids.push(t.role_id);
        else if (t.target_type === 'department' && t.department_id) audience.department_ids.push(t.department_id);
        else if (t.target_type === 'class' || t.target_type === 'section') {
            audience.classes.push({ class_id: t.class_id, section_id: t.section_id || null, class_name: t.class_name, section_name: t.section_name });
        } else if (t.target_type === 'student' && t.student_id) audience.student_ids.push(t.student_id);
        else if (t.target_type === 'user' && t.user_id) audience.user_ids.push(t.user_id);
    }
    return audience;
}

function decorateAnnouncement(row, targets) {
    return {
        ...row,
        targets,
        audience: toAudiencePayload(targets),
        audience_summary: formatAudienceSummary(targets),
    };
}

async function assertTeacherStudents(ctx, studentIds) {
    if (isBroadcaster(ctx) || !studentIds.length) return { ok: true };
    if (!ctx.assignedClasses.length) return { ok: false, error: 'No classes assigned to you.' };
    const classIds = [...new Set(ctx.assignedClasses.map((c) => c.class_id))];
    const sectionIds = ctx.assignedClasses.map((c) => c.section_id).filter(Boolean);
    const res = await pool.query(
        `SELECT student_id, class_id, section_id FROM students WHERE student_id = ANY($1::int[])`,
        [studentIds]
    );
    for (const s of res.rows) {
        const inClass = classIds.includes(s.class_id);
        const sectionOk = !s.section_id || sectionIds.length === 0 || sectionIds.includes(s.section_id) ||
            ctx.assignedClasses.some((c) => c.class_id === s.class_id && (!c.section_id || c.section_id === s.section_id));
        if (!inClass || !sectionOk) {
            return { ok: false, error: 'You can only pick students from your assigned classes.' };
        }
    }
    return { ok: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /announcements/audience-options
// ─────────────────────────────────────────────────────────────────────────────
router.get('/audience-options', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;

        const broad = isBroadcaster(ctx);
        const [rolesRes, deptsRes, classesRes] = await Promise.all([
            broad
                ? pool.query(`SELECT id, role_name, role_level, dashboard_access FROM app_roles ORDER BY role_level DESC, role_name`)
                : Promise.resolve({ rows: [] }),
            broad
                ? pool.query(`SELECT department_id, department_name FROM departments ORDER BY department_name`)
                : ctx.departmentId
                    ? pool.query(`SELECT department_id, department_name FROM departments WHERE department_id = $1`, [ctx.departmentId])
                    : Promise.resolve({ rows: [] }),
            broad
                ? pool.query(
                    `SELECT c.class_id, c.class_name, sec.section_id, sec.section_name
                     FROM classes c
                     LEFT JOIN sections sec ON sec.class_id = c.class_id
                     ORDER BY c.class_name, sec.section_name`
                )
                : Promise.resolve({ rows: ctx.assignedClasses }),
        ]);

        const classMap = new Map();
        const classRows = broad ? classesRes.rows : ctx.assignedClasses;
        for (const row of classRows) {
            if (!classMap.has(row.class_id)) {
                classMap.set(row.class_id, { class_id: row.class_id, class_name: row.class_name, sections: [] });
            }
            if (row.section_id) {
                const bucket = classMap.get(row.class_id);
                if (!bucket.sections.some((s) => s.section_id === row.section_id)) {
                    bucket.sections.push({ section_id: row.section_id, section_name: row.section_name });
                }
            }
        }

        res.json({
            scope: broad ? 'admin' : (ctx.assignedClasses.length ? 'teacher' : 'staff'),
            can_target_roles: broad,
            can_target_departments: broad || !!ctx.departmentId,
            can_target_all_school: broad,
            can_target_all_staff: !ctx.isStudent,
            can_target_all_students: broad,
            can_target_classes: broad || ctx.assignedClasses.length > 0,
            can_target_students: broad || ctx.assignedClasses.length > 0,
            can_target_users: true,
            roles: rolesRes.rows,
            departments: deptsRes.rows,
            classes: Array.from(classMap.values()),
            assigned_class_count: ctx.assignedClasses.length,
            actor: {
                user_id: ctx.userId,
                full_name: ctx.fullName,
                role_name: ctx.roleName,
                role_level: ctx.roleLevel,
                employee_id: ctx.employeeId,
            },
        });
    } catch (err) {
        console.error('audience-options error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /announcements/people-search
// ─────────────────────────────────────────────────────────────────────────────
router.get('/people-search', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const q = String(req.query.q || '').trim();
        const kind = String(req.query.kind || 'all').toLowerCase();
        if (q.length < 2) return res.json({ students: [], staff: [] });
        const like = `%${q}%`;
        const broad = isBroadcaster(ctx);

        let students = [];
        if (kind === 'all' || kind === 'student') {
            const params = [like];
            let sql = `
                SELECT s.student_id, s.user_id, s.family_id, s.admission_no,
                       TRIM(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')) AS full_name,
                       c.class_name, sec.section_name, s.class_id, s.section_id
                FROM students s
                LEFT JOIN classes c ON s.class_id = c.class_id
                LEFT JOIN sections sec ON s.section_id = sec.section_id
                WHERE LOWER(COALESCE(s.status, 'Active')) = 'active'
                  AND (
                    s.first_name ILIKE $1 OR s.last_name ILIKE $1
                    OR (s.first_name || ' ' || COALESCE(s.last_name,'')) ILIKE $1
                    OR s.admission_no ILIKE $1
                    OR s.father_name ILIKE $1
                  )`;
            if (!broad) {
                if (!ctx.assignedClasses.length) {
                    students = [];
                } else {
                    const classIds = [...new Set(ctx.assignedClasses.map((c) => c.class_id))];
                    params.push(classIds);
                    sql += ` AND s.class_id = ANY($2::int[])`;
                    const pairs = ctx.assignedClasses.filter((c) => c.section_id);
                    if (pairs.length) {
                        sql += ` AND (
                            s.section_id IS NULL OR s.section_id = ANY(
                                SELECT x.section_id FROM teacher_class_assignment x WHERE x.employee_id = $3
                                UNION
                                SELECT y.section_id FROM attendance_coordinator_assignments y WHERE y.employee_id = $3
                            )
                        )`;
                        params.push(ctx.employeeId);
                    }
                    sql += ' ORDER BY s.first_name LIMIT 20';
                    students = (await pool.query(sql, params)).rows;
                }
            } else {
                sql += ' ORDER BY s.first_name LIMIT 20';
                students = (await pool.query(sql, params)).rows;
            }
        }

        let staff = [];
        if ((kind === 'all' || kind === 'staff') && !ctx.isStudent) {
            const staffRes = await pool.query(
                `SELECT u.id AS user_id, u.full_name, r.role_name, e.employee_id, d.department_name, e.designation
                 FROM app_users u
                 LEFT JOIN app_roles r ON u.role_id = r.id
                 LEFT JOIN employees e ON e.app_user_id = u.id
                 LEFT JOIN departments d ON e.department_id = d.department_id
                 WHERE u.is_active = TRUE
                   AND LOWER(COALESCE(r.dashboard_access, '')) <> 'student'
                   AND LOWER(COALESCE(r.role_name, '')) NOT LIKE '%student%'
                   AND (u.full_name ILIKE $1 OR u.username ILIKE $1 OR e.first_name ILIKE $1 OR e.last_name ILIKE $1)
                 ORDER BY u.full_name
                 LIMIT 20`,
                [like]
            );
            staff = staffRes.rows;
        }

        res.json({ students, staff });
    } catch (err) {
        console.error('people-search error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /announcements/preview-audience
// ─────────────────────────────────────────────────────────────────────────────
router.post('/preview-audience', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const audience = normalizeAudience(req.body.audience || req.body);
        const counts = await previewAudience(pool, audience, ctx);
        res.json(counts);
    } catch (err) {
        console.error('preview-audience error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /announcements/active-popups
// ─────────────────────────────────────────────────────────────────────────────
router.get('/active-popups', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;

        const params = [ctx.userId];
        let idx = 2;
        let deliveryExtra = '';
        let notifExtra = '';
        if (ctx.studentId) {
            deliveryExtra += ` OR d.student_id = $${idx}`;
            notifExtra += ` OR n.student_id = $${idx}`;
            params.push(ctx.studentId);
            idx += 1;
        }
        if (ctx.familyId) {
            deliveryExtra += ` OR d.family_id = $${idx}`;
            notifExtra += ` OR n.family_id = $${idx}`;
            params.push(ctx.familyId);
            idx += 1;
        }

        const { clause, nextIdx } = audienceMatchSql('t', ctx, params, idx);
        params.push(ctx.userId);
        const userParam = nextIdx;

        const sql = `
            SELECT ann.*,
                   u.full_name AS created_by_name,
                   r.role_name AS created_by_role_name
            FROM announcements ann
            LEFT JOIN app_users u ON ann.created_by = u.id
            LEFT JOIN app_roles r ON u.role_id = r.id
            WHERE ann.status = 'published'
              AND COALESCE(ann.show_as_popup, TRUE) = TRUE
              AND (ann.ends_at IS NULL OR ann.ends_at > NOW())
              AND (ann.starts_at IS NULL OR ann.starts_at <= NOW() + INTERVAL '12 hours' OR ann.published_at IS NOT NULL)
              AND (
                EXISTS (
                    SELECT 1 FROM announcement_deliveries d
                    WHERE d.announcement_id = ann.announcement_id
                      AND (d.user_id = $1 ${deliveryExtra})
                )
                OR EXISTS (
                    SELECT 1 FROM notifications n
                    WHERE n.announcement_id = ann.announcement_id
                      AND (n.user_id = $1 ${notifExtra})
                )
                OR ${clause}
              )
              AND NOT EXISTS (
                  SELECT 1 FROM announcement_reads ar
                  WHERE ar.announcement_id = ann.announcement_id
                    AND ar.user_id = $${userParam}
                    AND ar.popup_dismissed = TRUE
              )
            ORDER BY CASE ann.priority
                        WHEN 'urgent' THEN 1
                        WHEN 'important' THEN 2
                        WHEN 'normal' THEN 3
                        ELSE 4
                     END,
                     COALESCE(ann.is_pinned, FALSE) DESC,
                     COALESCE(ann.published_at, ann.created_at) DESC
            LIMIT 8
        `;
        const result = await pool.query(sql, params);
        const items = [];
        for (const row of result.rows) {
            const targets = await loadTargets(row.announcement_id);
            items.push(decorateAnnouncement(row, targets));
        }
        res.json({ popups: items });
    } catch (err) {
        console.error('active-popups error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /announcements/inbox
// ─────────────────────────────────────────────────────────────────────────────
router.get('/inbox', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const params = [];
        const { clause, nextIdx } = audienceMatchSql('t', ctx, params, 1);
        const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
        params.push(limit);

        const sql = `
            SELECT ann.*,
                   u.full_name AS created_by_name,
                   r.role_name AS created_by_role_name,
                   COALESCE(ar.popup_dismissed, FALSE) AS popup_dismissed,
                   ar.first_seen_at
            FROM announcements ann
            LEFT JOIN app_users u ON ann.created_by = u.id
            LEFT JOIN app_roles r ON u.role_id = r.id
            LEFT JOIN announcement_reads ar ON ar.announcement_id = ann.announcement_id AND ar.user_id = ${ctx.userId}
            WHERE ann.status IN ('published', 'expired')
              AND ${clause}
            ORDER BY COALESCE(ann.is_pinned, FALSE) DESC,
                     COALESCE(ann.published_at, ann.created_at) DESC
            LIMIT $${nextIdx}
        `;
        const result = await pool.query(sql, params);
        const items = [];
        for (const row of result.rows) {
            const targets = await loadTargets(row.announcement_id);
            items.push(decorateAnnouncement(row, targets));
        }
        res.json({ announcements: items });
    } catch (err) {
        console.error('inbox error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /announcements  (manage / sent list)
// ─────────────────────────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!canReadModule(ctx) || ctx.isStudent) {
            return res.status(403).json({ error: 'Not allowed to manage announcements' });
        }

        const { status, priority, category, search, page = 1, limit = 12 } = req.query;
        const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * (parseInt(limit, 10) || 12);
        const params = [];
        let idx = 1;
        let where = 'WHERE 1=1';

        if (!canManageAll(ctx)) {
            where += ` AND ann.created_by = $${idx++}`;
            params.push(ctx.userId);
        }
        if (status && status !== 'all') {
            where += ` AND ann.status = $${idx++}`;
            params.push(status);
        }
        if (priority && priority !== 'all') {
            where += ` AND ann.priority = $${idx++}`;
            params.push(priority);
        }
        if (category && category !== 'all') {
            where += ` AND ann.category = $${idx++}`;
            params.push(category);
        }
        if (search) {
            where += ` AND (ann.title ILIKE $${idx} OR ann.body ILIKE $${idx})`;
            params.push(`%${search}%`);
            idx += 1;
        }

        const countRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM announcements ann ${where}`, params);
        const listRes = await pool.query(
            `SELECT ann.*,
                    u.full_name AS created_by_name,
                    r.role_name AS created_by_role_name,
                    (SELECT COUNT(*)::int FROM announcement_deliveries d WHERE d.announcement_id = ann.announcement_id) AS delivered_count,
                    (SELECT COUNT(*)::int FROM announcement_reads rd WHERE rd.announcement_id = ann.announcement_id AND rd.popup_dismissed = TRUE) AS dismissed_count
             FROM announcements ann
             LEFT JOIN app_users u ON ann.created_by = u.id
             LEFT JOIN app_roles r ON u.role_id = r.id
             ${where}
             ORDER BY COALESCE(ann.is_pinned, FALSE) DESC, ann.created_at DESC
             LIMIT $${idx++} OFFSET $${idx++}`,
            [...params, parseInt(limit, 10) || 12, offset]
        );

        const items = [];
        for (const row of listRes.rows) {
            const targets = await loadTargets(row.announcement_id);
            items.push(decorateAnnouncement(row, targets));
        }

        const statsParams = canManageAll(ctx) ? [] : [ctx.userId];
        const statsWhere = canManageAll(ctx) ? '' : 'WHERE created_by = $1';
        const statsRes = await pool.query(
            `SELECT
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'published' AND (ends_at IS NULL OR ends_at > NOW()))::int AS active,
                COUNT(*) FILTER (WHERE status = 'scheduled')::int AS scheduled,
                COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
                COUNT(*) FILTER (WHERE status = 'expired' OR (status = 'published' AND ends_at IS NOT NULL AND ends_at <= NOW()))::int AS expired
             FROM announcements ${statsWhere}`,
            statsParams
        );

        res.json({
            announcements: items,
            total: countRes.rows[0].cnt,
            page: parseInt(page, 10) || 1,
            limit: parseInt(limit, 10) || 12,
            stats: statsRes.rows[0],
        });
    } catch (err) {
        console.error('list announcements error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /announcements/:id
// ─────────────────────────────────────────────────────────────────────────────
router.get('/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const id = parseInt(req.params.id, 10);
        const result = await pool.query(
            `SELECT ann.*, u.full_name AS created_by_name, r.role_name AS created_by_role_name
             FROM announcements ann
             LEFT JOIN app_users u ON ann.created_by = u.id
             LEFT JOIN app_roles r ON u.role_id = r.id
             WHERE ann.announcement_id = $1`,
            [id]
        );
        if (result.rows.length === 0) return res.status(404).json({ error: 'Announcement not found' });
        const row = result.rows[0];
        const isOwner = row.created_by === ctx.userId;
        if (!canManageAll(ctx) && !isOwner && !ctx.isStudent) {
            // allow if in audience
            const params = [];
            const { clause } = audienceMatchSql('t', ctx, params, 2);
            const match = await pool.query(
                `SELECT 1 FROM announcements ann WHERE ann.announcement_id = $1 AND ${clause} LIMIT 1`,
                [id, ...params]
            );
            if (match.rows.length === 0) return res.status(403).json({ error: 'Not allowed' });
        }
        const targets = await loadTargets(id);
        res.json(decorateAnnouncement(row, targets));
    } catch (err) {
        console.error('get announcement error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /announcements
// ─────────────────────────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
    const client = await pool.connect();
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!canWrite(ctx) || ctx.isStudent) {
            return res.status(403).json({ error: 'You do not have permission to create announcements' });
        }

        const {
            title, body, priority = 'normal', category = 'general',
            show_as_popup = true, show_as_notification = true,
            allow_dismiss = true, is_pinned = false,
            publish_mode = 'now', scheduled_at, starts_at, ends_at, audience,
        } = req.body;

        if (!title || !String(title).trim()) return res.status(400).json({ error: 'Title is required' });
        const safeBody = sanitizeAnnouncementHtml(body);
        if (!stripHtml(safeBody)) return res.status(400).json({ error: 'Message is required' });

        const normalizedAudience = normalizeAudience(audience);
        if (!audienceHasTargets(normalizedAudience)) {
            return res.status(400).json({ error: 'Select at least one audience' });
        }
        const allowed = assertAudienceAllowed(ctx, normalizedAudience);
        if (!allowed.ok) return res.status(403).json({ error: allowed.error });
        const studentCheck = await assertTeacherStudents(ctx, normalizedAudience.student_ids);
        if (!studentCheck.ok) return res.status(403).json({ error: studentCheck.error });

        const pri = VALID_PRIORITIES.includes(priority) ? priority : 'normal';
        const cat = VALID_CATEGORIES.includes(category) ? category : 'general';
        const mode = VALID_PUBLISH_MODES.includes(publish_mode) ? publish_mode : 'now';
        const scheduledAt = parseDate(scheduled_at);
        const startsAt = parseDate(starts_at) || (mode === 'scheduled' ? scheduledAt : null);
        const endsAt = parseDate(ends_at);

        if (mode === 'scheduled' && !scheduledAt) {
            return res.status(400).json({ error: 'Schedule date and time is required' });
        }
        if (endsAt && startsAt && endsAt <= startsAt) {
            return res.status(400).json({ error: 'End date must be after start date' });
        }

        const status = computeStatus({ publish_mode: mode, scheduled_at: scheduledAt, starts_at: startsAt, ends_at: endsAt });

        await client.query('BEGIN');
        const inserted = await client.query(
            `INSERT INTO announcements (
                title, body, priority, category, status,
                show_as_popup, show_as_notification, allow_dismiss, is_pinned,
                starts_at, ends_at, scheduled_at, published_at,
                created_by, created_by_role, updated_by
             ) VALUES (
                $1,$2,$3,$4,$5,
                $6,$7,$8,$9,
                $10,$11,$12,$13,
                $14,$15,$14
             ) RETURNING *`,
            [
                String(title).trim(),
                safeBody,
                pri, cat, status,
                !!show_as_popup, !!show_as_notification, allow_dismiss !== false, !!is_pinned,
                startsAt, endsAt, mode === 'scheduled' ? scheduledAt : null,
                status === 'published' ? new Date() : null,
                ctx.userId, ctx.roleName,
            ]
        );
        const row = inserted.rows[0];
        await saveTargets(client, row.announcement_id, normalizedAudience);
        await client.query('COMMIT');

        if (status === 'published') {
            await publishAnnouncementRow(row.announcement_id);
        }

        const fresh = (await pool.query('SELECT * FROM announcements WHERE announcement_id = $1', [row.announcement_id])).rows[0];
        const targets = await loadTargets(row.announcement_id);
        res.status(201).json(decorateAnnouncement(fresh, targets));
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (e) {}
        console.error('create announcement error:', err.message);
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /announcements/:id
// ─────────────────────────────────────────────────────────────────────────────
router.put('/:id', async (req, res) => {
    const client = await pool.connect();
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const id = parseInt(req.params.id, 10);
        const existing = await pool.query('SELECT * FROM announcements WHERE announcement_id = $1', [id]);
        if (existing.rows.length === 0) return res.status(404).json({ error: 'Announcement not found' });
        const current = existing.rows[0];
        if (!canManageAll(ctx) && current.created_by !== ctx.userId) {
            return res.status(403).json({ error: 'You can only edit your own announcements' });
        }
        if (current.status === 'cancelled' && !canManageAll(ctx)) {
            return res.status(400).json({ error: 'Cancelled announcements cannot be edited' });
        }

        const {
            title, body, priority, category,
            show_as_popup, show_as_notification, allow_dismiss, is_pinned,
            publish_mode, scheduled_at, starts_at, ends_at, audience,
        } = req.body;

        const normalizedAudience = audience ? normalizeAudience(audience) : null;
        if (normalizedAudience) {
            if (!audienceHasTargets(normalizedAudience)) {
                return res.status(400).json({ error: 'Select at least one audience' });
            }
            const allowed = assertAudienceAllowed(ctx, normalizedAudience);
            if (!allowed.ok) return res.status(403).json({ error: allowed.error });
            const studentCheck = await assertTeacherStudents(ctx, normalizedAudience.student_ids);
            if (!studentCheck.ok) return res.status(403).json({ error: studentCheck.error });
        }

        const mode = VALID_PUBLISH_MODES.includes(publish_mode) ? publish_mode : (current.status === 'draft' ? 'draft' : current.status === 'scheduled' ? 'scheduled' : 'now');
        const scheduledAt = parseDate(scheduled_at) ?? current.scheduled_at;
        const startsAt = parseDate(starts_at) ?? current.starts_at;
        const endsAt = ends_at === '' ? null : (parseDate(ends_at) ?? current.ends_at);
        const status = computeStatus({ publish_mode: mode, scheduled_at: scheduledAt, starts_at: startsAt, ends_at: endsAt });

        await client.query('BEGIN');
        const updated = await client.query(
            `UPDATE announcements SET
                title = COALESCE($1, title),
                body = COALESCE($2, body),
                priority = COALESCE($3, priority),
                category = COALESCE($4, category),
                status = $5,
                show_as_popup = COALESCE($6, show_as_popup),
                show_as_notification = COALESCE($7, show_as_notification),
                allow_dismiss = COALESCE($8, allow_dismiss),
                is_pinned = COALESCE($9, is_pinned),
                starts_at = $10,
                ends_at = $11,
                scheduled_at = $12,
                published_at = CASE WHEN $5 = 'published' THEN COALESCE(published_at, NOW()) ELSE published_at END,
                updated_by = $13,
                updated_at = NOW()
             WHERE announcement_id = $14
             RETURNING *`,
            [
                title != null ? String(title).trim() : null,
                body != null ? sanitizeAnnouncementHtml(body) : null,
                VALID_PRIORITIES.includes(priority) ? priority : null,
                VALID_CATEGORIES.includes(category) ? category : null,
                status,
                typeof show_as_popup === 'boolean' ? show_as_popup : null,
                typeof show_as_notification === 'boolean' ? show_as_notification : null,
                typeof allow_dismiss === 'boolean' ? allow_dismiss : null,
                typeof is_pinned === 'boolean' ? is_pinned : null,
                startsAt, endsAt, mode === 'scheduled' ? scheduledAt : current.scheduled_at,
                ctx.userId, id,
            ]
        );
        if (normalizedAudience) await saveTargets(client, id, normalizedAudience);
        await client.query('COMMIT');

        if (status === 'published' && current.status !== 'published') {
            await publishAnnouncementRow(id);
        } else if (status === 'published' && normalizedAudience) {
            const fresh = updated.rows[0];
            const { deliverAnnouncement } = require('../utils/announcementsEngine');
            await deliverAnnouncement(fresh);
        }

        const targets = await loadTargets(id);
        const fresh = (await pool.query(
            `SELECT ann.*, u.full_name AS created_by_name FROM announcements ann
             LEFT JOIN app_users u ON ann.created_by = u.id WHERE ann.announcement_id = $1`,
            [id]
        )).rows[0];
        res.json(decorateAnnouncement(fresh, targets));
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (e) {}
        console.error('update announcement error:', err.message);
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /announcements/:id/publish
// ─────────────────────────────────────────────────────────────────────────────
router.post('/:id/publish', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const id = parseInt(req.params.id, 10);
        const existing = await pool.query('SELECT * FROM announcements WHERE announcement_id = $1', [id]);
        if (existing.rows.length === 0) return res.status(404).json({ error: 'Announcement not found' });
        if (!canManageAll(ctx) && existing.rows[0].created_by !== ctx.userId) {
            return res.status(403).json({ error: 'Not allowed' });
        }
        const published = await publishAnnouncementRow(id);
        const targets = await loadTargets(id);
        res.json(decorateAnnouncement(published, targets));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/:id/cancel', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const id = parseInt(req.params.id, 10);
        const existing = await pool.query('SELECT * FROM announcements WHERE announcement_id = $1', [id]);
        if (existing.rows.length === 0) return res.status(404).json({ error: 'Announcement not found' });
        if (!canManageAll(ctx) && existing.rows[0].created_by !== ctx.userId) {
            return res.status(403).json({ error: 'Not allowed' });
        }
        const updated = await pool.query(
            `UPDATE announcements SET status = 'cancelled', cancelled_at = NOW(), updated_by = $2, updated_at = NOW()
             WHERE announcement_id = $1 RETURNING *`,
            [id, ctx.userId]
        );
        const targets = await loadTargets(id);
        res.json(decorateAnnouncement(updated.rows[0], targets));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/:id/dismiss', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const id = parseInt(req.params.id, 10);
        await pool.query(
            `INSERT INTO announcement_reads (announcement_id, user_id, popup_dismissed, popup_dismissed_at, first_seen_at)
             VALUES ($1, $2, TRUE, NOW(), NOW())
             ON CONFLICT (announcement_id, user_id)
             DO UPDATE SET popup_dismissed = TRUE, popup_dismissed_at = NOW(),
                           first_seen_at = COALESCE(announcement_reads.first_seen_at, NOW())`,
            [id, ctx.userId]
        );
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.delete('/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const id = parseInt(req.params.id, 10);
        const existing = await pool.query('SELECT * FROM announcements WHERE announcement_id = $1', [id]);
        if (existing.rows.length === 0) return res.status(404).json({ error: 'Announcement not found' });
        const current = existing.rows[0];
        if (!canManageAll(ctx) && current.created_by !== ctx.userId) {
            return res.status(403).json({ error: 'Not allowed' });
        }
        if (current.status === 'published' && !canManageAll(ctx)) {
            return res.status(400).json({ error: 'Published announcements can only be cancelled. Ask an admin to delete.' });
        }
        await pool.query('DELETE FROM announcements WHERE announcement_id = $1', [id]);
        res.json({ message: 'Announcement deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
