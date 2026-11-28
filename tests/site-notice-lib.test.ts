// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DEFAULT_NOTICE, readNotice, noticeFor, draftFrom, draftProblem, noticePayload,
  closedVersion, closeNotice, reopenNotice, canReopen, subscribeClosed, shouldShow, TITLE_MAX,
} from '../src/lib/siteNotice';
import { htmlToText } from '../src/lib/sanitizeHtml';

beforeEach(() => { localStorage.clear(); reopenNotice(); });

describe('the standard message', () => {
  it('is the text the site owner asked for', () => {
    expect(DEFAULT_NOTICE.titleEn).toBe('How to use this page');
    const text = htmlToText(DEFAULT_NOTICE.bodyEn);
    expect(text).toContain('View service schedules: Simply click on the parish or monastery of your choice to see its schedule of upcoming Divine Services.');
    expect(text).toContain('Add to your favourites: Click the star (☆) to mark one or more parishes or monasteries as your favourites.');
    expect(text).toContain('Quick access: When you are logged in, your favourite parishes and monasteries will appear at the top of the page');
    expect((DEFAULT_NOTICE.bodyEn.match(/<li>/g) ?? []).length).toBe(3);
  });
  it('has a Greek version with the same three points', () => {
    expect(DEFAULT_NOTICE.titleEl).not.toBe('');
    expect((DEFAULT_NOTICE.bodyEl.match(/<li>/g) ?? []).length).toBe(3);
  });
});

describe('readNotice', () => {
  it('fills what is missing from the standard message', () => {
    const n = readNotice(undefined);
    expect(n.enabled).toBe(true);
    expect(n.version).toBe(1);
    expect(n.titleEn).toBe(DEFAULT_NOTICE.titleEn);
    expect(n.bodyEn).toBe(DEFAULT_NOTICE.bodyEn);
    expect(n.titleEl).toBe('');
  });
  it('cleans the body and ignores bad values', () => {
    const n = readNotice({ enabled: false, version: 'x', titleEn: 5, bodyEn: '<p onclick="x">hi</p><script>1</script>', bodyEl: '<b>ΝΑΙ</b>' });
    expect(n.enabled).toBe(false);
    expect(n.version).toBe(1);
    expect(n.titleEn).toBe(DEFAULT_NOTICE.titleEn);
    expect(n.bodyEn).toBe('<p>hi</p>');
    expect(n.bodyEl).toBe('<strong>ΝΑΙ</strong>');
  });
  it('reads a stored version', () => {
    expect(readNotice({ version: 4.9 }).version).toBe(4);
    expect(readNotice({ version: 0 }).version).toBe(1);
  });
});

describe('noticeFor', () => {
  const n = { ...DEFAULT_NOTICE, titleEl: '', bodyEl: '' };
  it('gives English for English', () => {
    expect(noticeFor(n, 'en').title).toBe('How to use this page');
  });
  it('gives Greek where there is Greek, and English where the Greek part is empty', () => {
    expect(noticeFor({ ...n, titleEl: 'Τίτλος', bodyEl: '<p>Κείμενο</p>' }, 'el')).toEqual({ title: 'Τίτλος', body: '<p>Κείμενο</p>' });
    expect(noticeFor(n, 'el')).toEqual({ title: n.titleEn, body: n.bodyEn });
    expect(noticeFor({ ...n, bodyEl: '<p></p>' }, 'el').body).toBe(n.bodyEn);
  });
});

describe('the form', () => {
  const draft = () => draftFrom(DEFAULT_NOTICE);
  it('starts from the saved message with "Show again" off', () => {
    expect(draft().showAgain).toBe(false);
    expect(draft().titleEn).toBe(DEFAULT_NOTICE.titleEn);
  });
  it('needs an English title and, when shown, an English message', () => {
    expect(draftProblem(draft())).toBe('');
    expect(draftProblem({ ...draft(), titleEn: '  ' })).toMatch(/title is required/);
    expect(draftProblem({ ...draft(), bodyEn: '<p></p>' })).toMatch(/message is empty/);
    expect(draftProblem({ ...draft(), bodyEn: '', enabled: false })).toBe('');
    expect(draftProblem({ ...draft(), titleEl: 'x'.repeat(TITLE_MAX + 1) })).toMatch(/at most/);
    expect(draftProblem({ ...draft(), bodyEl: `<p>${'x'.repeat(5001)}</p>` })).toMatch(/too long/);
  });
  it('keeps the version, except that "Show again" raises it by one', () => {
    expect(noticePayload(draft(), 3).version).toBe(3);
    expect(noticePayload({ ...draft(), showAgain: true }, 3).version).toBe(4);
  });
  it('stores cleaned text and nothing else', () => {
    const p = noticePayload({ ...draft(), titleEn: ' Hi ', bodyEn: '<p onclick="x">a</p>' }, 1);
    expect(Object.keys(p).sort()).toEqual(['bodyEl', 'bodyEn', 'enabled', 'titleEl', 'titleEn', 'version']);
    expect(p.titleEn).toBe('Hi');
    expect(p.bodyEn).toBe('<p>a</p>');
  });
});

describe('who has closed it', () => {
  it('remembers the closed version in this browser', () => {
    expect(closedVersion()).toBe(0);
    closeNotice(2);
    expect(closedVersion()).toBe(2);
  });
  it('shows the message when it is on, has words, and a newer version than the one closed', () => {
    expect(shouldShow(DEFAULT_NOTICE, 0)).toBe(true);
    expect(shouldShow(DEFAULT_NOTICE, 1)).toBe(false);
    expect(shouldShow({ ...DEFAULT_NOTICE, version: 2 }, 1)).toBe(true);
    expect(shouldShow({ ...DEFAULT_NOTICE, enabled: false }, 0)).toBe(false);
    expect(shouldShow({ ...DEFAULT_NOTICE, bodyEn: '<p></p>' }, 0)).toBe(false);
  });
  it('"reopen" forgets the closed version, and tells listeners', () => {
    const seen = vi.fn();
    const off = subscribeClosed(seen);
    closeNotice(2);
    expect(seen).toHaveBeenCalledTimes(1);
    reopenNotice();
    expect(seen).toHaveBeenCalledTimes(2);
    expect(closedVersion()).toBe(0);
    expect(localStorage.getItem('gp_notice_closed')).toBeNull();
    off();
    closeNotice(1);
    expect(seen).toHaveBeenCalledTimes(2);
  });
  it('still hides the message in a browser that blocks storage', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    closeNotice(1);
    expect(closedVersion()).toBe(1);
    reopenNotice();
    expect(closedVersion()).toBe(0);
    get.mockRestore(); set.mockRestore();
  });
  it('offers "Show information message" only when there is a message and it has been closed', () => {
    expect(canReopen(DEFAULT_NOTICE, 0)).toBe(false);
    expect(canReopen(DEFAULT_NOTICE, 1)).toBe(true);
    expect(canReopen({ ...DEFAULT_NOTICE, version: 2 }, 1)).toBe(false);      // a newer version shows by itself
    expect(canReopen({ ...DEFAULT_NOTICE, enabled: false }, 1)).toBe(false);
    expect(canReopen({ ...DEFAULT_NOTICE, bodyEn: '<p></p>' }, 1)).toBe(false);
  });
  it('treats a damaged stored value as "not closed"', () => {
    localStorage.setItem('gp_notice_closed', 'abc');
    expect(closedVersion()).toBe(0);
  });
});
