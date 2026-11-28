// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, waitFor, within } from '@testing-library/react';

const h: any = vi.hoisted(() => ({ send: null as any, fail: null as any, saved: [] as any[], err: null as any }));
vi.mock('../src/lib/firestore', () => ({
  subscribeSiteNotice: (cb: any, onError: any) => { h.send = cb; h.fail = onError; return () => {}; },
  saveSiteNotice: async (p: any) => { if (h.err) throw h.err; h.saved.push(p); },
}));

import SiteSetupPage from '../src/admin/SiteSetupPage';
import { DEFAULT_NOTICE } from '../src/lib/siteNotice';

const editor = (name: string) => screen.getByRole('textbox', { name });
const type = (name: string, html: string) => { editor(name).innerHTML = html; fireEvent.input(editor(name)); };

beforeEach(() => { h.saved = []; h.err = null; (document as any).execCommand = vi.fn(); });
afterEach(cleanup);

const load = (n: any = null) => { render(<SiteSetupPage />); act(() => h.send(n)); };

describe('Site Setup page', () => {
  it('shows Loading until the message has been read', () => {
    render(<SiteSetupPage />);
    expect(screen.getByText('Loading…')).toBeTruthy();
  });
  it('starts from the standard message when none is saved', () => {
    load();
    expect((screen.getByLabelText('Title (English)') as HTMLInputElement).value).toBe('How to use this page');
    expect(editor('Message (English)').querySelectorAll('li')).toHaveLength(3);
    expect((screen.getByLabelText('Show the message') as HTMLInputElement).checked).toBe(true);
  });
  it('saves a change, keeping the version', async () => {
    load({ ...DEFAULT_NOTICE, version: 3 });
    fireEvent.change(screen.getByLabelText('Title (English)'), { target: { value: 'Welcome' } });
    type('Message (English)', '<p>Hi <b>all</b></p>');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saved).toHaveLength(1));
    expect(h.saved[0]).toMatchObject({ enabled: true, version: 3, titleEn: 'Welcome', bodyEn: '<p>Hi <strong>all</strong></p>' });
    expect(await screen.findByRole('status')).toBeTruthy();
  });
  it('"Show again" raises the version by one and then switches itself off', async () => {
    load({ ...DEFAULT_NOTICE, version: 3 });
    fireEvent.click(screen.getByLabelText('Show again to people who have already closed it'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saved[0].version).toBe(4));
    await waitFor(() => expect((screen.getByLabelText(/Show again/) as HTMLInputElement).checked).toBe(false));
  });
  it('does not save a message that is shown but empty, or has no English title', async () => {
    load();
    type('Message (English)', '<p></p>');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/message is empty/);
    fireEvent.change(screen.getByLabelText('Title (English)'), { target: { value: ' ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/title is required/));
    expect(h.saved).toHaveLength(0);
  });
  it('can switch the message off', async () => {
    load();
    fireEvent.click(screen.getByLabelText('Show the message'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saved[0].enabled).toBe(false));
  });
  it('says so when the save is not allowed or fails', async () => {
    load();
    h.err = { code: 'permission-denied' };
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Not allowed/);
    h.err = new Error('offline');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Could not save/));
  });
  it('"Use the standard text" restores both languages (until saved)', () => {
    load({ ...DEFAULT_NOTICE, titleEn: 'Other', bodyEn: '<p>x</p>', titleEl: '', bodyEl: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Use the standard text' }));
    expect((screen.getByLabelText('Title (English)') as HTMLInputElement).value).toBe(DEFAULT_NOTICE.titleEn);
    expect((screen.getByLabelText('Title (Greek)') as HTMLInputElement).value).toBe(DEFAULT_NOTICE.titleEl);
    expect(editor('Message (Greek)').querySelectorAll('li')).toHaveLength(3);
    expect(h.saved).toHaveLength(0);
  });
  it('previews in English and in Greek, without a Close button', () => {
    load({ ...DEFAULT_NOTICE, titleEl: 'Τίτλος', bodyEl: '<p>Κείμενο</p>' });
    const preview = () => screen.getByRole('region');
    expect(within(preview()).getByText('How to use this page')).toBeTruthy();
    expect(within(preview()).queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Greek' }));
    expect(within(preview()).getByText('Τίτλος')).toBeTruthy();
  });
  it('a later update from the server does not overwrite what is being typed', () => {
    load();
    fireEvent.change(screen.getByLabelText('Title (English)'), { target: { value: 'Typing' } });
    act(() => h.send({ ...DEFAULT_NOTICE, version: 2 }));
    expect((screen.getByLabelText('Title (English)') as HTMLInputElement).value).toBe('Typing');
  });
});
