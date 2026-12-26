'use client';

function kids(el: Element | null, local: string): Element[] {
    if (!el) return [];
    return Array.from(el.children).filter(c => c.localName === local);
}

function first(el: Element | null, local: string): Element | null {
    return kids(el, local)[0] || null;
}

function deep(el: Element | null, local: string): Element | null {
    if (!el) return null;
    if (el.localName === local) return el;
    for (const c of Array.from(el.children)) {
        const hit = deep(c, local);
        if (hit) return hit;
    }
    return null;
}

function allDeep(el: Element | null, local: string): Element[] {
    if (!el) return [];
    const out: Element[] = [];
    if (el.localName === local) out.push(el);
    for (const c of Array.from(el.children)) out.push(...allDeep(c, local));
    return out;
}

function wVal(el: Element | null, attr = 'val'): string {
    if (!el) return '';
    return el.getAttribute(attr) || el.getAttribute(`w:${attr}`) || '';
}

function hasOn(el: Element | null) {
    if (!el) return false;
    const v = wVal(el).toLowerCase();
    return v !== '0' && v !== 'false' && v !== 'off';
}

function esc(s: string) {
    return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function halfPt(val: string) {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n) || n <= 0) return '';
    return `${n / 2}pt`;
}

function hexColor(val: string) {
    const v = String(val || '').replace('#', '');
    if (!/^[0-9A-Fa-f]{6}$/.test(v)) return '';
    return `#${v}`;
}

