const express = require('express');
const router = express.Router();
const pool = require('../db');
const { PKT_CURRENT_DATE_SQL, pktDateStr } = require('../utils/feeBillingHelpers');

// ─── helpers ────────────────────────────────────────────────────────────────
const fmt = (d) => {
    if (!d) return '';
    const dt = new Date(pktDateStr(d) + 'T00:00:00+05:00');
    return dt.toLocaleDateString('en-US', { timeZone: 'Asia/Karachi', month: 'short', day: 'numeric' });
};

/** SQL predicate ensuring a slip belongs to an active student or family with at least one active student. */
const ACTIVE_SLIP_ACCOUNT_SQL = `(
    (ms.family_id IS NULL AND LOWER(COALESCE(s.status, 'Active')) = 'active')
    OR
    (ms.family_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM students s2
        WHERE s2.family_id = ms.family_id
          AND LOWER(COALESCE(s2.status, 'Active')) = 'active'
    ))
)`;

/** SQL predicate identifying non-system Extra fee line items (charged via Extra Charge or non-tuition/non-arrears heads). */
const EXTRA_LINE_ITEM_FILTER_SQL = `(
    COALESCE(sli.is_carried_forward, FALSE) = FALSE
    AND COALESCE(sli.is_waived, FALSE) = FALSE
    AND sli.amount > 0
    AND (fh.head_type IS NULL OR LOWER(TRIM(fh.head_type)) NOT IN ('prev_balance', 'tuition'))
    AND COALESCE(sli.head_id, 0) <> 1
    AND LOWER(COALESCE(sli.head_name, '')) NOT LIKE '%tuition%'
    AND LOWER(COALESCE(sli.head_name, '')) NOT LIKE '%tution%'
    AND LOWER(COALESCE(sli.head_name, '')) NOT LIKE '%family monthly fee%'
    AND NOT (LOWER(COALESCE(sli.head_name, '')) LIKE '%monthly fee%' AND LOWER(COALESCE(sli.head_name, '')) NOT LIKE '%previous%')
    AND LOWER(COALESCE(sli.head_name, '')) NOT LIKE '%previous balance%'
    AND LOWER(COALESCE(sli.head_name, '')) NOT LIKE '%opening balance%'
    AND LOWER(COALESCE(sli.head_name, '')) NOT LIKE '%advance%'
)`;

async function getExtraFeeStats() {
    const [monthExtraRes, allExtraRes, voucherBalRes, scheduledRes] = await Promise.all([
        pool.query(`
            SELECT
                COALESCE(SUM(sli.amount), 0) AS billed,
                COALESCE(SUM(LEAST(sli.amount, COALESCE(sli.paid_amount, 0))), 0) AS collected,
                COALESCE(SUM(GREATEST(0, sli.amount - COALESCE(sli.paid_amount, 0))), 0) AS balance
            FROM slip_line_items sli
            JOIN monthly_fee_slips ms ON ms.slip_id = sli.slip_id
            LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
            WHERE (ms.month = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL}) OR (ms.months_list IS NOT NULL AND EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})::int = ANY(ms.months_list)))
              AND ms.year = EXTRACT(YEAR FROM ${PKT_CURRENT_DATE_SQL})
              AND (ms.status IS NULL OR LOWER(ms.status) NOT IN ('settled', 'satteled'))
              AND ${EXTRA_LINE_ITEM_FILTER_SQL}
        `),
        pool.query(`
            SELECT
                COALESCE(SUM(sli.amount), 0) AS billed,
                COALESCE(SUM(LEAST(sli.amount, COALESCE(sli.paid_amount, 0))), 0) AS collected
            FROM slip_line_items sli
            JOIN monthly_fee_slips ms ON ms.slip_id = sli.slip_id
            LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
            WHERE (ms.status IS NULL OR LOWER(ms.status) NOT IN ('settled', 'satteled'))
              AND ${EXTRA_LINE_ITEM_FILTER_SQL}
        `),
        pool.query(`
            WITH slip_cf AS (
                SELECT
                    ms.slip_id,
                    COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id) AS acct,
                    ms.status,
                    ROW_NUMBER() OVER (
                        PARTITION BY COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id)
                        ORDER BY ms.year DESC, ms.month DESC, ms.slip_id DESC
                    ) AS rn,
                    EXISTS (
                        SELECT 1 FROM slip_line_items sli2
                        LEFT JOIN fee_heads fh2 ON fh2.head_id = sli2.head_id
                        WHERE sli2.slip_id = ms.slip_id
                          AND (fh2.head_type = 'prev_balance' OR sli2.head_name ILIKE '%previous balance%' OR sli2.head_name ILIKE '%opening balance%')
                          AND sli2.amount > 0
                    ) AS has_prev_balance
                FROM monthly_fee_slips ms
                LEFT JOIN students s ON ms.student_id = s.student_id
            )
            SELECT COALESCE(SUM(GREATEST(0, sli.amount - COALESCE(sli.paid_amount, 0))), 0) AS voucher_balance
            FROM slip_line_items sli
            JOIN slip_cf sc ON sc.slip_id = sli.slip_id
            LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
            WHERE LOWER(TRIM(sc.status)) IN ('unpaid', 'partial')
              AND (
                  sc.rn = 1
                  OR NOT EXISTS (
                      SELECT 1 FROM slip_cf sc2
                      WHERE sc2.acct = sc.acct
                        AND sc2.rn < sc.rn
                        AND sc2.has_prev_balance = true
                  )
              )
              AND ${EXTRA_LINE_ITEM_FILTER_SQL}
        `),
        pool.query(`
            SELECT
                COALESCE(SUM(amount), 0) AS scheduled_amount,
                COUNT(*) AS scheduled_count
            FROM pending_family_adjustments
            WHERE status = 'pending'
              AND COALESCE(is_carried_forward, FALSE) = FALSE
        `),
    ]);

    const mRow = monthExtraRes.rows[0] || {};
    const aRow = allExtraRes.rows[0] || {};
    const vRow = voucherBalRes.rows[0] || {};
    const sRow = scheduledRes.rows[0] || {};

    const voucherExtraBalance = parseFloat(vRow.voucher_balance) || 0;
    const scheduledExtraBalance = parseFloat(sRow.scheduled_amount) || 0;

    return {
        this_month_extra_billed: parseFloat(mRow.billed) || 0,
        this_month_extra_collected: parseFloat(mRow.collected) || 0,
        this_month_extra_balance: parseFloat(mRow.balance) || 0,
        total_extra_billed: parseFloat(aRow.billed) || 0,
        total_extra_collected: parseFloat(aRow.collected) || 0,
        voucher_extra_balance: voucherExtraBalance,
        scheduled_extra_balance: scheduledExtraBalance,
        scheduled_extra_count: parseInt(sRow.scheduled_count, 10) || 0,
        extra_balance: voucherExtraBalance + scheduledExtraBalance,
    };
}

