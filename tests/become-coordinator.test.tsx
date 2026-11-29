// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';

const h: any = vi.hoisted(() => ({
  profile: null as any, reqCb: null as any, sent: [] as any[], withdrawn: [] as string[], err: null as any, user: true,
}));
vi.mock('../src/lib/firebaseAdmin', () => ({
  auth: { authStateReady: async () => {}, get currentUser() { return h.user ? { uid: 'u1' } : null; } },
}));
vi.mock('../src/lib/firestore', () => ({
  getUserProfile: async () => h.profile,
  subscribeMyRequests: (_uid: string, cb: any) => { h.reqCb = cb; cb([]); return () => {}; },
  submitCoordinatorRequest: async (p: any) => { if (h.err) throw h.err; h.sent.push(p); },
  cancelCoordinatorRequest: async (id: string) => { h.withdrawn.push(id); },
}));

import { LangProvider } from '../src/contexts/LangContext';
import BecomeCoordinator from '../src/admin/BecomeCoordinator';
import { readRequest } from '../src/lib/coordinatorRequests';

const parish = { id: 'p1', nameEn: 'Holy Trinity', nameEl: 'Αγία Τριάδα' };
const profile = (over: any = {}) => ({ uid: 'u1', email: 'ann@x.nz', displayName: 'Ann', role: 'user', parishIds: [], ...over });
const mount = () => render(<LangProvider><BecomeCoordinator parish={parish} /></LangProvider>);
const button = () => screen.queryByRole('button', { name: 'Become a coordinator' });
const ready = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

beforeEach(() => {
  h.profile = profile(); h.sent = []; h.withdrawn = []; h.err = null; h.user = true;
  Object.defineProperty(navigator, 'language', { value: 'en-NZ', configurable: true });
  localStorage.clear();
});
afterEach(cleanup);

describe('Become a coordinator', () => {
  it('is offered to a user', async () => {
    mount(); await ready();
    expect(await screen.findByRole('button', { name: 'Become a coordinator' })).toBeTruthy();
  });
  it('is offered to a coordinator for another parish, but not for one they already coordinate', async () => {
    h.profile = profile({ role: 'coordinator', parishIds: ['other'] });
    mount();
    expect(await screen.findByRole('button', { name: 'Become a coordinator' })).toBeTruthy();
    cleanup();
    h.profile = profile({ role: 'coordinator', parishIds: ['p1'] });
    const { container } = mount(); await ready();
    expect(container.textContent).toBe('');
  });
  it('is not offered to admins, or when nobody is signed in', async () => {
    h.profile = profile({ role: 'admin' });
    const a = mount(); await ready();
    expect(a.container.textContent).toBe('');
    cleanup();
    h.user = false; h.profile = null;
    const b = mount(); await ready();
    expect(b.container.textContent).toBe('');
  });
  it('asks why, names the parish, and needs a real reason', async () => {
    mount(); fireEvent.click(await screen.findByRole('button', { name: 'Become a coordinator' }));
    expect(screen.getByLabelText('Why would you like to become a coordinator for Holy Trinity?')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'too short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(screen.getByRole('alert').textContent).toMatch(/at least 10 characters/);
    expect(h.sent).toHaveLength(0);
  });
  it('sends the request with the person, the parish and the reason, then closes the form', async () => {
    mount(); fireEvent.click(await screen.findByRole('button', { name: 'Become a coordinator' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'I help with the roster every week.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(h.sent).toHaveLength(1));
    expect(h.sent[0]).toEqual({ uid: 'u1', userName: 'Ann', userEmail: 'ann@x.nz', parishId: 'p1', parishName: 'Holy Trinity', reason: 'I help with the roster every week.' });
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });
  it('can be cancelled without sending', async () => {
    mount(); fireEvent.click(await screen.findByRole('button', { name: 'Become a coordinator' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(button()).toBeTruthy();
  });
  it('explains a refusal or a failure', async () => {
    mount(); fireEvent.click(await screen.findByRole('button', { name: 'Become a coordinator' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'A good enough reason.' } });
    h.err = { code: 'permission-denied' };
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Not allowed/);
    h.err = new Error('offline');
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Could not send/));
  });
  it('while the request waits, shows that instead of the button, and can withdraw it', async () => {
    mount(); await screen.findByRole('button', { name: 'Become a coordinator' });
    act(() => h.reqCb([readRequest('u1_p1', { uid: 'u1', parishId: 'p1', status: 'pending' })!]));
    expect(button()).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('waiting for an administrator');
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw request' }));
    await waitFor(() => expect(h.withdrawn).toEqual(['u1_p1']));
  });
  it('a request for another parish does not hide this parish\'s button', async () => {
    mount(); await screen.findByRole('button', { name: 'Become a coordinator' });
    act(() => h.reqCb([readRequest('u1_p2', { uid: 'u1', parishId: 'p2', status: 'pending' })!]));
    expect(button()).toBeTruthy();
  });
  it('after a decline it shows the reason and lets the person ask again', async () => {
    mount(); await screen.findByRole('button', { name: 'Become a coordinator' });
    act(() => h.reqCb([readRequest('u1_p1', { uid: 'u1', parishId: 'p1', status: 'declined', decisionReason: 'Not this year.' })!]));
    expect(screen.getByText('Your earlier request was declined: Not this year.')).toBeTruthy();
    expect(button()).toBeTruthy();
  });
  it('is in Greek in Greek', async () => {
    localStorage.setItem('gp_lang', 'el');
    mount();
    expect(await screen.findByRole('button', { name: 'Γίνετε συντονιστής' })).toBeTruthy();
  });
});
