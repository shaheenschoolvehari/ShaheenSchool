'use client';

import { useEffect, useRef, useState } from 'react';

const COLORS = ['#233D4D', '#215E61', '#FE7F2D', '#dc2626', '#16a34a', '#0284c7', '#7c3aed', '#000000'];
const HIGHLIGHTS = ['transparent', '#fef08a', '#bbf7d0', '#bae6fd', '#fecaca', '#e9d5ff'];

const EMOJIS = [
  '📢', '🔔', '⚠️', '🚨', '✅', '📌', '📅', '📝', '📚', '🎓',
  '🏆', '💡', '⭐', '👏', '🙏', '❗', '❓', '⏰', '🏫', '👨‍🏫',
  '👩‍🎓', '🎉', '😊', '👍', '💰', '🧾', '🌧️', '☀️', '❄️', '🚌',
];

const ICONS = [
  'bi-megaphone-fill', 'bi-bell-fill', 'bi-exclamation-triangle-fill', 'bi-exclamation-octagon-fill',
  'bi-info-circle-fill', 'bi-check-circle-fill', 'bi-pin-angle-fill', 'bi-calendar-event-fill',
  'bi-book-fill', 'bi-mortarboard-fill', 'bi-award-fill', 'bi-cash-coin', 'bi-people-fill',
  'bi-clock-fill', 'bi-geo-alt-fill', 'bi-star-fill', 'bi-lightning-fill', 'bi-flag-fill',
];

type Props = {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
};

function exec(command: string, value?: string) {
  document.execCommand(command, false, value);
}

