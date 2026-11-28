// src/admin/RichTextEditor.tsx
// A small rich-text box: bold, italic, underline, bulleted and numbered lists, and links. It keeps its
// value as HTML that has been through sanitizeHtml, so nothing else can get in (pasted text included).
// Built on the browser's own editing (contentEditable) so there is no extra library to download.

import { useEffect, useId, useRef, useState } from 'react';
import { sanitizeHtml, safeLinkHref } from '../lib/sanitizeHtml';

interface Props {
  label: string;
  value: string;
  onChange: (html: string) => void;
  lang?: 'en' | 'el';
}

const COMMANDS: { cmd: string; label: string; face: React.ReactNode }[] = [
  { cmd: 'bold', label: 'Bold', face: <b>B</b> },
  { cmd: 'italic', label: 'Italic', face: <i>I</i> },
  { cmd: 'underline', label: 'Underline', face: <u>U</u> },
  { cmd: 'insertUnorderedList', label: 'Bulleted list', face: '• List' },
  { cmd: 'insertOrderedList', label: 'Numbered list', face: '1. List' },
];

export default function RichTextEditor({ label, value, onChange, lang }: Props) {
  const labelId = useId();                              // an id with no spaces, so the label really names the box
  const box = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);            // the selection, kept while the link box has focus
  const last = useRef<string>('');                     // the value this editor last reported
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState('https://');
  const [linkError, setLinkError] = useState('');

  // Put the value in the box on first show and whenever it is changed from outside (Reset, loading),
  // but not while the typed text already matches, which would move the cursor.
  useEffect(() => {
    if (box.current && value !== last.current) {
      box.current.innerHTML = value;
      last.current = value;
    }
  }, [value]);

  const report = () => {
    if (!box.current) return;
    const clean = sanitizeHtml(box.current.innerHTML);
    last.current = clean;
    onChange(clean);
  };

  const run = (cmd: string, arg?: string) => {
    box.current?.focus();
    document.execCommand(cmd, false, arg);
    report();
  };

  const openLink = () => {
    const sel = window.getSelection();
    saved.current = sel && sel.rangeCount && box.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    setLinkError('');
    setLinkOpen(true);
  };

  const applyLink = () => {
    const safe = safeLinkHref(href);
    if (!safe) { setLinkError('Enter an address starting with https://, http:// or mailto:'); return; }
    box.current?.focus();
    const sel = window.getSelection();
    if (saved.current && sel) { sel.removeAllRanges(); sel.addRange(saved.current); }
    if (sel && sel.isCollapsed) document.execCommand('insertHTML', false, `<a href="${safe}">${safe}</a>`);
    else document.execCommand('createLink', false, safe);
    setLinkOpen(false); setHref('https://');
    report();
  };

  const onPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    if (html) document.execCommand('insertHTML', false, sanitizeHtml(html));
    else document.execCommand('insertText', false, text);
    report();
  };

  return (
    <div className="rte" data-lang={lang}>
      <span className="rte__label" id={labelId}>{label}</span>
      <div className="rte__bar" role="toolbar" aria-label={`${label} formatting`}>
        {COMMANDS.map(c => (
          <button key={c.cmd} type="button" className="um-btn rte__btn" aria-label={c.label} title={c.label}
            onMouseDown={e => e.preventDefault()} onClick={() => run(c.cmd)}>{c.face}</button>
        ))}
        <button type="button" className="um-btn rte__btn" aria-label="Add link" title="Add link"
          onMouseDown={e => e.preventDefault()} onClick={openLink}>Link</button>
        <button type="button" className="um-btn rte__btn" aria-label="Remove link" title="Remove link"
          onMouseDown={e => e.preventDefault()} onClick={() => run('unlink')}>Unlink</button>
      </div>
      {linkOpen && (
        <div className="rte__link">
          <input aria-label="Link address" value={href} onChange={e => setHref(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyLink(); } }} />
          <button type="button" className="um-btn um-btn--primary" onClick={applyLink}>Add</button>
          <button type="button" className="um-btn" onClick={() => setLinkOpen(false)}>Cancel</button>
          {linkError && <span role="alert" className="um-error">{linkError}</span>}
        </div>
      )}
      <div
        ref={box}
        className="rte__box"
        role="textbox"
        aria-multiline="true"
        aria-labelledby={labelId}
        contentEditable
        suppressContentEditableWarning
        lang={lang}
        onInput={report}
        onBlur={report}
        onPaste={onPaste}
      />
    </div>
  );
}
