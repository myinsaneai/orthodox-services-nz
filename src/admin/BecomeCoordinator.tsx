// src/admin/BecomeCoordinator.tsx
// "Become a coordinator" for the parish that is open on the Calendar page. Shown to a signed-in user or
// coordinator (the page loads this only then). The person gives a reason, an admin decides (see
// RequestsPage), and the outcome comes back as a notice (RequestBanners).

import { useEffect, useState } from 'react';
import { auth } from '../lib/firebaseAdmin';
import { useLang } from '../contexts/LangContext';
import { t } from '../lib/i18n';
import {
  subscribeMyRequests, getUserProfile, submitCoordinatorRequest, cancelCoordinatorRequest,
} from '../lib/firestore';
import type { UserProfile } from '../lib/firestore';
import {
  canRequestParish, requestId, reasonProblem, REASON_MIN, REASON_MAX,
} from '../lib/coordinatorRequests';
import type { CoordinatorRequest } from '../lib/coordinatorRequests';

const fill = (s: string, values: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));

export default function BecomeCoordinator({ parish }: { parish: { id: string; nameEn: string; nameEl: string } }) {
  const { lang } = useLang();
  const [profile, setProfile] = useState<UserProfile | null | undefined>(undefined);   // undefined = loading
  const [requests, setRequests] = useState<CoordinatorRequest[] | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const uid = profile?.uid;

  useEffect(() => {
    let current = true;
    auth.authStateReady()
      .then(() => (auth.currentUser ? getUserProfile(auth.currentUser.uid) : null))
      .then(p => { if (current) setProfile(p); }, () => { if (current) setProfile(null); });
    return () => { current = false; };
  }, []);
  useEffect(() => (uid ? subscribeMyRequests(uid, setRequests, () => setRequests([])) : undefined), [uid]);

  if (!profile || requests === null) return null;
  if (!canRequestParish(profile.role, profile.parishIds, parish.id)) return null;

  const mine = requests.find(r => r.id === requestId(profile.uid, parish.id));
  const name = lang === 'el' ? parish.nameEl : parish.nameEn;

  if (mine?.status === 'pending') {
    return (
      <div className="bc bc--pending" role="status">
        <span>{t('coordPending', lang)}</span>
        <button type="button" className="bc__link" disabled={busy}
          onClick={async () => {
            setBusy(true); setError('');
            try { await cancelCoordinatorRequest(mine.id); } catch { setError(t('coordFailed', lang)); }
            setBusy(false);
          }}>{t('coordWithdraw', lang)}</button>
        {error && <p role="alert" className="svc-error">{error}</p>}
      </div>
    );
  }

  const send = async () => {
    const problem = reasonProblem(reason);
    if (problem) { setError(fill(t(problem === 'short' ? 'coordShort' : 'coordLong', lang), { n: problem === 'short' ? REASON_MIN : REASON_MAX })); return; }
    setBusy(true); setError('');
    try {
      await submitCoordinatorRequest({
        uid: profile.uid, userName: profile.displayName, userEmail: profile.email,
        parishId: parish.id, parishName: parish.nameEn, reason,
      });
      setOpen(false); setReason('');
    } catch (err) {
      setError(t((err as { code?: string })?.code === 'permission-denied' ? 'coordNotAllowed' : 'coordFailed', lang));
    }
    setBusy(false);
  };

  return (
    <div className="bc">
      {mine?.status === 'declined' && mine.decisionReason && (
        <p className="bc__earlier">{fill(t('coordEarlier', lang), { reason: mine.decisionReason })}</p>
      )}
      {!open ? (
        <button type="button" className="bc__btn" onClick={() => { setOpen(true); setError(''); }}>
          {t('becomeCoordinator', lang)}
        </button>
      ) : (
        <form className="bc__form" onSubmit={e => { e.preventDefault(); void send(); }}>
          <label htmlFor="bc-reason">{fill(t('coordWhy', lang), { parish: name })}</label>
          <textarea id="bc-reason" rows={4} maxLength={REASON_MAX} value={reason} onChange={e => setReason(e.target.value)} />
          <span className="bc__hint">{t('coordWhyHint', lang)}</span>
          {error && <p role="alert" className="svc-error">{error}</p>}
          <div className="bc__actions">
            <button type="submit" className="bc__btn bc__btn--primary" disabled={busy}>{t('coordSend', lang)}</button>
            <button type="button" className="bc__btn" disabled={busy} onClick={() => { setOpen(false); setError(''); }}>{t('coordCancel', lang)}</button>
          </div>
        </form>
      )}
    </div>
  );
}
