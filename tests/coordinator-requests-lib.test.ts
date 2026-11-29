import { describe, it, expect } from 'vitest';
import {
  requestId, mayRequest, canRequestParish, reasonProblem, declineProblem, newRequestFields, afterApproval,
  readRequest, unseenOutcomes, byAge, REASON_MIN, REASON_MAX, DECISION_REASON_MAX,
} from '../src/lib/coordinatorRequests';

describe('who may ask', () => {
  it('users and coordinators ask; admins, superadmins and guests do not', () => {
    expect(mayRequest('user')).toBe(true);
    expect(mayRequest('coordinator')).toBe(true);
    expect(mayRequest('admin')).toBe(false);
    expect(mayRequest('superadmin')).toBe(false);
    expect(mayRequest(null)).toBe(false);
  });
  it('a coordinator cannot ask for a parish they already coordinate, but can for another', () => {
    expect(canRequestParish('coordinator', ['a'], 'a')).toBe(false);
    expect(canRequestParish('coordinator', ['a'], 'b')).toBe(true);
    expect(canRequestParish('user', [], 'a')).toBe(true);
    expect(canRequestParish('admin', [], 'a')).toBe(false);
  });
  it('the record is named after the person and the parish', () => {
    expect(requestId('u1', 'holy-trinity')).toBe('u1_holy-trinity');
  });
});

describe('reasons', () => {
  it('needs at least ten characters and at most a thousand, ignoring surrounding spaces', () => {
    expect(reasonProblem('too short')).toBe('short');
    expect(reasonProblem(' '.repeat(20) + 'abc')).toBe('short');
    expect(reasonProblem('x'.repeat(REASON_MIN))).toBe('');
    expect(reasonProblem('x'.repeat(REASON_MAX))).toBe('');
    expect(reasonProblem('x'.repeat(REASON_MAX + 1))).toBe('long');
  });
  it('a decline reason is needed, and is limited', () => {
    expect(declineProblem('  ')).toMatch(/reason for declining/);
    expect(declineProblem('No')).toBe('');
    expect(declineProblem('x'.repeat(DECISION_REASON_MAX + 1))).toMatch(/too long/);
  });
});

describe('a new request', () => {
  const f = newRequestFields({ uid: 'u1', userName: 'Ann', userEmail: 'a@x.nz', parishId: 'p1', parishName: 'Holy Trinity', reason: '  I help every week.  ' });
  it('starts as pending with no decision and not seen, and the reason is trimmed', () => {
    expect(f).toMatchObject({ status: 'pending', decisionReason: '', decidedBy: '', decidedByName: '', decidedAt: null, seen: false, reason: 'I help every week.' });
  });
  it('has exactly the fields the rules allow (createdAt is added when saving)', () => {
    expect(Object.keys(f).sort()).toEqual(['decidedAt', 'decidedBy', 'decidedByName', 'decisionReason', 'parishId', 'parishName', 'reason', 'seen', 'status', 'uid', 'userEmail', 'userName'].sort());
  });
});

describe('afterApproval', () => {
  it('makes a user a coordinator of the parish', () => {
    expect(afterApproval('user', [], 'p1')).toEqual({ role: 'coordinator', parishIds: ['p1'] });
  });
  it('gives a coordinator one more parish and keeps the others', () => {
    expect(afterApproval('coordinator', ['a', 'b'], 'p1')).toEqual({ role: 'coordinator', parishIds: ['a', 'b', 'p1'] });
  });
  it('does not add a parish twice', () => {
    expect(afterApproval('coordinator', ['p1'], 'p1')).toEqual({ role: 'coordinator', parishIds: ['p1'] });
  });
  it('ignores stray parishes on a user, and gives nothing to admins', () => {
    expect(afterApproval('user', ['zzz'], 'p1')).toEqual({ role: 'coordinator', parishIds: ['p1'] });
    expect(afterApproval('admin', [], 'p1')).toBeNull();
    expect(afterApproval('superadmin', [], 'p1')).toBeNull();
  });
  it('does not change the list it was given', () => {
    const own = ['a'];
    afterApproval('coordinator', own, 'p1');
    expect(own).toEqual(['a']);
  });
});

describe('reading and sorting', () => {
  const base = { uid: 'u', parishId: 'p', status: 'pending' };
  it('reads a stored request, filling missing text with empty strings', () => {
    expect(readRequest('u_p', base)).toMatchObject({ id: 'u_p', status: 'pending', reason: '', seen: false, decidedAt: null });
  });
  it('rejects records without an owner, a parish or a known status', () => {
    expect(readRequest('x', { uid: 'u', parishId: 'p', status: 'weird' })).toBeNull();
    expect(readRequest('x', { parishId: 'p', status: 'pending' })).toBeNull();
    expect(readRequest('x', { uid: 'u', status: 'pending' })).toBeNull();
  });
  it('outcomes are the decided requests that were not dismissed', () => {
    const r = (id: string, status: string, seen: boolean) => readRequest(id, { ...base, status, seen })!;
    expect(unseenOutcomes([r('a', 'pending', false), r('b', 'approved', false), r('c', 'declined', true), r('d', 'declined', false)]).map(x => x.id)).toEqual(['b', 'd']);
  });
  it('sorts oldest first', () => {
    const r = (id: string, t: number) => readRequest(id, { ...base, createdAt: t })!;
    expect(byAge([r('b', 20), r('a', 10), r('c', 20)], v => v as number).map(x => x.id)).toEqual(['a', 'b', 'c']);
  });
});
