import { describe, it, expect, vi, beforeEach } from 'vitest';

// A tiny in-memory Firestore: enough to see what each function reads and writes.
const h = vi.hoisted(() => ({ store: {} as Record<string, any>, writes: [] as string[] }));
vi.mock('firebase/firestore', () => {
  const ref = (_db: unknown, col: string, id: string) => `${col}/${id}`;
  const snap = (path: string) => ({ exists: () => path in h.store, data: () => h.store[path], id: path.split('/')[1] });
  return {
    doc: ref, collection: (_db: unknown, c: string) => c, query: (c: string, ...rest: unknown[]) => ({ c, rest }),
    where: (f: string, op: string, v: unknown) => `${f}${op}${v}`, orderBy: () => '', limit: () => '',
    serverTimestamp: () => 'SERVER_TIME',
    setDoc: async (p: string, d: unknown) => { h.writes.push(`set ${p} ${JSON.stringify(d)}`); },
    updateDoc: async (p: string, d: unknown) => { h.writes.push(`update ${p} ${JSON.stringify(d)}`); },
    deleteDoc: async (p: string) => { h.writes.push(`delete ${p}`); },
    getDoc: async (p: string) => snap(p),
    getDocs: async () => ({ docs: [] }),
    onSnapshot: (q: any, cb: any) => { h.writes.push(`listen ${q.c} ${q.rest.join(' ')}`); cb({ docs: [{ id: 'u_p', data: () => ({ uid: 'u', parishId: 'p', status: 'pending' }) }, { id: 'bad', data: () => ({}) }] }); return () => {}; },
    writeBatch: () => ({}),
    runTransaction: async (_db: unknown, fn: (tx: any) => Promise<void>) => {
      const pending: string[] = [];
      await fn({
        get: async (p: string) => snap(p),
        update: (p: string, d: unknown) => pending.push(`update ${p} ${JSON.stringify(d)}`),
      });
      h.writes.push(...pending);                      // like Firestore: nothing is written unless the function finishes
    },
  };
});
vi.mock('../src/lib/firebase', () => ({ db: {} }));

import {
  submitCoordinatorRequest, cancelCoordinatorRequest, dismissRequestOutcome, approveCoordinatorRequest,
  declineCoordinatorRequest, subscribeMyRequests, subscribePendingRequests, ApproveError,
} from '../src/lib/firestore';

const admin = { uid: 'ad', name: 'Alice Admin' };
const pendingReq = (over: any = {}) => ({ uid: 'u1', parishId: 'p1', status: 'pending', parishName: 'Holy Trinity', ...over });

beforeEach(() => { h.store = {}; h.writes = []; });

describe('asking, withdrawing, dismissing', () => {
  it('saves one full record under the person_parish name, with the server time', async () => {
    await submitCoordinatorRequest({ uid: 'u1', userName: 'Ann', userEmail: 'a@x.nz', parishId: 'p1', parishName: 'Holy Trinity', reason: ' because ok ok ' });
    expect(h.writes).toHaveLength(1);
    const [, path, json] = h.writes[0].match(/^set (\S+) (.*)$/)!;
    expect(path).toBe('coordinatorRequests/u1_p1');
    expect(JSON.parse(json)).toMatchObject({ uid: 'u1', parishId: 'p1', status: 'pending', reason: 'because ok ok', seen: false, createdAt: 'SERVER_TIME', decidedAt: null });
  });
  it('withdraws by deleting, and dismisses by marking seen', async () => {
    await cancelCoordinatorRequest('u1_p1');
    await dismissRequestOutcome('u1_p1');
    expect(h.writes).toEqual(['delete coordinatorRequests/u1_p1', 'update coordinatorRequests/u1_p1 {"seen":true}']);
  });
});

describe('listening', () => {
  it('a person listens to their own requests only, and an admin to the pending ones', () => {
    const got: any[] = [];
    subscribeMyRequests('u1', l => got.push(l));
    subscribePendingRequests(l => got.push(l));
    expect(h.writes).toEqual(['listen coordinatorRequests uid==u1', 'listen coordinatorRequests status==pending']);
    expect(got[0].map((r: any) => r.id)).toEqual(['u_p']);        // the broken record is left out
  });
});

describe('approving', () => {
  it('makes a user a coordinator of the parish and marks the request approved, together', async () => {
    h.store['coordinatorRequests/u1_p1'] = pendingReq();
    h.store['users/u1'] = { role: 'user', parishIds: [], email: 'a@x.nz' };
    await approveCoordinatorRequest('u1_p1', admin);
    expect(h.writes).toEqual([
      'update users/u1 {"role":"coordinator","parishIds":["p1"]}',
      'update coordinatorRequests/u1_p1 {"status":"approved","decidedBy":"ad","decidedByName":"Alice Admin","decidedAt":"SERVER_TIME"}',
    ]);
  });
  it('gives a coordinator one more parish and keeps the others', async () => {
    h.store['coordinatorRequests/u1_p1'] = pendingReq();
    h.store['users/u1'] = { role: 'coordinator', parishIds: ['a', 'b'] };
    await approveCoordinatorRequest('u1_p1', admin);
    expect(h.writes[0]).toBe('update users/u1 {"role":"coordinator","parishIds":["a","b","p1"]}');
  });
  const fails = async (reason: string) => {
    await expect(approveCoordinatorRequest('u1_p1', admin)).rejects.toSatisfy((e: unknown) => e instanceof ApproveError && e.reason === reason);
    expect(h.writes).toEqual([]);                                 // nothing was written
  };
  it('refuses a request that is already decided or gone', async () => {
    h.store['coordinatorRequests/u1_p1'] = pendingReq({ status: 'approved' });
    h.store['users/u1'] = { role: 'user', parishIds: [] };
    await fails('not-pending');
    delete h.store['coordinatorRequests/u1_p1'];
    await fails('not-pending');
  });
  it('refuses when the person has no profile any more', async () => {
    h.store['coordinatorRequests/u1_p1'] = pendingReq();
    await fails('no-profile');
  });
  it('refuses when the person has become an admin since asking, and does not demote them', async () => {
    h.store['coordinatorRequests/u1_p1'] = pendingReq();
    h.store['users/u1'] = { role: 'admin', parishIds: [] };
    await fails('not-eligible');
  });
});

describe('declining', () => {
  it('records the decision and the reason, and changes no role', async () => {
    await declineCoordinatorRequest('u1_p1', admin, '  Please talk to Fr John first. ');
    expect(h.writes).toEqual(['update coordinatorRequests/u1_p1 {"status":"declined","decisionReason":"Please talk to Fr John first.","decidedBy":"ad","decidedByName":"Alice Admin","decidedAt":"SERVER_TIME"}']);
  });
});
