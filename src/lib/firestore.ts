// src/lib/firestore.ts
// Typed helpers for all Firestore reads and writes (multi-parish data model).
//
// Collections
//   parishes/{parishId}   one doc per parish
//   groups/{groupId}      named groups of parishes (e.g. "Wellington group")
//   serviceDays/{parishId}_{date}  one doc per parish per day: free-text schedule in English and Greek
//   serviceTemplates/{id}          saved full-day schedules, applied in the editor (coordinators and up read)
//   serviceEntryTypes/{id}         saved single lines ("9:00 Orthros") added to a day in the editor
//   users/{uid}           one profile per signed-in person: role + (coordinators) parishIds
//   admins/{uid}          retired: only read, once, to carry the first superadmin over to users/{uid}
//   coordinatorRequests/{uid}_{parishId}  a person's request to coordinate a parish, and its outcome
//   settings/site         site-wide settings

import {
  collection, doc, getDoc, getDocs, setDoc, deleteDoc, onSnapshot,
  query, orderBy, where, serverTimestamp, updateDoc, limit, writeBatch, runTransaction,
} from 'firebase/firestore';
import type { Unsubscribe } from 'firebase/firestore';
import { db } from './firebase';
import { isRole } from './roles';
import { signInMethods } from './signIn';
import { safePhotoUrl } from './photoUrl';
import { serviceDayId, serviceDayPayload, isEmptyDay, templatePayload, entryTypePayload } from './scheduleDocs';
import { readNotice } from './siteNotice';
import { requestId, newRequestFields, readRequest, afterApproval } from './coordinatorRequests';
import type { CoordinatorRequest } from './coordinatorRequests';
import type { SiteNotice, noticePayload } from './siteNotice';
import type { SignInMethod } from './signIn';
import type { RoleName } from './roles';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface Parish {
  id: string;
  slug: string;
  nameEn: string;
  nameEl: string;
  city: string;          // city in English (cityEl: the Greek spelling)
  address: string;
  state?: string;        // id from src/lib/states.ts (nz, fj, to, ws)
  cityEl?: string;
  descriptionEn?: string;
  descriptionEl?: string;
  mapUrl?: string;       // Google Maps link, '' when none
  photoURL?: string;     // Firebase Storage address of the parish photo, '' when none
  groupIds: string[];
  accentColor: string; // small per-parish accent (hex)
  order: number;
  visible: boolean;
}

export interface Group {
  id: string;
  slug: string;
  nameEn: string;
  nameEl: string;
  order: number;
}

/** Retired collection admins/{uid}: kept only to carry the first superadmin over. */
export interface AdminRecord {
  uid: string;
  email: string;
  role: 'superadmin' | 'parish-admin';
  parishIds: string[] | 'all';
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: RoleName;
  parishIds: string[];     // parishes a coordinator may edit; empty for every other role
  profileEdited: boolean;  // true once the person has set their own name or photo: Google's no longer overwrites them
  providers: SignInMethod[]; // how the person signs in; empty when not known yet (older profiles)
  createdAt: unknown;      // Firestore Timestamp
  lastSignInAt: unknown;   // Firestore Timestamp
}

export interface SiteSettings {
  siteNameEn: string;
  siteNameEl: string;
}

// ─── Parishes ─────────────────────────────────────────────────────────────────

export function subscribeParishes(cb: (p: Parish[]) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'parishes'), orderBy('order')),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() } as Parish))));
}
export async function saveParish(p: Parish) {
  await setDoc(doc(db, 'parishes', p.id), p, { merge: true });
}
/**
 * The public pages load Firestore without any sign-in code (that keeps firebase/auth out of a visitor's
 * download), so a write sent from such a page would reach Firestore with no user and the rules would refuse
 * it. Before writing from a public page, load the sign-in code and wait until the saved sign-in is restored.
 * Only admins get here (the buttons are theirs), so visitors never download it.
 */
async function signedInForWrite(): Promise<void> {
  const { auth } = await import('./firebaseAdmin');
  await auth.authStateReady();
}

/** Rewrites only the `order` of the given parishes (after a move up or down; admins). Rules: an admin may change `order` alone. */
export async function setParishOrder(items: { id: string; order: number }[]) {
  await signedInForWrite();
  const batch = writeBatch(db);
  items.forEach(i => batch.update(doc(db, 'parishes', i.id), { order: i.order }));
  await batch.commit();
}
/** A new parish (admins). It must not exist yet: the rules refuse overwriting. */
export async function createParish(p: Parish) {
  const { id, ...data } = p;                 // the id is the document name, not a field (the rules allow no extra fields)
  await setDoc(doc(db, 'parishes', id), data);
}
/** Saves changes to an existing parish (admins). The whole record is replaced; the id stays the name. */
export async function updateParish(p: Parish) {
  const { id, ...data } = p;
  await setDoc(doc(db, 'parishes', id), data);
}
/** Deletes a parish and every schedule day posted for it (the days first, so none is left pointing at nothing). */
export async function deleteParishAndServices(id: string) {
  const snap = await getDocs(query(collection(db, 'serviceDays'), where('parishId', '==', id)));
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  await deleteDoc(doc(db, 'parishes', id));
}
export async function deleteParish(id: string) {
  await deleteDoc(doc(db, 'parishes', id));
}

