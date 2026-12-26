'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CKEditor } from '@ckeditor/ckeditor5-react';
import {
    AccessibilityHelp,
    Alignment,
    Autoformat,
    AutoImage,
    AutoLink,
    BlockQuote,
    Bold,
    Code,
    CodeBlock,
    DecoupledEditor,
    Essentials,
    FindAndReplace,
    Font,
    GeneralHtmlSupport,
    Heading,
    Highlight,
    HorizontalLine,
    Image,
    ImageCaption,
    ImageInsert,
    ImageResize,
    ImageStyle,
    ImageToolbar,
    ImageUpload,
    Indent,
    IndentBlock,
    Italic,
    Link,
    LinkImage,
    List,
    ListProperties,
    MediaEmbed,
    PageBreak,
    Paragraph,
    PasteFromOffice,
    PictureEditing,
    RemoveFormat,
    SelectAll,
    ShowBlocks,
    SourceEditing,
    SpecialCharacters,
    SpecialCharactersEssentials,
    Strikethrough,
    Subscript,
    Superscript,
    Table,
    TableCaption,
    TableCellProperties,
    TableColumnResize,
    TableProperties,
    TableToolbar,
    TextTransformation,
    TodoList,
    Underline,
    Undo,
    WordCount,
} from 'ckeditor5';
import 'ckeditor5/ckeditor5.css';
import { useAuth } from '@/contexts/AuthContext';
import { showToast } from '@/utils/toastHelper';
import { PLAN_API, STATUS_STYLE, downloadBlob, exportHtmlAsDoc, planGet, planSend, planUrl } from './api';
import './planning.css';

type CkEditor = {
    getData: () => string;
    setData: (html: string) => void;
    execute: (command: string, ...args: unknown[]) => void;
    enableReadOnlyMode: (lockId: string) => void;
    disableReadOnlyMode: (lockId: string) => void;
    plugins: { get: (name: string) => any };
    ui: { view: { toolbar: { element: HTMLElement }; menuBarView?: { element: HTMLElement } } };
};

class PlanningUploadAdapter {
    constructor(private loader: { file: Promise<File> }, private userId?: number | string) {}
    abort() {}
    async upload() {
        const file = await this.loader.file;
        const fd = new FormData();
        fd.append('file', file);
        if (this.userId) fd.append('user_id', String(this.userId));
        try {
            const res = await fetch(planUrl('/planning/upload', this.userId), { method: 'POST', body: fd });
            const data = await res.json();
            if (data.url) return { default: `${PLAN_API}${data.url}` };
        } catch { /* data URL fallback */ }
        const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Could not read image'));
            reader.readAsDataURL(file);
        });
        return { default: dataUrl };
    }
}

function planningUploadPlugin(userId?: number | string) {
    function PlanningUpload(editor: any) {
        editor.plugins.get('FileRepository').createUploadAdapter = (loader: { file: Promise<File> }) =>
            new PlanningUploadAdapter(loader, userId);
    }
    PlanningUpload.pluginName = 'PlanningUpload';
    return PlanningUpload;
}

const FONT_FAMILIES = [
    'default',
    'Arial, Helvetica, sans-serif',
    'Calibri, Candara, Segoe, sans-serif',
    'Cambria, Georgia, serif',
    'Comic Sans MS, cursive',
    'Courier New, Courier, monospace',
    'Georgia, serif',
    'Impact, Charcoal, sans-serif',
    'Lucida Sans Unicode, Lucida Grande, sans-serif',
    'Palatino Linotype, Book Antiqua, Palatino, serif',
    'Tahoma, Geneva, sans-serif',
    'Times New Roman, Times, serif',
    'Trebuchet MS, Helvetica, sans-serif',
    'Verdana, Geneva, sans-serif',
];

