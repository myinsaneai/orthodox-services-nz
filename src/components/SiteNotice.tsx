// src/components/SiteNotice.tsx
// The welcome message ("How to use this page"): a card above the page that does not block anything
// (no dark backdrop, no focus trap), with a Close button. Once closed it stays closed in this browser
// until an admin chooses "Show again" (which raises the version). Edited in My page → Site Setup.

import { useLang } from '../contexts/LangContext';
import { t } from '../lib/i18n';
import { useSiteNotice } from '../hooks/useSiteNotice';
import { noticeFor, closeNotice, shouldShow } from '../lib/siteNotice';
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

export default function SiteNotice() {
  const { lang } = useLang();
  const { notice, closed } = useSiteNotice();

  if (!notice || !shouldShow(notice, closed)) return null;
  return (
    <div className="site-notice-wrap">
      <NoticeCard notice={notice} lang={lang} onClose={() => closeNotice(notice.version)} />
    </div>
  );
}