// ============================================================
//  TEACHER DASHBOARD  GET /dashboard/teacher?user_id=
// ============================================================
router.get('/teacher', async (req, res) => {
    const { user_id } = req.query;
    if (!user_id) return res.status(400).json({ error: 'user_id required' });

    try {
        // Find employee record linked to this app_user with multi-level fallback
        const empRes = await pool.query(
            `SELECT e.employee_id, e.first_name, e.last_name, e.designation
             FROM employees e
             WHERE e.app_user_id = $1
                OR (e.email IS NOT NULL AND e.email <> '' AND LOWER(e.email) = (SELECT LOWER(email) FROM app_users WHERE id = $1))
                OR (e.employee_id = $1)
                OR (LOWER(TRIM(e.first_name || ' ' || COALESCE(e.last_name, ''))) = (SELECT LOWER(TRIM(full_name)) FROM app_users WHERE id = $1))
             ORDER BY 
                CASE 
                    WHEN e.app_user_id = $1 THEN 1
                    WHEN e.email IS NOT NULL AND LOWER(e.email) = (SELECT LOWER(email) FROM app_users WHERE id = $1) THEN 2
                    WHEN e.employee_id = $1 THEN 3
                    ELSE 4
                END ASC
             LIMIT 1`,
            [user_id]
        );
        const employee = empRes.rows[0] || null;
        const emp_id = employee?.employee_id || null;

        const [
            classesRes,
            subjectsRes,
            todayAttSummaryRes,
            staffTodayRes,
            recentMarkedRes,
            upcomingExamsRes,
        ] = await Promise.all([
            // Assigned classes + student counts (including coordinator assignments)
            emp_id ? pool.query(`
                WITH combined_classes AS (
                    SELECT class_id, section_id, is_class_teacher FROM teacher_class_assignment WHERE employee_id = $1
                    UNION
                    SELECT class_id, section_id, false AS is_class_teacher FROM attendance_coordinator_assignments WHERE employee_id = $1
                )
                SELECT c.class_id, c.class_name,
                       sec.section_id, sec.section_name,
                       COALESCE(bool_or(tca.is_class_teacher), false) AS is_class_teacher,
                       COUNT(DISTINCT s.student_id) FILTER (WHERE s.status='Active') AS student_count
                FROM combined_classes tca
                JOIN classes c ON tca.class_id = c.class_id
                LEFT JOIN sections sec ON tca.section_id = sec.section_id
                LEFT JOIN students s ON s.class_id = c.class_id AND s.section_id = sec.section_id
                GROUP BY c.class_id, c.class_name, sec.section_id, sec.section_name
                ORDER BY c.class_name, sec.section_name`, [emp_id])
                : Promise.resolve({ rows: [] }),

            // Assigned subjects
            emp_id ? pool.query(`
                SELECT s.subject_id, s.subject_name, s.subject_code,
                       c.class_name, sec.section_name
                FROM teacher_subject_assignment tsa
                JOIN subjects s ON tsa.subject_id = s.subject_id
                JOIN sections sec ON sec.section_id = s.section_id
                JOIN classes c ON c.class_id = sec.class_id
                WHERE tsa.employee_id = $1
                ORDER BY c.class_name, sec.section_name, s.subject_name`, [emp_id])
                : Promise.resolve({ rows: [] }),

            // Today's attendance summary for teacher's classes (including coordinator delegations)
            emp_id ? pool.query(`
                WITH combined_classes AS (
                    SELECT class_id, section_id FROM teacher_class_assignment WHERE employee_id = $1
                    UNION
                    SELECT class_id, section_id FROM attendance_coordinator_assignments WHERE employee_id = $1
                )
                SELECT c.class_name, c.class_id, sec.section_name, sec.section_id,
                       COUNT(DISTINCT s.student_id) FILTER (WHERE s.status='Active') AS total_students,
                       COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = ${PKT_CURRENT_DATE_SQL} AND sa.status='Present') AS present,
                       COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = ${PKT_CURRENT_DATE_SQL} AND sa.status='Absent')  AS absent,
                       COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = ${PKT_CURRENT_DATE_SQL} AND sa.status='Late')    AS late,
                       COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = ${PKT_CURRENT_DATE_SQL})                         AS marked
                FROM combined_classes tca
                JOIN classes c ON tca.class_id = c.class_id
                JOIN sections sec ON tca.section_id = sec.section_id
                LEFT JOIN students s ON s.class_id = c.class_id AND s.section_id = sec.section_id
                LEFT JOIN student_attendance sa ON sa.student_id = s.student_id AND sa.attendance_date = ${PKT_CURRENT_DATE_SQL}
                GROUP BY c.class_id, c.class_name, sec.section_id, sec.section_name
                ORDER BY c.class_name, sec.section_name`, [emp_id])
                : Promise.resolve({ rows: [] }),

            // Teacher's own attendance today
            emp_id ? pool.query(`
                SELECT status, check_in_time, check_out_time
                FROM staff_attendance
                WHERE employee_id=$1 AND attendance_date=${PKT_CURRENT_DATE_SQL} LIMIT 1`, [emp_id])
                : Promise.resolve({ rows: [] }),

            // Last 10 attendance entries made
            emp_id ? pool.query(`
                WITH combined_classes AS (
                    SELECT class_id, section_id FROM teacher_class_assignment WHERE employee_id = $1
                    UNION
                    SELECT class_id, section_id FROM attendance_coordinator_assignments WHERE employee_id = $1
                )
                SELECT sa.attendance_date, c.class_name, sec.section_name,
                       COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.status='Present') AS present,
                       COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.status='Absent')  AS absent,
                       COUNT(DISTINCT sa.attendance_id)                                     AS total
                FROM combined_classes tca
                JOIN classes c ON tca.class_id = c.class_id
                JOIN sections sec ON tca.section_id = sec.section_id
                JOIN students st ON st.class_id = c.class_id AND st.section_id = sec.section_id
                JOIN student_attendance sa ON sa.student_id = st.student_id
                WHERE sa.attendance_date IS NOT NULL
                GROUP BY sa.attendance_date, c.class_name, sec.section_name
                ORDER BY sa.attendance_date DESC, c.class_name, sec.section_name LIMIT 10`, [emp_id])
                : Promise.resolve({ rows: [] }),

            // Upcoming exams (exams module placeholder graceful fallback)
            pool.query(`
                SELECT table_name FROM information_schema.tables
                WHERE table_schema='public' AND table_name='exams' LIMIT 1`),
        ]);

        res.json({
            role: 'teacher',
            teacher: employee ? {
                name: `${employee.first_name || ''} ${employee.last_name || ''}`.trim() || 'Teacher',
                designation: employee.designation || 'Teacher',
                employee_id: employee.employee_id || null,
            } : { name: 'Teacher', designation: 'Teacher', employee_id: null },

            classes: classesRes.rows.map(c => ({
                id: c.class_id,
                class_name: c.class_name,
                section_name: c.section_name || '',
                total_students: parseInt(c.student_count || 0),
                is_class_teacher: !!c.is_class_teacher,
                subject_name: '',
            })),

            subjects: subjectsRes.rows.map(s => ({
                id: s.subject_id,
                subject_name: s.subject_name,
                class_name: s.class_name || '',
                section_name: s.section_name || '',
            })),

            my_att_today: staffTodayRes.rows[0]
                ? { status: staffTodayRes.rows[0].status, check_in: staffTodayRes.rows[0].check_in_time }
                : null,

            class_att_today: todayAttSummaryRes.rows.map(r => ({
                class_id: r.class_id,
                class_name: r.class_name,
                section_name: r.section_name || '',
                total: parseInt(r.total_students || 0),
                present: parseInt(r.present || 0),
                absent: parseInt(r.absent || 0),
                late: parseInt(r.late || 0),
                marked: parseInt(r.marked || 0) > 0 ? 1 : 0,
            })),

            recent_att: recentMarkedRes.rows.map(r => ({
                date: r.attendance_date,
                class_name: r.class_name,
                section_name: r.section_name || '',
                total: parseInt(r.total || 0),
                present: parseInt(r.present || 0),
                absent: parseInt(r.absent || 0),
            })),
        });
    } catch (err) {
        console.error('[Dashboard/Teacher]', err);
        res.status(500).json({ error: err.message });
    }
});

