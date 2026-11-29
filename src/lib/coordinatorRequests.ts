// src/lib/coordinatorRequests.ts
// Requests to become a coordinator of a parish. A user or coordinator asks for one parish at a time and
// gives a reason; an admin approves (the person becomes a coordinator of that parish, an existing
// coordinator gets one more parish) or declines with a reason; the person then sees the outcome.
// Pure functions, no Firebase. firestore.rules enforces the same limits: keep the two in step.
//
// Stored in coordinatorRequests/{uid}_{parishId}: one record per person and parish. Asking again after a
// decision replaces the old record.

import type { RoleName } from './roles';

export const REASON_MIN = 10;
export const REASON_MAX = 1000;
export const DECISION_REASON_MAX = 500;

export type RequestStatus = 'pending' | 'approved' | 'declined';

export interface CoordinatorRequest {
  id: string;
  uid: string;
  parishId: string;
  parishName: string;          // English name when asked, so the request reads well even if the parish is renamed
  userName: string;
  userEmail: string;
  reason: string;
  status: RequestStatus;
  decisionReason: string;      // why it was declined ('' otherwise)
  decidedBy: string;           // uid of the admin, '' while pending
  decidedByName: string;
  decidedAt: unknown;          // Firestore Timestamp, null while pending
  seen: boolean;               // the person has dismissed the outcome notice
  createdAt: unknown;          // Firestore Timestamp
}

/** The record's name. One per person and parish, so nobody can pile up duplicates. */
export const requestId = (uid: string, parishId: string) => `${uid}_${parishId}`;

/** Only users and coordinators ask (admins already may edit every parish). */
export function mayRequest(role: RoleName | null | undefined): boolean {
  return role === 'user' || role === 'coordinator';
}

/** The "Become a coordinator" button: a user or coordinator who does not coordinate this parish yet. */
export function canRequestParish(role: RoleName | null | undefined, parishIds: string[], parishId: string): boolean {
  return mayRequest(role) && !(role === 'coordinator' && parishIds.includes(parishId));
}

/** What is wrong with a reason as typed: 'short', 'long', or '' when it is fine. */
export function reasonProblem(reason: string): 'short' | 'long' | '' {
  const n = reason.trim().length;
  return n < REASON_MIN ? 'short' : n > REASON_MAX ? 'long' : '';
}

/** What is wrong with a decline reason as typed, or '' when it is fine. */
export function declineProblem(reason: string): string {
  const n = reason.trim().length;
  if (n < 1) return 'Please give a reason for declining.';
  if (n > DECISION_REASON_MAX) return `The reason is too long (at most ${DECISION_REASON_MAX} characters).`;
  return '';
}

/** The record to store for a new request (the server time is added when saving). */
export function newRequestFields(
  p: { uid: string; userName: string; userEmail: string; parishId: string; parishName: string; reason: string },
) {
  return {
    uid: p.uid,
    parishId: p.parishId,
    parishName: p.parishName,
    userName: p.userName,
    userEmail: p.userEmail,
    reason: p.reason.trim(),
    status: 'pending' as const,
    decisionReason: '',
    decidedBy: '',
    decidedByName: '',
    decidedAt: null,
    seen: false,
  };
}

/** The role and parishes a person has once a request is approved; null when they cannot be a coordinator. */
export function afterApproval(
  role: RoleName, parishIds: string[], parishId: string,
): { role: 'coordinator'; parishIds: string[] } | null {
  if (!mayRequest(role)) return null;                                         // admins and superadmins: nothing to give
  const own = role === 'coordinator' ? parishIds : [];
  return { role: 'coordinator', parishIds: own.includes(parishId) ? own : [...own, parishId] };
}

/** Read what was stored (anything at all) as a request; null when it is not one. */
export function readRequest(id: string, d: Record<string, unknown>): CoordinatorRequest | null {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const status = d.status === 'approved' || d.status === 'declined' ? d.status : d.status === 'pending' ? 'pending' : null;
  if (!status || typeof d.uid !== 'string' || typeof d.parishId !== 'string') return null;
  return {
    id, uid: d.uid, parishId: d.parishId, parishName: str(d.parishName), userName: str(d.userName),
    userEmail: str(d.userEmail), reason: str(d.reason), status, decisionReason: str(d.decisionReason),
    decidedBy: str(d.decidedBy), decidedByName: str(d.decidedByName), decidedAt: d.decidedAt ?? null,
    seen: d.seen === true, createdAt: d.createdAt ?? null,
  };
}

/** Decided requests the person has not dismissed yet: these become notices. */
export const unseenOutcomes = (list: CoordinatorRequest[]) => list.filter(r => r.status !== 'pending' && !r.seen);

/** Oldest first (an admin works through them in the order they came in). */
export function byAge(list: CoordinatorRequest[], millis: (v: unknown) => number): CoordinatorRequest[] {
  return [...list].sort((a, b) => millis(a.createdAt) - millis(b.createdAt) || a.id.localeCompare(b.id));
}
