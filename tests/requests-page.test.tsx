// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, waitFor, within } from '@testing-library/react';

const h: any = vi.hoisted(() => ({ cb: null as any, err: null as any, approved: [] as any[], declined: [] as any[] }));
vi.mock('../src/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'ad' }, profile: { displayName: 'Alice Admin', email: 'alice@x.nz' } }),
}));
vi.mock('../src/lib/firestore', () => {
  class ApproveError extends Error { reason: string; constructor(r: string) { super(r); this.reason = r; } }
  return {
    ApproveError,
    toMillis: (v: any) => (typeof v === 'number' ? v : 0),
    subscribePendingRequests: (cb: any) => { h.cb = cb; return () => {}; },
    approveCoordinatorRequest: async (id: string, admin: any) => { if (h.err) throw h.err; h.approved.push([id, admin]); },
    declineCoordinatorRequest: async (id: string, admin: any, reason: string) => { if (h.err) throw h.err; h.declined.push([id, admin, reason]); },
  };
});

import RequestsPage from '../src/admin/RequestsPage';
import { readRequest } from '../src/lib/coordinatorRequests';

const req = (id: string, over: any = {}) => readRequest(id, {
  uid: id.split('_')[0], parishId: id.split('_')[1], parishName: 'Holy Trinity', userName: 'Ann Applicant',
  userEmail: 'ann@x.nz', reason: 'I help every week.', status: 'pending', createdAt: 1, ...over,
})!;
const load = (list: any[]) => { render(<RequestsPage />); act(() => h.cb(list)); };

beforeEach(() => { h.approved = []; h.declined = []; h.err = null; });
afterEach(cleanup);

describe('Requests page', () => {
  it('says Loading, then that nothing is waiting', () => {
    render(<RequestsPage />);
    expect(screen.getByText('Loading…')).toBeTruthy();
    act(() => h.cb([]));
    expect(screen.getByText('No requests are waiting.')).toBeTruthy();
  });
  it('shows who wants which parish, and why, oldest first', () => {
    load([req('u2_p1', { userName: 'Later Person', createdAt: 9 }), req('u1_p1')]);
    const cards = screen.getAllByRole('article');
    expect(cards[0].textContent).toContain('Ann Applicant');
    expect(cards[0].textContent).toContain('wants to coordinate');
    expect(cards[0].textContent).toContain('Holy Trinity');
    expect(cards[0].textContent).toContain('ann@x.nz');
    expect(cards[0].textContent).toContain('I help every week.');
    expect(cards[1].textContent).toContain('Later Person');
  });
  it('approves with the admin\'s name', async () => {
    load([req('u1_p1')]);
    fireEvent.click(screen.getByRole('button', { name: 'Approve Ann Applicant for Holy Trinity' }));
    await waitFor(() => expect(h.approved).toEqual([['u1_p1', { uid: 'ad', name: 'Alice Admin' }]]));
  });
  it('declining asks for a reason first, and sends it', async () => {
    load([req('u1_p1')]);
    fireEvent.click(screen.getByRole('button', { name: 'Decline Ann Applicant for Holy Trinity' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decline request' }));
    expect(screen.getByRole('alert').textContent).toMatch(/reason for declining/);
    expect(h.declined).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/Reason for declining/), { target: { value: 'Please see Fr John.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Decline request' }));
    await waitFor(() => expect(h.declined).toEqual([['u1_p1', { uid: 'ad', name: 'Alice Admin' }, 'Please see Fr John.']]));
  });
  it('declining can be cancelled', () => {
    load([req('u1_p1')]);
    fireEvent.click(screen.getByRole('button', { name: /Decline Ann/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText(/Reason for declining/)).toBeNull();
    expect(screen.getByRole('button', { name: /Approve Ann/ })).toBeTruthy();
  });
  it('explains why an approval could not be done', async () => {
    const { ApproveError } = await import('../src/lib/firestore');
    load([req('u1_p1')]);
    h.err = new (ApproveError as any)('not-eligible');
    fireEvent.click(screen.getByRole('button', { name: /Approve Ann/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/now an Admin or SuperAdmin/);
    h.err = new (ApproveError as any)('no-profile');
    fireEvent.click(screen.getByRole('button', { name: /Approve Ann/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/no longer has a profile/));
    h.err = { code: 'permission-denied' };
    fireEvent.click(screen.getByRole('button', { name: /Approve Ann/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Not allowed/));
  });
  it('a decided request leaves the list when the server reports it', () => {
    load([req('u1_p1'), req('u2_p1', { userName: 'Other One' })]);
    act(() => h.cb([req('u2_p1', { userName: 'Other One' })]));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(within(screen.getByRole('article')).getByText(/Other One/)).toBeTruthy();
  });
});