// ============================================================
//  ACCOUNTANT / FINANCE DASHBOARD  GET /dashboard/accountant
// ============================================================
router.get('/accountant', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const [
            todayRes,
            monthRes,
            pendingRes,
            totalStudRes,
            totalStaffRes,
            totalClassesRes,
            feeChartRes,
            recentPayRes,
            monthlyChartRes,
            thisMonthTuitionBilledRes,
            thisMonthTuitionAndPrevRes,
            thisMonthRemainingDuesRes,
            thisMonthExpensesRes,
            activeStudentPendingRes,
            inactiveStudentPendingRes,
            thisMonthAdvanceRes,
            trustedStudentsRes,
            extraFeeStats,
        ] = await Promise.all([
            pool.query(`
                SELECT COALESCE(SUM(amount_paid),0) AS collected
                FROM fee_payments WHERE payment_date::date = ${PKT_CURRENT_DATE_SQL}`),

            pool.query(`
                SELECT COALESCE(SUM(amount_paid),0) AS collected
                FROM fee_payments
                WHERE EXTRACT(MONTH FROM payment_date)=EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})
                  AND EXTRACT(YEAR  FROM payment_date)=EXTRACT(YEAR  FROM ${PKT_CURRENT_DATE_SQL})`),

            // Total pending fees (latest slip per account + unbilled inactive OPB, plus older unpaid slips not folded into newer slips)
            pool.query(`
                WITH slip_cf AS (
                    SELECT 
                        ms.slip_id,
                        COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id) as acct,
                        ms.family_id,
                        ms.student_id,
                        ms.status,
                        s.category,
                        GREATEST(0, ms.total_amount - ms.paid_amount) AS remaining_due,
                        ROW_NUMBER() OVER (
                            PARTITION BY COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id)
                            ORDER BY ms.year DESC, ms.month DESC, ms.slip_id DESC
                        ) as rn,
                        EXISTS (
                            SELECT 1 FROM slip_line_items sli
                            LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                            WHERE sli.slip_id = ms.slip_id 
                              AND (fh.head_type = 'prev_balance' OR sli.head_name ILIKE '%previous balance%' OR sli.head_name ILIKE '%opening balance%')
                              AND sli.amount > 0
                        ) as has_prev_balance
                    FROM monthly_fee_slips ms
                    LEFT JOIN students s ON ms.student_id = s.student_id
                )
                SELECT (
                    COALESCE((
                        SELECT SUM(sc1.remaining_due)
                        FROM slip_cf sc1
                        WHERE LOWER(TRIM(sc1.status)) IN ('unpaid', 'partial')
                          AND (sc1.category IS NULL OR LOWER(TRIM(sc1.category)) != 'trusted')
                          AND (
                              sc1.rn = 1
                              OR NOT EXISTS (
                                  SELECT 1 FROM slip_cf sc2
                                  WHERE sc2.acct = sc1.acct
                                    AND sc2.rn < sc1.rn
                                    AND sc2.has_prev_balance = true
                              )
                          )
                    ), 0)
                    +
                    COALESCE((
                        SELECT SUM(GREATEST(0, f.opening_balance - COALESCE(f.opening_balance_paid, 0)))
                        FROM families f
                        WHERE NOT EXISTS (
                            SELECT 1 FROM students s2 
                            WHERE s2.family_id = f.family_id AND LOWER(COALESCE(s2.status, 'Active')) = 'active'
                        )
                        AND NOT EXISTS (
                            SELECT 1 FROM monthly_fee_slips ms2
                            WHERE ms2.family_id = f.family_id AND LOWER(TRIM(ms2.status)) IN ('unpaid', 'partial')
                        )
                    ), 0)
                ) AS pending`),

            pool.query(`SELECT COUNT(*) AS total FROM students WHERE status='Active'`),
            pool.query(`SELECT COUNT(*) AS total FROM employees WHERE status = 'Active'`),
            pool.query(`SELECT COUNT(*) AS total FROM classes`),

            // Daily last 14 days
            pool.query(`
                SELECT payment_date::date AS date, COALESCE(SUM(amount_paid),0) AS amount
                FROM fee_payments
                WHERE payment_date::date >= ${PKT_CURRENT_DATE_SQL} - INTERVAL '13 days'
                GROUP BY payment_date::date ORDER BY payment_date::date ASC`),

            // Recent payments (today and recent payments)
            pool.query(`
                SELECT fp.payment_id, fp.amount_paid, fp.payment_date, fp.payment_method, fp.received_by, fp.reference_no, fp.created_at,
                       COALESCE(
                           NULLIF(TRIM(CONCAT_WS(' ', s.first_name, s.last_name)), ''),
                           NULLIF(TRIM(CONCAT_WS(' ', fam_s.first_name, fam_s.last_name)), ''),
                           NULLIF(TRIM(f.family_name), ''),
                           NULLIF(TRIM(f.primary_contact_name), ''),
                           'Student #' || COALESCE(mfs.student_id::text, fp.slip_id::text)
                       ) AS student_name,
                       COALESCE(s.first_name, fam_s.first_name, '') AS first_name,
                       COALESCE(s.last_name, fam_s.last_name, '') AS last_name,
                       COALESCE(s.father_name, fam_s.father_name, f.primary_contact_name, '') AS father_name,
                       COALESCE(s.admission_no, fam_s.admission_no, CASE WHEN mfs.family_id IS NOT NULL THEN 'Fam-' || mfs.family_id ELSE '—' END) AS admission_no,
                       COALESCE(c.class_name, c_slip.class_name, c_fam.class_name, '—') AS class_name,
                       mfs.slip_id, mfs.month, mfs.year, mfs.months_list, mfs.has_multi_months, mfs.is_family_slip, mfs.family_id, mfs.status AS slip_status
                FROM fee_payments fp
                JOIN monthly_fee_slips mfs ON fp.slip_id=mfs.slip_id
                LEFT JOIN students s ON mfs.student_id=s.student_id
                LEFT JOIN families f ON f.family_id = COALESCE(mfs.family_id, s.family_id)
                LEFT JOIN LATERAL (
                    SELECT s2.student_id, s2.first_name, s2.last_name, s2.admission_no, s2.father_name, s2.class_id
                    FROM students s2
                    WHERE s2.family_id = mfs.family_id
                    ORDER BY CASE WHEN LOWER(COALESCE(s2.status, 'Active')) = 'active' THEN 0 ELSE 1 END, s2.student_id ASC
                    LIMIT 1
                ) fam_s ON (mfs.student_id IS NULL OR s.student_id IS NULL) AND mfs.family_id IS NOT NULL
                LEFT JOIN classes c ON s.class_id=c.class_id
                LEFT JOIN classes c_slip ON mfs.class_id=c_slip.class_id
                LEFT JOIN classes c_fam ON fam_s.class_id=c_fam.class_id
                ORDER BY fp.payment_date DESC, fp.payment_id DESC LIMIT 50`),

            // Monthly totals last 6 months
            pool.query(`
                SELECT TO_CHAR(DATE_TRUNC('month', payment_date),'Mon YY') AS month_label,
                       COALESCE(SUM(amount_paid),0) AS amount
                FROM fee_payments
                WHERE payment_date >= ${PKT_CURRENT_DATE_SQL} - INTERVAL '5 months'
                GROUP BY DATE_TRUNC('month', payment_date)
                ORDER BY DATE_TRUNC('month', payment_date) ASC`),

            // Current Month Pure Tuition Billed (Only tuition fee line items, excluding trusted/settled)
            pool.query(`
                SELECT COALESCE(SUM(
                    COALESCE(
                        (
                            SELECT SUM(sli.amount)
                            FROM slip_line_items sli
                            WHERE sli.slip_id = ms.slip_id
                              AND (
                                  sli.head_name ILIKE '%tuition%'
                                  OR sli.head_name ILIKE '%tution%'
                                  OR sli.head_name ILIKE '%family monthly fee%'
                                  OR (sli.head_name ILIKE '%monthly fee%' AND sli.head_name NOT ILIKE '%previous%')
                                  OR sli.head_id = 1
                              )
                              AND sli.head_name NOT ILIKE '%previous balance%'
                              AND sli.head_name NOT ILIKE '%advance%'
                        ),
                        0
                    )
                ), 0) AS total
                FROM monthly_fee_slips ms
                LEFT JOIN students s ON ms.student_id = s.student_id
                WHERE (ms.month = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL}) OR (ms.months_list IS NOT NULL AND EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})::int = ANY(ms.months_list)))
                  AND ms.year = EXTRACT(YEAR FROM ${PKT_CURRENT_DATE_SQL})
                  AND (s.category IS NULL OR LOWER(TRIM(s.category)) != 'trusted')
                  AND (ms.status IS NULL OR LOWER(ms.status) NOT IN ('settled', 'satteled'))
                  AND ${ACTIVE_SLIP_ACCOUNT_SQL}
            `),

            // Current Month Tuition + Previous Balance Billed
            pool.query(`
                SELECT COALESCE(SUM(
                    COALESCE(
                        (
                            SELECT SUM(sli.amount)
                            FROM slip_line_items sli
                            WHERE sli.slip_id = ms.slip_id
                              AND (
                                  sli.head_name ILIKE '%tuition%'
                                  OR sli.head_name ILIKE '%tution%'
                                  OR sli.head_name ILIKE '%family monthly fee%'
                                  OR (sli.head_name ILIKE '%monthly fee%' AND sli.head_name NOT ILIKE '%previous%')
                                  OR sli.head_name ILIKE '%previous balance%'
                                  OR sli.head_id = 1
                              )
                              AND sli.head_name NOT ILIKE '%advance%'
                        ),
                        0
                    )
                ), 0) AS total
                FROM monthly_fee_slips ms
                LEFT JOIN students s ON ms.student_id = s.student_id
                WHERE (ms.month = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL}) OR (ms.months_list IS NOT NULL AND EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})::int = ANY(ms.months_list)))
                  AND ms.year = EXTRACT(YEAR FROM ${PKT_CURRENT_DATE_SQL})
                  AND (s.category IS NULL OR LOWER(TRIM(s.category)) != 'trusted')
                  AND (ms.status IS NULL OR LOWER(ms.status) NOT IN ('settled', 'satteled'))
                  AND ${ACTIVE_SLIP_ACCOUNT_SQL}
            `),

            // Current Month Remaining Dues (Unpaid balance of current month slips, excluding trusted/settled)
            pool.query(`
                SELECT COALESCE(SUM(GREATEST(0, ms.total_amount - ms.paid_amount)), 0) AS total
                FROM monthly_fee_slips ms
                LEFT JOIN students s ON ms.student_id = s.student_id
                WHERE (ms.month = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL}) OR (ms.months_list IS NOT NULL AND EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})::int = ANY(ms.months_list)))
                  AND ms.year = EXTRACT(YEAR FROM ${PKT_CURRENT_DATE_SQL})
                  AND (s.category IS NULL OR LOWER(TRIM(s.category)) != 'trusted')
                  AND (ms.status IS NULL OR LOWER(ms.status) NOT IN ('paid', 'settled', 'satteled'))
            `),

            // Current Month Expenses
            pool.query(`
                SELECT COALESCE(SUM(amount), 0) AS total
                FROM expenses
                WHERE EXTRACT(MONTH FROM expense_date) = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})
                  AND EXTRACT(YEAR FROM expense_date) = EXTRACT(YEAR FROM ${PKT_CURRENT_DATE_SQL})
                  AND (status IS NULL OR LOWER(status) != 'cancelled')
            `),

            // Active Student Pending Dues (Latest slip per active account, plus older unpaid slips not folded into newer slips)
            pool.query(`
                WITH slip_cf AS (
                    SELECT 
                        ms.slip_id,
                        COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id) as acct,
                        ms.family_id,
                        ms.student_id,
                        ms.status,
                        s.category,
                        s.status as student_status,
                        GREATEST(0, ms.total_amount - ms.paid_amount) AS remaining_due,
                        ROW_NUMBER() OVER (
                            PARTITION BY COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id)
                            ORDER BY ms.year DESC, ms.month DESC, ms.slip_id DESC
                        ) as rn,
                        EXISTS (
                            SELECT 1 FROM slip_line_items sli
                            LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                            WHERE sli.slip_id = ms.slip_id 
                              AND (fh.head_type = 'prev_balance' OR sli.head_name ILIKE '%previous balance%' OR sli.head_name ILIKE '%opening balance%')
                              AND sli.amount > 0
                        ) as has_prev_balance
                    FROM monthly_fee_slips ms
                    LEFT JOIN students s ON ms.student_id = s.student_id
                )
                SELECT COALESCE(SUM(
                    CASE
                        -- Solo student slip
                        WHEN ms.family_id IS NULL THEN
                            CASE WHEN LOWER(COALESCE(ms.student_status, 'Active')) = 'active' THEN ms.remaining_due ELSE 0 END
                        
                        -- Family slip: if at least 1 student is active, the entire slip is Active Family Dues
                        WHEN EXISTS (SELECT 1 FROM students s2 WHERE s2.family_id = ms.family_id AND LOWER(COALESCE(s2.status, 'Active')) = 'active') THEN
                            ms.remaining_due

                        -- Family slip with NO active students remaining
                        ELSE 0
                    END
                ), 0) AS total
                FROM slip_cf ms
                WHERE LOWER(TRIM(ms.status)) IN ('unpaid', 'partial')
                  AND (ms.category IS NULL OR LOWER(TRIM(ms.category)) != 'trusted')
                  AND (
                      ms.rn = 1
                      OR NOT EXISTS (
                          SELECT 1 FROM slip_cf sc2
                          WHERE sc2.acct = ms.acct
                            AND sc2.rn < ms.rn
                            AND sc2.has_prev_balance = true
                      )
                  )
            `),

            // Inactive Student Pending Dues (Latest slip per inactive account + unbilled inactive OPB)
            pool.query(`
                WITH ranked_slips AS (
                    SELECT 
                        ms.slip_id,
                        ms.family_id,
                        ms.student_id,
                        ms.status,
                        ms.total_amount,
                        ms.paid_amount,
                        GREATEST(0, ms.total_amount - ms.paid_amount) AS remaining_due,
                        s.category,
                        ROW_NUMBER() OVER (
                            PARTITION BY COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id)
                            ORDER BY ms.year DESC, ms.month DESC, ms.slip_id DESC
                        ) as rn
                    FROM monthly_fee_slips ms
                    LEFT JOIN students s ON ms.student_id = s.student_id
                )
                SELECT (
                    -- 1. Inactive fee slips
                    COALESCE(SUM(
                        CASE
                            -- Solo student slip
                            WHEN ms.family_id IS NULL THEN
                                CASE WHEN LOWER(COALESCE(s.status, 'Active')) != 'active' THEN remaining_due ELSE 0 END
                            
                            -- Family slip with NO active students (purely inactive families)
                            WHEN NOT EXISTS (SELECT 1 FROM students s2 WHERE s2.family_id = ms.family_id AND LOWER(COALESCE(s2.status, 'Active')) = 'active') THEN
                                remaining_due

                            -- Family slip with at least one active student enrolled -> NOT inactive dues
                            ELSE 0
                        END
                    ), 0)
                    +
                    -- 2. Purely inactive families unbilled OPB (not on any unpaid slip)
                    COALESCE((
                        SELECT SUM(GREATEST(0, f.opening_balance - COALESCE(f.opening_balance_paid, 0)))
                        FROM families f
                        WHERE NOT EXISTS (
                            SELECT 1 FROM students s2 
                            WHERE s2.family_id = f.family_id AND LOWER(COALESCE(s2.status, 'Active')) = 'active'
                        )
                        AND NOT EXISTS (
                            SELECT 1 FROM monthly_fee_slips ms2
                            WHERE ms2.family_id = f.family_id AND LOWER(TRIM(ms2.status)) IN ('unpaid', 'partial')
                        )
                    ), 0)
                ) AS total
                FROM ranked_slips ms
                LEFT JOIN students s ON ms.student_id = s.student_id
                WHERE ms.rn = 1
                  AND LOWER(TRIM(ms.status)) IN ('unpaid', 'partial')
                  AND (ms.category IS NULL OR LOWER(TRIM(ms.category)) != 'trusted')
            `),

            // Current Month Advance Fee Collected
            pool.query(`
                SELECT COALESCE(SUM(fp.advance_surplus), 0) AS total
                FROM fee_payments fp
                WHERE EXTRACT(MONTH FROM fp.payment_date) = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})
                  AND EXTRACT(YEAR  FROM fp.payment_date) = EXTRACT(YEAR  FROM ${PKT_CURRENT_DATE_SQL})
            `),

            // Number of Trusted Students
            pool.query(`
                SELECT COUNT(*) AS total
                FROM students
                WHERE LOWER(TRIM(category)) = 'trusted'
                  AND LOWER(COALESCE(status, 'Active')) = 'active'
            `),

            getExtraFeeStats(),
        ]);

        res.json({
            role: 'accountant',
            stats: {
                today_collected: parseFloat(todayRes.rows[0]?.collected) || 0,
                month_collected: parseFloat(monthRes.rows[0]?.collected) || 0,
                pending_fees: parseFloat(pendingRes.rows[0]?.pending) || 0,
                total_students: parseInt(totalStudRes.rows[0]?.total) || 0,
                total_staff: parseInt(totalStaffRes.rows[0]?.total) || 0,
                total_classes: parseInt(totalClassesRes.rows[0]?.total) || 0,
                this_month_tuition_billed: parseFloat(thisMonthTuitionBilledRes.rows[0]?.total) || 0,
                this_month_tuition_and_prev_billed: parseFloat(thisMonthTuitionAndPrevRes.rows[0]?.total) || 0,
                this_month_remaining_dues: parseFloat(thisMonthRemainingDuesRes.rows[0]?.total) || 0,
                this_month_expenses: parseFloat(thisMonthExpensesRes.rows[0]?.total) || 0,
                active_student_pending_dues: parseFloat(activeStudentPendingRes.rows[0]?.total) || 0,
                inactive_student_pending_dues: parseFloat(inactiveStudentPendingRes.rows[0]?.total) || 0,
                this_month_advance_collected: parseFloat(thisMonthAdvanceRes.rows[0]?.total) || 0,
                trusted_students_count: parseInt(trustedStudentsRes.rows[0]?.total) || 0,
                ...extraFeeStats,
            },
            fee_chart: feeChartRes.rows.map(r => ({ date: r.date, label: fmt(r.date), amount: parseFloat(r.amount) || 0 })),
            monthly_chart: monthlyChartRes.rows.map(r => ({ label: r.month_label, amount: parseFloat(r.amount) || 0 })),
            recent_payments: recentPayRes.rows,
        });
    } catch (err) {
        console.error('[Dashboard/Accountant]', err);
        res.status(500).json({ error: err.message });
    }
});

