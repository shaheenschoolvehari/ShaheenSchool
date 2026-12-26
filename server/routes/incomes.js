const express = require('express');
const router = express.Router();
const pool = require('../db');

async function getActiveAcademicYear(clientPool) {
    let yearRes = await clientPool.query(
        `SELECT id, year_name, is_active
         FROM academic_years
         WHERE is_active = TRUE OR status = 'active'
         ORDER BY id ASC
         LIMIT 1`
    );

    if (yearRes.rows.length === 0) {
        yearRes = await clientPool.query(
            `SELECT id, year_name, is_active
             FROM academic_years
             ORDER BY id ASC
             LIMIT 1`
        );
        if (yearRes.rows.length > 0) {
            await clientPool.query(`UPDATE academic_years SET is_active = TRUE, status = 'active' WHERE id = $1`, [yearRes.rows[0].id]);
            yearRes.rows[0].is_active = true;
        }
    }

    return yearRes.rows[0] || null;
}

function lastDayOfMonth(ym) {
    const [y, m] = ym.split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function resolveDateRange(query) {
    const month = String(query.month || '').trim();
    if (/^\d{4}-\d{2}$/.test(month)) {
        return { from_date: `${month}-01`, to_date: lastDayOfMonth(month) };
    }
    return { from_date: query.from_date, to_date: query.to_date };
}

function applyAcademicYearFilter(query, params, academic_year_id, activeYear, alias = 'i') {
    let q = query;
    if (academic_year_id === 'active') {
        if (activeYear?.id) {
            params.push(activeYear.id);
            q += ` AND (${alias}.academic_year_id = $${params.length} OR ${alias}.academic_year_id IS NULL)`;
        }
    } else if (academic_year_id && academic_year_id !== 'all') {
        const parsedYId = parseInt(academic_year_id, 10);
        if (!isNaN(parsedYId)) {
            params.push(parsedYId);
            q += ` AND (${alias}.academic_year_id = $${params.length} OR ${alias}.academic_year_id IS NULL)`;
        }
    } else if (!academic_year_id && activeYear?.id) {
        params.push(activeYear.id);
        q += ` AND (${alias}.academic_year_id = $${params.length} OR ${alias}.academic_year_id IS NULL)`;
    }
    return q;
}

router.get('/', async (req, res) => {
    try {
        const {
            head_id,
            status,
            payment_method,
            search,
            academic_year_id,
            page = 1,
            limit = 50
        } = req.query;
        const { from_date, to_date } = resolveDateRange(req.query);

        const activeYear = await getActiveAcademicYear(pool);
        const yearsRes = await pool.query(`SELECT id, year_name, is_active FROM academic_years ORDER BY id DESC`);

        let query = `
            SELECT i.*, h.head_name, ay.year_name AS academic_year_name, COALESCE(ay.is_active, TRUE) AS is_active_year
            FROM incomes i
            LEFT JOIN income_heads h ON i.head_id = h.head_id
            LEFT JOIN academic_years ay ON ay.id = i.academic_year_id
            WHERE 1=1
        `;
        const params = [];

        query = applyAcademicYearFilter(query, params, academic_year_id, activeYear);

        if (head_id) {
            params.push(head_id);
            query += ` AND i.head_id = $${params.length}`;
        }
        if (status) {
            params.push(status);
            query += ` AND i.status = $${params.length}`;
        }
        if (from_date) {
            params.push(from_date);
            query += ` AND i.income_date::date >= $${params.length}::date`;
        }
        if (to_date) {
            params.push(to_date);
            query += ` AND i.income_date::date <= $${params.length}::date`;
        }
        if (payment_method) {
            params.push(payment_method);
            query += ` AND i.payment_method = $${params.length}`;
        }
        if (search) {
            params.push(`%${search}%`);
            query += ` AND (i.income_title ILIKE $${params.length} OR i.received_from ILIKE $${params.length} OR i.reference_no ILIKE $${params.length} OR i.description ILIKE $${params.length})`;
        }

        query += ' ORDER BY i.income_date DESC, i.created_at DESC';

        const offset = (page - 1) * limit;
        params.push(limit);
        query += ` LIMIT $${params.length}`;
        params.push(offset);
        query += ` OFFSET $${params.length}`;

        const result = await pool.query(query, params);

        let countQuery = 'SELECT COUNT(*) FROM incomes i WHERE 1=1';
        const countParams = [];
        countQuery = applyAcademicYearFilter(countQuery, countParams, academic_year_id, activeYear);

        if (head_id) {
            countParams.push(head_id);
            countQuery += ` AND i.head_id = $${countParams.length}`;
        }
        if (status) {
            countParams.push(status);
            countQuery += ` AND i.status = $${countParams.length}`;
        }
        if (from_date) {
            countParams.push(from_date);
            countQuery += ` AND i.income_date::date >= $${countParams.length}::date`;
        }
        if (to_date) {
            countParams.push(to_date);
            countQuery += ` AND i.income_date::date <= $${countParams.length}::date`;
        }
        if (payment_method) {
            countParams.push(payment_method);
            countQuery += ` AND i.payment_method = $${countParams.length}`;
        }
        if (search) {
            countParams.push(`%${search}%`);
            countQuery += ` AND (i.income_title ILIKE $${countParams.length} OR i.received_from ILIKE $${countParams.length} OR i.reference_no ILIKE $${countParams.length} OR i.description ILIKE $${countParams.length})`;
        }

        const countResult = await pool.query(countQuery, countParams);

        res.json({
            incomes: result.rows,
            total: parseInt(countResult.rows[0].count),
            page: parseInt(page),
            limit: parseInt(limit),
            totalPages: Math.ceil(countResult.rows[0].count / limit),
            years: yearsRes.rows,
            active_year: activeYear
        });
    } catch (err) {
        console.error('Incomes GET error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.get('/stats/summary', async (req, res) => {
    try {
        const { head_id, academic_year_id, search, payment_method } = req.query;
        const { from_date, to_date } = resolveDateRange(req.query);
        const activeYear = await getActiveAcademicYear(pool);

        let query = `
            SELECT
                COUNT(*) as total_incomes,
                COALESCE(SUM(i.amount), 0) as total_amount,
                COALESCE(AVG(i.amount), 0) as avg_amount,
                COUNT(DISTINCT i.head_id) as heads_count,
                COALESCE(MAX(i.amount), 0) as highest_income
            FROM incomes i
            WHERE 1=1
        `;
        const params = [];
        query = applyAcademicYearFilter(query, params, academic_year_id, activeYear);

        if (from_date) {
            params.push(from_date);
            query += ` AND i.income_date::date >= $${params.length}::date`;
        }
        if (to_date) {
            params.push(to_date);
            query += ` AND i.income_date::date <= $${params.length}::date`;
        }
        if (head_id) {
            params.push(head_id);
            query += ` AND i.head_id = $${params.length}`;
        }
        if (payment_method) {
            params.push(payment_method);
            query += ` AND i.payment_method = $${params.length}`;
        }
        if (search) {
            params.push(`%${search}%`);
            query += ` AND (i.income_title ILIKE $${params.length} OR i.received_from ILIKE $${params.length} OR i.reference_no ILIKE $${params.length})`;
        }

        const result = await pool.query(query, params);
        res.json(result.rows[0]);
    } catch (err) {
        console.error('Incomes stats error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.get('/stats/by-head', async (req, res) => {
    try {
        const { academic_year_id } = req.query;
        const { from_date, to_date } = resolveDateRange(req.query);
        const activeYear = await getActiveAcademicYear(pool);

        let query = `
            SELECT
                h.head_name,
                COUNT(i.income_id) as income_count,
                COALESCE(SUM(i.amount), 0) as total_amount
            FROM income_heads h
            LEFT JOIN incomes i ON h.head_id = i.head_id
            WHERE 1=1
        `;
        const params = [];
        query = applyAcademicYearFilter(query, params, academic_year_id, activeYear);

        if (from_date) {
            params.push(from_date);
            query += ` AND i.income_date::date >= $${params.length}::date`;
        }
        if (to_date) {
            params.push(to_date);
            query += ` AND i.income_date::date <= $${params.length}::date`;
        }

        query += ' GROUP BY h.head_name ORDER BY total_amount DESC';

        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const activeYear = await getActiveAcademicYear(pool);

        const result = await pool.query(
            `SELECT i.*, h.head_name, ay.year_name AS academic_year_name, COALESCE(ay.is_active, TRUE) AS is_active_year
             FROM incomes i
             LEFT JOIN income_heads h ON i.head_id = h.head_id
             LEFT JOIN academic_years ay ON ay.id = i.academic_year_id
             WHERE i.income_id = $1`,
            [id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Income not found' });
        }

        const rec = result.rows[0];
        if (!rec.academic_year_id && activeYear?.id) {
            rec.academic_year_id = activeYear.id;
            rec.academic_year_name = activeYear.year_name;
            rec.is_active_year = true;
        }

        res.json({ income: rec, active_year: activeYear });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/', async (req, res) => {
    try {
        const {
            head_id,
            income_title,
            amount,
            income_date,
            payment_method,
            reference_no,
            received_from,
            description,
            status,
            academic_year_id
        } = req.body;

        if (!head_id || !income_title || !amount) {
            return res.status(400).json({ error: 'Head, title, and amount are required' });
        }

        const activeYear = await getActiveAcademicYear(pool);
        const reqYearId = academic_year_id ? Number(academic_year_id) : (activeYear?.id || null);

        if (reqYearId) {
            const yearCheck = await pool.query(`SELECT id, year_name, is_active FROM academic_years WHERE id = $1`, [reqYearId]);
            if (yearCheck.rows.length > 0 && yearCheck.rows[0].is_active === false) {
                return res.status(403).json({
                    error: `Fiscal/Academic Year (${yearCheck.rows[0].year_name}) is closed. New income can only be recorded in the active Academic Year.`
                });
            }
        }

        const result = await pool.query(
            `INSERT INTO incomes (
                head_id, income_title, amount, income_date,
                payment_method, reference_no, received_from, description, status, academic_year_id
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING *`,
            [
                head_id,
                income_title,
                amount,
                income_date || new Date(),
                payment_method || null,
                reference_no || null,
                received_from || null,
                description || null,
                status || 'received',
                reqYearId
            ]
        );

        const newIncome = result.rows[0];

        try {
            const { notifyPermission } = require('../utils/notify');
            await notifyPermission('income.list', {
                type: 'income',
                title: `New Income: PKR ${parseFloat(amount).toLocaleString('en-PK')} 💰`,
                message: `${income_title} recorded (Received from: ${received_from || 'N/A'}). Status: ${(status || 'received').toUpperCase()}.`,
                link: '/income/list',
                clientOrPool: pool
            });
        } catch (notifErr) {
            console.error('Income notification error:', notifErr.message);
        }

        res.status(201).json({
            message: 'Income recorded successfully',
            income: newIncome
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.put('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const {
            head_id,
            income_title,
            amount,
            income_date,
            payment_method,
            reference_no,
            received_from,
            description,
            status
        } = req.body;

        const checkRes = await pool.query(
            `SELECT i.income_id, i.academic_year_id, ay.year_name, ay.is_active
             FROM incomes i
             LEFT JOIN academic_years ay ON ay.id = i.academic_year_id
             WHERE i.income_id = $1`,
            [id]
        );

        if (checkRes.rows.length === 0) {
            return res.status(404).json({ error: 'Income not found' });
        }

        const existing = checkRes.rows[0];
        if (existing.academic_year_id && existing.is_active === false) {
            return res.status(403).json({
                error: `Fiscal/Academic Year (${existing.year_name || 'Closed'}) is closed. Income from previous years is read-only and cannot be modified.`
            });
        }

        const result = await pool.query(
            `UPDATE incomes SET
                head_id = $1,
                income_title = $2,
                amount = $3,
                income_date = $4,
                payment_method = $5,
                reference_no = $6,
                received_from = $7,
                description = $8,
                status = $9,
                updated_at = CURRENT_TIMESTAMP
            WHERE income_id = $10
            RETURNING *`,
            [
                head_id,
                income_title,
                amount,
                income_date,
                payment_method,
                reference_no,
                received_from,
                description,
                status,
                id
            ]
        );

        res.json({
            message: 'Income updated successfully',
            income: result.rows[0]
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.patch('/:id/status', async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!['pending', 'received', 'cancelled'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status' });
        }

        const checkRes = await pool.query(
            `SELECT i.income_id, i.academic_year_id, ay.year_name, ay.is_active
             FROM incomes i
             LEFT JOIN academic_years ay ON ay.id = i.academic_year_id
             WHERE i.income_id = $1`,
            [id]
        );

        if (checkRes.rows.length === 0) {
            return res.status(404).json({ error: 'Income not found' });
        }

        const existing = checkRes.rows[0];
        if (existing.academic_year_id && existing.is_active === false) {
            return res.status(403).json({
                error: `Fiscal/Academic Year (${existing.year_name || 'Closed'}) is closed. Income from previous years is read-only and cannot be modified.`
            });
        }

        const result = await pool.query(
            `UPDATE incomes SET status = $1, updated_at = CURRENT_TIMESTAMP
             WHERE income_id = $2
             RETURNING *`,
            [status, id]
        );

        res.json({
            message: 'Status updated successfully',
            income: result.rows[0]
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const checkRes = await pool.query(
            `SELECT i.income_id, i.academic_year_id, ay.year_name, ay.is_active
             FROM incomes i
             LEFT JOIN academic_years ay ON ay.id = i.academic_year_id
             WHERE i.income_id = $1`,
            [id]
        );

        if (checkRes.rows.length === 0) {
            return res.status(404).json({ error: 'Income not found' });
        }

        const existing = checkRes.rows[0];
        if (existing.academic_year_id && existing.is_active === false) {
            return res.status(403).json({
                error: `Fiscal/Academic Year (${existing.year_name || 'Closed'}) is closed. Income from previous years is read-only and cannot be deleted.`
            });
        }

        await pool.query('DELETE FROM incomes WHERE income_id = $1', [id]);
        res.json({ message: 'Income deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
