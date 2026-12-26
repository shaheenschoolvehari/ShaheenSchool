const express = require('express');
const router = express.Router();
const pool = require('../db');

router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM income_heads ORDER BY head_name ASC');
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.get('/active', async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT * FROM income_heads WHERE is_active = true ORDER BY head_name ASC'
        );
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.get('/:id', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM income_heads WHERE head_id = $1', [req.params.id]);
        if (result.rows.length === 0) return res.status(404).json({ error: 'Income head not found' });
        res.json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/', async (req, res) => {
    try {
        const { head_name, description, is_active } = req.body;
        if (!head_name) return res.status(400).json({ error: 'Head name is required' });
        const result = await pool.query(
            `INSERT INTO income_heads (head_name, description, is_active)
             VALUES ($1, $2, $3) RETURNING *`,
            [head_name.trim(), description || null, is_active !== undefined ? is_active : true]
        );
        res.status(201).json({ message: 'Income head created successfully', head: result.rows[0] });
    } catch (err) {
        console.error(err);
        if (err.code === '23505') return res.status(400).json({ error: 'Income head already exists' });
        res.status(500).json({ error: 'Server error' });
    }
});

router.put('/:id', async (req, res) => {
    try {
        const { head_name, description, is_active } = req.body;
        const result = await pool.query(
            `UPDATE income_heads
             SET head_name = $1, description = $2, is_active = $3, updated_at = CURRENT_TIMESTAMP
             WHERE head_id = $4 RETURNING *`,
            [head_name, description, is_active, req.params.id]
        );
        if (result.rows.length === 0) return res.status(404).json({ error: 'Income head not found' });
        res.json({ message: 'Income head updated successfully', head: result.rows[0] });
    } catch (err) {
        console.error(err);
        if (err.code === '23505') return res.status(400).json({ error: 'Income head already exists' });
        res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/:id', async (req, res) => {
    try {
        const used = await pool.query('SELECT COUNT(*) FROM incomes WHERE head_id = $1', [req.params.id]);
        if (parseInt(used.rows[0].count) > 0) {
            return res.status(400).json({ error: 'Cannot delete head with existing income. Mark as inactive instead.' });
        }
        const result = await pool.query('DELETE FROM income_heads WHERE head_id = $1 RETURNING *', [req.params.id]);
        if (result.rows.length === 0) return res.status(404).json({ error: 'Income head not found' });
        res.json({ message: 'Income head deleted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
