// src/admin/RequestBanners.tsx
// The warnings about coordinator requests, shown under the header on every page for a signed-in person
// (loaded only then, so visitors never download firebase/auth):
//   admins       "N coordinator requests are waiting for your decision" with a link to My page → Requests
//   a requester  the outcome of their request (approved or declined with the reason) until they dismiss it
// It also brings the stored role hint up to date, so a person whose request was approved sees the
// coordinator menu without signing in again.

import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../lib/firebaseAdmin';
import { useLang } from '../contexts/LangContext';
import { t } from '../lib/i18n';
import type { StringKey } from '../lib/i18n';
import { useRoleHint } from '../hooks/useRoleHint';
import { getRoleHint, setRoleHint } from '../lib/authHint';
import { isAtLeast } from '../lib/roles';
import { subscribeMyRequests, subscribePendingRequests, dismissRequestOutcome, getUserProfile } from '../lib/firestore';
import { unseenOutcomes } from '../lib/coordinatorRequests';
import type { CoordinatorRequest } from '../lib/coordinatorRequests';

const fill = (s: string, values: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));

export default function RequestBanners() {
  const { lang } = useLang();
  const { pathname } = useLocation();
  const hint = useRoleHint();
  const isAdmin = isAtLeast(hint, 'admin');
  const [uid, setUid] = useState<string | null>(null);
  const [mine, setMine] = useState<CoordinatorRequest[]>([]);
  const [pending, setPending] = useState(0);

  useEffect(() => onAuthStateChanged(auth, u => setUid(u ? u.uid : null)), []);
  useEffect(() => (uid ? subscribeMyRequests(uid, setMine) : undefined), [uid]);
  useEffect(() => (isAdmin ? subscribePendingRequests(list => setPending(list.length)) : undefined), [isAdmin]);

  const outcomes = unseenOutcomes(mine);
  const approvedKey = outcomes.filter(r => r.status === 'approved').map(r => r.id).join();

  // A role may have changed since the hint was stored (an approval, or an admin changing it).
  useEffect(() => {
    if (!uid) return;
    let current = true;
    getUserProfile(uid).then(p => { if (current && p && p.role !== getRoleHint()) setRoleHint(p.role); }, () => {});
    return () => { current = false; };
  }, [uid, approvedKey]);

  const showPending = isAdmin && pending > 0 && pathname !== '/admin/requests';
  if (!showPending && outcomes.length === 0) return null;

  return (
    <div className="req-banners" role="region" aria-label={t('navRequests', lang)}>
      {showPending && (
        <div className="req-banner req-banner--warn">
          <span className="req-banner__text">
            {pending === 1 ? t('reqWaitingOne', lang) : fill(t('reqWaitingMany', lang), { n: pending })}
          </span>
          <Link className="req-banner__link" to="/admin/requests">{t('reqReview', lang)}</Link>
        </div>
      )}
      {outcomes.map(r => {
        const approved = r.status === 'approved';
        const key: StringKey = approved ? 'reqApproved' : 'reqDeclined';
        return (
          <div key={r.id} className={`req-banner ${approved ? 'req-banner--ok' : 'req-banner--no'}`}>
            <span className="req-banner__text">
              {fill(t(key, lang), { parish: r.parishName })}
              {!approved && r.decisionReason && <> {fill(t('reqReason', lang), { reason: r.decisionReason })}</>}
            </span>
            {/* A plain link on purpose: the page reloads and so picks up the new role. */}
            {approved && <a className="req-banner__link" href="/admin/schedule">{t('reqOpenEditor', lang)}</a>}
            <button type="button" className="req-banner__x" onClick={() => { dismissRequestOutcome(r.id).catch(() => {}); }}>
              {t('reqDismiss', lang)}
            </button>
          </div>
        );
      })}
    </div>
  );
}
