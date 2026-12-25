'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import { Color } from '@tiptap/extension-color';
import { TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import FontFamily from '@tiptap/extension-font-family';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import { Extension } from '@tiptap/core';
import { useAuth } from '@/contexts/AuthContext';
import { showToast } from '@/utils/toastHelper';
import { PLAN_API, STATUS_STYLE, exportHtmlAsDoc, planGet, planSend, planUrl } from './api';
import './planning.css';

const FontSize = Extension.create({
    name: 'fontSize',
    addOptions() { return { types: ['textStyle'] }; },
    addGlobalAttributes() {
        return [{
            types: this.options.types,
            attributes: {
                fontSize: {
                    default: null,
                    parseHTML: (el: HTMLElement) => el.style.fontSize || null,
                    renderHTML: (attrs: { fontSize?: string | null }) => (attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {}),
                },
            },
        }];
    },
    addCommands() {
        return {
            setFontSize: (fontSize: string) => ({ chain }: any) => chain().setMark('textStyle', { fontSize }).run(),
            unsetFontSize: () => ({ chain }: any) => chain().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run(),
        };
    },
});

const FONTS = ['Calibri', 'Arial', 'Times New Roman', 'Georgia', 'Verdana', 'Tahoma', 'Courier New'];
const SIZES = ['10pt', '11pt', '12pt', '14pt', '16pt', '18pt', '20pt', '24pt', '28pt'];

function RibBtn({ icon, title, on, onClick }: { icon: string; title: string; on?: boolean; onClick: () => void }) {
    return (
        <button type="button" className={`pln-rib-btn ${on ? 'on' : ''}`} title={title} onClick={onClick}>
            <i className={`bi ${icon}`} />
        </button>
    );
}

export function PaperEditor({ documentId }: { documentId?: string }) {
    const { user } = useAuth();
    const router = useRouter();
    const [tab, setTab] = useState<'home' | 'insert' | 'layout' | 'file'>('home');
    const [meta, setMeta] = useState<any>({ classes: [], sections: [], subjects: [], years: [], templates: [] });
    const [saving, setSaving] = useState(false);
    const [paper, setPaper] = useState<any>({
        title: 'Untitled paper',
        paper_type: 'test',
        class_id: '',
        section_id: '',
        subject_id: '',
        academic_year_id: '',
        total_marks: '',
        duration_minutes: '',
        template_id: '',
        status: 'draft',
        content_html: '',
    });
    const [page, setPage] = useState({ size: 'a4', orient: 'portrait' });
    const [comment, setComment] = useState('');

    const editor = useEditor({
        extensions: [
            StarterKit,
            Underline,
            TextStyle,
            Color,
            FontFamily,
            FontSize,
            Highlight.configure({ multicolor: true }),
            TextAlign.configure({ types: ['heading', 'paragraph'] }),
            Table.configure({ resizable: true }),
            TableRow, TableHeader, TableCell,
            Image.configure({ allowBase64: true, inline: false }),
            Link.configure({ openOnClick: false }),
            Subscript, Superscript,
            Placeholder.configure({ placeholder: 'Start typing your paper…' }),
            CharacterCount,
        ],
        content: '<p></p>',
        immediatelyRender: false,
    });

    const load = useCallback(async () => {
        if (!user?.id) return;
        const [m, templates] = await Promise.all([
            planGet<any>('/planning/meta', user.id),
            planGet<any[]>('/planning/templates', user.id),
        ]);
        const activeYear = (m.years || []).find((y: any) => y.is_active);
        setMeta({ ...m, templates });
        if (documentId) {
            const doc = await planGet<any>(`/planning/documents/${documentId}`, user.id);
            setPaper({
                ...doc,
                class_id: doc.class_id || '',
                section_id: doc.section_id || '',
                subject_id: doc.subject_id || '',
                academic_year_id: doc.academic_year_id || '',
                total_marks: doc.total_marks || '',
                duration_minutes: doc.duration_minutes || '',
                template_id: doc.template_id || '',
            });
            if (doc.content_html) editor?.commands.setContent(doc.content_html);
        } else if (activeYear) {
            setPaper((p: any) => ({ ...p, academic_year_id: activeYear.id }));
        }
    }, [user?.id, documentId, editor]);

    useEffect(() => { load().catch(e => showToast.error(e.message)); }, [load]);

    const html = () => editor?.getHTML() || '';

    const save = async (extra?: object) => {
        if (!user?.id) return null;
        setSaving(true);
        try {
            const payload = {
                title: paper.title,
                paper_type: paper.paper_type,
                class_id: paper.class_id || null,
                section_id: paper.section_id || null,
                subject_id: paper.subject_id || null,
                academic_year_id: paper.academic_year_id || null,
                template_id: paper.template_id || null,
                total_marks: paper.total_marks || null,
                duration_minutes: paper.duration_minutes || null,
                content_html: html(),
                ...extra,
            };
            const saved = documentId
                ? await planSend(`/planning/documents/${documentId}`, 'PUT', user.id, payload)
                : await planSend('/planning/documents', 'POST', user.id, payload);
            setPaper((p: any) => ({ ...p, ...saved }));
            if (!documentId && saved.document_id) router.replace(`/planning/papers/${saved.document_id}`);
            showToast.success('Saved');
            return saved;
        } catch (e: any) {
            showToast.error(e.message);
            return null;
        } finally {
            setSaving(false);
        }
    };

    const submit = async () => {
        const saved = await save();
        if (!saved?.document_id || !user?.id) return;
        const note = window.prompt('Note for the coordinator (optional)', comment) ?? '';
        setComment(note);
        try {
            const next = await planSend(`/planning/documents/${saved.document_id}/submit`, 'POST', user.id, { comment: note });
            setPaper((p: any) => ({ ...p, ...next }));
            showToast.success('Sent for Coordinator approval');
        } catch (e: any) { showToast.error(e.message); }
    };

    const importDocx = async (file: File) => {
        try {
            const mammothMod: any = await import('mammoth');
            const mammoth = mammothMod.default || mammothMod;
            const buf = await file.arrayBuffer();
            const result = await mammoth.convertToHtml({ arrayBuffer: buf });
            editor?.commands.setContent(result.value || '<p></p>');
            if (!paper.title || paper.title === 'Untitled paper') {
                setPaper((p: any) => ({ ...p, title: file.name.replace(/\.(docx?|DOCX?)$/, '') }));
            }
            showToast.success('Document imported');
        } catch {
            showToast.error('Could not import this file. Use .docx');
        }
    };

    const insertImage = async (file: File) => {
        if (!user?.id) return;
        const fd = new FormData();
        fd.append('file', file);
        fd.append('user_id', String(user.id));
        try {
            const res = await fetch(planUrl('/planning/upload', user.id), { method: 'POST', body: fd });
            const data = await res.json();
            if (data.url) editor?.chain().focus().setImage({ src: `${PLAN_API}${data.url}` }).run();
        } catch {
            const reader = new FileReader();
            reader.onload = () => editor?.chain().focus().setImage({ src: String(reader.result) }).run();
            reader.readAsDataURL(file);
        }
    };

    const st = STATUS_STYLE[paper.status] || STATUS_STYLE.draft;
    const sections = (meta.sections || []).filter((s: any) => !paper.class_id || String(s.class_id) === String(paper.class_id));
    const words = editor?.storage?.characterCount?.words?.() ?? 0;
    const locked = paper.status === 'published';

    return (
        <div className="pln-editor-shell">
            <div className="pln-meta-bar pln-no-print">
                <input className="form-control form-control-sm" value={paper.title} disabled={locked}
                    onChange={e => setPaper({ ...paper, title: e.target.value })} placeholder="Paper title" />
                <select className="form-select form-select-sm" value={paper.paper_type} disabled={locked}
                    onChange={e => setPaper({ ...paper, paper_type: e.target.value })}>
                    <option value="test">Class test</option>
                    <option value="exam">Exam</option>
                    <option value="worksheet">Worksheet</option>
                    <option value="notice">Notice</option>
                    <option value="circular">Circular</option>
                    <option value="other">Other</option>
                </select>
                <select className="form-select form-select-sm" value={paper.class_id} disabled={locked}
                    onChange={e => setPaper({ ...paper, class_id: e.target.value, section_id: '' })}>
                    <option value="">Class</option>
                    {(meta.classes || []).map((c: any) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                </select>
                <select className="form-select form-select-sm" value={paper.section_id} disabled={locked}
                    onChange={e => setPaper({ ...paper, section_id: e.target.value })}>
                    <option value="">Section</option>
                    {sections.map((s: any) => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                </select>
                <select className="form-select form-select-sm" value={paper.subject_id} disabled={locked}
                    onChange={e => setPaper({ ...paper, subject_id: e.target.value })}>
                    <option value="">Subject</option>
                    {(meta.subjects || []).map((s: any) => <option key={s.subject_id} value={s.subject_id}>{s.subject_name}</option>)}
                </select>
                <div className="d-flex align-items-center gap-2">
                    <span className="pln-chip" style={{ background: st.bg, color: st.color }}>{st.label}</span>
                    {paper.current_step && <span className="small text-muted">with {paper.step_label}</span>}
                </div>
            </div>

            {paper.status === 'rejected' && paper.reject_reason && (
                <div className="alert alert-danger py-2 mb-0 rounded-0">Changes needed: {paper.reject_reason}</div>
            )}

            <div className="pln-ribbon pln-no-print">
                <div className="pln-ribbon-tabs">
                    {(['file', 'home', 'insert', 'layout'] as const).map(t => (
                        <button key={t} type="button" className={`pln-ribbon-tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
                            {t[0].toUpperCase() + t.slice(1)}
                        </button>
                    ))}
                    <div className="ms-auto d-flex align-items-center gap-2 pe-2 py-1">
                        <span className="small text-muted">{words} words</span>
                        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={saving || locked} onClick={() => save()}>
                            {saving ? 'Saving…' : 'Save'}
                        </button>
                        {['draft', 'rejected'].includes(paper.status) && (
                            <button type="button" className="btn btn-sm pln-btn-orange" onClick={submit}>Send for approval</button>
                        )}
                    </div>
                </div>
                <div className="pln-ribbon-body">
                    {tab === 'file' && (
                        <>
                            <label className="btn btn-sm btn-outline-secondary mb-0">
                                <i className="bi bi-upload me-1" /> Import Word
                                <input type="file" hidden accept=".doc,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={e => e.target.files?.[0] && importDocx(e.target.files[0])} />
                            </label>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => exportHtmlAsDoc(html(), paper.title)}>
                                <i className="bi bi-download me-1" /> Export Word
                            </button>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => window.print()}>
                                <i className="bi bi-printer me-1" /> Print / PDF
                            </button>
                            <select className="form-select form-select-sm" style={{ width: 180 }} value={paper.template_id}
                                onChange={e => {
                                    const t = (meta.templates || []).find((x: any) => String(x.template_id) === e.target.value);
                                    setPaper({ ...paper, template_id: e.target.value });
                                    if (t?.content_html) editor?.commands.setContent(t.content_html);
                                }}>
                                <option value="">Insert template…</option>
                                {(meta.templates || []).map((t: any) => <option key={t.template_id} value={t.template_id}>{t.name}</option>)}
                            </select>
                        </>
                    )}
                    {tab === 'home' && editor && (
                        <>
                            <div className="pln-rgroup">
                                <RibBtn icon="bi-arrow-counterclockwise" title="Undo" onClick={() => editor.chain().focus().undo().run()} />
                                <RibBtn icon="bi-arrow-clockwise" title="Redo" onClick={() => editor.chain().focus().redo().run()} />
                            </div>
                            <div className="pln-rgroup">
                                <select value={editor.getAttributes('textStyle').fontFamily || 'Calibri'} onChange={e => editor.chain().focus().setFontFamily(e.target.value).run()}>
                                    {FONTS.map(f => <option key={f} value={f}>{f}</option>)}
                                </select>
                                <select value={editor.getAttributes('textStyle').fontSize || '12pt'} onChange={e => editor.chain().focus().setFontSize(e.target.value).run()}>
                                    {SIZES.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>
                            <div className="pln-rgroup">
                                <RibBtn icon="bi-type-bold" title="Bold" on={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} />
                                <RibBtn icon="bi-type-italic" title="Italic" on={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} />
                                <RibBtn icon="bi-type-underline" title="Underline" on={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()} />
                                <RibBtn icon="bi-type-strikethrough" title="Strike" on={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()} />
                                <input type="color" title="Text color" onChange={e => editor.chain().focus().setColor(e.target.value).run()} />
                                <input type="color" title="Highlight" onChange={e => editor.chain().focus().toggleHighlight({ color: e.target.value }).run()} />
                            </div>
                            <div className="pln-rgroup">
                                <RibBtn icon="bi-text-left" title="Left" on={editor.isActive({ textAlign: 'left' })} onClick={() => editor.chain().focus().setTextAlign('left').run()} />
                                <RibBtn icon="bi-text-center" title="Center" on={editor.isActive({ textAlign: 'center' })} onClick={() => editor.chain().focus().setTextAlign('center').run()} />
                                <RibBtn icon="bi-text-right" title="Right" on={editor.isActive({ textAlign: 'right' })} onClick={() => editor.chain().focus().setTextAlign('right').run()} />
                                <RibBtn icon="bi-justify" title="Justify" on={editor.isActive({ textAlign: 'justify' })} onClick={() => editor.chain().focus().setTextAlign('justify').run()} />
                            </div>
                            <div className="pln-rgroup">
                                <RibBtn icon="bi-list-ul" title="Bullets" on={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} />
                                <RibBtn icon="bi-list-ol" title="Numbers" on={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} />
                                <RibBtn icon="bi-quote" title="Quote" on={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()} />
                                <RibBtn icon="bi-type-h1" title="Heading 1" on={editor.isActive('heading', { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} />
                                <RibBtn icon="bi-type-h2" title="Heading 2" on={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} />
                                <RibBtn icon="bi-superscript" title="Superscript" on={editor.isActive('superscript')} onClick={() => editor.chain().focus().toggleSuperscript().run()} />
                                <RibBtn icon="bi-subscript" title="Subscript" on={editor.isActive('subscript')} onClick={() => editor.chain().focus().toggleSubscript().run()} />
                            </div>
                        </>
                    )}
                    {tab === 'insert' && editor && (
                        <>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
                                <i className="bi bi-table me-1" /> Table
                            </button>
                            <label className="btn btn-sm btn-outline-secondary mb-0">
                                <i className="bi bi-image me-1" /> Image
                                <input type="file" hidden accept="image/*" onChange={e => e.target.files?.[0] && insertImage(e.target.files[0])} />
                            </label>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => {
                                const href = window.prompt('Link URL');
                                if (href) editor.chain().focus().setLink({ href }).run();
                            }}><i className="bi bi-link-45deg me-1" /> Link</button>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => editor.chain().focus().setHorizontalRule().run()}>
                                <i className="bi bi-hr me-1" /> Line
                            </button>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => editor.chain().focus().addRowAfter().run()}>Row +</button>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => editor.chain().focus().addColumnAfter().run()}>Col +</button>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => editor.chain().focus().deleteTable().run()}>Delete table</button>
                        </>
                    )}
                    {tab === 'layout' && (
                        <>
                            <label className="small mb-0">Page
                                <select className="form-select form-select-sm" value={page.size} onChange={e => setPage({ ...page, size: e.target.value })}>
                                    <option value="a4">A4</option>
                                    <option value="letter">Letter</option>
                                </select>
                            </label>
                            <label className="small mb-0">Orientation
                                <select className="form-select form-select-sm" value={page.orient} onChange={e => setPage({ ...page, orient: e.target.value })}>
                                    <option value="portrait">Portrait</option>
                                    <option value="landscape">Landscape</option>
                                </select>
                            </label>
                            <input className="form-control form-control-sm" style={{ width: 90 }} placeholder="Marks" value={paper.total_marks}
                                onChange={e => setPaper({ ...paper, total_marks: e.target.value })} />
                            <input className="form-control form-control-sm" style={{ width: 110 }} placeholder="Minutes" value={paper.duration_minutes}
                                onChange={e => setPaper({ ...paper, duration_minutes: e.target.value })} />
                        </>
                    )}
                </div>
            </div>

            <div className="pln-canvas-wrap">
                <div className={`pln-page-sheet pln-print-paper ${page.size === 'letter' ? 'letter' : ''} ${page.orient === 'landscape' ? 'landscape' : ''}`}>
                    <EditorContent editor={editor} className="pln-editor" />
                </div>
            </div>
            {Array.isArray(paper.reviews) && paper.reviews.length > 0 && (
                <div className="pln-card m-3 pln-no-print">
                    <div className="fw-bold mb-2">Approval history</div>
                    {paper.reviews.map((r: any) => (
                        <div key={r.review_id || `${r.action}-${r.created_at}`} className="small mb-1">
                            <span className="text-capitalize fw-semibold">{r.action}</span>
                            {r.step ? ` · ${r.step.replace('_', ' ')}` : ''} · {r.actor_name || 'Staff'}
                            {r.comment ? ` — ${r.comment}` : ''}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