function cssJoin(parts: Record<string, string | undefined>) {
    return Object.entries(parts)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}: ${v}`)
        .join('; ');
}

type RunStyle = {
    font?: string;
    size?: string;
    color?: string;
    highlight?: string;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
    sub?: boolean;
    sup?: boolean;
};

type ParStyle = {
    align?: string;
    indent?: string;
    spaceBefore?: string;
    spaceAfter?: string;
    line?: string;
    heading?: number | null;
};

function parseRpr(rPr: Element | null, theme: { major: string; minor: string }): RunStyle {
    if (!rPr) return {};
    const fonts = first(rPr, 'rFonts');
    let font = '';
    if (fonts) {
            font = fonts.getAttribute('w:ascii') || fonts.getAttribute('ascii')
            || fonts.getAttribute('w:hAnsi') || fonts.getAttribute('hAnsi')
            || fonts.getAttribute('w:eastAsia') || fonts.getAttribute('eastAsia') || '';
        const themeKey = fonts.getAttribute('w:asciiTheme') || fonts.getAttribute('asciiTheme') || '';
        if (!font && themeKey) {
            font = /major/i.test(themeKey) ? theme.major : theme.minor;
        }
    }
    const sz = first(rPr, 'szCs') || first(rPr, 'sz');
    const colorEl = first(rPr, 'color');
    const color = hexColor(wVal(colorEl));
    const hl = first(rPr, 'highlight');
    const shd = first(rPr, 'shd');
    const highlight = wVal(hl) || hexColor(shd?.getAttribute('w:fill') || shd?.getAttribute('fill') || '');
    const vert = wVal(first(rPr, 'vertAlign')).toLowerCase();
    return {
        font,
        size: halfPt(wVal(sz)),
        color: color && color.toLowerCase() !== '#000000' ? color : undefined,
        highlight: highlight && highlight !== 'none' ? highlight : undefined,
        bold: !!first(rPr, 'b') && hasOn(first(rPr, 'b')),
        italic: !!first(rPr, 'i') && hasOn(first(rPr, 'i')),
        underline: !!first(rPr, 'u') && wVal(first(rPr, 'u')).toLowerCase() !== 'none',
        strike: !!(first(rPr, 'strike') || first(rPr, 'dstrike')),
        sub: vert === 'subscript',
        sup: vert === 'superscript',
    };
}

function parsePpr(pPr: Element | null, styleMap: Record<string, { p: ParStyle; r: RunStyle }>): ParStyle {
    if (!pPr) return {};
    const styleId = wVal(first(pPr, 'pStyle'));
    const fromStyle = styleMap[styleId]?.p || {};
    const jc = wVal(first(pPr, 'jc')).toLowerCase();
    const align = ({ left: 'left', center: 'center', right: 'right', both: 'justify', distribute: 'justify' } as Record<string, string>)[jc] || fromStyle.align;
    const ind = first(pPr, 'ind');
    const leftTwips = parseInt(ind?.getAttribute('w:left') || ind?.getAttribute('left') || '0', 10);
    const indent = leftTwips > 0 ? `${Math.round(leftTwips / 20)}px` : fromStyle.indent;
    const sp = first(pPr, 'spacing');
    const before = halfPt(String(parseInt(sp?.getAttribute('w:before') || sp?.getAttribute('before') || '0', 10) / 10 || ''));
    const after = halfPt(String(parseInt(sp?.getAttribute('w:after') || sp?.getAttribute('after') || '0', 10) / 10 || ''));
    const line = sp?.getAttribute('w:line') || sp?.getAttribute('line');
    const lineRule = sp?.getAttribute('w:lineRule') || sp?.getAttribute('lineRule') || '';
    let lineHeight = fromStyle.line;
    if (line && lineRule !== 'atLeast') {
        const n = parseInt(line, 10);
        if (n > 0) lineHeight = lineRule === 'exact' ? `${n / 20}pt` : String(Math.round((n / 240) * 100) / 100);
    }
    const heading = fromStyle.heading ?? headingFromStyle(styleId);
    return {
        align,
        indent,
        spaceBefore: before || fromStyle.spaceBefore,
        spaceAfter: after || fromStyle.spaceAfter,
        line: lineHeight,
        heading,
    };
}

function headingFromStyle(id: string): number | null {
    const s = String(id || '');
    const m = s.match(/heading\s*([1-6])/i) || s.match(/^h([1-6])$/i);
    if (m) return Number(m[1]);
    if (/^title$/i.test(s)) return 1;
    if (/subtitle/i.test(s)) return 2;
    return null;
}

function mergeRun(base: RunStyle, extra: RunStyle): RunStyle {
    return { ...base, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== false && v !== '')) };
}

function runHtml(text: string, st: RunStyle) {
    if (!text) return '';
    const css = cssJoin({
        'font-family': st.font ? `"${st.font}", Calibri, Arial, sans-serif` : undefined,
        'font-size': st.size,
        color: st.color,
        'background-color': st.highlight && st.highlight.startsWith('#') ? st.highlight : undefined,
        'font-weight': st.bold ? '700' : undefined,
        'font-style': st.italic ? 'italic' : undefined,
        'text-decoration': [st.underline ? 'underline' : '', st.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
        'vertical-align': st.sub ? 'sub' : st.sup ? 'super' : undefined,
    });
    let inner = esc(text).replace(/ {2}/g, ' &nbsp;');
    if (st.bold) inner = `<strong>${inner}</strong>`;
    if (st.italic) inner = `<em>${inner}</em>`;
    if (st.underline) inner = `<u>${inner}</u>`;
    if (st.strike) inner = `<s>${inner}</s>`;
    if (st.sub) inner = `<sub>${inner}</sub>`;
    if (st.sup) inner = `<sup>${inner}</sup>`;
    return css ? `<span style="${css}">${inner}</span>` : inner;
}

function parseStyles(xml: string, theme: { major: string; minor: string }) {
    const map: Record<string, { p: ParStyle; r: RunStyle }> = {};
    if (!xml) return map;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    for (const st of allDeep(doc.documentElement, 'style')) {
        const id = st.getAttribute('w:styleId') || st.getAttribute('styleId') || '';
        if (!id) continue;
        const pPr = first(st, 'pPr');
        const rPr = first(st, 'rPr');
        map[id] = {
            p: { ...parsePpr(pPr, {}), heading: headingFromStyle(id) || headingFromStyle(wVal(first(st, 'name'))) },
            r: parseRpr(rPr, theme),
        };
    }
    return map;
}

function parseTheme(xml: string) {
    const theme = { major: 'Calibri', minor: 'Calibri' };
    if (!xml) return theme;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const majors = allDeep(doc.documentElement, 'majorFont');
    const minors = allDeep(doc.documentElement, 'minorFont');
    const latin = (el: Element | null) => {
        const n = el ? deep(el, 'latin') : null;
        return n?.getAttribute('typeface') || '';
    };
    theme.major = latin(majors[0]) || theme.major;
    theme.minor = latin(minors[0]) || theme.minor;
    return theme;
}

function parseRels(xml: string) {
    const map: Record<string, string> = {};
    if (!xml) return map;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    for (const rel of allDeep(doc.documentElement, 'Relationship')) {
        const id = rel.getAttribute('Id') || '';
        const target = rel.getAttribute('Target') || '';
        if (id && target) map[id] = target.replace(/^\//, '');
    }
    return map;
}

async function imageData(zip: any, target: string) {
    const path = target.startsWith('word/') ? target : `word/${target.replace(/^\.\//, '')}`;
    const file = zip.file(path) || zip.file(path.replace(/^word\//, ''));
    if (!file) return '';
    const base64 = await file.async('base64');
    const ext = path.split('.').pop()?.toLowerCase() || 'png';
    const mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : ext === 'svg' ? 'image/svg+xml' : 'image/jpeg';
    return `data:${mime};base64,${base64}`;
}

function twipBorder(el: Element | null) {
    if (!el) return '';
    const sz = parseInt(el.getAttribute('w:sz') || el.getAttribute('sz') || '0', 10);
    const color = hexColor(el.getAttribute('w:color') || el.getAttribute('color') || '000000') || '#333333';
    const val = (el.getAttribute('w:val') || el.getAttribute('val') || 'single').toLowerCase();
    if (!sz || val === 'nil' || val === 'none') return 'none';
    return `${Math.max(1, Math.round(sz / 8))}px solid ${color}`;
}

export async function docxFileToHtml(file: File): Promise<string> {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf.slice(0, 2));
    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!isZip) {
        const mammothMod: any = await import('mammoth');
        const mammoth = mammothMod.default || mammothMod;
        const result = await mammoth.convertToHtml({ arrayBuffer: buf });
        return result.value || '<p></p>';
    }
    const zipMod: any = await import('jszip');
    const JSZip = zipMod.default || zipMod;
    const zip = await JSZip.loadAsync(buf);
    const documentXml = await zip.file('word/document.xml')?.async('string');
    if (!documentXml) throw new Error('This Word file could not be read');
    const [stylesXml, relsXml, themeXml] = await Promise.all([
        zip.file('word/styles.xml')?.async('string') || '',
        zip.file('word/_rels/document.xml.rels')?.async('string') || '',
        zip.file('word/theme/theme1.xml')?.async('string') || '',
    ]);
    const theme = parseTheme(themeXml || '');
    const styleMap = parseStyles(stylesXml || '', theme);
    const rels = parseRels(relsXml || '');
    const xml = new DOMParser().parseFromString(documentXml, 'application/xml');
    const body = deep(xml.documentElement, 'body');
    if (!body) throw new Error('This Word file has no document body');

    const htmlParts: string[] = [];

    const renderRuns = async (container: Element, base: RunStyle) => {
        let html = '';
        for (const child of Array.from(container.children)) {
            const name = child.localName;
            if (name === 'r') {
                const st = mergeRun(base, parseRpr(first(child, 'rPr'), theme));
                let text = '';
                for (const t of kids(child, 't')) text += t.textContent || '';
                if (first(child, 'tab')) text += '\t';
                if (first(child, 'br') || first(child, 'cr')) html += '<br>';
                if (deep(child, 'drawing') || deep(child, 'pict')) {
                    const blip = deep(child, 'blip');
                    const embed = blip?.getAttribute('r:embed') || blip?.getAttribute('embed') || '';
                    const target = rels[embed];
                    if (target) {
                        const src = await imageData(zip, target);
                        if (src) html += `<img src="${src}" alt="" style="max-width:100%;height:auto" />`;
                    }
                }
                if (text) html += runHtml(text.replace(/\t/g, '\u00a0\u00a0\u00a0\u00a0'), st);
            } else if (name === 'hyperlink') {
                const inner = await renderRuns(child, base);
                const rid = child.getAttribute('r:id') || '';
                const href = rels[rid] || '#';
                html += `<a href="${esc(href)}">${inner}</a>`;
            } else if (name === 'ins' || name === 'del' || name === 'smartTag' || name === 'sdt') {
                const content = first(child, 'sdtContent') || child;
                html += await renderRuns(content, base);
            }
        }
        return html;
    };

    const renderParagraph = async (p: Element) => {
        const pPr = first(p, 'pPr');
        const styleId = wVal(first(pPr, 'pStyle'));
        const baseRun = styleMap[styleId]?.r || {};
        const par = parsePpr(pPr, styleMap);
        const inner = await renderRuns(p, baseRun);
        const css = cssJoin({
            'text-align': par.align,
            'margin-left': par.indent,
            'margin-top': par.spaceBefore,
            'margin-bottom': par.spaceAfter,
            'line-height': par.line,
        });
        const styleAttr = css ? ` style="${css}"` : '';
        if (first(pPr, 'numPr') && inner) {
            return `<p${styleAttr}>• ${inner}</p>`;
        }
        if (par.heading && inner) {
            return `<h${par.heading}${styleAttr}>${inner}</h${par.heading}>`;
        }
        return `<p${styleAttr}>${inner || '<br>'}</p>`;
    };

    const renderTable = async (tbl: Element) => {
        const rows = kids(tbl, 'tr');
        let html = '<table style="border-collapse:collapse;width:100%">';
        for (const tr of rows) {
            html += '<tr>';
            for (const tc of kids(tr, 'tc')) {
                const tcPr = first(tc, 'tcPr');
                const span = wVal(first(tcPr, 'gridSpan')) || '1';
                const shd = first(tcPr, 'shd');
                const fill = hexColor(shd?.getAttribute('w:fill') || shd?.getAttribute('fill') || '');
                const borders = first(tcPr, 'tcBorders');
                const bcss = borders ? cssJoin({
                    'border-top': twipBorder(first(borders, 'top')),
                    'border-right': twipBorder(first(borders, 'right')),
                    'border-bottom': twipBorder(first(borders, 'bottom')),
                    'border-left': twipBorder(first(borders, 'left')),
                }) : 'border: 1px solid #333';
                const bg = fill && fill.toLowerCase() !== '#ffffff' && fill.toLowerCase() !== '#auto' ? `background:${fill};` : '';
                const colspan = Number(span) > 1 ? ` colspan="${span}"` : '';
                let cell = '';
                for (const p of kids(tc, 'p')) cell += await renderParagraph(p);
                html += `<td${colspan} style="padding:6px 8px;vertical-align:top;${bg}${bcss}">${cell || '&nbsp;'}</td>`;
            }
            html += '</tr>';
        }
        html += '</table>';
        return html;
    };

    for (const child of Array.from(body.children)) {
        if (child.localName === 'p') htmlParts.push(await renderParagraph(child));
        else if (child.localName === 'tbl') htmlParts.push(await renderTable(child));
        else if (child.localName === 'sectPr') continue;
    }

    const html = htmlParts.join('');
    return html.trim() ? html : '<p></p>';
}