// ============================================================
//  ADMIN / PRINCIPAL DASHBOARD  GET /dashboard
// ============================================================
router.get('/', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const [
            studentsRes,
            teachersRes,
            classesRes,
            pendingFeesRes,
            thisMonthFeeRes,
            todayFeeRes,
            todayStudentAttRes,
            todayStaffAttRes,
            feeChartRes,
            studentAttChartRes,
            staffAttChartRes,
            recentPaymentsRes,
            thisMonthTuitionBilledRes,
            thisMonthTuitionAndPrevRes,
            thisMonthRemainingDuesRes,
            thisMonthExpensesRes,
            activeStudentPendingRes,
            inactiveStudentPendingRes,
            thisMonthAdvanceRes,
            trustedStudentsRes,
            extraFeeStats,
        ] = await Promise.all([

            // 1. Total active students
            pool.query(`SELECT COUNT(*) AS total FROM students WHERE status = 'Active'`),

            // 2. Total active employees (teachers + staff)
            pool.query(`SELECT COUNT(*) AS total FROM employees WHERE status = 'Active'`),

            // 3. Total classes
            pool.query(`SELECT COUNT(*) AS total FROM classes`),

            // 4. Total pending fees (latest slip per account + unbilled inactive OPB, plus older unpaid slips not folded into newer slips)
            pool.query(`
                WITH slip_cf AS (
                    SELECT 
                        ms.slip_id,
                        COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id) as acct,
                        ms.family_id,
                        ms.student_id,
                        ms.status,
                        s.category,
                        GREATEST(0, ms.total_amount - ms.paid_amount) AS remaining_due,
                        ROW_NUMBER() OVER (
                            PARTITION BY COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id)
                            ORDER BY ms.year DESC, ms.month DESC, ms.slip_id DESC
                        ) as rn,
                        EXISTS (
                            SELECT 1 FROM slip_line_items sli
                            LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                            WHERE sli.slip_id = ms.slip_id 
                              AND (fh.head_type = 'prev_balance' OR sli.head_name ILIKE '%previous balance%' OR sli.head_name ILIKE '%opening balance%')
                              AND sli.amount > 0
                        ) as has_prev_balance
                    FROM monthly_fee_slips ms
                    LEFT JOIN students s ON ms.student_id = s.student_id
                )
                SELECT (
                    COALESCE((
                        SELECT SUM(sc1.remaining_due)
                        FROM slip_cf sc1
                        WHERE LOWER(TRIM(sc1.status)) IN ('unpaid', 'partial')
                          AND (sc1.category IS NULL OR LOWER(TRIM(sc1.category)) != 'trusted')
                          AND (
                              sc1.rn = 1
                              OR NOT EXISTS (
                                  SELECT 1 FROM slip_cf sc2
                                  WHERE sc2.acct = sc1.acct
                                    AND sc2.rn < sc1.rn
                                    AND sc2.has_prev_balance = true
                              )
                          )
                    ), 0)
                    +
                    COALESCE((
                        SELECT SUM(GREATEST(0, f.opening_balance - COALESCE(f.opening_balance_paid, 0)))
                        FROM families f
                        WHERE NOT EXISTS (
                            SELECT 1 FROM students s2 
                            WHERE s2.family_id = f.family_id AND LOWER(COALESCE(s2.status, 'Active')) = 'active'
                        )
                        AND NOT EXISTS (
                            SELECT 1 FROM monthly_fee_slips ms2
                            WHERE ms2.family_id = f.family_id AND LOWER(TRIM(ms2.status)) IN ('unpaid', 'partial')
                        )
                    ), 0)
                ) AS pending
            `),

            // 5. This month's fee collected
            pool.query(`
                SELECT COALESCE(SUM(fp.amount_paid), 0) AS collected
                FROM fee_payments fp
                WHERE EXTRACT(MONTH FROM fp.payment_date) = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})
                  AND EXTRACT(YEAR  FROM fp.payment_date) = EXTRACT(YEAR  FROM ${PKT_CURRENT_DATE_SQL})
            `),

            // 6. Today's fee collected
            pool.query(`
                SELECT COALESCE(SUM(fp.amount_paid), 0) AS collected
                FROM fee_payments fp
                WHERE fp.payment_date::date = ${PKT_CURRENT_DATE_SQL}
            `),

            // 7. Today's student attendance summary
            pool.query(`
                SELECT
                    COUNT(*) FILTER (WHERE status = 'Present') AS present,
                    COUNT(*) FILTER (WHERE status = 'Absent')  AS absent,
                    COUNT(*) FILTER (WHERE status = 'Late')    AS late,
                    COUNT(*) FILTER (WHERE status = 'Leave')   AS on_leave,
                    COUNT(*) AS total
                FROM student_attendance
                WHERE attendance_date = ${PKT_CURRENT_DATE_SQL}
            `),

            // 8. Today's staff attendance summary
            pool.query(`
                SELECT
                    COUNT(*) FILTER (WHERE status = 'Present') AS present,
                    COUNT(*) FILTER (WHERE status = 'Absent')  AS absent,
                    COUNT(*) FILTER (WHERE status = 'Late')    AS late,
                    COUNT(*) AS total
                FROM staff_attendance
                WHERE attendance_date = ${PKT_CURRENT_DATE_SQL}
            `),

            // 9. Daily fee collection last 30 days
            pool.query(`
                SELECT
                    fp.payment_date::date          AS date,
                    COALESCE(SUM(fp.amount_paid), 0) AS amount
                FROM fee_payments fp
                WHERE fp.payment_date::date >= ${PKT_CURRENT_DATE_SQL} - INTERVAL '29 days'
                GROUP BY fp.payment_date::date
                ORDER BY fp.payment_date::date ASC
            `),

            // 10. Daily student attendance last 30 days
            pool.query(`
                SELECT
                    attendance_date AS date,
                    COUNT(*) FILTER (WHERE status = 'Present') AS present,
                    COUNT(*) FILTER (WHERE status = 'Absent')  AS absent,
                    COUNT(*) FILTER (WHERE status = 'Late')    AS late,
                    COUNT(*)                                    AS total
                FROM student_attendance
                WHERE attendance_date >= ${PKT_CURRENT_DATE_SQL} - INTERVAL '29 days'
                GROUP BY attendance_date
                ORDER BY attendance_date ASC
            `),

            // 11. Daily staff attendance last 30 days
            pool.query(`
                SELECT
                    attendance_date AS date,
                    COUNT(*) FILTER (WHERE status = 'Present') AS present,
                    COUNT(*) FILTER (WHERE status = 'Absent')  AS absent,
                    COUNT(*) FILTER (WHERE status = 'Late')    AS late,
                    COUNT(*)                                    AS total
                FROM staff_attendance
                WHERE attendance_date >= ${PKT_CURRENT_DATE_SQL} - INTERVAL '29 days'
                GROUP BY attendance_date
                ORDER BY attendance_date ASC
            `),

            // 12. Recent fee payments (last 50)
            pool.query(`
                SELECT
                    fp.payment_id,
                    fp.amount_paid,
                    fp.payment_date,
                    fp.payment_method,
                    fp.received_by,
                    fp.reference_no,
                    fp.created_at,
                    COALESCE(
                        NULLIF(TRIM(CONCAT_WS(' ', s.first_name, s.last_name)), ''),
                        NULLIF(TRIM(CONCAT_WS(' ', fam_s.first_name, fam_s.last_name)), ''),
                        NULLIF(TRIM(f.family_name), ''),
                        NULLIF(TRIM(f.primary_contact_name), ''),
                        'Student #' || COALESCE(mfs.student_id::text, fp.slip_id::text)
                    ) AS student_name,
                    COALESCE(s.first_name, fam_s.first_name, '') AS first_name,
                    COALESCE(s.last_name, fam_s.last_name, '') AS last_name,
                    COALESCE(s.father_name, fam_s.father_name, f.primary_contact_name, '') AS father_name,
                    COALESCE(s.admission_no, fam_s.admission_no, CASE WHEN mfs.family_id IS NOT NULL THEN 'Fam-' || mfs.family_id ELSE '—' END) AS admission_no,
                    COALESCE(c.class_name, c_slip.class_name, c_fam.class_name, '—') AS class_name,
                    mfs.slip_id,
                    mfs.month,
                    mfs.year,
                    mfs.months_list,
                    mfs.has_multi_months,
                    mfs.is_family_slip,
                    mfs.family_id,
                    mfs.status AS slip_status
                FROM fee_payments fp
                JOIN monthly_fee_slips mfs ON fp.slip_id = mfs.slip_id
                LEFT JOIN students s ON mfs.student_id = s.student_id
                LEFT JOIN families f ON f.family_id = COALESCE(mfs.family_id, s.family_id)
                LEFT JOIN LATERAL (
                    SELECT s2.student_id, s2.first_name, s2.last_name, s2.admission_no, s2.father_name, s2.class_id
                    FROM students s2
                    WHERE s2.family_id = mfs.family_id
                    ORDER BY CASE WHEN LOWER(COALESCE(s2.status, 'Active')) = 'active' THEN 0 ELSE 1 END, s2.student_id ASC
                    LIMIT 1
                ) fam_s ON (mfs.student_id IS NULL OR s.student_id IS NULL) AND mfs.family_id IS NOT NULL
                LEFT JOIN classes c ON s.class_id = c.class_id
                LEFT JOIN classes c_slip ON mfs.class_id = c_slip.class_id
                LEFT JOIN classes c_fam ON fam_s.class_id = c_fam.class_id
                ORDER BY fp.payment_date DESC, fp.payment_id DESC
                LIMIT 50
            `),

            // 13. Current Month Pure Tuition Billed (Only tuition fee line items, excluding trusted/settled)
            pool.query(`
                SELECT COALESCE(SUM(
                    COALESCE(
                        (
                            SELECT SUM(sli.amount)
                            FROM slip_line_items sli
                            WHERE sli.slip_id = ms.slip_id
                              AND (
                                  sli.head_name ILIKE '%tuition%'
                                  OR sli.head_name ILIKE '%tution%'
                                  OR sli.head_name ILIKE '%family monthly fee%'
                                  OR (sli.head_name ILIKE '%monthly fee%' AND sli.head_name NOT ILIKE '%previous%')
                                  OR sli.head_id = 1
                              )
                              AND sli.head_name NOT ILIKE '%previous balance%'
                              AND sli.head_name NOT ILIKE '%advance%'
                        ),
                        0
                    )
                ), 0) AS total
                FROM monthly_fee_slips ms
                LEFT JOIN students s ON ms.student_id = s.student_id
                WHERE (ms.month = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL}) OR (ms.months_list IS NOT NULL AND EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})::int = ANY(ms.months_list)))
                  AND ms.year = EXTRACT(YEAR FROM ${PKT_CURRENT_DATE_SQL})
                  AND (s.category IS NULL OR LOWER(TRIM(s.category)) != 'trusted')
                  AND (ms.status IS NULL OR LOWER(ms.status) NOT IN ('settled', 'satteled'))
                  AND ${ACTIVE_SLIP_ACCOUNT_SQL}
            `),

            // 14. Current Month Tuition + Previous Balance Billed
            pool.query(`
                SELECT COALESCE(SUM(
                    COALESCE(
                        (
                            SELECT SUM(sli.amount)
                            FROM slip_line_items sli
                            WHERE sli.slip_id = ms.slip_id
                              AND (
                                  sli.head_name ILIKE '%tuition%'
                                  OR sli.head_name ILIKE '%tution%'
                                  OR sli.head_name ILIKE '%family monthly fee%'
                                  OR (sli.head_name ILIKE '%monthly fee%' AND sli.head_name NOT ILIKE '%previous%')
                                  OR sli.head_name ILIKE '%previous balance%'
                                  OR sli.head_id = 1
                              )
                              AND sli.head_name NOT ILIKE '%advance%'
                        ),
                        0
                    )
                ), 0) AS total
                FROM monthly_fee_slips ms
                LEFT JOIN students s ON ms.student_id = s.student_id
                WHERE (ms.month = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL}) OR (ms.months_list IS NOT NULL AND EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})::int = ANY(ms.months_list)))
                  AND ms.year = EXTRACT(YEAR FROM ${PKT_CURRENT_DATE_SQL})
                  AND (s.category IS NULL OR LOWER(TRIM(s.category)) != 'trusted')
                  AND (ms.status IS NULL OR LOWER(ms.status) NOT IN ('settled', 'satteled'))
                  AND ${ACTIVE_SLIP_ACCOUNT_SQL}
            `),

            // 15. Current Month Remaining Dues (Unpaid balance of current month slips, excluding trusted/settled)
            pool.query(`
                SELECT COALESCE(SUM(GREATEST(0, ms.total_amount - ms.paid_amount)), 0) AS total
                FROM monthly_fee_slips ms
                LEFT JOIN students s ON ms.student_id = s.student_id
                WHERE (ms.month = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL}) OR (ms.months_list IS NOT NULL AND EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})::int = ANY(ms.months_list)))
                  AND ms.year = EXTRACT(YEAR FROM ${PKT_CURRENT_DATE_SQL})
                  AND (s.category IS NULL OR LOWER(TRIM(s.category)) != 'trusted')
                  AND (ms.status IS NULL OR LOWER(ms.status) NOT IN ('paid', 'settled', 'satteled'))
            `),

            // 16. Current Month Expenses
            pool.query(`
                SELECT COALESCE(SUM(amount), 0) AS total
                FROM expenses
                WHERE EXTRACT(MONTH FROM expense_date) = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})
                  AND EXTRACT(YEAR FROM expense_date) = EXTRACT(YEAR FROM ${PKT_CURRENT_DATE_SQL})
                  AND (status IS NULL OR LOWER(status) != 'cancelled')
            `),

            // 17. Active Student Pending Dues (Latest slip per active account, plus older unpaid slips not folded into newer slips)
            pool.query(`
                WITH slip_cf AS (
                    SELECT 
                        ms.slip_id,
                        COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id) as acct,
                        ms.family_id,
                        ms.student_id,
                        ms.status,
                        s.category,
                        s.status as student_status,
                        GREATEST(0, ms.total_amount - ms.paid_amount) AS remaining_due,
                        ROW_NUMBER() OVER (
                            PARTITION BY COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id)
                            ORDER BY ms.year DESC, ms.month DESC, ms.slip_id DESC
                        ) as rn,
                        EXISTS (
                            SELECT 1 FROM slip_line_items sli
                            LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                            WHERE sli.slip_id = ms.slip_id 
                              AND (fh.head_type = 'prev_balance' OR sli.head_name ILIKE '%previous balance%' OR sli.head_name ILIKE '%opening balance%')
                              AND sli.amount > 0
                        ) as has_prev_balance
                    FROM monthly_fee_slips ms
                    LEFT JOIN students s ON ms.student_id = s.student_id
                )
                SELECT COALESCE(SUM(
                    CASE
                        -- Solo student slip
                        WHEN ms.family_id IS NULL THEN
                            CASE WHEN LOWER(COALESCE(ms.student_status, 'Active')) = 'active' THEN ms.remaining_due ELSE 0 END
                        
                        -- Family slip: if at least 1 student is active, the entire slip is Active Family Dues
                        WHEN EXISTS (SELECT 1 FROM students s2 WHERE s2.family_id = ms.family_id AND LOWER(COALESCE(s2.status, 'Active')) = 'active') THEN
                            ms.remaining_due

                        -- Family slip with NO active students remaining
                        ELSE 0
                    END
                ), 0) AS total
                FROM slip_cf ms
                WHERE LOWER(TRIM(ms.status)) IN ('unpaid', 'partial')
                  AND (ms.category IS NULL OR LOWER(TRIM(ms.category)) != 'trusted')
                  AND (
                      ms.rn = 1
                      OR NOT EXISTS (
                          SELECT 1 FROM slip_cf sc2
                          WHERE sc2.acct = ms.acct
                            AND sc2.rn < ms.rn
                            AND sc2.has_prev_balance = true
                      )
                  )
            `),

            // 18. Inactive Student Pending Dues (Latest slip per inactive account + unbilled inactive OPB)
            pool.query(`
                WITH ranked_slips AS (
                    SELECT 
                        ms.slip_id,
                        ms.family_id,
                        ms.student_id,
                        ms.status,
                        ms.total_amount,
                        ms.paid_amount,
                        GREATEST(0, ms.total_amount - ms.paid_amount) AS remaining_due,
                        s.category,
                        ROW_NUMBER() OVER (
                            PARTITION BY COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id)
                            ORDER BY ms.year DESC, ms.month DESC, ms.slip_id DESC
                        ) as rn
                    FROM monthly_fee_slips ms
                    LEFT JOIN students s ON ms.student_id = s.student_id
                )
                SELECT (
                    -- 1. Inactive fee slips
                    COALESCE(SUM(
                        CASE
                            -- Solo student slip
                            WHEN ms.family_id IS NULL THEN
                                CASE WHEN LOWER(COALESCE(s.status, 'Active')) != 'active' THEN remaining_due ELSE 0 END
                            
                            -- Family slip with NO active students (purely inactive families)
                            WHEN NOT EXISTS (SELECT 1 FROM students s2 WHERE s2.family_id = ms.family_id AND LOWER(COALESCE(s2.status, 'Active')) = 'active') THEN
                                remaining_due

                            -- Family slip with at least one active student enrolled -> NOT inactive dues
                            ELSE 0
                        END
                    ), 0)
                    +
                    -- 2. Purely inactive families unbilled OPB (not on any unpaid slip)
                    COALESCE((
                        SELECT SUM(GREATEST(0, f.opening_balance - COALESCE(f.opening_balance_paid, 0)))
                        FROM families f
                        WHERE NOT EXISTS (
                            SELECT 1 FROM students s2 
                            WHERE s2.family_id = f.family_id AND LOWER(COALESCE(s2.status, 'Active')) = 'active'
                        )
                        AND NOT EXISTS (
                            SELECT 1 FROM monthly_fee_slips ms2
                            WHERE ms2.family_id = f.family_id AND LOWER(TRIM(ms2.status)) IN ('unpaid', 'partial')
                        )
                    ), 0)
                ) AS total
                FROM ranked_slips ms
                LEFT JOIN students s ON ms.student_id = s.student_id
                WHERE ms.rn = 1
                  AND LOWER(TRIM(ms.status)) IN ('unpaid', 'partial')
                  AND (ms.category IS NULL OR LOWER(TRIM(ms.category)) != 'trusted')
            `),

            // 19. Current Month Advance Fee Collected
            pool.query(`
                SELECT COALESCE(SUM(fp.advance_surplus), 0) AS total
                FROM fee_payments fp
                WHERE EXTRACT(MONTH FROM fp.payment_date) = EXTRACT(MONTH FROM ${PKT_CURRENT_DATE_SQL})
                  AND EXTRACT(YEAR  FROM fp.payment_date) = EXTRACT(YEAR  FROM ${PKT_CURRENT_DATE_SQL})
            `),

            // 20. Number of Trusted Students
            pool.query(`
                SELECT COUNT(*) AS total
                FROM students
                WHERE LOWER(TRIM(category)) = 'trusted'
                  AND LOWER(COALESCE(status, 'Active')) = 'active'
            `),

            getExtraFeeStats(),
        ]);

        // ── Format chart dates (PKT) ──────────────────────────────────────────────
        const fmt = (d) => {
            if (!d) return '';
            const dt = new Date(pktDateStr(d) + 'T00:00:00+05:00');
            return dt.toLocaleDateString('en-US', { timeZone: 'Asia/Karachi', month: 'short', day: 'numeric' });
        };

        const feeChart = feeChartRes.rows.map(r => ({
            date: pktDateStr(r.date),
            label: fmt(r.date),
            amount: parseFloat(r.amount) || 0,
        }));

        const studentAttChart = studentAttChartRes.rows.map(r => ({
            date: pktDateStr(r.date),
            label: fmt(r.date),
            present: parseInt(r.present) || 0,
            absent: parseInt(r.absent) || 0,
            late: parseInt(r.late) || 0,
            total: parseInt(r.total) || 0,
        }));

        const staffAttChart = staffAttChartRes.rows.map(r => ({
            date: pktDateStr(r.date),
            label: fmt(r.date),
            present: parseInt(r.present) || 0,
            absent: parseInt(r.absent) || 0,
            late: parseInt(r.late) || 0,
            total: parseInt(r.total) || 0,
        }));

        const todayStudAtt = todayStudentAttRes.rows[0] || {};
        const todayStaffAtt = todayStaffAttRes.rows[0] || {};

        res.json({
            stats: {
                total_students: parseInt(studentsRes.rows[0]?.total) || 0,
                total_staff: parseInt(teachersRes.rows[0]?.total) || 0,
                total_classes: parseInt(classesRes.rows[0]?.total) || 0,
                pending_fees: parseFloat(pendingFeesRes.rows[0]?.pending) || 0,
                this_month_collected: parseFloat(thisMonthFeeRes.rows[0]?.collected) || 0,
                today_collected: parseFloat(todayFeeRes.rows[0]?.collected) || 0,
                this_month_tuition_billed: parseFloat(thisMonthTuitionBilledRes.rows[0]?.total) || 0,
                this_month_tuition_and_prev_billed: parseFloat(thisMonthTuitionAndPrevRes.rows[0]?.total) || 0,
                this_month_remaining_dues: parseFloat(thisMonthRemainingDuesRes.rows[0]?.total) || 0,
                this_month_expenses: parseFloat(thisMonthExpensesRes.rows[0]?.total) || 0,
                active_student_pending_dues: parseFloat(activeStudentPendingRes.rows[0]?.total) || 0,
                inactive_student_pending_dues: parseFloat(inactiveStudentPendingRes.rows[0]?.total) || 0,
                this_month_advance_collected: parseFloat(thisMonthAdvanceRes.rows[0]?.total) || 0,
                trusted_students_count: parseInt(trustedStudentsRes.rows[0]?.total) || 0,
                ...extraFeeStats,
            },
            today_student_att: {
                present: parseInt(todayStudAtt.present) || 0,
                absent: parseInt(todayStudAtt.absent) || 0,
                late: parseInt(todayStudAtt.late) || 0,
                on_leave: parseInt(todayStudAtt.on_leave) || 0,
                total: parseInt(todayStudAtt.total) || 0,
            },
            today_staff_att: {
                present: parseInt(todayStaffAtt.present) || 0,
                absent: parseInt(todayStaffAtt.absent) || 0,
                late: parseInt(todayStaffAtt.late) || 0,
                total: parseInt(todayStaffAtt.total) || 0,
            },
            fee_chart: feeChart,
            student_att_chart: studentAttChart,
            staff_att_chart: staffAttChart,
            recent_payments: recentPaymentsRes.rows,
        });
    } catch (err) {
        console.error('[Dashboard Error]', err);
        res.status(500).json({ error: err.message });
    }
});