// ─── Groups ───────────────────────────────────────────────────────────────────

export function subscribeGroups(cb: (g: Group[]) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'groups'), orderBy('order')),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() } as Group))));
}
export async function saveGroup(g: Group) {
  await setDoc(doc(db, 'groups', g.id), g, { merge: true });
}
export async function deleteGroup(id: string) {
  await deleteDoc(doc(db, 'groups', id));
}

// ─── Service days (free-text schedule per parish per day) ──────────────────────

/** What a parish posts for one day, as text the way it would print it ("9:00 Orthros\n10:00 Divine Liturgy"). */
export interface ServiceDay {
  id: string;            // `${parishId}_${date}`
  parishId: string;
  date: string;          // "YYYY-MM-DD"
  yearMonth: string;     // "YYYY-MM" — lets a month be fetched with one equality filter (no composite index)
  entriesEn: string;
  entriesEl: string;
  updatedAt?: unknown;
}

/** Every posted day of every parish in one month ("YYYY-MM"). Scope and visibility are applied by the caller. */
export function subscribeServiceDaysForMonth(
  yearMonth: string,
  cb: (days: ServiceDay[]) => void,
  onError?: (e: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'serviceDays'), where('yearMonth', '==', yearMonth)),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() } as ServiceDay))),
    err => onError?.(err),
  );
}

/**
 * Saves what a parish posts for one day (coordinators of that parish, admins). A day left empty in both
 * languages is removed instead. The whole document is replaced.
 */
export async function saveServiceDay(parishId: string, date: string, entriesEn: string, entriesEl: string) {
  const ref = doc(db, 'serviceDays', serviceDayId(parishId, date));
  if (isEmptyDay(entriesEn, entriesEl)) { await deleteDoc(ref); return; }
  await setDoc(ref, { ...serviceDayPayload(parishId, date, entriesEn, entriesEl), updatedAt: serverTimestamp() });
}
export async function deleteServiceDay(parishId: string, date: string) {
  await deleteDoc(doc(db, 'serviceDays', serviceDayId(parishId, date)));
}

// ─── Templates and quick entries (shared by every parish) ──────────────────────

/** A saved full-day schedule, in both languages. */
export interface ServiceTemplate {
  id: string; nameEn: string; nameEl: string;
  entriesEn: string; entriesEl: string; order: number;
}
/** A saved single line, e.g. "9:00 Orthros" / "9:00 Όρθρος". */
export interface ServiceEntryType {
  id: string; textEn: string; textEl: string; order: number;
}

export function subscribeServiceTemplates(cb: (t: ServiceTemplate[]) => void, onError?: (e: Error) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'serviceTemplates'), orderBy('order')),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() } as ServiceTemplate))),
    err => onError?.(err));
}
export function subscribeServiceEntryTypes(cb: (e: ServiceEntryType[]) => void, onError?: (e: Error) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'serviceEntryTypes'), orderBy('order')),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() } as ServiceEntryType))),
    err => onError?.(err));
}
/** A fresh document id for a new template or quick entry. */
export const newLibraryId = (name: 'serviceTemplates' | 'serviceEntryTypes') => doc(collection(db, name)).id;

export async function saveServiceTemplate(t: ServiceTemplate) {
  await setDoc(doc(db, 'serviceTemplates', t.id), templatePayload(t));
}
export async function deleteServiceTemplate(id: string) {
  await deleteDoc(doc(db, 'serviceTemplates', id));
}
export async function saveServiceEntryType(e: ServiceEntryType) {
  await setDoc(doc(db, 'serviceEntryTypes', e.id), entryTypePayload(e));
}
export async function deleteServiceEntryType(id: string) {
  await deleteDoc(doc(db, 'serviceEntryTypes', id));
}
/** Rewrites only the `order` of the given items (after a move up or down). */
export async function setLibraryOrder(name: 'serviceTemplates' | 'serviceEntryTypes', items: { id: string; order: number }[]) {
  const batch = writeBatch(db);
  items.forEach(i => batch.update(doc(db, name, i.id), { order: i.order }));
  await batch.commit();
}

// ─── Users and roles ──────────────────────────────────────────────────────────

