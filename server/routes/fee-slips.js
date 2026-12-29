const express = require('express');
const router = express.Router();
const pool = require('../db');
const {
    MONTH_NAMES,
    PKT_CURRENT_DATE_SQL,
    pktDateStr,
    pktYearMonth,
    CLASS_SENIORITY_ORDER,
    getClassSeniorityRank,
    getClassFeePlan,
    getArrearsAndAdvanceSnapshot,
    determineFamilyLead,
    evaluateMembersTrusted,
    computeSlipTotalAndStatus,
    getActiveAcademicYear,
    buildAcademicMonthsMap,
    extractCalendarYearMonth,
    isFineHeadName,
    isTuitionHeadName,
    isTrustedExemptHead
} = require('../utils/feeBillingHelpers');

// Helper to attach class exam fee collections to slips and line items,
// and deduct the class-collected portion from the monthly fee voucher's exam head and total bill
async function attachClassExamCollections(slips, clientPool) {
    if (!slips || slips.length === 0) return slips;

    const slipIds = slips.map(s => s.slip_id).filter(Boolean);
    const familyIds = [...new Set(slips.filter(s => s.family_id).map(s => s.family_id))];
    const studentIds = [...new Set(slips.map(s => s.student_id).filter(Boolean))];

    if (slipIds.length === 0) return slips;

    try {
        const efcRes = await clientPool.query(`
            SELECT 
                efc.id,
                efc.fee_slip_id,
                efc.student_id,
                efc.amount,
                efc.month,
                efc.year,
                efc.academic_year_id,
                efc.collection_name,
                efc.collection_source,
                efc.collection_date,
                s.family_id,
                s.first_name,
                s.last_name,
                s.admission_no,
                c.class_name,
                COALESCE(u.full_name, u.username) AS collector_name
            FROM exam_fee_collections efc
            JOIN students s ON s.student_id = efc.student_id
            LEFT JOIN classes c ON c.class_id = s.class_id
            LEFT JOIN app_users u ON u.id = efc.collected_by
            WHERE efc.collection_source = 'Class'
              AND (
                  efc.fee_slip_id = ANY($1::int[])
                  OR (s.family_id IS NOT NULL AND s.family_id = ANY($2::varchar[]))
                  OR s.student_id = ANY($3::int[])
              )
        `, [slipIds, familyIds, studentIds]);

        const efcRows = efcRes.rows;

        for (const slip of slips) {
            const slipMonthsList = slip.months_list && Array.isArray(slip.months_list) && slip.months_list.length > 0
                ? slip.months_list
                : (slip.month ? [slip.month] : []);
            const slipYear = slip.year;
            const slipAcadId = slip.academic_year_id;

            const matchedEfc = efcRows.filter(efc => {
                if (efc.fee_slip_id && efc.fee_slip_id === slip.slip_id) return true;

                const targetMatch = slip.family_id
                    ? efc.family_id === slip.family_id
                    : efc.student_id === slip.student_id;

                if (!targetMatch) return false;

                const monthMatch = efc.month 
                    ? slipMonthsList.includes(efc.month) 
                    : true;

                const yearMatch = efc.year && slipYear
                    ? efc.year === slipYear
                    : (efc.academic_year_id && slipAcadId ? efc.academic_year_id === slipAcadId : true);

                return monthMatch && yearMatch;
            });

            // Deduplicate by efc.id
            const uniqueMap = new Map();
            matchedEfc.forEach(e => uniqueMap.set(e.id, e));
            const uniqueList = Array.from(uniqueMap.values());

            const totalClassCollected = uniqueList.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
            const studentDetails = uniqueList.map(e => ({
                student_id: e.student_id,
                name: `${e.first_name} ${e.last_name || ''}`.trim(),
                admission_no: e.admission_no,
                class_name: e.class_name,
                amount: parseFloat(e.amount) || 0,
                collector_name: e.collector_name,
                collection_date: e.collection_date
            }));

            slip.class_collected_amount = totalClassCollected;
            slip.class_collected_students = studentDetails;

            // Calculate unapplied deduction
            const alreadyDeducted = parseFloat(slip.class_exam_deducted || 0);
            const unapplied = Math.max(0, totalClassCollected - alreadyDeducted);

            // Deduct unapplied from total_amount and adjust status
            slip.original_total_amount = parseFloat(slip.total_amount || 0);
            if (unapplied > 0) {
                slip.total_amount = Math.max(0, parseFloat((slip.original_total_amount - unapplied).toFixed(2)));
                const sPaid = parseFloat(slip.paid_amount || 0);
                if (slip.is_trusted && slip.total_amount <= 0) {
                    slip.status = 'satteled';
                } else if (sPaid >= slip.total_amount && slip.total_amount > 0) {
                    slip.status = 'paid';
                }
            }

            // Also deduct unapplied from the Exam Fee line item
            let lineItems = slip.line_items;
            if (typeof lineItems === 'string') {
                try { lineItems = JSON.parse(lineItems); } catch { lineItems = []; }
            }
            if (Array.isArray(lineItems)) {
                lineItems.forEach(item => {
                    const hn = (item.head_name || '').toLowerCase();
                    const isExamHead = hn.includes('exam') || hn.includes('paper fund') || item.head_type === 'exam';
                    if (isExamHead) {
                        item.class_collected_amount = totalClassCollected;
                        item.class_collected_students = studentDetails;
                        item.original_amount = parseFloat(item.amount || 0);
                        if (unapplied > 0) {
                            item.amount = Math.max(0, parseFloat((item.original_amount - unapplied).toFixed(2)));
                        }
                    }
                });
                slip.line_items = lineItems;
            }
        }
    } catch (err) {
        console.error("Error in attachClassExamCollections:", err.message);
    }

    return slips;
}

