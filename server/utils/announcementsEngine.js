const pool = require('../db');
const { createNotification } = require('./notify');

const PRIORITY_RANK = { urgent: 1, important: 2, normal: 3, info: 4 };

function isStudentRole(roleName, dashboardAccess) {
    const name = String(roleName || '').toLowerCase();
    const dash = String(dashboardAccess || '').toLowerCase();
    return dash === 'student' || name.includes('student') || name.includes('parent');
}

function isBroadcaster(ctx) {
    if (!ctx) return false;
    if (ctx.roleLevel >= 75) return true;
    if (ctx.isSuperAdmin) return true;
    if (ctx.permissions.has('announcements.manage')) return true;
    return false;
}

async function getActorContext(userId, clientOrPool = pool, extras = {}) {
    const parsedId = parseInt(userId, 10);
    if (!parsedId) return null;
    const extraStudentId = extras.studentId ? parseInt(extras.studentId, 10) : null;
    const extraFamilyId = extras.familyId ? String(extras.familyId).trim() : null;

    const userRes = await clientOrPool.query(
        `SELECT u.id, u.full_name, u.email, u.role_id, u.is_active,
                r.role_name, COALESCE(r.role_level, 50) AS role_level, r.dashboard_access
         FROM app_users u
         LEFT JOIN app_roles r ON u.role_id = r.id
         WHERE u.id = $1`,
        [parsedId]
    );
    if (userRes.rows.length === 0) return null;

    const u = userRes.rows[0];
    const roleName = (u.role_name || '').trim();
    const roleLevel = parseInt(u.role_level, 10) || 50;
    const dashboardAccess = (u.dashboard_access || '').trim().toLowerCase();
    const studentLike = isStudentRole(roleName, dashboardAccess);
    const isSuperAdmin = roleLevel >= 90 || ['admin', 'administrator', 'superadmin', 'root'].includes(roleName.toLowerCase());

    const permissions = new Set();
    try {
        const permRes = await clientOrPool.query(
            `SELECT DISTINCT LOWER(module_name) AS module_name
             FROM (
                SELECT module_name FROM role_permissions WHERE role_id = $1 AND can_read = TRUE
                UNION
                SELECT module_name FROM user_direct_permissions WHERE user_id = $2 AND can_read = TRUE
             ) p`,
            [u.role_id, parsedId]
        );
        permRes.rows.forEach((r) => {
            if (r.module_name) permissions.add(r.module_name.trim().toLowerCase());
        });
    } catch (e) { /* user_direct_permissions may not exist on very old DBs */ }

    let employee = null;
    try {
        const empRes = await clientOrPool.query(
            `SELECT e.employee_id, e.department_id, e.first_name, e.last_name, e.designation, e.status
             FROM employees e
             WHERE e.app_user_id = $1
                OR (e.email IS NOT NULL AND e.email <> '' AND LOWER(e.email) = LOWER($2))
                OR (LOWER(TRIM(e.first_name || ' ' || COALESCE(e.last_name, ''))) = LOWER(TRIM($3)))
             ORDER BY CASE WHEN e.app_user_id = $1 THEN 1 ELSE 2 END
             LIMIT 1`,
            [parsedId, u.email || '', u.full_name || '']
        );
        employee = empRes.rows[0] || null;
    } catch (e) {
        employee = null;
    }

    let student = null;
    try {
        const stuRes = await clientOrPool.query(
            `SELECT s.student_id, s.family_id, s.class_id, s.section_id, s.user_id,
                    s.first_name, s.last_name, s.status
             FROM students s
             WHERE s.user_id = $1
                OR ($2::int IS NOT NULL AND s.student_id = $2)
                OR ($3::text IS NOT NULL AND s.family_id = $3 AND LOWER(COALESCE(s.status, 'Active')) = 'active')
             ORDER BY CASE WHEN s.user_id = $1 THEN 0 WHEN $2::int IS NOT NULL AND s.student_id = $2 THEN 1 ELSE 2 END
             LIMIT 1`,
            [parsedId, extraStudentId, extraFamilyId]
        );
        student = stuRes.rows[0] || null;
    } catch (e) {
        student = null;
    }

    let assignedClasses = [];
    if (employee?.employee_id) {
        const clsRes = await clientOrPool.query(
            `SELECT DISTINCT c.class_id, c.class_name, sec.section_id, sec.section_name,
                    COALESCE(src.is_class_teacher, FALSE) AS is_class_teacher
             FROM (
                SELECT class_id, section_id, is_class_teacher
                FROM teacher_class_assignment
                WHERE employee_id = $1
                UNION
                SELECT class_id, section_id, FALSE AS is_class_teacher
                FROM attendance_coordinator_assignments
                WHERE employee_id = $1
             ) src
             JOIN classes c ON src.class_id = c.class_id
             LEFT JOIN sections sec ON src.section_id = sec.section_id
             ORDER BY c.class_name, sec.section_name`,
            [employee.employee_id]
        );
        assignedClasses = clsRes.rows;
    }

    return {
        userId: parsedId,
        fullName: u.full_name,
        email: u.email,
        roleId: u.role_id,
        roleName,
        roleLevel,
        dashboardAccess,
        isActive: u.is_active,
        isSuperAdmin,
        isStudent: studentLike || !!student,
        permissions,
        employeeId: employee?.employee_id || null,
        departmentId: employee?.department_id || null,
        studentId: student?.student_id || null,
        familyId: student?.family_id || null,
        classId: student?.class_id || null,
        sectionId: student?.section_id || null,
        assignedClasses,
    };
}