function editorConfig(userId?: number | string) {
    return {
        licenseKey: 'GPL',
        extraPlugins: [planningUploadPlugin(userId)],
        plugins: [
            AccessibilityHelp,
            Alignment,
            Autoformat,
            AutoImage,
            AutoLink,
            BlockQuote,
            Bold,
            Code,
            CodeBlock,
            Essentials,
            FindAndReplace,
            Font,
            GeneralHtmlSupport,
            Heading,
            Highlight,
            HorizontalLine,
            Image,
            ImageCaption,
            ImageInsert,
            ImageResize,
            ImageStyle,
            ImageToolbar,
            ImageUpload,
            Indent,
            IndentBlock,
            Italic,
            Link,
            LinkImage,
            List,
            ListProperties,
            MediaEmbed,
            PageBreak,
            Paragraph,
            PasteFromOffice,
            PictureEditing,
            RemoveFormat,
            SelectAll,
            ShowBlocks,
            SourceEditing,
            SpecialCharacters,
            SpecialCharactersEssentials,
            Strikethrough,
            Subscript,
            Superscript,
            Table,
            TableCaption,
            TableCellProperties,
            TableColumnResize,
            TableProperties,
            TableToolbar,
            TextTransformation,
            TodoList,
            Underline,
            Undo,
            WordCount,
        ],
        toolbar: {
            shouldNotGroupWhenFull: true,
            items: [
                'undo', 'redo', '|',
                'heading', '|',
                'fontFamily', 'fontSize', '|',
                'bold', 'italic', 'underline', 'strikethrough', 'subscript', 'superscript', 'code', '|',
                'fontColor', 'fontBackgroundColor', 'highlight', '|',
                'removeFormat', '|',
                'alignment', '|',
                'bulletedList', 'numberedList', 'todoList', '|',
                'outdent', 'indent', '|',
                'link', 'insertImage', 'insertTable', 'mediaEmbed', 'specialCharacters',
                'horizontalLine', 'pageBreak', 'blockQuote', 'codeBlock', '|',
                'findAndReplace', 'selectAll', 'showBlocks', 'sourceEditing', '|',
                'accessibilityHelp',
            ],
        },
        menuBar: { isVisible: true },
        heading: {
            options: [
                { model: 'paragraph', title: 'Paragraph', class: 'ck-heading_paragraph' },
                { model: 'heading1', view: 'h1', title: 'Heading 1', class: 'ck-heading_heading1' },
                { model: 'heading2', view: 'h2', title: 'Heading 2', class: 'ck-heading_heading2' },
                { model: 'heading3', view: 'h3', title: 'Heading 3', class: 'ck-heading_heading3' },
                { model: 'heading4', view: 'h4', title: 'Heading 4', class: 'ck-heading_heading4' },
                { model: 'heading5', view: 'h5', title: 'Heading 5', class: 'ck-heading_heading5' },
                { model: 'heading6', view: 'h6', title: 'Heading 6', class: 'ck-heading_heading6' },
            ],
        },
        fontFamily: { options: FONT_FAMILIES, supportAllValues: true },
        fontSize: {
            options: [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72],
            supportAllValues: true,
        },
        fontColor: {
            columns: 6,
            documentColors: 12,
        },
        fontBackgroundColor: {
            columns: 6,
            documentColors: 12,
        },
        highlight: {
            options: [
                { model: 'yellowMarker', class: 'marker-yellow', title: 'Yellow', color: 'var(--ck-highlight-marker-yellow)', type: 'marker' },
                { model: 'greenMarker', class: 'marker-green', title: 'Green', color: 'var(--ck-highlight-marker-green)', type: 'marker' },
                { model: 'pinkMarker', class: 'marker-pink', title: 'Pink', color: 'var(--ck-highlight-marker-pink)', type: 'marker' },
                { model: 'blueMarker', class: 'marker-blue', title: 'Blue', color: 'var(--ck-highlight-marker-blue)', type: 'marker' },
                { model: 'redPen', class: 'pen-red', title: 'Red pen', color: 'var(--ck-highlight-pen-red)', type: 'pen' },
                { model: 'greenPen', class: 'pen-green', title: 'Green pen', color: 'var(--ck-highlight-pen-green)', type: 'pen' },
            ],
        },
        image: {
            insert: { integrations: ['upload', 'url'], type: 'auto' },
            resizeUnit: '%',
            resizeOptions: [
                { name: 'resizeImage:original', label: 'Original', value: null },
                { name: 'resizeImage:25', label: '25%', value: '25' },
                { name: 'resizeImage:50', label: '50%', value: '50' },
                { name: 'resizeImage:75', label: '75%', value: '75' },
            ],
            toolbar: [
                'imageStyle:inline',
                'imageStyle:wrapText',
                'imageStyle:breakText',
                '|',
                'toggleImageCaption',
                'imageTextAlternative',
                'linkImage',
                '|',
                'resizeImage',
            ],
        },
        table: {
            contentToolbar: [
                'tableColumn',
                'tableRow',
                'mergeTableCells',
                'tableProperties',
                'tableCellProperties',
                'toggleTableCaption',
            ],
            tableProperties: { defaultProperties: { borderStyle: 'solid', borderColor: '#334155', borderWidth: '1px' } },
            tableCellProperties: { defaultProperties: { padding: '6px' } },
        },
        list: {
            properties: { styles: true, startIndex: true, reversed: true },
        },
        link: {
            addTargetToExternalLinks: true,
            defaultProtocol: 'https://',
            decorators: {
                openInNewTab: {
                    mode: 'manual',
                    label: 'Open in a new tab',
                    attributes: { target: '_blank', rel: 'noopener noreferrer' },
                },
            },
        },
        htmlSupport: {
            allow: [{ name: /.*/, attributes: true, classes: true, styles: true }],
        },
        placeholder: 'Start typing, paste from Word, or import a .docx file…',
    };
}

