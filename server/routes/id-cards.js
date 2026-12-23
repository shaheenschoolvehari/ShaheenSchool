const router = require('express').Router();
const pool = require('../db');

const ALLOWED_TYPES = new Set(['student', 'employee']);
const ALL_DESIGNS = new Set([
    'emerald', 'crest', 'sunrise', 'ribbon', 'navyband',
    'executive', 'staffsplit', 'lanyard', 'slate', 'goldline',
    'rusafi', 'cornercut', 'waveteal', 'orangewave', 'diagstripe',
    'portraitglow', 'ribbonlane', 'geoheader', 'archphoto',
    'metro', 'duotone', 'frame', 'badgecircle', 'aurora', 'linen', 'pulse',
]);
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const PRESETS = new Set(['cr80', 'cr80p', 'badge', 'a7', 'a7p', 'biz', 'custom']);
const ALIGNS = new Set(['left', 'center', 'right']);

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
        elements: {},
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
    const cleaned = {};
    for (const key of ['primary', 'accent', 'background', 'text', 'headerText', 'footerText']) {
        const v = hexOr(raw[key]);
        if (v) cleaned[key] = v;
    }
    return Object.keys(cleaned).length ? cleaned : null;
}

function pickAlign(v) {
    return ALIGNS.has(v) ? v : undefined;
}

function normalizeElements(raw) {
    if (!raw || typeof raw !== 'object') return {};
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        if (!ALL_DESIGNS.has(key) || !value || typeof value !== 'object') continue;
        const el = {};
        for (const numKey of ['logoW', 'logoH', 'photoW', 'photoH', 'schoolSize', 'nameSize', 'roleSize', 'idSize', 'validSize', 'qrSize']) {
            if (value[numKey] != null && Number.isFinite(Number(value[numKey]))) el[numKey] = Number(value[numKey]);
        }
        for (const boolKey of ['schoolBold', 'nameBold', 'roleBold', 'idBold', 'showAdmission', 'validBold', 'qrShow']) {
            if (typeof value[boolKey] === 'boolean') el[boolKey] = value[boolKey];
        }
        for (const alignKey of ['schoolAlign', 'nameAlign', 'roleAlign', 'idAlign', 'validAlign']) {
            const a = pickAlign(value[alignKey]);
            if (a) el[alignKey] = a;
        }
        if (Object.keys(el).length) out[key] = el;
    }
    return out;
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
        elements: normalizeElements(raw.elements),
    };
}

function normalizeDesign(_cardType, designKey) {
    if (designKey && ALL_DESIGNS.has(String(designKey))) return String(designKey);
    return defaultDesign(_cardType);
}

async function ensureRow(cardType) {
    await pool.query(
        `INSERT INTO id_card_settings (card_type, design_key, valid_until, layout_json)
         VALUES ($1, $2, NULL, $3::jsonb)
         ON CONFLICT (card_type) DO NOTHING`,
        [cardType, defaultDesign(cardType), JSON.stringify(defaultLayout())]
    );
}

function mediaLogo(logoUrl) {
    return logoUrl || '';
}

router.get('/public/:kind/:id', async (req, res) => {
    try {
        const kind = String(req.params.kind || '').toLowerCase();
        const id = req.params.id;
        if (!ALLOWED_TYPES.has(kind)) return res.status(400).json({ error: 'Invalid type' });

        const schoolRes = await pool.query('SELECT school_name, logo_url, tagline, address, contact_number FROM school_settings LIMIT 1');
        const school = schoolRes.rows[0] || {};
        const setRes = await pool.query('SELECT valid_until FROM id_card_settings WHERE card_type = $1', [kind]);
        const validUntil = setRes.rows[0]?.valid_until || null;

        if (kind === 'student') {
            const r = await pool.query(
                `SELECT s.first_name, s.last_name, s.admission_no, c.class_name, sec.section_name, s.status
                 FROM students s
                 LEFT JOIN classes c ON s.class_id = c.class_id
                 LEFT JOIN sections sec ON s.section_id = sec.section_id
                 WHERE s.student_id = $1`,
                [id]
            );
            if (!r.rows.length) return res.status(404).json({ error: 'Not found' });
            const s = r.rows[0];
            return res.json({
                kind: 'student',
                school_name: school.school_name || 'School',
                logo_url: mediaLogo(school.logo_url),
                tagline: school.tagline || '',
                person_name: [s.first_name, s.last_name].filter(Boolean).join(' ').trim(),
                student_id: s.admission_no || '',
                class_section: [s.class_name, s.section_name].filter(Boolean).join(' — ') || '',
                valid_until: validUntil,
            });
        }

        const r = await pool.query(
            `SELECT first_name, last_name, designation, status FROM employees WHERE employee_id = $1`,
            [id]
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Not found' });
        const e = r.rows[0];
        return res.json({
            kind: 'employee',
            school_name: school.school_name || 'School',
            logo_url: mediaLogo(school.logo_url),
            tagline: school.tagline || '',
            person_name: [e.first_name, e.last_name].filter(Boolean).join(' ').trim(),
            job_role: e.designation || '',
            valid_until: validUntil,
        });
    } catch (err) {
        console.error('GET /id-cards/public:', err.message);
        res.status(500).json({ error: 'Server Error' });
    }
});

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