// GET popup attendance details
router.get('/attendance-details', async (req, res) => {
    try {
        const { type, status, class_id, section_id } = req.query;
        if (!type || !status) return res.status(400).json({ error: 'Missing type or status' });

        const targetDate = pktDateStr();

        if (type === 'student') {
            let sql = `
                 SELECT s.first_name || ' ' || COALESCE(s.last_name, '') as name,
                        s.father_name as guardian,
                        c.class_name,
                        sec.section_name,
                        COALESCE(s.father_phone, s.student_mobile) as phone
                 FROM student_attendance sa
                 JOIN students s ON sa.student_id = s.student_id
                 LEFT JOIN classes c ON c.class_id = s.class_id
                 LEFT JOIN sections sec ON sec.section_id = s.section_id
                 WHERE sa.attendance_date = $1 
                   AND sa.status ILIKE $2
                   AND s.status = 'Active'
            `;
            const params = [targetDate, status];
            if (class_id) {
                params.push(class_id);
                sql += ` AND s.class_id = $${params.length}`;
            }
            if (section_id) {
                params.push(section_id);
                sql += ` AND s.section_id = $${params.length}`;
            }
            sql += ` ORDER BY c.class_name, s.first_name`;

            const { rows } = await pool.query(sql, params);
            return res.json(rows);
        } else if (type === 'staff') {
            const { rows } = await pool.query(`
                 SELECT e.first_name || ' ' || COALESCE(e.last_name, '') as name,
                        e.designation as guardian,
                        e.phone
                 FROM staff_attendance sa
                 JOIN employees e ON sa.employee_id = e.employee_id
                 WHERE sa.attendance_date = $1 
                   AND sa.status ILIKE $2
                   AND e.status = 'Active'
                 ORDER BY e.first_name`,
                [targetDate, status]
            );
            return res.json(rows);
        } else {
            return res.status(400).json({ error: 'Invalid type' });
        }
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: err.message });
    }
});