function audienceMatchSql(alias, ctx, params, startIdx) {
    const a = alias || 'a';
    let idx = startIdx;
    const parts = [];

    parts.push(`${a}.target_type = 'all_school'`);

    if (!ctx.isStudent) {
        parts.push(`${a}.target_type = 'all_staff'`);
    } else {
        parts.push(`${a}.target_type = 'all_students'`);
    }

    if (ctx.roleId) {
        parts.push(`${a}.target_type = 'role' AND ${a}.role_id = $${idx++}`);
        params.push(ctx.roleId);
    }

    if (ctx.departmentId) {
        parts.push(`${a}.target_type = 'department' AND ${a}.department_id = $${idx++}`);
        params.push(ctx.departmentId);
    }

    parts.push(`${a}.target_type = 'user' AND ${a}.user_id = $${idx++}`);
    params.push(ctx.userId);

    if (ctx.studentId) {
        parts.push(`${a}.target_type = 'student' AND ${a}.student_id = $${idx++}`);
        params.push(ctx.studentId);

        parts.push(`${a}.target_type = 'all_students'`);

        if (ctx.classId) {
            parts.push(`(${a}.target_type IN ('class', 'section') AND ${a}.class_id = $${idx++} AND (${a}.section_id IS NULL${ctx.sectionId ? ` OR ${a}.section_id = $${idx}` : ''}))`);
            params.push(ctx.classId);
            if (ctx.sectionId) {
                params.push(ctx.sectionId);
                idx += 1;
            }
        }
    }

    const clause = `EXISTS (
        SELECT 1 FROM announcement_targets ${a}
        WHERE ${a}.announcement_id = ann.announcement_id
          AND (${parts.map((p) => `(${p})`).join(' OR ')})
    )`;

    return { clause, nextIdx: idx };
}

function normalizeAudience(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const presets = Array.isArray(src.presets) ? src.presets.map((p) => String(p).trim()) : [];
    const role_ids = Array.isArray(src.role_ids) ? src.role_ids.map((n) => parseInt(n, 10)).filter(Boolean) : [];
    const department_ids = Array.isArray(src.department_ids) ? src.department_ids.map((n) => parseInt(n, 10)).filter(Boolean) : [];
    const student_ids = Array.isArray(src.student_ids) ? src.student_ids.map((n) => parseInt(n, 10)).filter(Boolean) : [];
    const user_ids = Array.isArray(src.user_ids) ? src.user_ids.map((n) => parseInt(n, 10)).filter(Boolean) : [];
    const classes = Array.isArray(src.classes)
        ? src.classes
            .map((c) => ({
                class_id: parseInt(c.class_id, 10),
                section_id: c.section_id ? parseInt(c.section_id, 10) : null,
            }))
            .filter((c) => c.class_id)
        : [];

    return { presets, role_ids, department_ids, student_ids, user_ids, classes };
}

function audienceHasTargets(audience) {
    if (!audience) return false;
    return (
        audience.presets.length > 0 ||
        audience.role_ids.length > 0 ||
        audience.department_ids.length > 0 ||
        audience.student_ids.length > 0 ||
        audience.user_ids.length > 0 ||
        audience.classes.length > 0
    );
}