// POST /fee-slips/generate
router.post('/generate', async (req, res) => {
    const client = await pool.connect();
    try {
        const { class_id, year, due_date, issue_date, extra_heads, plan_id, academic_year_id, mode } = req.body;
        const isMissingOnlyMode = mode === 'missing_only';
        // Accept either months[] array (new) or single month (backward compat)
        const rawMonths = req.body.months || (req.body.month ? [req.body.month] : null);
        if (!class_id || !rawMonths || rawMonths.length === 0 || !year)
            return res.status(400).json({ error: 'class_id, months (array), and year are required' });

        const activeYear = await getActiveAcademicYear(client);
        const targetYearId = academic_year_id ? parseInt(academic_year_id, 10) : (activeYear ? activeYear.id : null);
        let actualYear = parseInt(year, 10);

        if (targetYearId) {
            const yearCheck = await client.query(
                `SELECT id, year_name, is_active, status, start_date, end_date,
                        start_date::text AS start_date_str, end_date::text AS end_date_str
                 FROM academic_years WHERE id = $1`,
                [targetYearId]
            );
            if (yearCheck.rows.length > 0) {
                const yRow = yearCheck.rows[0];
                if (yRow.is_active === false) {
                    return res.status(403).json({
                        error: `Fiscal/Academic Year (${yRow.year_name}) is closed. New fee slips cannot be generated for closed sessions.`
                    });
                }
                if ((yRow.start_date_str || yRow.start_date) && (yRow.end_date_str || yRow.end_date)) {
                    const startYM = extractCalendarYearMonth(yRow.start_date, yRow.start_date_str);
                    const endYM = extractCalendarYearMonth(yRow.end_date, yRow.end_date_str);
                    const validMonthMap = new Map(); // monthNumber -> calendarYear
                    let cY = startYM.year;
                    let cM = startYM.month;
                    const eY = endYM.year;
                    const eM = endYM.month;

                    let iter = 0;
                    while ((cY < eY || (cY === eY && cM <= eM)) && iter < 24) {
                        validMonthMap.set(cM, cY);
                        cM++;
                        if (cM > 12) {
                            cM = 1;
                            cY++;
                        }
                        iter++;
                    }

                    const invalidMonths = rawMonths.map(Number).filter(m => !validMonthMap.has(m));
                    if (invalidMonths.length > 0) {
                        const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                        const invalidNames = invalidMonths.map(m => MONTH_NAMES[m - 1]).join(', ');
                        return res.status(400).json({
                            error: `Selected month(s) (${invalidNames}) fall outside the active academic year duration (${MONTH_NAMES[startYM.month - 1]} ${startYM.year} – ${MONTH_NAMES[endYM.month - 1]} ${endYM.year}). Fee slips can only be generated for months within this academic session.`
                        });
                    }

                    if (validMonthMap.has(Number(rawMonths[0]))) {
                        actualYear = validMonthMap.get(Number(rawMonths[0]));
                    }
                }
            }
        }

        const monthsArray = rawMonths.map(Number).sort((a, b) => a - b); // sorted ascending

        // SECURITY CHECK: Only block if slips already exist for this class
        // unless caller explicitly requests missing_only mode (e.g. mid-month reactivation before batch run).
        if (!isMissingOnlyMode) {
            const checkQuery = `
                SELECT DISTINCT month, months_list
                FROM monthly_fee_slips mfs
                WHERE (year = $2 OR (academic_year_id = $4 AND $4 IS NOT NULL))
                  AND (
                     month = ANY($3::int[]) 
                     OR 
                     $3::int[] && months_list
                  )
                  AND mfs.class_id = $1
            `;
            const checkRes = await client.query(checkQuery, [class_id, actualYear, monthsArray, targetYearId]);
            if (checkRes.rows.length > 0) {
                await client.query('ROLLBACK');
                let conflictingSet = new Set();
                for (const r of checkRes.rows) {
                    if (r.months_list && r.months_list.length > 0) {
                        r.months_list.forEach(m => conflictingSet.add(m));
                    } else {
                        conflictingSet.add(r.month);
                    }
                }
                const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                const conflictingMonths = [...conflictingSet]
                    .filter(m => monthsArray.includes(m))
                    .sort((a, b) => a - b)
                    .map(m => MONTH_NAMES[m - 1] || m)
                    .join(', ');
                return res.status(400).json({ error: `Cannot generate. The following month(s) are already generated for this class: ${conflictingMonths}. Please select only ungenerated months or undo the existing ones first.` });
            }
        }

        const firstMonth = monthsArray[0];
        const lastMonth = monthsArray[monthsArray.length - 1];
        const monthsCount = monthsArray.length;

        // Build a human-readable label like "Feb 2026" or "Feb – Mar 2026"
        const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const monthLabel = monthsCount === 1
            ? `${MONTH_NAMES[firstMonth - 1]} ${actualYear}`
            : `${MONTH_NAMES[firstMonth - 1]} – ${MONTH_NAMES[lastMonth - 1]} ${actualYear}`;

        // For backward compat let month = firstMonth when needed
        const month = firstMonth;

        // Allow explicit plan specification via UI, else fallback to topmost plan
        const explicitPlanId = req.body.plan_id || null;

        await client.query('BEGIN');

        let planResult;
        if (explicitPlanId) {
            planResult = await client.query(
                `SELECT fp.plan_id
                 FROM fee_plans fp
                 WHERE fp.plan_id = $1 AND fp.is_active = TRUE`,
                [explicitPlanId]
            );
        } else {
            planResult = await client.query(
                `SELECT fp.plan_id
                 FROM fee_plans fp
                 LEFT JOIN fee_plan_classes fpc ON fpc.plan_id = fp.plan_id
                 WHERE (fp.class_id = $1 OR fpc.class_id = $1 OR fp.applies_to_all = TRUE)
                   AND fp.is_active = TRUE
                 ORDER BY fp.academic_year DESC, fp.plan_name ASC
                 LIMIT 1`,
                [class_id]
            );
        }
        if (planResult.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'No active fee plan found for this class.' });
        }
        const planId = planResult.rows[0].plan_id;
        const planHeads = await client.query(
            `SELECT fph.amount, fph.fine_after_day, fh.head_id, fh.head_name, fh.head_type, COALESCE(fh.track_arrears, TRUE) AS track_arrears 
             FROM fee_plan_heads fph
             JOIN fee_heads fh ON fph.head_id = fh.head_id WHERE fph.plan_id = $1`, [planId]
        );

        // Get all active students in this class WITH their family_fee and total family size (across ALL classes)
        const studentsResult = await client.query(
            `SELECT s.student_id, s.family_id, s.first_name, s.last_name,
                    s.admission_no, COALESCE(NULLIF(s.monthly_fee, 0), f.family_fee, 0) AS personal_monthly_fee,
                    s.category,
                    COALESCE(f.family_fee, 0) AS family_fee,
                    (SELECT COUNT(*) FROM students s2
                     WHERE s2.family_id = s.family_id AND s2.status = 'Active') AS total_family_size,
                    c.class_id AS sort_class_id
             FROM students s
             LEFT JOIN families f ON f.family_id = s.family_id
             LEFT JOIN classes c ON c.class_id = s.class_id
             WHERE s.class_id = $1 AND s.status = 'Active'
             ORDER BY s.family_id NULLS LAST, c.class_id DESC NULLS LAST, s.first_name`, [class_id]
        );
        if (studentsResult.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'No active students found in this class' });
        }

        // ─── Group students by family_id to identify multi-member families ───
        const familyGroups = {}; // family_id → [students]
        const soloStudents = [];
        for (const student of studentsResult.rows) {
            const familySize = parseInt(student.total_family_size) || 1;
            const hasFamilyFee = parseFloat(student.family_fee || 0) > 0;
            // If family has configured family_fee or multiple active members, keep as family slip
            if (!student.family_id || (familySize <= 1 && !hasFamilyFee)) {
                soloStudents.push(student);
            } else {
                if (!familyGroups[student.family_id]) familyGroups[student.family_id] = [];
                familyGroups[student.family_id].push(student);
            }
        }

        let generatedCount = 0, skippedCount = 0;

        // ─── Find Previous Balance plan head (if any) ─────────────────────────
        const pbPlanHead = planHeads.rows.find(h => h.head_type === 'prev_balance');

        // ─── Preload Head-Wise Arrears per family / student ───────────────────
        const allFamilyIds = [
            ...Object.keys(familyGroups),
            ...soloStudents.filter(s => s.family_id).map(s => s.family_id)
        ].filter(Boolean);
        const uniqueFamilyIds = [...new Set(allFamilyIds)];

        let familyPBMap = {}; // family_id → total pure tuition arrears + OPB (from latest prior consolidated state)
        let familyCumulativeMap = {}; // family_id → [ { head_id, head_name, pending_amount } ]
        let familyAdvanceMap = {}; // family_id → advance balance from families table

        if (uniqueFamilyIds.length > 0) {
            // 1. For each family, find their LATEST previous slip in this academic session before this billing month/year
            // The latest slip already represents the consolidated state up to that point (prevents compounding/snowballing).
            const latestSlipsRes = await client.query(
                `SELECT DISTINCT ON (mfs.family_id)
                    mfs.slip_id,
                    mfs.family_id,
                    mfs.year,
                    mfs.month,
                    mfs.total_amount,
                    mfs.paid_amount,
                    mfs.status
                 FROM monthly_fee_slips mfs
                 WHERE mfs.family_id = ANY($1::varchar[])
                   AND (mfs.year < $2 OR (mfs.year = $2 AND mfs.month < $3))
                   AND (mfs.academic_year_id = $4 OR $4 IS NULL)
                 ORDER BY mfs.family_id, mfs.year DESC, mfs.month DESC, mfs.slip_id DESC`,
                [uniqueFamilyIds, actualYear, month, targetYearId]
            );

            const latestSlipByFamily = {};
            const latestSlipIds = [];
            for (const s of latestSlipsRes.rows) {
                latestSlipByFamily[s.family_id] = s;
                latestSlipIds.push(s.slip_id);
            }

            // 2. Find tracked extra heads on the latest slips that are still pending
            let trackedHeadsBySlip = {};
            if (latestSlipIds.length > 0) {
                const cumRes = await client.query(
                    `SELECT sli.slip_id, mfs.family_id, sli.head_id, sli.head_name,
                            GREATEST(0, sli.amount - COALESCE(sli.paid_amount, 0)) AS pending_amount
                     FROM slip_line_items sli
                     JOIN monthly_fee_slips mfs ON sli.slip_id = mfs.slip_id
                     JOIN fee_heads fh ON sli.head_id = fh.head_id
                     WHERE sli.slip_id = ANY($1::int[])
                       AND fh.track_arrears = TRUE
                       AND (sli.amount - COALESCE(sli.paid_amount, 0)) > 0`,
                    [latestSlipIds]
                );
                for (const r of cumRes.rows) {
                    if (!trackedHeadsBySlip[r.slip_id]) trackedHeadsBySlip[r.slip_id] = [];
                    trackedHeadsBySlip[r.slip_id].push({
                        head_id: r.head_id,
                        head_name: r.head_name,
                        pending_amount: parseFloat(r.pending_amount) || 0
                    });
                }
            }

            // 3. OPB from families table for families with no prior slips in this session
            const opbRes = await client.query(
                `SELECT family_id, (opening_balance - COALESCE(opening_balance_paid, 0)) AS opb_remaining
                 FROM families WHERE family_id = ANY($1::varchar[]) AND (opening_balance - COALESCE(opening_balance_paid, 0)) > 0`,
                [uniqueFamilyIds]
            );
            const opbMap = {};
            for (const r of opbRes.rows) {
                opbMap[r.family_id] = parseFloat(r.opb_remaining) || 0;
            }

            for (const fid of uniqueFamilyIds) {
                const latestSlip = latestSlipByFamily[fid];
                if (latestSlip) {
                    // Family already has a previous slip in this session.
                    // Its unpaid balance already embodies all prior months and OPB (strictly non-compounding).
                    const latestUnpaid = Math.max(0, parseFloat(latestSlip.total_amount) - parseFloat(latestSlip.paid_amount));
                    
                    const trackedHeads = trackedHeadsBySlip[latestSlip.slip_id] || [];
                    const trackedSum = trackedHeads.reduce((sum, h) => sum + h.pending_amount, 0);

                    if (trackedHeads.length > 0) {
                        familyCumulativeMap[fid] = trackedHeads;
                    }

                    // Pure Previous Balance is the remaining unpaid balance minus the tracked extra heads
                    familyPBMap[fid] = Math.max(0, parseFloat((latestUnpaid - trackedSum).toFixed(2)));
                } else {
                    // Month 1 (No prior slips in this session): Use remaining OPB from families table
                    familyPBMap[fid] = opbMap[fid] || 0;
                    familyCumulativeMap[fid] = [];
                }
            }

            // 4. Advance Balance from families table
            const advRes = await client.query(
                `SELECT family_id, COALESCE(advance_balance, 0) AS advance_balance
                 FROM families WHERE family_id = ANY($1::varchar[]) AND COALESCE(advance_balance, 0) > 0`,
                [uniqueFamilyIds]
            );
            for (const r of advRes.rows) {
                familyAdvanceMap[r.family_id] = parseFloat(r.advance_balance) || 0;
            }
        }

        // Advance Balance for solo students
        const soloStudentIds = soloStudents.map(s => s.student_id).filter(Boolean);
        let soloStudentAdvanceMap = {};
        if (soloStudentIds.length > 0) {
            const stuAdvRes = await client.query(
                `SELECT student_id, COALESCE(advance_balance, 0) AS advance_balance
                 FROM students WHERE student_id = ANY($1::int[]) AND COALESCE(advance_balance, 0) > 0`,
                [soloStudentIds]
            );
            for (const r of stuAdvRes.rows) {
                soloStudentAdvanceMap[r.student_id] = parseFloat(r.advance_balance) || 0;
            }
        }

        // Preload all member IDs for target families so cross-class sibling adjustments match reliably
        const familyAllMemberIdsMap = {};
        if (uniqueFamilyIds.length > 0) {
            const fmIdsRes = await client.query(
                `SELECT family_id, student_id FROM students WHERE family_id = ANY($1::varchar[])`,
                [uniqueFamilyIds]
            );
            for (const row of fmIdsRes.rows) {
                if (!familyAllMemberIdsMap[row.family_id]) familyAllMemberIdsMap[row.family_id] = [];
                familyAllMemberIdsMap[row.family_id].push(row.student_id);
            }
        }

        // Preload queued mid-month reactivation/supplementary adjustments to auto-inject into next slip
        const allTargetStudentIds = [
            ...new Set([
                ...studentsResult.rows.map(s => s.student_id).filter(Boolean),
                ...Object.values(familyAllMemberIdsMap).flat()
            ])
        ];
        let pendingAdjustments = [];
        if (uniqueFamilyIds.length > 0 || allTargetStudentIds.length > 0) {
            const adjRes = await client.query(
                `SELECT *
                 FROM pending_family_adjustments
                 WHERE status = 'pending'
                   AND (
                       (family_id IS NOT NULL AND family_id = ANY($1::varchar[]))
                       OR student_id = ANY($2::int[])
                   )
                   AND (academic_year_id IS NULL OR $3::int IS NULL OR academic_year_id = $3)
                   AND (target_month IS NULL OR target_month = ANY($4::int[]))
                   AND (target_year IS NULL OR target_year = $5)
                 ORDER BY adjustment_id ASC
                 FOR UPDATE`,
                [uniqueFamilyIds, allTargetStudentIds, targetYearId, monthsArray, actualYear]
            );
            pendingAdjustments = adjRes.rows;
        }
        const consumedAdjIds = new Set();
        const consumeMatchingAdjustments = (fid, stuIds) => {
            const idSet = new Set(
                (Array.isArray(stuIds) ? stuIds : [stuIds])
                    .map(v => parseInt(v, 10))
                    .filter(n => !isNaN(n))
            );
            const matched = [];
            for (const adj of pendingAdjustments) {
                if (consumedAdjIds.has(adj.adjustment_id)) continue;
                const adjStuId = adj.student_id ? parseInt(adj.student_id, 10) : null;
                const matchFam = Boolean(fid && adj.family_id && adj.family_id === fid);
                const matchStu = Boolean(adjStuId && idSet.has(adjStuId));
                if (matchFam || matchStu) {
                    consumedAdjIds.add(adj.adjustment_id);
                    matched.push(adj);
                }
            }
            return matched;
        };

        // Preload pending unbilled Admission Annual Fee entries (one-time per admission until billed onto a slip)
        const annHeadRes = await client.query(
            `SELECT head_id, head_name FROM fee_heads WHERE LOWER(head_name) LIKE '%annual%' AND is_active = TRUE ORDER BY head_id ASC LIMIT 1`
        );
        const annualHead = annHeadRes.rows[0] || { head_id: null, head_name: 'Annual Fund' };
        let pendingAnnualLedgers = [];
        if (uniqueFamilyIds.length > 0 || allTargetStudentIds.length > 0) {
            const annRes = await client.query(
                `SELECT afl.ledger_id, afl.student_id, s.family_id,
                        TRIM(CONCAT(s.first_name, ' ', COALESCE(s.last_name, ''))) AS student_name,
                        GREATEST(0, COALESCE(afl.annual_total, 0) - COALESCE(afl.annual_paid, 0) - COALESCE(afl.annual_discount, 0)) AS annual_remaining
                 FROM admission_fee_ledger afl
                 JOIN students s ON s.student_id = afl.student_id
                 WHERE afl.annual_billed_slip_id IS NULL
                   AND COALESCE(afl.annual_status, 'paid') IN ('unpaid', 'partial')
                   AND GREATEST(0, COALESCE(afl.annual_total, 0) - COALESCE(afl.annual_paid, 0) - COALESCE(afl.annual_discount, 0)) > 0
                   AND LOWER(COALESCE(s.status, 'Active')) = 'active'
                   AND (
                       (s.family_id IS NOT NULL AND s.family_id = ANY($1::varchar[]))
                       OR s.student_id = ANY($2::int[])
                   )
                   AND (afl.academic_year_id IS NULL OR $3::int IS NULL OR afl.academic_year_id = $3)
                 ORDER BY afl.ledger_id ASC
                 FOR UPDATE OF afl`,
                [uniqueFamilyIds, allTargetStudentIds, targetYearId]
            );
            pendingAnnualLedgers = annRes.rows;
        }
        const consumedAnnualIds = new Set();
        const consumeMatchingAnnualFees = (fid, stuIds) => {
            const idSet = new Set(
                (Array.isArray(stuIds) ? stuIds : [stuIds])
                    .map(v => parseInt(v, 10))
                    .filter(n => !isNaN(n))
            );
            const matched = [];
            for (const row of pendingAnnualLedgers) {
                if (consumedAnnualIds.has(row.ledger_id)) continue;
                const matchFam = Boolean(fid && row.family_id && row.family_id === fid);
                const matchStu = Boolean(row.student_id && idSet.has(parseInt(row.student_id, 10)));
                if (matchFam || matchStu) {
                    consumedAnnualIds.add(row.ledger_id);
                    matched.push(row);
                }
            }
            return matched;
        };

        // ─── Helper: build line items from plan heads (skips prev_balance handled separately) ─
        const buildLineItems = (personalFee = 0, multiplier = 1, isTrusted = false) => {
            const slipDueDateStr = due_date ? pktDateStr(due_date) : null;
            const todayStr = pktDateStr();

            return planHeads.rows
                .filter(head => {
                    if (head.head_type === 'prev_balance') return false; // Previous Balance added separately

                    // Late fine should NOT be pre-billed on fresh vouchers before due_date / fine_after_day
                    const isFine = (head.fine_after_day && parseInt(head.fine_after_day, 10) > 0) || isFineHeadName(head.head_name);
                    if (isFine) {
                        let fineCutoffStr = slipDueDateStr;
                        if (head.fine_after_day && parseInt(head.fine_after_day) > 0) {
                            const d = parseInt(head.fine_after_day, 10);
                            fineCutoffStr = `${actualYear}-${String(parseInt(month, 10)).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                        }
                        // If generating before or on the fine cutoff day (PKT), do NOT pre-bill late fine upfront on fresh voucher
                        if (fineCutoffStr && todayStr <= fineCutoffStr) {
                            return false;
                        }
                    }
                    return true;
                })
                .map(head => {
                    const isTuition = head.head_name.toLowerCase().includes('tuition');
                    let unitAmount = (isTuition && personalFee > 0) ? personalFee : parseFloat(head.amount);
                    if (!isTuition && multiplier > 1) {
                        unitAmount = unitAmount * multiplier;
                    }
                    const finalAmount = unitAmount * monthsCount;
                    const headName = monthsCount > 1 && isTuition
                        ? `${head.head_name} (${monthLabel})`
                        : head.head_name;
                    return {
                        head_id: head.head_id,
                        head_name: headName,
                        amount: finalAmount,
                        is_carried_forward: false,
                        note: (isTuition && isTrusted) ? 'Trusted Category - Free Tuition' : undefined
                    };
                });
        };

        const insertSlip = async (student, totalAmount, lineItems, isFamilySlip, isTrusted = false, advanceAdjusted = 0) => {
            const hasMulti = monthsArray.length > 1;
            const actualClassId = student.sort_class_id || student.class_id || class_id;
            const initialStatus = totalAmount <= 0
                ? (isTrusted ? 'satteled' : 'paid')
                : (advanceAdjusted > 0 ? 'partial' : 'unpaid');
            const slip = await client.query(
                `INSERT INTO monthly_fee_slips
                    (student_id, family_id, class_id, month, year, due_date, issue_date, total_amount, paid_amount, status, is_family_slip, has_multi_months, months_list, academic_year_id, advance_adjusted)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, $11, $12, $13, $14) RETURNING slip_id`,
                [student.student_id, student.family_id, actualClassId,
                    month, actualYear, due_date || null, issue_date || null, totalAmount, initialStatus, isFamilySlip, hasMulti, monthsArray, targetYearId, advanceAdjusted]
            );
            const slipId = slip.rows[0].slip_id;
            for (const item of lineItems)
                await client.query(
                    `INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, is_carried_forward, arrears_head_id, note)
                     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                    [slipId, item.head_id || null, item.head_name, item.amount, !!item.is_carried_forward, item.arrears_head_id || null, item.note || null]
                );
            if (extra_heads && extra_heads.length > 0)
                for (const extra of extra_heads)
                    if (extra.amount && parseFloat(extra.amount) > 0)
                        await client.query(
                            `INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, is_carried_forward, arrears_head_id, note)
                             VALUES ($1, $2, $3, $4, FALSE, NULL, $5)`,
                            [slipId, extra.head_id || null, extra.head_name, extra.amount, extra.note || null]
                        );
            return slipId;
        };

        // ─── FAMILY SLIPS: One slip per family (using family_fee) ─────────────
        for (const [fid, members] of Object.entries(familyGroups)) {
            const existing = await client.query(
                `SELECT slip_id FROM monthly_fee_slips
                 WHERE family_id = $1 AND (year = $2 OR (academic_year_id = $4 AND $4 IS NOT NULL))
                   AND (month = ANY($3::int[]) OR $3::int[] && months_list)`,
                [fid, actualYear, monthsArray, targetYearId]
            );
            if (existing.rows.length > 0) { skippedCount++; continue; }

            const famPrimaryRes = await client.query(
                `SELECT s.*, COALESCE(f.family_fee, 0) AS family_fee,
                        (SELECT COUNT(*) FROM students s2 WHERE s2.family_id = s.family_id AND s2.status = 'Active') AS total_family_size,
                        NOT EXISTS (
                            SELECT 1 FROM students s3
                            WHERE s3.family_id = s.family_id
                              AND LOWER(COALESCE(s3.status, 'Active')) = 'active'
                              AND LOWER(TRIM(COALESCE(s3.category, 'Normal'))) NOT IN ('trusted', 'trusted category')
                        ) AS is_all_trusted,
                        c.class_id AS sort_class_id
                 FROM students s
                 LEFT JOIN families f ON f.family_id = s.family_id
                 LEFT JOIN classes c ON c.class_id = s.class_id
                 WHERE s.family_id = $1 AND s.status = 'Active'
                 ORDER BY ${CLASS_SENIORITY_ORDER} LIMIT 1`,
                [fid]
            );
            if (famPrimaryRes.rows.length === 0) {
                // No active students remain in this family - skip generating slip
                skippedCount++;
                continue;
            }
            const primary = famPrimaryRes.rows[0];
            
            // Check ALL active family members across every class (mixed Trusted + Normal families must NOT be tuition-free)
            const isFamTrusted = Boolean(primary.is_all_trusted);

            const familyFee = parseFloat(primary.family_fee) || 0;
            const familySize = parseInt(primary.total_family_size) || 1;

            const lineItems = buildLineItems(familyFee, familySize, isFamTrusted);

            lineItems.forEach(h => {
                if (h.head_name.toLowerCase().includes('tuition')) {
                    h.head_name = monthsCount > 1 ? `Family Monthly Fee (${monthLabel})` : 'Family Monthly Fee';
                }
            });

            if (!lineItems.some(h => h.head_name.includes('Family Monthly Fee')) && familyFee > 0) {
                lineItems.unshift({ head_id: null, head_name: monthsCount > 1 ? `Family Monthly Fee (${monthLabel})` : 'Family Monthly Fee', amount: familyFee * monthsCount, is_carried_forward: false, note: isFamTrusted ? 'Trusted Category - Free Tuition' : undefined });
            }

            // ── 1. Add Pure Previous Balance (Tuition Arrears + OPB) ───────────
            // Trusted families do NOT accumulate pure tuition arrears
            const famPB = (!isFamTrusted && pbPlanHead && fid && familyPBMap[fid]) ? familyPBMap[fid] : 0;
            if (famPB > 0) {
                lineItems.push({ head_id: pbPlanHead.head_id, head_name: 'Previous Balance', amount: famPB, is_carried_forward: false });
            }

            // ── 2. Add / Stack Cumulative Tracked Heads (Annual Fee, Exam Fee...) ─
            const cumHeads = familyCumulativeMap[fid] || [];
            for (const ch of cumHeads) {
                const existingPlanHead = lineItems.find(li => li.head_id && li.head_id === ch.head_id && !li.is_carried_forward);
                if (existingPlanHead) {
                    existingPlanHead.amount += ch.pending_amount;
                    existingPlanHead.note = (existingPlanHead.note ? existingPlanHead.note + '; ' : '') + `Includes PKR ${ch.pending_amount} past arrears`;
                } else {
                    lineItems.push({
                        head_id: ch.head_id,
                        head_name: ch.head_name,
                        amount: ch.pending_amount,
                        is_carried_forward: true,
                        arrears_head_id: ch.head_id,
                        note: 'Carried forward arrears'
                    });
                }
            }

            // ── 2b. Add queued deferred reactivation adjustments (if any) ─────
            const famMatchedAdjs = consumeMatchingAdjustments(fid, familyAllMemberIdsMap[fid] || members.map(m => m.student_id));
            for (const adj of famMatchedAdjs) {
                lineItems.push({
                    head_id: adj.head_id || null,
                    head_name: adj.head_name,
                    amount: parseFloat(adj.amount) || 0,
                    is_carried_forward: Boolean(adj.is_carried_forward),
                    note: adj.reason || (adj.is_carried_forward ? 'Deferred mid-month adjustment' : null)
                });
            }

            // ── 2c. Add pending unbilled Annual Fee from New Admission(s) ────
            const famMatchedAnnuals = consumeMatchingAnnualFees(fid, familyAllMemberIdsMap[fid] || members.map(m => m.student_id));
            for (const ann of famMatchedAnnuals) {
                lineItems.push({
                    head_id: annualHead.head_id || null,
                    head_name: annualHead.head_name,
                    amount: parseFloat(ann.annual_remaining) || 0,
                    is_carried_forward: false,
                    note: `Annual Fee from Admission — ${ann.student_name}`
                });
            }

            // For Trusted families, tuition is 100% exempt from payable total_amount
            let totalAmount = isFamTrusted
                ? lineItems.filter(h => !isTrustedExemptHead(h.head_name)).reduce((s, h) => s + h.amount, 0)
                : lineItems.reduce((s, h) => s + h.amount, 0);

            if (extra_heads && extra_heads.length > 0)
                totalAmount += extra_heads.filter(h => h.amount && parseFloat(h.amount) > 0)
                    .reduce((s, h) => s + parseFloat(h.amount), 0);

            // ── 3. Apply Advance Fee Credit (if family has advance_balance) ───
            let advanceAdjusted = 0;
            const famAdvance = familyAdvanceMap[fid] || 0;
            if (famAdvance > 0 && totalAmount > 0) {
                advanceAdjusted = parseFloat(Math.min(famAdvance, totalAmount).toFixed(2));
                lineItems.push({
                    head_id: null,
                    head_name: 'Advance Fee Adjusted',
                    amount: -advanceAdjusted,
                    is_carried_forward: false,
                    // note: 'Adjusted from previous advance deposit (پیشگی فیس کٹوتی)'
                });
                totalAmount = parseFloat((totalAmount - advanceAdjusted).toFixed(2));

                await client.query(
                    `UPDATE families SET advance_balance = GREATEST(0, advance_balance - $1) WHERE family_id = $2`,
                    [advanceAdjusted, fid]
                );
                familyAdvanceMap[fid] -= advanceAdjusted;
            }

            const famSlipId = await insertSlip(primary, totalAmount, lineItems, true, isFamTrusted, advanceAdjusted);
            if (famMatchedAdjs.length > 0) {
                await client.query(
                    `UPDATE pending_family_adjustments
                     SET status = 'applied', applied_slip_id = $1, applied_at = NOW()
                     WHERE adjustment_id = ANY($2::int[])`,
                    [famSlipId, famMatchedAdjs.map(a => a.adjustment_id)]
                );
            }
            if (famMatchedAnnuals.length > 0) {
                await client.query(
                    `UPDATE admission_fee_ledger
                     SET annual_billed_slip_id = $1
                     WHERE ledger_id = ANY($2::int[])`,
                    [famSlipId, famMatchedAnnuals.map(a => a.ledger_id)]
                );
            }
            generatedCount++;
        }

        // ─── INDIVIDUAL SLIPS: Solo students ──
        for (const student of soloStudents) {
            const existing = await client.query(
                `SELECT slip_id FROM monthly_fee_slips 
                 WHERE (student_id = $1 OR ($5::varchar IS NOT NULL AND family_id = $5))
                   AND (year=$2 OR (academic_year_id=$4 AND $4 IS NOT NULL))
                   AND (month = ANY($3::int[]) OR $3::int[] && months_list)`,
                [student.student_id, actualYear, monthsArray, targetYearId, student.family_id || null]
            );
            if (existing.rows.length > 0) { skippedCount++; continue; }

            const isSoloTrusted = evaluateMembersTrusted([], student.category);
            const personalFee = parseFloat(student.personal_monthly_fee) || parseFloat(student.family_fee) || 0;
            const lineItems = buildLineItems(personalFee, 1, isSoloTrusted);

            // ── 1. Add Pure Previous Balance (Tuition Arrears + OPB) ───────────
            // Trusted students do NOT accumulate pure tuition arrears
            const indivPB = (!isSoloTrusted && pbPlanHead && student.family_id && familyPBMap[student.family_id])
                ? familyPBMap[student.family_id] : 0;
            if (indivPB > 0) {
                lineItems.push({ head_id: pbPlanHead.head_id, head_name: 'Previous Balance', amount: indivPB, is_carried_forward: false });
            }

            // ── 2. Add / Stack Cumulative Tracked Heads (Annual Fee, Exam Fee...) ─
            const cumHeads = (student.family_id && familyCumulativeMap[student.family_id]) ? familyCumulativeMap[student.family_id] : [];
            for (const ch of cumHeads) {
                const existingPlanHead = lineItems.find(li => li.head_id && li.head_id === ch.head_id && !li.is_carried_forward);
                if (existingPlanHead) {
                    existingPlanHead.amount += ch.pending_amount;
                    existingPlanHead.note = (existingPlanHead.note ? existingPlanHead.note + '; ' : '') + `Includes PKR ${ch.pending_amount} past arrears`;
                } else {
                    lineItems.push({
                        head_id: ch.head_id,
                        head_name: ch.head_name,
                        amount: ch.pending_amount,
                        is_carried_forward: true,
                        arrears_head_id: ch.head_id,
                        note: 'Carried forward arrears'
                    });
                }
            }

            // ── 2b. Add queued deferred reactivation adjustments (if any) ─────
            const soloMatchedAdjs = consumeMatchingAdjustments(student.family_id || null, student.student_id);
            for (const adj of soloMatchedAdjs) {
                lineItems.push({
                    head_id: adj.head_id || null,
                    head_name: adj.head_name,
                    amount: parseFloat(adj.amount) || 0,
                    is_carried_forward: Boolean(adj.is_carried_forward),
                    note: adj.reason || (adj.is_carried_forward ? 'Deferred mid-month adjustment' : null)
                });
            }

            // ── 2c. Add pending unbilled Annual Fee from New Admission ──────
            const soloMatchedAnnuals = consumeMatchingAnnualFees(student.family_id || null, student.student_id);
            for (const ann of soloMatchedAnnuals) {
                lineItems.push({
                    head_id: annualHead.head_id || null,
                    head_name: annualHead.head_name,
                    amount: parseFloat(ann.annual_remaining) || 0,
                    is_carried_forward: false,
                    note: `Annual Fee from Admission — ${ann.student_name}`
                });
            }

            // For Trusted students, tuition is 100% exempt from payable total_amount
            let totalAmount = isSoloTrusted
                ? lineItems.filter(h => !isTrustedExemptHead(h.head_name)).reduce((s, h) => s + h.amount, 0)
                : lineItems.reduce((s, h) => s + h.amount, 0);

            if (extra_heads && extra_heads.length > 0)
                totalAmount += extra_heads.filter(h => h.amount && parseFloat(h.amount) > 0)
                    .reduce((s, h) => s + parseFloat(h.amount), 0);

            // ── 3. Apply Advance Fee Credit ──────────────────────────────────
            let advanceAdjusted = 0;
            const stuAdvance = (student.family_id && familyAdvanceMap[student.family_id])
                ? familyAdvanceMap[student.family_id]
                : (soloStudentAdvanceMap[student.student_id] || 0);

            if (stuAdvance > 0 && totalAmount > 0) {
                advanceAdjusted = parseFloat(Math.min(stuAdvance, totalAmount).toFixed(2));
                lineItems.push({
                    head_id: null,
                    head_name: 'Advance Fee Adjusted',
                    amount: -advanceAdjusted,
                    is_carried_forward: false,
                    // note: 'Adjusted from previous advance deposit (پیشگی فیس کٹوتی)'
                });
                totalAmount = parseFloat((totalAmount - advanceAdjusted).toFixed(2));

                if (student.family_id && (familyAdvanceMap[student.family_id] || 0) > 0) {
                    await client.query(
                        `UPDATE families SET advance_balance = GREATEST(0, advance_balance - $1) WHERE family_id = $2`,
                        [advanceAdjusted, student.family_id]
                    );
                    familyAdvanceMap[student.family_id] -= advanceAdjusted;
                } else {
                    await client.query(
                        `UPDATE students SET advance_balance = GREATEST(0, advance_balance - $1) WHERE student_id = $2`,
                        [advanceAdjusted, student.student_id]
                    );
                    soloStudentAdvanceMap[student.student_id] -= advanceAdjusted;
                }
            }

            const soloSlipId = await insertSlip(student, totalAmount, lineItems, false, isSoloTrusted, advanceAdjusted);
            if (soloMatchedAdjs.length > 0) {
                await client.query(
                    `UPDATE pending_family_adjustments
                     SET status = 'applied', applied_slip_id = $1, applied_at = NOW()
                     WHERE adjustment_id = ANY($2::int[])`,
                    [soloSlipId, soloMatchedAdjs.map(a => a.adjustment_id)]
                );
            }
            if (soloMatchedAnnuals.length > 0) {
                await client.query(
                    `UPDATE admission_fee_ledger
                     SET annual_billed_slip_id = $1
                     WHERE ledger_id = ANY($2::int[])`,
                    [soloSlipId, soloMatchedAnnuals.map(a => a.ledger_id)]
                );
            }
            generatedCount++;
        }

        const coveredByFamilySlips = Object.values(familyGroups).reduce((s, m) => s + m.length, 0);
        const coveredByIndividual = soloStudents.length;

        await client.query('COMMIT');

        if (generatedCount > 0) {
            try {
                const { notifyPermission } = require('../utils/notify');
                await notifyPermission('fees.generate', {
                    type: 'fee_generation',
                    title: `Monthly Fee Slips Generated 🧾`,
                    message: `${generatedCount} fee slips generated for Year ${actualYear} (Months: ${monthsArray.join(', ')}). Total students covered: ${coveredByFamilySlips + coveredByIndividual}.`,
                    link: '/fees/generate',
                    clientOrPool: pool
                });
            } catch (notifErr) {
                console.error("Fee generation notification error:", notifErr.message);
            }
        }

        res.json({
            message: `Generated ${generatedCount} fee slips (${skippedCount} already existed/skipped)`,
            generated: generatedCount,
            skipped: skippedCount,
            total_students: studentsResult.rows.length,
            total_covered: coveredByFamilySlips + coveredByIndividual,
            family_slips: Object.keys(familyGroups).length,
            family_covered_students: coveredByFamilySlips,
            individual_slips: soloStudents.length
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

// GET /fee-slips/available-months
router.get('/available-months', async (req, res) => {
    try {
        const { year, class_id, academic_year_id } = req.query;
        const activeYear = await getActiveAcademicYear(pool);
        let query = `SELECT COALESCE(months_list, ARRAY[month]) AS months_array, year, MAX(generated_at) AS last_generated
                     FROM monthly_fee_slips WHERE 1=1`;
        let params = [];
        if (year) {
            params.push(year);
            query += ` AND year = $${params.length}`;
        }
        if (class_id) {
            params.push(class_id);
            query += ` AND class_id = $${params.length}`;
        }
        if (academic_year_id && academic_year_id !== 'all') {
            params.push(academic_year_id);
            query += ` AND academic_year_id = $${params.length}`;
        } else if (!academic_year_id && !year && activeYear) {
            params.push(activeYear.id);
            query += ` AND (academic_year_id = $${params.length} OR academic_year_id IS NULL)`;
        }
        query += ` GROUP BY COALESCE(months_list, ARRAY[month]), year`;
        const result = await pool.query(query, params);

        const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

        const data = result.rows.map(r => {
            const arr = r.months_array.map(Number).sort((a, b) => a - b);
            const val = arr.join(',');
            let lbl = arr.length === 1
                ? MONTH_NAMES[arr[0] - 1]
                : `${MONTH_NAMES[arr[0] - 1]} - ${MONTH_NAMES[arr[arr.length - 1] - 1]}`;
            return { value: val, label: lbl, months: arr, year: r.year, last_generated: r.last_generated };
        });

        data.sort((a, b) => ((a.year || 0) - (b.year || 0)) || (a.months[0] - b.months[0]));

        res.json({ months: data });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

const syncFamilyLeadSlips = async () => {
    try {
        // Find any unpaid or partial family slips assigned to an inactive student
        const orphanedSlips = await pool.query(`
            SELECT mfs.slip_id, mfs.family_id, mfs.student_id
            FROM monthly_fee_slips mfs
            JOIN students s ON mfs.student_id = s.student_id
            WHERE mfs.is_family_slip = TRUE 
              AND mfs.status IN ('unpaid', 'partial')
              AND LOWER(COALESCE(s.status, 'Active')) != 'active'
              AND mfs.family_id IS NOT NULL
        `);

        for (const slip of orphanedSlips.rows) {
            const leadRes = await pool.query(`
                SELECT s.student_id, s.class_id
                FROM students s
                LEFT JOIN classes c ON s.class_id = c.class_id
                WHERE s.family_id = $1 AND LOWER(COALESCE(s.status, 'Active')) = 'active'
                ORDER BY ${CLASS_SENIORITY_ORDER}
                LIMIT 1
            `, [slip.family_id]);

            if (leadRes.rows.length > 0) {
                await pool.query(
                    `UPDATE monthly_fee_slips mfs
                     SET student_id = $1, class_id = $2
                     WHERE mfs.slip_id = $3
                       AND NOT EXISTS (
                           SELECT 1 FROM monthly_fee_slips dup
                           WHERE dup.student_id = $1 AND dup.month = mfs.month AND dup.year = mfs.year AND dup.slip_id != mfs.slip_id
                       )`,
                    [leadRes.rows[0].student_id, leadRes.rows[0].class_id, slip.slip_id]
                );
            }
        }

        // Ensure all slips with a family_id have is_family_slip = TRUE
        await pool.query(`
            UPDATE monthly_fee_slips 
            SET is_family_slip = TRUE 
            WHERE family_id IS NOT NULL AND (is_family_slip IS NULL OR is_family_slip = FALSE)
        `);
    } catch (e) {
        console.error("syncFamilyLeadSlips error:", e.message);
    }
};

const cleanupCorruptLineItems = async () => {
    try {
        await syncFamilyLeadSlips();
        await pool.query(`
            UPDATE slip_line_items 
            SET paid_amount = 0 
            WHERE slip_id IN (SELECT slip_id FROM monthly_fee_slips WHERE paid_amount <= 0 OR paid_amount IS NULL)
        `);
        await pool.query(`
            UPDATE slip_line_items 
            SET paid_amount = LEAST(paid_amount, amount) 
            WHERE paid_amount > amount
        `);
        // Synchronize total_amount with line items sum if line items exist
        await pool.query(`
            UPDATE monthly_fee_slips mfs
            SET total_amount = (
                SELECT COALESCE(SUM(amount), 0) FROM slip_line_items WHERE slip_id = mfs.slip_id
            )
            WHERE EXISTS (
                SELECT 1 FROM slip_line_items sli WHERE sli.slip_id = mfs.slip_id
                GROUP BY sli.slip_id
                HAVING ABS(SUM(sli.amount) - mfs.total_amount) > 0.01
            )
        `);

        const mismatchSlips = await pool.query(`
            SELECT mfs.slip_id, mfs.paid_amount
            FROM monthly_fee_slips mfs
            JOIN (
                SELECT slip_id, SUM(paid_amount) as sum_paid
                FROM slip_line_items
                GROUP BY slip_id
            ) sli ON sli.slip_id = mfs.slip_id
            WHERE ABS(sli.sum_paid - mfs.paid_amount) > 0.01
        `);
        for (const s of mismatchSlips.rows) {
            const slipId = s.slip_id;
            const slipPaid = parseFloat(s.paid_amount) || 0;
            await pool.query('UPDATE slip_line_items SET paid_amount = 0 WHERE slip_id = $1', [slipId]);
            if (slipPaid > 0) {
                const items = await pool.query(`
                    SELECT item_id, amount 
                    FROM slip_line_items 
                    WHERE slip_id = $1 
                    ORDER BY 
                        CASE 
                            WHEN head_name ILIKE '%previous balance%' OR head_name ILIKE '%opening balance%' THEN 1
                            WHEN is_carried_forward = TRUE THEN 2
                            ELSE 3
                        END, item_id ASC
                `, [slipId]);
                let remAlloc = slipPaid;
                for (const item of items.rows) {
                    if (remAlloc <= 0) break;
                    const itemAmt = parseFloat(item.amount) || 0;
                    const itemPaid = parseFloat(Math.min(remAlloc, itemAmt).toFixed(2));
                    await pool.query('UPDATE slip_line_items SET paid_amount = $1 WHERE item_id = $2', [itemPaid, item.item_id]);
                    remAlloc = parseFloat((remAlloc - itemPaid).toFixed(2));
                }
            }
        }
    } catch (e) { }
};

const syncTrustedSlipsState = async () => {
    try {
        const trustedSlipsRes = await pool.query(`
            SELECT mfs.slip_id, mfs.paid_amount, s.category, mfs.is_family_slip, mfs.family_id,
                   COALESCE(SUM(CASE WHEN NOT (sli.head_name ILIKE '%tuition%' OR sli.head_name ILIKE '%family monthly fee%' OR sli.head_name ILIKE '%monthly fee%' OR sli.head_name ILIKE '%previous balance%' OR sli.head_name ILIKE '%opening balance%') THEN sli.amount ELSE 0 END), 0) as non_tuition_total
            FROM monthly_fee_slips mfs
            JOIN students s ON mfs.student_id = s.student_id
            LEFT JOIN slip_line_items sli ON mfs.slip_id = sli.slip_id
            WHERE (
                (mfs.is_family_slip = TRUE AND mfs.family_id IS NOT NULL AND EXISTS (
                    SELECT 1 FROM students s_act
                    WHERE s_act.family_id = mfs.family_id AND LOWER(COALESCE(s_act.status, 'Active')) = 'active'
                ) AND NOT EXISTS (
                    SELECT 1 FROM students s_non
                    WHERE s_non.family_id = mfs.family_id
                      AND LOWER(COALESCE(s_non.status, 'Active')) = 'active'
                      AND LOWER(TRIM(COALESCE(s_non.category, 'Normal'))) NOT IN ('trusted', 'trusted category')
                ))
                OR ((mfs.is_family_slip IS NOT TRUE OR mfs.family_id IS NULL) AND LOWER(TRIM(COALESCE(s.category, 'Normal'))) IN ('trusted', 'trusted category'))
            )
            GROUP BY mfs.slip_id, mfs.paid_amount, s.category, mfs.is_family_slip, mfs.family_id
        `);
        for (const r of trustedSlipsRes.rows) {
            const netTotal = Math.max(0, parseFloat(r.non_tuition_total || 0));
            const paid = parseFloat(r.paid_amount || 0);
            const newStatus = netTotal <= 0 ? 'satteled' : (paid >= netTotal ? 'paid' : (paid > 0 ? 'partial' : 'unpaid'));
            await pool.query(
                'UPDATE monthly_fee_slips SET total_amount = $1, status = $2 WHERE slip_id = $3 AND (total_amount != $1 OR status != $2)',
                [netTotal, newStatus, r.slip_id]
            );
        }
    } catch (e) { }
};

// GET /fee-slips?class_id=&year=&month=&academic_year_id=
router.get('/', async (req, res) => {
    try {
        const { class_id, month, year, academic_year_id, active_only } = req.query;

        // Auto-cleanup any corrupt line item paid amounts before returning slips
        await syncFamilyLeadSlips();
        await cleanupCorruptLineItems();
        await syncTrustedSlipsState();

        const activeYear = await getActiveAcademicYear(pool);
        const yearsRes = await pool.query("SELECT id, year_name, is_active, status, start_date, end_date FROM academic_years ORDER BY id DESC");

        // Build WHERE conditions dynamically
        const params = [];
        let whereClauses = [];

        if (academic_year_id && academic_year_id !== 'all') {
            params.push(academic_year_id);
            whereClauses.push(`mfs.academic_year_id = $${params.length}`);
        } else if (!academic_year_id && !year && activeYear) {
            params.push(activeYear.id);
            whereClauses.push(`(mfs.academic_year_id = $${params.length} OR mfs.academic_year_id IS NULL)`);
        }

        if (year) {
            params.push(year);
            whereClauses.push(`mfs.year = $${params.length}`);
        }

        if (month) {
            params.push(month.split(',').map(Number));
            whereClauses.push(`COALESCE(mfs.months_list, ARRAY[mfs.month]) = $${params.length}::int[]`);
        }

        if (class_id) {
            params.push(class_id);
            whereClauses.push(`(
                mfs.class_id = $${params.length}
                OR (
                  mfs.is_family_slip = TRUE
                  AND mfs.family_id IN (
                    SELECT family_id FROM students
                    WHERE class_id = $${params.length} AND status = 'Active' AND family_id IS NOT NULL
                  )
                )
            )`);
        }

        if (active_only === 'true' || active_only === '1') {
            whereClauses.push(`(
                (COALESCE(mfs.family_id, s.family_id) IS NULL AND LOWER(COALESCE(s.status, 'Active')) = 'active')
                OR
                (COALESCE(mfs.family_id, s.family_id) IS NOT NULL AND EXISTS (
                    SELECT 1 FROM students s_active
                    WHERE s_active.family_id = COALESCE(mfs.family_id, s.family_id)
                      AND LOWER(COALESCE(s_active.status, 'Active')) = 'active'
                ))
            )`);
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        const result = await pool.query(`
            SELECT mfs.*, s.first_name, s.last_name, s.admission_no, s.family_id,
                     s.father_name, s.father_phone, c.class_name, sec.section_name, s.category,
                     s.status AS student_status,
                     COALESCE(f.advance_balance, s.advance_balance, 0) AS advance_balance,
                     ay.year_name AS academic_year_name, COALESCE(ay.is_active, TRUE) AS is_active_year,
                COALESCE(JSON_AGG(JSON_BUILD_OBJECT('item_id',sli.item_id,'head_id',sli.head_id,'head_name',sli.head_name,'amount',sli.amount,'paid_amount',COALESCE(sli.paid_amount,0),'is_carried_forward',COALESCE(sli.is_carried_forward,FALSE),'head_type',fh.head_type,'note',sli.note) ORDER BY sli.item_id) FILTER (WHERE sli.item_id IS NOT NULL),'[]') as line_items
            FROM monthly_fee_slips mfs
            JOIN students s ON mfs.student_id = s.student_id
            LEFT JOIN families f ON mfs.family_id = f.family_id
            LEFT JOIN classes c ON mfs.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            LEFT JOIN academic_years ay ON mfs.academic_year_id = ay.id
            LEFT JOIN slip_line_items sli ON mfs.slip_id = sli.slip_id
            LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
            ${whereSql}
            GROUP BY mfs.slip_id, s.first_name, s.last_name, s.admission_no, s.family_id,
                       s.father_name, s.father_phone, c.class_name, sec.section_name, s.category,
                       s.status, f.advance_balance, s.advance_balance, ay.year_name, ay.is_active
            ORDER BY mfs.month ASC, s.first_name ASC`, params);

        // For family slips, attach all active students in this class that share the family_id
        const familySlipIds = result.rows
            .filter(r => r.family_id)
            .map(r => r.family_id);
        const membersMap = {};
        if (familySlipIds.length > 0) {
            const membersResult = await pool.query(
                `SELECT s.student_id, s.first_name, s.last_name, s.admission_no, s.family_id, s.father_name,
                        c.class_name, c.class_id, sec.section_name, s.category, s.status
                 FROM students s
                 LEFT JOIN classes c ON s.class_id = c.class_id
                 LEFT JOIN sections sec ON s.section_id = sec.section_id
                 WHERE s.family_id = ANY($1)
                 ORDER BY 
                     CASE 
                         WHEN LOWER(COALESCE(s.status, 'Active')) = 'active' THEN 0 
                         ELSE 1 
                     END ASC,
                     CASE 
                         WHEN c.class_name ~ '^[0-9]+' THEN CAST(SUBSTRING(c.class_name FROM '^[0-9]+') AS INTEGER)
                         WHEN c.class_name ILIKE '%Class 10%' OR c.class_name ILIKE '%10%' THEN 10
                         WHEN c.class_name ILIKE '%Class 9%' OR c.class_name ILIKE '%9%' THEN 9
                         WHEN c.class_name ILIKE '%Class 8%' OR c.class_name ILIKE '%8%' THEN 8
                         WHEN c.class_name ILIKE '%Class 7%' OR c.class_name ILIKE '%7%' THEN 7
                         WHEN c.class_name ILIKE '%Class 6%' OR c.class_name ILIKE '%6%' THEN 6
                         WHEN c.class_name ILIKE '%Class 5%' OR c.class_name ILIKE '%5%' THEN 5
                         WHEN c.class_name ILIKE '%Class 4%' OR c.class_name ILIKE '%4%' THEN 4
                         WHEN c.class_name ILIKE '%Class 3%' OR c.class_name ILIKE '%3%' THEN 3
                         WHEN c.class_name ILIKE '%Class 2%' OR c.class_name ILIKE '%2%' THEN 2
                         WHEN c.class_name ILIKE '%Class 1%' OR c.class_name ILIKE '%1%' THEN 1
                         WHEN c.class_name ILIKE '%Prep%' OR c.class_name ILIKE '%KG%' THEN 0
                         WHEN c.class_name ILIKE '%Nursery%' THEN -1
                         WHEN c.class_name ILIKE '%Reception%' OR c.class_name ILIKE '%Play%' THEN -2
                         ELSE COALESCE(c.class_id, 0)
                     END DESC, c.class_id DESC, s.first_name ASC`,
                [familySlipIds]
            );
            for (const m of membersResult.rows) {
                if (!membersMap[m.family_id]) membersMap[m.family_id] = [];
                membersMap[m.family_id].push(m);
            }
        }

        // Attach class exam collections and deduct from vouchers
        await attachClassExamCollections(result.rows, pool);

        // Evaluate trusted category and all-trusted families
        result.rows.forEach(r => {
            if (r.family_id) {
                r.family_members = membersMap[r.family_id] || [];
                // If the student on the slip is inactive, dynamically project the senior active member
                const activeLead = r.family_members.find(m => (m.status || 'Active').toLowerCase() === 'active') || r.family_members[0];
                if (activeLead && (r.student_status || '').toLowerCase() !== 'active') {
                    r.student_id = activeLead.student_id;
                    r.first_name = activeLead.first_name;
                    r.last_name = activeLead.last_name;
                    r.admission_no = activeLead.admission_no;
                    r.class_name = activeLead.class_name;
                    r.class_id = activeLead.class_id;
                    if (activeLead.section_name) r.section_name = activeLead.section_name;
                    if (activeLead.father_name) r.father_name = activeLead.father_name;
                }
            } else {
                r.family_members = [];
            }
            r.is_trusted = r.family_id
                ? evaluateMembersTrusted(r.family_members, r.category)
                : evaluateMembersTrusted([], r.category);

            const slipAdvAdj = parseFloat(r.advance_adjusted || 0);
            const slipAdvBal = parseFloat(r.advance_balance || 0);
            const hasSlipAdvance = slipAdvAdj > 0 || slipAdvBal > 0;

            if (r.is_trusted) {
                const nonTuitionHeads = (r.line_items || []).filter(item => !isTrustedExemptHead(item.head_name));
                const payableTotal = nonTuitionHeads.reduce((sum, item) => sum + parseFloat(item.amount || 0), 0);
                r.total_amount = payableTotal;
                const slipPaid = parseFloat(r.paid_amount || 0);
                if (payableTotal <= 0) {
                    r.status = 'satteled';
                } else {
                    r.status = slipPaid >= payableTotal ? 'paid' : ((slipPaid > 0 || hasSlipAdvance) ? 'partial' : 'unpaid');
                }
            } else if ((r.status || '').toLowerCase() === 'unpaid' && hasSlipAdvance && parseFloat(r.total_amount || 0) > parseFloat(r.paid_amount || 0)) {
                r.status = 'partial';
            }
        });

        let stats;
        const advanceCount = result.rows.filter(r => parseFloat(r.advance_balance || 0) > 0 || parseFloat(r.advance_adjusted || 0) > 0).length;
        const advanceTotal = parseFloat(result.rows.reduce((sum, r) => sum + parseFloat(r.advance_balance || 0), 0).toFixed(2));

        if (month) {
            // Single month query
            const isSettledRow = r => {
                const isTrustedZero = Boolean(r.is_trusted) && parseFloat(r.total_amount || 0) <= 0;
                return ['satteled', 'settled'].includes((r.status || '').toLowerCase()) || isTrustedZero;
            };
            const settledRows = result.rows.filter(isSettledRow);
            const payableRows = result.rows.filter(r => !isSettledRow(r));
            stats = {
                total_students: result.rows.length,
                total_amount: payableRows.reduce((s, r) => s + parseFloat(r.total_amount || 0), 0),
                paid_amount: payableRows.reduce((s, r) => s + parseFloat(r.paid_amount || 0), 0),
                paid_count: payableRows.filter(r => (r.status || '').toLowerCase() === 'paid').length,
                unpaid_count: payableRows.filter(r => (r.status || '').toLowerCase() === 'unpaid').length,
                partial_count: payableRows.filter(r => (r.status || '').toLowerCase() === 'partial').length,
                settled_count: settledRows.length,
                advance_count: advanceCount,
                advance_total: advanceTotal,
            };
        } else {
            // Multi-month / Whole year query: Group by account to prevent double-counting of Previous Balance
            const accountMap = new Map();
            result.rows.forEach(r => {
                const key = r.family_id ? `fam_${r.family_id}` : `stu_${r.student_id}`;
                if (!accountMap.has(key)) {
                    accountMap.set(key, []);
                }
                accountMap.get(key).push(r);
            });

            let totalNetBilled = 0;
            let totalPaid = 0;
            let paidCount = 0;
            let unpaidCount = 0;
            let partialCount = 0;
            let settledCount = 0;

            accountMap.forEach(slips => {
                slips.sort((a, b) => (a.year - b.year) || (a.month - b.month));
                const latestSlip = slips[slips.length - 1];
                const isTrustedSettled = Boolean(latestSlip.is_trusted) && parseFloat(latestSlip.total_amount || 0) <= 0;
                const isExplicitSettled = ['satteled', 'settled'].includes((latestSlip.status || '').toLowerCase());

                const acctPaid = slips.reduce((sum, s) => sum + parseFloat(s.paid_amount || 0), 0);
                const acctAdvAdj = slips.reduce((sum, s) => sum + parseFloat(s.advance_adjusted || 0), 0);
                const acctAdvBal = slips.reduce((max, s) => Math.max(max, parseFloat(s.advance_balance || 0)), 0);
                const acctDue = (isExplicitSettled || isTrustedSettled) ? 0 : Math.max(0, parseFloat(latestSlip.total_amount || 0) - parseFloat(latestSlip.paid_amount || 0));
                const acctBilled = acctPaid + acctDue;

                totalPaid += acctPaid;
                totalNetBilled += acctBilled;

                if (isExplicitSettled || isTrustedSettled) {
                    settledCount++;
                } else if (acctDue === 0) {
                    paidCount++;
                } else if (acctPaid > 0 || acctAdvAdj > 0 || acctAdvBal > 0) {
                    partialCount++;
                } else {
                    unpaidCount++;
                }
            });

            stats = {
                total_students: accountMap.size,
                total_amount: parseFloat(totalNetBilled.toFixed(2)),
                paid_amount: parseFloat(totalPaid.toFixed(2)),
                paid_count: paidCount,
                unpaid_count: unpaidCount,
                partial_count: partialCount,
                settled_count: settledCount,
                advance_count: advanceCount,
                advance_total: advanceTotal,
            };
        }

        res.json({ slips: result.rows, stats, active_year: activeYear, years: yearsRes.rows });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// ADMISSION FEE LEDGER declared BEFORE /:id to avoid conflict
// ============================================================

// Sync annual_paid & annual_status on admission_fee_ledger when linked monthly slip is paid/reversed
async function syncAnnualLedgerFromSlip(client, slipId) {
    if (!slipId) return;
    const linked = await client.query(
        `SELECT afl.ledger_id, COALESCE(afl.annual_total, 0) AS annual_total, COALESCE(afl.annual_discount, 0) AS annual_discount
         FROM admission_fee_ledger afl
         WHERE afl.annual_billed_slip_id = $1
         ORDER BY afl.ledger_id ASC
         FOR UPDATE`,
        [slipId]
    );
    if (linked.rows.length === 0) return;

    const slipAnnualRes = await client.query(
        `SELECT COALESCE(SUM(COALESCE(sli.paid_amount, 0)), 0) AS slip_annual_paid
         FROM slip_line_items sli
         LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
         WHERE sli.slip_id = $1
           AND (LOWER(COALESCE(sli.head_name, '')) LIKE '%annual%' OR LOWER(COALESCE(fh.head_name, '')) LIKE '%annual%')`,
        [slipId]
    );
    let remSlipPaid = parseFloat(slipAnnualRes.rows[0]?.slip_annual_paid || 0);

    for (const row of linked.rows) {
        const directRes = await client.query(
            `SELECT COALESCE(SUM(COALESCE(annual_amount_paid, 0)), 0) AS direct_paid
             FROM admission_fee_payments
             WHERE ledger_id = $1`,
            [row.ledger_id]
        );
        const directPaid = parseFloat(directRes.rows[0]?.direct_paid || 0);
        const annTotal = parseFloat(row.annual_total || 0);
        const annDisc = parseFloat(row.annual_discount || 0);
        const room = Math.max(0, annTotal - directPaid - annDisc);
        const fromSlip = Math.min(room, remSlipPaid);
        remSlipPaid = Math.max(0, parseFloat((remSlipPaid - fromSlip).toFixed(2)));
        const newAnnPaid = parseFloat((directPaid + fromSlip).toFixed(2));
        const newAnnStatus = annTotal <= 0
            ? 'paid'
            : ((newAnnPaid + annDisc) >= annTotal ? 'paid' : ((newAnnPaid + annDisc) > 0 ? 'partial' : 'unpaid'));

        await client.query(
            `UPDATE admission_fee_ledger SET annual_paid = $1, annual_status = $2 WHERE ledger_id = $3`,
            [newAnnPaid, newAnnStatus, row.ledger_id]
        );
    }
}

// Shared Previous Balance waterfall: settles OPB (family_opb_payments) first, then oldest unpaid previous slips
async function runPreviousBalanceWaterfall(client, {
    slipId,
    slipYear,
    slipMonth,
    pbPaidBefore = 0,
    paymentDate = null,
    paymentMethod = 'cash',
    receivedBy = null,
    referenceNo = null
}) {
    const pbItems = await client.query(
        `SELECT sli.amount, sli.paid_amount, mfs.family_id
         FROM slip_line_items sli
         JOIN monthly_fee_slips mfs ON mfs.slip_id = sli.slip_id
         LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
         WHERE sli.slip_id = $1 AND (
             fh.head_type = 'prev_balance'
             OR sli.head_name ILIKE '%previous balance%'
             OR sli.head_name ILIKE '%opening balance%'
         )`,
        [slipId]
    );
    if (pbItems.rows.length === 0 || !pbItems.rows[0].family_id) return;

    const pbPaidAfter = pbItems.rows.reduce((s, r) => s + parseFloat(r.paid_amount || 0), 0);
    const familyId = pbItems.rows[0].family_id;

    // Compute incremental payment allocated to PB line items so extra charges never re-trigger OPB waterfall
    let pbThisPayment = Math.max(0, parseFloat((pbPaidAfter - pbPaidBefore).toFixed(2)));
    if (pbThisPayment <= 0) return;

    // ── Step 1: Settle OPB first (oldest debt, pre-system dues) ──────
    const fam = await client.query(
        `SELECT opening_balance, opening_balance_paid FROM families WHERE family_id = $1 FOR UPDATE`,
        [familyId]
    );
    if (fam.rows.length > 0) {
        const opbTotal = parseFloat(fam.rows[0].opening_balance) || 0;
        const opbPaid = parseFloat(fam.rows[0].opening_balance_paid) || 0;
        const opbRemain = Math.max(0, opbTotal - opbPaid);
        const opbSettle = parseFloat(Math.min(pbThisPayment, opbRemain).toFixed(2));
        if (opbSettle > 0) {
            await client.query(
                `UPDATE families SET opening_balance_paid = opening_balance_paid + $1 WHERE family_id = $2`,
                [opbSettle, familyId]
            );
            await client.query(
                `INSERT INTO family_opb_payments
                    (family_id, amount, payment_date, payment_method, received_by, reference_no, notes)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [familyId, opbSettle, paymentDate || pktDateStr(),
                    paymentMethod || 'cash', receivedBy || null,
                    referenceNo || null, `Auto via fee slip #${slipId}`]
            );
            pbThisPayment = parseFloat((pbThisPayment - opbSettle).toFixed(2));
        }
    }

    // ── Step 2: Settle oldest unpaid previous slips (waterfall) ────
    if (pbThisPayment > 0) {
        const oldSlips = await client.query(
            `SELECT mfs.slip_id, mfs.total_amount, mfs.paid_amount
             FROM monthly_fee_slips mfs
             WHERE mfs.family_id = $1
               AND mfs.slip_id  != $2
               AND mfs.status   != 'paid'
               AND (mfs.year < $3 OR (mfs.year = $3 AND mfs.month < $4))
             ORDER BY mfs.year ASC, mfs.month ASC`,
            [familyId, slipId, slipYear, slipMonth]
        );
        for (const old of oldSlips.rows) {
            if (pbThisPayment <= 0) break;
            const oldTotal = parseFloat(old.total_amount);
            const oldPaid = parseFloat(old.paid_amount);
            const oldOwed = Math.max(0, oldTotal - oldPaid);
            if (oldOwed > 0) {
                const settle = parseFloat(Math.min(pbThisPayment, oldOwed).toFixed(2));
                const newOldPaid = parseFloat((oldPaid + settle).toFixed(2));
                const newOldStat = newOldPaid >= oldTotal ? 'paid' : 'partial';
                await client.query(
                    `UPDATE monthly_fee_slips SET paid_amount=$1, status=$2 WHERE slip_id=$3`,
                    [newOldPaid, newOldStat, old.slip_id]
                );

                // Also settle line items on old slip chronologically
                const oldLines = await client.query(
                    `SELECT item_id, amount, paid_amount FROM slip_line_items WHERE slip_id = $1 ORDER BY item_id ASC`,
                    [old.slip_id]
                );
                let settleLineUnalloc = settle;
                for (const ol of oldLines.rows) {
                    if (settleLineUnalloc <= 0) break;
                    const olAmt = parseFloat(ol.amount);
                    const olPaid = parseFloat(ol.paid_amount);
                    const olRem = Math.max(0, olAmt - olPaid);
                    if (olRem > 0) {
                        const thisLineAlloc = parseFloat(Math.min(settleLineUnalloc, olRem).toFixed(2));
                        await client.query(
                            `UPDATE slip_line_items SET paid_amount = paid_amount + $1 WHERE item_id = $2`,
                            [thisLineAlloc, ol.item_id]
                        );
                        settleLineUnalloc = parseFloat((settleLineUnalloc - thisLineAlloc).toFixed(2));
                    }
                }
                await syncAnnualLedgerFromSlip(client, old.slip_id);

                pbThisPayment = parseFloat((pbThisPayment - settle).toFixed(2));
            }
        }
    }
}

// Hydrate admission ledger rows with pending next-month schedules, monthly slips, billing period, class plan heads & wallets
async function hydrateAdmissionLedgersMeta(clientOrPool, rows) {
    if (!Array.isArray(rows) || rows.length === 0) return rows;
    const stuIds = [...new Set(rows.map(r => r.student_id).filter(Boolean))];
    const famIds = [...new Set(rows.map(r => r.family_id).filter(Boolean))];
    const classIds = [...new Set(rows.map(r => r.class_id).filter(Boolean))];

    const [adjRes, slipsRes, famCountRes, classMaxPeriodRes, famWalletRes, stuWalletRes, ...classPlanResults] = await Promise.all([
        clientOrPool.query(
            `SELECT pfa.*, st.first_name AS target_first_name, st.last_name AS target_last_name
             FROM pending_family_adjustments pfa
             LEFT JOIN students st ON st.student_id = pfa.student_id
             WHERE pfa.status = 'pending'
               AND (
                   pfa.student_id = ANY($1::int[])
                   OR ($2::varchar[] IS NOT NULL AND cardinality($2::varchar[]) > 0 AND pfa.family_id = ANY($2::varchar[]))
               )
             ORDER BY pfa.target_year ASC NULLS LAST, pfa.target_month ASC NULLS LAST, pfa.adjustment_id ASC`,
            [stuIds, famIds]
        ),
        clientOrPool.query(
            `SELECT mfs.slip_id, mfs.student_id, mfs.family_id, mfs.class_id, mfs.month, mfs.year, mfs.academic_year_id,
                    mfs.total_amount, mfs.paid_amount, mfs.status, mfs.is_family_slip,
                    COALESCE(JSON_AGG(
                        JSON_BUILD_OBJECT('item_id', sli.item_id, 'head_id', sli.head_id, 'head_name', sli.head_name, 'amount', sli.amount, 'paid_amount', COALESCE(sli.paid_amount, 0), 'note', sli.note)
                        ORDER BY sli.item_id ASC
                    ) FILTER (WHERE sli.item_id IS NOT NULL), '[]') AS line_items
             FROM monthly_fee_slips mfs
             LEFT JOIN slip_line_items sli ON sli.slip_id = mfs.slip_id
             WHERE mfs.student_id = ANY($1::int[])
                OR ($2::varchar[] IS NOT NULL AND cardinality($2::varchar[]) > 0 AND mfs.family_id = ANY($2::varchar[]))
             GROUP BY mfs.slip_id
             ORDER BY mfs.year DESC, mfs.month DESC, mfs.slip_id DESC`,
            [stuIds, famIds]
        ),
        famIds.length > 0
            ? clientOrPool.query(
                `SELECT family_id, COUNT(*)::int AS active_members_count
                 FROM students
                 WHERE family_id = ANY($1::varchar[]) AND LOWER(COALESCE(status, 'Active')) = 'active'
                 GROUP BY family_id`,
                [famIds]
              )
            : Promise.resolve({ rows: [] }),
        classIds.length > 0
            ? clientOrPool.query(
                `SELECT class_id, academic_year_id, MAX(year * 12 + month) AS max_ym
                 FROM monthly_fee_slips
                 WHERE class_id = ANY($1::int[])
                 GROUP BY class_id, academic_year_id`,
                [classIds]
              )
            : Promise.resolve({ rows: [] }),
        famIds.length > 0
            ? clientOrPool.query(
                `SELECT family_id, COALESCE(advance_balance, 0) AS advance_balance,
                        GREATEST(0, COALESCE(opening_balance, 0) - COALESCE(opening_balance_paid, 0)) AS opb_remaining
                 FROM families WHERE family_id = ANY($1::varchar[])`,
                [famIds]
              )
            : Promise.resolve({ rows: [] }),
        stuIds.length > 0
            ? clientOrPool.query(
                `SELECT student_id, COALESCE(advance_balance, 0) AS advance_balance
                 FROM students WHERE student_id = ANY($1::int[])`,
                [stuIds]
              )
            : Promise.resolve({ rows: [] }),
        ...classIds.map(cid => getClassFeePlan(clientOrPool, cid))
    ]);

    const famCountMap = {};
    for (const fc of famCountRes.rows) {
        famCountMap[fc.family_id] = parseInt(fc.active_members_count, 10) || 1;
    }
    const famWalletMap = {};
    for (const fw of famWalletRes.rows) {
        famWalletMap[fw.family_id] = {
            advance_balance: parseFloat(fw.advance_balance) || 0,
            opb_remaining: parseFloat(fw.opb_remaining) || 0
        };
    }
    const stuAdvMap = {};
    for (const sw of stuWalletRes.rows) {
        stuAdvMap[sw.student_id] = parseFloat(sw.advance_balance) || 0;
    }
    const classPlanMap = {};
    classIds.forEach((cid, idx) => {
        classPlanMap[cid] = classPlanResults[idx] || { plan: null, heads: [] };
    });

    const pkNow = pktYearMonth();

    for (const row of rows) {
        row.family_members_count = row.family_id ? (famCountMap[row.family_id] || 1) : 1;
        row.pending_adjustments = adjRes.rows.filter(a =>
            Number(a.student_id) === Number(row.student_id) ||
            (row.family_id && a.family_id && a.family_id === row.family_id)
        );
        row.monthly_slips = slipsRes.rows.filter(ms =>
            (!row.academic_year_id || !ms.academic_year_id || Number(ms.academic_year_id) === Number(row.academic_year_id)) &&
            (Number(ms.student_id) === Number(row.student_id) || (row.family_id && ms.family_id && ms.family_id === row.family_id))
        );

        // Class- & family-scoped active billing period (never cross-locks unrelated classes)
        let bestYm = null;
        for (const cm of classMaxPeriodRes.rows) {
            if (Number(cm.class_id) === Number(row.class_id) &&
                (!row.academic_year_id || !cm.academic_year_id || Number(cm.academic_year_id) === Number(row.academic_year_id))) {
                const ym = parseInt(cm.max_ym, 10);
                if (!isNaN(ym) && (bestYm === null || ym > bestYm)) bestYm = ym;
            }
        }
        for (const ms of row.monthly_slips) {
            const ym = (parseInt(ms.year, 10) * 12) + parseInt(ms.month, 10);
            if (!isNaN(ym) && (bestYm === null || ym > bestYm)) bestYm = ym;
        }
        const effectiveYm = bestYm || (pkNow.year * 12 + pkNow.month);
        const activeY = Math.floor((effectiveYm - 1) / 12);
        const activeM = ((effectiveYm - 1) % 12) + 1;
        const nextM = activeM === 12 ? 1 : activeM + 1;
        const nextY = activeM === 12 ? activeY + 1 : activeY;

        row.has_generated_slips_in_class = Boolean(bestYm);
        row.active_billing_period = { month: activeM, year: activeY };
        row.next_coming_period = { month: nextM, year: nextY };

        const admYmObj = row.admission_date ? pktYearMonth(row.admission_date) : null;
        const admYm = admYmObj ? (admYmObj.year * 12 + admYmObj.month) : null;
        row.admission_period = admYmObj ? { month: admYmObj.month, year: admYmObj.year } : null;
        row.is_admission_month_closed = Boolean(bestYm && admYm && admYm < effectiveYm);

        row.wallet_summary = row.family_id
            ? (famWalletMap[row.family_id] || { advance_balance: 0, opb_remaining: 0 })
            : { advance_balance: stuAdvMap[row.student_id] || 0, opb_remaining: 0 };

        const cPlan = row.class_id ? (classPlanMap[row.class_id] || { plan: null, heads: [] }) : { plan: null, heads: [] };
        row.class_plan_name = cPlan.plan?.plan_name || null;
        row.class_plan_heads = (cPlan.heads || [])
            .filter(h => (h.head_type || '').toLowerCase() !== 'prev_balance' && !isFineHeadName(h.head_name))
            .map(h => {
                const isTuition = isTuitionHeadName(h.head_name);
                const stuMonthly = parseFloat(row.monthly_fee) || 0;
                return {
                    head_id: h.head_id,
                    head_name: h.head_name,
                    head_type: h.head_type,
                    default_amount: parseFloat(h.amount) || 0,
                    suggested_amount: (isTuition && stuMonthly > 0) ? stuMonthly : (parseFloat(h.amount) || 0)
                };
            });
    }
    return rows;
}

// Applies Same-Month monthly/fee head collection/billing & Next-Month scheduling during Admission Fee handling
async function applyAdmissionMonthlyFeeActions(client, {
    ledgerRow,
    sameMonthItems = [],
    sameTargetMonth = null,
    sameTargetYear = null,
    nextMonthItems = [],
    paymentDate = null,
    paymentMethod = 'cash',
    receivedBy = null,
    referenceNo = null,
    notes = null
}) {
    const stuRes = await client.query(
        `SELECT s.student_id, s.family_id, s.class_id, s.first_name, s.last_name, s.category, s.status
         FROM students s
         WHERE s.student_id = $1`,
        [ledgerRow.student_id]
    );
    if (stuRes.rows.length === 0) {
        const err = new Error('Student record not found for this admission ledger');
        err.statusCode = 404;
        throw err;
    }
    const stu = stuRes.rows[0];
    const effectiveFamilyId = stu.family_id || null;
    const effectiveYearId = ledgerRow.academic_year_id || null;
    const effectivePayDate = paymentDate ? pktDateStr(paymentDate) : pktDateStr();

    let familyMembers = [];
    if (effectiveFamilyId) {
        const fmRes = await client.query(
            `SELECT student_id, first_name, last_name, category, status FROM students WHERE family_id = $1`,
            [effectiveFamilyId]
        );
        familyMembers = fmRes.rows;
    }
    const activeMembers = familyMembers.filter(m => (m.status || 'Active').toLowerCase() === 'active');
    const childTag = activeMembers.length > 1 ? `For: ${stu.first_name}` : '';
    const isTrustedAccount = effectiveFamilyId
        ? evaluateMembersTrusted(familyMembers, stu.category)
        : evaluateMembersTrusted([], stu.category);

    const resolvedHeadsCache = {};
    const resolveHead = async (rawHeadId, rawHeadName) => {
        const hId = rawHeadId && !isNaN(parseInt(rawHeadId, 10)) ? parseInt(rawHeadId, 10) : null;
        let hName = rawHeadName && String(rawHeadName).trim() ? String(rawHeadName).trim() : '';
        if (hId && !hName) {
            if (!resolvedHeadsCache[hId]) {
                const fh = await client.query(`SELECT head_name FROM fee_heads WHERE head_id = $1`, [hId]);
                resolvedHeadsCache[hId] = fh.rows[0]?.head_name || '';
            }
            hName = resolvedHeadsCache[hId];
        }
        return { head_id: hId, head_name: hName };
    };

    const pkNow = pktYearMonth();
    const activePeriodRes = await client.query(
        `SELECT MAX(mfs.year * 12 + mfs.month) AS max_ym
         FROM monthly_fee_slips mfs
         WHERE (
             ($1::int IS NOT NULL AND mfs.class_id = $1)
             OR mfs.student_id = $2
             OR ($3::varchar IS NOT NULL AND mfs.family_id = $3)
         )
         AND ($4::int IS NULL OR mfs.academic_year_id = $4 OR mfs.academic_year_id IS NULL)`,
        [stu.class_id || null, stu.student_id, effectiveFamilyId, effectiveYearId]
    );
    const maxYm = activePeriodRes.rows[0]?.max_ym ? parseInt(activePeriodRes.rows[0].max_ym, 10) : null;
    const activeBillingYm = maxYm || (pkNow.year * 12 + pkNow.month);
    const activeBillingY = Math.floor((activeBillingYm - 1) / 12);
    const activeBillingM = ((activeBillingYm - 1) % 12) + 1;
    const defaultNextM = activeBillingM === 12 ? 1 : activeBillingM + 1;
    const defaultNextY = activeBillingM === 12 ? activeBillingY + 1 : activeBillingY;

    const ledgerAnnTotal = parseFloat(ledgerRow.annual_total || 0) || 0;
    const ledgerAnnRemaining = Math.max(
        0,
        parseFloat((ledgerAnnTotal - (parseFloat(ledgerRow.annual_paid || 0) || 0) - (parseFloat(ledgerRow.annual_discount || 0) || 0)).toFixed(2))
    );

    const createdAdjustments = [];
    let sameMonthSlip = null;

    // ── 1. Schedule Next Coming Month items into pending_family_adjustments ──
    if (Array.isArray(nextMonthItems) && nextMonthItems.length > 0) {
        for (const rawItem of nextMonthItems) {
            const amt = parseFloat(rawItem?.amount);
            if (isNaN(amt) || amt <= 0) {
                const err = new Error('Each next-month scheduled fee must have a positive amount');
                err.statusCode = 400;
                throw err;
            }
            const { head_id, head_name } = await resolveHead(rawItem?.head_id, rawItem?.head_name);
            if (!head_name) {
                const err = new Error('Fee head name is required for next-month scheduling');
                err.statusCode = 400;
                throw err;
            }
            const tMonth = rawItem?.target_month ? parseInt(rawItem.target_month, 10) : defaultNextM;
            const tYear = rawItem?.target_year ? parseInt(rawItem.target_year, 10) : defaultNextY;
            if (isNaN(tMonth) || tMonth < 1 || tMonth > 12 || isNaN(tYear) || tYear < 2000) {
                const err = new Error('Valid target month (1-12) and target year are required for next-month fee');
                err.statusCode = 400;
                throw err;
            }

            if (maxYm && (tYear * 12 + tMonth) < activeBillingYm) {
                const err = new Error(
                    `Target month ${MONTH_NAMES[tMonth - 1] || tMonth} ${tYear} is already closed relative to active period (${MONTH_NAMES[activeBillingM - 1] || activeBillingM} ${activeBillingY}). Please schedule for an ungenerated future month.`
                );
                err.statusCode = 409;
                throw err;
            }

            // Bug 3 Guard: Prevent duplicate Annual Fee in Next Coming Month if admission ledger already auto-bills on next generation
            if (head_name.toLowerCase().includes('annual')) {
                if (ledgerRow.annual_billed_slip_id) {
                    const err = new Error(`Annual Fee is already billed on Monthly Slip #${ledgerRow.annual_billed_slip_id}. Cannot schedule duplicate Annual Fee.`);
                    err.statusCode = 400;
                    throw err;
                }
                if (ledgerAnnTotal > 0 && ledgerAnnRemaining > 0) {
                    const err = new Error(`Student already has unbilled Annual Fee (Rs. ${ledgerAnnRemaining.toFixed(0)}) on Admission Ledger, which is automatically added on next voucher generation.`);
                    err.statusCode = 400;
                    throw err;
                }
            }

            const existingTargetSlip = await client.query(
                `SELECT slip_id
                 FROM monthly_fee_slips
                 WHERE (
                     ($1::varchar IS NOT NULL AND family_id = $1)
                     OR student_id = $2
                     OR ($1::varchar IS NOT NULL AND student_id IN (SELECT student_id FROM students WHERE family_id = $1))
                 )
                 AND year = $3
                 AND (month = $4 OR $4 = ANY(COALESCE(months_list, ARRAY[month])))
                 AND ($5::int IS NULL OR academic_year_id = $5 OR academic_year_id IS NULL)
                 LIMIT 1`,
                [effectiveFamilyId, stu.student_id, tYear, tMonth, effectiveYearId]
            );
            if (existingTargetSlip.rows.length > 0) {
                const existingSlipId = existingTargetSlip.rows[0].slip_id;
                const err = new Error(`Target month voucher (Slip #${existingSlipId}) is already generated. Please use Same Month collection or Collect Fee instead.`);
                err.statusCode = 409;
                err.existing_slip_id = existingSlipId;
                throw err;
            }

            const cleanNote = rawItem?.note && String(rawItem.note).trim() ? String(rawItem.note).trim() : '';
            const finalReason = childTag && cleanNote
                ? `${childTag} - ${cleanNote}`
                : (childTag || cleanNote || 'Scheduled at Admission');

            const adjIns = await client.query(
                `INSERT INTO pending_family_adjustments
                    (family_id, student_id, head_id, head_name, amount, reason, target_month, target_year, academic_year_id, is_carried_forward, status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, 'pending')
                 RETURNING *`,
                [effectiveFamilyId, stu.student_id, head_id, head_name, amt, finalReason, tMonth, tYear, effectiveYearId]
            );
            createdAdjustments.push(adjIns.rows[0]);
        }
    }

    // ── 2. Same Month Collection / Billing linked with monthly_fee_slips ──
    if (Array.isArray(sameMonthItems) && sameMonthItems.length > 0) {
        const sMonth = sameTargetMonth ? parseInt(sameTargetMonth, 10) : activeBillingM;
        const sYear = sameTargetYear ? parseInt(sameTargetYear, 10) : activeBillingY;
        if (isNaN(sMonth) || sMonth < 1 || sMonth > 12 || isNaN(sYear) || sYear < 2000) {
            const err = new Error('Valid month (1-12) and year are required for Same Month collection');
            err.statusCode = 400;
            throw err;
        }

        // Scenario 3 Guard: Hard-lock closed/superseded months so carried-forward previous balances never desync
        if (maxYm && (sYear * 12 + sMonth) < activeBillingYm) {
            const err = new Error(
                `${MONTH_NAMES[sMonth - 1] || sMonth} ${sYear} is closed/locked because ${MONTH_NAMES[activeBillingM - 1] || activeBillingM} ${activeBillingY} vouchers have already been generated. Collect or add fees in ${MONTH_NAMES[activeBillingM - 1] || activeBillingM} ${activeBillingY} instead.`
            );
            err.statusCode = 409;
            throw err;
        }

        const preparedItems = [];
        for (const rawItem of sameMonthItems) {
            const billedAmt = Math.max(0, parseFloat(rawItem?.billed_amount) || 0);
            const receivedAmt = Math.max(0, parseFloat(rawItem?.received_amount) || 0);
            if (billedAmt <= 0 && receivedAmt <= 0) continue;
            const { head_id, head_name } = await resolveHead(rawItem?.head_id, rawItem?.head_name || (billedAmt > 0 ? 'Tuition Fee' : 'Monthly Fee Payment'));
            if (!head_name && billedAmt > 0) {
                const err = new Error('Fee head name is required for same-month fee item');
                err.statusCode = 400;
                throw err;
            }
            const cleanNote = rawItem?.note && String(rawItem.note).trim() ? String(rawItem.note).trim() : '';
            const finalNote = childTag && cleanNote
                ? `${childTag} - ${cleanNote}`
                : (childTag || cleanNote || 'Added during Admission');
            preparedItems.push({ head_id, head_name, billed_amount: billedAmt, received_amount: receivedAmt, note: finalNote });
        }

        if (preparedItems.length > 0) {
            const existingSlipRes = await client.query(
                `SELECT mfs.*
                 FROM monthly_fee_slips mfs
                 WHERE (
                     ($1::varchar IS NOT NULL AND mfs.family_id = $1)
                     OR mfs.student_id = $2
                     OR ($1::varchar IS NOT NULL AND mfs.student_id IN (SELECT student_id FROM students WHERE family_id = $1))
                 )
                 AND mfs.year = $3
                 AND (mfs.month = $4 OR $4 = ANY(COALESCE(mfs.months_list, ARRAY[mfs.month])))
                 AND ($5::int IS NULL OR mfs.academic_year_id = $5 OR mfs.academic_year_id IS NULL)
                 ORDER BY mfs.is_family_slip DESC, mfs.slip_id ASC
                 LIMIT 1
                 FOR UPDATE OF mfs`,
                [effectiveFamilyId, stu.student_id, sYear, sMonth, effectiveYearId]
            );

            const hasBilledAnnual = preparedItems.some(it => it.billed_amount > 0 && it.head_name.toLowerCase().includes('annual'));
            if (hasBilledAnnual && ledgerRow.annual_billed_slip_id) {
                const err = new Error(`Annual Fee is already billed on Monthly Slip #${ledgerRow.annual_billed_slip_id}. Set Annual Billed = 0 to pay towards it or collect from Collect Fee.`);
                err.statusCode = 400;
                throw err;
            }

            let activeSlipId;
            let prevSlipPaid = 0;
            let prevAdvAdj = 0;
            const isNewSlip = existingSlipRes.rows.length === 0;
            let snapshot = null;

            if (isNewSlip) {
                let slipOwnerId = stu.student_id;
                let slipOwnerClassId = stu.class_id || null;
                let allFamIds = [stu.student_id];
                if (effectiveFamilyId) {
                    const { lead, members } = await determineFamilyLead(client, effectiveFamilyId, [stu.student_id]);
                    if (lead) {
                        slipOwnerId = lead.student_id;
                        slipOwnerClassId = lead.class_id || slipOwnerClassId;
                    }
                    allFamIds = [...new Set([...members.map(m => m.student_id), stu.student_id])];
                }

                const newSlip = await client.query(
                    `INSERT INTO monthly_fee_slips
                        (student_id, family_id, class_id, month, year, issue_date, total_amount, paid_amount, status, is_family_slip, months_list, academic_year_id, generation_source)
                     VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 'unpaid', $7, ARRAY[$4]::int[], $8, 'admission')
                     RETURNING *`,
                    [slipOwnerId, effectiveFamilyId, slipOwnerClassId, sMonth, sYear, effectivePayDate, Boolean(effectiveFamilyId), effectiveYearId]
                );
                activeSlipId = newSlip.rows[0].slip_id;

                // Bug 4 Fix: Apply any already-queued pending_family_adjustments targeting (sMonth, sYear)
                const skipAdjIds = createdAdjustments.map(a => a.adjustment_id);
                const matchedAdjRes = await client.query(
                    `SELECT * FROM pending_family_adjustments
                     WHERE status = 'pending'
                       AND (
                           ($1::varchar IS NOT NULL AND family_id = $1)
                           OR student_id = ANY($2::int[])
                       )
                       AND (academic_year_id IS NULL OR $3::int IS NULL OR academic_year_id = $3)
                       AND (target_month IS NULL OR target_month = $4)
                       AND (target_year IS NULL OR target_year = $5)
                       AND (cardinality($6::int[]) = 0 OR NOT (adjustment_id = ANY($6::int[])))
                     ORDER BY adjustment_id ASC
                     FOR UPDATE`,
                    [effectiveFamilyId, allFamIds, effectiveYearId, sMonth, sYear, skipAdjIds]
                );
                for (const adj of matchedAdjRes.rows) {
                    await client.query(
                        `INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, paid_amount, is_carried_forward, note)
                         VALUES ($1, $2, $3, $4, 0, $5, $6)`,
                        [activeSlipId, adj.head_id || null, adj.head_name, parseFloat(adj.amount) || 0, Boolean(adj.is_carried_forward), adj.reason || 'Queued adjustment applied at admission']
                    );
                }
                if (matchedAdjRes.rows.length > 0) {
                    await client.query(
                        `UPDATE pending_family_adjustments SET status = 'applied', applied_slip_id = $1, applied_at = NOW()
                         WHERE adjustment_id = ANY($2::int[])`,
                        [activeSlipId, matchedAdjRes.rows.map(a => a.adjustment_id)]
                    );
                }

                // Bug 1 Fix: Carry opening_balance / prior arrears & capture wallet advance snapshot
                snapshot = await getArrearsAndAdvanceSnapshot(client, {
                    familyId: effectiveFamilyId,
                    studentIds: allFamIds,
                    academicYearId: effectiveYearId,
                    beforeMonth: sMonth,
                    beforeYear: sYear
                });
                if (!isTrustedAccount) {
                    const pbHeadRes = await client.query(
                        `SELECT head_id FROM fee_heads WHERE head_type = 'prev_balance' ORDER BY head_id ASC LIMIT 1`
                    );
                    const pbHeadId = pbHeadRes.rows[0]?.head_id || null;
                    if (snapshot.pure_previous_balance > 0) {
                        await client.query(
                            `INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, paid_amount, is_carried_forward)
                             VALUES ($1, $2, 'Previous Balance', $3, 0, FALSE)`,
                            [activeSlipId, pbHeadId, snapshot.pure_previous_balance]
                        );
                    }
                    for (const ch of snapshot.tracked_extra_heads || []) {
                        await client.query(
                            `INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, paid_amount, is_carried_forward, arrears_head_id, note)
                             VALUES ($1, $2, $3, $4, 0, TRUE, $2, 'Carried forward arrears')`,
                            [activeSlipId, ch.head_id, ch.head_name, ch.pending_amount]
                        );
                    }
                    if (snapshot.orphan_individual_dues > 0) {
                        await client.query(
                            `INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, paid_amount, is_carried_forward)
                             VALUES ($1, NULL, 'Previous Dues (Individual)', $2, 0, FALSE)`,
                            [activeSlipId, snapshot.orphan_individual_dues]
                        );
                    }
                }
            } else {
                activeSlipId = existingSlipRes.rows[0].slip_id;
                prevSlipPaid = parseFloat(existingSlipRes.rows[0].paid_amount || 0) || 0;
                prevAdvAdj = parseFloat(existingSlipRes.rows[0].advance_adjusted || 0) || 0;

                if (hasBilledAnnual) {
                    const existingAnnLine = await client.query(
                        `SELECT item_id FROM slip_line_items sli
                         LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                         WHERE sli.slip_id = $1 AND (LOWER(COALESCE(sli.head_name, '')) LIKE '%annual%' OR LOWER(COALESCE(fh.head_name, '')) LIKE '%annual%')
                         LIMIT 1`,
                        [activeSlipId]
                    );
                    if (existingAnnLine.rows.length > 0) {
                        const err = new Error(`Annual Fee already exists on Monthly Slip #${activeSlipId}. Set Fee Amount = 0 and enter Paying Now to collect towards it.`);
                        err.statusCode = 400;
                        throw err;
                    }
                }
            }

            // Snapshot PB paid BEFORE inserting new payments for OPB waterfall tracking
            const pbBeforeRes = await client.query(
                `SELECT COALESCE(SUM(COALESCE(sli.paid_amount, 0)), 0) AS pb_paid
                 FROM slip_line_items sli
                 LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                 WHERE sli.slip_id = $1 AND (
                     fh.head_type = 'prev_balance'
                     OR sli.head_name ILIKE '%previous balance%'
                     OR sli.head_name ILIKE '%opening balance%'
                 )`,
                [activeSlipId]
            );
            const pbPaidBefore = parseFloat(pbBeforeRes.rows[0]?.pb_paid || 0);

            let totalReceivingCash = 0;
            const insertedBilledItems = [];

            for (const it of preparedItems) {
                totalReceivingCash += it.received_amount;
                if (it.billed_amount > 0) {
                    const insItem = await client.query(
                        `INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, paid_amount, is_carried_forward, note)
                         VALUES ($1, $2, $3, $4, 0, FALSE, $5)
                         RETURNING item_id, amount, head_name`,
                        [activeSlipId, it.head_id || null, it.head_name, it.billed_amount, it.note]
                    );
                    insertedBilledItems.push({
                        item_id: insItem.rows[0].item_id,
                        head_name: insItem.rows[0].head_name,
                        billed_amount: parseFloat(insItem.rows[0].amount) || 0,
                        requested_received: it.received_amount
                    });
                }
            }

            if (hasBilledAnnual && !ledgerRow.annual_billed_slip_id && ledgerAnnTotal > 0) {
                await client.query(
                    `UPDATE admission_fee_ledger SET annual_billed_slip_id = $1 WHERE ledger_id = $2 AND annual_billed_slip_id IS NULL`,
                    [activeSlipId, ledgerRow.ledger_id]
                );
            }

            // Compute slip total before cash & auto-apply wallet advance_balance on Case 1 new slips
            let allItemsAfter = await client.query(
                `SELECT head_name, amount, paid_amount FROM slip_line_items WHERE slip_id = $1`,
                [activeSlipId]
            );
            const computeNetSlipTotal = (rowsList) => {
                const rawSum = rowsList.reduce((s, li) => s + (parseFloat(li.amount) || 0), 0);
                const trustedSum = rowsList
                    .filter(li => !isTrustedExemptHead(li.head_name))
                    .reduce((s, li) => s + (parseFloat(li.amount) || 0), 0);
                return parseFloat(Math.max(0, isTrustedAccount ? trustedSum : rawSum).toFixed(2));
            };

            let newSlipTotal = computeNetSlipTotal(allItemsAfter.rows);

            if (isNewSlip && snapshot && snapshot.advance_balance > 0 && newSlipTotal > 0) {
                const autoAdvAdj = parseFloat(Math.min(snapshot.advance_balance, newSlipTotal).toFixed(2));
                if (autoAdvAdj > 0) {
                    if (effectiveFamilyId) {
                        await client.query(
                            `UPDATE families SET advance_balance = GREATEST(0, COALESCE(advance_balance, 0) - $1) WHERE family_id = $2`,
                            [autoAdvAdj, effectiveFamilyId]
                        );
                    } else {
                        await client.query(
                            `UPDATE students SET advance_balance = GREATEST(0, COALESCE(advance_balance, 0) - $1) WHERE student_id = $2`,
                            [autoAdvAdj, stu.student_id]
                        );
                    }
                    await client.query(
                        `INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, paid_amount, is_carried_forward)
                         VALUES ($1, NULL, 'Advance Fee Adjusted', $2, 0, FALSE)`,
                        [activeSlipId, -autoAdvAdj]
                    );
                    await client.query(
                        `UPDATE monthly_fee_slips SET advance_adjusted = COALESCE(advance_adjusted, 0) + $1 WHERE slip_id = $2`,
                        [autoAdvAdj, activeSlipId]
                    );
                    prevAdvAdj = parseFloat((prevAdvAdj + autoAdvAdj).toFixed(2));
                    allItemsAfter = await client.query(
                        `SELECT head_name, amount, paid_amount FROM slip_line_items WHERE slip_id = $1`,
                        [activeSlipId]
                    );
                    newSlipTotal = computeNetSlipTotal(allItemsAfter.rows);
                }
            }

            const slipRemBeforePay = Math.max(0, newSlipTotal - prevSlipPaid);
            const advanceSurplus = totalReceivingCash > slipRemBeforePay
                ? parseFloat((totalReceivingCash - slipRemBeforePay).toFixed(2))
                : 0;
            const appliedToSlip = Math.min(slipRemBeforePay, totalReceivingCash);
            let remainingBudget = appliedToSlip;

            // Pass 1: Allocate up to requested amount directly onto newly billed items (capped by slip payable remaining)
            for (const ins of insertedBilledItems) {
                if (remainingBudget <= 0) break;
                if (ins.requested_received <= 0) continue;
                if (isTrustedAccount && isTrustedExemptHead(ins.head_name)) continue;
                const alloc = parseFloat(Math.min(ins.billed_amount, ins.requested_received, remainingBudget).toFixed(2));
                if (alloc > 0) {
                    await client.query(
                        `UPDATE slip_line_items SET paid_amount = paid_amount + $1 WHERE item_id = $2`,
                        [alloc, ins.item_id]
                    );
                    remainingBudget = parseFloat((remainingBudget - alloc).toFixed(2));
                }
            }

            // Pass 2: Allocate any remaining slip payment budget chronologically (Previous Balance -> Carried Forward -> Regular)
            if (remainingBudget > 0) {
                const existingLinesRes = await client.query(
                    `SELECT sli.item_id, sli.amount, COALESCE(sli.paid_amount, 0) AS paid_amount, sli.head_name
                     FROM slip_line_items sli
                     LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                     WHERE sli.slip_id = $1
                     ORDER BY
                        CASE
                            WHEN fh.head_type = 'prev_balance' OR sli.head_name ILIKE '%previous balance%' THEN 1
                            WHEN sli.is_carried_forward = TRUE THEN 2
                            ELSE 3
                        END, sli.item_id ASC`,
                    [activeSlipId]
                );
                for (const line of existingLinesRes.rows) {
                    if (remainingBudget <= 0) break;
                    if (isTrustedAccount && isTrustedExemptHead(line.head_name)) continue;
                    const amtNum = parseFloat(line.amount) || 0;
                    if (amtNum <= 0) continue;
                    const remLine = Math.max(0, amtNum - (parseFloat(line.paid_amount) || 0));
                    if (remLine > 0) {
                        const addAlloc = parseFloat(Math.min(remainingBudget, remLine).toFixed(2));
                        await client.query(
                            `UPDATE slip_line_items SET paid_amount = paid_amount + $1 WHERE item_id = $2`,
                            [addAlloc, line.item_id]
                        );
                        remainingBudget = parseFloat((remainingBudget - addAlloc).toFixed(2));
                    }
                }
            }

            const newSlipPaid = parseFloat((prevSlipPaid + appliedToSlip).toFixed(2));
            const newSlipStatus = newSlipTotal <= 0
                ? (isTrustedAccount ? 'satteled' : 'paid')
                : (newSlipPaid >= newSlipTotal ? 'paid' : ((newSlipPaid > 0 || prevAdvAdj > 0) ? 'partial' : 'unpaid'));

            if (advanceSurplus > 0) {
                if (effectiveFamilyId) {
                    await client.query(
                        `UPDATE families SET advance_balance = COALESCE(advance_balance, 0) + $1 WHERE family_id = $2`,
                        [advanceSurplus, effectiveFamilyId]
                    );
                } else {
                    await client.query(
                        `UPDATE students SET advance_balance = COALESCE(advance_balance, 0) + $1 WHERE student_id = $2`,
                        [advanceSurplus, stu.student_id]
                    );
                }
            }

            const updatedSlipRes = await client.query(
                `UPDATE monthly_fee_slips
                 SET total_amount = $1, paid_amount = $2, status = $3
                 WHERE slip_id = $4
                 RETURNING *`,
                [newSlipTotal, newSlipPaid, newSlipStatus, activeSlipId]
            );
            sameMonthSlip = updatedSlipRes.rows[0];

            if (totalReceivingCash > 0) {
                await client.query(
                    `INSERT INTO fee_payments (slip_id, amount_paid, advance_surplus, payment_date, payment_method, received_by, reference_no, notes, academic_year_id)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                    [
                        activeSlipId,
                        totalReceivingCash,
                        advanceSurplus,
                        effectivePayDate,
                        paymentMethod || 'cash',
                        receivedBy || null,
                        referenceNo || null,
                        notes || 'Collected during Admission via Ledger',
                        effectiveYearId
                    ]
                );
            }

            // Bug 2 Fix: Run shared OPB & old-slip waterfall whenever PB line items received payment
            await runPreviousBalanceWaterfall(client, {
                slipId: activeSlipId,
                slipYear: sYear,
                slipMonth: sMonth,
                pbPaidBefore,
                paymentDate: effectivePayDate,
                paymentMethod,
                receivedBy,
                referenceNo
            });

            await syncAnnualLedgerFromSlip(client, activeSlipId);
        }
    }

    return { createdAdjustments, sameMonthSlip };
}

// GET /fee-slips/admission-fees
router.get('/admission-fees', async (req, res) => {
    try {
        const { status, class_id, academic_year_id } = req.query;
        const activeYear = await getActiveAcademicYear(pool);
        const yearsRes = await pool.query("SELECT id, year_name, is_active, status, start_date, end_date FROM academic_years ORDER BY id DESC");
        const classesRes = await pool.query("SELECT class_id, class_name FROM classes ORDER BY class_id ASC");

        let whereClause = '1=1';
        const params = [];
        if (status && status !== 'all') {
            if (status === 'paid') {
                whereClause += ` AND afl.status = 'paid' AND COALESCE(afl.annual_status, 'paid') = 'paid'`;
            } else {
                params.push(status);
                whereClause += ` AND (afl.status = $${params.length} OR COALESCE(afl.annual_status, 'paid') = $${params.length})`;
            }
        } else if (!status) {
            whereClause += ` AND (afl.status IN ('unpaid','partial') OR COALESCE(afl.annual_status, 'paid') IN ('unpaid','partial'))`;
        }

        if (class_id && class_id !== 'all') { 
            params.push(class_id); 
            whereClause += ` AND s.class_id = $${params.length}`; 
        }

        if (academic_year_id && academic_year_id !== 'all') {
            params.push(academic_year_id);
            whereClause += ` AND (afl.academic_year_id = $${params.length} OR (afl.academic_year_id IS NULL AND $${params.length} = ${(activeYear?.id || 0)}))`;
        } else if (!academic_year_id && activeYear) {
            params.push(activeYear.id);
            whereClause += ` AND (afl.academic_year_id = $${params.length} OR afl.academic_year_id IS NULL)`;
        }

        const result = await pool.query(`
            SELECT afl.ledger_id, afl.student_id, afl.total_amount, afl.paid_amount, COALESCE(afl.discount_amount, 0) AS discount_amount,
                GREATEST(0, afl.total_amount - afl.paid_amount - COALESCE(afl.discount_amount, 0)) AS remaining_amount, afl.status, afl.admission_date,
                COALESCE(afl.annual_total, 0) AS annual_total,
                COALESCE(afl.annual_paid, 0) AS annual_paid,
                COALESCE(afl.annual_discount, 0) AS annual_discount,
                GREATEST(0, COALESCE(afl.annual_total, 0) - COALESCE(afl.annual_paid, 0) - COALESCE(afl.annual_discount, 0)) AS annual_remaining,
                COALESCE(afl.annual_status, 'paid') AS annual_status,
                afl.annual_billed_slip_id,
                mfs_ann.month AS annual_slip_month,
                mfs_ann.year AS annual_slip_year,
                mfs_ann.status AS annual_slip_status,
                afl.academic_year_id, ay.year_name AS academic_year_name, COALESCE(ay.is_active, TRUE) AS is_active_year,
                s.first_name, s.last_name, s.admission_no, s.father_name, s.father_phone, s.student_mobile, s.monthly_fee, s.family_id, s.status AS student_status,
                c.class_id, c.class_name, sec.section_id, sec.section_name,
                (SELECT afp.payment_date FROM admission_fee_payments afp WHERE afp.ledger_id = afl.ledger_id ORDER BY afp.payment_date DESC, afp.payment_id DESC LIMIT 1) AS last_payment_date,
                (SELECT afp.payment_id FROM admission_fee_payments afp WHERE afp.ledger_id = afl.ledger_id ORDER BY afp.payment_date DESC, afp.payment_id DESC LIMIT 1) AS last_payment_id
            FROM admission_fee_ledger afl
            JOIN students s ON afl.student_id = s.student_id
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            LEFT JOIN academic_years ay ON afl.academic_year_id = ay.id
            LEFT JOIN monthly_fee_slips mfs_ann ON mfs_ann.slip_id = afl.annual_billed_slip_id
            WHERE ${whereClause}
            ORDER BY CASE WHEN afl.status = 'unpaid' OR COALESCE(afl.annual_status, 'paid') = 'unpaid' THEN 1
                          WHEN afl.status = 'partial' OR COALESCE(afl.annual_status, 'paid') = 'partial' THEN 2
                          ELSE 3 END,
                     afl.admission_date DESC
        `, params);

        // Stats where clause: includes class & academic_year filters, but keeps status independent so KPIs show the full picture
        let statsWhere = '1=1';
        const statsParams = [];
        if (class_id && class_id !== 'all') { 
            statsParams.push(class_id); 
            statsWhere += ` AND s.class_id = $${statsParams.length}`; 
        }
        if (academic_year_id && academic_year_id !== 'all') {
            statsParams.push(academic_year_id);
            statsWhere += ` AND (afl.academic_year_id = $${statsParams.length} OR (afl.academic_year_id IS NULL AND $${statsParams.length} = ${(activeYear?.id || 0)}))`;
        } else if (!academic_year_id && activeYear) {
            statsParams.push(activeYear.id);
            statsWhere += ` AND (afl.academic_year_id = $${statsParams.length} OR afl.academic_year_id IS NULL)`;
        }

        const statsResult = await pool.query(`
            SELECT COUNT(*) FILTER (WHERE afl.status='unpaid') AS unpaid_count,  
                   COUNT(*) FILTER (WHERE afl.status='partial') AS partial_count,
                   COUNT(*) FILTER (WHERE afl.status='paid') AS paid_count,      
                   COALESCE(SUM(afl.total_amount),0) AS total_billed,
                   COALESCE(SUM(afl.paid_amount),0) AS total_collected,
                   COALESCE(SUM(afl.total_amount - afl.paid_amount - COALESCE(afl.discount_amount, 0)),0) AS total_outstanding,
                   COUNT(*) FILTER (WHERE COALESCE(afl.annual_total, 0) > 0 AND COALESCE(afl.annual_status, 'paid') = 'unpaid') AS annual_unpaid_count,
                   COUNT(*) FILTER (WHERE COALESCE(afl.annual_total, 0) > 0 AND COALESCE(afl.annual_status, 'paid') = 'partial') AS annual_partial_count,
                   COUNT(*) FILTER (WHERE COALESCE(afl.annual_total, 0) > 0 AND COALESCE(afl.annual_status, 'paid') = 'paid') AS annual_paid_count,
                   COALESCE(SUM(COALESCE(afl.annual_total, 0)), 0) AS annual_billed,
                   COALESCE(SUM(COALESCE(afl.annual_paid, 0)), 0) AS annual_collected,
                   COALESCE(SUM(GREATEST(0, COALESCE(afl.annual_total, 0) - COALESCE(afl.annual_paid, 0) - COALESCE(afl.annual_discount, 0))), 0) AS annual_outstanding
            FROM admission_fee_ledger afl
            JOIN students s ON afl.student_id = s.student_id
            WHERE ${statsWhere}`, statsParams);

        const hydratedRows = await hydrateAdmissionLedgersMeta(pool, result.rows);

        res.json({ 
            ledgers: hydratedRows, 
            stats: statsResult.rows[0], 
            active_year: activeYear, 
            years: yearsRes.rows,
            classes: classesRes.rows 
        });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
});


// GET /fee-slips/admission-fees/student/:student_id
router.get('/admission-fees/student/:student_id', async (req, res) => {
    try {
        const { student_id } = req.params;
        const ledger = await pool.query(`
            SELECT afl.*, (afl.total_amount - afl.paid_amount - COALESCE(afl.discount_amount, 0)) AS remaining_amount,
                COALESCE(afl.annual_total, 0) AS annual_total,
                COALESCE(afl.annual_paid, 0) AS annual_paid,
                COALESCE(afl.annual_discount, 0) AS annual_discount,
                GREATEST(0, COALESCE(afl.annual_total, 0) - COALESCE(afl.annual_paid, 0) - COALESCE(afl.annual_discount, 0)) AS annual_remaining,
                COALESCE(afl.annual_status, 'paid') AS annual_status,
                s.first_name, s.last_name, s.admission_no, s.monthly_fee, s.father_name, s.family_id, s.class_id,
                c.class_name, sec.section_name
            FROM admission_fee_ledger afl
            JOIN students s ON afl.student_id = s.student_id
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            WHERE afl.student_id = $1`, [student_id]);
        if (ledger.rows.length === 0) return res.json({ ledger: null, payments: [] });
        await hydrateAdmissionLedgersMeta(pool, ledger.rows);
        const payments = await pool.query(`SELECT * FROM admission_fee_payments WHERE ledger_id=$1 ORDER BY payment_date DESC, payment_id DESC`, [ledger.rows[0].ledger_id]);
        res.json({ ledger: ledger.rows[0], payments: payments.rows });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /fee-slips/admission-fees/ensure/:student_id
// Ensures a student (even 0 admission/annual fee) has an admission_fee_ledger row so Same/Next month actions can open
router.post('/admission-fees/ensure/:student_id', async (req, res) => {
    try {
        const studentId = parseInt(req.params.student_id, 10);
        if (isNaN(studentId)) return res.status(400).json({ error: 'Invalid student_id' });
        const stuRes = await pool.query(
            `SELECT student_id, admission_date, admission_fee, annual_fee FROM students WHERE student_id = $1`,
            [studentId]
        );
        if (stuRes.rows.length === 0) return res.status(404).json({ error: 'Student not found' });
        const stu = stuRes.rows[0];
        const admFeeVal = Math.max(0, parseFloat(stu.admission_fee) || 0);
        const annFeeVal = Math.max(0, parseFloat(stu.annual_fee) || 0);
        const activeYear = await getActiveAcademicYear(pool);

        await pool.query(
            `INSERT INTO admission_fee_ledger
                (student_id, total_amount, paid_amount, status, annual_total, annual_paid, annual_discount, annual_status, admission_date, notes, academic_year_id)
             VALUES ($1::int, $2::numeric, 0, $3::varchar, $4::numeric, 0, 0, $5::varchar, $6::date, 'Ensured on demand', $7::int)
             ON CONFLICT (student_id) DO NOTHING`,
            [
                studentId,
                admFeeVal,
                admFeeVal > 0 ? 'unpaid' : 'paid',
                annFeeVal,
                annFeeVal > 0 ? 'unpaid' : 'paid',
                stu.admission_date || pktDateStr(),
                activeYear?.id || null
            ]
        );

        const ledger = await pool.query(`
            SELECT afl.*, (afl.total_amount - afl.paid_amount - COALESCE(afl.discount_amount, 0)) AS remaining_amount,
                COALESCE(afl.annual_total, 0) AS annual_total,
                COALESCE(afl.annual_paid, 0) AS annual_paid,
                COALESCE(afl.annual_discount, 0) AS annual_discount,
                GREATEST(0, COALESCE(afl.annual_total, 0) - COALESCE(afl.annual_paid, 0) - COALESCE(afl.annual_discount, 0)) AS annual_remaining,
                COALESCE(afl.annual_status, 'paid') AS annual_status,
                s.first_name, s.last_name, s.admission_no, s.monthly_fee, s.father_name, s.family_id,
                c.class_id, c.class_name, sec.section_name
            FROM admission_fee_ledger afl
            JOIN students s ON afl.student_id = s.student_id
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            WHERE afl.student_id = $1`, [studentId]);
        await hydrateAdmissionLedgersMeta(pool, ledger.rows);
        const payments = await pool.query(
            `SELECT * FROM admission_fee_payments WHERE ledger_id=$1 ORDER BY payment_date DESC, payment_id DESC`,
            [ledger.rows[0].ledger_id]
        );
        res.json({ ledger: ledger.rows[0], payments: payments.rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// DELETE /fee-slips/admission-fees/payments/:payment_id
// Reverses an admission_fee_payments transaction cleanly & keeps Annual synced if linked to a monthly slip
router.delete('/admission-fees/payments/:payment_id', async (req, res) => {
    const client = await pool.connect();
    try {
        const paymentId = parseInt(req.params.payment_id, 10);
        if (isNaN(paymentId)) return res.status(400).json({ error: 'Invalid payment_id' });

        await client.query('BEGIN');
        const payRes = await client.query(
            `SELECT afp.*, afl.academic_year_id, afl.total_amount, afl.annual_total, afl.annual_billed_slip_id, ay.is_active AS is_year_active, ay.year_name
             FROM admission_fee_payments afp
             JOIN admission_fee_ledger afl ON afl.ledger_id = afp.ledger_id
             LEFT JOIN academic_years ay ON ay.id = afl.academic_year_id
             WHERE afp.payment_id = $1
             FOR UPDATE OF afp, afl`,
            [paymentId]
        );
        if (payRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Admission payment record not found' });
        }
        const p = payRes.rows[0];
        if (p.academic_year_id && p.is_year_active === false) {
            await client.query('ROLLBACK');
            return res.status(403).json({
                error: `Fiscal/Academic Year (${p.year_name || 'Closed'}) is closed. Admission payments from closed years cannot be reversed.`
            });
        }

        await client.query(`DELETE FROM admission_fee_payments WHERE payment_id = $1`, [paymentId]);

        const sumRes = await client.query(
            `SELECT COALESCE(SUM(amount_paid), 0) AS sum_paid,
                    COALESCE(SUM(discount_amount), 0) AS sum_disc,
                    COALESCE(SUM(COALESCE(annual_amount_paid, 0)), 0) AS sum_ann_paid,
                    COALESCE(SUM(COALESCE(annual_discount_amount, 0)), 0) AS sum_ann_disc
             FROM admission_fee_payments
             WHERE ledger_id = $1`,
            [p.ledger_id]
        );
        const s = sumRes.rows[0];
        const admTotal = parseFloat(p.total_amount || 0);
        const newPaid = parseFloat(s.sum_paid || 0);
        const newDisc = parseFloat(s.sum_disc || 0);
        const newAdmStatus = admTotal <= 0
            ? 'paid'
            : ((newPaid + newDisc) >= admTotal ? 'paid' : ((newPaid + newDisc) > 0 ? 'partial' : 'unpaid'));

        const annTotal = parseFloat(p.annual_total || 0);
        const directAnnPaid = parseFloat(s.sum_ann_paid || 0);
        const newAnnDisc = parseFloat(s.sum_ann_disc || 0);
        const newAnnStatus = annTotal <= 0
            ? 'paid'
            : ((directAnnPaid + newAnnDisc) >= annTotal ? 'paid' : ((directAnnPaid + newAnnDisc) > 0 ? 'partial' : 'unpaid'));

        await client.query(
            `UPDATE admission_fee_ledger
             SET paid_amount = $1, discount_amount = $2, status = $3,
                 annual_paid = $4, annual_discount = $5, annual_status = $6
             WHERE ledger_id = $7`,
            [newPaid, newDisc, newAdmStatus, directAnnPaid, newAnnDisc, newAnnStatus, p.ledger_id]
        );

        if (p.annual_billed_slip_id) {
            await syncAnnualLedgerFromSlip(client, p.annual_billed_slip_id);
        }

        await client.query('COMMIT');
        res.json({ message: 'Admission fee payment reversed successfully', ledger_id: p.ledger_id });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error reversing admission payment:', err);
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// GET /fee-slips/admission-fees/:ledger_id
router.get('/admission-fees/:ledger_id', async (req, res) => {
    try {
        const ledgerId = parseInt(req.params.ledger_id, 10);
        if (isNaN(ledgerId)) return res.status(400).json({ error: 'Invalid ledger_id' });
        const ledger = await pool.query(`
            SELECT afl.ledger_id, afl.student_id, afl.total_amount, afl.paid_amount, COALESCE(afl.discount_amount, 0) AS discount_amount,
                GREATEST(0, afl.total_amount - afl.paid_amount - COALESCE(afl.discount_amount, 0)) AS remaining_amount, afl.status, afl.admission_date,
                COALESCE(afl.annual_total, 0) AS annual_total,
                COALESCE(afl.annual_paid, 0) AS annual_paid,
                COALESCE(afl.annual_discount, 0) AS annual_discount,
                GREATEST(0, COALESCE(afl.annual_total, 0) - COALESCE(afl.annual_paid, 0) - COALESCE(afl.annual_discount, 0)) AS annual_remaining,
                COALESCE(afl.annual_status, 'paid') AS annual_status,
                afl.annual_billed_slip_id,
                mfs_ann.month AS annual_slip_month,
                mfs_ann.year AS annual_slip_year,
                mfs_ann.status AS annual_slip_status,
                afl.academic_year_id, ay.year_name AS academic_year_name, COALESCE(ay.is_active, TRUE) AS is_active_year,
                s.first_name, s.last_name, s.admission_no, s.father_name, s.father_phone, s.student_mobile, s.monthly_fee, s.family_id, s.status AS student_status,
                c.class_id, c.class_name, sec.section_id, sec.section_name,
                (SELECT afp.payment_date FROM admission_fee_payments afp WHERE afp.ledger_id = afl.ledger_id ORDER BY afp.payment_date DESC, afp.payment_id DESC LIMIT 1) AS last_payment_date,
                (SELECT afp.payment_id FROM admission_fee_payments afp WHERE afp.ledger_id = afl.ledger_id ORDER BY afp.payment_date DESC, afp.payment_id DESC LIMIT 1) AS last_payment_id
            FROM admission_fee_ledger afl
            JOIN students s ON afl.student_id = s.student_id
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            LEFT JOIN academic_years ay ON afl.academic_year_id = ay.id
            LEFT JOIN monthly_fee_slips mfs_ann ON mfs_ann.slip_id = afl.annual_billed_slip_id
            WHERE afl.ledger_id = $1`, [ledgerId]);
        if (ledger.rows.length === 0) return res.status(404).json({ error: 'Admission fee ledger not found' });
        await hydrateAdmissionLedgersMeta(pool, ledger.rows);
        const payments = await pool.query(`SELECT * FROM admission_fee_payments WHERE ledger_id=$1 ORDER BY payment_date DESC, payment_id DESC`, [ledgerId]);
        res.json({ ledger: ledger.rows[0], payments: payments.rows });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /fee-slips/admission-fees/:ledger_id/monthly-fee-action
// Handles standalone Same-Month collection/head addition OR Next-Month scheduling right from Admission Receive modal
router.post('/admission-fees/:ledger_id/monthly-fee-action', async (req, res) => {
    const client = await pool.connect();
    try {
        const ledgerId = parseInt(req.params.ledger_id, 10);
        if (isNaN(ledgerId)) return res.status(400).json({ error: 'Invalid ledger_id' });
        const {
            same_month_items, target_month, target_year,
            next_month_items,
            payment_date, payment_method, received_by, reference_no, notes
        } = req.body;

        const hasSame = Array.isArray(same_month_items) && same_month_items.some(x => (parseFloat(x?.billed_amount) || 0) > 0 || (parseFloat(x?.received_amount) || 0) > 0);
        const hasNext = Array.isArray(next_month_items) && next_month_items.length > 0;
        if (!hasSame && !hasNext) {
            return res.status(400).json({ error: 'Please specify at least one same-month or next-month fee item' });
        }

        await client.query('BEGIN');
        const ledger = await client.query(`
            SELECT afl.*, ay.is_active AS is_year_active, ay.year_name
            FROM admission_fee_ledger afl
            LEFT JOIN academic_years ay ON ay.id = afl.academic_year_id
            WHERE afl.ledger_id = $1
            FOR UPDATE OF afl
        `, [ledgerId]);
        if (ledger.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Admission fee ledger not found' });
        }
        const current = ledger.rows[0];
        if (current.academic_year_id && current.is_year_active === false) {
            await client.query('ROLLBACK');
            return res.status(403).json({
                error: `Fiscal/Academic Year (${current.year_name || 'Closed'}) is closed. Historical records cannot be modified.`
            });
        }

        const result = await applyAdmissionMonthlyFeeActions(client, {
            ledgerRow: current,
            sameMonthItems: same_month_items || [],
            sameTargetMonth: target_month,
            sameTargetYear: target_year,
            nextMonthItems: next_month_items || [],
            paymentDate: payment_date,
            paymentMethod: payment_method,
            receivedBy: received_by,
            referenceNo: reference_no,
            notes
        });

        await client.query('COMMIT');
        const updatedLedgerRes = await pool.query(`
            SELECT afl.*, (afl.total_amount - afl.paid_amount - COALESCE(afl.discount_amount, 0)) AS remaining_amount,
                   COALESCE(afl.annual_total, 0) AS annual_total,
                   COALESCE(afl.annual_paid, 0) AS annual_paid,
                   COALESCE(afl.annual_discount, 0) AS annual_discount,
                   GREATEST(0, COALESCE(afl.annual_total, 0) - COALESCE(afl.annual_paid, 0) - COALESCE(afl.annual_discount, 0)) AS annual_remaining,
                   COALESCE(afl.annual_status, 'paid') AS annual_status,
                   afl.annual_billed_slip_id,
                   mfs_ann.month AS annual_slip_month,
                   mfs_ann.year AS annual_slip_year,
                   mfs_ann.status AS annual_slip_status,
                   s.family_id, s.first_name, s.last_name, s.admission_no, s.monthly_fee, s.class_id,
                   c.class_name, sec.section_name
            FROM admission_fee_ledger afl
            JOIN students s ON s.student_id = afl.student_id
            LEFT JOIN classes c ON s.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            LEFT JOIN monthly_fee_slips mfs_ann ON mfs_ann.slip_id = afl.annual_billed_slip_id
            WHERE afl.ledger_id = $1
        `, [ledgerId]);
        await hydrateAdmissionLedgersMeta(pool, updatedLedgerRes.rows);

        res.status(201).json({
            message: hasSame && hasNext
                ? 'Same-month fee processed & next-month fee scheduled'
                : (hasNext ? 'Fee scheduled for next coming month voucher' : 'Same-month fee processed and linked with Monthly Fee Records'),
            ledger: updatedLedgerRes.rows[0] || null,
            same_month_slip: result.sameMonthSlip,
            created_adjustments: result.createdAdjustments
        });
    } catch (err) {
        await client.query('ROLLBACK');
        const code = err.statusCode || 500;
        if (code >= 500) console.error('Error in monthly-fee-action:', err);
        res.status(code).json({
            error: err.message,
            ...(err.existing_slip_id ? { existing_slip_id: err.existing_slip_id } : {})
        });
    } finally {
        client.release();
    }
});

// POST /fee-slips/admission-fees/:ledger_id/pay
router.post('/admission-fees/:ledger_id/pay', async (req, res) => {
    const client = await pool.connect();
    try {
        const { ledger_id } = req.params;
        const {
            amount_paid, discount_amount,
            annual_amount_paid, annual_discount_amount,
            payment_method, received_by, reference_no, notes, payment_date,
            include_tuition, tuition_amount, tuition_received,
            same_month_items, same_target_month, same_target_year,
            next_month_items
        } = req.body;

        const payVal = parseFloat(amount_paid) || 0;
        const discVal = parseFloat(discount_amount) || 0;
        const annPayVal = parseFloat(annual_amount_paid) || 0;
        const annDiscVal = parseFloat(annual_discount_amount) || 0;
        const tuitionAmt = parseFloat(tuition_amount) || 0;
        const tuitionRec = parseFloat(tuition_received) || 0;

        // Normalize Same-Month items (supports new structured same_month_items[] AND legacy include_tuition)
        const normalizedSameMonth = Array.isArray(same_month_items) && same_month_items.length > 0
            ? same_month_items.filter(x => (parseFloat(x?.billed_amount) || 0) > 0 || (parseFloat(x?.received_amount) || 0) > 0)
            : (include_tuition && (tuitionAmt > 0 || tuitionRec > 0)
                ? [{ head_id: null, head_name: 'Tuition Fee', billed_amount: tuitionAmt, received_amount: tuitionRec, note: 'Added upfront during Admission' }]
                : []);

        const hasSameMonthAction = normalizedSameMonth.length > 0;
        const hasNextMonthAction = Array.isArray(next_month_items) && next_month_items.length > 0;

        if (
            payVal < 0 || discVal < 0 || annPayVal < 0 || annDiscVal < 0 ||
            (payVal === 0 && discVal === 0 && annPayVal === 0 && annDiscVal === 0 && !hasSameMonthAction && !hasNextMonthAction)
        ) {
            return res.status(400).json({ error: 'Payment, discount, or monthly fee action amount must be greater than 0' });
        }

        await client.query('BEGIN');
        const ledger = await client.query(`
            SELECT afl.*, ay.is_active AS is_year_active, ay.year_name 
            FROM admission_fee_ledger afl
            LEFT JOIN academic_years ay ON ay.id = afl.academic_year_id
            WHERE afl.ledger_id=$1 
            FOR UPDATE OF afl
        `, [ledger_id]);
        if (ledger.rows.length === 0) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Admission fee ledger not found' }); }

        const current = ledger.rows[0];

        // Fiscal Year Lock
        if (current.academic_year_id && current.is_year_active === false) {
            await client.query('ROLLBACK');
            return res.status(403).json({
                error: `Fiscal/Academic Year (${current.year_name || 'Closed'}) is closed. Payments cannot be collected on historical admission records.`
            });
        }

        if (current.annual_billed_slip_id && (annPayVal > 0 || annDiscVal > 0)) {
            await client.query('ROLLBACK');
            return res.status(400).json({
                error: `Annual Fee is already billed onto monthly voucher #${current.annual_billed_slip_id}. Please collect it via Collect Fee.`
            });
        }

        const oldPaid = parseFloat(current.paid_amount) || 0;
        const oldDisc = parseFloat(current.discount_amount) || 0;
        const total = parseFloat(current.total_amount) || 0;

        const newPaid = oldPaid + payVal;
        const newDisc = oldDisc + discVal;
        const totalCleared = newPaid + newDisc;
        const remaining = total - totalCleared;

        if (remaining < 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: `Admission Fee overpayment/overdiscount not allowed. Remaining: Rs. ${(total - oldPaid - oldDisc).toFixed(0)}` });
        }

        const oldAnnPaid = parseFloat(current.annual_paid) || 0;
        const oldAnnDisc = parseFloat(current.annual_discount) || 0;
        const annTotal = parseFloat(current.annual_total) || 0;
        const newAnnPaid = oldAnnPaid + annPayVal;
        const newAnnDisc = oldAnnDisc + annDiscVal;
        const annRemaining = annTotal - (newAnnPaid + newAnnDisc);

        if (annRemaining < 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: `Annual Fee overpayment/overdiscount not allowed. Remaining: Rs. ${(annTotal - oldAnnPaid - oldAnnDisc).toFixed(0)}` });
        }

        const newStatus = total <= 0 ? 'paid' : (remaining <= 0 ? 'paid' : (totalCleared > 0 ? 'partial' : 'unpaid'));
        const newAnnStatus = annTotal <= 0 ? 'paid' : (annRemaining <= 0 ? 'paid' : ((newAnnPaid + newAnnDisc) > 0 ? 'partial' : 'unpaid'));
        const effectivePayDate = payment_date ? pktDateStr(payment_date) : pktDateStr();

        let paymentId = null;
        if (payVal > 0 || discVal > 0 || annPayVal > 0 || annDiscVal > 0) {
            const insertRes = await client.query(`
                INSERT INTO admission_fee_payments (ledger_id, amount_paid, discount_amount, annual_amount_paid, annual_discount_amount, payment_date, payment_method, received_by, reference_no, notes, academic_year_id) 
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING payment_id
            `, [ledger_id, payVal, discVal, annPayVal, annDiscVal, effectivePayDate, payment_method || 'cash', received_by, reference_no, notes, current.academic_year_id || null]);
            paymentId = insertRes.rows[0]?.payment_id || null;

            await client.query(`
                UPDATE admission_fee_ledger 
                SET paid_amount=$1, discount_amount=$2, status=$3,
                    annual_paid=$4, annual_discount=$5, annual_status=$6
                WHERE ledger_id=$7
            `, [newPaid, newDisc, newStatus, newAnnPaid, newAnnDisc, newAnnStatus, ledger_id]);
        }

        // Process Same-Month Monthly/Fee Head Collection & Next-Month Scheduling atomically
        const monthlyActionRes = await applyAdmissionMonthlyFeeActions(client, {
            ledgerRow: current,
            sameMonthItems: normalizedSameMonth,
            sameTargetMonth: same_target_month,
            sameTargetYear: same_target_year,
            nextMonthItems: Array.isArray(next_month_items) ? next_month_items : [],
            paymentDate: effectivePayDate,
            paymentMethod: payment_method,
            receivedBy: received_by,
            referenceNo: reference_no,
            notes
        });

        await client.query('COMMIT');
        const updatedLedgerRes = await pool.query(`
            SELECT afl.*, (afl.total_amount - afl.paid_amount - COALESCE(afl.discount_amount, 0)) AS remaining_amount,
                   COALESCE(afl.annual_total, 0) AS annual_total,
                   COALESCE(afl.annual_paid, 0) AS annual_paid,
                   COALESCE(afl.annual_discount, 0) AS annual_discount,
                   GREATEST(0, COALESCE(afl.annual_total, 0) - COALESCE(afl.annual_paid, 0) - COALESCE(afl.annual_discount, 0)) AS annual_remaining,
                   COALESCE(afl.annual_status, 'paid') AS annual_status,
                   afl.annual_billed_slip_id,
                   s.family_id, s.first_name, s.last_name, s.admission_no, s.monthly_fee, s.class_id
            FROM admission_fee_ledger afl
            JOIN students s ON s.student_id = afl.student_id
            WHERE afl.ledger_id = $1
        `, [ledger_id]);
        await hydrateAdmissionLedgersMeta(pool, updatedLedgerRes.rows);

        res.json({
            message: 'Payment recorded successfully',
            payment_id: paymentId,
            ledger: updatedLedgerRes.rows[0],
            same_month_slip: monthlyActionRes.sameMonthSlip,
            created_adjustments: monthlyActionRes.createdAdjustments
        });
    } catch (err) {
        await client.query('ROLLBACK');
        const code = err.statusCode || 500;
        if (code >= 500) console.error('Error during admission fee payment:', err);
        res.status(code).json({
            error: err.message,
            ...(err.existing_slip_id ? { existing_slip_id: err.existing_slip_id } : {})
        });
    } finally {
        client.release();
    }
});
// ============================================================
// PRINT QUEUE family-grouped vouchers with print tracking
// GET /fee-slips/print-queue?month=&year=&class_id=&academic_year_id=
// ============================================================
router.get('/print-queue', async (req, res) => {
    const { month, year, class_id, academic_year_id } = req.query;
    if (!month || !year) return res.status(400).json({ error: 'month and year required' });
    try {
        const activeYear = await getActiveAcademicYear(pool);
        const mArr = month.split(',').map(Number);
        const params = [mArr, year];
        let yearFilter = '';
        if (academic_year_id && academic_year_id !== 'all') {
            params.push(academic_year_id);
            yearFilter = `AND mfs.academic_year_id = $${params.length}`;
        } else if (!academic_year_id && activeYear) {
            params.push(activeYear.id);
            yearFilter = `AND (mfs.academic_year_id = $${params.length} OR mfs.academic_year_id IS NULL)`;
        }

        // Fetch all slips for this month/year with student + class info + line items
        const result = await pool.query(`
            SELECT mfs.slip_id, mfs.student_id, mfs.family_id, mfs.class_id,
                   mfs.total_amount, mfs.paid_amount, mfs.status, mfs.due_date, mfs.issue_date,
                   mfs.is_printed, mfs.printed_at, mfs.is_family_slip, mfs.academic_year_id,
                   ay.year_name AS academic_year_name, COALESCE(ay.is_active, TRUE) AS is_active_year,
                   s.first_name, s.last_name, s.admission_no, s.monthly_fee, s.father_name, s.family_id AS s_family_id,
                   sc.class_name, sc.class_id AS c_class_id, sec.section_name,
                   COALESCE(JSON_AGG(
                       JSON_BUILD_OBJECT(
                           'item_id', sli.item_id,
                           'head_id', sli.head_id,
                           'head_name', sli.head_name,
                           'amount', sli.amount,
                           'note', sli.note,
                           'is_carried_forward', sli.is_carried_forward,
                           'head_type', fh.head_type
                       )
                       ORDER BY sli.item_id
                   ) FILTER (WHERE sli.item_id IS NOT NULL), '[]') AS line_items
            FROM monthly_fee_slips mfs
            JOIN students s ON mfs.student_id = s.student_id       
            LEFT JOIN classes sc ON s.class_id = sc.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            LEFT JOIN academic_years ay ON mfs.academic_year_id = ay.id
            LEFT JOIN slip_line_items sli ON mfs.slip_id = sli.slip_id
            LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
            WHERE mfs.year = $2
              AND (
                    mfs.months_list = $1::int[]
                    OR (mfs.months_list IS NULL AND mfs.month = ALL($1::int[]) AND cardinality($1::int[]) = 1)
                  )
              ${yearFilter}
            GROUP BY mfs.slip_id, mfs.student_id, mfs.family_id, mfs.class_id,
                     mfs.total_amount, mfs.paid_amount, mfs.status, mfs.due_date, mfs.issue_date,
                     mfs.is_printed, mfs.printed_at, mfs.is_family_slip, mfs.academic_year_id,
                     ay.year_name, ay.is_active,
                     s.first_name, s.last_name, s.admission_no, s.monthly_fee, s.father_name, s.family_id, s.status,
                     sc.class_name, sc.class_id, sec.section_name
            ORDER BY s.family_id NULLS LAST, sc.class_id DESC NULLS LAST, s.first_name
        `, params);

        const allSlips = result.rows;
        await attachClassExamCollections(allSlips, pool);

        // Pre-calculate pending months count for all families and solo students in active session
        const printMonths = mArr.map(Number).filter(n => !isNaN(n));
        const printYear = parseInt(year, 10);
        const pendingMonthFilter = printMonths.length > 0 && !isNaN(printYear)
            ? `AND NOT (mfs.year = ${printYear} AND mfs.month = ANY(ARRAY[${printMonths.join(',')}]::int[]))`
            : '';
        const pendingMonthsRes = await pool.query(`
            SELECT mfs.family_id, mfs.student_id, COUNT(DISTINCT mfs.month) AS pending_months_count
            FROM monthly_fee_slips mfs
            WHERE mfs.status IN ('unpaid', 'partial')
              ${pendingMonthFilter}
              ${academic_year_id && academic_year_id !== 'all' ? `AND mfs.academic_year_id = ${parseInt(academic_year_id)}` : (activeYear ? `AND (mfs.academic_year_id = ${activeYear.id} OR mfs.academic_year_id IS NULL)` : '')}
            GROUP BY mfs.family_id, mfs.student_id
        `);
        const famPendingMap = {};
        const stuPendingMap = {};
        for (const r of pendingMonthsRes.rows) {
            const cnt = parseInt(r.pending_months_count, 10) || 0;
            if (r.student_id) stuPendingMap[r.student_id] = cnt;
            if (r.family_id) famPendingMap[r.family_id] = Math.max(famPendingMap[r.family_id] || 0, cnt);
        }

        // Group by family_id
        const familyMap = {};
        const soloSlips = [];
        for (const slip of allSlips) {
            // Use is_family_slip flag a student can have family_id but still get an individual slip
            // if they were the only active family member at generation time
            if (!slip.is_family_slip) {
                soloSlips.push(slip);
            } else {
                if (!familyMap[slip.family_id]) familyMap[slip.family_id] = [];
                familyMap[slip.family_id].push(slip);
            }
        }

        const vouchers = [];

        // Individual vouchers
        for (const slip of soloSlips) {
            const pCount = stuPendingMap[slip.student_id] || 0;
            vouchers.push({
                voucher_type: 'individual',
                primary: slip,
                siblings: [],
                family_id: slip.family_id || null,
                total_family_amount: parseFloat(slip.total_amount),
                total_paid: parseFloat(slip.paid_amount),
                is_printed: !!slip.is_printed,
                slip_ids: [slip.slip_id],
                family_members: [],
                pending_months_count: pCount
            });
        }

        const getClassRank = (className, classId) => getClassSeniorityRank(className, classId);

        const compareSections = (secA, secB) => {
            const sA = (secA || '').toString().trim().toLowerCase();
            const sB = (secB || '').toString().trim().toLowerCase();
            if (!sA && !sB) return 0;
            if (!sA) return 1;
            if (!sB) return -1;
            return sA.localeCompare(sB, undefined, { sensitivity: 'base' });
        };

        // Family members in one query (same ANY($1) pattern as the slips list endpoint)
        const familyIds = Object.keys(familyMap);
        const membersMap = {};
        if (familyIds.length > 0) {
            const membersResult = await pool.query(
                `SELECT s.student_id, s.first_name, s.last_name, s.father_name, s.family_id, s.status,
                        c.class_name, c.class_id, sec.section_name
                 FROM students s
                 LEFT JOIN classes c ON s.class_id = c.class_id
                 LEFT JOIN sections sec ON s.section_id = sec.section_id
                 WHERE s.family_id = ANY($1) AND s.status = 'Active'`,
                [familyIds]
            );
            for (const m of membersResult.rows) {
                if (!membersMap[m.family_id]) membersMap[m.family_id] = [];
                membersMap[m.family_id].push(m);
            }
        }

        // Family vouchers primary = student in highest class, then earlier section
        for (const [fid, slips] of Object.entries(familyMap)) {
            slips.sort((a, b) => {
                const rankA = getClassRank(a.class_name, a.c_class_id || a.class_id);
                const rankB = getClassRank(b.class_name, b.c_class_id || b.class_id);
                if (rankA !== rankB) return rankB - rankA;

                const secComp = compareSections(a.section_name, b.section_name);
                if (secComp !== 0) return secComp;

                return (a.first_name || '').localeCompare(b.first_name || '');
            });
            let primary = slips[0];
            const siblings = slips.slice(1);

            const sortedMembers = (membersMap[fid] || []).sort((a, b) => {
                const rankA = getClassRank(a.class_name, a.class_id);
                const rankB = getClassRank(b.class_name, b.class_id);
                if (rankA !== rankB) return rankB - rankA;
                const secComp = compareSections(a.section_name, b.section_name);
                if (secComp !== 0) return secComp;
                return (a.first_name || '').localeCompare(b.first_name || '');
            });

            const activeLeadMember = sortedMembers.find(m => (m.status || 'Active').toLowerCase() === 'active') || sortedMembers[0];
            if (activeLeadMember && (primary.student_id !== activeLeadMember.student_id || (primary.student_status || '').toLowerCase() !== 'active')) {
                primary = {
                    ...primary,
                    student_id: activeLeadMember.student_id,
                    first_name: activeLeadMember.first_name,
                    last_name: activeLeadMember.last_name,
                    admission_no: activeLeadMember.admission_no || primary.admission_no,
                    class_name: activeLeadMember.class_name,
                    c_class_id: activeLeadMember.class_id,
                    class_id: activeLeadMember.class_id,
                    section_name: activeLeadMember.section_name || primary.section_name
                };
            }

            const pCount = famPendingMap[fid] || 0;
            vouchers.push({
                voucher_type: 'family',
                family_id: fid,
                primary,
                siblings,
                total_family_amount: slips.reduce((s, x) => s + parseFloat(x.total_amount), 0),
                total_paid: slips.reduce((s, x) => s + parseFloat(x.paid_amount), 0),
                is_printed: slips.every(s => s.is_printed),
                partial_printed: slips.some(s => s.is_printed) && !slips.every(s => s.is_printed),
                slip_ids: slips.map(s => s.slip_id),
                family_members: sortedMembers,
                pending_months_count: pCount
            });
        }

        // If class_id filter: show vouchers where primary OR any family member is in this class
        // Track students in this class whose primary is in a DIFFERENT class (cross-class family)
        let filteredVouchers = vouchers;
        let coveredStudents = [];
        if (class_id) {
            filteredVouchers = vouchers.filter(v => {
                if (v.voucher_type === 'family') {
                    // Show family voucher in ANY class that has a member
                    return v.family_members?.some(
                        m => m.class_id?.toString() === class_id.toString()
                    ) || v.primary.class_id?.toString() === class_id.toString();
                }
                return v.primary.class_id?.toString() === class_id.toString();
            });
            // Covered students: family members in this class whose PRIMARY is in a different class
            for (const v of vouchers) {
                if (v.voucher_type === 'family' && v.primary.class_id?.toString() !== class_id.toString()) {
                    const inThisClass = (v.family_members || []).filter(
                        m => m.class_id?.toString() === class_id.toString()
                    );
                    for (const m of inThisClass) {
                        coveredStudents.push({ ...m, covered_by: v.primary });
                    }
                }
            }
        }

        // Sort: highest class → section A–Z → name (same order as collect)
        filteredVouchers.sort((a, b) => {
            const rankA = getClassRank(a.primary.class_name, a.primary.c_class_id || a.primary.class_id);
            const rankB = getClassRank(b.primary.class_name, b.primary.c_class_id || b.primary.class_id);
            if (rankA !== rankB) return rankB - rankA;

            const secComp = compareSections(a.primary.section_name, b.primary.section_name);
            if (secComp !== 0) return secComp;

            const nameA = `${a.primary.first_name || ''} ${a.primary.last_name || ''}`.trim().toLowerCase();
            const nameB = `${b.primary.first_name || ''} ${b.primary.last_name || ''}`.trim().toLowerCase();
            return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
        });

        res.json({
            vouchers: filteredVouchers,
            covered_students: coveredStudents,
            stats: {
                total_vouchers: filteredVouchers.length,
                printed: filteredVouchers.filter(v => v.is_printed).length,
                pending: filteredVouchers.filter(v => !v.is_printed).length,
                family_vouchers: filteredVouchers.filter(v => v.voucher_type === 'family').length,
            }
        });
    } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
});

// POST /fee-slips/mark-printed
router.post('/mark-printed', async (req, res) => {
    try {
        const { slip_ids } = req.body;
        if (!slip_ids || slip_ids.length === 0) return res.status(400).json({ error: 'slip_ids required' });
        await pool.query(
            `UPDATE monthly_fee_slips SET is_printed = TRUE, printed_at = NOW() WHERE slip_id = ANY($1)`,
            [slip_ids]
        );
        res.json({ message: `${slip_ids.length} slip(s) marked as printed` });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// MONTHLY SLIP DETAIL & PAYMENT after /admission-fees
// ============================================================

// DELETE /fee-slips/pending-adjustments/:adjustment_id
router.delete('/pending-adjustments/:adjustment_id', async (req, res) => {
    try {
        const adjustmentId = parseInt(req.params.adjustment_id, 10);
        if (isNaN(adjustmentId)) {
            return res.status(400).json({ error: 'Invalid adjustment_id' });
        }
        const delRes = await pool.query(
            `DELETE FROM pending_family_adjustments
             WHERE adjustment_id = $1 AND status = 'pending'
             RETURNING *`,
            [adjustmentId]
        );
        if (delRes.rows.length === 0) {
            return res.status(404).json({ error: 'Pending adjustment not found or already applied' });
        }
        res.json({
            message: 'Pending extra charge cancelled successfully',
            deleted: delRes.rows[0]
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /fee-slips/:id
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const slip = await pool.query(`
            SELECT mfs.*, ay.year_name AS academic_year_name, COALESCE(ay.is_active, TRUE) AS is_active_year,
                   s.first_name, s.last_name, s.admission_no, s.father_name, s.father_phone, c.class_name, sec.section_name, s.category,
                   s.status AS student_status, s.family_id AS student_family_id
            FROM monthly_fee_slips mfs
            JOIN students s ON mfs.student_id = s.student_id
            LEFT JOIN classes c ON mfs.class_id = c.class_id
            LEFT JOIN sections sec ON s.section_id = sec.section_id
            LEFT JOIN academic_years ay ON mfs.academic_year_id = ay.id
            WHERE mfs.slip_id = $1`, [id]);
        if (slip.rows.length === 0) return res.status(404).json({ error: 'Slip not found' });
        const items = await pool.query(
            `SELECT sli.*, fh.head_type,
                    (SELECT MAX(fph.fine_after_day)
                     FROM fee_plan_heads fph
                     WHERE fph.head_id = sli.head_id AND fph.fine_after_day > 0) AS fine_after_day
             FROM slip_line_items sli
             LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
             WHERE sli.slip_id = $1
             ORDER BY sli.item_id`,
            [id]
        );
        const payments = await pool.query('SELECT * FROM fee_payments WHERE slip_id=$1 ORDER BY payment_date DESC, payment_id DESC', [id]);
        const r = slip.rows[0];
        r.line_items = items.rows;
        await attachClassExamCollections([r], pool);
        items.rows = r.line_items;

        let familyMembers = [];
        if (r.is_family_slip && r.family_id) {
            const fmRes = await pool.query(
                `SELECT s.student_id, s.first_name, s.last_name, s.admission_no, s.category, s.status, s.father_name,
                        c.class_name, c.class_id, sec.section_name
                 FROM students s
                 LEFT JOIN classes c ON s.class_id = c.class_id
                 LEFT JOIN sections sec ON s.section_id = sec.section_id
                 WHERE s.family_id = $1 AND s.status = 'Active'
                 ORDER BY 
                     CASE 
                         WHEN c.class_name ~ '^[0-9]+' THEN CAST(SUBSTRING(c.class_name FROM '^[0-9]+') AS INTEGER)
                         WHEN c.class_name ILIKE '%Class 10%' OR c.class_name ILIKE '%10%' THEN 10
                         WHEN c.class_name ILIKE '%Class 9%' OR c.class_name ILIKE '%9%' THEN 9
                         WHEN c.class_name ILIKE '%Class 8%' OR c.class_name ILIKE '%8%' THEN 8
                         WHEN c.class_name ILIKE '%Class 7%' OR c.class_name ILIKE '%7%' THEN 7
                         WHEN c.class_name ILIKE '%Class 6%' OR c.class_name ILIKE '%6%' THEN 6
                         WHEN c.class_name ILIKE '%Class 5%' OR c.class_name ILIKE '%5%' THEN 5
                         WHEN c.class_name ILIKE '%Class 4%' OR c.class_name ILIKE '%4%' THEN 4
                         WHEN c.class_name ILIKE '%Class 3%' OR c.class_name ILIKE '%3%' THEN 3
                         WHEN c.class_name ILIKE '%Class 2%' OR c.class_name ILIKE '%2%' THEN 2
                         WHEN c.class_name ILIKE '%Class 1%' OR c.class_name ILIKE '%1%' THEN 1
                         WHEN c.class_name ILIKE '%Prep%' OR c.class_name ILIKE '%KG%' THEN 0
                         WHEN c.class_name ILIKE '%Nursery%' THEN -1
                         WHEN c.class_name ILIKE '%Reception%' OR c.class_name ILIKE '%Play%' THEN -2
                         ELSE COALESCE(c.class_id, 0)
                     END DESC, c.class_id DESC, s.first_name ASC`,
                [r.family_id]
            );
            familyMembers = fmRes.rows;

            if (familyMembers.length > 0 && (r.student_status || '').toLowerCase() !== 'active') {
                const activeLead = familyMembers[0];
                r.student_id = activeLead.student_id;
                r.first_name = activeLead.first_name;
                r.last_name = activeLead.last_name;
                r.admission_no = activeLead.admission_no;
                r.class_name = activeLead.class_name;
                r.class_id = activeLead.class_id;
                if (activeLead.section_name) r.section_name = activeLead.section_name;
                if (activeLead.father_name) r.father_name = activeLead.father_name;
            }
        }
        r.is_trusted = r.family_id
            ? evaluateMembersTrusted(familyMembers, r.category)
            : evaluateMembersTrusted([], r.category);
        r.family_members = familyMembers;

        if (r.is_trusted) {
            const nonTuitionHeads = items.rows.filter(item => !isTrustedExemptHead(item.head_name));
            const payableTotal = nonTuitionHeads.reduce((sum, item) => sum + parseFloat(item.amount || 0), 0);
            r.total_amount = payableTotal;
            const slipPaid = parseFloat(r.paid_amount || 0);
            const slipAdv = parseFloat(r.advance_adjusted || 0);
            if (payableTotal <= 0) {
                r.status = 'satteled';
            } else {
                r.status = slipPaid >= payableTotal ? 'paid' : (slipPaid > 0 || slipAdv > 0) ? 'partial' : 'unpaid';
            }
        } else if ((r.status || '').toLowerCase() === 'unpaid' && parseFloat(r.advance_adjusted || 0) > 0 && parseFloat(r.total_amount || 0) > parseFloat(r.paid_amount || 0)) {
            r.status = 'partial';
        }

        let advance_balance = 0;
        if (r.family_id) {
            const famAdv = await pool.query('SELECT advance_balance FROM families WHERE family_id = $1', [r.family_id]);
            advance_balance = parseFloat(famAdv.rows[0]?.advance_balance || 0);
        } else if (r.student_id) {
            const stdAdv = await pool.query('SELECT advance_balance FROM students WHERE student_id = $1', [r.student_id]);
            advance_balance = parseFloat(stdAdv.rows[0]?.advance_balance || 0);
        }
        r.advance_balance = advance_balance;

        const effectiveFamilyId = r.family_id || r.student_family_id || null;
        const memberIdList = [...new Set([r.student_id, ...(familyMembers || []).map(m => m.student_id)].filter(Boolean))];
        let pendingAdjustments = [];
        if (effectiveFamilyId || memberIdList.length > 0) {
            const pAdjRes = await pool.query(
                `SELECT pfa.*, s.first_name AS target_first_name, s.last_name AS target_last_name
                 FROM pending_family_adjustments pfa
                 LEFT JOIN students s ON s.student_id = pfa.student_id
                 WHERE pfa.status = 'pending'
                   AND (
                       ($1::varchar IS NOT NULL AND pfa.family_id = $1)
                       OR pfa.student_id = ANY($2::int[])
                   )
                 ORDER BY pfa.target_year ASC NULLS LAST, pfa.target_month ASC NULLS LAST, pfa.adjustment_id ASC`,
                [effectiveFamilyId, memberIdList]
            );
            pendingAdjustments = pAdjRes.rows;
        }
        r.pending_adjustments = pendingAdjustments;

        res.json({
            ...r,
            slip: { ...r, line_items: items.rows, payments: payments.rows, pending_adjustments: pendingAdjustments },
            line_items: items.rows,
            payments: payments.rows,
            pending_adjustments: pendingAdjustments
        });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /fee-slips/:id/pay
router.post('/:id/pay', async (req, res) => {
    const client = await pool.connect();
    try {
        const { id } = req.params;
        const { amount_paid, payment_method, received_by, reference_no, notes, payment_date, head_breakdown, is_printed, waived_item_ids } = req.body;
        await client.query('BEGIN');
        const slip = await client.query(`
            SELECT mfs.*, ay.year_name, ay.is_active AS is_year_active 
            FROM monthly_fee_slips mfs
            LEFT JOIN academic_years ay ON ay.id = mfs.academic_year_id
            WHERE mfs.slip_id = $1 
            FOR UPDATE OF mfs
        `, [id]);
        if (slip.rows.length === 0) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Slip not found' }); }

        const cur = slip.rows[0];

        // Fiscal Year Lock
        if (cur.academic_year_id && cur.is_year_active === false) {
            await client.query('ROLLBACK');
            return res.status(403).json({
                error: `Fiscal/Academic Year (${cur.year_name || 'Closed'}) is closed. Payments cannot be collected on historical closed session slips.`
            });
        }

        // Process any waived line items (e.g. Late Fine Wave-off)
        let totalWaivedAmount = 0;
        if (waived_item_ids && Array.isArray(waived_item_ids) && waived_item_ids.length > 0) {
            for (const wId of waived_item_ids) {
                const wRes = await client.query(
                    `SELECT item_id, amount, paid_amount FROM slip_line_items WHERE item_id = $1 AND slip_id = $2 FOR UPDATE`,
                    [wId, id]
                );
                if (wRes.rows.length > 0) {
                    const row = wRes.rows[0];
                    const remaining = Math.max(0, parseFloat(row.amount) - parseFloat(row.paid_amount));
                    if (remaining > 0) {
                        totalWaivedAmount += remaining;
                        await client.query(
                            `UPDATE slip_line_items 
                             SET is_waived = TRUE, 
                                 waived_at = NOW(),
                                 amount = paid_amount,
                                 note = CASE WHEN note IS NULL OR note = '' THEN 'Waived off' ELSE note || ' (Waived off)' END
                             WHERE item_id = $1 AND slip_id = $2`,
                            [wId, id]
                        );
                    }
                }
            }
        }

        const stuCatRes = await client.query(`SELECT s.category, s.family_id FROM students s WHERE s.student_id = $1`, [cur.student_id]);
        let isTrustedSlip = false;
        if (cur.is_family_slip && cur.family_id) {
            const fmRes = await client.query(`SELECT category, status FROM students WHERE family_id = $1`, [cur.family_id]);
            isTrustedSlip = evaluateMembersTrusted(fmRes.rows, stuCatRes.rows[0]?.category || '');
        } else {
            isTrustedSlip = evaluateMembersTrusted([], stuCatRes.rows[0]?.category || '');
        }

        let effectiveTotal = parseFloat(cur.total_amount);
        if (isTrustedSlip) {
            const itemsRes = await client.query(`SELECT head_name, amount FROM slip_line_items WHERE slip_id = $1`, [id]);
            const nonTuitionSum = itemsRes.rows
                .filter(item => !isTrustedExemptHead(item.head_name))
                .reduce((s, it) => s + parseFloat(it.amount || 0), 0);
            effectiveTotal = nonTuitionSum;
        }

        // Check any class exam fee collections for this slip / student / family
        const efcPayRes = await client.query(`
            SELECT COALESCE(SUM(efc.amount), 0) AS total_class_collected
            FROM exam_fee_collections efc
            JOIN students s ON s.student_id = efc.student_id
            WHERE efc.collection_source = 'Class'
              AND (
                  efc.fee_slip_id = $1
                  OR (
                      ($2::bool = TRUE AND s.family_id IS NOT NULL AND s.family_id = $3)
                      OR s.student_id = $4
                  )
              )
              AND ($5::int IS NULL OR efc.month = $5 OR efc.month = ANY($6::int[]))
              AND ($7::int IS NULL OR efc.year = $7 OR ($8::int IS NOT NULL AND efc.academic_year_id = $8))
        `, [id, cur.is_family_slip, cur.family_id, cur.student_id, cur.month, cur.months_list || (cur.month ? [cur.month] : []), cur.year, cur.academic_year_id]);

        const classExamTotal = parseFloat(efcPayRes.rows[0]?.total_class_collected || 0);
        const alreadyDeducted = parseFloat(cur.class_exam_deducted || 0);
        const unappliedExamDeduction = Math.max(0, classExamTotal - alreadyDeducted);

        if (unappliedExamDeduction > 0) {
            effectiveTotal = Math.max(0, effectiveTotal - unappliedExamDeduction);

            // Deduct unapplied exam amount from slip_line_items for exam head
            await client.query(`
                UPDATE slip_line_items
                SET amount = GREATEST(0, amount - $1),
                    class_exam_deducted = COALESCE(class_exam_deducted, 0) + $1,
                    note = CASE
                        WHEN note IS NULL OR note = '' THEN $2
                        ELSE note || ' (' || $2 || ')'
                    END
                WHERE slip_id = $3
                  AND (head_name ILIKE '%exam%' OR head_name ILIKE '%paper fund%')
            `, [unappliedExamDeduction, `PKR ${unappliedExamDeduction} collected in class`, id]);

            // Link fee_slip_id in exam_fee_collections for any unlinked records
            await client.query(`
                UPDATE exam_fee_collections efc
                SET fee_slip_id = $1
                FROM students s
                WHERE s.student_id = efc.student_id
                  AND efc.fee_slip_id IS NULL
                  AND efc.collection_source = 'Class'
                  AND (
                      ($2::bool = TRUE AND s.family_id IS NOT NULL AND s.family_id = $3)
                      OR s.student_id = $4
                  )
                  AND ($5::int IS NULL OR efc.month = $5 OR efc.month = ANY($6::int[]))
                  AND ($7::int IS NULL OR efc.year = $7 OR ($8::int IS NOT NULL AND efc.academic_year_id = $8))
            `, [id, cur.is_family_slip, cur.family_id, cur.student_id, cur.month, cur.months_list || (cur.month ? [cur.month] : []), cur.year, cur.academic_year_id]);
        }

        const prevPaid = parseFloat(cur.paid_amount);
        const paidNow = parseFloat(amount_paid || 0);
        let total = Math.max(0, effectiveTotal - totalWaivedAmount);

        // Optional: Apply available advance wallet credit to reduce slip total
        let advanceUsed = 0;
        if (req.body.apply_advance) {
            let availableAdv = 0;
            if (cur.family_id) {
                const aRes = await client.query('SELECT COALESCE(advance_balance, 0) AS adv FROM families WHERE family_id = $1', [cur.family_id]);
                availableAdv = parseFloat(aRes.rows[0]?.adv || 0);
            } else if (cur.student_id) {
                const aRes = await client.query('SELECT COALESCE(advance_balance, 0) AS adv FROM students WHERE student_id = $1', [cur.student_id]);
                availableAdv = parseFloat(aRes.rows[0]?.adv || 0);
            }
            if (availableAdv > 0) {
                const dueOnSlip = Math.max(0, total - prevPaid - paidNow);
                advanceUsed = parseFloat(Math.min(availableAdv, dueOnSlip).toFixed(2));
                if (advanceUsed > 0) {
                    if (cur.family_id) {
                        await client.query('UPDATE families SET advance_balance = GREATEST(0, advance_balance - $1) WHERE family_id = $2', [advanceUsed, cur.family_id]);
                    } else if (cur.student_id) {
                        await client.query('UPDATE students SET advance_balance = GREATEST(0, advance_balance - $1) WHERE student_id = $2', [advanceUsed, cur.student_id]);
                    }
                    await client.query('UPDATE monthly_fee_slips SET advance_adjusted = COALESCE(advance_adjusted, 0) + $1 WHERE slip_id = $2', [advanceUsed, id]);
                    await client.query(`
                        INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, is_carried_forward, note)
                        VALUES ($1, NULL, 'Advance Fee Adjusted', $2, FALSE, 'Adjusted from advance wallet during collection')
                    `, [id, -advanceUsed]);
                    total = Math.max(0, total - advanceUsed);
                }
            }
        }

        const slipRemaining = Math.max(0, total - prevPaid);
        let advanceSurplus = 0;
        let newPaid = prevPaid + paidNow;
        if (paidNow > slipRemaining && slipRemaining >= 0) {
            advanceSurplus = parseFloat((paidNow - slipRemaining).toFixed(2));
            newPaid = total;
        }
        const totalAdvAdjustedOnSlip = (parseFloat(cur.advance_adjusted || 0) || 0) + advanceUsed;
        const newStatus = total <= 0 ? 'satteled' : (newPaid >= total ? 'paid' : (newPaid > 0 || totalAdvAdjustedOnSlip > 0) ? 'partial' : 'unpaid');

        // If there is advance surplus, credit it to family or student advance_balance
        if (advanceSurplus > 0) {
            if (cur.family_id) {
                await client.query(
                    `UPDATE families SET advance_balance = COALESCE(advance_balance, 0) + $1 WHERE family_id = $2`,
                    [advanceSurplus, cur.family_id]
                );
            } else if (cur.student_id) {
                await client.query(
                    `UPDATE students SET advance_balance = COALESCE(advance_balance, 0) + $1 WHERE student_id = $2`,
                    [advanceSurplus, cur.student_id]
                );
            }
        }

        // Record the payment itself with academic_year_id if money was paid
        if (paidNow > 0) {
            await client.query(
                `INSERT INTO fee_payments (slip_id,amount_paid,advance_surplus,payment_date,payment_method,received_by,reference_no,notes,is_printed,academic_year_id)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
                [id, paidNow, advanceSurplus, payment_date || pktDateStr(), payment_method || 'cash', received_by, reference_no, notes, is_printed ? true : false, cur.academic_year_id || null]
            );
        }
        const updated = await client.query(
            `UPDATE monthly_fee_slips 
             SET total_amount=$1, 
                 paid_amount=$2, 
                 status=$3,
                 class_exam_deducted = COALESCE(class_exam_deducted, 0) + $4
             WHERE slip_id=$5 
             RETURNING *`,
            [total, newPaid, newStatus, unappliedExamDeduction, id]
        );

        // Dispatch notification to Family Unit & Staff with fees.collect permission
        try {
            const { createNotification, notifyPermission, getFamilyLeadStudent } = require('../utils/notify');
            const slipObj = updated.rows[0];
            if (slipObj) {
                const stuRes = await client.query(`SELECT CONCAT(first_name, ' ', last_name) AS full_name, family_id FROM students WHERE student_id = $1`, [slipObj.student_id]);
                const stuName = stuRes.rows[0]?.full_name || 'Student';
                const famId = slipObj.family_id || stuRes.rows[0]?.family_id;

                // Fetch active lead student representing the family
                const leadStudent = await getFamilyLeadStudent(client, famId);
                const recipientName = leadStudent?.full_name || stuName;
                const recipientStudentId = leadStudent?.student_id || slipObj.student_id;

                // 1. Direct family receipt addressed to family lead student
                await createNotification({
                    familyId: famId,
                    studentId: recipientStudentId,
                    role: 'student',
                    type: 'fee_payment',
                    title: 'Fee Payment Received 💳',
                    message: `Payment of PKR ${parseFloat(paidNow).toLocaleString('en-PK')} received for ${recipientName} (Family ID: ${famId || 'N/A'}). Status: ${newStatus.toUpperCase()}.`,
                    link: '/',
                    clientOrPool: client
                });

                // 2. Operational alert to staff with fees.collect permission
                await notifyPermission('fees.collect', {
                    type: 'fee_payment',
                    title: `Fee Collected: PKR ${parseFloat(paidNow).toLocaleString('en-PK')} 💳`,
                    message: `Payment collected for ${recipientName} (Family: ${famId || 'N/A'}). Status: ${newStatus.toUpperCase()}.`,
                    link: '/fees/collect',
                    clientOrPool: client
                });
            }
        } catch (notifErr) {
            console.error("Notification dispatch error:", notifErr.message);
        }

        // Snapshot Previous Balance paid_amount BEFORE this payment's line-item allocation
        const pbBeforeRes = await client.query(
            `SELECT COALESCE(SUM(sli.paid_amount), 0) AS pb_paid
             FROM slip_line_items sli
             LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
             WHERE sli.slip_id = $1 AND (
                 fh.head_type = 'prev_balance'
                 OR sli.head_name ILIKE '%previous balance%'
                 OR sli.head_name ILIKE '%opening balance%'
             )`,
            [id]
        );
        const pbPaidBefore = parseFloat(pbBeforeRes.rows[0]?.pb_paid || 0);

        // ── Auto-allocate Line Items on Current Slip if head_breakdown not supplied ─
        if (head_breakdown && typeof head_breakdown === 'object') {
            for (const [itemId, amount] of Object.entries(head_breakdown)) {
                const parseAmt = parseFloat(amount);
                const parsedId = parseInt(itemId, 10);
                if (!isNaN(parsedId) && parseAmt > 0) {
                    await client.query(
                        `UPDATE slip_line_items 
                         SET paid_amount = LEAST(amount, paid_amount + $1) 
                         WHERE item_id = $2 AND slip_id = $3`,
                        [parseAmt, parsedId, id]
                    );
                }
            }
        } else {
            // Auto sequential allocation: PB -> Carried Forward Heads -> Plan Heads
            const currentLineItems = await client.query(
                `SELECT sli.*, fh.head_type, fh.track_arrears
                 FROM slip_line_items sli
                 LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                 WHERE sli.slip_id = $1
                 ORDER BY 
                    CASE 
                        WHEN fh.head_type = 'prev_balance' OR sli.head_name ILIKE '%previous balance%' THEN 1
                        WHEN sli.is_carried_forward = TRUE THEN 2
                        ELSE 3
                    END, sli.item_id ASC`,
                [id]
            );
            let unalloc = paidNow;
            for (const item of currentLineItems.rows) {
                if (unalloc <= 0) break;
                if (isTrustedSlip && isTrustedExemptHead(item.head_name)) continue;
                const iAmt = parseFloat(item.amount);
                const iPaid = parseFloat(item.paid_amount);
                const iRem = Math.max(0, iAmt - iPaid);
                if (iRem > 0) {
                    const thisAlloc = parseFloat(Math.min(unalloc, iRem).toFixed(2));
                    await client.query(
                        'UPDATE slip_line_items SET paid_amount = paid_amount + $1 WHERE item_id = $2 AND slip_id = $3',
                        [thisAlloc, item.item_id, id]
                    );
                    unalloc = parseFloat((unalloc - thisAlloc).toFixed(2));
                }
            }
        }

        // ── Previous Balance Waterfall ─────────────────────────────────────────
        // When prev_balance line is paid: 1) settle OPB first, 2) then oldest slips
        await runPreviousBalanceWaterfall(client, {
            slipId: id,
            slipYear: cur.year,
            slipMonth: cur.month,
            pbPaidBefore,
            paymentDate: payment_date || pktDateStr(),
            paymentMethod: payment_method,
            receivedBy: received_by,
            referenceNo: reference_no
        });
        // ─────────────────────────────────────────────────────────────────────
        await syncAnnualLedgerFromSlip(client, id);

        await client.query('COMMIT');
        res.json({ message: 'Payment recorded', slip: updated.rows[0] });
    } catch (err) { await client.query('ROLLBACK'); console.error(err); res.status(500).json({ error: err.message }); }
    finally { client.release(); }
});

// PUT /fee-slips/payments/:payment_id/print
router.put('/payments/:payment_id/print', async (req, res) => {
    try { await pool.query('UPDATE fee_payments SET is_printed = TRUE WHERE payment_id = $1', [req.params.payment_id]); res.json({ success: true }); }
    catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /fee-slips/payments/:payment_id  reverse / delete a single payment
router.delete('/payments/:payment_id', async (req, res) => {
    const client = await pool.connect();
    try {
        const { payment_id } = req.params;
        await client.query('BEGIN');

        // Fetch the payment record
        const payment = await client.query('SELECT * FROM fee_payments WHERE payment_id=$1 FOR UPDATE', [payment_id]);
        if (payment.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Payment not found' });
        }
        const p = payment.rows[0];

        // Fetch full slip details (need family_id, month, year for OPB reversal)
        const slipRes = await client.query(`
            SELECT mfs.*, ay.is_active AS is_year_active, ay.year_name 
            FROM monthly_fee_slips mfs 
            LEFT JOIN academic_years ay ON ay.id = mfs.academic_year_id
            WHERE mfs.slip_id = $1
        `, [p.slip_id]);
        if (slipRes.rows.length === 0) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Slip not found' }); }
        const slipData = slipRes.rows[0];

        if (slipData.academic_year_id && slipData.is_year_active === false) {
            await client.query('ROLLBACK');
            return res.status(403).json({
                error: `Fiscal/Academic Year (${slipData.year_name || 'Closed'}) is closed. Payments from closed fiscal years cannot be deleted.`
            });
        }

        // ── Reverse Advance Surplus (if this payment added advance credit) ────
        const advSurplus = parseFloat(p.advance_surplus) || 0;
        if (advSurplus > 0) {
            if (slipData.family_id) {
                await client.query(
                    `UPDATE families SET advance_balance = GREATEST(0, COALESCE(advance_balance, 0) - $1) WHERE family_id = $2`,
                    [advSurplus, slipData.family_id]
                );
            } else if (slipData.student_id) {
                await client.query(
                    `UPDATE students SET advance_balance = GREATEST(0, COALESCE(advance_balance, 0) - $1) WHERE student_id = $2`,
                    [advSurplus, slipData.student_id]
                );
            }
        }

        // Delete the payment record
        await client.query('DELETE FROM fee_payments WHERE payment_id=$1', [payment_id]);

        // Recalculate paid_amount from remaining payments for this slip
        const remaining = await client.query(
            'SELECT COALESCE(SUM(amount_paid),0) AS total, COALESCE(SUM(advance_surplus),0) AS total_surplus FROM fee_payments WHERE slip_id=$1',
            [p.slip_id]
        );
        const totalCashRemaining = parseFloat(remaining.rows[0].total) || 0;
        const totalSurplusRemaining = parseFloat(remaining.rows[0].total_surplus) || 0;
        const slipTotal = parseFloat(slipData.total_amount) || 0;
        const effectiveCashForSlip = Math.max(0, totalCashRemaining - totalSurplusRemaining);
        const newPaid = Math.min(slipTotal, effectiveCashForSlip);
        const slipAdvAdj = parseFloat(slipData.advance_adjusted) || 0;
        const newStatus = slipTotal <= 0 ? 'satteled' : (newPaid >= slipTotal ? 'paid' : (newPaid > 0 || slipAdvAdj > 0) ? 'partial' : 'unpaid');

        const updated = await client.query(
            'UPDATE monthly_fee_slips SET paid_amount=$1, status=$2 WHERE slip_id=$3 RETURNING *',
            [newPaid, newStatus, p.slip_id]
        );

        // ── Re-sync slip_line_items paid_amount for this slip ─────────────
        await client.query('UPDATE slip_line_items SET paid_amount = 0 WHERE slip_id = $1', [p.slip_id]);
        if (newPaid > 0) {
            const itemsRes = await client.query(`
                SELECT sli.item_id, sli.amount, sli.head_name
                FROM slip_line_items sli
                LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                WHERE sli.slip_id = $1 
                ORDER BY 
                    CASE 
                        WHEN fh.head_type = 'prev_balance' OR sli.head_name ILIKE '%previous balance%' OR sli.head_name ILIKE '%opening balance%' THEN 1
                        WHEN sli.is_carried_forward = TRUE THEN 2
                        ELSE 3
                    END, sli.item_id ASC
            `, [p.slip_id]);
            let remAlloc = newPaid;
            for (const item of itemsRes.rows) {
                if (remAlloc <= 0) break;
                const itemAmt = parseFloat(item.amount) || 0;
                if (itemAmt <= 0) continue;
                const itemPaid = parseFloat(Math.min(remAlloc, itemAmt).toFixed(2));
                await client.query('UPDATE slip_line_items SET paid_amount = $1 WHERE item_id = $2', [itemPaid, item.item_id]);
                remAlloc = parseFloat((remAlloc - itemPaid).toFixed(2));
            }
        }

        // ── Reverse OPB Waterfall ─────────────────────────────────────────────
        // When a payment was recorded, the waterfall may have:
        //   1. Updated families.opening_balance_paid  (inserted into family_opb_payments)
        //   2. Directly updated older slips' paid_amount/status (NO payment record created)
        // Both must be reversed/recomputed here so OPB page stays accurate.
        if (slipData.family_id) {
            // Check whether this slip has a prev_balance / opening-balance line item
            const pbAmtRes = await client.query(
                `SELECT COALESCE(SUM(sli.amount), 0) AS pb_total,
                        COALESCE(SUM(sli.paid_amount), 0) AS pb_paid_after
                 FROM slip_line_items sli
                 LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
                 WHERE sli.slip_id = $1 AND (
                     fh.head_type = 'prev_balance'
                     OR sli.head_name ILIKE '%previous balance%'
                     OR sli.head_name ILIKE '%opening balance%'
                 )`, [p.slip_id]
            );
            const pbAmount = parseFloat(pbAmtRes.rows[0].pb_total) || 0;
            const pbPaidAfter = parseFloat(pbAmtRes.rows[0].pb_paid_after) || 0;

            if (pbAmount > 0) {
                // ── Step 1: Remove all auto-OPB records created by any payment on this slip ──
                await client.query(
                    `DELETE FROM family_opb_payments
                     WHERE family_id = $1 AND notes LIKE $2`,
                    [slipData.family_id, `%Auto via fee slip #${p.slip_id}%`]
                );

                // ── Step 2: Reset opening_balance_paid to match only remaining records ──────
                // (other manual payments, other slips NOT this slip any more)
                const opbSumRes = await client.query(
                    `SELECT COALESCE(SUM(amount), 0) AS total
                     FROM family_opb_payments WHERE family_id = $1`,
                    [slipData.family_id]
                );
                const opbFromOtherSources = parseFloat(opbSumRes.rows[0].total);
                await client.query(
                    `UPDATE families SET opening_balance_paid = $1 WHERE family_id = $2`,
                    [opbFromOtherSources, slipData.family_id]
                );

                // ── Step 3: Recompute what OPB this slip covers from actual remaining PB line-item paid_amount ──
                const opbContrib = parseFloat(Math.max(0, Math.min(pbPaidAfter, pbAmount)).toFixed(2));

                if (opbContrib > 0) {
                    // How much OPB (opening_balance) is still outstanding after other sources?
                    const famRes = await client.query(
                        `SELECT COALESCE(opening_balance, 0) AS opb_total FROM families WHERE family_id = $1`,
                        [slipData.family_id]
                    );
                    if (famRes.rows.length > 0) {
                        const opbTotal = parseFloat(famRes.rows[0].opb_total);
                        const opbRemain = Math.max(0, opbTotal - opbFromOtherSources);
                        const opbSettle = parseFloat(Math.min(opbContrib, opbRemain).toFixed(2));

                        if (opbSettle > 0) {
                            await client.query(
                                `INSERT INTO family_opb_payments
                                    (family_id, amount, payment_date, payment_method, received_by, reference_no, notes)
                                 VALUES ($1,$2,NOW(),'cash',NULL,NULL,$3)`,
                                [slipData.family_id, opbSettle, `Auto via fee slip #${p.slip_id}`]
                            );
                            await client.query(
                                `UPDATE families SET opening_balance_paid = opening_balance_paid + $1 WHERE family_id = $2`,
                                [opbSettle, slipData.family_id]
                            );
                        }
                    }
                }
                // If opbContrib = 0 (remaining payments don't reach PB portion): done.

                // ── Step 4: Reset older slips that waterfall may have marked paid/partial ───
                // The waterfall updates old slips' paid_amount directly (no fee_payments row).
                // Correct value = only what is in actual fee_payments for each old slip.
                const oldSlips = await client.query(
                    `SELECT slip_id, total_amount, COALESCE(advance_adjusted, 0) AS advance_adjusted FROM monthly_fee_slips
                     WHERE family_id = $1
                       AND slip_id  != $2
                       AND (year < $3 OR (year = $3 AND month < $4))`,
                    [slipData.family_id, p.slip_id, slipData.year, slipData.month]
                );
                for (const old of oldSlips.rows) {
                    const actualRes = await client.query(
                        `SELECT COALESCE(SUM(amount_paid), 0) AS total FROM fee_payments WHERE slip_id = $1`,
                        [old.slip_id]
                    );
                    const correctPaid = parseFloat(actualRes.rows[0].total);
                    const oldTotal = parseFloat(old.total_amount);
                    const oldAdvAdj = parseFloat(old.advance_adjusted) || 0;
                    const correctStatus = correctPaid >= oldTotal ? 'paid'
                        : (correctPaid > 0 || oldAdvAdj > 0) ? 'partial' : 'unpaid';
                    await client.query(
                        `UPDATE monthly_fee_slips SET paid_amount=$1, status=$2 WHERE slip_id=$3`,
                        [correctPaid, correctStatus, old.slip_id]
                    );
                }
            }
        }
        // ─────────────────────────────────────────────────────────────────────
        await syncAnnualLedgerFromSlip(client, p.slip_id);

        await client.query('COMMIT');
        res.json({ message: 'Payment reversed successfully', slip: updated.rows[0] });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

// DELETE /fee-slips/class/:class_id/month/:month/year/:year
router.delete('/class/:class_id/month/:month/year/:year', async (req, res) => {
    const client = await pool.connect();
    try {
        const { class_id, month, year } = req.params;
        await client.query('BEGIN');

        const mArr = month.split(',').map(Number);

        // Fetch all slips for this class+month+year
        const all = await client.query(
            `SELECT mfs.slip_id, mfs.status, mfs.academic_year_id, ay.year_name, ay.is_active AS is_year_active
             FROM monthly_fee_slips mfs
             LEFT JOIN academic_years ay ON ay.id = mfs.academic_year_id
             WHERE mfs.class_id = $1 AND COALESCE(mfs.months_list, ARRAY[mfs.month]) = $2::int[] AND mfs.year = $3`,
            [class_id, mArr, year]
        );

        const closedSlips = all.rows.filter(r => r.academic_year_id && r.is_year_active === false);
        if (closedSlips.length > 0) {
            await client.query('ROLLBACK');
            return res.status(403).json({
                error: `Cannot undo generation: Slips belong to a closed Academic Year (${closedSlips[0].year_name || 'Closed'}).`
            });
        }

        const paidSlips = all.rows.filter(r => r.status === 'paid');
        const deleteable = all.rows.filter(r => r.status !== 'paid');

        if (deleteable.length === 0) {
            await client.query('ROLLBACK');
            return res.json({
                deleted: 0,
                blocked_paid: paidSlips.length,
                message: paidSlips.length > 0
                    ? `Cannot undo: all ${paidSlips.length} slip(s) are already paid.`
                    : 'No slips found for this class/month/year.'
            });
        }

        const deleteIds = deleteable.map(r => r.slip_id);

        // Refund any advance_adjusted on deleted slips back to family/student wallet
        const advAdjustedSlips = await client.query(
            `SELECT family_id, student_id, advance_adjusted 
             FROM monthly_fee_slips 
             WHERE slip_id = ANY($1) AND advance_adjusted > 0`,
            [deleteIds]
        );
        for (const s of advAdjustedSlips.rows) {
            const refundAmt = parseFloat(s.advance_adjusted) || 0;
            if (refundAmt > 0) {
                if (s.family_id) {
                    await client.query(
                        `UPDATE families SET advance_balance = COALESCE(advance_balance, 0) + $1 WHERE family_id = $2`,
                        [refundAmt, s.family_id]
                    );
                } else if (s.student_id) {
                    await client.query(
                        `UPDATE students SET advance_balance = COALESCE(advance_balance, 0) + $1 WHERE student_id = $2`,
                        [refundAmt, s.student_id]
                    );
                }
            }
        }

        // Reverse any advance_surplus from deleted payments
        const surplusPayments = await client.query(
            `SELECT fp.advance_surplus, mfs.family_id, mfs.student_id 
             FROM fee_payments fp 
             JOIN monthly_fee_slips mfs ON fp.slip_id = mfs.slip_id 
             WHERE fp.slip_id = ANY($1) AND fp.advance_surplus > 0`,
            [deleteIds]
        );
        for (const p of surplusPayments.rows) {
            const surplusAmt = parseFloat(p.advance_surplus) || 0;
            if (surplusAmt > 0) {
                if (p.family_id) {
                    await client.query(
                        `UPDATE families SET advance_balance = GREATEST(0, COALESCE(advance_balance, 0) - $1) WHERE family_id = $2`,
                        [surplusAmt, p.family_id]
                    );
                } else if (p.student_id) {
                    await client.query(
                        `UPDATE students SET advance_balance = GREATEST(0, COALESCE(advance_balance, 0) - $1) WHERE student_id = $2`,
                        [surplusAmt, p.student_id]
                    );
                }
            }
        }

        // Restore unbilled Annual Fee status for any admission ledger linked to reversed slips
        const unlinkedAnnRes = await client.query(
            `UPDATE admission_fee_ledger
             SET annual_billed_slip_id = NULL
             WHERE annual_billed_slip_id = ANY($1)
             RETURNING ledger_id, COALESCE(annual_total, 0) AS annual_total, COALESCE(annual_discount, 0) AS annual_discount`,
            [deleteIds]
        );
        for (const row of unlinkedAnnRes.rows) {
            const directRes = await client.query(
                `SELECT COALESCE(SUM(COALESCE(annual_amount_paid, 0)), 0) AS direct_paid
                 FROM admission_fee_payments WHERE ledger_id = $1`,
                [row.ledger_id]
            );
            const directPaid = parseFloat(directRes.rows[0]?.direct_paid || 0);
            const annTotal = parseFloat(row.annual_total || 0);
            const annDisc = parseFloat(row.annual_discount || 0);
            const newAnnStatus = annTotal <= 0 ? 'paid' : ((directPaid + annDisc) >= annTotal ? 'paid' : ((directPaid + annDisc) > 0 ? 'partial' : 'unpaid'));
            await client.query(
                `UPDATE admission_fee_ledger SET annual_paid = $1, annual_status = $2 WHERE ledger_id = $3`,
                [directPaid, newAnnStatus, row.ledger_id]
            );
        }

        // Delete payments for partial slips first
        await client.query(
            `DELETE FROM fee_payments WHERE slip_id = ANY($1)`, [deleteIds]
        );
        // Delete line items
        await client.query(
            `DELETE FROM slip_line_items WHERE slip_id = ANY($1)`, [deleteIds]
        );
        // Delete the slips
        await client.query(
            `DELETE FROM monthly_fee_slips WHERE slip_id = ANY($1)`, [deleteIds]
        );

        await client.query('COMMIT');
        res.json({
            deleted: deleteIds.length,
            blocked_paid: paidSlips.length,
            message: paidSlips.length > 0
                ? `${deleteIds.length} slip(s) deleted. ${paidSlips.length} paid slip(s) were kept.`
                : `${deleteIds.length} slip(s) deleted successfully.`
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

// PUT /fee-slips/:id  edit slip line items and due date
router.put('/:id', async (req, res) => {
    const client = await pool.connect();
    try {
        const { id } = req.params;
        const { line_items, due_date } = req.body;
        if (!line_items || line_items.length === 0) return res.status(400).json({ error: 'line_items required' });
        await client.query('BEGIN');
        const slip = await client.query(`
            SELECT mfs.*, ay.is_active AS is_year_active, ay.year_name 
            FROM monthly_fee_slips mfs 
            LEFT JOIN academic_years ay ON ay.id = mfs.academic_year_id
            WHERE mfs.slip_id = $1
        `, [id]);
        if (slip.rows.length === 0) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Slip not found' }); }
        if (slip.rows[0].academic_year_id && slip.rows[0].is_year_active === false) {
            await client.query('ROLLBACK');
            return res.status(403).json({ error: `Fiscal/Academic Year (${slip.rows[0].year_name || 'Closed'}) is closed. Slips from closed years cannot be edited.` });
        }
        if (slip.rows[0].status === 'paid') { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Cannot edit a paid slip' }); }
        const newTotal = line_items.reduce((s, h) => s + (parseFloat(h.amount) || 0), 0);
        await client.query('DELETE FROM slip_line_items WHERE slip_id=$1', [id]);
        for (const item of line_items) {
            await client.query(
                `INSERT INTO slip_line_items (slip_id, head_id, head_name, amount, note) VALUES ($1,$2,$3,$4,$5)`,
                [id, item.head_id || null, item.head_name, parseFloat(item.amount) || 0, item.note || null]
            );
        }
        const updated = await client.query(
            `UPDATE monthly_fee_slips SET total_amount=$1, due_date=$2 WHERE slip_id=$3 RETURNING *`,
            [newTotal, due_date || null, id]
        );
        await client.query('COMMIT');
        res.json({ message: 'Slip updated', slip: updated.rows[0] });
    } catch (err) { await client.query('ROLLBACK'); res.status(500).json({ error: err.message }); }
    finally { client.release(); }
});

// PATCH /fee-slips/:id/adjust-tuition
// Adjusts the tuition/monthly fee on a slip, recalculates totals, and optionally updates the master family fee
router.patch('/:id/adjust-tuition', async (req, res) => {
    const client = await pool.connect();
    try {
        const { id } = req.params;
        const { new_amount, update_family_permanently, reason } = req.body;

        if (new_amount === undefined || new_amount === null || isNaN(parseFloat(new_amount))) {
            return res.status(400).json({ error: 'new_amount is required and must be a valid number' });
        }
        const parsedNewAmount = Math.max(0, parseFloat(new_amount));

        await client.query('BEGIN');

        const slipRes = await client.query(`
            SELECT mfs.*, ay.is_active AS is_year_active, ay.year_name, s.family_id AS student_family_id
            FROM monthly_fee_slips mfs 
            LEFT JOIN students s ON s.student_id = mfs.student_id
            LEFT JOIN academic_years ay ON ay.id = mfs.academic_year_id
            WHERE mfs.slip_id = $1
        `, [id]);

        if (slipRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Slip not found' });
        }

        const slip = slipRes.rows[0];

        if (slip.academic_year_id && slip.is_year_active === false) {
            await client.query('ROLLBACK');
            return res.status(403).json({ error: `Fiscal/Academic Year (${slip.year_name || 'Closed'}) is closed. Slips from closed years cannot be edited.` });
        }

        // Fetch current line items
        const lineItemsRes = await client.query(`
            SELECT * FROM slip_line_items WHERE slip_id = $1 ORDER BY item_id ASC
        `, [id]);
        const lineItems = lineItemsRes.rows;

        // Find tuition or monthly fee line item
        let tuitionItem = lineItems.find(li => {
            const name = (li.head_name || '').toLowerCase();
            return name.includes('tuition') || name.includes('family monthly fee') || name.includes('monthly fee');
        });

        if (tuitionItem) {
            const currentPaid = parseFloat(tuitionItem.paid_amount || 0);
            if (parsedNewAmount < currentPaid) {
                await client.query('ROLLBACK');
                return res.status(400).json({
                    error: `Cannot reduce fee to PKR ${parsedNewAmount.toLocaleString('en-PK')} because PKR ${currentPaid.toLocaleString('en-PK')} has already been paid for this head. Please reverse or adjust payment first.`
                });
            }

            const noteUpdate = reason && reason.trim()
                ? (tuitionItem.note ? `${tuitionItem.note}; Adjusted: ${reason.trim()}` : `Adjusted: ${reason.trim()}`)
                : tuitionItem.note;

            await client.query(`
                UPDATE slip_line_items
                SET amount = $1, note = $2
                WHERE item_id = $3
            `, [parsedNewAmount, noteUpdate || null, tuitionItem.item_id]);
        } else {
            // If slip didn't have a tuition line item yet, create one
            const headName = slip.is_family_slip ? 'Family Monthly Fee' : 'Tuition Fee';
            const noteInsert = reason && reason.trim() ? `Adjusted: ${reason.trim()}` : null;
            await client.query(`
                INSERT INTO slip_line_items (slip_id, head_name, amount, paid_amount, note)
                VALUES ($1, $2, $3, 0, $4)
            `, [id, headName, parsedNewAmount, noteInsert]);
        }

        // Recalculate slip total amount & status
        const sumRes = await client.query(`
            SELECT COALESCE(SUM(amount), 0) AS total_amount, COALESCE(SUM(paid_amount), 0) AS total_paid
            FROM slip_line_items WHERE slip_id = $1
        `, [id]);

        const newTotalAmount = parseFloat(sumRes.rows[0].total_amount);
        const totalPaid = parseFloat(slip.paid_amount || 0);
        const slipAdvAdjusted = parseFloat(slip.advance_adjusted || 0);

        let newStatus = 'unpaid';
        if (newTotalAmount <= 0) {
            newStatus = 'satteled';
        } else if (totalPaid >= newTotalAmount) {
            newStatus = 'paid';
        } else if (totalPaid > 0 || slipAdvAdjusted > 0) {
            newStatus = 'partial';
        }

        const updatedSlipRes = await client.query(`
            UPDATE monthly_fee_slips
            SET total_amount = $1, status = $2
            WHERE slip_id = $3
            RETURNING *
        `, [newTotalAmount, newStatus, id]);

        // If update_family_permanently is requested:
        const effectiveFamilyId = slip.family_id || slip.student_family_id;
        const monthsCount = (slip.months_list && slip.months_list.length > 0) ? slip.months_list.length : 1;
        const perMonthFee = monthsCount > 1
            ? Math.round((parsedNewAmount / monthsCount) * 100) / 100
            : parsedNewAmount;

        if (Boolean(update_family_permanently)) {
            if (effectiveFamilyId) {
                // Update families table
                await client.query(`
                    INSERT INTO families (family_id, family_fee)
                    VALUES ($1::varchar, $2::numeric)
                    ON CONFLICT (family_id) DO UPDATE SET family_fee = EXCLUDED.family_fee
                `, [effectiveFamilyId, perMonthFee]);

                // Update active students of this family
                await client.query(`
                    UPDATE students
                    SET monthly_fee = $2::numeric
                    WHERE family_id = $1::varchar AND LOWER(COALESCE(status, 'Active')) = 'active'
                `, [effectiveFamilyId, perMonthFee]);
            } else if (slip.student_id) {
                // Single student without family
                await client.query(`
                    UPDATE students
                    SET monthly_fee = $1::numeric
                    WHERE student_id = $2::int
                `, [perMonthFee, slip.student_id]);
            }
        }

        // Return updated line items
        const updatedLineItemsRes = await client.query(`
            SELECT * FROM slip_line_items WHERE slip_id = $1 ORDER BY item_id ASC
        `, [id]);

        await client.query('COMMIT');

        res.json({
            message: 'Fee adjusted successfully',
            slip: updatedSlipRes.rows[0],
            line_items: updatedLineItemsRes.rows,
            updated_family_permanently: Boolean(update_family_permanently),
            per_month_fee: perMonthFee,
            new_total: newTotalAmount
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error adjusting tuition fee:', err);
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// POST /fee-slips/:id/extra-charge
// Adds a one-time extra charge either to the current slip (Case A unpaid/partial, Case B paid->partial)
// or schedules it for a future month in pending_family_adjustments (is_carried_forward = FALSE).
router.post('/:id/extra-charge', async (req, res) => {
    const client = await pool.connect();
    try {
        const { id } = req.params;
        const {
            mode = 'same_month',
            head_id = null,
            head_name,
            amount,
            target_student_id = null,
            target_month = null,
            target_year = null,
            note = null
        } = req.body;

        const parsedAmount = parseFloat(amount);
        if (isNaN(parsedAmount) || parsedAmount <= 0) {
            return res.status(400).json({ error: 'Valid positive amount is required' });
        }
        if (!['same_month', 'next_month'].includes(mode)) {
            return res.status(400).json({ error: 'mode must be either same_month or next_month' });
        }

        await client.query('BEGIN');

        const slipRes = await client.query(
            `SELECT mfs.*, COALESCE(ay.is_active, TRUE) AS is_active_year,
                    s.family_id AS student_family_id, s.category AS student_category,
                    s.first_name AS student_first_name, s.last_name AS student_last_name
             FROM monthly_fee_slips mfs
             JOIN students s ON s.student_id = mfs.student_id
             LEFT JOIN academic_years ay ON mfs.academic_year_id = ay.id
             WHERE mfs.slip_id = $1
             FOR UPDATE OF mfs`,
            [id]
        );
        if (slipRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Slip not found' });
        }
        const slip = slipRes.rows[0];
        if (!slip.is_active_year) {
            await client.query('ROLLBACK');
            return res.status(403).json({ error: 'Cannot add extra charges to slips of a closed academic year' });
        }

        // Resolve canonical fee head name cleanly (no student name stuffed into head_name)
        let resolvedHeadId = head_id ? parseInt(head_id, 10) : null;
        let resolvedHeadName = (head_name || '').trim();
        if (resolvedHeadId && !isNaN(resolvedHeadId)) {
            const headRes = await client.query(
                'SELECT head_id, head_name FROM fee_heads WHERE head_id = $1',
                [resolvedHeadId]
            );
            if (headRes.rows.length > 0 && !resolvedHeadName) {
                resolvedHeadName = (headRes.rows[0].head_name || '').trim();
            }
        } else {
            resolvedHeadId = null;
        }
        if (!resolvedHeadName) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'Fee head name is required' });
        }

        const effectiveFamilyId = slip.family_id || slip.student_family_id || null;
        const parsedTargetStudentId = target_student_id ? parseInt(target_student_id, 10) : null;

        // Build clean note (including "For: Child" only on multi-child families when a specific child was targeted)
        let familyMembers = [];
        if (effectiveFamilyId) {
            const fmRes = await client.query(
                `SELECT student_id, first_name, last_name, category, status
                 FROM students
                 WHERE family_id = $1`,
                [effectiveFamilyId]
            );
            familyMembers = fmRes.rows;
        }
        const activeMembers = familyMembers.filter(m => (m.status || 'Active').toLowerCase() === 'active');

        let childTag = '';
        if (parsedTargetStudentId && activeMembers.length > 1) {
            const chosenChild = familyMembers.find(m => m.student_id === parsedTargetStudentId);
            if (chosenChild) {
                childTag = `For: ${chosenChild.first_name}`;
            }
        }
        const cleanUserNote = note && String(note).trim() ? String(note).trim() : '';
        const finalNote = childTag && cleanUserNote
            ? `${childTag} - ${cleanUserNote}`
            : (childTag || cleanUserNote || null);

        if (mode === 'next_month') {
            const tMonth = target_month ? parseInt(target_month, 10) : (slip.month === 12 ? 1 : slip.month + 1);
            const tYear = target_year ? parseInt(target_year, 10) : (slip.month === 12 ? slip.year + 1 : slip.year);
            if (isNaN(tMonth) || tMonth < 1 || tMonth > 12 || isNaN(tYear) || tYear < 2000) {
                await client.query('ROLLBACK');
                return res.status(400).json({ error: 'Valid target_month (1-12) and target_year are required' });
            }

            // Guard: if next month's slip already exists, do not queue stale pending adjustment
            const existingTargetSlip = await client.query(
                `SELECT slip_id
                 FROM monthly_fee_slips
                 WHERE (
                     ($1::varchar IS NOT NULL AND family_id = $1)
                     OR student_id = $2
                     OR ($1::varchar IS NOT NULL AND student_id IN (SELECT student_id FROM students WHERE family_id = $1))
                 )
                 AND year = $3
                 AND (month = $4 OR $4 = ANY(COALESCE(months_list, ARRAY[month])))
                 AND ($5::int IS NULL OR academic_year_id = $5 OR academic_year_id IS NULL)
                 LIMIT 1`,
                [effectiveFamilyId, parsedTargetStudentId || slip.student_id, tYear, tMonth, slip.academic_year_id || null]
            );
            if (existingTargetSlip.rows.length > 0) {
                const existingSlipId = existingTargetSlip.rows[0].slip_id;
                await client.query('ROLLBACK');
                return res.status(409).json({
                    error: `Target month voucher (Slip #${existingSlipId}) is already generated. Please add the extra charge directly on that voucher instead.`,
                    existing_slip_id: existingSlipId
                });
            }

            const adjInsert = await client.query(
                `INSERT INTO pending_family_adjustments
                    (family_id, student_id, head_id, head_name, amount, reason, target_month, target_year, academic_year_id, is_carried_forward, status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, 'pending')
                 RETURNING *`,
                [
                    effectiveFamilyId,
                    parsedTargetStudentId || slip.student_id,
                    resolvedHeadId,
                    resolvedHeadName,
                    parsedAmount,
                    finalNote,
                    tMonth,
                    tYear,
                    slip.academic_year_id || null
                ]
            );

            await client.query('COMMIT');
            return res.status(201).json({
                message: 'Extra charge scheduled for next month voucher',
                mode: 'next_month',
                adjustment: adjInsert.rows[0]
            });
        }

        // ── mode === 'same_month' (Case A: Unpaid/Partial, Case B: Paid -> Partial) ──
        await client.query(
            `INSERT INTO slip_line_items
                (slip_id, head_id, head_name, amount, paid_amount, is_carried_forward, note)
             VALUES ($1, $2, $3, $4, 0, FALSE, $5)`,
            [id, resolvedHeadId, resolvedHeadName, parsedAmount, finalNote]
        );

        const updatedItemsRes = await client.query(
            `SELECT sli.*, fh.head_type,
                    (SELECT MAX(fph.fine_after_day)
                     FROM fee_plan_heads fph
                     WHERE fph.head_id = sli.head_id AND fph.fine_after_day > 0) AS fine_after_day
             FROM slip_line_items sli
             LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
             WHERE sli.slip_id = $1
             ORDER BY sli.item_id ASC`,
            [id]
        );

        const isTrustedSlip = slip.is_family_slip && effectiveFamilyId
            ? evaluateMembersTrusted(familyMembers, slip.student_category)
            : evaluateMembersTrusted([], slip.student_category);

        const { totalAmount: newTotalAmount, status: newStatus } = computeSlipTotalAndStatus({
            lineItems: updatedItemsRes.rows,
            paidAmount: parseFloat(slip.paid_amount || 0),
            isTrusted: isTrustedSlip
        });

        const updatedSlipRes = await client.query(
            `UPDATE monthly_fee_slips
             SET total_amount = $1, status = $2
             WHERE slip_id = $3
             RETURNING *`,
            [newTotalAmount, newStatus, id]
        );

        await client.query('COMMIT');
        res.status(201).json({
            message: 'Extra charge added to current voucher successfully',
            mode: 'same_month',
            slip: updatedSlipRes.rows[0],
            line_items: updatedItemsRes.rows,
            new_total: newTotalAmount,
            new_status: newStatus
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error adding extra charge:', err);
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// DELETE /fee-slips/:id/line-items/:item_id
// Removes an unpaid extra charge line item from a slip and recalculates slip total & status
router.delete('/:id/line-items/:item_id', async (req, res) => {
    const client = await pool.connect();
    try {
        const slipId = parseInt(req.params.id, 10);
        const itemId = parseInt(req.params.item_id, 10);
        if (isNaN(slipId) || isNaN(itemId)) {
            return res.status(400).json({ error: 'Invalid slip_id or item_id' });
        }

        await client.query('BEGIN');

        const slipRes = await client.query(
            `SELECT mfs.*, COALESCE(ay.is_active, TRUE) AS is_active_year,
                    s.family_id AS student_family_id, s.category AS student_category
             FROM monthly_fee_slips mfs
             JOIN students s ON s.student_id = mfs.student_id
             LEFT JOIN academic_years ay ON mfs.academic_year_id = ay.id
             WHERE mfs.slip_id = $1
             FOR UPDATE OF mfs`,
            [slipId]
        );
        if (slipRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Slip not found' });
        }
        const slip = slipRes.rows[0];
        if (!slip.is_active_year) {
            await client.query('ROLLBACK');
            return res.status(403).json({ error: 'Cannot modify slips of a closed academic year' });
        }

        const itemRes = await client.query(
            `SELECT sli.*, fh.head_type
             FROM slip_line_items sli
             LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
             WHERE sli.item_id = $1 AND sli.slip_id = $2
             FOR UPDATE OF sli`,
            [itemId, slipId]
        );
        if (itemRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Line item not found on this slip' });
        }

        const item = itemRes.rows[0];
        if (parseFloat(item.paid_amount || 0) > 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'Cannot delete a fee head that already has recorded payments' });
        }
        const hn = (item.head_name || '').trim().toLowerCase();
        if (
            item.head_type === 'prev_balance' ||
            hn.includes('previous balance') ||
            hn.includes('opening balance') ||
            hn.includes('advance fee adjusted') ||
            parseFloat(item.amount || 0) <= 0
        ) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'System-generated balance or advance items cannot be removed here' });
        }
        if (isTuitionHeadName(item.head_name)) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'Tuition fee lines cannot be removed here; use Edit Fee instead' });
        }

        await client.query('DELETE FROM slip_line_items WHERE item_id = $1 AND slip_id = $2', [itemId, slipId]);

        const remainingItemsRes = await client.query(
            `SELECT sli.*, fh.head_type,
                    (SELECT MAX(fph.fine_after_day)
                     FROM fee_plan_heads fph
                     WHERE fph.head_id = sli.head_id AND fph.fine_after_day > 0) AS fine_after_day
             FROM slip_line_items sli
             LEFT JOIN fee_heads fh ON fh.head_id = sli.head_id
             WHERE sli.slip_id = $1
             ORDER BY sli.item_id ASC`,
            [slipId]
        );

        // If an Annual line item was removed from this voucher, unlink admission_fee_ledger if no Annual lines remain
        if ((item.head_name || '').toLowerCase().includes('annual')) {
            const hasRemainingAnnual = remainingItemsRes.rows.some(
                (r) => (r.head_name || '').toLowerCase().includes('annual')
            );
            if (!hasRemainingAnnual) {
                const unlinkedAnnRes = await client.query(
                    `UPDATE admission_fee_ledger
                     SET annual_billed_slip_id = NULL
                     WHERE annual_billed_slip_id = $1
                     RETURNING ledger_id, COALESCE(annual_total, 0) AS annual_total, COALESCE(annual_discount, 0) AS annual_discount`,
                    [slipId]
                );
                for (const row of unlinkedAnnRes.rows) {
                    const directRes = await client.query(
                        `SELECT COALESCE(SUM(COALESCE(annual_amount_paid, 0)), 0) AS direct_paid
                         FROM admission_fee_payments
                         WHERE ledger_id = $1`,
                        [row.ledger_id]
                    );
                    const directPaid = parseFloat(directRes.rows[0]?.direct_paid || 0);
                    const annTotal = parseFloat(row.annual_total || 0);
                    const annDisc = parseFloat(row.annual_discount || 0);
                    const annStatus = annTotal <= 0
                        ? 'paid'
                        : ((directPaid + annDisc) >= annTotal ? 'paid' : ((directPaid + annDisc) > 0 ? 'partial' : 'unpaid'));
                    await client.query(
                        `UPDATE admission_fee_ledger SET annual_paid = $1, annual_status = $2 WHERE ledger_id = $3`,
                        [directPaid, annStatus, row.ledger_id]
                    );
                }
            } else {
                await syncAnnualLedgerFromSlip(client, slipId);
            }
        }

        const effectiveFamilyId = slip.family_id || slip.student_family_id || null;
        let familyMembers = [];
        if (slip.is_family_slip && effectiveFamilyId) {
            const fmRes = await client.query(
                `SELECT student_id, category, status FROM students WHERE family_id = $1`,
                [effectiveFamilyId]
            );
            familyMembers = fmRes.rows;
        }
        const isTrustedSlip = slip.is_family_slip && effectiveFamilyId
            ? evaluateMembersTrusted(familyMembers, slip.student_category)
            : evaluateMembersTrusted([], slip.student_category);

        const { totalAmount: newTotalAmount, status: newStatus } = computeSlipTotalAndStatus({
            lineItems: remainingItemsRes.rows,
            paidAmount: parseFloat(slip.paid_amount || 0),
            isTrusted: isTrustedSlip
        });

        const updatedSlipRes = await client.query(
            `UPDATE monthly_fee_slips
             SET total_amount = $1, status = $2
             WHERE slip_id = $3
             RETURNING *`,
            [newTotalAmount, newStatus, slipId]
        );

        await client.query('COMMIT');
        res.json({
            message: 'Extra charge removed successfully',
            slip: updatedSlipRes.rows[0],
            line_items: remainingItemsRes.rows,
            new_total: newTotalAmount,
            new_status: newStatus
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error removing line item:', err);
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// GET /fee-slips/family-summary/:student_id
router.get('/family-summary/:student_id', async (req, res) => {
    try {
        const { student_id } = req.params;
        const famRes = await pool.query('SELECT family_id, category, COALESCE(advance_balance, 0) AS student_adv FROM students WHERE student_id = $1', [student_id]);
        if (famRes.rows.length === 0) return res.status(404).json({ error: 'Student not found' });

        const family_id = famRes.rows[0].family_id;
        let isFamilyAllTrusted = evaluateMembersTrusted([], famRes.rows[0].category);
        if (family_id) {
            const fmCatRes = await pool.query('SELECT category, status FROM students WHERE family_id = $1', [family_id]);
            isFamilyAllTrusted = evaluateMembersTrusted(fmCatRes.rows, famRes.rows[0].category || '');
        }

        const query = `
            SELECT 
                mfs.slip_id, mfs.month, mfs.year, mfs.total_amount, mfs.paid_amount, mfs.status,
                COALESCE(mfs.advance_adjusted, 0) AS advance_adjusted,
                (
                    SELECT COALESCE(SUM(fp.advance_surplus), 0) FROM fee_payments fp WHERE fp.slip_id = mfs.slip_id
                ) as advance_surplus,
                s.first_name, s.last_name, s.admission_no, s.category,
                (
                    SELECT MAX(fp.payment_date) FROM fee_payments fp WHERE fp.slip_id = mfs.slip_id
                ) as last_payment_date,
                (
                    SELECT json_agg(json_build_object('head_name', sli.head_name, 'amount', sli.amount))
                    FROM slip_line_items sli WHERE sli.slip_id = mfs.slip_id
                ) as heads
            FROM monthly_fee_slips mfs
            JOIN students s ON mfs.student_id = s.student_id
            WHERE ${family_id ? 'mfs.family_id = $1' : 'mfs.student_id = $1'}
            ORDER BY mfs.year DESC, mfs.month DESC, s.admission_no ASC
        `;

        const result = await pool.query(query, [family_id || student_id]);

        let family_advance_balance = parseFloat(famRes.rows[0].student_adv || 0);
        if (family_id) {
            const famAdvRes = await pool.query('SELECT advance_balance FROM families WHERE family_id = $1', [family_id]);
            family_advance_balance = parseFloat(famAdvRes.rows[0]?.advance_balance || 0);
        }

        const pendingAdjRes = await pool.query(
            `SELECT adjustment_id, head_name, amount, target_month, target_year, reason, created_at
             FROM pending_family_adjustments
             WHERE status = 'pending' AND ((family_id IS NOT NULL AND family_id = $1) OR student_id = $2)
             ORDER BY adjustment_id ASC`,
            [family_id || null, student_id]
        );

        const summary = {};
        result.rows.forEach(row => {
            const myKey = row.month + '-' + row.year;
            if (!summary[myKey]) {
                summary[myKey] = {
                    month: row.month,
                    year: row.year,
                    family_total_billed: 0,
                    family_total_paid: 0,
                    advance_adjusted: 0,
                    advance_surplus: 0,
                    status: 'unpaid',
                    last_submission_date: null,
                    students: []
                };
            }

            const isTrusted = isFamilyAllTrusted;
            const billedAmount = Number(row.total_amount || 0);
            const paidAmount = Number(row.paid_amount || 0);
            const advAdjusted = Number(row.advance_adjusted || 0);
            const advSurplus = Number(row.advance_surplus || 0);
            const dbStatus = (row.status || '').trim().toLowerCase();
            const isPaidByAdvance = advAdjusted > 0 && billedAmount <= paidAmount;
            const isSettledStudent = !isPaidByAdvance && billedAmount <= 0 && (isTrusted || ['satteled', 'settled'].includes(dbStatus));
            const studentStatus = isSettledStudent
                ? 'satteled'
                : (advSurplus > 0
                    ? 'advanced'
                    : ((paidAmount >= billedAmount || isPaidByAdvance)
                        ? 'paid'
                        : ((paidAmount > 0 || advAdjusted > 0) ? 'partial' : 'unpaid')));

            summary[myKey].family_total_billed += billedAmount;
            summary[myKey].family_total_paid += paidAmount;
            summary[myKey].advance_adjusted += advAdjusted;
            summary[myKey].advance_surplus += advSurplus;

            if (row.last_payment_date) {
                if (!summary[myKey].last_submission_date || new Date(row.last_payment_date) > new Date(summary[myKey].last_submission_date)) {
                    summary[myKey].last_submission_date = row.last_payment_date;
                }
            }

            summary[myKey].students.push({
                slip_id: row.slip_id,
                name: row.first_name + ' ' + (row.last_name || ''),
                admission_no: row.admission_no,
                category: row.category || 'Normal',
                is_trusted: isTrusted,
                billed: billedAmount,
                raw_billed: billedAmount,
                paid: paidAmount,
                advance_adjusted: advAdjusted,
                advance_surplus: advSurplus,
                status: studentStatus,
                last_payment_date: row.last_payment_date,
                heads: row.heads || []
            });
        });

        const slips = Object.values(summary).sort((a, b) => {
            if (b.year !== a.year) return b.year - a.year;
            return b.month - a.month;
        });

        slips.forEach((m, idx) => {
            const allStudentsSettled = m.students.length > 0 && m.students.every(st => st.status === 'satteled');
            if (m.family_total_billed <= 0) {
                if (m.advance_adjusted > 0 || (!isFamilyAllTrusted && !allStudentsSettled)) {
                    m.status = 'paid';
                } else {
                    m.status = 'satteled';
                }
            } else if (m.advance_surplus > 0 || (m.family_total_paid >= m.family_total_billed && family_advance_balance > 0 && idx === 0)) {
                m.status = 'advanced';
            } else if (m.family_total_paid >= m.family_total_billed) {
                m.status = 'paid';
            } else if (m.family_total_paid > 0 || m.advance_adjusted > 0) {
                m.status = 'partial';
            } else {
                m.status = 'unpaid';
            }
        });

        res.json({ slips, family_advance_balance, pending_adjustments: pendingAdjRes.rows });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

module.exports = router;
