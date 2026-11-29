// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h: any = vi.hoisted(() => ({
  authCb: null as any, mine: null as any, pending: null as any, subs: [] as string[],
  dismissed: [] as string[], profile: null as any,
}));
vi.mock('firebase/auth', () => ({ onAuthStateChanged: (_a: any, cb: any) => { h.authCb = cb; return () => {}; } }));
vi.mock('../src/lib/firebaseAdmin', () => ({ auth: {} }));
vi.mock('../src/lib/firestore', () => ({
  subscribeMyRequests: (uid: string, cb: any) => { h.subs.push(`mine ${uid}`); h.mine = cb; return () => {}; },
  subscribePendingRequests: (cb: any) => { h.subs.push('pending'); h.pending = cb; return () => {}; },
  dismissRequestOutcome: async (id: string) => { h.dismissed.push(id); },
  getUserProfile: async () => h.profile,
}));

import { LangProvider } from '../src/contexts/LangContext';
import RequestBanners from '../src/admin/RequestBanners';
import { setRoleHint, getRoleHint } from '../src/lib/authHint';
import { readRequest } from '../src/lib/coordinatorRequests';

const req = (id: string, status: string, over: any = {}) =>
  readRequest(id, { uid: 'u1', parishId: id, parishName: `Parish ${id}`, status, ...over })!;

const mount = (path = '/parishes') => render(
  <MemoryRouter initialEntries={[path]}><LangProvider><RequestBanners /></LangProvider></MemoryRouter>,
);
const signIn = (uid = 'u1') => act(() => h.authCb({ uid }));

beforeEach(() => {
  localStorage.clear(); h.subs = []; h.dismissed = []; h.profile = null; h.mine = null; h.pending = null;
  Object.defineProperty(navigator, 'language', { value: 'en-NZ', configurable: true });
});
afterEach(cleanup);

describe('banners for admins', () => {
  beforeEach(() => setRoleHint('admin'));
  it('warns that requests are waiting, with a link to the Requests page', () => {
    mount(); signIn('ad');
    act(() => h.pending([req('a', 'pending')]));
    expect(screen.getByText('1 coordinator request is waiting for your decision.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Review requests' }).getAttribute('href')).toBe('/admin/requests');
    act(() => h.pending([req('a', 'pending'), req('b', 'pending')]));
    expect(screen.getByText('2 coordinator requests are waiting for your decision.')).toBeTruthy();
  });
  it('shows nothing when none are waiting, and not on the Requests page itself', () => {
    const { container } = mount(); signIn('ad');
    act(() => h.pending([]));
    expect(container.textContent).toBe('');
    cleanup();
    const second = mount('/admin/requests'); signIn('ad');
    act(() => h.pending([req('a', 'pending')]));
    expect(second.container.textContent).toBe('');
  });
});

describe('notices for the person who asked', () => {
  beforeEach(() => setRoleHint('user'));
  it('does not listen for pending requests unless admin, and says nothing while waiting', () => {
    const { container } = mount(); signIn();
    expect(h.subs).toEqual(['mine u1']);
    act(() => h.mine([req('a', 'pending')]));
    expect(container.textContent).toBe('');
  });
  it('tells them an approval, with a link that reloads into the schedule editor', () => {
    mount(); signIn();
    act(() => h.mine([req('a', 'approved')]));
    expect(screen.getByText(/Your request to become a coordinator for Parish a was approved/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the schedule editor' }).getAttribute('href')).toBe('/admin/schedule');
  });
  it('tells them a decline with the reason', () => {
    mount(); signIn();
    act(() => h.mine([req('a', 'declined', { decisionReason: 'Please talk to the priest.' })]));
    const text = document.body.textContent!;
    expect(text).toContain('Your request to become a coordinator for Parish a was declined.');
    expect(text).toContain('Reason: Please talk to the priest.');
  });
  it('dismisses an outcome, and does not show one already dismissed', () => {
    mount(); signIn();
    act(() => h.mine([req('a', 'approved'), req('b', 'declined', { seen: true })]));
    expect(screen.queryByText(/Parish b/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(h.dismissed).toEqual(['a']);
  });
  it('is in Greek in Greek', () => {
    localStorage.setItem('gp_lang', 'el');
    mount(); signIn();
    act(() => h.mine([req('a', 'approved')]));
    expect(screen.getByRole('button', { name: 'Απόκρυψη' })).toBeTruthy();
    expect(document.body.textContent).toContain('εγκρίθηκε');
  });
  it('brings the stored role hint up to date (an approval makes them a coordinator)', async () => {
    h.profile = { role: 'coordinator' };
    mount(); signIn();
    await waitFor(() => expect(getRoleHint()).toBe('coordinator'));
  });
  it('leaves the hint alone when it is right', async () => {
    h.profile = { role: 'user' };
    const spy = vi.fn(); window.addEventListener('gp-role-hint', spy);
    mount(); signIn();
    await act(async () => {});
    expect(spy).not.toHaveBeenCalled();
    window.removeEventListener('gp-role-hint', spy);
  });
});
