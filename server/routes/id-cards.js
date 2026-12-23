const router = require('express').Router();
const pool = require('../db');

const ALLOWED_TYPES = new Set(['student', 'employee']);
const STUDENT_DESIGNS = new Set(['emerald', 'crest', 'sunrise', 'ribbon', 'navyband']);
const EMPLOYEE_DESIGNS = new Set(['executive', 'staffsplit', 'lanyard', 'slate', 'goldline']);
const ALL_DESIGNS = new Set([...STUDENT_DESIGNS, ...EMPLOYEE_DESIGNS]);
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const PRESETS = new Set(['cr80', 'cr80p', 'badge', 'a7', 'a7p', 'biz', 'custom']);

function defaultDesign(cardType) {
    return cardType === 'employee' ? 'executive' : 'emerald';
}

function defaultLayout() {
    return {
        showPhoto: true,
        cardsPerRow: 2,
        nameSize: 'regular',
        orientation: 'landscape',
        sizePreset: 'cr80',
        widthMm: 86,
        heightMm: 54,
        radiusMm: 4,
        photoShape: 'rounded',
        photoPosition: 'left',
        showKindChip: true,
        themes: {},
    };
}

function clampMm(n, fallback, min = 40, max = 150) {
    const x = Number(n);
    if (!Number.isFinite(x)) return fallback;
    return Math.round(Math.min(max, Math.max(min, x)) * 10) / 10;
}

function hexOr(v, fallback) {
    if (typeof v === 'string' && HEX.test(v.trim())) return v.trim();
    return fallback;
}

function normalizeTheme(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const theme = {
        primary: hexOr(raw.primary),
        accent: hexOr(raw.accent),
        background: hexOr(raw.background),
        text: hexOr(raw.text),
        headerText: hexOr(raw.headerText),
        footerText: hexOr(raw.footerText),
    };
    const cleaned = {};
    for (const [k, v] of Object.entries(theme)) {
        if (v) cleaned[k] = v;
    }
    return Object.keys(cleaned).length ? cleaned : null;
}

function normalizeLayout(raw) {
    const base = defaultLayout();
    if (!raw || typeof raw !== 'object') return base;
    const widthMm = clampMm(raw.widthMm, base.widthMm);
    const heightMm = clampMm(raw.heightMm, base.heightMm);
    const themes = {};
    if (raw.themes && typeof raw.themes === 'object') {
        for (const [key, value] of Object.entries(raw.themes)) {
            if (!ALL_DESIGNS.has(key)) continue;
            const theme = normalizeTheme(value);
            if (theme) themes[key] = theme;
        }
    }
    return {
        showPhoto: raw.showPhoto !== false,
        cardsPerRow: [1, 2, 3].includes(Number(raw.cardsPerRow)) ? Number(raw.cardsPerRow) : 2,
        nameSize: raw.nameSize === 'compact' ? 'compact' : 'regular',
        orientation: raw.orientation === 'portrait' || heightMm > widthMm ? 'portrait' : 'landscape',
        sizePreset: PRESETS.has(raw.sizePreset) ? raw.sizePreset : 'custom',
        widthMm,
        heightMm,
        radiusMm: clampMm(raw.radiusMm, 4, 0, 16),
        photoShape: ['rounded', 'round', 'square'].includes(raw.photoShape) ? raw.photoShape : 'rounded',
        photoPosition: ['left', 'right', 'top'].includes(raw.photoPosition) ? raw.photoPosition : 'left',
        showKindChip: raw.showKindChip !== false,
        themes,
    };
}

function normalizeDesign(cardType, designKey) {
    const allowed = cardType === 'employee' ? EMPLOYEE_DESIGNS : STUDENT_DESIGNS;
    if (designKey && allowed.has(String(designKey))) return String(designKey);
    return defaultDesign(cardType);
}

async function ensureRow(cardType) {
    await pool.query(
        `INSERT INTO id_card_settings (card_type, design_key, valid_until, layout_json)
         VALUES ($1, $2, NULL, $3::jsonb)
         ON CONFLICT (card_type) DO NOTHING`,
        [cardType, defaultDesign(cardType), JSON.stringify(defaultLayout())]
    );
}

router.get('/settings/:type', async (req, res) => {
    try {
        const cardType = String(req.params.type || '').toLowerCase();
        if (!ALLOWED_TYPES.has(cardType)) {
            return res.status(400).json({ error: 'Invalid card type' });
        }
        await ensureRow(cardType);
        const result = await pool.query(
            'SELECT card_type, design_key, valid_until, layout_json, updated_at FROM id_card_settings WHERE card_type = $1',
            [cardType]
        );
        const row = result.rows[0];
        res.json({
            card_type: row.card_type,
            design_key: normalizeDesign(cardType, row.design_key),
            valid_until: row.valid_until,
            layout: normalizeLayout(row.layout_json),
            updated_at: row.updated_at,
        });
    } catch (err) {
        console.error('GET /id-cards/settings:', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

router.put('/settings/:type', async (req, res) => {
    try {
        const cardType = String(req.params.type || '').toLowerCase();
        if (!ALLOWED_TYPES.has(cardType)) {
            return res.status(400).json({ error: 'Invalid card type' });
        }

        const design_key = normalizeDesign(cardType, req.body.design_key);
        const layout = normalizeLayout(req.body.layout);
        let valid_until = req.body.valid_until || null;
        if (valid_until) {
            const d = new Date(valid_until);
            if (Number.isNaN(d.getTime())) valid_until = null;
        }

        await ensureRow(cardType);
        const result = await pool.query(
            `UPDATE id_card_settings
             SET design_key = $1,
                 valid_until = $2,
                 layout_json = $3::jsonb,
                 updated_at = CURRENT_TIMESTAMP
             WHERE card_type = $4
             RETURNING card_type, design_key, valid_until, layout_json, updated_at`,
            [design_key, valid_until, JSON.stringify(layout), cardType]
        );
        const row = result.rows[0];
        res.json({
            card_type: row.card_type,
            design_key: row.design_key,
            valid_until: row.valid_until,
            layout: normalizeLayout(row.layout_json),
            updated_at: row.updated_at,
        });
    } catch (err) {
        console.error('PUT /id-cards/settings:', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

module.exports = router;