router.get('/daily-fee-receipts', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const { date } = req.query;
        const targetDate = date || pktDateStr();

        const statsQuery = pool.query(
            `SELECT 
                COALESCE(SUM(CASE WHEN is_printed IS TRUE THEN amount_paid ELSE 0 END), 0) as printed_amount,
                COALESCE(SUM(CASE WHEN is_printed IS NOT TRUE THEN amount_paid ELSE 0 END), 0) as unprinted_amount,
                COUNT(CASE WHEN is_printed IS TRUE THEN 1 END) as printed_count,
                COUNT(CASE WHEN is_printed IS NOT TRUE THEN 1 END) as unprinted_count,
                COALESCE(SUM(amount_paid), 0) as total_amount
             FROM fee_payments
             WHERE (payment_date::date = $1::date OR (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Karachi')::date = $1::date)`,
            [targetDate]
        );

        const listQuery = pool.query(
            `SELECT fp.payment_id, fp.amount_paid, TO_CHAR(fp.payment_date, 'YYYY-MM-DD') AS payment_date, fp.payment_method, COALESCE(fp.is_printed, false) AS is_printed,
                    COALESCE(
                        NULLIF(TRIM(CONCAT_WS(' ', s.first_name, s.last_name)), ''),
                        NULLIF(TRIM(CONCAT_WS(' ', fam_s.first_name, fam_s.last_name)), ''),
                        NULLIF(TRIM(f.family_name), ''),
                        NULLIF(TRIM(f.primary_contact_name), ''),
                        'Student #' || COALESCE(mfs.student_id::text, fp.slip_id::text)
                    ) AS student_name,
                    COALESCE(s.student_id, fam_s.student_id) AS student_id,
                    COALESCE(s.admission_no, fam_s.admission_no, CASE WHEN mfs.family_id IS NOT NULL THEN 'Fam-' || mfs.family_id ELSE '—' END) AS admission_no,
                    COALESCE(s.father_name, fam_s.father_name, f.primary_contact_name, '') AS father_name,
                    COALESCE(c.class_name, c_slip.class_name, c_fam.class_name, '—') AS class_name,
                    mfs.month, mfs.year, mfs.months_list, mfs.has_multi_months, mfs.is_family_slip, mfs.family_id
             FROM fee_payments fp
             JOIN monthly_fee_slips mfs ON fp.slip_id = mfs.slip_id
             LEFT JOIN students s ON mfs.student_id = s.student_id
             LEFT JOIN families f ON f.family_id = COALESCE(mfs.family_id, s.family_id)
             LEFT JOIN LATERAL (
                 SELECT s2.student_id, s2.first_name, s2.last_name, s2.admission_no, s2.father_name, s2.class_id
                 FROM students s2
                 WHERE s2.family_id = mfs.family_id
                 ORDER BY CASE WHEN LOWER(COALESCE(s2.status, 'Active')) = 'active' THEN 0 ELSE 1 END, s2.student_id ASC
                 LIMIT 1
             ) fam_s ON (mfs.student_id IS NULL OR s.student_id IS NULL) AND mfs.family_id IS NOT NULL
             LEFT JOIN classes c ON s.class_id = c.class_id
             LEFT JOIN classes c_slip ON mfs.class_id = c_slip.class_id
             LEFT JOIN classes c_fam ON fam_s.class_id = c_fam.class_id
             WHERE (fp.payment_date::date = $1::date OR fp.created_at::date = $1::date)
             ORDER BY fp.payment_date DESC, fp.payment_id DESC`,
            [targetDate]
        );

        const [statsRes, listRes] = await Promise.all([statsQuery, listQuery]);

        res.json({
            stats: statsRes.rows[0],
            payments: listRes.rows
        });
    } catch (err) {
        console.error('Error fetching daily fee receipts:', err);
        res.status(500).json({ error: err.message });
    }
});

