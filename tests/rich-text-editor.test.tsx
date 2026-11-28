// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { useState } from 'react';
import RichTextEditor from '../src/admin/RichTextEditor';

const exec = vi.fn();
beforeEach(() => { exec.mockReset(); (document as any).execCommand = exec; });
afterEach(cleanup);

function Host({ start = '', onValue }: { start?: string; onValue?: (v: string) => void }) {
  const [v, setV] = useState(start);
  return (
    <>
      <RichTextEditor label="Message" value={v} onChange={x => { setV(x); onValue?.(x); }} />
      <button onClick={() => setV('<p>from outside</p>')}>outside</button>
    </>
  );
}
const box = () => screen.getByRole('textbox', { name: 'Message' });

describe('RichTextEditor', () => {
  it('shows the starting text', () => {
    render(<Host start="<p>Hello <strong>you</strong></p>" />);
    expect(box().innerHTML).toBe('<p>Hello <strong>you</strong></p>');
  });
  it('reports typed text cleaned of anything not allowed', () => {
    const seen = vi.fn();
    render(<Host onValue={seen} />);
    box().innerHTML = '<p onclick="x()">typed</p><script>1</script>';
    fireEvent.input(box());
    expect(seen).toHaveBeenLastCalledWith('<p>typed</p>');
  });
  it('the toolbar buttons run the matching editing command', () => {
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    fireEvent.click(screen.getByRole('button', { name: 'Italic' }));
    fireEvent.click(screen.getByRole('button', { name: 'Underline' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bulleted list' }));
    fireEvent.click(screen.getByRole('button', { name: 'Numbered list' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));
    expect(exec.mock.calls.map(c => c[0])).toEqual(['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList', 'unlink']);
  });
  it('adds a link from a safe address, and refuses an unsafe one', () => {
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
    fireEvent.change(screen.getByLabelText('Link address'), { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert').textContent).toMatch(/https:\/\//);
    expect(exec).not.toHaveBeenCalledWith('createLink', expect.anything(), expect.anything());
    expect(exec).not.toHaveBeenCalledWith('insertHTML', expect.anything(), expect.anything());

    fireEvent.change(screen.getByLabelText('Link address'), { target: { value: 'https://example.nz/a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    const call = exec.mock.calls.find(c => c[0] === 'createLink' || c[0] === 'insertHTML')!;
    expect(call[2]).toContain('https://example.nz/a');
    expect(screen.queryByLabelText('Link address')).toBeNull();
  });
  it('pasted content is cleaned, and plain text is pasted as text', () => {
    render(<Host />);
    const data = (map: Record<string, string>) => ({ clipboardData: { getData: (k: string) => map[k] ?? '' } });
    fireEvent.paste(box(), data({ 'text/html': '<p style="x">a</p><script>1</script>' }));
    expect(exec).toHaveBeenLastCalledWith('insertHTML', false, '<p>a</p>');
    fireEvent.paste(box(), data({ 'text/plain': 'plain <b>' }));
    expect(exec).toHaveBeenLastCalledWith('insertText', false, 'plain <b>');
  });
  it('shows a value that is changed from outside', () => {
    render(<Host start="<p>first</p>" />);
    fireEvent.click(screen.getByRole('button', { name: 'outside' }));
    expect(box().innerHTML).toBe('<p>from outside</p>');
  });
});
