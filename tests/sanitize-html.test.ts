// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { sanitizeHtml, safeLinkHref, htmlToText } from '../src/lib/sanitizeHtml';

describe('sanitizeHtml', () => {
  it('keeps the allowed formatting', () => {
    expect(sanitizeHtml('<p>Hi <strong>there</strong> <em>you</em> <u>all</u></p>')).toBe('<p>Hi <strong>there</strong> <em>you</em> <u>all</u></p>');
    expect(sanitizeHtml('<ul><li>One</li><li>Two</li></ul>')).toBe('<ul><li>One</li><li>Two</li></ul>');
    expect(sanitizeHtml('<ol><li>One</li></ol>')).toBe('<ol><li>One</li></ol>');
  });
  it('turns b and i into strong and em, and headings and divs into paragraphs', () => {
    expect(sanitizeHtml('<b>x</b><i>y</i>')).toBe('<strong>x</strong><em>y</em>');
    expect(sanitizeHtml('<div>a</div><h2>b</h2>')).toBe('<p>a</p><p>b</p>');
  });
  it('drops scripts, styles and frames together with their content', () => {
    expect(sanitizeHtml('a<script>alert(1)</script>b<style>p{}</style><iframe src="x">z</iframe>')).toBe('ab');
  });
  it('removes every attribute and event handler', () => {
    expect(sanitizeHtml('<p onclick="x()" style="color:red" class="c" id="i">t</p>')).toBe('<p>t</p>');
    expect(sanitizeHtml('<img src=x onerror="alert(1)">hello')).toBe('hello');
  });
  it('unwraps unknown tags and keeps their words', () => {
    expect(sanitizeHtml('<font color="red"><span>word</span></font>')).toBe('word');
  });
  it('keeps safe links, adds target and rel, and drops others to plain words', () => {
    expect(sanitizeHtml('<a href="https://a.nz/x" onclick="y()">go</a>')).toBe('<a href="https://a.nz/x" target="_blank" rel="noopener noreferrer">go</a>');
    expect(sanitizeHtml('<a href="mailto:a@b.nz">mail</a>')).toContain('href="mailto:a@b.nz"');
    expect(sanitizeHtml('<a href="javascript:alert(1)">bad</a>')).toBe('bad');
    expect(sanitizeHtml('<a href="data:text/html,x">bad</a>')).toBe('bad');
    expect(sanitizeHtml('<a>none</a>')).toBe('none');
  });
  it('shows markup typed as text as text, not as tags', () => {
    expect(sanitizeHtml('1 &lt; 2 &amp; &lt;b&gt;')).toBe('1 &lt; 2 &amp; &lt;b&gt;');
  });
  it('removes empty paragraphs and list items, and trailing line breaks', () => {
    expect(sanitizeHtml('<p></p><p>a</p><ul><li></li></ul>')).toBe('<p>a</p>');
    expect(sanitizeHtml('a<br><br>')).toBe('a');
  });
  it('gives nothing for empty input', () => {
    expect(sanitizeHtml('')).toBe('');
  });
});

describe('safeLinkHref', () => {
  it('accepts https, http and mailto only', () => {
    expect(safeLinkHref('https://x.nz')).toBe('https://x.nz');
    expect(safeLinkHref(' http://x.nz ')).toBe('http://x.nz');
    expect(safeLinkHref('mailto:a@b.nz')).toBe('mailto:a@b.nz');
    expect(safeLinkHref('javascript:alert(1)')).toBeNull();
    expect(safeLinkHref('//x.nz')).toBeNull();
    expect(safeLinkHref('https://x.nz/a b')).toBeNull();
    expect(safeLinkHref('https://x.nz/"onmouseover="x')).toBeNull();
    expect(safeLinkHref(null)).toBeNull();
  });
});

describe('htmlToText', () => {
  it('gives the words only', () => {
    expect(htmlToText('<p>A <b>b</b></p><ul><li>c</li></ul>')).toBe('A bc');
  });
});
