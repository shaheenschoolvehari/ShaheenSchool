const express = require('express');
const router = express.Router();
const pool = require('../db');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getActorContext } = require('../utils/announcementsEngine');
const { notifyUser, notifyPermission } = require('../utils/notify');

let shareColumnsReady = false;
async function ensureShareColumns() {
    if (shareColumnsReady) return;
    const alters = [
        `ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_with_students BOOLEAN DEFAULT FALSE`,
        `ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_scope VARCHAR(20)`,
        `ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_class_id INTEGER`,
        `ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_section_id INTEGER`,
        `ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS student_visible_at TIMESTAMP`,
        `ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS student_notified_at TIMESTAMP`,
        `ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_with_staff BOOLEAN DEFAULT FALSE`,
        `ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS staff_scope VARCHAR(20)`,
        `ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS staff_notified_at TIMESTAMP`,
        `CREATE INDEX IF NOT EXISTS idx_planning_docs_student_share ON planning_documents (status, share_with_students, student_visible_at)`,
        `CREATE TABLE IF NOT EXISTS planning_document_staff (
            document_id INTEGER NOT NULL REFERENCES planning_documents(document_id) ON DELETE CASCADE,
            employee_id INTEGER NOT NULL REFERENCES employees(employee_id) ON DELETE CASCADE,
            PRIMARY KEY (document_id, employee_id)
        )`,
    ];
    for (const sql of alters) {
        await pool.query(sql);
    }
    shareColumnsReady = true;
}

router.use(async (_req, _res, next) => {
    try { await ensureShareColumns(); } catch (e) { console.error('planning share columns', e.message); }
    next();
});

const STEPS = ['coordinator', 'vice_principal', 'principal', 'admin'];
const STEP_LABEL = {
    coordinator: 'Coordinator',
    vice_principal: 'Vice Principal',
    principal: 'Principal',
    admin: 'Admin',
};
const DOC_STATUSES = new Set(['draft', 'submitted', 'in_review', 'approved', 'published', 'rejected']);
const PAPER_TYPES = new Set(['test', 'exam', 'worksheet', 'notice', 'circular', 'other']);