/** Milliseconds from a Firestore Timestamp / Date / number; 0 when unknown. */
export function toMillis(v: unknown): number {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (v instanceof Date) return v.getTime();
  const t = v as { toMillis?: () => number };
  return typeof t.toMillis === 'function' ? t.toMillis() : 0;
}

/** Retired: only used once, to find out whether a new profile belongs to the old superadmin. */
export async function getAdminRecord(uid: string): Promise<AdminRecord | null> {
  const snap = await getDoc(doc(db, 'admins', uid));
  return snap.exists() ? ({ uid: snap.id, ...snap.data() } as AdminRecord) : null;
}

const REFRESH_AFTER_MS = 12 * 60 * 60 * 1000;

const asProfile = (uid: string, d: Record<string, unknown>): UserProfile => ({
  uid,
  email: String(d.email ?? ''),
  displayName: String(d.displayName ?? ''),
  photoURL: String(d.photoURL ?? ''),
  role: isRole(d.role) ? d.role : 'user',
  parishIds: Array.isArray(d.parishIds) ? (d.parishIds as string[]) : [],
  profileEdited: d.profileEdited === true,
  providers: Array.isArray(d.providers) ? (d.providers as unknown[]).filter((m): m is SignInMethod => m === 'google' || m === 'password') : [],
  createdAt: d.createdAt ?? null,
  lastSignInAt: d.lastSignInAt ?? null,
});

/**
 * Called after every sign-in. Returns the person's profile, creating it the first
 * time (role "user"). The old admins/{uid} superadmin is carried over as superadmin.
 * Name, photo and "last sign-in" are refreshed at most twice a day.
 */
export async function ensureUserProfile(
  u: {
    uid: string; email: string | null; displayName: string | null; photoURL: string | null;
    providerData?: { providerId: string }[];
  },
): Promise<UserProfile> {
  const ref = doc(db, 'users', u.uid);
  const fresh = { email: u.email ?? '', displayName: u.displayName ?? '', photoURL: safePhotoUrl(u.photoURL) };
  const providers = signInMethods(u.providerData);
  const snap = await getDoc(ref);

  if (snap.exists()) {
    const profile = asProfile(u.uid, snap.data());
    // Once the person has set their own name or photo, the sign-in provider's no longer overwrite them.
    const own = profile.profileEdited
      ? { displayName: profile.displayName, photoURL: profile.photoURL }
      : { displayName: fresh.displayName, photoURL: fresh.photoURL };
    const stale = Date.now() - toMillis(profile.lastSignInAt) > REFRESH_AFTER_MS;
    const changed = profile.email !== fresh.email || profile.displayName !== own.displayName
      || profile.photoURL !== own.photoURL || profile.providers.join() !== providers.join();
    if (stale || changed) {
      try {
        await updateDoc(ref, { email: fresh.email, ...own, providers, lastSignInAt: serverTimestamp() });
      } catch { /* best effort */ }
    }
    return { ...profile, email: fresh.email, ...own, providers };
  }

  let legacy: AdminRecord | null = null;
  try { legacy = await getAdminRecord(u.uid); } catch { /* no old record */ }
  const role: RoleName = legacy?.role === 'superadmin' ? 'superadmin' : 'user';
  try {
    await setDoc(ref, {
      uid: u.uid, ...fresh, providers, role, parishIds: [],
      createdAt: serverTimestamp(), lastSignInAt: serverTimestamp(),
    });
  } catch (err) {
    // The rules still treat the old superadmin as superadmin, so the screen should too.
    if (role === 'superadmin') return asProfile(u.uid, { ...fresh, providers, role });
    throw err;
  }
  return asProfile(u.uid, { ...fresh, providers, role, createdAt: new Date(), lastSignInAt: new Date() });
}

/** The signed-in person edits their own name and photo (photoURL '' = no photo). */
export async function updateOwnProfile(uid: string, p: { displayName: string; photoURL: string }) {
  await updateDoc(doc(db, 'users', uid), { displayName: p.displayName, photoURL: p.photoURL, profileEdited: true });
}

export async function listUserProfiles(): Promise<UserProfile[]> {
  const snap = await getDocs(query(collection(db, 'users'), limit(2000)));
  return snap.docs.map(d => asProfile(d.id, d.data()));
}

/** Parish list is kept only for coordinators; every other role has none. */
export async function setUserRole(uid: string, role: RoleName, keepParishIds: string[] = []) {
  await updateDoc(doc(db, 'users', uid), {
    role,
    parishIds: role === 'coordinator' ? keepParishIds : [],
  });
}

/** Removes the profile (role and favourites) only; the sign-in account itself stays. */
export async function deleteUserProfile(uid: string) {
  await deleteDoc(doc(db, 'users', uid));
}

// ─── Coordinator requests ─────────────────────────────────────────────────────

