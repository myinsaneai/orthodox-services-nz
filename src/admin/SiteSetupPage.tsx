// src/admin/SiteSetupPage.tsx
// My page → Site Setup (admins). Edits the welcome message that visitors see when they open the site
// ("How to use this page"): a title and a short rich-text message in English and in Greek, whether it is
// shown, and "Show again", which makes people who already closed it see it once more.

import { useEffect, useState } from 'react';
import { subscribeSiteNotice, saveSiteNotice } from '../lib/firestore';
import {
  DEFAULT_NOTICE, TITLE_MAX, draftFrom, draftProblem, noticePayload,
} from '../lib/siteNotice';
import type { SiteNotice, NoticeDraft } from '../lib/siteNotice';
import RichTextEditor from './RichTextEditor';
import { NoticeCard } from '../components/SiteNotice';

const failure = (err: unknown) =>
  (err as { code?: string })?.code === 'permission-denied'
    ? 'Not allowed. Your role may have changed; reload the page and try again.'
    : 'Could not save. Check your connection and try again.';

export default function SiteSetupPage() {
  const [current, setCurrent] = useState<SiteNotice | null | undefined>(undefined);   // undefined = loading
  const [draft, setDraft] = useState<NoticeDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [previewLang, setPreviewLang] = useState<'en' | 'el'>('en');

  // The first answer fills the form; later ones (including our own save) only update the version.
  useEffect(() => subscribeSiteNotice(
    n => {
      setCurrent(n);
      setDraft(d => d ?? draftFrom(n ?? DEFAULT_NOTICE));
    },
    () => { setCurrent(null); setDraft(d => d ?? draftFrom(DEFAULT_NOTICE)); },
  ), []);

  const base = current ?? DEFAULT_NOTICE;
  const set = (patch: Partial<NoticeDraft>) => { setDraft(d => (d ? { ...d, ...patch } : d)); setSaved(false); };

  const save = async () => {
    if (!draft) return;
    const problem = draftProblem(draft);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      await saveSiteNotice(noticePayload(draft, base.version));
      setSaved(true);
      setDraft(d => (d ? { ...d, showAgain: false } : d));
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };

  const useStandard = () => set({
    titleEn: DEFAULT_NOTICE.titleEn, titleEl: DEFAULT_NOTICE.titleEl,
    bodyEn: DEFAULT_NOTICE.bodyEn, bodyEl: DEFAULT_NOTICE.bodyEl,
  });

  return (
    <>
      <div className="hero">
        <h1>Site Setup</h1>
        <div className="hero-sub">The message visitors see when they open the site</div>
      </div>
      <div className="page pa ed">
        {!draft ? <p>Loading…</p> : (
          <>
            <p className="ed-hint">
              Visitors see this message above the page until they close it; after that it stays closed in their
              browser. Tick "Show again" and save to make it appear once more for everyone who closed it, for
              example after you change the wording.
            </p>

            <label className="ed-check">
              <input type="checkbox" checked={draft.enabled} onChange={e => set({ enabled: e.target.checked })} />
              {' '}Show the message
            </label>

            <label className="pf-field">
              <span>Title (English)</span>
              <input value={draft.titleEn} maxLength={TITLE_MAX} onChange={e => set({ titleEn: e.target.value })} />
            </label>
            <RichTextEditor label="Message (English)" lang="en" value={draft.bodyEn} onChange={bodyEn => set({ bodyEn })} />

            <label className="pf-field">
              <span>Title (Greek)</span>
              <input value={draft.titleEl} maxLength={TITLE_MAX} onChange={e => set({ titleEl: e.target.value })} />
            </label>
            <RichTextEditor label="Message (Greek)" lang="el" value={draft.bodyEl} onChange={bodyEl => set({ bodyEl })} />
            <p className="ed-hint">If the Greek message is empty, Greek visitors see the English one.</p>

            <label className="ed-check">
              <input type="checkbox" checked={draft.showAgain} onChange={e => set({ showAgain: e.target.checked })} />
              {' '}Show again to people who have already closed it
            </label>

            {error && <p role="alert" className="um-error">{error}</p>}
            {saved && <p role="status" className="ed-saved">Saved.</p>}
            <div className="um-actions">
              <button type="button" className="um-btn um-btn--primary" onClick={save} disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
              <button type="button" className="um-btn" onClick={useStandard} disabled={busy}>Use the standard text</button>
            </div>

            <h2 className="ed-h">Preview</h2>
            <div className="ed-tabs" role="group" aria-label="Preview language">
              {(['en', 'el'] as const).map(l => (
                <button key={l} type="button" className="um-btn" aria-pressed={previewLang === l} onClick={() => setPreviewLang(l)}>
                  {l === 'en' ? 'English' : 'Greek'}
                </button>
              ))}
            </div>
            <NoticeCard
              lang={previewLang}
              notice={{ ...base, enabled: true, titleEn: draft.titleEn, titleEl: draft.titleEl, bodyEn: draft.bodyEn, bodyEl: draft.bodyEl }}
            />
          </>
        )}
      </div>
    </>
  );
}