const uploadDir = path.join(__dirname, '..', 'uploads', 'planning');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
    storage: multer.diskStorage({
        destination: (_req, _file, cb) => cb(null, uploadDir),
        filename: (_req, file, cb) => {
            const ext = path.extname(file.originalname || '').toLowerCase() || '.bin';
            cb(null, `img-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
        },
    }),
    limits: { fileSize: 8 * 1024 * 1024 },
});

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

function hasMod(ctx, key) {
    if (!ctx) return false;
    if (ctx.isSuperAdmin || ctx.roleLevel >= 95) return true;
    const k = String(key).toLowerCase();
    if (ctx.permissions.has(k)) return true;
    if (ctx.permissions.has('planning')) return true;
    const parent = k.split('.')[0];
    return ctx.permissions.has(parent);
}

function stepForRole(ctx) {
    const n = String(ctx.roleName || '').toLowerCase();
    if (n.includes('vice')) return 'vice_principal';
    if (n.includes('principal')) return 'principal';
    if (n.includes('admin') || n.includes('administrator')) return 'admin';
    if (n.includes('coordinator')) return 'coordinator';
    if (ctx.roleLevel >= 100) return 'admin';
    if (ctx.roleLevel >= 95) return 'principal';
    if (ctx.roleLevel >= 90) return 'vice_principal';
    if (ctx.roleLevel >= 75) return 'coordinator';
    return null;
}

function nextAfter(step) {
    const i = STEPS.indexOf(step);
    if (i < 0 || i >= STEPS.length - 1) return { status: 'published', current_step: null };
    return { status: 'in_review', current_step: STEPS[i + 1] };
}

function canApproveStep(ctx, currentStep) {
    const actor = stepForRole(ctx);
    if (ctx.roleLevel >= 95 || ctx.isSuperAdmin) return true;
    if (!actor || !currentStep) return false;
    return STEPS.indexOf(actor) >= STEPS.indexOf(currentStep);
}

function canLeadTemplates(ctx) {
    if (!ctx) return false;
    if (ctx.isSuperAdmin) return true;
    const n = String(ctx.roleName || '').toLowerCase();
    return n.includes('admin') || n.includes('principal') || n.includes('vice') || n.includes('coordinator');
}

function intOrNull(v) {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : null;
}

function numOrNull(v) {
    if (v === '' || v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function docRow(r) {
    return {
        ...r,
        step_label: r.current_step ? STEP_LABEL[r.current_step] || r.current_step : null,
    };
}

function truthyFlag(v) {
    return v === true || v === 'true' || v === 1 || v === '1';
}

function parseIdList(raw) {
    const arr = Array.isArray(raw) ? raw : String(raw || '').split(',');
    const ids = [];
    const seen = new Set();
    arr.forEach((v) => {
        const n = parseInt(v, 10);
        if (Number.isFinite(n) && !seen.has(n)) {
            seen.add(n);
            ids.push(n);
        }
    });
    return ids;
}

function parseShareOptions(body, doc) {
    const shareStudents = truthyFlag(body?.share_with_students);
    const shareStaff = truthyFlag(body?.share_with_staff);
    const when = String(body.visible_when || body.schedule_mode || 'now').toLowerCase();
    let visibleAt = null;
    if (shareStudents || shareStaff) {
        visibleAt = new Date();
        if (when === 'scheduled' || (body.student_visible_at && when !== 'now')) {
            const parsed = new Date(body.student_visible_at);
            if (Number.isNaN(parsed.getTime())) {
                throw new Error('Choose a valid date and time for this file to appear');
            }
            visibleAt = parsed;
        }
    }

    let scope = String(body.share_scope || '').toLowerCase();
    let classId = null;
    let sectionId = null;
    if (shareStudents) {
        if (!['all', 'class', 'section'].includes(scope)) {
            if (doc.section_id) scope = 'section';
            else if (doc.class_id) scope = 'class';
            else scope = 'all';
        }
        classId = intOrNull(body.share_class_id) || intOrNull(doc.class_id);
        sectionId = intOrNull(body.share_section_id) || (scope === 'section' ? intOrNull(doc.section_id) : null);
        if (scope === 'class' && !classId) {
            throw new Error('Select a class to share this file with');
        }
        if (scope === 'section' && (!classId || !sectionId)) {
            throw new Error('Select class and section to share this file with');
        }
    }

    let staffScope = null;
    let staffIds = [];
    if (shareStaff) {
        staffScope = String(body.staff_scope || 'all').toLowerCase() === 'custom' ? 'custom' : 'all';
        staffIds = parseIdList(body.staff_employee_ids);
        if (staffScope === 'custom' && staffIds.length === 0) {
            throw new Error('Select at least one staff member');
        }
    }

    return {
        share_with_students: shareStudents,
        share_scope: shareStudents ? scope : null,
        share_class_id: shareStudents && scope !== 'all' ? classId : null,
        share_section_id: shareStudents && scope === 'section' ? sectionId : null,
        share_with_staff: shareStaff,
        staff_scope: staffScope,
        staff_employee_ids: staffIds,
        student_visible_at: visibleAt,
    };
}

function studentShareWhere(alias, classId, sectionId, startIdx) {
    const a = alias || 'd';
    const params = [];
    let sql = `
        ${a}.status = 'published'
        AND COALESCE(${a}.share_with_students, FALSE) = TRUE
        AND (${a}.student_visible_at IS NULL OR ${a}.student_visible_at <= NOW())
        AND (
            ${a}.share_scope = 'all'
            OR (${a}.share_scope = 'class' AND $${startIdx}::int IS NOT NULL AND COALESCE(${a}.share_class_id, ${a}.class_id) = $${startIdx})
            OR (${a}.share_scope = 'section' AND $${startIdx}::int IS NOT NULL AND COALESCE(${a}.share_class_id, ${a}.class_id) = $${startIdx}
                AND $${startIdx + 1}::int IS NOT NULL AND COALESCE(${a}.share_section_id, ${a}.section_id) = $${startIdx + 1})
        )
    `;
    params.push(classId || null, sectionId || null);
    return { sql, params };
}

function isShareVisibleNow(doc) {
    const visibleAt = doc.student_visible_at ? new Date(doc.student_visible_at) : new Date(0);
    return visibleAt.getTime() <= Date.now() + 5000;
}

async function notifyStudentsForDocument(doc) {
    if (!doc || !doc.share_with_students || doc.student_notified_at) return 0;
    if (!isShareVisibleNow(doc)) return 0;

    const kind = String(doc.paper_type || 'file').replace(/_/g, ' ');
    const title = 'New document published for you';
    const message = `A new ${kind} "${doc.title}" has been published for you. Open Documents to view it.`;
    const params = [title, message];
    let where = `LOWER(COALESCE(s.status, 'Active')) = 'active'`;
    const classId = doc.share_class_id || doc.class_id;
    const sectionId = doc.share_section_id || doc.section_id;
    if (doc.share_scope === 'class' && classId) {
        params.push(classId);
        where += ` AND s.class_id = $${params.length}`;
    } else if (doc.share_scope === 'section') {
        if (classId) { params.push(classId); where += ` AND s.class_id = $${params.length}`; }
        if (sectionId) { params.push(sectionId); where += ` AND s.section_id = $${params.length}`; }
    }

    const inserted = await pool.query(
        `INSERT INTO notifications
            (user_id, family_id, student_id, role, required_permission, type, title, message, link, is_read, created_at)
         SELECT s.user_id, NULL, s.student_id, 'student', NULL, 'document', $1, $2, '/?tab=documents', FALSE, NOW()
         FROM students s
         WHERE ${where}`,
        params
    );
    await pool.query(
        `UPDATE planning_documents SET student_notified_at = NOW() WHERE document_id = $1`,
        [doc.document_id]
    );
    return inserted.rowCount || 0;
}

async function notifyStaffForDocument(doc, actorUserId) {
    if (!doc || !doc.share_with_staff || doc.staff_notified_at) return 0;
    if (!isShareVisibleNow(doc)) return 0;

    const kind = String(doc.paper_type || 'file').replace(/_/g, ' ');
    const title = 'New document shared with you';
    const message = `A new ${kind} "${doc.title}" has been shared with you. Open Documents on your dashboard to view it.`;
    const params = [title, message];
    let where = `LOWER(COALESCE(e.status, 'Active')) = 'active' AND e.app_user_id IS NOT NULL`;
    if (actorUserId) {
        params.push(actorUserId);
        where += ` AND e.app_user_id IS DISTINCT FROM $${params.length}`;
    }
    if (doc.staff_scope === 'custom') {
        where += ` AND EXISTS (
            SELECT 1 FROM planning_document_staff pds
            WHERE pds.document_id = ${Number(doc.document_id)} AND pds.employee_id = e.employee_id
        )`;
    }

    const inserted = await pool.query(
        `INSERT INTO notifications
            (user_id, family_id, student_id, role, required_permission, type, title, message, link, is_read, created_at)
         SELECT e.app_user_id, NULL, NULL, 'staff', NULL, 'document', $1, $2, '/?tab=documents', FALSE, NOW()
         FROM employees e
         WHERE ${where}`,
        params
    );
    await pool.query(
        `UPDATE planning_documents SET staff_notified_at = NOW() WHERE document_id = $1`,
        [doc.document_id]
    );
    return inserted.rowCount || 0;
}

async function saveStaffRecipients(documentId, share) {
    await pool.query(`DELETE FROM planning_document_staff WHERE document_id = $1`, [documentId]);
    if (!share.share_with_staff || share.staff_scope !== 'custom' || !share.staff_employee_ids.length) return;
    for (const empId of share.staff_employee_ids) {
        await pool.query(
            `INSERT INTO planning_document_staff (document_id, employee_id) VALUES ($1, $2)
             ON CONFLICT DO NOTHING`,
            [documentId, empId]
        );
    }
}

async function releaseDueStudentFiles() {
    try {
        await ensureShareColumns();
        const due = await pool.query(
            `SELECT * FROM planning_documents
             WHERE status = 'published'
               AND (student_visible_at IS NULL OR student_visible_at <= NOW())
               AND (
                    (COALESCE(share_with_students, FALSE) = TRUE AND student_notified_at IS NULL)
                    OR (COALESCE(share_with_staff, FALSE) = TRUE AND staff_notified_at IS NULL)
               )`
        );
        let n = 0;
        for (const doc of due.rows) {
            n += await notifyStudentsForDocument(doc);
            n += await notifyStaffForDocument(doc);
        }
        return n;
    } catch (err) {
        console.error('releaseDueStudentFiles', err.message);
        return 0;
    }
}

async function logReview(client, documentId, action, step, comment, actorId) {
    try {
        await client.query(
            `INSERT INTO planning_document_reviews (document_id, action, step, comment, actor_id)
             VALUES ($1,$2,$3,$4,$5)`,
            [documentId, action, step, comment || null, actorId]
        );
    } catch (err) {
        console.error('logReview', err.message);
    }
}

function timeToMin(t) {
    if (!t) return null;
    const m = String(t).match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
}

function rangesOverlap(aStart, aEnd, bStart, bEnd) {
    const as = timeToMin(aStart);
    const ae = timeToMin(aEnd);
    const bs = timeToMin(bStart);
    const be = timeToMin(bEnd);
    if (as == null || ae == null || bs == null || be == null) return false;
    return as < be && bs < ae;
}

function detectClashes(timetables, target) {
    const clashes = [];
    const periodsByTt = new Map();
    for (const tt of timetables) {
        const periods = Array.isArray(tt.periods) ? tt.periods : [];
        const map = {};
        periods.forEach(p => { map[String(p.id)] = p; });
        periodsByTt.set(tt.timetable_id, map);
    }
    const allSlots = [];
    for (const tt of timetables) {
        const slots = Array.isArray(tt.slots) ? tt.slots : [];
        const pmap = periodsByTt.get(tt.timetable_id) || {};
        for (const s of slots) {
            const p = pmap[String(s.period_id)] || {};
            if (p.is_break) continue;
            allSlots.push({
                timetable_id: tt.timetable_id,
                timetable_name: tt.name,
                class_name: tt.class_name,
                section_name: tt.section_name,
                day: s.day,
                period_id: s.period_id,
                start: p.start || s.start,
                end: p.end || s.end,
                teacher_id: s.teacher_id,
                teacher_name: s.teacher_name,
                subject_id: s.subject_id,
                subject_name: s.subject_name,
                slot_key: s.slot_key,
            });
        }
    }
    const focus = target
        ? allSlots.filter(s => s.timetable_id === target.timetable_id)
        : allSlots;
    for (const a of focus) {
        if (!a.teacher_id) continue;
        for (const b of allSlots) {
            if (a.timetable_id === b.timetable_id && a.slot_key && a.slot_key === b.slot_key) continue;
            if (a.day !== b.day) continue;
            if (Number(a.teacher_id) !== Number(b.teacher_id)) continue;
            if (!rangesOverlap(a.start, a.end, b.start, b.end)) continue;
            clashes.push({
                type: 'teacher',
                message: `${a.teacher_name || 'Teacher'} is already assigned at ${b.start}–${b.end} on ${a.day} (${b.timetable_name || 'another class'}${b.subject_name ? ` · ${b.subject_name}` : ''})`,
                a, b,
            });
        }
    }
    return clashes;
}

async function safeQuery(sql, params = [], fallback = []) {
    try {
        const r = await pool.query(sql, params);
        return r.rows;
    } catch (e) {
        console.error('planning query', e.message);
        return fallback;
    }
}

router.get('/share-options', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const [classes, sections, staff] = await Promise.all([
            safeQuery(`SELECT class_id, class_name FROM classes ORDER BY class_name, class_id`),
            safeQuery(`SELECT section_id, section_name, class_id FROM sections ORDER BY section_name`),
            safeQuery(`
                SELECT e.employee_id, e.first_name, e.last_name, e.designation, e.app_user_id,
                       d.department_name
                FROM employees e
                LEFT JOIN departments d ON d.department_id = e.department_id
                WHERE LOWER(COALESCE(e.status, 'Active')) = 'active'
                ORDER BY e.first_name, e.last_name
            `),
        ]);
        res.json({
            classes,
            sections,
            staff: staff.map((t) => ({
                ...t,
                full_name: [t.first_name, t.last_name].filter(Boolean).join(' ').trim() || `Staff #${t.employee_id}`,
            })),
        });
    } catch (err) {
        console.error('GET /planning/share-options', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/meta', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const classId = intOrNull(req.query.class_id);
        const sectionId = intOrNull(req.query.section_id);
        const [years, classes, sections, subjects, teachers, school] = await Promise.all([
            pool.query(`SELECT id, year_name, is_active FROM academic_years ORDER BY is_active DESC, id DESC`).catch(() => ({ rows: [] })),
            pool.query(`SELECT class_id, class_name FROM classes ORDER BY class_name, class_id`).catch(() => ({ rows: [] })),
            pool.query(`SELECT section_id, section_name, class_id FROM sections ORDER BY section_name`).catch(() => ({ rows: [] })),
            pool.query(
                `SELECT sub.subject_id, sub.subject_name, sub.section_id, s.class_id
                 FROM subjects sub
                 JOIN sections s ON sub.section_id = s.section_id
                 WHERE ($1::int IS NULL OR s.class_id = $1)
                   AND ($2::int IS NULL OR sub.section_id = $2)
                 ORDER BY sub.subject_name`,
                [classId, sectionId]
            ).catch(() => ({ rows: [] })),
            pool.query(
                `SELECT DISTINCT e.employee_id, e.first_name, e.last_name, e.designation,
                        BOOL_OR(COALESCE(tca.is_class_teacher, FALSE)) AS is_class_teacher
                 FROM employees e
                 LEFT JOIN teacher_class_assignment tca
                   ON tca.employee_id = e.employee_id
                  AND ($1::int IS NULL OR tca.class_id = $1)
                  AND ($2::int IS NULL OR tca.section_id IS NULL OR tca.section_id = $2)
                 LEFT JOIN teacher_subject_assignment tsa ON tsa.employee_id = e.employee_id
                 LEFT JOIN subjects s ON s.subject_id = tsa.subject_id
                  AND ($2::int IS NULL OR s.section_id = $2)
                 WHERE COALESCE(e.status,'Active') = 'Active'
                   AND (
                        $1::int IS NULL
                        OR tca.assignment_id IS NOT NULL
                        OR s.subject_id IS NOT NULL
                   )
                 GROUP BY e.employee_id, e.first_name, e.last_name, e.designation
                 ORDER BY e.first_name, e.last_name`,
                [classId, sectionId]
            ).catch(() => ({ rows: [] })),
            pool.query(`SELECT school_name, logo_url, address, tagline FROM school_settings LIMIT 1`).catch(() => ({ rows: [] })),
        ]);
        const schoolRow = school.rows[0] || {};
        res.json({
            years: years.rows,
            active_year: (years.rows || []).find(y => y.is_active) || years.rows[0] || null,
            classes: classes.rows,
            sections: sections.rows,
            subjects: subjects.rows,
            teachers: teachers.rows.map(t => ({
                ...t,
                full_name: [t.first_name, t.last_name].filter(Boolean).join(' ').trim(),
            })),
            class_teacher: teachers.rows.find(t => t.is_class_teacher) || null,
            school: schoolRow,
            steps: STEPS.map(k => ({ key: k, label: STEP_LABEL[k] })),
            actor_step: stepForRole(ctx),
            role_level: ctx.roleLevel,
        });
    } catch (err) {
        console.error('GET /planning/meta', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/upload', upload.single('file'), async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
        res.json({ url: `/uploads/planning/${req.file.filename}` });
    } catch (err) {
        console.error('POST /planning/upload', err.message);
        res.status(500).json({ error: 'Upload failed' });
    }
});

