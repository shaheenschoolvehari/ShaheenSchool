const express = require('express');
const router = express.Router();
const pool = require('../db');

// ─── 1. Student Report (class & section wise) ───────────────────────────────
router.get('/students', async (req, res) => {
    try {
        const { class_id, section_id } = req.query;

        let query = `
            SELECT
                s.student_id,
                s.admission_no,
                s.roll_no,
                CONCAT(s.first_name, ' ', s.last_name) AS student_name,
                s.gender,
                s.father_name,
                s.father_phone,
                LOWER(s.status) AS status,
                c.class_name,
                sec.section_name,
                s.admission_date,
                s.monthly_fee
            FROM students s
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            WHERE 1=1
        `;
        const params = [];
        let idx = 1;

        if (class_id) { query += ` AND s.class_id = $${idx++}`; params.push(class_id); }
        if (section_id) { query += ` AND s.section_id = $${idx++}`; params.push(section_id); }

        query += ` ORDER BY c.class_name, sec.section_name, s.first_name, s.last_name`;

        const result = await pool.query(query, params);

        // Summary counts
        const total = result.rows.length;
        const active = result.rows.filter(r => r.status === 'active').length;
        const inactive = total - active;

        res.json({ students: result.rows, summary: { total, active, inactive } });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─── 2. Results Report (class & section wise) ────────────────────────────────
router.get('/results', async (req, res) => {
    try {
        const { class_id, section_id, academic_year_id, term_id } = req.query;

        if (!academic_year_id) {
            return res.status(400).json({ error: 'academic_year_id is required' });
        }

        const params = [academic_year_id];
        let idx = 2;

        // Build the JOIN condition for exam_marks
        let emJoinCondition = `em.academic_year_id = $1 AND em.status = 'published'`;
        if (term_id) {
            emJoinCondition += ` AND em.term_id = $${idx}`;
            params.push(term_id);
            idx++;
        }

        let query = `
            SELECT
                s.student_id,
                s.admission_no,
                s.roll_no,
                CONCAT(s.first_name, ' ', s.last_name) AS student_name,
                c.class_name,
                sec.section_name,
                COALESCE(SUM(em.obtained_marks), 0) AS obtained_marks,
                COALESCE(SUM(em.total_marks), 0) AS total_marks,
                CASE
                    WHEN COALESCE(SUM(em.total_marks), 0) > 0
                    THEN ROUND((COALESCE(SUM(em.obtained_marks), 0) * 100.0 / COALESCE(SUM(em.total_marks), 0)), 2)
                    ELSE 0
                END AS percentage,
                CASE
                    WHEN COALESCE(SUM(em.total_marks), 0) = 0 THEN 'N/A'
                    WHEN ROUND((COALESCE(SUM(em.obtained_marks), 0) * 100.0 / COALESCE(SUM(em.total_marks), 0)), 2) >= 80 THEN 'A+'
                    WHEN ROUND((COALESCE(SUM(em.obtained_marks), 0) * 100.0 / COALESCE(SUM(em.total_marks), 0)), 2) >= 70 THEN 'A'
                    WHEN ROUND((COALESCE(SUM(em.obtained_marks), 0) * 100.0 / COALESCE(SUM(em.total_marks), 0)), 2) >= 60 THEN 'B'
                    WHEN ROUND((COALESCE(SUM(em.obtained_marks), 0) * 100.0 / COALESCE(SUM(em.total_marks), 0)), 2) >= 50 THEN 'C'
                    WHEN ROUND((COALESCE(SUM(em.obtained_marks), 0) * 100.0 / COALESCE(SUM(em.total_marks), 0)), 2) >= 40 THEN 'D'
                    ELSE 'F'
                END AS grade
            FROM students s
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            LEFT JOIN exam_marks em ON em.student_id = s.student_id AND ${emJoinCondition}
            WHERE LOWER(s.status) = 'active'
        `;

        if (class_id)   { query += ` AND s.class_id = $${idx++}`;   params.push(class_id); }
        if (section_id) { query += ` AND s.section_id = $${idx++}`; params.push(section_id); }

        query += ` GROUP BY s.student_id, s.admission_no, s.roll_no, s.first_name, s.last_name, c.class_name, sec.section_name`;
        query += ` ORDER BY c.class_name, sec.section_name, s.first_name`;

        const result = await pool.query(query, params);
        res.json({ results: result.rows });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─── 3. Expense Report ───────────────────────────────────────────────────────
router.get('/expenses', async (req, res) => {
    try {
        const { from_date, to_date, category_id, academic_year_id } = req.query;

        let query = `
            SELECT
                e.expense_id,
                e.expense_title,
                e.amount,
                e.expense_date,
                e.payment_method,
                e.paid_to,
                e.status,
                ec.category_name,
                e.academic_year_id,
                ay.year_name AS academic_year_name
            FROM expenses e
            LEFT JOIN expense_categories ec ON e.category_id = ec.category_id
            LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
            WHERE 1=1
        `;
        const params = [];
        let idx = 1;

        if (from_date) {
            query += ` AND e.expense_date::date >= $${idx++}::date`;
            params.push(from_date);
        }
        if (to_date) {
            query += ` AND e.expense_date::date <= $${idx++}::date`;
            params.push(to_date);
        }
        if (category_id) {
            query += ` AND e.category_id = $${idx++}`;
            params.push(category_id);
        }
        if (academic_year_id && academic_year_id !== 'all') {
            query += ` AND (e.academic_year_id = $${idx++} OR e.academic_year_id IS NULL)`;
            params.push(parseInt(academic_year_id, 10));
        }

        query += ` ORDER BY e.expense_date DESC, e.expense_id DESC`;

        const result = await pool.query(query, params);

        // Category-wise summary & stats
        const summaryMap = {};
        let grandTotal = 0;
        let approvedTotal = 0;
        let pendingTotal = 0;

        result.rows.forEach(r => {
            const cat = r.category_name || 'Uncategorized';
            const amt = parseFloat(r.amount || 0);
            if (!summaryMap[cat]) summaryMap[cat] = { category: cat, total: 0, count: 0 };
            summaryMap[cat].total += amt;
            summaryMap[cat].count += 1;
            grandTotal += amt;

            const st = (r.status || '').toLowerCase();
            if (st === 'approved' || st === 'paid' || st === 'completed') {
                approvedTotal += amt;
            } else if (st === 'pending') {
                pendingTotal += amt;
            }
        });

        const categorySummary = Object.values(summaryMap).map(c => ({
            category: c.category,
            total: c.total,
            count: c.count,
            percentage: grandTotal > 0 ? Math.round((c.total / grandTotal) * 100) : 0
        })).sort((a, b) => b.total - a.total);

        res.json({
            expenses: result.rows,
            categorySummary,
            grandTotal,
            approvedTotal,
            pendingTotal,
            totalCount: result.rows.length
        });
    } catch (err) {
        console.error('Expense report error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─── 4. Fee Heads (for family-fee filter dropdown) ──────────────────────────
router.get('/fee-heads', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT head_id, head_name, head_type FROM fee_heads WHERE is_active = true ORDER BY head_name`
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ─── 5. Expense Categories (for filter dropdown) ─────────────────────────────
router.get('/expense-categories', async (req, res) => {
    try {
        const result = await pool.query(`SELECT category_id, category_name FROM expense_categories WHERE is_active = true ORDER BY category_name`);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ─── 6. Family Fee Report (monthly, head-wise & collective) ──────────────────
router.get('/family-fee', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const { month, year, class_id, section_id, status, head_id, academic_year_id, as_of_date } = req.query;

        const monthArr = month ? month.toString().split(',').map(n => parseInt(n.trim(), 10)).filter(n => !isNaN(n)) : [];
        const yearNum = year ? parseInt(year.toString(), 10) : null;

        let slipQuery = `
            SELECT DISTINCT
                ms.slip_id,
                ms.student_id,
                ms.family_id,
                ms.month,
                ms.year,
                ms.total_amount,
                ms.paid_amount,
                ms.status,
                ms.due_date,
                ms.issue_date,
                ms.academic_year_id,
                COALESCE(ms.advance_adjusted, 0) AS advance_adjusted,
                COALESCE(f.advance_balance, s.advance_balance, 0) AS advance_balance,
                (
                    SELECT COALESCE(SUM(fp.advance_surplus), 0)
                    FROM fee_payments fp
                    WHERE fp.slip_id = ms.slip_id
                ) AS advance_surplus,
                CONCAT(s.first_name, ' ', s.last_name) AS student_name,
                s.admission_no,
                s.roll_no,
                s.father_name,
                s.father_phone,
                f.family_name,
                c.class_name,
                sec.section_name
            FROM monthly_fee_slips ms
            LEFT JOIN students s ON ms.student_id = s.student_id
            LEFT JOIN families f ON ms.family_id = f.family_id
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            WHERE 1=1
        `;
        const params = [];
        let idx = 1;

        if (monthArr.length > 0) {
            slipQuery += ` AND (ms.month = ANY($${idx++}::int[]) OR (ms.months_list IS NOT NULL AND ms.months_list && $${idx - 1}::int[]))`;
            params.push(monthArr);
        }
        if (yearNum) {
            slipQuery += ` AND ms.year = $${idx++}`;
            params.push(yearNum);
        }
        if (academic_year_id && academic_year_id !== 'all') {
            slipQuery += ` AND (ms.academic_year_id = $${idx++} OR ms.academic_year_id IS NULL)`;
            params.push(parseInt(academic_year_id, 10));
        }
        if (class_id) {
            slipQuery += ` AND (s.class_id = $${idx} OR (ms.family_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM students sc WHERE sc.family_id = ms.family_id AND sc.class_id = $${idx} AND LOWER(COALESCE(sc.status, 'Active')) = 'active'
            )))`;
            params.push(class_id);
            idx++;
        }
        if (section_id) {
            slipQuery += ` AND (s.section_id = $${idx} OR (ms.family_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM students sc WHERE sc.family_id = ms.family_id AND sc.section_id = $${idx} AND LOWER(COALESCE(sc.status, 'Active')) = 'active'
            )))`;
            params.push(section_id);
            idx++;
        }

        if (head_id) {
            slipQuery += ` AND EXISTS (
                SELECT 1 FROM slip_line_items sli2
                WHERE sli2.slip_id = ms.slip_id AND sli2.head_id = $${idx++}
            )`;
            params.push(parseInt(head_id, 10));
        }

        slipQuery += ` ORDER BY class_name, section_name, student_name`;

        const slipsResult = await pool.query(slipQuery, params);
        let rawSlips = slipsResult.rows;

        if (rawSlips.length === 0) {
            return res.json({
                slips: [],
                studentRows: [],
                headSummary: [],
                collective: {
                    total_billed: 0, total_collected: 0, total_pending: 0, total_students: 0,
                    total_families: 0, total_covered_students: 0,
                    paid_count: 0, advanced_count: 0, partial_count: 0, unpaid_count: 0, settled_count: 0,
                    total_advance: 0, total_advance_adjusted: 0, total_advance_wallet: 0, total_cash_inflow: 0,
                    tuition_billed: 0, tuition_collected: 0, tuition_pending: 0,
                    prev_balance_billed: 0, prev_balance_collected: 0, prev_balance_pending: 0,
                    extra_billed: 0, extra_collected: 0, extra_pending: 0,
                    scheduled_extra: 0, scheduled_extra_count: 0,
                    collection_rate: 0
                },
                timeline: [],
                weeklySummary: [],
                selectedHeadInfo: null
            });
        }

        const slipIds = rawSlips.map(s => s.slip_id);
        const familyIds = [...new Set(rawSlips.map(s => s.family_id).filter(Boolean))];
        const leadStudentIds = [...new Set(rawSlips.map(s => s.student_id).filter(Boolean))];

        // Fetch line items (with head_type) & fee_payments & family members & pending next-month scheduled extras in parallel
        const [lineResult, paymentsRes, membersRes, scheduledRes] = await Promise.all([
            pool.query(
                `SELECT
                    sli.item_id,
                    sli.slip_id,
                    sli.head_id,
                    sli.head_name,
                    sli.amount,
                    COALESCE(sli.paid_amount, 0) AS paid_amount,
                    COALESCE(sli.is_carried_forward, FALSE) AS is_carried_forward,
                    COALESCE(sli.is_waived, FALSE) AS is_waived,
                    sli.note,
                    fh.head_type
                 FROM slip_line_items sli
                 LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                 WHERE sli.slip_id = ANY($1::int[])
                 ORDER BY sli.item_id ASC`,
                [slipIds]
            ),
            pool.query(
                `SELECT
                    fp.payment_id,
                    fp.slip_id,
                    fp.amount_paid,
                    COALESCE(fp.advance_surplus, 0) AS advance_surplus,
                    fp.payment_date::date AS payment_date,
                    fp.payment_method
                 FROM fee_payments fp
                 WHERE fp.slip_id = ANY($1::int[])
                 ORDER BY fp.payment_date ASC`,
                [slipIds]
            ),
            pool.query(
                `SELECT
                    st.student_id, st.admission_no, st.roll_no,
                    st.first_name, st.last_name,
                    st.father_name, st.father_phone,
                    st.family_id, st.class_id, st.section_id,
                    COALESCE(st.monthly_fee, 0) AS monthly_fee,
                    st.status, st.category,
                    COALESCE(c.class_name, '—') AS class_name,
                    COALESCE(sec.section_name, '—') AS section_name
                 FROM students st
                 LEFT JOIN classes c ON c.class_id = st.class_id
                 LEFT JOIN sections sec ON sec.section_id = st.section_id
                 WHERE (
                     (st.family_id IS NOT NULL AND st.family_id = ANY($1::varchar[]) AND LOWER(COALESCE(st.status, 'Active')) = 'active')
                     OR st.student_id = ANY($2::int[])
                 )
                 ORDER BY st.student_id ASC`,
                [familyIds, leadStudentIds]
            ),
            pool.query(
                `SELECT
                    pfa.adjustment_id, pfa.family_id, pfa.student_id, pfa.head_id, pfa.head_name,
                    pfa.amount, pfa.reason, pfa.target_month, pfa.target_year,
                    s.first_name AS target_first_name, s.last_name AS target_last_name
                 FROM pending_family_adjustments pfa
                 LEFT JOIN students s ON s.student_id = pfa.student_id
                 WHERE pfa.status = 'pending'
                   AND COALESCE(pfa.is_carried_forward, FALSE) = FALSE
                   AND (
                       (pfa.family_id IS NOT NULL AND pfa.family_id = ANY($1::varchar[]))
                       OR pfa.student_id = ANY($2::int[])
                   )
                 ORDER BY pfa.adjustment_id ASC`,
                [familyIds, leadStudentIds]
            ),
        ]);

        const classifyLineItem = (li) => {
            const amt = parseFloat(li.amount || 0);
            const hn = (li.head_name || '').trim().toLowerCase();
            const ht = (li.head_type || '').trim().toLowerCase();
            if (amt < 0 || hn.includes('advance fee adjusted') || hn.includes('advance adjusted')) {
                return 'advance_adjusted';
            }
            if (
                ht === 'prev_balance' ||
                li.is_carried_forward ||
                hn.includes('previous balance') ||
                hn.includes('opening balance')
            ) {
                return 'prev_balance';
            }
            if (
                ht === 'tuition' ||
                li.head_id === 1 ||
                hn.includes('tuition') ||
                hn.includes('tution') ||
                hn.includes('family monthly fee') ||
                (hn.includes('monthly fee') && !hn.includes('previous'))
            ) {
                return 'tuition';
            }
            return 'extra';
        };

        // Attach line items to slips
        const lineMap = {};
        lineResult.rows.forEach(li => {
            if (!lineMap[li.slip_id]) lineMap[li.slip_id] = [];
            lineMap[li.slip_id].push({
                ...li,
                amount: parseFloat(li.amount || 0),
                paid_amount: parseFloat(li.paid_amount || 0),
                bucket: classifyLineItem(li),
            });
        });

        // Index members by family_id & student_id
        const membersByFamily = {};
        const memberByStudentId = {};
        membersRes.rows.forEach(m => {
            const shaped = {
                ...m,
                monthly_fee: parseFloat(m.monthly_fee || 0),
                student_name: [m.first_name, m.last_name].filter(Boolean).join(' ').trim(),
            };
            memberByStudentId[m.student_id] = shaped;
            if (m.family_id) {
                if (!membersByFamily[m.family_id]) membersByFamily[m.family_id] = [];
                membersByFamily[m.family_id].push(shaped);
            }
        });

        // Index pending next-month scheduled extras by family_id and student_id
        const schedByFamily = {};
        const schedByStudent = {};
        scheduledRes.rows.forEach(a => {
            const item = { ...a, amount: parseFloat(a.amount || 0) };
            if (a.family_id) {
                if (!schedByFamily[a.family_id]) schedByFamily[a.family_id] = [];
                schedByFamily[a.family_id].push(item);
            } else if (a.student_id) {
                if (!schedByStudent[a.student_id]) schedByStudent[a.student_id] = [];
                schedByStudent[a.student_id].push(item);
            }
        });

        const payments = paymentsRes.rows.map(p => ({
            ...p,
            amount_paid: parseFloat(p.amount_paid || 0),
            advance_surplus: parseFloat(p.advance_surplus || 0),
            payment_date: p.payment_date ? new Date(p.payment_date).toISOString().split('T')[0] : null
        }));

        // Filter payments by as_of_date if specified
        const validPayments = as_of_date
            ? payments.filter(p => p.payment_date && p.payment_date <= as_of_date)
            : payments;

        // Group payments by slip if as_of_date is used
        const slipPaymentAsOf = {};
        const slipAdvanceAsOf = {};
        if (as_of_date) {
            validPayments.forEach(p => {
                slipPaymentAsOf[p.slip_id] = (slipPaymentAsOf[p.slip_id] || 0) + p.amount_paid;
                slipAdvanceAsOf[p.slip_id] = (slipAdvanceAsOf[p.slip_id] || 0) + p.advance_surplus;
            });
        }

        // Process slips & calculate specific head + full bucket breakdown
        const selectedHeadIdNum = head_id ? parseInt(head_id, 10) : null;
        let processedSlips = rawSlips.map(s => {
            const items = lineMap[s.slip_id] || [];
            const members = (s.family_id && membersByFamily[s.family_id]?.length)
                ? membersByFamily[s.family_id]
                : (memberByStudentId[s.student_id] ? [memberByStudentId[s.student_id]] : []);
            const scheduledExtras = s.family_id
                ? (schedByFamily[s.family_id] || [])
                : (schedByStudent[s.student_id] || []);

            const advSurplus = as_of_date ? (slipAdvanceAsOf[s.slip_id] || 0) : parseFloat(s.advance_surplus || 0);
            const advAdjusted = parseFloat(s.advance_adjusted || 0);
            const advBal = parseFloat(s.advance_balance || 0);

            const isTrustedSettled = ['settled', 'satteled'].includes((s.status || '').toLowerCase()) && parseFloat(s.total_amount || 0) <= 0;

            // Bucket totals from positive line items (exclude nominal waived items on settled/trusted zero-bill slips)
            let tuitionBilled = 0, tuitionPaid = 0;
            let pbBilled = 0, pbPaid = 0;
            let extraBilled = 0, extraPaid = 0;

            if (!isTrustedSettled) {
                items.forEach(li => {
                    if (li.is_waived || li.amount <= 0) return;
                    if (li.bucket === 'tuition') {
                        tuitionBilled += li.amount;
                        tuitionPaid += Math.min(li.amount, li.paid_amount);
                    } else if (li.bucket === 'prev_balance') {
                        pbBilled += li.amount;
                        pbPaid += Math.min(li.amount, li.paid_amount);
                    } else if (li.bucket === 'extra') {
                        extraBilled += li.amount;
                        extraPaid += Math.min(li.amount, li.paid_amount);
                    }
                });
            }

            const scheduledExtraAmt = scheduledExtras.reduce((sum, a) => sum + a.amount, 0);
            const extraPending = Math.max(0, extraBilled - extraPaid);
            const pbPending = Math.max(0, pbBilled - pbPaid);
            const tuitionAdvApplied = Math.min(Math.max(0, tuitionBilled - tuitionPaid), Math.max(0, advAdjusted));
            const tuitionPending = Math.max(0, tuitionBilled - tuitionPaid - tuitionAdvApplied);

            if (selectedHeadIdNum) {
                const matchingItems = items.filter(li => li.head_id === selectedHeadIdNum);
                const billed = matchingItems.reduce((sum, li) => sum + (parseFloat(li.amount) || 0), 0);
                const paid = matchingItems.reduce((sum, li) => sum + (parseFloat(li.paid_amount) || 0), 0);
                const advApplied = Math.min(Math.max(0, billed - paid), Math.max(0, advAdjusted));
                const settled = paid + advApplied;
                const balance = Math.max(0, billed - settled);
                let st = 'unpaid';
                if (isTrustedSettled) st = 'trusted';
                else if (advSurplus > 0 || (settled >= billed && billed > 0 && advBal > 0)) st = 'advanced';
                else if ((settled >= billed && billed > 0) || (['paid', 'settled', 'satteled'].includes((s.status || '').toLowerCase()) && balance === 0)) st = 'paid';
                else if (paid > 0 || advApplied > 0) st = 'partial';

                return {
                    ...s,
                    total_amount: billed,
                    paid_amount: paid,
                    advance_applied: advApplied,
                    balance,
                    advance_surplus: advSurplus,
                    advance_adjusted: advAdjusted,
                    advance_balance: advBal,
                    net_cash_collected: paid + advSurplus,
                    tuition_billed: tuitionBilled, tuition_paid: tuitionPaid, tuition_pending: tuitionPending,
                    prev_balance_billed: pbBilled, prev_balance_paid: pbPaid, prev_balance_pending: pbPending,
                    extra_billed: extraBilled, extra_paid: extraPaid, extra_pending: extraPending,
                    scheduled_extra_amount: scheduledExtraAmt,
                    scheduled_extra_count: scheduledExtras.length,
                    scheduled_extras: scheduledExtras,
                    family_members: members,
                    children_count: members.length || 1,
                    status: st,
                    line_items: matchingItems
                };
            } else {
                const billed = parseFloat(s.total_amount || 0);
                const paid = as_of_date ? (slipPaymentAsOf[s.slip_id] || 0) : parseFloat(s.paid_amount || 0);
                const balance = Math.max(0, billed - paid);
                let st = (s.status || 'unpaid').toLowerCase();
                if (isTrustedSettled) {
                    st = 'trusted';
                } else if (as_of_date) {
                    if (advSurplus > 0 || (paid >= billed && billed > 0 && advBal > 0)) st = 'advanced';
                    else if ((paid >= billed && billed > 0) || (billed === 0 && advAdjusted > 0)) st = 'paid';
                    else if (paid > 0 || advAdjusted > 0) st = 'partial';
                    else st = 'unpaid';
                } else if (advSurplus > 0 || (paid >= billed && billed > 0 && advBal > 0)) {
                    st = 'advanced';
                } else if (st === 'unpaid' && (advAdjusted > 0 || advBal > 0) && balance > 0) {
                    st = 'partial';
                }

                return {
                    ...s,
                    total_amount: billed,
                    paid_amount: paid,
                    balance,
                    advance_surplus: advSurplus,
                    advance_adjusted: advAdjusted,
                    advance_balance: advBal,
                    net_cash_collected: paid + advSurplus,
                    tuition_billed: tuitionBilled, tuition_paid: tuitionPaid, tuition_pending: tuitionPending,
                    prev_balance_billed: pbBilled, prev_balance_paid: pbPaid, prev_balance_pending: pbPending,
                    extra_billed: extraBilled, extra_paid: extraPaid, extra_pending: extraPending,
                    scheduled_extra_amount: scheduledExtraAmt,
                    scheduled_extra_count: scheduledExtras.length,
                    scheduled_extras: scheduledExtras,
                    family_members: members,
                    children_count: members.length || 1,
                    status: st,
                    line_items: items
                };
            }
        });

        // Filter by status if requested
        if (status && status !== 'all') {
            if (status === 'paid') {
                processedSlips = processedSlips.filter(s => s.status === 'paid' || s.status === 'advanced');
            } else {
                processedSlips = processedSlips.filter(s => s.status === status);
            }
        }

        // Build Student-wise expanded rows (one row per active/covered student, with targeted extras + family voucher linkage)
        const studentRows = [];
        const classNumFilter = class_id ? parseInt(class_id, 10) : null;
        const secNumFilter = section_id ? parseInt(section_id, 10) : null;

        processedSlips.forEach(slip => {
            const members = (slip.family_members && slip.family_members.length > 0)
                ? slip.family_members
                : [{
                    student_id: slip.student_id,
                    admission_no: slip.admission_no,
                    roll_no: slip.roll_no,
                    first_name: (slip.student_name || '').split(' ')[0] || '',
                    student_name: slip.student_name,
                    father_name: slip.father_name,
                    father_phone: slip.father_phone,
                    family_id: slip.family_id,
                    class_id: null,
                    section_id: null,
                    class_name: slip.class_name,
                    section_name: slip.section_name,
                    monthly_fee: slip.tuition_billed,
                    category: '',
                }];

            const totalMemberFees = members.reduce((sum, m) => sum + (parseFloat(m.monthly_fee || 0) || 0), 0);

            members.forEach((m, idxInFam) => {
                if (classNumFilter && Number(m.class_id) !== classNumFilter) return;
                if (secNumFilter && Number(m.section_id) !== secNumFilter) return;

                const firstLow = String(m.first_name || '').trim().toLowerCase();
                const fullLow = String(m.student_name || '').trim().toLowerCase();
                const isLead = Number(m.student_id) === Number(slip.student_id) || idxInFam === 0;

                // Match extra line items targeted specifically to this student (`For: FirstName`), or untagged extras on lead/solo
                const studentExtras = (slip.line_items || []).filter(li => {
                    if (li.bucket !== 'extra' || li.is_waived || li.amount <= 0) return false;
                    const noteLow = String(li.note || '').toLowerCase();
                    const hasChildTag = noteLow.includes('for:');
                    if (hasChildTag) {
                        return (firstLow && noteLow.includes(`for: ${firstLow}`)) || (fullLow && noteLow.includes(`for: ${fullLow}`));
                    }
                    return members.length === 1 || isLead;
                });

                const stuExtraBilled = studentExtras.reduce((sum, li) => sum + li.amount, 0);
                const stuExtraPaid = studentExtras.reduce((sum, li) => sum + Math.min(li.amount, li.paid_amount), 0);
                const stuScheduled = (slip.scheduled_extras || []).filter(a => {
                    if (a.student_id) return Number(a.student_id) === Number(m.student_id);
                    return members.length === 1 || isLead;
                });
                const stuScheduledAmt = stuScheduled.reduce((sum, a) => sum + a.amount, 0);

                // Proportional / configured tuition share for display clarity
                const configuredFee = parseFloat(m.monthly_fee || 0) || 0;
                const stuTuitionShare = members.length === 1
                    ? slip.tuition_billed
                    : (totalMemberFees > 0 ? Math.round((configuredFee / totalMemberFees) * slip.tuition_billed) : Math.round(slip.tuition_billed / members.length));

                studentRows.push({
                    row_key: `${slip.slip_id}_${m.student_id}`,
                    slip_id: slip.slip_id,
                    student_id: m.student_id,
                    family_id: slip.family_id || m.family_id || null,
                    admission_no: m.admission_no || slip.admission_no || '—',
                    roll_no: m.roll_no || '',
                    student_name: m.student_name || slip.student_name || 'Student',
                    father_name: m.father_name || slip.father_name || '',
                    father_phone: m.father_phone || slip.father_phone || '',
                    class_name: m.class_name || slip.class_name || '—',
                    section_name: m.section_name || slip.section_name || '—',
                    category: m.category || '',
                    is_family_slip: members.length > 1,
                    children_count: members.length,
                    student_tuition_share: stuTuitionShare,
                    student_extra_billed: stuExtraBilled,
                    student_extra_paid: stuExtraPaid,
                    student_extra_pending: Math.max(0, stuExtraBilled - stuExtraPaid),
                    student_extra_labels: studentExtras.map(li => li.head_name),
                    student_scheduled_extra: stuScheduledAmt,
                    voucher_total: slip.total_amount,
                    voucher_paid: slip.paid_amount,
                    voucher_balance: slip.balance,
                    voucher_advance_surplus: slip.advance_surplus,
                    voucher_advance_adjusted: slip.advance_adjusted,
                    voucher_advance_balance: slip.advance_balance,
                    status: slip.status,
                });
            });
        });

        // Head-wise Summary Calculation (positive billed fee heads only — negative Advance Adjusted and zero-bill Trusted/settled slips excluded)
        const settledSlipIds = new Set(
            rawSlips
                .filter(s => ['settled', 'satteled'].includes((s.status || '').toLowerCase()) && parseFloat(s.total_amount || 0) <= 0)
                .map(s => s.slip_id)
        );
        const headMap = {};
        lineResult.rows.forEach(li => {
            if (settledSlipIds.has(li.slip_id)) return;
            if (selectedHeadIdNum && li.head_id !== selectedHeadIdNum) return;
            const amt = parseFloat(li.amount || 0);
            const hn = (li.head_name || '').toLowerCase();
            if (amt <= 0 || hn.includes('advance fee adjusted') || hn.includes('advance adjusted')) return;
            if (!headMap[li.head_name]) {
                headMap[li.head_name] = {
                    head_id: li.head_id,
                    head_name: li.head_name,
                    total: 0,
                    collected: 0,
                    pending: 0,
                    students_count: 0
                };
            }
            headMap[li.head_name].total += amt;
            headMap[li.head_name].collected += Math.min(amt, parseFloat(li.paid_amount || 0));
            headMap[li.head_name].students_count += 1;
        });

        let total_billed = 0;
        let total_collected = 0;
        let total_pending = 0;

        if (monthArr.length === 1 || selectedHeadIdNum) {
            total_billed = processedSlips.reduce((sum, s) => sum + s.total_amount, 0);
            total_collected = processedSlips.reduce((sum, s) => sum + s.paid_amount, 0);
            total_pending = processedSlips.reduce((sum, s) => sum + (s.balance ?? Math.max(0, s.total_amount - s.paid_amount)), 0);
        } else {
            const acctMap = new Map();
            processedSlips.forEach(s => {
                const key = s.family_id ? `fam_${s.family_id}` : `stu_${s.student_id}`;
                if (!acctMap.has(key)) acctMap.set(key, []);
                acctMap.get(key).push(s);
            });

            acctMap.forEach(slips => {
                slips.sort((a, b) => (a.year - b.year) || (a.month - b.month));
                const latestSlip = slips[slips.length - 1];
                const isSettled = ['satteled', 'settled', 'trusted'].includes((latestSlip.status || '').toLowerCase());
                const acctPaid = slips.reduce((sum, s) => sum + parseFloat(s.paid_amount || 0), 0);
                const acctDue = isSettled ? 0 : Math.max(0, parseFloat(latestSlip.total_amount || 0) - parseFloat(latestSlip.paid_amount || 0));
                const acctBilled = acctPaid + acctDue;

                total_collected += acctPaid;
                total_pending += acctDue;
                total_billed += acctBilled;
            });
        }

        const headSummary = Object.values(headMap).map(h => {
            h.pending = Math.max(0, h.total - h.collected);
            h.collection_rate = h.total > 0 ? Math.round((h.collected / h.total) * 100) : 0;
            h.percentage = total_billed > 0 ? Math.round((h.total / total_billed) * 100) : 0;
            return h;
        }).sort((a, b) => b.total - a.total);

        // Collective Stats + Bucket Breakdown
        const advanced_count = processedSlips.filter(s => s.status === 'advanced' || (s.advance_surplus || 0) > 0).length;
        const paid_count = processedSlips.filter(s => s.status === 'paid' || s.status === 'advanced').length;
        const partial_count = processedSlips.filter(s => s.status === 'partial').length;
        const unpaid_count = processedSlips.filter(s => s.status === 'unpaid').length;
        const settled_count = processedSlips.filter(s => s.status === 'trusted').length;
        const total_advance = processedSlips.reduce((sum, s) => sum + (s.advance_surplus || 0), 0);
        const total_advance_adjusted = processedSlips.reduce((sum, s) => sum + (s.advance_adjusted || 0), 0);

        const seenAcctWallet = new Set();
        let total_advance_wallet = 0;
        let scheduled_extra = 0;
        let scheduled_extra_count = 0;
        processedSlips.forEach(s => {
            const key = s.family_id ? `fam_${s.family_id}` : `stu_${s.student_id}`;
            if (!seenAcctWallet.has(key)) {
                seenAcctWallet.add(key);
                total_advance_wallet += parseFloat(s.advance_balance || 0);
                scheduled_extra += parseFloat(s.scheduled_extra_amount || 0);
                scheduled_extra_count += parseInt(s.scheduled_extra_count || 0, 10);
            }
        });

        const tuition_billed = processedSlips.reduce((sum, s) => sum + (s.tuition_billed || 0), 0);
        const tuition_collected = processedSlips.reduce((sum, s) => sum + (s.tuition_paid || 0), 0);
        const tuition_pending = processedSlips.reduce((sum, s) => sum + (s.tuition_pending || 0), 0);

        const prev_balance_billed = processedSlips.reduce((sum, s) => sum + (s.prev_balance_billed || 0), 0);
        const prev_balance_collected = processedSlips.reduce((sum, s) => sum + (s.prev_balance_paid || 0), 0);
        const prev_balance_pending = processedSlips.reduce((sum, s) => sum + (s.prev_balance_pending || 0), 0);

        const extra_billed = processedSlips.reduce((sum, s) => sum + (s.extra_billed || 0), 0);
        const extra_collected = processedSlips.reduce((sum, s) => sum + (s.extra_paid || 0), 0);
        const extra_pending = processedSlips.reduce((sum, s) => sum + (s.extra_pending || 0), 0);

        const coveredStudentIds = new Set();
        processedSlips.forEach(s => (s.family_members || []).forEach(m => coveredStudentIds.add(m.student_id)));

        const collective = {
            total_billed,
            total_collected,
            total_pending,
            total_students: processedSlips.length,
            total_families: processedSlips.length,
            total_covered_students: coveredStudentIds.size || studentRows.length,
            advanced_count,
            paid_count,
            partial_count,
            unpaid_count,
            settled_count,
            total_advance,
            total_advance_adjusted,
            total_advance_wallet,
            total_cash_inflow: total_collected + total_advance,
            tuition_billed,
            tuition_collected,
            tuition_pending,
            prev_balance_billed,
            prev_balance_collected,
            prev_balance_pending,
            extra_billed,
            extra_collected,
            extra_pending,
            scheduled_extra,
            scheduled_extra_count,
            collection_rate: total_billed > 0 ? Math.round((total_collected / total_billed) * 100) : 0
        };

        // ── Daily & Weekly Timeline Trend Generation ──
        const targetYear = yearNum || new Date().getFullYear();
        const primaryMonth = monthArr[0] || (new Date().getMonth() + 1);
        const daysInMonth = new Date(targetYear, primaryMonth, 0).getDate();

        const dailyMap = {};
        validPayments.forEach(p => {
            if (p.payment_date) {
                dailyMap[p.payment_date] = (dailyMap[p.payment_date] || 0) + p.amount_paid;
            }
        });

        const timeline = [];
        let runningCollected = 0;
        const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const mLabel = MONTH_NAMES[primaryMonth - 1] || 'Month';

        for (let day = 1; day <= daysInMonth; day++) {
            const dayStr = String(day).padStart(2, '0');
            const mStr = String(primaryMonth).padStart(2, '0');
            const fullDate = `${targetYear}-${mStr}-${dayStr}`;
            const dayCollected = dailyMap[fullDate] || 0;
            runningCollected += dayCollected;
            const remainingAtDay = Math.max(0, total_billed - runningCollected);

            timeline.push({
                date: fullDate,
                day: `${day} ${mLabel}`,
                day_num: day,
                daily_collected: dayCollected,
                cumulative_collected: runningCollected,
                target_billed: total_billed,
                remaining_dues: remainingAtDay,
                collection_rate: total_billed > 0 ? Math.round((runningCollected / total_billed) * 100) : 0
            });
        }

        // Weekly Summary
        const weeklySummary = [
            { week: 'Week 1 (1-7)', days: [1, 7], collected: 0 },
            { week: 'Week 2 (8-14)', days: [8, 14], collected: 0 },
            { week: 'Week 3 (15-21)', days: [15, 21], collected: 0 },
            { week: 'Week 4 (22-28)', days: [22, 28], collected: 0 },
            { week: `Week 5 (29-${daysInMonth})`, days: [29, daysInMonth], collected: 0 }
        ];

        timeline.forEach(t => {
            const w = weeklySummary.find(ws => t.day_num >= ws.days[0] && t.day_num <= ws.days[1]);
            if (w) w.collected += t.daily_collected;
        });

        weeklySummary.forEach(w => {
            w.percentage = total_collected > 0 ? Math.round((w.collected / total_collected) * 100) : 0;
        });

        let selectedHeadInfo = null;
        if (selectedHeadIdNum && headSummary.length > 0) {
            selectedHeadInfo = headSummary[0];
        }

        res.json({
            slips: processedSlips,
            studentRows,
            headSummary,
            collective,
            timeline,
            weeklySummary,
            selectedHeadInfo,
            dateRange: {
                start: `${targetYear}-${String(primaryMonth).padStart(2, '0')}-01`,
                end: `${targetYear}-${String(primaryMonth).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`
            }
        });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─── 7. Admission Fee Report ────────────────────────────────────────────────
router.get('/admission-fee', async (req, res) => {
    try {
        const { from_date, to_date, status, academic_year_id } = req.query;

        let query = `
            SELECT
                afl.ledger_id as ledger_id,
                afl.student_id,
                afl.total_amount,
                afl.paid_amount,
                (afl.total_amount - afl.paid_amount - COALESCE(afl.discount_amount, 0)) AS remaining_amount,
                COALESCE(afl.discount_amount, 0) AS discount_amount,
                afl.status,
                afl.academic_year_id,
                s.admission_no,
                CONCAT(s.first_name, ' ', s.last_name) AS student_name,      
                s.admission_date,
                c.class_name,
                sec.section_name
            FROM admission_fee_ledger afl
            JOIN students s ON afl.student_id = s.student_id
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            WHERE 1=1
        `;
        const params = [];
        let idx = 1;

        if (from_date) { query += ` AND s.admission_date >= $${idx++}`; params.push(from_date); }
        if (to_date)   { query += ` AND s.admission_date <= $${idx++}`; params.push(to_date); }
        if (status)    { query += ` AND afl.status = $${idx++}`; params.push(status); }
        if (academic_year_id && academic_year_id !== 'all') {
            query += ` AND (afl.academic_year_id = $${idx++} OR afl.academic_year_id IS NULL)`;
            params.push(parseInt(academic_year_id, 10));
        }

        query += ` ORDER BY s.admission_date DESC`;

        const result = await pool.query(query, params);
        
        // Month Summary
        const monthlySummary = {};
        result.rows.forEach(r => {
            if (!r.admission_date) return;
            const dateObj = new Date(r.admission_date);
            const monthKey = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}`; // YYYY-MM
            
            if (!monthlySummary[monthKey]) {
                monthlySummary[monthKey] = {
                    month: monthKey,
                    admissions: 0,
                    total_amount: 0,
                    paid_amount: 0,
                    discount_amount: 0,
                    remaining_amount: 0
                };
            }
            monthlySummary[monthKey].admissions++;
            monthlySummary[monthKey].total_amount += parseFloat(r.total_amount) || 0;
            monthlySummary[monthKey].paid_amount += parseFloat(r.paid_amount) || 0;
            monthlySummary[monthKey].discount_amount += parseFloat(r.discount_amount) || 0;
            monthlySummary[monthKey].remaining_amount += parseFloat(r.remaining_amount) || 0;
        });

        const monthlyStats = Object.values(monthlySummary).sort((a,b) => b.month.localeCompare(a.month));

        // Grand Totals
        const summary = {
            total_admissions: result.rows.length,
            total_billed: result.rows.reduce((sum, r) => sum + parseFloat(r.total_amount || 0), 0),
            total_collected: result.rows.reduce((sum, r) => sum + parseFloat(r.paid_amount || 0), 0),
            total_discount: result.rows.reduce((sum, r) => sum + parseFloat(r.discount_amount || 0), 0),
            total_pending: result.rows.reduce((sum, r) => sum + parseFloat(r.remaining_amount || 0), 0)
        };

        res.json({ admission_fees: result.rows, monthlyStats, summary });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─── 8. Monthly Tuition & Financial Summary Report ────────────────────────
router.get('/monthly-tuition', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const { month, year, class_id, section_id, status, academic_year_id } = req.query;

        if (!month || !year) {
            return res.status(400).json({ error: 'month and year are required' });
        }

        const monthArr = month.toString().split(',').map(n => parseInt(n.trim(), 10)).filter(n => !isNaN(n));
        const yearNum = parseInt(year.toString(), 10);

        if (monthArr.length === 0) {
            return res.status(400).json({ error: 'valid month is required' });
        }

        // 1. Get Slips with Tuition Fee calculation & student/family metadata
        let slipQuery = `
            SELECT DISTINCT
                ms.slip_id,
                ms.student_id,
                ms.family_id,
                ms.month,
                ms.year,
                ms.academic_year_id,
                ms.total_amount AS slip_total_amount,
                ms.paid_amount AS slip_paid_amount,
                ms.status AS slip_status,
                ms.due_date,
                ms.issue_date,
                s.admission_no,
                s.roll_no,
                CONCAT(s.first_name, ' ', s.last_name) AS student_name,
                s.father_name,
                s.father_phone,
                f.family_name,
                c.class_name,
                sec.section_name,
                COALESCE(ms.advance_adjusted, 0) AS advance_adjusted,
                COALESCE(f.advance_balance, s.advance_balance, 0) AS advance_balance,
                (
                    SELECT COALESCE(SUM(fp.advance_surplus), 0)
                    FROM fee_payments fp
                    WHERE fp.slip_id = ms.slip_id
                ) AS advance_surplus,
                -- Tuition Fee Billed (From line items or slip total)
                COALESCE((
                    SELECT SUM(sli.amount)
                    FROM slip_line_items sli
                    WHERE sli.slip_id = ms.slip_id 
                      AND (
                          LOWER(sli.head_name) LIKE '%tuition%' 
                          OR LOWER(sli.head_name) LIKE '%tution%' 
                          OR LOWER(sli.head_name) LIKE '%family monthly fee%'
                          OR sli.head_id IN (SELECT head_id FROM fee_heads WHERE LOWER(head_name) LIKE '%tuition%' OR LOWER(head_name) LIKE '%family monthly fee%')
                      )
                ), ms.total_amount) AS tuition_billed,
                -- Tuition Fee Paid (From line items or proportional slip paid)
                COALESCE((
                    SELECT SUM(COALESCE(sli.paid_amount, 0))
                    FROM slip_line_items sli
                    WHERE sli.slip_id = ms.slip_id 
                      AND (
                          LOWER(sli.head_name) LIKE '%tuition%' 
                          OR LOWER(sli.head_name) LIKE '%tution%' 
                          OR LOWER(sli.head_name) LIKE '%family monthly fee%'
                          OR sli.head_id IN (SELECT head_id FROM fee_heads WHERE LOWER(head_name) LIKE '%tuition%' OR LOWER(head_name) LIKE '%family monthly fee%')
                      )
                ), ms.paid_amount) AS tuition_paid
            FROM monthly_fee_slips ms
            LEFT JOIN students s ON ms.student_id = s.student_id
            LEFT JOIN families f ON ms.family_id = f.family_id
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            WHERE (ms.month = ANY($1::int[]) OR (ms.months_list IS NOT NULL AND ms.months_list && $1::int[])) AND ms.year = $2
              AND (s.category IS NULL OR LOWER(TRIM(s.category)) != 'trusted')
        `;
        const params = [monthArr, yearNum];
        let idx = 3;

        if (academic_year_id && academic_year_id !== 'all') {
            slipQuery += ` AND (ms.academic_year_id = $${idx++} OR ms.academic_year_id IS NULL)`;
            params.push(parseInt(academic_year_id.toString(), 10));
        }

        if (class_id && class_id !== '') {
            slipQuery += ` AND s.class_id = $${idx++}`;
            params.push(parseInt(class_id.toString(), 10));
        }
        if (section_id && section_id !== '') {
            slipQuery += ` AND s.section_id = $${idx++}`;
            params.push(parseInt(section_id.toString(), 10));
        }

        slipQuery += ` ORDER BY c.class_name, sec.section_name, student_name`;

        const slipsRes = await pool.query(slipQuery, params);
        let families = slipsRes.rows.map(r => {
            const billed = parseFloat(r.tuition_billed || 0);
            const paid = parseFloat(r.tuition_paid || 0);
            const advSurplus = parseFloat(r.advance_surplus || 0);
            const advAdjusted = parseFloat(r.advance_adjusted || 0);
            const advBalance = parseFloat(r.advance_balance || 0);
            const advApplied = Math.min(Math.max(0, billed - paid), Math.max(0, advAdjusted));
            const effectiveSettled = paid + advApplied;
            const remaining = Math.max(0, billed - effectiveSettled);

            let pStatus = 'unpaid';
            if (advSurplus > 0 || (effectiveSettled >= billed && billed > 0 && advBalance > 0)) {
                pStatus = 'advanced';
            } else if (
                (effectiveSettled >= billed && billed > 0) ||
                (['paid', 'settled', 'satteled'].includes((r.slip_status || '').toLowerCase()) && remaining === 0)
            ) {
                pStatus = 'paid';
            } else if (paid > 0 || advApplied > 0 || advBalance > 0) {
                pStatus = 'partial';
            }

            return {
                ...r,
                tuition_billed: billed,
                tuition_paid: paid,
                tuition_advance_applied: advApplied,
                tuition_remaining: remaining,
                advance_surplus: advSurplus,
                advance_adjusted: advAdjusted,
                advance_balance: advBalance,
                payment_status: pStatus
            };
        });

        // Filter by payment status if requested
        if (status && status !== 'all') {
            if (status === 'paid') {
                families = families.filter(f => f.payment_status === 'paid' || f.payment_status === 'advanced');
            } else {
                families = families.filter(f => f.payment_status === status);
            }
        }

        // 2. Calculate Expenses for selected Month & Year
        let expenseQuery = `
            SELECT COALESCE(SUM(amount), 0) as total_expense
            FROM expenses
            WHERE EXTRACT(MONTH FROM expense_date) = ANY($1::int[]) 
              AND EXTRACT(YEAR FROM expense_date) = $2
              AND (status IS NULL OR LOWER(status) != 'cancelled')
        `;
        const expParams = [monthArr, yearNum];
        if (academic_year_id && academic_year_id !== 'all') {
            expenseQuery += ` AND (academic_year_id = $3 OR academic_year_id IS NULL)`;
            expParams.push(parseInt(academic_year_id.toString(), 10));
        }
        const expenseRes = await pool.query(expenseQuery, expParams);
        const totalExpenses = parseFloat(expenseRes.rows[0]?.total_expense || 0);

        // 3. Compute Financial Summary Statistics
        const totalBilled = families.reduce((sum, f) => sum + f.tuition_billed, 0);
        const totalCollected = families.reduce((sum, f) => sum + f.tuition_paid, 0);
        const totalAdvanceSurplus = families.reduce((sum, f) => sum + f.advance_surplus, 0);
        const totalAdvanceAdjusted = families.reduce((sum, f) => sum + f.tuition_advance_applied, 0);
        const totalRemaining = families.reduce((sum, f) => sum + f.tuition_remaining, 0);
        const totalSettled = totalCollected + totalAdvanceAdjusted;

        const expectedSurplus = totalBilled - totalExpenses; // Tuition Billed - Expenses
        const netCashBalance = (totalCollected + totalAdvanceSurplus) - totalExpenses; // Realized cash in including extra advance
        const collectionRate = totalBilled > 0 ? ((totalSettled / totalBilled) * 100).toFixed(1) : 0;

        res.json({
            month: monthArr.length === 1 ? monthArr[0] : monthArr.join(','),
            year: yearNum,
            summary: {
                total_billed: totalBilled,
                total_collected: totalCollected,
                total_advance_collected: totalAdvanceSurplus,
                total_advance_adjusted: totalAdvanceAdjusted,
                total_remaining: totalRemaining,
                total_expenses: totalExpenses,
                expected_surplus: expectedSurplus,
                net_cash_balance: netCashBalance,
                collection_rate: parseFloat(collectionRate),
                total_families_count: families.length,
                advance_count: families.filter(f => f.payment_status === 'advanced' || f.advance_surplus > 0).length,
                paid_count: families.filter(f => f.payment_status === 'paid' || f.payment_status === 'advanced').length,
                partial_count: families.filter(f => f.payment_status === 'partial').length,
                unpaid_count: families.filter(f => f.payment_status === 'unpaid').length
            },
            families
        });

    } catch (err) {
        console.error("Error in GET /reports/monthly-tuition:", err);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