const requestsOf = (docs: { id: string; data: () => Record<string, unknown> }[]) =>
  docs.map(d => readRequest(d.id, d.data())).filter((r): r is CoordinatorRequest => r !== null);

/** One person's own requests (to show "waiting", and the outcomes they have not dismissed). */
export function subscribeMyRequests(uid: string, cb: (list: CoordinatorRequest[]) => void, onError?: () => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'coordinatorRequests'), where('uid', '==', uid)),
    snap => cb(requestsOf(snap.docs)), () => onError?.());
}

/** Admins: the requests waiting for a decision. */
export function subscribePendingRequests(cb: (list: CoordinatorRequest[]) => void, onError?: () => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'coordinatorRequests'), where('status', '==', 'pending')),
    snap => cb(requestsOf(snap.docs)), () => onError?.());
}

/** A person's own profile (the public pages use it to know their real role and parishes). */
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? asProfile(uid, snap.data()) : null;
}

/** Ask to coordinate a parish. Asking again after a decision replaces the old record. */
export async function submitCoordinatorRequest(
  p: { uid: string; userName: string; userEmail: string; parishId: string; parishName: string; reason: string },
) {
  await setDoc(doc(db, 'coordinatorRequests', requestId(p.uid, p.parishId)), {
    ...newRequestFields(p), createdAt: serverTimestamp(),
  });
}

/** Withdraw a request that is still waiting. */
export async function cancelCoordinatorRequest(id: string) {
  await deleteDoc(doc(db, 'coordinatorRequests', id));
}

/** The person has read the outcome. */
export async function dismissRequestOutcome(id: string) {
  await updateDoc(doc(db, 'coordinatorRequests', id), { seen: true });
}

/** Error codes of approveRequest that the page explains in words. */
export type ApproveProblem = 'not-pending' | 'no-profile' | 'not-eligible';
export class ApproveError extends Error {
  reason: ApproveProblem;
  constructor(reason: ApproveProblem) { super(reason); this.reason = reason; }
}

/**
 * An admin approves: in one step the person becomes a coordinator with this parish added (a coordinator
 * keeps their other parishes) and the request is marked approved. Done in a transaction, so the role and the
 * record can never disagree, and on the person's current role (it may have changed since they asked).
 */
export async function approveCoordinatorRequest(id: string, admin: { uid: string; name: string }) {
  await runTransaction(db, async tx => {
    const reqRef = doc(db, 'coordinatorRequests', id);
    const req = await tx.get(reqRef);
    const r = req.exists() ? readRequest(id, req.data()) : null;
    if (!r || r.status !== 'pending') throw new ApproveError('not-pending');
    const userRef = doc(db, 'users', r.uid);
    const user = await tx.get(userRef);
    if (!user.exists()) throw new ApproveError('no-profile');
    const profile = asProfile(r.uid, user.data());
    const next = afterApproval(profile.role, profile.parishIds, r.parishId);
    if (!next) throw new ApproveError('not-eligible');
    tx.update(userRef, { role: next.role, parishIds: next.parishIds });
    tx.update(reqRef, {
      status: 'approved', decidedBy: admin.uid, decidedByName: admin.name, decidedAt: serverTimestamp(),
    });
  });
}

/** An admin declines, with the reason the person will read. */
export async function declineCoordinatorRequest(id: string, admin: { uid: string; name: string }, reason: string) {
  await updateDoc(doc(db, 'coordinatorRequests', id), {
    status: 'declined', decisionReason: reason.trim(), decidedBy: admin.uid, decidedByName: admin.name,
    decidedAt: serverTimestamp(),
  });
}

// ─── Settings ─────────────────────────────────────────────────────────────────

/** The welcome message (settings/siteNotice). Gives null while nothing has been saved yet. */
export function subscribeSiteNotice(cb: (notice: SiteNotice | null) => void, onError?: () => void): Unsubscribe {
  return onSnapshot(doc(db, 'settings', 'siteNotice'),
    snap => cb(snap.exists() ? readNotice(snap.data()) : null),
    () => onError?.());
}
/** Admins only (My page → Site Setup). The rules check the shape and that `updatedAt` is the server time. */
export async function saveSiteNotice(payload: ReturnType<typeof noticePayload>) {
  await setDoc(doc(db, 'settings', 'siteNotice'), { ...payload, updatedAt: serverTimestamp() });
}

export async function getSiteSettings(): Promise<SiteSettings | null> {
  const snap = await getDoc(doc(db, 'settings', 'site'));
  return snap.exists() ? (snap.data() as SiteSettings) : null;
}
export async function updateSiteSettings(data: Partial<SiteSettings>) {
  await setDoc(doc(db, 'settings', 'site'), data, { merge: true });
}
