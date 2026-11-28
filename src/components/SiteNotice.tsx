// src/components/SiteNotice.tsx
// The welcome message ("How to use this page"): a card above the page that does not block anything
// (no dark backdrop, no focus trap), with a Close button. Once closed it stays closed in this browser
// until an admin chooses "Show again" (which raises the version). Edited in My page → Site Setup.

import { useEffect, useState } from 'react';
import { useLang } from '../contexts/LangContext';
import { t } from '../lib/i18n';
import { subscribeSiteNotice } from '../lib/firestore';
import { DEFAULT_NOTICE, noticeFor, closedVersion, closeNotice, shouldShow } from '../lib/siteNotice';
import type { SiteNotice as Notice } from '../lib/siteNotice';
import type { Lang } from '../contexts/LangContext';

/** The card itself; the Site Setup preview uses it too (without a Close button). */
export function NoticeCard({ notice, lang, onClose }: { notice: Notice; lang: Lang; onClose?: () => void }) {
  const { title, body } = noticeFor(notice, lang);
  return (
    <section className="site-notice" aria-labelledby="site-notice-title">
      <div className="site-notice__head">
        <h2 id="site-notice-title" className="site-notice__title">{title}</h2>
        {onClose && (
          <button type="button" className="site-notice__close" onClick={onClose} aria-label={t('closeNotice', lang)}>×</button>
        )}
      </div>
      {/* `body` is rebuilt from a short list of allowed tags (readNotice → sanitizeHtml), never raw. */}
      <div className="site-notice__body" dangerouslySetInnerHTML={{ __html: body }} />
    </section>
  );
}

// Kept between pages (each page mounts its own SiteLayout), so moving around does not re-fetch or flash.
let known: Notice | null | undefined;           // undefined = not fetched yet; null = nothing saved (use the default)

export default function SiteNotice() {
  const { lang } = useLang();
  const [notice, setNotice] = useState<Notice | null | undefined>(known);
  const [closed, setClosed] = useState(closedVersion);

  useEffect(() => {
    return subscribeSiteNotice(
      n => { known = n; setNotice(n); },
      () => { known = null; setNotice(null); },     // cannot read it: show the standard message
    );
  }, []);

  if (notice === undefined) return null;
  const n = notice ?? DEFAULT_NOTICE;
  if (!shouldShow(n, closed)) return null;
  return (
    <div className="site-notice-wrap">
      <NoticeCard notice={n} lang={lang} onClose={() => { closeNotice(n.version); setClosed(n.version); }} />
    </div>
  );
}

/** Test helper: forget what was fetched. */
export function resetNoticeCache() { known = undefined; }
