const router = require('express').Router();
const pool = require('../db');
const { getActorContext } = require('../utils/announcementsEngine');

const SUPERVISOR_MODULES = [
    'attendance', 'academic', 'exams', 'marks', 'result', 'exam_fees',
    'fees', 'classes', 'sections', 'dashboard', 'announcements', 'planning', 'live'
];

function canRead(ctx, module) {
    if (!ctx) return false;
    if (ctx.roleLevel >= 90 || ctx.isSuperAdmin) return true;
    const m = String(module || '').toLowerCase();
    if (ctx.roleLevel >= 65 && SUPERVISOR_MODULES.some((s) => m === s || m.startsWith(s + '.'))) {
        return true;
    }
    if (ctx.permissions.has(m)) return true;
    const parent = m.includes('.') ? m.split('.')[0] : null;
    if (parent && ctx.permissions.has(parent)) return true;
    for (const p of ctx.permissions) {
        if (p.startsWith(m + '.')) return true;
    }
    return false;
}

function isStudentAccount(ctx) {
    const dash = String(ctx.dashboardAccess || '').toLowerCase();
    const role = String(ctx.roleName || '').toLowerCase();
    return dash === 'student' || role.includes('student') || role.includes('parent');
}

router.get('/', async (req, res) => {
    try {
        const userId = parseInt(req.query.user_id, 10);
        const q = String(req.query.q || '').trim();
        if (!userId) return res.status(400).json({ error: 'user_id is required' });
        if (q.length < 2) {
            return res.json({ students: [], staff: [], users: [], families: [], classes: [] });
        }

        const ctx = await getActorContext(userId, pool, {
            studentId: req.query.student_id,
            familyId: req.query.family_id,
        });
        if (!ctx || !ctx.isActive) {
            return res.status(401).json({ error: 'Invalid or inactive user' });
        }

        const studentUser = isStudentAccount(ctx);
        const like = `%${q}%`;
        const empty = { students: [], staff: [], users: [], families: [], classes: [] };

        const canStudents = !studentUser && (
            canRead(ctx, 'students.details')
            || canRead(ctx, 'students')
            || canRead(ctx, 'fees.collect')
            || canRead(ctx, 'fees')
            || canRead(ctx, 'attendance.students')
        );
        const canOwnStudent = studentUser && !!ctx.studentId;
        const canStaff = !studentUser && (canRead(ctx, 'hrm.employees') || canRead(ctx, 'hrm') || canRead(ctx, 'attendance.staff'));
        const canUsers = !studentUser && (canRead(ctx, 'settings.users') || canRead(ctx, 'settings'));
        const canFamilies = !studentUser && (canRead(ctx, 'students.families') || canRead(ctx, 'students.details') || canRead(ctx, 'fees.collect'));
        const canClasses = !studentUser && (canRead(ctx, 'academic.classes') || canRead(ctx, 'academic'));

        const restrictTeacherClasses = !studentUser
            && ctx.roleLevel < 65
            && Array.isArray(ctx.assignedClasses)
            && ctx.assignedClasses.length > 0
            && !canRead(ctx, 'students.details')
            && !canRead(ctx, 'fees.collect');

        const tasks = [];

        if (canStudents || canOwnStudent) {
            tasks.push((async () => {
                const params = [like];
                let sql = `
                    SELECT s.student_id, s.admission_no, s.family_id, s.status,
                           TRIM(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')) AS full_name,
                           s.father_name, c.class_name, sec.section_name
                    FROM students s
                    LEFT JOIN classes c ON s.class_id = c.class_id
                    LEFT JOIN sections sec ON s.section_id = sec.section_id
                    WHERE (
                        s.first_name ILIKE $1 OR s.last_name ILIKE $1
                        OR (s.first_name || ' ' || COALESCE(s.last_name,'')) ILIKE $1
                        OR s.admission_no ILIKE $1 OR s.roll_no ILIKE $1
                        OR s.father_name ILIKE $1 OR s.family_id ILIKE $1
                        OR s.student_mobile ILIKE $1 OR s.father_phone ILIKE $1
                    )`;
                if (canOwnStudent && !canStudents) {
                    params.push(ctx.studentId);
                    sql += ` AND s.student_id = $2`;
                } else if (restrictTeacherClasses) {
                    const classIds = [...new Set(ctx.assignedClasses.map((c) => c.class_id).filter(Boolean))];
                    params.push(classIds);
                    sql += ` AND s.class_id = ANY($${params.length}::int[])`;
                }
                sql += ' ORDER BY s.first_name LIMIT 8';
                const rows = (await pool.query(sql, params)).rows;
                empty.students = rows.map((r) => ({
                    id: r.student_id,
                    title: r.full_name || 'Student',
                    subtitle: [r.admission_no, r.class_name && r.section_name ? `${r.class_name} ${r.section_name}` : r.class_name, r.father_name ? `S/O ${r.father_name}` : '']
                        .filter(Boolean).join(' · '),
                    href: studentUser ? '/' : `/students/profile/${r.student_id}`,
                    kind: 'student',
                }));
            })());
        }

        if (canStaff) {
            tasks.push((async () => {
                const rows = (await pool.query(
                    `SELECT e.employee_id, e.designation, e.phone, d.department_name,
                            TRIM(COALESCE(e.first_name,'') || ' ' || COALESCE(e.last_name,'')) AS full_name
                     FROM employees e
                     LEFT JOIN departments d ON e.department_id = d.department_id
                     WHERE e.first_name ILIKE $1 OR e.last_name ILIKE $1
                        OR (e.first_name || ' ' || COALESCE(e.last_name,'')) ILIKE $1
                        OR e.phone ILIKE $1 OR e.cnic ILIKE $1 OR e.email ILIKE $1
                        OR e.designation ILIKE $1 OR d.department_name ILIKE $1
                     ORDER BY e.first_name
                     LIMIT 8`,
                    [like]
                )).rows;
                empty.staff = rows.map((r) => ({
                    id: r.employee_id,
                    title: r.full_name || 'Staff',
                    subtitle: [r.designation, r.department_name].filter(Boolean).join(' · '),
                    href: `/hrm/employees/${r.employee_id}`,
                    kind: 'staff',
                }));
            })());
        }

        if (canUsers) {
            tasks.push((async () => {
                const rows = (await pool.query(
                    `SELECT u.id, u.username, u.full_name, u.email, r.role_name
                     FROM app_users u
                     LEFT JOIN app_roles r ON u.role_id = r.id
                     WHERE u.full_name ILIKE $1 OR u.username ILIKE $1 OR u.email ILIKE $1 OR r.role_name ILIKE $1
                     ORDER BY u.full_name
                     LIMIT 8`,
                    [like]
                )).rows;
                empty.users = rows.map((r) => ({
                    id: r.id,
                    title: r.full_name || r.username,
                    subtitle: [r.username, r.role_name].filter(Boolean).join(' · '),
                    href: '/settings/users',
                    kind: 'user',
                }));
            })());
        }

        if (canFamilies) {
            tasks.push((async () => {
                const rows = (await pool.query(
                    `SELECT s.family_id,
                            MAX(s.father_name) AS father_name,
                            COUNT(*)::int AS members
                     FROM students s
                     WHERE s.family_id IS NOT NULL AND TRIM(s.family_id) <> ''
                       AND (s.family_id ILIKE $1 OR s.father_name ILIKE $1)
                     GROUP BY s.family_id
                     ORDER BY MAX(s.father_name)
                     LIMIT 8`,
                    [like]
                )).rows;
                empty.families = rows.map((r) => ({
                    id: r.family_id,
                    title: r.father_name ? `${r.father_name}'s family` : `Family ${r.family_id}`,
                    subtitle: `${r.family_id} · ${r.members} member${r.members === 1 ? '' : 's'}`,
                    href: '/students/families',
                    kind: 'family',
                }));
            })());
        }

        if (canClasses) {
            tasks.push((async () => {
                const rows = (await pool.query(
                    `SELECT c.class_id, c.class_name, sec.section_id, sec.section_name
                     FROM classes c
                     LEFT JOIN sections sec ON sec.class_id = c.class_id
                     WHERE c.class_name ILIKE $1 OR sec.section_name ILIKE $1
                     ORDER BY c.class_name, sec.section_name
                     LIMIT 8`,
                    [like]
                )).rows;
                empty.classes = rows.map((r) => ({
                    id: `${r.class_id}-${r.section_id || 0}`,
                    title: r.section_name ? `${r.class_name} — ${r.section_name}` : r.class_name,
                    subtitle: 'Class / Section',
                    href: '/academic/classes',
                    kind: 'class',
                }));
            })());
        }

        await Promise.all(tasks);
        res.json(empty);
    } catch (err) {
        console.error('global search error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
