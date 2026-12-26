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
import { PLAN_API, STATUS_STYLE, downloadBlob, exportHtmlAsDoc, isPlanningLead, planGet, planSend, planUrl } from './api';
import { PublishFileModal } from './PublishFileModal';
import './planning.css';

type CkEditor = {
    getData: () => string;
    setData: (html: string) => void;
    execute: (command: string, ...args: unknown[]) => void;
    enableReadOnlyMode: (lockId: string) => void;
    disableReadOnlyMode: (lockId: string) => void;
    plugins: { get: (name: string) => any };
    commands: { get: (name: string) => { value?: unknown } };
    editing: { view: { focus: () => void } };
    model: { document: { selection: { on: (ev: string, fn: () => void) => void; off: (ev: string, fn: () => void) => void; getSelectedElement: () => any } } };
    ui: { view: { toolbar: { element: HTMLElement }; menuBarView?: { element: HTMLElement } } };
};

const CLASS_PAPER_TYPES = new Set(['test', 'exam', 'worksheet']);

type ImgSel = { kind: 'imageBlock' | 'imageInline'; width: string; alt: string; style: string; caption: boolean };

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
            shouldNotGroupWhenFull: false,
            items: [
                'undo', 'redo', '|',
                'heading', 'fontFamily', 'fontSize', '|',
                'bold', 'italic', 'underline', 'strikethrough', '|',
                'fontColor', 'fontBackgroundColor', 'highlight', '|',
                'alignment', '|',
                'bulletedList', 'numberedList', 'outdent', 'indent', '|',
                'link', 'insertImage', 'insertTable', '|',
                'findAndReplace', 'removeFormat',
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
                { name: 'resizeImage:40', label: '40%', value: '40' },
                { name: 'resizeImage:50', label: '50%', value: '50' },
                { name: 'resizeImage:75', label: '75%', value: '75' },
                { name: 'resizeImage:100', label: '100%', value: '100' },
            ],
            styles: {
                options: [
                    'inline',
                    'alignLeft',
                    'alignCenter',
                    'alignRight',
                    'alignBlockLeft',
                    'alignBlockRight',
                    'block',
                    'side',
                ],
            },
            toolbar: [
                'imageStyle:inline',
                '|',
                'imageStyle:alignLeft',
                'imageStyle:alignCenter',
                'imageStyle:alignRight',
                '|',
                'imageStyle:alignBlockLeft',
                'imageStyle:block',
                'imageStyle:alignBlockRight',
                'imageStyle:side',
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
            allow: [{ name: /^(?!img$).*/, attributes: true, classes: true, styles: true }],
            allowEmpty: ['span', 'i', 'b', 'strong', 'em', 'a'],
        },
        placeholder: 'Start typing, paste from Word, or import a .docx file…',
        ui: {
            viewportOffset: { top: 132, bottom: 0 },
            poweredBy: {
                position: 'border',
                side: 'right',
                label: null,
                verticalOffset: 0,
                horizontalOffset: 0,
            },
        },
    };
}

function DocField({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <label className="pln-doc-field">
            <span>{label}</span>
            {children}
        </label>
    );
}

