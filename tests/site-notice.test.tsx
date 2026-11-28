// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h: any = vi.hoisted(() => ({ send: null as null | ((n: any) => void), fail: null as null | (() => void), subs: 0 }));
vi.mock('../src/lib/firestore', () => ({
  subscribeSiteNotice: (cb: any, onError: any) => { h.subs++; h.send = cb; h.fail = onError; return () => {}; },
}));

import { LangProvider } from '../src/contexts/LangContext';
import SiteLayout from '../src/components/SiteLayout';
import SiteNotice from '../src/components/SiteNotice';
import { resetNoticeCache } from '../src/hooks/useSiteNotice';
import { reopenNotice } from '../src/lib/siteNotice';
import { DEFAULT_NOTICE, readNotice } from '../src/lib/siteNotice';

const mount = (path = '/parishes', lang?: 'el') => {
  if (lang) localStorage.setItem('gp_lang', lang);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LangProvider><SiteLayout><p>page body</p></SiteLayout></LangProvider>
    </MemoryRouter>,
  );
};

beforeEach(() => {
  localStorage.clear(); reopenNotice(); resetNoticeCache(); h.send = null; h.fail = null; h.subs = 0;
  Object.defineProperty(navigator, 'language', { value: 'en-NZ', configurable: true });
});
afterEach(cleanup);

describe('welcome message', () => {
  it('shows nothing until the message has been read, then shows the standard one if none is saved', () => {
    mount();
    expect(screen.queryByRole('region', { name: 'How to use this page' })).toBeNull();
    act(() => h.send(null));
    const card = screen.getByRole('region', { name: 'How to use this page' });
    expect(card.textContent).toContain('Click the star (☆)');
    expect(card.querySelectorAll('li')).toHaveLength(3);
  });
  it('does not block the page: it is not a dialog and the page is still there', () => {
    mount();
    act(() => h.send(null));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('page body')).toBeTruthy();
  });
  it('shows the saved message instead of the standard one', () => {
    mount();
    act(() => h.send(readNotice({ version: 2, titleEn: 'Welcome', bodyEn: '<p>Hello <b>all</b></p>' })));
    expect(screen.getByRole('region', { name: 'Welcome' }).innerHTML).toContain('<strong>all</strong>');
  });
  it('once closed, it is gone, and it does not come back on the next page', () => {
    const first = mount();
    act(() => h.send(null));
    fireEvent.click(screen.getByRole('button', { name: 'Close this message' }));
    expect(screen.queryByRole('region', { name: 'How to use this page' })).toBeNull();
    first.unmount();
    resetNoticeCache();
    mount('/services');
    act(() => h.send(null));
    expect(screen.queryByRole('region', { name: 'How to use this page' })).toBeNull();
  });
  it('comes back for people who closed it when the admin raises the version', () => {
    const first = mount();
    act(() => h.send(null));
    fireEvent.click(screen.getByRole('button', { name: 'Close this message' }));
    first.unmount();
    resetNoticeCache();
    mount();
    act(() => h.send({ ...DEFAULT_NOTICE, version: 2 }));
    expect(screen.getByRole('region', { name: 'How to use this page' })).toBeTruthy();
  });
  it('stays hidden when the admin has turned it off or the text is empty', () => {
    mount();
    act(() => h.send({ ...DEFAULT_NOTICE, enabled: false }));
    expect(screen.queryByRole('region')).toBeNull();
  });
  it('is shown in Greek, with the Greek close label', () => {
    mount('/parishes', 'el');
    act(() => h.send(null));
    expect(screen.getByRole('region', { name: DEFAULT_NOTICE.titleEl })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Κλείσιμο μηνύματος' })).toBeTruthy();
  });
  it('falls back to the standard message when it cannot be read', () => {
    mount();
    act(() => h.fail!());
    expect(screen.getByRole('region', { name: 'How to use this page' })).toBeTruthy();
  });
  it('shows again after "reopen" (the Parishes page button), and stays until it is closed again', () => {
    mount();
    act(() => h.send(null));
    fireEvent.click(screen.getByRole('button', { name: 'Close this message' }));
    expect(screen.queryByRole('region')).toBeNull();
    act(() => reopenNotice());
    expect(screen.getByRole('region', { name: 'How to use this page' })).toBeTruthy();
    expect(localStorage.getItem('gp_notice_closed')).toBeNull();
  });
  it('is not shown inside My page', () => {
    mount('/admin/profile');
    expect(h.subs).toBe(0);
    expect(screen.queryByRole('region')).toBeNull();
  });
  it('never puts script from a stored message on the page', () => {
    render(<SiteNotice />, { wrapper: ({ children }) => <MemoryRouter><LangProvider>{children}</LangProvider></MemoryRouter> });
    act(() => h.send(readNotice({ bodyEn: '<p>ok</p><img src=x onerror="window.__x=1"><script>window.__x=1</script>' })));
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
  });
});
