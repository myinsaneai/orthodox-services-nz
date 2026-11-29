// src/admin/RequestsPage.tsx
// My page → Requests (admins). The coordinator requests waiting for a decision, oldest first. Approving makes
// the person a coordinator of that parish (an existing coordinator keeps their other parishes); declining
// needs a reason, which the person reads. See src/lib/coordinatorRequests.ts.

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  subscribePendingRequests, approveCoordinatorRequest, declineCoordinatorRequest, toMillis, ApproveError,
} from '../lib/firestore';
import { byAge, declineProblem, DECISION_REASON_MAX } from '../lib/coordinatorRequests';
import type { CoordinatorRequest } from '../lib/coordinatorRequests';

const when = (v: unknown) => {
  const ms = toMillis(v);
  return ms ? new Date(ms).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

const ApproveMessages = {
  'not-pending': 'This request has already been decided (perhaps by another admin).',
  'no-profile': 'This person no longer has a profile, so they cannot be made a coordinator. Decline the request.',
  'not-eligible': 'This person is now an Admin or SuperAdmin, so they already may edit every parish. Decline the request with that reason.',
} as const;

const failure = (err: unknown) => {
  if (err instanceof ApproveError) return ApproveMessages[err.reason];
  return (err as { code?: string })?.code === 'permission-denied'
    ? 'Not allowed. Your role may have changed; reload the page and try again.'
    : 'Could not save. Check your connection and try again.';
};

export default function RequestsPage() {
  const { user, profile } = useAuth();
  const [list, setList] = useState<CoordinatorRequest[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => subscribePendingRequests(setList, () => { setLoadError(true); setList([]); }), []);
  const shown = useMemo(() => byAge(list ?? [], toMillis), [list]);
  const me = { uid: user?.uid ?? '', name: profile?.displayName || profile?.email || '' };

  return (
    <>
      <div className="hero">
        <h1>Requests</h1>
        <div className="hero-sub">People asking to become a coordinator of a parish</div>
      </div>
      <div className="page">
        {list === null && <p>Loading…</p>}
        {loadError && <p role="alert" className="um-error">Could not load the requests. Check your connection and reload the page.</p>}
        {list !== null && !loadError && shown.length === 0 && <p className="um-muted">No requests are waiting.</p>}
        {shown.map(r => <Card key={r.id} r={r} me={me} />)}
      </div>
    </>
  );
}

function Card({ r, me }: { r: CoordinatorRequest; me: { uid: string; name: string } }) {
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const who = r.userName || r.userEmail || r.uid;

  const approve = async () => {
    setBusy(true); setMsg('');
    try { await approveCoordinatorRequest(r.id, me); } catch (err) { setMsg(failure(err)); setBusy(false); }
  };
  const decline = async () => {
    const problem = declineProblem(reason);
    if (problem) { setMsg(problem); return; }
    setBusy(true); setMsg('');
    try { await declineCoordinatorRequest(r.id, me, reason); } catch (err) { setMsg(failure(err)); setBusy(false); }
  };

  return (
    <article className="rq">
      <h2 className="rq__h">{who} <span className="rq__for">wants to coordinate</span> {r.parishName}</h2>
      <div className="um-muted">
        {r.userName && r.userEmail ? `${r.userEmail} · ` : ''}Asked on {when(r.createdAt) || 'an unknown date'}
      </div>
      <p className="rq__reason">{r.reason}</p>
      {!declining ? (
        <div className="um-actions">
          <button type="button" className="um-btn um-btn--primary" disabled={busy} onClick={approve}
                  aria-label={`Approve ${who} for ${r.parishName}`}>Approve</button>
          <button type="button" className="um-btn" disabled={busy} onClick={() => { setDeclining(true); setMsg(''); }}
                  aria-label={`Decline ${who} for ${r.parishName}`}>Decline…</button>
        </div>
      ) : (
        <div className="rq__decline">
          <label htmlFor={`rq-${r.id}`}>Reason for declining (the person will read it)</label>
          <textarea id={`rq-${r.id}`} rows={3} maxLength={DECISION_REASON_MAX} value={reason} onChange={e => setReason(e.target.value)} />
          <div className="um-actions">
            <button type="button" className="um-btn um-btn--danger" disabled={busy} onClick={decline}>Decline request</button>
            <button type="button" className="um-btn" disabled={busy} onClick={() => { setDeclining(false); setMsg(''); }}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p role="alert" className="um-error">{msg}</p>}
    </article>
  );
}