export function RichTextEditor({ value, onChange, placeholder }: Props) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [iconOpen, setIconOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const seeded = useRef(false);

  useEffect(() => {
    if (!editorRef.current || seeded.current) return;
    editorRef.current.innerHTML = value || '';
    seeded.current = true;
  }, [value]);

  useEffect(() => {
    if (!editorRef.current) return;
    if (document.activeElement === editorRef.current) return;
    if ((value || '') !== editorRef.current.innerHTML) {
      editorRef.current.innerHTML = value || '';
    }
  }, [value]);

  const emit = () => {
    if (editorRef.current) onChange(editorRef.current.innerHTML);
  };

  const run = (command: string, val?: string) => {
    editorRef.current?.focus();
    exec(command, val);
    emit();
  };

  const insertHtml = (html: string) => {
    editorRef.current?.focus();
    exec('insertHTML', html);
    emit();
    setEmojiOpen(false);
    setIconOpen(false);
  };

  const addLink = () => {
    const url = window.prompt('Enter link URL', 'https://');
    if (!url) return;
    run('createLink', url);
  };

  return (
    <div className="rte-wrap">
      <div className="rte-toolbar">
        <button type="button" title="Bold" onClick={() => run('bold')}><b>B</b></button>
        <button type="button" title="Italic" onClick={() => run('italic')}><i>I</i></button>
        <button type="button" title="Underline" onClick={() => run('underline')}><u>U</u></button>
        <button type="button" title="Strikethrough" onClick={() => run('strikeThrough')}><s>S</s></button>
        <span className="rte-sep" />
        <button type="button" title="Heading" onClick={() => run('formatBlock', 'H3')}>H</button>
        <button type="button" title="Paragraph" onClick={() => run('formatBlock', 'P')}>P</button>
        <button type="button" title="Bullet list" onClick={() => run('insertUnorderedList')}><i className="bi bi-list-ul" /></button>
        <button type="button" title="Numbered list" onClick={() => run('insertOrderedList')}><i className="bi bi-list-ol" /></button>
        <span className="rte-sep" />
        <button type="button" title="Align left" onClick={() => run('justifyLeft')}><i className="bi bi-text-left" /></button>
        <button type="button" title="Align center" onClick={() => run('justifyCenter')}><i className="bi bi-text-center" /></button>
        <button type="button" title="Align right" onClick={() => run('justifyRight')}><i className="bi bi-text-right" /></button>
        <span className="rte-sep" />
        <div className="rte-drop">
          <button type="button" title="Text color" onClick={() => { setColorOpen((v) => !v); setEmojiOpen(false); setIconOpen(false); }}>
            <i className="bi bi-palette-fill" />
          </button>
          {colorOpen && (
            <div className="rte-panel">
              <div className="small text-muted mb-1">Text</div>
              <div className="d-flex flex-wrap gap-1 mb-2">
                {COLORS.map((c) => (
                  <button key={c} type="button" className="rte-swatch" style={{ background: c }} onClick={() => { run('foreColor', c); setColorOpen(false); }} />
                ))}
              </div>
              <div className="small text-muted mb-1">Highlight</div>
              <div className="d-flex flex-wrap gap-1">
                {HIGHLIGHTS.map((c) => (
                  <button key={c} type="button" className="rte-swatch" style={{ background: c === 'transparent' ? '#fff' : c, border: '1px solid #cbd5e1' }} onClick={() => { run('hiliteColor', c); setColorOpen(false); }} />
                ))}
              </div>
            </div>
          )}
        </div>
        <button type="button" title="Insert link" onClick={addLink}><i className="bi bi-link-45deg" /></button>
        <div className="rte-drop">
          <button type="button" title="Emojis" onClick={() => { setEmojiOpen((v) => !v); setIconOpen(false); setColorOpen(false); }}>
            😊
          </button>
          {emojiOpen && (
            <div className="rte-panel rte-panel-wide">
              {EMOJIS.map((e) => (
                <button key={e} type="button" className="rte-emoji" onClick={() => insertHtml(e)}>{e}</button>
              ))}
            </div>
          )}
        </div>
        <div className="rte-drop">
          <button type="button" title="Icons" onClick={() => { setIconOpen((v) => !v); setEmojiOpen(false); setColorOpen(false); }}>
            <i className="bi bi-stars" />
          </button>
          {iconOpen && (
            <div className="rte-panel rte-panel-wide">
              {ICONS.map((ic) => (
                <button key={ic} type="button" className="rte-icon-btn" title={ic} onClick={() => insertHtml(`<i class="bi ${ic}"></i>&nbsp;`)}>
                  <i className={`bi ${ic}`} />
                </button>
              ))}
            </div>
          )}
        </div>
        <span className="rte-sep" />
        <button type="button" title="Undo" onClick={() => run('undo')}><i className="bi bi-arrow-counterclockwise" /></button>
        <button type="button" title="Redo" onClick={() => run('redo')}><i className="bi bi-arrow-clockwise" /></button>
        <button type="button" title="Clear formatting" onClick={() => run('removeFormat')}><i className="bi bi-eraser" /></button>
      </div>

      <div
        ref={editorRef}
        className="rte-editor ann-html-body"
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder || 'Write the announcement…'}
        onInput={emit}
        onBlur={emit}
      />

      <style jsx>{`
        .rte-wrap {
          border: 1px solid #d1d5db;
          border-radius: 12px;
          overflow: hidden;
          background: #fff;
        }
        .rte-toolbar {
          display: flex;
          flex-wrap: wrap;
          gap: 2px;
          padding: 8px;
          background: #f8fafc;
          border-bottom: 1px solid #e2e8f0;
          align-items: center;
        }
        .rte-toolbar > button,
        .rte-drop > button {
          width: 32px;
          height: 32px;
          border: none;
          background: transparent;
          border-radius: 8px;
          color: #215E61;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        }
        .rte-toolbar > button:hover,
        .rte-drop > button:hover { background: rgba(33, 94, 97, 0.12); }
        .rte-sep {
          width: 1px;
          height: 18px;
          background: #cbd5e1;
          margin: 0 4px;
        }
        .rte-drop { position: relative; }
        .rte-panel {
          position: absolute;
          top: calc(100% + 6px);
          left: 0;
          z-index: 20;
          background: #fff;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          box-shadow: 0 12px 30px rgba(15, 23, 42, 0.14);
          padding: 10px;
          min-width: 180px;
        }
        .rte-panel-wide { width: 260px; display: flex; flex-wrap: wrap; gap: 4px; }
        .rte-swatch {
          width: 22px; height: 22px; border-radius: 50%; border: none; cursor: pointer;
        }
        .rte-emoji, .rte-icon-btn {
          width: 34px; height: 34px; border: none; background: #f8fafc; border-radius: 8px; cursor: pointer; font-size: 18px;
        }
        .rte-icon-btn { color: #215E61; font-size: 16px; }
        .rte-editor {
          min-height: 180px;
          padding: 14px 16px;
          outline: none;
        }
        .rte-editor:empty:before {
          content: attr(data-placeholder);
          color: #94a3b8;
        }
      `}</style>
    </div>
  );
}