function assertAudienceAllowed(ctx, audience) {
    if (isBroadcaster(ctx)) return { ok: true };

    const forbiddenPresets = audience.presets.filter((p) =>
        ['all_school', 'all_students'].includes(p)
    );
    if (forbiddenPresets.length > 0) {
        return { ok: false, error: 'School-wide and all-students targeting is available to administrators only.' };
    }
    if (audience.role_ids.length > 0) {
        return { ok: false, error: 'Role targeting is available to administrators only.' };
    }
    if (audience.department_ids.some((id) => Number(id) !== Number(ctx.departmentId))) {
        return { ok: false, error: 'You can only announce to your own department, or ask an admin for broader access.' };
    }

    const assignedKeys = new Set(
        ctx.assignedClasses.map((c) => `${c.class_id}:${c.section_id || 'all'}`)
    );
    const assignedClassIds = new Set(ctx.assignedClasses.map((c) => Number(c.class_id)));
    const assignedPairs = new Set(
        ctx.assignedClasses
            .filter((c) => c.section_id)
            .map((c) => `${c.class_id}:${c.section_id}`)
    );

    if (ctx.assignedClasses.length === 0 && (audience.classes.length > 0 || audience.student_ids.length > 0)) {
        return { ok: false, error: 'No classes are assigned to you. You can still send to staff, your department, or specific people.' };
    }

    for (const cls of audience.classes) {
        if (cls.section_id) {
            if (!assignedPairs.has(`${cls.class_id}:${cls.section_id}`) && !assignedKeys.has(`${cls.class_id}:all`)) {
                return { ok: false, error: 'You can only target classes and sections assigned to you.' };
            }
        } else if (!assignedClassIds.has(cls.class_id)) {
            return { ok: false, error: 'You can only target classes assigned to you.' };
        }
    }

    return { ok: true };
}