router.get('/templates', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const r = await pool.query(`SELECT * FROM planning_templates ORDER BY is_default DESC, name`);
        res.json(r.rows);
    } catch (err) {
        console.error('GET /planning/templates', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/templates', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.templates') || !canLeadTemplates(ctx)) {
            return res.status(403).json({ error: 'Only Administrator, Principal, Vice Principal or Coordinator can add templates' });
        }
        const { name, category, description, content_html } = req.body || {};
        if (!name) return res.status(400).json({ error: 'Name is required' });
        const r = await pool.query(
            `INSERT INTO planning_templates (name, category, description, content_html, created_by)
             VALUES ($1,$2,$3,$4,$5) RETURNING *`,
            [name.trim(), category || 'test', description || null, content_html || '', ctx.userId || ctx.id]
        );
        res.json(r.rows[0]);
    } catch (err) {
        console.error('POST /planning/templates', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.put('/templates/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.templates') || !canLeadTemplates(ctx)) {
            return res.status(403).json({ error: 'Only Administrator, Principal, Vice Principal or Coordinator can edit templates' });
        }
        const { name, category, description, content_html } = req.body || {};
        const r = await pool.query(
            `UPDATE planning_templates
             SET name = COALESCE($1, name),
                 category = COALESCE($2, category),
                 description = COALESCE($3, description),
                 content_html = COALESCE($4, content_html),
                 updated_at = NOW()
             WHERE template_id = $5 RETURNING *`,
            [name || null, category || null, description, content_html, req.params.id]
        );
        if (!r.rows[0]) return res.status(404).json({ error: 'Not found' });
        res.json(r.rows[0]);
    } catch (err) {
        console.error('PUT /planning/templates', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.delete('/templates/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.templates') || !canLeadTemplates(ctx)) {
            return res.status(403).json({ error: 'Only Administrator, Principal, Vice Principal or Coordinator can delete templates' });
        }
        const r = await pool.query(
            `DELETE FROM planning_templates WHERE template_id = $1 RETURNING template_id, name`,
            [req.params.id]
        );
        if (!r.rows[0]) return res.status(404).json({ error: 'Template not found' });
        res.json({ ok: true, deleted: r.rows[0] });
    } catch (err) {
        console.error('DELETE /planning/templates', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/documents', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const { status, paper_type, class_id, q, mine } = req.query;
        const params = [];
        const where = ['1=1'];
        if (status && DOC_STATUSES.has(status)) {
            params.push(status); where.push(`d.status = $${params.length}`);
        }
        if (paper_type && PAPER_TYPES.has(paper_type)) {
            params.push(paper_type); where.push(`d.paper_type = $${params.length}`);
        }
        if (class_id) {
            params.push(intOrNull(class_id)); where.push(`d.class_id = $${params.length}`);
        }
        if (q && String(q).trim()) {
            params.push(`%${String(q).trim()}%`);
            where.push(`(d.title ILIKE $${params.length} OR d.paper_type ILIKE $${params.length})`);
        }
        if (mine === '1') {
            params.push(ctx.userId || ctx.id);
            where.push(`d.created_by = $${params.length}`);
        }
        const r = await pool.query(
            `SELECT d.document_id, d.title, d.paper_type, d.academic_year_id, d.class_id, d.section_id,
                    d.subject_id, d.template_id, d.total_marks, d.duration_minutes, d.status, d.current_step,
                    d.reject_reason, d.created_by, d.submitted_at, d.published_at, d.updated_at, d.created_at,
                    d.share_with_students, d.share_scope, d.share_class_id, d.share_section_id,
                    d.student_visible_at, d.student_notified_at,
                    d.share_with_staff, d.staff_scope, d.staff_notified_at,
                    c.class_name, s.section_name, sub.subject_name,
                    u.full_name AS created_by_name, ay.year_name
             FROM planning_documents d
             LEFT JOIN classes c ON d.class_id = c.class_id
             LEFT JOIN sections s ON d.section_id = s.section_id
             LEFT JOIN subjects sub ON d.subject_id = sub.subject_id
             LEFT JOIN app_users u ON d.created_by = u.id
             LEFT JOIN academic_years ay ON d.academic_year_id = ay.id
             WHERE ${where.join(' AND ')}
             ORDER BY d.updated_at DESC
             LIMIT 400`,
            params
        );
        res.json(r.rows.map(docRow));
    } catch (err) {
        console.error('GET /planning/documents', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/documents/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const r = await pool.query(
            `SELECT d.*, c.class_name, s.section_name, sub.subject_name,
                    u.full_name AS created_by_name, ay.year_name
             FROM planning_documents d
             LEFT JOIN classes c ON d.class_id = c.class_id
             LEFT JOIN sections s ON d.section_id = s.section_id
             LEFT JOIN subjects sub ON d.subject_id = sub.subject_id
             LEFT JOIN app_users u ON d.created_by = u.id
             LEFT JOIN academic_years ay ON d.academic_year_id = ay.id
             WHERE d.document_id = $1`,
            [req.params.id]
        );
        if (!r.rows[0]) return res.status(404).json({ error: 'Not found' });
        const reviews = await pool.query(
            `SELECT r.*, u.full_name AS actor_name
             FROM planning_document_reviews r
             LEFT JOIN app_users u ON r.actor_id = u.id
             WHERE r.document_id = $1 ORDER BY r.created_at ASC`,
            [req.params.id]
        );
        res.json({ ...docRow(r.rows[0]), reviews: reviews.rows });
    } catch (err) {
        console.error('GET /planning/documents/:id', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/documents', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.papers')) return res.status(403).json({ error: 'Forbidden' });
        const b = req.body || {};
        const title = String(b.title || '').trim();
        if (!title) return res.status(400).json({ error: 'Title is required' });
        const uid = ctx.userId || ctx.id;
        const r = await pool.query(
            `INSERT INTO planning_documents
                (title, paper_type, academic_year_id, class_id, section_id, subject_id, template_id,
                 total_marks, duration_minutes, content_html, status, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft',$11)
             RETURNING *`,
            [
                title,
                PAPER_TYPES.has(b.paper_type) ? b.paper_type : 'test',
                intOrNull(b.academic_year_id),
                intOrNull(b.class_id),
                intOrNull(b.section_id),
                intOrNull(b.subject_id),
                intOrNull(b.template_id),
                numOrNull(b.total_marks),
                intOrNull(b.duration_minutes),
                b.content_html || '',
                uid,
            ]
        );
        await logReview(pool, r.rows[0].document_id, 'create', null, null, uid);
        res.json(docRow(r.rows[0]));
    } catch (err) {
        console.error('POST /planning/documents', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.put('/documents/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const existing = await pool.query(`SELECT * FROM planning_documents WHERE document_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        const doc = existing.rows[0];
        const uid = ctx.userId || ctx.id;
        const owner = Number(doc.created_by) === Number(uid);
        if (!owner && !hasMod(ctx, 'planning.approvals') && ctx.roleLevel < 90) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (doc.status === 'published' && !canLeadTemplates(ctx)) {
            return res.status(403).json({ error: 'Published papers can be edited only by Coordinator and above. Ask them to send it back if you need changes.' });
        }
        const b = req.body || {};
        const r = await pool.query(
            `UPDATE planning_documents SET
                title = COALESCE($1, title),
                paper_type = COALESCE($2, paper_type),
                academic_year_id = COALESCE($3, academic_year_id),
                class_id = COALESCE($4, class_id),
                section_id = COALESCE($5, section_id),
                subject_id = COALESCE($6, subject_id),
                template_id = COALESCE($7, template_id),
                total_marks = COALESCE($8, total_marks),
                duration_minutes = COALESCE($9, duration_minutes),
                content_html = COALESCE($10, content_html),
                updated_at = NOW()
             WHERE document_id = $11 RETURNING *`,
            [
                b.title ? String(b.title).trim() : null,
                PAPER_TYPES.has(b.paper_type) ? b.paper_type : null,
                b.academic_year_id !== undefined ? intOrNull(b.academic_year_id) : null,
                b.class_id !== undefined ? intOrNull(b.class_id) : null,
                b.section_id !== undefined ? intOrNull(b.section_id) : null,
                b.subject_id !== undefined ? intOrNull(b.subject_id) : null,
                b.template_id !== undefined ? intOrNull(b.template_id) : null,
                b.total_marks !== undefined ? numOrNull(b.total_marks) : null,
                b.duration_minutes !== undefined ? intOrNull(b.duration_minutes) : null,
                b.content_html != null ? b.content_html : null,
                req.params.id,
            ]
        );
        res.json(docRow(r.rows[0]));
    } catch (err) {
        console.error('PUT /planning/documents', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/documents/:id/submit', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const uid = ctx.userId || ctx.id;
        const existing = await pool.query(`SELECT * FROM planning_documents WHERE document_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        const doc = existing.rows[0];
        if (!['draft', 'rejected'].includes(doc.status)) {
            return res.status(400).json({ error: 'Only draft or rejected papers can be submitted' });
        }
        const r = await pool.query(
            `UPDATE planning_documents
             SET status = 'submitted', current_step = 'coordinator', submitted_at = NOW(),
                 reject_reason = NULL, updated_at = NOW()
             WHERE document_id = $1 RETURNING *`,
            [req.params.id]
        );
        await logReview(pool, doc.document_id, 'submit', 'coordinator', req.body?.comment, uid);
        try {
            await notifyPermission('planning.approvals', {
                type: 'exam_approval',
                title: 'Paper submitted for approval',
                message: `${ctx.fullName || 'A staff member'} submitted "${doc.title}" for Coordinator review.`,
                link: `/planning/papers/approvals`,
            });
        } catch (e) {
            console.error('submit notify', e.message);
        }
        res.json(docRow(r.rows[0]));
    } catch (err) {
        console.error('POST /planning/documents/:id/submit', err.message);
        res.status(500).json({ error: err.message || 'Server Error' });
    }
});

router.post('/documents/:id/approve', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.approvals') && ctx.roleLevel < 75) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const existing = await pool.query(`SELECT * FROM planning_documents WHERE document_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        const doc = existing.rows[0];
        if (!['submitted', 'in_review'].includes(doc.status)) {
            return res.status(400).json({ error: 'This paper is not awaiting approval' });
        }
        if (!canApproveStep(ctx, doc.current_step)) {
            return res.status(403).json({ error: `Waiting for ${STEP_LABEL[doc.current_step] || 'the next reviewer'}` });
        }
        const actorStep = stepForRole(ctx) || doc.current_step || 'coordinator';
        const nxt = nextAfter(actorStep);
        const uid = ctx.userId || ctx.id;
        const newStatus = nxt.status === 'published' ? 'approved' : nxt.status;
        const newStep = nxt.status === 'published' ? null : (nxt.current_step || null);
        const r = await pool.query(
            `UPDATE planning_documents
             SET status = $2, current_step = $3, updated_at = NOW()
             WHERE document_id = $1 RETURNING *`,
            [req.params.id, newStatus, newStep]
        );
        await logReview(pool, doc.document_id, 'approve', actorStep, req.body?.comment, uid);
        const fresh = r.rows[0];
        if (fresh && fresh.current_step) {
            try {
                await notifyPermission('planning.approvals', {
                    type: 'exam_approval',
                    title: `Paper ready for ${STEP_LABEL[fresh.current_step] || 'review'}`,
                    message: `"${doc.title}" was approved by ${ctx.fullName || 'a reviewer'} and is now with ${STEP_LABEL[fresh.current_step] || 'the next reviewer'}.`,
                    link: `/planning/papers/approvals`,
                });
            } catch (e) {
                console.error('approve notify', e.message);
            }
        }
        res.json(docRow(fresh));
    } catch (err) {
        console.error('POST /planning/documents/:id/approve', err.message);
        res.status(500).json({ error: err.message || 'Server Error' });
    }
});

router.post('/documents/:id/publish', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (ctx.roleLevel < 90 && !hasMod(ctx, 'planning.approvals')) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const existing = await pool.query(`SELECT * FROM planning_documents WHERE document_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        const doc = existing.rows[0];
        if (!['approved', 'in_review', 'submitted'].includes(doc.status)) {
            return res.status(400).json({ error: 'Paper must be approved before publishing' });
        }
        if (doc.status !== 'approved' && stepForRole(ctx) !== 'admin' && ctx.roleLevel < 95) {
            return res.status(400).json({ error: 'Only Admin / Principal can publish before final approval' });
        }
        let share;
        try {
            share = parseShareOptions(req.body || {}, doc);
        } catch (e) {
            return res.status(400).json({ error: e.message });
        }
        const uid = ctx.userId || ctx.id;
        const r = await pool.query(
            `UPDATE planning_documents
             SET status = 'published', current_step = NULL, published_at = NOW(), updated_at = NOW(),
                 share_with_students = $2, share_scope = $3, share_class_id = $4, share_section_id = $5,
                 student_visible_at = $6, student_notified_at = NULL,
                 share_with_staff = $7, staff_scope = $8, staff_notified_at = NULL
             WHERE document_id = $1 RETURNING *`,
            [
                req.params.id,
                share.share_with_students,
                share.share_scope,
                share.share_class_id,
                share.share_section_id,
                share.student_visible_at,
                share.share_with_staff,
                share.staff_scope,
            ]
        );
        await logReview(pool, doc.document_id, 'publish', 'admin', req.body?.comment, uid);
        const fresh = r.rows[0];
        try {
            await saveStaffRecipients(fresh.document_id, share);
        } catch (e) {
            console.error('publish staff recipients', e.message);
        }
        if (doc.created_by) {
            await notifyUser(doc.created_by, {
                type: 'exam_approval',
                title: 'Paper published',
                message: `"${doc.title}" is published and ready to print.`,
                link: '/planning/papers/print',
            });
        }
        let student_notices = 0;
        let staff_notices = 0;
        try { student_notices = await notifyStudentsForDocument(fresh); } catch (e) { console.error('publish student notify', e.message); }
        try { staff_notices = await notifyStaffForDocument(fresh, uid); } catch (e) { console.error('publish staff notify', e.message); }
        res.json({ ...docRow(fresh), student_notices, staff_notices });
    } catch (err) {
        console.error('POST /planning/documents/:id/publish', err.message);
        res.status(500).json({ error: err.message || 'Server Error' });
    }
});

router.post('/documents/:id/reject', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.approvals') && ctx.roleLevel < 75 && !canLeadTemplates(ctx)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const reason = String(req.body?.reason || req.body?.comment || '').trim();
        if (!reason) return res.status(400).json({ error: 'Please give a reason so the author can fix it' });
        const existing = await pool.query(`SELECT * FROM planning_documents WHERE document_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        const doc = existing.rows[0];
        if (!['submitted', 'in_review', 'approved', 'published'].includes(doc.status)) {
            return res.status(400).json({ error: 'This paper cannot be sent back from its current status' });
        }
        if (doc.status === 'published') {
            if (!canLeadTemplates(ctx)) {
                return res.status(403).json({ error: 'Only Coordinator and above can send a published paper back' });
            }
        } else if (!canApproveStep(ctx, doc.current_step || 'coordinator')) {
            return res.status(403).json({ error: 'You cannot reject this paper at the current step' });
        }
        const uid = ctx.userId || ctx.id;
        const r = await pool.query(
            `UPDATE planning_documents
             SET status = 'rejected', reject_reason = $2, current_step = NULL, updated_at = NOW(),
                 student_notified_at = NULL
             WHERE document_id = $1 RETURNING *`,
            [req.params.id, reason]
        );
        await logReview(pool, doc.document_id, 'reject', doc.current_step, reason, uid);
        if (doc.created_by) {
            await notifyUser(doc.created_by, {
                type: 'exam_approval',
                title: 'Paper rejected - changes needed',
                message: `"${doc.title}" was rejected by ${ctx.fullName || 'a reviewer'}: ${reason}`,
                link: `/planning/papers/${doc.document_id}`,
            });
        }
        res.json(docRow(r.rows[0]));
    } catch (err) {
        console.error('POST /planning/documents/:id/reject', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.delete('/documents/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const existing = await pool.query(`SELECT * FROM planning_documents WHERE document_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        const doc = existing.rows[0];
        const uid = ctx.userId || ctx.id;
        if (Number(doc.created_by) !== Number(uid) && ctx.roleLevel < 90) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (doc.status === 'published' && ctx.roleLevel < 95) {
            return res.status(400).json({ error: 'Published papers cannot be deleted' });
        }
        await pool.query(`DELETE FROM planning_documents WHERE document_id = $1`, [req.params.id]);
        res.json({ ok: true });
    } catch (err) {
        console.error('DELETE /planning/documents', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

function defaultPeriods() {
    return [
        { id: 'p1', label: 'Period 1', start: '08:00', end: '08:40', is_break: false },
        { id: 'p2', label: 'Period 2', start: '08:40', end: '09:20', is_break: false },
        { id: 'brk1', label: 'Short Break', start: '09:20', end: '09:35', is_break: true, break_name: 'Short Break' },
        { id: 'p3', label: 'Period 3', start: '09:35', end: '10:15', is_break: false },
        { id: 'p4', label: 'Period 4', start: '10:15', end: '10:55', is_break: false },
        { id: 'brk2', label: 'Lunch', start: '10:55', end: '11:25', is_break: true, break_name: 'Lunch' },
        { id: 'p5', label: 'Period 5', start: '11:25', end: '12:05', is_break: false },
        { id: 'p6', label: 'Period 6', start: '12:05', end: '12:45', is_break: false },
        { id: 'p7', label: 'Period 7', start: '12:45', end: '13:25', is_break: false },
    ];
}

async function loadTimetables(whereSql = '1=1', params = []) {
    const r = await pool.query(
        `SELECT t.*, c.class_name, s.section_name, ay.year_name, u.full_name AS created_by_name
         FROM planning_timetables t
         LEFT JOIN classes c ON t.class_id = c.class_id
         LEFT JOIN sections s ON t.section_id = s.section_id
         LEFT JOIN academic_years ay ON t.academic_year_id = ay.id
         LEFT JOIN app_users u ON t.created_by = u.id
         WHERE ${whereSql}
         ORDER BY t.updated_at DESC`,
        params
    );
    return r.rows;
}

function parseJsonArr(v, fallback = []) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') return v;
    if (typeof v === 'string') {
        try {
            const p = JSON.parse(v);
            return Array.isArray(p) ? p : fallback;
        } catch (_) {
            return fallback;
        }
    }
    return fallback;
}

function shapeTimetable(row) {
    if (!row) return row;
    return {
        ...row,
        days: parseJsonArr(row.days, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']),
        periods: parseJsonArr(row.periods, defaultPeriods()),
        slots: parseJsonArr(row.slots, []),
    };
}

router.get('/my-timetable', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;

        const qStudentId = intOrNull(req.query.student_id);
        const wantStudent = !!(qStudentId || ((ctx.isStudent || ctx.dashboardAccess === 'student') && ctx.studentId && !ctx.employeeId));

        if (wantStudent) {
            let classId = ctx.classId;
            let sectionId = ctx.sectionId;
            if (qStudentId) {
                const stu = await pool.query(
                    `SELECT student_id, class_id, section_id, family_id, user_id
                     FROM students WHERE student_id = $1`,
                    [qStudentId]
                );
                const row = stu.rows[0];
                const allowed = row && (
                    Number(row.user_id) === Number(ctx.userId)
                    || Number(row.student_id) === Number(ctx.studentId)
                    || (ctx.familyId && row.family_id && String(row.family_id) === String(ctx.familyId))
                    || ctx.isStudent
                    || ctx.dashboardAccess === 'student'
                );
                if (allowed) {
                    classId = row.class_id;
                    sectionId = row.section_id;
                } else if (row) {
                    return res.status(403).json({ error: 'Forbidden' });
                }
            }
            if (!classId) {
                return res.json({ role: 'student', employee_id: null, timetables: [] });
            }
            const params = [classId];
            let where = `t.status = 'published' AND t.class_id = $1`;
            if (sectionId) {
                params.push(sectionId);
                where += ` AND (t.section_id IS NULL OR t.section_id = $${params.length})`;
            }
            const rows = await loadTimetables(where, params);
            return res.json({
                role: 'student',
                employee_id: null,
                class_id: classId,
                section_id: sectionId,
                timetables: rows.map(shapeTimetable),
            });
        }

        if (!ctx.employeeId) {
            return res.json({ role: 'staff', employee_id: null, timetables: [] });
        }

        const rows = await loadTimetables(
            `t.status = 'published'
             AND EXISTS (
                SELECT 1
                FROM teacher_class_assignment tca
                JOIN teacher_subject_assignment tsa ON tsa.employee_id = tca.employee_id
                JOIN subjects sub ON sub.subject_id = tsa.subject_id
                JOIN sections sec ON sec.section_id = sub.section_id
                WHERE tca.employee_id = $1
                  AND t.class_id = tca.class_id
                  AND sec.class_id = tca.class_id
                  AND (tca.section_id IS NULL OR sub.section_id = tca.section_id)
                  AND (t.section_id IS NULL OR tca.section_id IS NULL OR t.section_id = tca.section_id)
             )`,
            [ctx.employeeId]
        );
        res.json({
            role: 'teacher',
            employee_id: ctx.employeeId,
            timetables: rows.map(shapeTimetable),
        });
    } catch (err) {
        console.error('GET /planning/my-timetable', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

function staffFileWhere(alias, employeeId, startIdx) {
    const a = alias || 'd';
    return {
        sql: `
            ${a}.status = 'published'
            AND COALESCE(${a}.share_with_staff, FALSE) = TRUE
            AND (${a}.student_visible_at IS NULL OR ${a}.student_visible_at <= NOW())
            AND (
                ${a}.staff_scope = 'all'
                OR EXISTS (
                    SELECT 1 FROM planning_document_staff pds
                    WHERE pds.document_id = ${a}.document_id AND pds.employee_id = $${startIdx}
                )
            )
        `,
        params: [employeeId],
    };
}

router.get('/my-files', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        let employeeId = intOrNull(req.query.employee_id) || ctx.employeeId;
        if (intOrNull(req.query.employee_id) && Number(req.query.employee_id) !== Number(ctx.employeeId) && !canLeadTemplates(ctx)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (!employeeId) return res.json([]);
        const { sql, params } = staffFileWhere('d', employeeId, 1);
        const r = await pool.query(
            `SELECT d.document_id, d.title, d.paper_type, d.published_at, d.student_visible_at,
                    d.share_scope, d.share_with_staff, d.staff_scope, d.total_marks, d.duration_minutes,
                    c.class_name, s.section_name, sub.subject_name
             FROM planning_documents d
             LEFT JOIN classes c ON COALESCE(d.share_class_id, d.class_id) = c.class_id
             LEFT JOIN sections s ON COALESCE(d.share_section_id, d.section_id) = s.section_id
             LEFT JOIN subjects sub ON d.subject_id = sub.subject_id
             WHERE ${sql}
             ORDER BY COALESCE(d.student_visible_at, d.published_at) DESC NULLS LAST
             LIMIT 200`,
            params
        );
        res.json(r.rows);
    } catch (err) {
        console.error('GET /planning/my-files', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/my-files/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        let employeeId = intOrNull(req.query.employee_id) || ctx.employeeId;
        if (!employeeId) return res.status(404).json({ error: 'File is not available' });
        const { sql, params } = staffFileWhere('d', employeeId, 2);
        const r = await pool.query(
            `SELECT d.document_id, d.title, d.paper_type, d.content_html, d.published_at,
                    d.student_visible_at, d.share_scope, d.share_with_staff, d.staff_scope,
                    d.total_marks, d.duration_minutes, c.class_name, s.section_name, sub.subject_name
             FROM planning_documents d
             LEFT JOIN classes c ON COALESCE(d.share_class_id, d.class_id) = c.class_id
             LEFT JOIN sections s ON COALESCE(d.share_section_id, d.section_id) = s.section_id
             LEFT JOIN subjects sub ON d.subject_id = sub.subject_id
             WHERE d.document_id = $1 AND ${sql}`,
            [req.params.id, ...params]
        );
        if (!r.rows[0]) return res.status(404).json({ error: 'File is not available' });
        res.json(r.rows[0]);
    } catch (err) {
        console.error('GET /planning/my-files/:id', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/student-files', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const qStudentId = intOrNull(req.query.student_id);
        let classId = ctx.classId;
        let sectionId = ctx.sectionId;
        if (qStudentId) {
            const stu = await pool.query(
                `SELECT student_id, class_id, section_id, family_id, user_id
                 FROM students WHERE student_id = $1`,
                [qStudentId]
            );
            const row = stu.rows[0];
            const allowed = row && (
                Number(row.user_id) === Number(ctx.userId)
                || Number(row.student_id) === Number(ctx.studentId)
                || (ctx.familyId && row.family_id && String(row.family_id) === String(ctx.familyId))
                || ctx.isStudent
                || ctx.dashboardAccess === 'student'
            );
            if (allowed) {
                classId = row.class_id;
                sectionId = row.section_id;
            } else if (row) {
                return res.status(403).json({ error: 'Forbidden' });
            }
        }
        const { sql, params } = studentShareWhere('d', classId, sectionId, 1);
        const r = await pool.query(
            `SELECT d.document_id, d.title, d.paper_type, d.published_at, d.student_visible_at,
                    d.share_scope, d.total_marks, d.duration_minutes,
                    c.class_name, s.section_name, sub.subject_name
             FROM planning_documents d
             LEFT JOIN classes c ON COALESCE(d.share_class_id, d.class_id) = c.class_id
             LEFT JOIN sections s ON COALESCE(d.share_section_id, d.section_id) = s.section_id
             LEFT JOIN subjects sub ON d.subject_id = sub.subject_id
             WHERE ${sql}
             ORDER BY COALESCE(d.student_visible_at, d.published_at) DESC NULLS LAST
             LIMIT 200`,
            params
        );
        res.json(r.rows);
    } catch (err) {
        console.error('GET /planning/student-files', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/student-files/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const qStudentId = intOrNull(req.query.student_id) || ctx.studentId;
        let classId = ctx.classId;
        let sectionId = ctx.sectionId;
        if (qStudentId) {
            const stu = await pool.query(
                `SELECT class_id, section_id FROM students WHERE student_id = $1`,
                [qStudentId]
            );
            if (stu.rows[0]) {
                classId = stu.rows[0].class_id;
                sectionId = stu.rows[0].section_id;
            }
        }
        const { sql, params } = studentShareWhere('d', classId, sectionId, 2);
        const r = await pool.query(
            `SELECT d.document_id, d.title, d.paper_type, d.content_html, d.published_at,
                    d.student_visible_at, d.share_scope, d.total_marks, d.duration_minutes,
                    c.class_name, s.section_name, sub.subject_name
             FROM planning_documents d
             LEFT JOIN classes c ON COALESCE(d.share_class_id, d.class_id) = c.class_id
             LEFT JOIN sections s ON COALESCE(d.share_section_id, d.section_id) = s.section_id
             LEFT JOIN subjects sub ON d.subject_id = sub.subject_id
             WHERE d.document_id = $1 AND ${sql}`,
            [req.params.id, ...params]
        );
        if (!r.rows[0]) return res.status(404).json({ error: 'File is not available' });
        res.json(r.rows[0]);
    } catch (err) {
        console.error('GET /planning/student-files/:id', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/timetables', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const { class_id, academic_year_id, status } = req.query;
        const params = [];
        const where = ['1=1'];
        if (class_id) { params.push(intOrNull(class_id)); where.push(`t.class_id = $${params.length}`); }
        if (academic_year_id) { params.push(intOrNull(academic_year_id)); where.push(`t.academic_year_id = $${params.length}`); }
        if (status) { params.push(status); where.push(`t.status = $${params.length}`); }
        const rows = await loadTimetables(where.join(' AND '), params);
        res.json(rows);
    } catch (err) {
        console.error('GET /planning/timetables', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/timetables/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const rows = await loadTimetables('t.timetable_id = $1', [req.params.id]);
        if (!rows[0]) return res.status(404).json({ error: 'Not found' });
        const all = await loadTimetables('t.academic_year_id IS NOT DISTINCT FROM $1', [rows[0].academic_year_id]);
        const clashes = detectClashes(all, rows[0]);
        res.json({ ...rows[0], clashes });
    } catch (err) {
        console.error('GET /planning/timetables/:id', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/timetables', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.timetable')) return res.status(403).json({ error: 'Forbidden' });
        const b = req.body || {};
        const name = String(b.name || '').trim();
        if (!name) return res.status(400).json({ error: 'Name is required' });
        const periods = Array.isArray(b.periods) && b.periods.length ? b.periods : defaultPeriods();
        const days = Array.isArray(b.days) && b.days.length ? b.days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const r = await pool.query(
            `INSERT INTO planning_timetables
                (name, academic_year_id, class_id, section_id, days, periods, slots, created_by)
             VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,'[]'::jsonb,$7)
             RETURNING *`,
            [
                name,
                intOrNull(b.academic_year_id),
                intOrNull(b.class_id),
                intOrNull(b.section_id),
                JSON.stringify(days),
                JSON.stringify(periods),
                ctx.userId || ctx.id,
            ]
        );
        res.json(r.rows[0]);
    } catch (err) {
        console.error('POST /planning/timetables', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.put('/timetables/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.timetable')) return res.status(403).json({ error: 'Forbidden' });
        const b = req.body || {};
        const existing = await pool.query(`SELECT * FROM planning_timetables WHERE timetable_id = $1`, [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ error: 'Not found' });
        if (existing.rows[0].status === 'published' && !canLeadTemplates(ctx)) {
            return res.status(403).json({ error: 'Published timetables can be edited only by Coordinator and above. Ask them to send it back if you need changes.' });
        }
        const r = await pool.query(
            `UPDATE planning_timetables SET
                name = COALESCE($1, name),
                academic_year_id = COALESCE($2, academic_year_id),
                class_id = COALESCE($3, class_id),
                section_id = COALESCE($4, section_id),
                days = COALESCE($5::jsonb, days),
                periods = COALESCE($6::jsonb, periods),
                slots = COALESCE($7::jsonb, slots),
                status = COALESCE($8, status),
                updated_at = NOW()
             WHERE timetable_id = $9 RETURNING *`,
            [
                b.name ? String(b.name).trim() : null,
                b.academic_year_id !== undefined ? intOrNull(b.academic_year_id) : null,
                b.class_id !== undefined ? intOrNull(b.class_id) : null,
                b.section_id !== undefined ? intOrNull(b.section_id) : null,
                b.days ? JSON.stringify(b.days) : null,
                b.periods ? JSON.stringify(b.periods) : null,
                b.slots ? JSON.stringify(b.slots) : null,
                b.status || null,
                req.params.id,
            ]
        );
        const all = await loadTimetables('t.academic_year_id IS NOT DISTINCT FROM $1', [r.rows[0].academic_year_id]);
        const clashes = detectClashes(all, r.rows[0]);
        res.json({ ...r.rows[0], clashes });
    } catch (err) {
        console.error('PUT /planning/timetables', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/timetables/:id/publish', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.timetable')) return res.status(403).json({ error: 'Forbidden' });
        const rows = await loadTimetables('t.timetable_id = $1', [req.params.id]);
        if (!rows[0]) return res.status(404).json({ error: 'Not found' });
        const all = await loadTimetables('t.academic_year_id IS NOT DISTINCT FROM $1', [rows[0].academic_year_id]);
        const clashes = detectClashes(all, rows[0]);
        const teacherClashes = clashes.filter(c => c.type === 'teacher');
        if (teacherClashes.length && !req.body?.force) {
            return res.status(409).json({ error: 'Resolve teacher time clashes before publishing', clashes: teacherClashes });
        }
        const r = await pool.query(
            `UPDATE planning_timetables SET status = 'published', updated_at = NOW() WHERE timetable_id = $1 RETURNING *`,
            [req.params.id]
        );
        res.json({ ...r.rows[0], clashes });
    } catch (err) {
        console.error('POST /planning/timetables/:id/publish', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.post('/timetables/:id/unpublish', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.timetable') || !canLeadTemplates(ctx)) {
            return res.status(403).json({ error: 'Only Coordinator and above can send a published timetable back to draft' });
        }
        const r = await pool.query(
            `UPDATE planning_timetables SET status = 'draft', updated_at = NOW() WHERE timetable_id = $1 RETURNING *`,
            [req.params.id]
        );
        if (!r.rows[0]) return res.status(404).json({ error: 'Not found' });
        res.json(r.rows[0]);
    } catch (err) {
        console.error('POST /planning/timetables/:id/unpublish', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.delete('/timetables/:id', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        if (!hasMod(ctx, 'planning.timetable')) return res.status(403).json({ error: 'Forbidden' });
        await pool.query(`DELETE FROM planning_timetables WHERE timetable_id = $1`, [req.params.id]);
        res.json({ ok: true });
    } catch (err) {
        console.error('DELETE /planning/timetables', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.get('/clashes', async (req, res) => {
    try {
        const ctx = await requireActor(req, res);
        if (!ctx) return;
        const yearId = intOrNull(req.query.academic_year_id);
        const rows = await loadTimetables(
            yearId ? 't.academic_year_id = $1' : '1=1',
            yearId ? [yearId] : []
        );
        res.json({ clashes: detectClashes(rows) });
    } catch (err) {
        console.error('GET /planning/clashes', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

module.exports = router;
module.exports.releaseDueStudentFiles = releaseDueStudentFiles;