export function PaperEditor({ documentId, templateId }: { documentId?: string; templateId?: string }) {
    const { user } = useAuth();
    const router = useRouter();
    const editorRef = useRef<CkEditor | null>(null);
    const pendingHtml = useRef<string | null>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const menuBarRef = useRef<HTMLDivElement>(null);
    const fileDoc = useRef<HTMLInputElement>(null);
    const fileImg = useRef<HTMLInputElement>(null);
    const [detailsOpen, setDetailsOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth > 1100));
    const [fileMenu, setFileMenu] = useState(false);
    const [imgSel, setImgSel] = useState<ImgSel | null>(null);
    const [meta, setMeta] = useState<any>({ classes: [], sections: [], subjects: [], years: [], templates: [] });
    const [saving, setSaving] = useState(false);
    const [words, setWords] = useState(0);
    const [chars, setChars] = useState(0);
    const [paper, setPaper] = useState<any>({
        title: 'Untitled paper', paper_type: 'test', class_id: '', section_id: '', subject_id: '',
        academic_year_id: '', total_marks: '', duration_minutes: '', template_id: '', status: 'draft', content_html: '',
    });
    const [page, setPage] = useState({ size: 'a4', orient: 'portrait', margin: 18, columns: 1, bg: '#ffffff', showRuler: true, zoom: 100 });
    const [chrome, setChrome] = useState({ header: '', footer: '', pageNumbers: false });
    const [comment, setComment] = useState('');
    const [publishOpen, setPublishOpen] = useState(false);
    const [publishing, setPublishing] = useState(false);

    const config = useMemo(() => editorConfig(user?.id), [user?.id]);

    const applyHtml = useCallback((html: string) => {
        const raw = html && html.trim() ? html : '<p></p>';
        const ed = editorRef.current;
        if (ed) ed.setData(raw);
        else pendingHtml.current = raw;
    }, []);

    const html = () => editorRef.current?.getData() || pendingHtml.current || '';
    const lead = isPlanningLead(user);
    const locked = paper.status === 'published' && !lead;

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

    const sendBack = async () => {
        const id = paper.document_id || documentId;
        if (!user?.id || !id) return;
        const reason = window.prompt('Reason for sending this back to the author', comment) ?? '';
        if (!reason.trim()) return;
        try {
            const next = await planSend(`/planning/documents/${id}/reject`, 'POST', user.id, { reason: reason.trim() });
            setPaper((p: any) => ({ ...p, ...next }));
            showToast.success('Sent back. The author can edit it again.');
        } catch (e: any) { showToast.error(e.message); }
    };

    const importDocx = async (file: File) => {
        try {
            const { docxFileToHtml } = await import('./docxToHtml');
            applyHtml(await docxFileToHtml(file));
            if (!paper.title || paper.title === 'Untitled paper') {
                setPaper((p: any) => ({ ...p, title: file.name.replace(/\.(docx?|DOCX?)$/i, '') }));
            }
            showToast.success('Document imported with original formatting');
        } catch {
            showToast.error('Could not import this file. Use a .docx from Word or Google Docs.');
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
        const syncImage = () => {
            try {
                const el = editor.model.document.selection.getSelectedElement();
                const name = el?.name;
                if (name === 'imageBlock' || name === 'imageInline') {
                    const captionCmd = editor.commands.get('toggleImageCaption');
                    setImgSel({
                        kind: name,
                        width: String(el.getAttribute('width') || el.getAttribute('resizedWidth') || ''),
                        alt: String(el.getAttribute('alt') || ''),
                        style: String(el.getAttribute('imageStyle') || (name === 'imageInline' ? 'inline' : 'block')),
                        caption: !!captionCmd?.value,
                    });
                    setDetailsOpen(true);
                } else {
                    setImgSel(null);
                }
            } catch {
                setImgSel(null);
            }
        };
        editor.model.document.selection.on('change:range', syncImage);
        editor.model.document.selection.on('change:attribute', syncImage);
        syncImage();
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

    const runImg = (command: string, args?: object) => {
        const ed = editorRef.current;
        if (!ed || locked) return;
        ed.execute(command, args);
        ed.editing.view.focus();
    };

    const replaceImage = async (file: File) => {
        const ed = editorRef.current;
        if (!ed || locked) return;
        try {
            const fd = new FormData();
            fd.append('file', file);
            if (user?.id) fd.append('user_id', String(user.id));
            const res = await fetch(planUrl('/planning/upload', user?.id), { method: 'POST', body: fd });
            const data = await res.json();
            const src = data.url ? `${PLAN_API}${data.url}` : await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(new Error('Could not read image'));
                reader.readAsDataURL(file);
            });
            ed.execute('insertImage', { source: src });
        } catch {
            showToast.error('Could not replace image');
        }
    };

    const st = STATUS_STYLE[paper.status] || STATUS_STYLE.draft;
    const sections = (meta.sections || []).filter((s: any) => !paper.class_id || String(s.class_id) === String(paper.class_id));
    const subjects = (meta.subjects || []).filter((s: any) => {
        if (paper.section_id) return String(s.section_id) === String(paper.section_id);
        if (paper.class_id) return String(s.class_id) === String(paper.class_id);
        return true;
    });
    const pad = `${page.margin}mm`;
    const needsClass = CLASS_PAPER_TYPES.has(paper.paper_type);
    const className = (meta.classes || []).find((c: any) => String(c.class_id) === String(paper.class_id))?.class_name;
    const sectionName = sections.find((s: any) => String(s.section_id) === String(paper.section_id))?.section_name;
    const subjectName = subjects.find((s: any) => String(s.subject_id) === String(paper.subject_id))?.subject_name;
    const contextBits = [className, sectionName, subjectName].filter(Boolean);

    return (
        <div className="pln-doc" onClick={() => fileMenu && setFileMenu(false)}>
            <header className="pln-doc-chrome pln-no-print">
                <div className="pln-doc-titlebar">
                    <button type="button" className="pln-doc-iconbtn" title="Back to papers" onClick={() => router.push('/planning/papers')}>
                        <i className="bi bi-arrow-left" />
                    </button>
                    <input
                        className="pln-doc-title"
                        value={paper.title}
                        disabled={locked}
                        onChange={e => setPaper({ ...paper, title: e.target.value })}
                        placeholder="Untitled paper"
                    />
                    <span className="pln-chip" style={{ background: st.bg, color: st.color }}>{st.label}</span>
                    {paper.current_step && <span className="pln-doc-muted">with {paper.step_label}</span>}
                    {contextBits.length > 0 && <span className="pln-doc-context">{contextBits.join(' · ')}</span>}
                    <div className="pln-doc-titlebar-actions">
                        <span className="pln-doc-muted">{words.toLocaleString()} words</span>
                        <select className="pln-doc-zoom" value={page.zoom} onChange={e => setPage({ ...page, zoom: Number(e.target.value) })} title="Zoom">
                            {[50, 75, 90, 100, 125, 150].map(z => <option key={z} value={z}>{z}%</option>)}
                        </select>
                        <div className="pln-doc-filewrap">
                            <button type="button" className="pln-doc-ghost" onClick={e => { e.stopPropagation(); setFileMenu(v => !v); }}>
                                <i className="bi bi-folder2-open" /> File
                            </button>
                            {fileMenu && (
                                <div className="pln-doc-menu" onClick={e => e.stopPropagation()}>
                                    <button type="button" onClick={() => { fileDoc.current?.click(); setFileMenu(false); }}>
                                        <i className="bi bi-upload" /> Import Word
                                    </button>
                                    <button type="button" onClick={() => { exportHtmlAsDoc(html(), paper.title); setFileMenu(false); }}>
                                        <i className="bi bi-file-earmark-word" /> Download Word
                                    </button>
                                    <button type="button" onClick={() => { window.print(); setFileMenu(false); }}>
                                        <i className="bi bi-printer" /> Print / PDF
                                    </button>
                                    <button type="button" onClick={() => { exportHtmlFile(); setFileMenu(false); }}>
                                        <i className="bi bi-filetype-html" /> Download HTML
                                    </button>
                                    <button type="button" onClick={() => { exportTxt(); setFileMenu(false); }}>
                                        <i className="bi bi-file-text" /> Download text
                                    </button>
                                </div>
                            )}
                            <input ref={fileDoc} type="file" hidden accept=".doc,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={e => e.target.files?.[0] && importDocx(e.target.files[0])} />
                        </div>
                        <button type="button" className={`pln-doc-ghost ${detailsOpen ? 'on' : ''}`} onClick={e => { e.stopPropagation(); setDetailsOpen(v => !v); }}>
                            <i className="bi bi-sliders" /> Details
                        </button>
                        <button type="button" className="pln-doc-save" disabled={saving || locked} onClick={() => save()}>
                            {saving ? 'Saving...' : 'Save'}
                        </button>
                        {['draft', 'rejected'].includes(paper.status) && (
                            <button type="button" className="pln-doc-send" onClick={submit}>Send for approval</button>
                        )}
                        {lead && paper.status === 'approved' && (
                            <button type="button" className="pln-doc-send" onClick={() => setPublishOpen(true)}>Publish</button>
                        )}
                        {lead && ['submitted', 'in_review', 'approved', 'published'].includes(paper.status) && (
                            <button type="button" className="btn btn-sm btn-outline-danger" onClick={sendBack}>Send back</button>
                        )}
                    </div>
                </div>
                <div className="pln-doc-editorbar">
                    <div ref={menuBarRef} className="pln-ck-menubar" />
                    <div ref={toolbarRef} className="pln-ck-toolbar" />
                </div>
            </header>

            {paper.status === 'rejected' && paper.reject_reason && (
                <div className="pln-doc-banner pln-no-print">Changes needed: {paper.reject_reason}</div>
            )}
            {paper.status === 'published' && !lead && (
                <div className="pln-doc-banner pln-doc-banner-info pln-no-print">This paper is published. Only Coordinator and above can edit it, or send it back so you can make changes.</div>
            )}
            {paper.status === 'published' && lead && (
                <div className="pln-doc-banner pln-doc-banner-info pln-no-print">Published. You can edit it, or send it back so the author can revise.</div>
            )}

            <div className="pln-doc-workspace">
                {detailsOpen && <div className="pln-doc-aside-scrim pln-no-print" onClick={() => setDetailsOpen(false)} />}
                <div className="pln-doc-canvas">
                    <div style={{ transform: `scale(${page.zoom / 100})`, transformOrigin: 'top center', paddingBottom: page.zoom > 100 ? `${(page.zoom - 100) * 4}px` : 24 }}>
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

                {detailsOpen && (
                    <aside className="pln-doc-aside pln-no-print">
                        <section className="pln-doc-aside-section">
                            <h3>Paper details</h3>
                            <DocField label="Paper name">
                                <input
                                    value={paper.title}
                                    disabled={locked}
                                    onChange={e => setPaper({ ...paper, title: e.target.value })}
                                    placeholder="Untitled paper"
                                />
                            </DocField>
                            <DocField label="Paper type">
                                <select
                                    value={paper.paper_type}
                                    disabled={locked}
                                    onChange={e => {
                                        const paper_type = e.target.value;
                                        const keepClass = CLASS_PAPER_TYPES.has(paper_type);
                                        setPaper({
                                            ...paper,
                                            paper_type,
                                            ...(keepClass ? {} : { class_id: '', section_id: '', subject_id: '', total_marks: '', duration_minutes: '' }),
                                        });
                                    }}
                                >
                                    <option value="test">Class test</option>
                                    <option value="exam">Exam</option>
                                    <option value="worksheet">Worksheet</option>
                                    <option value="notice">Notice</option>
                                    <option value="circular">Circular</option>
                                    <option value="other">Other</option>
                                </select>
                            </DocField>
                            {needsClass && (
                                <>
                                    <DocField label="Class">
                                        <select value={paper.class_id} disabled={locked} onChange={e => setPaper({ ...paper, class_id: e.target.value, section_id: '', subject_id: '' })}>
                                            <option value="">Select class</option>
                                            {(meta.classes || []).map((c: any) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
                                        </select>
                                    </DocField>
                                    <DocField label="Section">
                                        <select
                                            value={paper.section_id}
                                            disabled={locked || !paper.class_id}
                                            onChange={e => setPaper({ ...paper, section_id: e.target.value, subject_id: '' })}
                                        >
                                            <option value="">{paper.class_id ? 'Select section' : 'Pick class first'}</option>
                                            {sections.map((s: any) => <option key={s.section_id} value={s.section_id}>{s.section_name}</option>)}
                                        </select>
                                    </DocField>
                                    <DocField label="Subject">
                                        <select
                                            value={paper.subject_id}
                                            disabled={locked || !paper.section_id}
                                            onChange={e => setPaper({ ...paper, subject_id: e.target.value })}
                                        >
                                            <option value="">{paper.section_id ? 'Select subject' : 'Pick section first'}</option>
                                            {subjects.map((s: any) => <option key={s.subject_id} value={s.subject_id}>{s.subject_name}</option>)}
                                        </select>
                                    </DocField>
                                    <div className="pln-doc-field-row">
                                        <DocField label="Marks">
                                            <input type="number" disabled={locked} value={paper.total_marks} onChange={e => setPaper({ ...paper, total_marks: e.target.value })} placeholder="100" />
                                        </DocField>
                                        <DocField label="Minutes">
                                            <input type="number" disabled={locked} value={paper.duration_minutes} onChange={e => setPaper({ ...paper, duration_minutes: e.target.value })} placeholder="40" />
                                        </DocField>
                                    </div>
                                </>
                            )}
                        </section>
                        {imgSel && (
                            <section className="pln-doc-aside-section pln-img-tools">
                                <h3>Image on page</h3>
                                <p className="pln-doc-hint">Click the image, then drag the corners to resize. Use these controls to place it.</p>
                                <div className="pln-img-size">
                                    {[['25', '25%'], ['40', '40%'], ['50', '50%'], ['75', '75%'], ['100', 'Full'], ['', 'Original']].map(([v, label]) => (
                                        <button
                                            key={label}
                                            type="button"
                                            className={String(imgSel.width).replace('%', '') === v ? 'on' : ''}
                                            disabled={locked}
                                            onClick={() => runImg('resizeImage', { width: v ? `${v}%` : null })}
                                        >{label}</button>
                                    ))}
                                </div>
                                <span className="pln-doc-field"><span>Place</span></span>
                                <div className="pln-img-size">
                                    {[
                                        ['inline', 'In line'],
                                        ['alignLeft', 'Wrap left'],
                                        ['alignCenter', 'Center'],
                                        ['alignRight', 'Wrap right'],
                                        ['alignBlockLeft', 'Left'],
                                        ['block', 'Own line'],
                                        ['alignBlockRight', 'Right'],
                                        ['side', 'Side'],
                                    ].map(([value, label]) => (
                                        <button
                                            key={value}
                                            type="button"
                                            className={imgSel.style === value ? 'on' : ''}
                                            disabled={locked}
                                            onClick={() => runImg('imageStyle', { value })}
                                        >{label}</button>
                                    ))}
                                </div>
                                <DocField label="Alt text">
                                    <input
                                        value={imgSel.alt}
                                        disabled={locked}
                                        onChange={e => {
                                            const alt = e.target.value;
                                            setImgSel({ ...imgSel, alt });
                                            runImg('imageTextAlternative', { newValue: alt });
                                        }}
                                        placeholder="Describe the image"
                                    />
                                </DocField>
                                <label className="pln-doc-check">
                                    <input
                                        type="checkbox"
                                        disabled={locked}
                                        checked={imgSel.caption}
                                        onChange={() => runImg('toggleImageCaption')}
                                    />
                                    Show caption
                                </label>
                                <button type="button" className="btn btn-sm btn-outline-secondary w-100" disabled={locked} onClick={() => fileImg.current?.click()}>
                                    <i className="bi bi-image me-1" /> Replace image
                                </button>
                                <input ref={fileImg} type="file" hidden accept="image/*" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) replaceImage(f); }} />
                            </section>
                        )}
                        <section className="pln-doc-aside-section">
                            <h3>Template</h3>
                            <DocField label="Insert into editor">
                                <select value={paper.template_id} disabled={locked} onChange={e => {
                                    const t = (meta.templates || []).find((x: any) => String(x.template_id) === e.target.value);
                                    setPaper({ ...paper, template_id: e.target.value });
                                    if (t?.content_html) applyHtml(t.content_html);
                                }}>
                                    <option value="">None</option>
                                    {(meta.templates || []).map((t: any) => <option key={t.template_id} value={t.template_id}>{t.name}</option>)}
                                </select>
                            </DocField>
                        </section>
                        <section className="pln-doc-aside-section">
                            <h3>Page setup</h3>
                            <div className="pln-doc-field-row">
                                <DocField label="Size">
                                    <select value={page.size} onChange={e => setPage({ ...page, size: e.target.value })}>
                                        <option value="a4">A4</option>
                                        <option value="letter">Letter</option>
                                        <option value="legal">Legal</option>
                                    </select>
                                </DocField>
                                <DocField label="Orientation">
                                    <select value={page.orient} onChange={e => setPage({ ...page, orient: e.target.value })}>
                                        <option value="portrait">Portrait</option>
                                        <option value="landscape">Landscape</option>
                                    </select>
                                </DocField>
                            </div>
                            <div className="pln-doc-field-row">
                                <DocField label="Margins mm">
                                    <input type="number" min={8} max={40} value={page.margin} onChange={e => setPage({ ...page, margin: Number(e.target.value) || 18 })} />
                                </DocField>
                                <DocField label="Columns">
                                    <select value={page.columns} onChange={e => setPage({ ...page, columns: Number(e.target.value) })}>
                                        <option value={1}>One</option>
                                        <option value={2}>Two</option>
                                        <option value={3}>Three</option>
                                    </select>
                                </DocField>
                            </div>
                            <DocField label="Page color">
                                <input type="color" value={page.bg} onChange={e => setPage({ ...page, bg: e.target.value })} />
                            </DocField>
                            <DocField label="Header">
                                <input value={chrome.header} onChange={e => setChrome({ ...chrome, header: e.target.value })} placeholder="Optional header" />
                            </DocField>
                            <DocField label="Footer">
                                <input value={chrome.footer} onChange={e => setChrome({ ...chrome, footer: e.target.value })} placeholder="Optional footer" />
                            </DocField>
                            <label className="pln-doc-check">
                                <input type="checkbox" checked={chrome.pageNumbers} onChange={e => setChrome({ ...chrome, pageNumbers: e.target.checked })} />
                                Show page numbers
                            </label>
                        </section>
                        {Array.isArray(paper.reviews) && paper.reviews.length > 0 && (
                            <section className="pln-doc-aside-section">
                                <h3>Approval history</h3>
                                {paper.reviews.map((r: any) => (
                                    <div key={r.review_id || `${r.action}-${r.created_at}`} className="pln-doc-review">
                                        <strong className="text-capitalize">{r.action}</strong>
                                        {r.step ? ` · ${r.step.replace('_', ' ')}` : ''}
                                        <div>{r.actor_name || 'Staff'}{r.comment ? ` · ${r.comment}` : ''}</div>
                                    </div>
                                ))}
                            </section>
                        )}
                        {/* <div className="pln-ck-credit">Powered by CKEditor</div> */}
                    </aside>
                )}
            </div>
            <PublishFileModal
                open={publishOpen}
                file={paper}
                classes={meta.classes || []}
                sections={meta.sections || []}
                busy={publishing}
                onClose={() => !publishing && setPublishOpen(false)}
                onConfirm={async (payload) => {
                    const id = paper.document_id || documentId;
                    if (!user?.id || !id) return;
                    setPublishing(true);
                    try {
                        await save();
                        const next = await planSend(`/planning/documents/${id}/publish`, 'POST', user.id, payload);
                        setPaper((p: any) => ({ ...p, ...next }));
                        setPublishOpen(false);
                        showToast.success(
                            payload.share_with_students || payload.share_with_staff
                                ? (payload.visible_when === 'scheduled'
                                    ? 'Published. Recipients will see it at the scheduled time.'
                                    : 'Published. Recipients have been notified.')
                                : 'Published. Ready to print.'
                        );
                    } catch (e: any) {
                        showToast.error(e.message);
                    } finally {
                        setPublishing(false);
                    }
                }}
            />
        </div>
    );
}