async function saveTargets(client, announcementId, audience) {
    await client.query('DELETE FROM announcement_targets WHERE announcement_id = $1', [announcementId]);

    const rows = [];
    for (const preset of audience.presets) {
        if (['all_school', 'all_staff', 'all_students'].includes(preset)) {
            rows.push({ type: preset });
        }
    }
    for (const roleId of audience.role_ids) rows.push({ type: 'role', role_id: roleId });
    for (const deptId of audience.department_ids) rows.push({ type: 'department', department_id: deptId });
    for (const cls of audience.classes) {
        rows.push({
            type: cls.section_id ? 'section' : 'class',
            class_id: cls.class_id,
            section_id: cls.section_id || null,
        });
    }
    for (const studentId of audience.student_ids) rows.push({ type: 'student', student_id: studentId });
    for (const userId of audience.user_ids) rows.push({ type: 'user', user_id: userId });

    for (const row of rows) {
        await client.query(
            `INSERT INTO announcement_targets
                (announcement_id, target_type, role_id, department_id, class_id, section_id, student_id, user_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
                announcementId,
                row.type,
                row.role_id || null,
                row.department_id || null,
                row.class_id || null,
                row.section_id || null,
                row.student_id || null,
                row.user_id || null,
            ]
        );
    }
}

async function resolveRecipients(client, announcementId) {
    const targets = await client.query(
        'SELECT * FROM announcement_targets WHERE announcement_id = $1',
        [announcementId]
    );

    const staffMap = new Map();
    const studentMap = new Map();

    const addStaff = (rows) => {
        for (const r of rows) {
            const uid = r.user_id ? parseInt(r.user_id, 10) : null;
            if (!uid) continue;
            if (!staffMap.has(uid)) staffMap.set(uid, { userId: uid, familyId: null, studentId: null, kind: 'staff' });
        }
    };
    const addStudents = (rows) => {
        for (const r of rows) {
            const sid = r.student_id ? parseInt(r.student_id, 10) : null;
            if (!sid) continue;
            if (!studentMap.has(sid)) {
                studentMap.set(sid, {
                    userId: r.user_id ? parseInt(r.user_id, 10) : null,
                    familyId: r.family_id || null,
                    studentId: sid,
                    kind: 'student',
                });
            }
        }
    };

    for (const t of targets.rows) {
        const type = t.target_type;
        if (type === 'all_school') {
            const staff = await client.query(
                `SELECT u.id AS user_id
                 FROM app_users u
                 LEFT JOIN app_roles r ON u.role_id = r.id
                 WHERE u.is_active = TRUE
                   AND LOWER(COALESCE(r.dashboard_access, '')) <> 'student'
                   AND LOWER(COALESCE(r.role_name, '')) NOT LIKE '%student%'`
            );
            addStaff(staff.rows);
            const students = await client.query(
                `SELECT s.student_id, s.user_id, s.family_id
                 FROM students s
                 WHERE LOWER(COALESCE(s.status, 'Active')) = 'active'`
            );
            addStudents(students.rows);
        } else if (type === 'all_staff') {
            const staff = await client.query(
                `SELECT u.id AS user_id
                 FROM app_users u
                 LEFT JOIN app_roles r ON u.role_id = r.id
                 WHERE u.is_active = TRUE
                   AND LOWER(COALESCE(r.dashboard_access, '')) <> 'student'
                   AND LOWER(COALESCE(r.role_name, '')) NOT LIKE '%student%'`
            );
            addStaff(staff.rows);
        } else if (type === 'all_students') {
            const students = await client.query(
                `SELECT s.student_id, s.user_id, s.family_id
                 FROM students s
                 WHERE LOWER(COALESCE(s.status, 'Active')) = 'active'`
            );
            addStudents(students.rows);
        } else if (type === 'role' && t.role_id) {
            const roleRow = await client.query(
                'SELECT role_name, dashboard_access FROM app_roles WHERE id = $1',
                [t.role_id]
            );
            const role = roleRow.rows[0];
            if (role && isStudentRole(role.role_name, role.dashboard_access)) {
                const students = await client.query(
                    `SELECT s.student_id, s.user_id, s.family_id
                     FROM students s
                     WHERE LOWER(COALESCE(s.status, 'Active')) = 'active'`
                );
                addStudents(students.rows);
            } else {
                const staff = await client.query(
                    `SELECT u.id AS user_id FROM app_users u
                     WHERE u.is_active = TRUE AND u.role_id = $1`,
                    [t.role_id]
                );
                addStaff(staff.rows);
            }
        } else if (type === 'department' && t.department_id) {
            const staff = await client.query(
                `SELECT e.app_user_id AS user_id
                 FROM employees e
                 WHERE e.department_id = $1
                   AND e.app_user_id IS NOT NULL
                   AND LOWER(COALESCE(e.status, 'Active')) = 'active'`,
                [t.department_id]
            );
            addStaff(staff.rows);
        } else if ((type === 'class' || type === 'section') && t.class_id) {
            const students = await client.query(
                `SELECT s.student_id, s.user_id, s.family_id
                 FROM students s
                 WHERE s.class_id = $1
                   AND ($2::int IS NULL OR s.section_id = $2)
                   AND LOWER(COALESCE(s.status, 'Active')) = 'active'`,
                [t.class_id, t.section_id || null]
            );
            addStudents(students.rows);
        } else if (type === 'student' && t.student_id) {
            const students = await client.query(
                `SELECT s.student_id, s.user_id, s.family_id
                 FROM students s WHERE s.student_id = $1`,
                [t.student_id]
            );
            addStudents(students.rows);
        } else if (type === 'user' && t.user_id) {
            const stu = await client.query(
                `SELECT s.student_id, s.user_id, s.family_id
                 FROM students s WHERE s.user_id = $1 LIMIT 1`,
                [t.user_id]
            );
            if (stu.rows.length > 0) addStudents(stu.rows);
            else addStaff([{ user_id: t.user_id }]);
        }
    }

    return [...staffMap.values(), ...studentMap.values()];
}

async function previewAudience(clientOrPool, audience, ctx) {
    const client = clientOrPool;
    const staffSet = new Set();
    const studentSet = new Set();

    const fakeAnnouncement = { presets: audience.presets, role_ids: audience.role_ids, department_ids: audience.department_ids, classes: audience.classes, student_ids: audience.student_ids, user_ids: audience.user_ids };

    const run = async (sql, params) => (await client.query(sql, params)).rows;

    if (fakeAnnouncement.presets.includes('all_school') || fakeAnnouncement.presets.includes('all_staff')) {
        const rows = await run(
            `SELECT u.id AS user_id FROM app_users u
             LEFT JOIN app_roles r ON u.role_id = r.id
             WHERE u.is_active = TRUE
               AND LOWER(COALESCE(r.dashboard_access, '')) <> 'student'
               AND LOWER(COALESCE(r.role_name, '')) NOT LIKE '%student%'`
        );
        rows.forEach((r) => staffSet.add(r.user_id));
    }
    if (fakeAnnouncement.presets.includes('all_school') || fakeAnnouncement.presets.includes('all_students')) {
        const rows = await run(
            `SELECT s.student_id FROM students s WHERE LOWER(COALESCE(s.status, 'Active')) = 'active'`
        );
        rows.forEach((r) => studentSet.add(r.student_id));
    }
    if (fakeAnnouncement.role_ids.length) {
        for (const roleId of fakeAnnouncement.role_ids) {
            const role = (await run('SELECT role_name, dashboard_access FROM app_roles WHERE id = $1', [roleId]))[0];
            if (role && isStudentRole(role.role_name, role.dashboard_access)) {
                const rows = await run(`SELECT student_id FROM students WHERE LOWER(COALESCE(status, 'Active')) = 'active'`);
                rows.forEach((r) => studentSet.add(r.student_id));
            } else {
                const rows = await run('SELECT id AS user_id FROM app_users WHERE is_active = TRUE AND role_id = $1', [roleId]);
                rows.forEach((r) => staffSet.add(r.user_id));
            }
        }
    }
    if (fakeAnnouncement.department_ids.length) {
        const rows = await run(
            `SELECT app_user_id AS user_id FROM employees
             WHERE department_id = ANY($1::int[]) AND app_user_id IS NOT NULL
               AND LOWER(COALESCE(status, 'Active')) = 'active'`,
            [fakeAnnouncement.department_ids]
        );
        rows.forEach((r) => { if (r.user_id) staffSet.add(r.user_id); });
    }
    if (fakeAnnouncement.classes.length) {
        for (const cls of fakeAnnouncement.classes) {
            const rows = await run(
                `SELECT student_id FROM students
                 WHERE class_id = $1 AND ($2::int IS NULL OR section_id = $2)
                   AND LOWER(COALESCE(status, 'Active')) = 'active'`,
                [cls.class_id, cls.section_id]
            );
            rows.forEach((r) => studentSet.add(r.student_id));
        }
    }
    if (fakeAnnouncement.student_ids.length) {
        fakeAnnouncement.student_ids.forEach((id) => studentSet.add(id));
    }
    if (fakeAnnouncement.user_ids.length) {
        const stuRows = await run(
            'SELECT student_id, user_id FROM students WHERE user_id = ANY($1::int[])',
            [fakeAnnouncement.user_ids]
        );
        const stuUserIds = new Set(stuRows.map((r) => r.user_id));
        stuRows.forEach((r) => studentSet.add(r.student_id));
        fakeAnnouncement.user_ids.forEach((id) => {
            if (!stuUserIds.has(id)) staffSet.add(id);
        });
    }

    if (ctx && ctx.userId) staffSet.delete(ctx.userId);

    return {
        staff_count: staffSet.size,
        student_count: studentSet.size,
        total: staffSet.size + studentSet.size,
    };
}

function stripHtml(text) {
    return String(text || '')
        .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/\s+/g, ' ')
        .trim();
}

function sanitizeAnnouncementHtml(html) {
    return String(html || '')
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
        .replace(/on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/javascript:/gi, '');
}

function snippet(text, max = 180) {
    const clean = stripHtml(text);
    if (clean.length <= max) return clean;
    return clean.slice(0, max - 1) + '…';
}

async function deliverAnnouncement(announcement, clientOrPool = pool) {
    if (!announcement || !announcement.show_as_notification) return { delivered: 0 };
    const client = clientOrPool;
    const recipients = await resolveRecipients(client, announcement.announcement_id);
    let delivered = 0;
    const link = `/announcements?highlight=${announcement.announcement_id}`;
    const creatorId = announcement.created_by ? parseInt(announcement.created_by, 10) : null;

    for (const rec of recipients) {
        try {
            if (creatorId && rec.userId === creatorId) continue;
            if (rec.userId) {
                const exists = await client.query(
                    `SELECT id FROM announcement_deliveries
                     WHERE announcement_id = $1 AND user_id = $2 LIMIT 1`,
                    [announcement.announcement_id, rec.userId]
                );
                if (exists.rows.length > 0) continue;
            } else if (rec.studentId) {
                const exists = await client.query(
                    `SELECT id FROM announcement_deliveries
                     WHERE announcement_id = $1 AND student_id = $2 AND user_id IS NULL LIMIT 1`,
                    [announcement.announcement_id, rec.studentId]
                );
                if (exists.rows.length > 0) continue;
            }

            const notif = await createNotification({
                userId: rec.kind === 'student' ? rec.userId : rec.userId,
                familyId: rec.kind === 'student' ? rec.familyId : null,
                studentId: rec.kind === 'student' ? rec.studentId : null,
                role: rec.kind === 'student' ? 'student' : null,
                type: 'announcement',
                title: announcement.title,
                message: snippet(announcement.body),
                link: rec.kind === 'student' ? '/' : link,
                clientOrPool: client,
            });

            await client.query(
                `INSERT INTO announcement_deliveries
                    (announcement_id, user_id, student_id, family_id, notification_id)
                 VALUES ($1, $2, $3, $4, $5)`,
                [
                    announcement.announcement_id,
                    rec.userId || null,
                    rec.studentId || null,
                    rec.familyId || null,
                    notif?.id || null,
                ]
            );
            if (notif?.id) {
                try {
                    await client.query(
                        'UPDATE notifications SET announcement_id = $1 WHERE id = $2',
                        [announcement.announcement_id, notif.id]
                    );
                } catch (e) { /* column may be added in same migration cycle */ }
            }
            delivered += 1;
        } catch (err) {
            console.error('Announcement delivery error:', err.message);
        }
    }
    return { delivered, recipient_count: recipients.length };
}

async function publishAnnouncementRow(announcementId, clientOrPool = pool) {
    const res = await clientOrPool.query(
        `UPDATE announcements
         SET status = 'published',
             published_at = COALESCE(published_at, NOW()),
             updated_at = NOW()
         WHERE announcement_id = $1
         RETURNING *`,
        [announcementId]
    );
    const row = res.rows[0];
    if (!row) return null;
    await deliverAnnouncement(row, clientOrPool);
    return row;
}

async function publishDueAnnouncements() {
    const due = await pool.query(
        `SELECT announcement_id FROM announcements
         WHERE status = 'scheduled'
           AND scheduled_at IS NOT NULL
           AND scheduled_at <= NOW()
         ORDER BY scheduled_at ASC
         LIMIT 50`
    );
    let count = 0;
    for (const row of due.rows) {
        try {
            await publishAnnouncementRow(row.announcement_id);
            count += 1;
            console.log(`📢 Scheduled announcement #${row.announcement_id} published`);
        } catch (err) {
            console.error(`Failed to publish scheduled announcement #${row.announcement_id}:`, err.message);
        }
    }
    return count;
}

