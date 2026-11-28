// src/lib/siteNotice.ts
// The welcome message ("How to use this page"): its text, what is stored, and who has closed it.
// Stored in Firestore as settings/siteNotice and edited by admins in My page → Site Setup. A visitor who
// closes it does not see it again (this browser remembers the version they closed); an admin can make
// everyone see an edited message again with "Show again".

import type { Lang } from '../contexts/LangContext';
import { sanitizeHtml, htmlToText } from './sanitizeHtml';

export const TITLE_MAX = 120;
export const BODY_MAX = 5000;

export interface SiteNotice {
  enabled: boolean;
  /** Goes up by one when the admin chooses "Show again"; a visitor who closed an older one sees this one. */
  version: number;
  titleEn: string; titleEl: string;
  bodyEn: string; bodyEl: string;           // sanitised HTML
}

/** The message shown until an admin saves a different one. */
export const DEFAULT_NOTICE: SiteNotice = {
  enabled: true,
  version: 1,
  titleEn: 'How to use this page',
  titleEl: 'Οδηγίες χρήσης',
  bodyEn:
    '<ul>' +
    '<li>View service schedules: Simply click on the parish or monastery of your choice to see its schedule of upcoming Divine Services.</li>' +
    '<li>Add to your favourites: Click the star (☆) to mark one or more parishes or monasteries as your favourites.</li>' +
    '<li>Quick access: When you are logged in, your favourite parishes and monasteries will appear at the top of the page, making it easier to find their schedules whenever you return.</li>' +
    '</ul>',
  bodyEl:
    '<ul>' +
    '<li>Δείτε τα προγράμματα των ακολουθιών: Πατήστε απλώς στην ενορία ή το μοναστήρι της επιλογής σας για να δείτε το πρόγραμμα των επερχόμενων Ιερών Ακολουθιών.</li>' +
    '<li>Προσθέστε στα αγαπημένα: Πατήστε το αστέρι (☆) για να σημειώσετε μία ή περισσότερες ενορίες ή μοναστήρια ως αγαπημένα.</li>' +
    '<li>Γρήγορη πρόσβαση: Όταν έχετε συνδεθεί, οι αγαπημένες σας ενορίες και μοναστήρια θα εμφανίζονται στην κορυφή της σελίδας, ώστε να βρίσκετε πιο εύκολα τα προγράμματά τους κάθε φορά που επιστρέφετε.</li>' +
    '</ul>',
};

/** Turns what was stored (anything at all) into a safe SiteNotice; missing parts come from the default. */
export function readNotice(data: unknown): SiteNotice {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
  const version = typeof d.version === 'number' && Number.isFinite(d.version) && d.version >= 1 ? Math.floor(d.version) : 1;
  return {
    enabled: d.enabled !== false,
    version,
    titleEn: str(d.titleEn, DEFAULT_NOTICE.titleEn).slice(0, TITLE_MAX),
    titleEl: str(d.titleEl, '').slice(0, TITLE_MAX),
    bodyEn: sanitizeHtml(str(d.bodyEn, DEFAULT_NOTICE.bodyEn)),
    bodyEl: sanitizeHtml(str(d.bodyEl, '')),
  };
}

/** The title and body for a language; Greek falls back to English where the Greek part is empty. */
export function noticeFor(n: SiteNotice, lang: Lang): { title: string; body: string } {
  const bodyEl = htmlToText(n.bodyEl) ? n.bodyEl : '';
  if (lang === 'el') return { title: n.titleEl.trim() || n.titleEn, body: bodyEl || n.bodyEn };
  return { title: n.titleEn, body: n.bodyEn };
}

/** What the form edits. */
export interface NoticeDraft {
  enabled: boolean; showAgain: boolean;
  titleEn: string; titleEl: string; bodyEn: string; bodyEl: string;
}

export function draftFrom(n: SiteNotice): NoticeDraft {
  return { enabled: n.enabled, showAgain: false, titleEn: n.titleEn, titleEl: n.titleEl, bodyEn: n.bodyEn, bodyEl: n.bodyEl };
}

/** Why the draft cannot be saved, or '' when it can. */
export function draftProblem(d: NoticeDraft): string {
  if (!d.titleEn.trim()) return 'The English title is required.';
  if (d.titleEn.trim().length > TITLE_MAX || d.titleEl.trim().length > TITLE_MAX) return `A title can have at most ${TITLE_MAX} characters.`;
  if (d.enabled && !htmlToText(sanitizeHtml(d.bodyEn))) return 'The English message is empty. Write it, or untick "Show the message".';
  if (sanitizeHtml(d.bodyEn).length > BODY_MAX || sanitizeHtml(d.bodyEl).length > BODY_MAX) return 'The message is too long. Shorten it.';
  return '';
}

/** The fields to store (the server time is added when saving). `version` goes up only for "Show again". */
export function noticePayload(d: NoticeDraft, currentVersion: number) {
  return {
    enabled: d.enabled,
    version: d.showAgain ? currentVersion + 1 : currentVersion,
    titleEn: d.titleEn.trim(),
    titleEl: d.titleEl.trim(),
    bodyEn: sanitizeHtml(d.bodyEn),
    bodyEl: sanitizeHtml(d.bodyEl),
  };
}

// ── Who has closed it ────────────────────────────────────────────────────────────────────────────

const KEY = 'gp_notice_closed';
const CHANGED = 'gp-notice-closed';
let memory = 0;                    // used too, so a browser that blocks storage still hides the message until reload

/** The version this browser has closed (0 = none). */
export function closedVersion(): number {
  let stored = 0;
  try {
    const n = Number(localStorage.getItem(KEY));
    stored = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch { /* storage blocked */ }
  return Math.max(stored, memory);
}

function changed() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED));
}

export function closeNotice(version: number): void {
  memory = version;
  try { localStorage.setItem(KEY, String(version)); } catch { /* see `memory` */ }
  changed();
}

/** "Show information message": forgets that it was closed, so it is shown again (until it is closed again). */
export function reopenNotice(): void {
  memory = 0;
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  changed();
}

/** For useSyncExternalStore: told when the notice is closed or reopened here, or in another tab. */
export function subscribeClosed(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY || e.key === null) cb(); };
  window.addEventListener(CHANGED, cb);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(CHANGED, cb); window.removeEventListener('storage', onStorage); };
}

/** Show it when it is on, has words, and this browser has not closed this version (or a newer one). */
export function shouldShow(n: SiteNotice, closed: number): boolean {
  return n.enabled && n.version > closed && htmlToText(n.bodyEn).length > 0;
}

/** Offer "Show information message": there is a message to show, and this browser has closed it. */
export function canReopen(n: SiteNotice, closed: number): boolean {
  return n.enabled && htmlToText(n.bodyEn).length > 0 && n.version <= closed;
}