// ============================================================
//  ATTENDANCE BOY DASHBOARD  GET /dashboard/attendance?user_id=
// ============================================================
router.get('/attendance', async (req, res) => {
    try {
        const { user_id } = req.query;
        const todayPKT = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });

        // Check if this user has explicit coordinator class/section delegations
        let delegatedSections = [];
        if (user_id) {
            const delRes = await pool.query(`
                SELECT DISTINCT aca.class_id, aca.section_id
                FROM attendance_coordinator_assignments aca
                JOIN employees e ON e.employee_id = aca.employee_id
                WHERE e.app_user_id = $1
            `, [user_id]);
            delegatedSections = delRes.rows;
        }
        const hasDelegations = delegatedSections.length > 0;

        // 1. Class/Section-wise Student Attendance Today
        const classBreakdownRes = await pool.query(`
            SELECT
                c.class_id,
                c.class_name,
                sec.section_id,
                sec.section_name,
                COUNT(DISTINCT s.student_id) FILTER (WHERE LOWER(COALESCE(s.status, 'Active')) = 'active') AS total_students,
                COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = $1::date AND sa.status = 'Present') AS present,
                COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = $1::date AND sa.status = 'Absent') AS absent,
                COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = $1::date AND sa.status = 'Leave') AS leave,
                COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = $1::date AND sa.status = 'Late') AS late,
                COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = $1::date) AS marked_count
            FROM sections sec
            JOIN classes c ON c.class_id = sec.class_id
            LEFT JOIN students s ON s.class_id = c.class_id AND s.section_id = sec.section_id
            LEFT JOIN student_attendance sa ON sa.student_id = s.student_id AND sa.attendance_date = $1::date
            GROUP BY c.class_id, c.class_name, sec.section_id, sec.section_name
            HAVING COUNT(DISTINCT s.student_id) FILTER (WHERE LOWER(COALESCE(s.status, 'Active')) = 'active') > 0
            ORDER BY c.class_id ASC, sec.section_name ASC
        `, [todayPKT]);

        let classRows = classBreakdownRes.rows;
        if (hasDelegations) {
            const allowedKeys = new Set(delegatedSections.map(d => `${d.class_id}-${d.section_id}`));
            classRows = classRows.filter(r => allowedKeys.has(`${r.class_id}-${r.section_id}`));
        }

        const class_breakdown = classRows.map(r => {
            const total = parseInt(r.total_students || 0, 10);
            const present = parseInt(r.present || 0, 10);
            const absent = parseInt(r.absent || 0, 10);
            const leave = parseInt(r.leave || 0, 10);
            const late = parseInt(r.late || 0, 10);
            const markedCount = parseInt(r.marked_count || 0, 10);
            return {
                class_id: r.class_id,
                class_name: r.class_name,
                section_id: r.section_id,
                section_name: r.section_name,
                total_students: total,
                present,
                absent,
                leave,
                late,
                marked: markedCount > 0,
                marked_count: markedCount
            };
        });

        const totalStudents = class_breakdown.reduce((acc, r) => acc + r.total_students, 0);
        const stuPresent = class_breakdown.reduce((acc, r) => acc + r.present, 0);
        const stuAbsent = class_breakdown.reduce((acc, r) => acc + r.absent, 0);
        const stuLeave = class_breakdown.reduce((acc, r) => acc + r.leave, 0);
        const stuLate = class_breakdown.reduce((acc, r) => acc + r.late, 0);
        const stuMarked = class_breakdown.reduce((acc, r) => acc + r.marked_count, 0);
        const markedSections = class_breakdown.filter(r => r.marked).length;

        // 2. Staff Attendance Today (respecting record_attendance toggle)
        const staffDeptRes = await pool.query(`
            SELECT
                COALESCE(d.department_name, 'General Staff') AS department_name,
                COUNT(DISTINCT e.employee_id) AS total_staff,
                COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = $1::date AND sa.status = 'Present') AS present,
                COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = $1::date AND sa.status = 'Absent') AS absent,
                COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = $1::date AND sa.status = 'Leave') AS leave,
                COUNT(DISTINCT sa.attendance_id) FILTER (WHERE sa.attendance_date = $1::date) AS marked_count
            FROM employees e
            LEFT JOIN departments d ON e.department_id = d.department_id
            LEFT JOIN staff_attendance sa ON sa.employee_id = e.employee_id AND sa.attendance_date = $1::date
            WHERE e.status = 'Active'
              AND (
                  sa.attendance_id IS NOT NULL
                  OR COALESCE(e.record_attendance, TRUE) = TRUE
                  OR (e.attendance_disabled_at IS NOT NULL AND $1::date < e.attendance_disabled_at)
              )
            GROUP BY COALESCE(d.department_name, 'General Staff')
            ORDER BY department_name ASC
        `, [todayPKT]);

        const staff_departments = staffDeptRes.rows.map(r => ({
            department_name: r.department_name,
            total_staff: parseInt(r.total_staff || 0, 10),
            present: parseInt(r.present || 0, 10),
            absent: parseInt(r.absent || 0, 10),
            leave: parseInt(r.leave || 0, 10),
            marked_count: parseInt(r.marked_count || 0, 10)
        }));

        const totalStaff = staff_departments.reduce((acc, r) => acc + r.total_staff, 0);
        const staffPresent = staff_departments.reduce((acc, r) => acc + r.present, 0);
        const staffAbsent = staff_departments.reduce((acc, r) => acc + r.absent, 0);
        const staffLeave = staff_departments.reduce((acc, r) => acc + r.leave, 10 - 10 + 0); // clean integer sum
        const staffMarked = staff_departments.reduce((acc, r) => acc + r.marked_count, 0);

        // 3. Holiday Check Today
        const holidayRes = await pool.query(`
            SELECT title, holiday_type
            FROM attendance_holidays
            WHERE (
                ($1::date >= start_date AND $1::date <= end_date)
                OR (is_recurring_weekly = TRUE AND EXTRACT(DOW FROM $1::date) = recurring_day_of_week)
            )
            ORDER BY id ASC
            LIMIT 2
        `, [todayPKT]).catch(() => ({ rows: [] }));

        // 4. Last 7 Days Attendance Trend
        const trendRes = await pool.query(`
            WITH days AS (
                SELECT generate_series($1::date - INTERVAL '6 days', $1::date, INTERVAL '1 day')::date AS d
            ),
            stu AS (
                SELECT attendance_date,
                       COUNT(*) FILTER (WHERE status = 'Present') AS present,
                       COUNT(*) FILTER (WHERE status = 'Absent') AS absent,
                       COUNT(*) FILTER (WHERE status = 'Leave') AS leave
                FROM student_attendance
                WHERE attendance_date BETWEEN ($1::date - INTERVAL '6 days') AND $1::date
                GROUP BY attendance_date
            ),
            stf AS (
                SELECT attendance_date,
                       COUNT(*) FILTER (WHERE status = 'Present') AS present,
                       COUNT(*) FILTER (WHERE status = 'Absent') AS absent,
                       COUNT(*) FILTER (WHERE status = 'Leave') AS leave
                FROM staff_attendance
                WHERE attendance_date BETWEEN ($1::date - INTERVAL '6 days') AND $1::date
                GROUP BY attendance_date
            )
            SELECT TO_CHAR(days.d, 'YYYY-MM-DD') AS date,
                   COALESCE(stu.present, 0)::int AS student_present,
                   COALESCE(stu.absent, 0)::int AS student_absent,
                   COALESCE(stu.leave, 0)::int AS student_leave,
                   COALESCE(stf.present, 0)::int AS staff_present,
                   COALESCE(stf.absent, 0)::int AS staff_absent,
                   COALESCE(stf.leave, 0)::int AS staff_leave
            FROM days
            LEFT JOIN stu ON stu.attendance_date = days.d
            LEFT JOIN stf ON stf.attendance_date = days.d
            ORDER BY days.d ASC
        `, [todayPKT]);

        res.json({
            date: todayPKT,
            holidays: holidayRes.rows || [],
            student_summary: {
                total_students: totalStudents,
                marked_students: stuMarked,
                present: stuPresent,
                absent: stuAbsent,
                leave: stuLeave,
                late: stuLate,
                attendance_rate: totalStudents > 0 ? Math.round((stuPresent / totalStudents) * 100) : 0,
                total_sections: class_breakdown.length,
                marked_sections: markedSections,
                pending_sections: Math.max(0, class_breakdown.length - markedSections)
            },
            staff_summary: {
                total_staff: totalStaff,
                marked_staff: staffMarked,
                present: staffPresent,
                absent: staffAbsent,
                leave: staffLeave,
                attendance_rate: totalStaff > 0 ? Math.round((staffPresent / totalStaff) * 100) : 0
            },
            class_breakdown,
            staff_departments,
            recent_trend: trendRes.rows
        });
    } catch (err) {
        console.error('[Dashboard/Attendance]', err);
        res.status(500).json({ error: err.message });
    }
});