async function expireAnnouncements() {
    const res = await pool.query(
        `UPDATE announcements
         SET status = 'expired', updated_at = NOW()
         WHERE status = 'published'
           AND ends_at IS NOT NULL
           AND ends_at < NOW()`
    );
    return res.rowCount || 0;
}

function formatAudienceSummary(targets) {
    if (!targets || targets.length === 0) return 'No audience';
    const labels = [];
    for (const t of targets) {
        if (t.target_type === 'all_school') labels.push('Entire school');
        else if (t.target_type === 'all_staff') labels.push('All staff');
        else if (t.target_type === 'all_students') labels.push('All students');
        else if (t.target_type === 'role') labels.push(t.role_name ? `Role: ${t.role_name}` : 'Role');
        else if (t.target_type === 'department') labels.push(t.department_name ? `Dept: ${t.department_name}` : 'Department');
        else if (t.target_type === 'class' || t.target_type === 'section') {
            const cls = t.class_name || 'Class';
            const sec = t.section_name ? `-${t.section_name}` : '';
            labels.push(`${cls}${sec}`);
        } else if (t.target_type === 'student') labels.push(t.student_name || 'Student');
        else if (t.target_type === 'user') labels.push(t.user_name || 'User');
    }
    const unique = [...new Set(labels)];
    if (unique.length <= 3) return unique.join(', ');
    return `${unique.slice(0, 3).join(', ')} +${unique.length - 3} more`;
}

module.exports = {
    PRIORITY_RANK,
    getActorContext,
    isBroadcaster,
    isStudentRole,
    audienceMatchSql,
    normalizeAudience,
    audienceHasTargets,
    assertAudienceAllowed,
    saveTargets,
    resolveRecipients,
    previewAudience,
    deliverAnnouncement,
    publishAnnouncementRow,
    publishDueAnnouncements,
    expireAnnouncements,
    formatAudienceSummary,
    stripHtml,
    sanitizeAnnouncementHtml,
};
