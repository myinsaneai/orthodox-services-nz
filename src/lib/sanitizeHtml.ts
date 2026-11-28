// src/lib/sanitizeHtml.ts
// Makes the text of the welcome message safe to show. The message is written by an administrator in a
// small rich-text box and shown to every visitor, so it is rebuilt from a short list of allowed tags
// (never "cleaned" by removing bad parts): anything not on the list is unwrapped to its text, scripts and
// styles are dropped with their content, and no attribute survives except a safe link address.
//
// Allowed: paragraphs, line breaks, bold, italic, underline, bulleted and numbered lists, links
// (https, http and mailto only). Used when saving AND again when showing, so a record written by any
// other route is still harmless.

const ALLOWED_LINK = /^(https?:\/\/|mailto:)/i;

/** The address if it may be used for a link, otherwise null. */
export function safeLinkHref(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim();
  if (!v || v.length > 2000 || /[\s<>"'`]/.test(v)) return null;
  return ALLOWED_LINK.test(v) ? v : null;
}

const SAME: Record<string, string> = { b: 'strong', strong: 'strong', i: 'em', em: 'em', u: 'u', ul: 'ul', ol: 'ol', li: 'li', p: 'p', br: 'br' };
const AS_PARAGRAPH = new Set(['div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math', 'head', 'title', 'textarea', 'select', 'button']);

function copy(node: Node, into: Node, doc: Document, depth: number): void {
  if (depth > 12) { into.appendChild(doc.createTextNode(node.textContent ?? '')); return; }
  node.childNodes.forEach(child => {
    if (child.nodeType === 3) { into.appendChild(doc.createTextNode(child.nodeValue ?? '')); return; }
    if (child.nodeType !== 1) return;
    const el = child as Element;
    const tag = el.tagName.toLowerCase();
    if (DROP_WITH_CONTENT.has(tag)) return;
    if (tag === 'a') {
      const href = safeLinkHref(el.getAttribute('href'));
      if (!href) { copy(el, into, doc, depth + 1); return; }                 // no usable address: keep the words
      const a = doc.createElement('a');
      a.setAttribute('href', href);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      copy(el, a, doc, depth + 1);
      into.appendChild(a);
      return;
    }
    const out = SAME[tag] ?? (AS_PARAGRAPH.has(tag) ? 'p' : null);
    if (!out) { copy(el, into, doc, depth + 1); return; }                    // unknown tag: unwrap
    const made = doc.createElement(out);
    if (out !== 'br') copy(el, made, doc, depth + 1);
    into.appendChild(made);
  });
}

/** Safe HTML from untrusted HTML. Empty paragraphs are removed and the result is trimmed. */
export function sanitizeHtml(html: string): string {
  if (!html || typeof DOMParser === 'undefined') return '';
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const out = parsed.implementation.createHTMLDocument('');
  copy(parsed.body, out.body, out, 0);
  // An empty paragraph or list item (the editor leaves them behind) is noise.
  out.body.querySelectorAll('p, li, ul, ol, strong, em, u').forEach(el => {
    if (!el.textContent?.trim() && !el.querySelector('br, a')) el.remove();
  });
  return out.body.innerHTML.replace(/(<br>\s*)+$/g, '').trim();
}

/** The words of some HTML, for "is there anything here?" checks. */
export function htmlToText(html: string): string {
  if (!html || typeof DOMParser === 'undefined') return '';
  return (new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();
}
