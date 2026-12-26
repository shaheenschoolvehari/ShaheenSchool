export const PLAN_API = process.env.NEXT_PUBLIC_API_URL || 'https://shaheenschool.onrender.com';

export function isPlanningLead(user: { role_name?: string } | null | undefined) {
    const n = String(user?.role_name || '').toLowerCase();
    return n.includes('admin') || n.includes('principal') || n.includes('vice') || n.includes('coordinator');
}

export function planUrl(path: string, userId?: number | string, extra?: Record<string, string | number | undefined>) {
    const q = new URLSearchParams();
    if (userId) q.set('user_id', String(userId));
    if (extra) {
        Object.entries(extra).forEach(([k, v]) => {
            if (v != null && v !== '') q.set(k, String(v));
        });
    }
    const qs = q.toString();
    return `${PLAN_API}${path}${qs ? `?${qs}` : ''}`;
}

export async function planGet<T = any>(path: string, userId?: number | string, extra?: Record<string, string | number | undefined>): Promise<T> {
    const res = await fetch(planUrl(path, userId, extra), { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data as T;
}

export async function planSend<T = any>(path: string, method: string, userId: number | string, body?: object): Promise<T> {
    const res = await fetch(planUrl(path, userId), {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(body || {}), user_id: userId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data as T;
}

export const STATUS_STYLE: Record<string, { bg: string; color: string; label: string }> = {
    draft: { bg: '#f1f5f9', color: '#475569', label: 'Draft' },
    submitted: { bg: '#ecfeff', color: '#0e7490', label: 'Submitted' },
    in_review: { bg: '#fff7ed', color: '#c2410c', label: 'In review' },
    approved: { bg: '#ecfdf5', color: '#047857', label: 'Approved' },
    published: { bg: '#215E61', color: '#fff', label: 'Published' },
    rejected: { bg: '#fef2f2', color: '#dc2626', label: 'Rejected' },
};

export function downloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

export function exportHtmlAsDoc(html: string, title: string) {
    exportHtmlAsWord(html, title, 'doc');
}

export function exportHtmlAsWord(html: string, title: string, ext: 'doc' | 'docx' = 'doc') {
    const doc = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:Calibri,Arial,sans-serif;font-size:12pt;line-height:1.45}h1{font-size:18pt}table{border-collapse:collapse}td,th{border:1px solid #333;padding:4px}</style></head><body>${html}</body></html>`;
    const mime = ext === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/msword';
    downloadBlob(new Blob(['\ufeff', doc], { type: mime }), `${safeFile(title)}.${ext}`);
}

export function safeFile(name: string) {
    return String(name || 'file').replace(/[^\w]+/g, '_').slice(0, 80);
}

export type TimetableLike = {
    name?: string;
    class_name?: string;
    section_name?: string;
    year_name?: string;
    class_teacher_name?: string;
    days?: string[];
    periods?: Array<{ id: string; label: string; start: string; end: string; is_break?: boolean; break_name?: string }>;
    slots?: Array<{ day: string; period_id: string; subject_name?: string; teacher_name?: string; room?: string }>;
};

export type SchoolBrand = { school_name?: string; logo_url?: string; address?: string; tagline?: string };

export function resolveLogo(url?: string) {
    if (!url) return '';
    if (/^https?:|^data:/i.test(url)) return url;
    return `${PLAN_API}${url}`;
}

export function timetableToRows(tt: TimetableLike, school?: SchoolBrand): string[][] {
    const days = tt.days || [];
    const periods = tt.periods || [];
    const slots = tt.slots || [];
    const schoolLine = [school?.school_name, school?.tagline].filter(Boolean).join('  |  ');
    const classLine = [
        [tt.class_name, tt.section_name].filter(Boolean).join(' / ') || tt.name,
        tt.year_name,
        tt.class_teacher_name ? `Class Teacher: ${tt.class_teacher_name}` : '',
    ].filter(Boolean).join('  |  ');
    const rows: string[][] = [];
    if (schoolLine) rows.push([schoolLine]);
    if (classLine) rows.push([classLine]);
    rows.push([]);
    rows.push(['Period', 'Time', ...days]);
    for (const p of periods) {
        const row = [p.label, `${p.start || ''} - ${p.end || ''}`];
        for (const d of days) {
            if (p.is_break) {
                row.push(p.break_name || p.label);
                continue;
            }
            const s = slots.find(x => x.day === d && String(x.period_id) === String(p.id));
            if (!s) { row.push(''); continue; }
            row.push([s.subject_name, s.teacher_name, s.room].filter(Boolean).join(' / '));
        }
        rows.push(row);
    }
    return rows;
}

export async function exportTimetableXlsx(tt: TimetableLike, school?: SchoolBrand) {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet(timetableToRows(tt, school));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Timetable');
    XLSX.writeFile(wb, `${safeFile(tt.name || 'timetable')}.xlsx`);
}

export async function exportTimetableCsv(tt: TimetableLike, school?: SchoolBrand) {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet(timetableToRows(tt, school));
    const csv = XLSX.utils.sheet_to_csv(ws);
    downloadBlob(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' }), `${safeFile(tt.name || 'timetable')}.csv`);
}

export function letterheadHtml(tt: TimetableLike, school?: SchoolBrand) {
    const logo = resolveLogo(school?.logo_url);
    const cls = [tt.class_name, tt.section_name].filter(Boolean).join(' / ');
    return `
      <div style="display:flex;align-items:center;gap:12px;border-bottom:2px solid #215E61;padding-bottom:8px;margin-bottom:10px">
        ${logo ? `<img src="${logo}" width="52" height="52" />` : ''}
        <div>
          <div style="font-size:18px;font-weight:800;color:#215E61">${school?.school_name || 'School Timetable'}</div>
          <div style="font-size:12px;color:#64748b">${[school?.tagline, cls, tt.year_name].filter(Boolean).join(' | ')}</div>
          ${tt.class_teacher_name ? `<div style="font-size:12px;color:#215E61">Class Teacher: ${tt.class_teacher_name}</div>` : ''}
        </div>
      </div>`;
}

export function exportTimetableDoc(tt: TimetableLike, school?: SchoolBrand) {
    const rows = timetableToRows(tt);
    const start = rows.findIndex(r => r[0] === 'Period');
    const grid = (start >= 0 ? rows.slice(start) : rows);
    const table = grid.map((r, i) => `<tr>${r.map(c => i === 0 ? `<th>${c}</th>` : `<td>${c}</td>`).join('')}</tr>`).join('');
    exportHtmlAsDoc(`${letterheadHtml(tt, school)}<table>${table}</table>`, tt.name || 'timetable');
}

export async function parseTimetableFile(file: File): Promise<{ days: string[]; rows: string[][] }> {
    const XLSX = await import('xlsx');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const aoa: string[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false }) as string[][];
    const headerIdx = aoa.findIndex(r => String(r?.[0] || '').toLowerCase().includes('period'));
    if (headerIdx < 0) throw new Error('Could not find a Period column in this file');
    const header = (aoa[headerIdx] || []).map(c => String(c || '').trim());
    const days = header.slice(2).filter(Boolean);
    const rows = aoa.slice(headerIdx + 1).filter(r => r && r.length && r[0]);
    return { days, rows: rows.map(r => r.map(c => String(c || '').trim())) };
}