export function PaperEditor({ documentId, templateId }: { documentId?: string; templateId?: string }) {
    const { user } = useAuth();
    const router = useRouter();
    const editorRef = useRef<CkEditor | null>(null);
    const pendingHtml = useRef<string | null>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const menuBarRef = useRef<HTMLDivElement>(null);
    const fileDoc = useRef<HTMLInputElement>(null);
    const [tab, setTab] = useState<'file' | 'layout'>('file');
    const [meta, setMeta] = useState<any>({ classes: [], sections: [], subjects: [], years: [], templates: [] });
    const [saving, setSaving] = useState(false);
    const [words, setWords] = useState(0);
    const [chars, setChars] = useState(0);
    const [paper, setPaper] = useState<any>({
        title: 'Untitled paper', paper_type: 'test', class_id: '', section_id: '', subject_id: '',
        academic_year_id: '', total_marks: '', duration_minutes: '', template_id: '', status: 'draft', content_html: '',
    });
    const [page, setPage] = useState({ size: 'a4', orient: 'portrait', margin: 18, columns: 1, bg: '#ffffff', showRuler: true, zoom: 100 });
    const [chrome, setChrome] = useState({ header: '', footer: '', pageNumbers: true });
    const [comment, setComment] = useState('');

    const config = useMemo(() => editorConfig(user?.id), [user?.id]);

    const applyHtml = useCallback((html: string) => {
        const ed = editorRef.current;
        if (ed) ed.setData(html || '<p></p>');
        else pendingHtml.current = html || '<p></p>';
    }, []);

    const html = () => editorRef.current?.getData() || pendingHtml.current || '';
    const locked = paper.status === 'published';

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
            if (doc.content_html) applyHtml(doc.content_html);
        } else {
            const patch: any = {};
            if (activeYear) patch.academic_year_id = activeYear.id;
            const tpl = templateId && (templates || []).find((t: any) => String(t.template_id) === String(templateId));
            if (tpl?.content_html) {
                patch.template_id = tpl.template_id;
                patch.title = tpl.name;
                patch.paper_type = ['test', 'exam', 'worksheet', 'notice', 'circular'].includes(tpl.category) ? tpl.category : 'other';
                applyHtml(tpl.content_html);
            }
            if (Object.keys(patch).length) setPaper((p: any) => ({ ...p, ...patch }));
        }
    }, [user?.id, documentId, templateId, applyHtml]);

    useEffect(() => { load().catch(e => showToast.error(e.message)); }, [load]);

    useEffect(() => {
        const ed = editorRef.current;
        if (!ed) return;
        if (locked) ed.enableReadOnlyMode('published');
        else ed.disableReadOnlyMode('published');
    }, [locked]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                save();
            }
            if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
                e.preventDefault();
                window.print();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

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
            applyHtml(result.value || '<p></p>');
            if (!paper.title || paper.title === 'Untitled paper') {
                setPaper((p: any) => ({ ...p, title: file.name.replace(/\.(docx?|DOCX?)$/i, '') }));
            }
            showToast.success('Document imported');
        } catch {
            showToast.error('Could not import this file. Use .docx');
        }
    };

    const exportTxt = () => {
        const tmp = document.createElement('div');
        tmp.innerHTML = html();
        downloadBlob(new Blob([tmp.innerText || ''], { type: 'text/plain;charset=utf-8' }), `${(paper.title || 'paper').replace(/\W+/g, '_')}.txt`);
    };

    const exportHtmlFile = () => {
        downloadBlob(new Blob([`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${paper.title}</title></head><body>${html()}</body></html>`], { type: 'text/html' }), `${(paper.title || 'paper').replace(/\W+/g, '_')}.html`);
    };

    const onReady = (editor: CkEditor) => {
        editorRef.current = editor;
        const toolbarEl = editor.ui.view.toolbar.element;
        const menuEl = editor.ui.view.menuBarView?.element;
        if (toolbarRef.current && toolbarEl) toolbarRef.current.replaceChildren(toolbarEl);
        if (menuBarRef.current && menuEl) menuBarRef.current.replaceChildren(menuEl);
        if (pendingHtml.current != null) {
            editor.setData(pendingHtml.current);
            pendingHtml.current = null;
        }
        if (locked) editor.enableReadOnlyMode('published');
        try {
            const wc = editor.plugins.get('WordCount');
            setWords(wc.words || 0);
            setChars(wc.characters || 0);
            wc.on('update', (_evt: unknown, data: { words: number; characters: number }) => {
                setWords(data.words);
                setChars(data.characters);
            });
        } catch { /* WordCount optional */ }
    };

    const st = STATUS_STYLE[paper.status] || STATUS_STYLE.draft;
    const sections = (meta.sections || []).filter((s: any) => !paper.class_id || String(s.class_id) === String(paper.class_id));
    const subjects = (meta.subjects || []).filter((s: any) => {
        if (paper.section_id) return String(s.section_id) === String(paper.section_id);
        if (paper.class_id) return String(s.class_id) === String(paper.class_id);
        return true;
    });
    const pad = `${page.margin}mm`;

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
                    onChange={e => setPaper({ ...paper, class_id: e.target.value, section_id: '', subject_id: '' })}>
                    <option value="">Class</option>
                    {(meta.classes || []).map((c: any) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                </select>
                <select className="form-select form-select-sm" value={paper.section_id} disabled={locked}
                    onChange={e => setPaper({ ...paper, section_id: e.target.value, subject_id: '' })}>
                    <option value="">Section</option>
                    {sections.map((s: any) => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                </select>
                <select className="form-select form-select-sm" value={paper.subject_id} disabled={locked}
                    onChange={e => setPaper({ ...paper, subject_id: e.target.value })}>
                    <option value="">{paper.section_id ? 'Subject' : 'Pick section first'}</option>
                    {subjects.map((s: any) => <option key={s.subject_id} value={s.subject_id}>{s.subject_name}</option>)}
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
                    {(['file', 'layout'] as const).map(t => (
                        <button key={t} type="button" className={`pln-ribbon-tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
                            {t[0].toUpperCase() + t.slice(1)}
                        </button>
                    ))}
                    <div className="ms-auto d-flex align-items-center gap-2 pe-2 py-1">
                        <span className="small text-muted">{words} words · {chars} chars</span>
                        <select value={page.zoom} onChange={e => setPage({ ...page, zoom: Number(e.target.value) })} title="Zoom">
                            {[50, 75, 90, 100, 125, 150, 200].map(z => <option key={z} value={z}>{z}%</option>)}
                        </select>
                        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={saving || locked} onClick={() => save()}>
                            {saving ? 'Saving...' : 'Save'}
                        </button>
                        {['draft', 'rejected'].includes(paper.status) && (
                            <button type="button" className="btn btn-sm pln-btn-orange" onClick={submit}>Send for approval</button>
                        )}
                    </div>
                </div>
                <div className="pln-ribbon-body">
                    {tab === 'file' && (
                        <>
                            <div className="pln-rgroup">
                                <label className="btn btn-sm btn-outline-secondary mb-0">
                                    <i className="bi bi-upload me-1" /> Import Word
                                    <input ref={fileDoc} type="file" hidden accept=".doc,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={e => e.target.files?.[0] && importDocx(e.target.files[0])} />
                                </label>
                                <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => exportHtmlAsDoc(html(), paper.title)}>Word</button>
                                <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => window.print()}>PDF / Print</button>
                                <button type="button" className="btn btn-sm btn-outline-secondary" onClick={exportHtmlFile}>HTML</button>
                                <button type="button" className="btn btn-sm btn-outline-secondary" onClick={exportTxt}>Plain text</button>
                                <span className="pln-rgroup-label">File</span>
                            </div>
                            <div className="pln-rgroup">
                                <select className="form-select form-select-sm" style={{ width: 200 }} value={paper.template_id}
                                    onChange={e => {
                                        const t = (meta.templates || []).find((x: any) => String(x.template_id) === e.target.value);
                                        setPaper({ ...paper, template_id: e.target.value });
                                        if (t?.content_html) applyHtml(t.content_html);
                                    }}>
                                    <option value="">Insert template...</option>
                                    {(meta.templates || []).map((t: any) => <option key={t.template_id} value={t.template_id}>{t.name}</option>)}
                                </select>
                                <span className="pln-rgroup-label">Document</span>
                            </div>
                        </>
                    )}
                    {tab === 'layout' && (
                        <>
                            <div className="pln-rgroup">
                                <label className="small mb-0">Size
                                    <select className="form-select form-select-sm" value={page.size} onChange={e => setPage({ ...page, size: e.target.value })}>
                                        <option value="a4">A4</option>
                                        <option value="letter">Letter</option>
                                        <option value="legal">Legal</option>
                                    </select>
                                </label>
                                <label className="small mb-0">Orientation
                                    <select className="form-select form-select-sm" value={page.orient} onChange={e => setPage({ ...page, orient: e.target.value })}>
                                        <option value="portrait">Portrait</option>
                                        <option value="landscape">Landscape</option>
                                    </select>
                                </label>
                                <label className="small mb-0">Margins mm
                                    <input type="number" min={8} max={40} value={page.margin} onChange={e => setPage({ ...page, margin: Number(e.target.value) || 18 })} />
                                </label>
                                <label className="small mb-0">Columns
                                    <select className="form-select form-select-sm" value={page.columns} onChange={e => setPage({ ...page, columns: Number(e.target.value) })}>
                                        <option value={1}>One</option>
                                        <option value={2}>Two</option>
                                        <option value={3}>Three</option>
                                    </select>
                                </label>
                                <label className="small mb-0">Page color
                                    <input type="color" value={page.bg} onChange={e => setPage({ ...page, bg: e.target.value })} />
                                </label>
                                <span className="pln-rgroup-label">Page setup</span>
                            </div>
                            <div className="pln-rgroup">
                                <label className="small mb-0">Header
                                    <input className="form-control form-control-sm" style={{ width: 160 }} value={chrome.header} onChange={e => setChrome({ ...chrome, header: e.target.value })} placeholder="Header text" />
                                </label>
                                <label className="small mb-0">Footer
                                    <input className="form-control form-control-sm" style={{ width: 160 }} value={chrome.footer} onChange={e => setChrome({ ...chrome, footer: e.target.value })} placeholder="Footer text" />
                                </label>
                                <label className="form-check small mb-0">
                                    <input className="form-check-input" type="checkbox" checked={chrome.pageNumbers} onChange={e => setChrome({ ...chrome, pageNumbers: e.target.checked })} /> Page numbers
                                </label>
                                <label className="form-check small mb-0">
                                    <input className="form-check-input" type="checkbox" checked={page.showRuler} onChange={e => setPage({ ...page, showRuler: e.target.checked })} /> Ruler
                                </label>
                                <input className="form-control form-control-sm" style={{ width: 90 }} placeholder="Marks" value={paper.total_marks}
                                    onChange={e => setPaper({ ...paper, total_marks: e.target.value })} />
                                <input className="form-control form-control-sm" style={{ width: 110 }} placeholder="Minutes" value={paper.duration_minutes}
                                    onChange={e => setPaper({ ...paper, duration_minutes: e.target.value })} />
                                <span className="pln-rgroup-label">Chrome</span>
                            </div>
                        </>
                    )}
                </div>
                <div className="pln-ck-chrome">
                    <div ref={menuBarRef} className="pln-ck-menubar" />
                    <div ref={toolbarRef} className="pln-ck-toolbar" />
                </div>
            </div>

            {page.showRuler && <div className="pln-ruler pln-no-print" />}

            <div className="pln-canvas-wrap">
                <div style={{ transform: `scale(${page.zoom / 100})`, transformOrigin: 'top center', paddingBottom: page.zoom > 100 ? `${(page.zoom - 100) * 3}px` : 0 }}>
                    <div
                        className={`pln-page-sheet pln-print-paper ${page.size} ${page.orient === 'landscape' ? 'landscape' : ''} ${page.columns > 1 ? `pln-cols-${page.columns}` : ''}`}
                        style={{ padding: pad, background: page.bg }}
                    >
                        {(chrome.header || chrome.pageNumbers) && (
                            <div className="pln-page-header" contentEditable={!locked} suppressContentEditableWarning
                                onBlur={e => setChrome({ ...chrome, header: e.currentTarget.innerText })}>
                                {chrome.header || ' '}
                            </div>
                        )}
                        <div className="pln-ck-page">
                            <CKEditor
                                editor={DecoupledEditor as any}
                                config={config as any}
                                disabled={locked}
                                onReady={onReady as any}
                                onAfterDestroy={() => {
                                    toolbarRef.current?.replaceChildren();
                                    menuBarRef.current?.replaceChildren();
                                }}
                                onError={(_error: unknown, extras: { willEditorRestart?: boolean }) => {
                                    if (extras?.willEditorRestart) {
                                        toolbarRef.current?.replaceChildren();
                                        menuBarRef.current?.replaceChildren();
                                    }
                                }}
                            />
                        </div>
                        {(chrome.footer || chrome.pageNumbers) && (
                            <div className="pln-page-footer">
                                <span>{chrome.footer}</span>
                                {chrome.pageNumbers && <span>Page 1</span>}
                            </div>
                        )}
                    </div>
                </div>
            </div>
            {Array.isArray(paper.reviews) && paper.reviews.length > 0 && (
                <div className="pln-card m-3 pln-no-print">
                    <div className="fw-bold mb-2">Approval history</div>
                    {paper.reviews.map((r: any) => (
                        <div key={r.review_id || `${r.action}-${r.created_at}`} className="small mb-1">
                            <span className="text-capitalize fw-semibold">{r.action}</span>
                            {r.step ? ` · ${r.step.replace('_', ' ')}` : ''} · {r.actor_name || 'Staff'}
                            {r.comment ? ` - ${r.comment}` : ''}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