// ============================================================
//  EXTRA FEE COLLECTION & UTILIZATION OVERVIEW  GET /dashboard/extra-overview
// ============================================================
router.get('/extra-overview', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const [summary, byHeadVouchersRes, byHeadScheduledRes, recentVoucherItemsRes, scheduledItemsRes] = await Promise.all([
            getExtraFeeStats(),
            pool.query(`
                WITH slip_cf AS (
                    SELECT
                        ms.slip_id,
                        COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id) AS acct,
                        ms.status,
                        ROW_NUMBER() OVER (
                            PARTITION BY COALESCE('fam_' || COALESCE(ms.family_id, s.family_id), 'stu_' || ms.student_id)
                            ORDER BY ms.year DESC, ms.month DESC, ms.slip_id DESC
                        ) AS rn,
                        EXISTS (
                            SELECT 1 FROM slip_line_items sli2
                            LEFT JOIN fee_heads fh2 ON fh2.head_id = sli2.head_id
                            WHERE sli2.slip_id = ms.slip_id
                              AND (fh2.head_type = 'prev_balance' OR sli2.head_name ILIKE '%previous balance%' OR sli2.head_name ILIKE '%opening balance%')
                              AND sli2.amount > 0
                        ) AS has_prev_balance
                    FROM monthly_fee_slips ms
                    LEFT JOIN students s ON ms.student_id = s.student_id
                )
                SELECT
                    COALESCE(NULLIF(TRIM(fh.head_name), ''), TRIM(sli.head_name)) AS head_name,
                    COUNT(*) AS item_count,
                    COALESCE(SUM(sli.amount), 0) AS total_billed,
                    COALESCE(SUM(LEAST(sli.amount, COALESCE(sli.paid_amount, 0))), 0) AS total_collected,
                    COALESCE(SUM(
                        CASE
                            WHEN LOWER(TRIM(sc.status)) IN ('unpaid', 'partial')
                             AND (
                                sc.rn = 1
                                OR NOT EXISTS (
                                    SELECT 1 FROM slip_cf sc2
                                    WHERE sc2.acct = sc.acct
                                      AND sc2.rn < sc.rn
                                      AND sc2.has_prev_balance = true
                                )
                             )
                            THEN GREATEST(0, sli.amount - COALESCE(sli.paid_amount, 0))
                            ELSE 0
                        END
                    ), 0) AS remaining_balance
                FROM slip_line_items sli
                JOIN monthly_fee_slips ms ON ms.slip_id = sli.slip_id
                JOIN slip_cf sc ON sc.slip_id = sli.slip_id
                LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                WHERE (ms.status IS NULL OR LOWER(ms.status) NOT IN ('settled', 'satteled'))
                  AND ${EXTRA_LINE_ITEM_FILTER_SQL}
                GROUP BY COALESCE(NULLIF(TRIM(fh.head_name), ''), TRIM(sli.head_name))
                ORDER BY total_billed DESC
            `),
            pool.query(`
                SELECT
                    COALESCE(NULLIF(TRIM(fh.head_name), ''), TRIM(pfa.head_name)) AS head_name,
                    COUNT(*) AS scheduled_count,
                    COALESCE(SUM(pfa.amount), 0) AS scheduled_amount
                FROM pending_family_adjustments pfa
                LEFT JOIN fee_heads fh ON fh.head_id = pfa.head_id
                WHERE pfa.status = 'pending'
                  AND COALESCE(pfa.is_carried_forward, FALSE) = FALSE
                GROUP BY COALESCE(NULLIF(TRIM(fh.head_name), ''), TRIM(pfa.head_name))
            `),
            pool.query(`
                SELECT
                    sli.item_id,
                    ms.slip_id,
                    ms.month,
                    ms.year,
                    ms.status AS slip_status,
                    ms.family_id,
                    sli.head_name,
                    sli.note,
                    sli.amount,
                    COALESCE(sli.paid_amount, 0) AS paid_amount,
                    GREATEST(0, sli.amount - COALESCE(sli.paid_amount, 0)) AS remaining,
                    COALESCE(
                        NULLIF(TRIM(CONCAT_WS(' ', s.first_name, s.last_name)), ''),
                        NULLIF(TRIM(f.primary_contact_name), ''),
                        'Student #' || ms.student_id::text
                    ) AS account_name,
                    COALESCE(c.class_name, '—') AS class_name
                FROM slip_line_items sli
                JOIN monthly_fee_slips ms ON ms.slip_id = sli.slip_id
                LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                LEFT JOIN students s ON s.student_id = ms.student_id
                LEFT JOIN families f ON f.family_id = COALESCE(ms.family_id, s.family_id)
                LEFT JOIN classes c ON c.class_id = COALESCE(s.class_id, ms.class_id)
                WHERE (ms.status IS NULL OR LOWER(ms.status) NOT IN ('settled', 'satteled'))
                  AND ${EXTRA_LINE_ITEM_FILTER_SQL}
                ORDER BY ms.year DESC, ms.month DESC, sli.item_id DESC
                LIMIT 30
            `),
            pool.query(`
                SELECT
                    pfa.adjustment_id,
                    pfa.family_id,
                    pfa.student_id,
                    pfa.head_name,
                    pfa.amount,
                    pfa.reason,
                    pfa.target_month,
                    pfa.target_year,
                    pfa.created_at,
                    COALESCE(
                        NULLIF(TRIM(CONCAT_WS(' ', s.first_name, s.last_name)), ''),
                        NULLIF(TRIM(f.primary_contact_name), ''),
                        CASE WHEN pfa.family_id IS NOT NULL THEN 'Family ' || pfa.family_id ELSE 'Student #' || pfa.student_id::text END
                    ) AS account_name,
                    COALESCE(c.class_name, '—') AS class_name
                FROM pending_family_adjustments pfa
                LEFT JOIN students s ON s.student_id = pfa.student_id
                LEFT JOIN families f ON f.family_id = COALESCE(pfa.family_id, s.family_id)
                LEFT JOIN classes c ON c.class_id = s.class_id
                WHERE pfa.status = 'pending'
                  AND COALESCE(pfa.is_carried_forward, FALSE) = FALSE
                ORDER BY pfa.target_year ASC, pfa.target_month ASC, pfa.adjustment_id DESC
                LIMIT 30
            `),
        ]);

        const headMap = new Map();
        for (const r of byHeadVouchersRes.rows) {
            const key = r.head_name || 'Extra Charge';
            headMap.set(key, {
                head_name: key,
                item_count: parseInt(r.item_count, 10) || 0,
                total_billed: parseFloat(r.total_billed) || 0,
                total_collected: parseFloat(r.total_collected) || 0,
                remaining_balance: parseFloat(r.remaining_balance) || 0,
                scheduled_count: 0,
                scheduled_amount: 0,
            });
        }
        for (const r of byHeadScheduledRes.rows) {
            const key = r.head_name || 'Extra Charge';
            const existing = headMap.get(key) || {
                head_name: key,
                item_count: 0,
                total_billed: 0,
                total_collected: 0,
                remaining_balance: 0,
                scheduled_count: 0,
                scheduled_amount: 0,
            };
            existing.scheduled_count += parseInt(r.scheduled_count, 10) || 0;
            existing.scheduled_amount += parseFloat(r.scheduled_amount) || 0;
            headMap.set(key, existing);
        }

        const by_head = Array.from(headMap.values()).sort(
            (a, b) => (b.total_billed + b.scheduled_amount) - (a.total_billed + a.scheduled_amount)
        );

        res.json({
            summary,
            by_head,
            recent_items: recentVoucherItemsRes.rows.map(r => ({
                ...r,
                amount: parseFloat(r.amount) || 0,
                paid_amount: parseFloat(r.paid_amount) || 0,
                remaining: parseFloat(r.remaining) || 0,
            })),
            scheduled_items: scheduledItemsRes.rows.map(r => ({
                ...r,
                amount: parseFloat(r.amount) || 0,
            })),
        });
    } catch (err) {
        console.error('[Dashboard/ExtraOverview]', err);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
