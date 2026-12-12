import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { request, translate } = vi.hoisted(() => ({ request: vi.fn(), translate: (_key: string, fallback: string) => fallback }));
vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({ useT: () => translate }));
import { KnowledgeForm } from './marketing-knowledge';

afterEach(() => { cleanup(); request.mockReset(); });

function fill() {
  fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'School tuition' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Knowledge content' }), { target: { value: 'Course A costs 100 units.' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Source or evidence' }), { target: { value: 'Signed price sheet' } });
}

describe('Knowledge form persistence', () => {
  it('keeps user material on a revision conflict and submits the loaded revision', async () => {
    request.mockResolvedValue({ ok: false, status: 409 });
    const onSaved = vi.fn();
    render(<KnowledgeForm brandId="brand" entry={{ id: 'entry', kind: 'fact', title: 'Old', content: 'Old content', source: 'Old source', status: 'unverified', revision: 3, validFrom: null, expiresAt: null }} onSaved={onSaved} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Save knowledge' }));
    await screen.findByRole('alert');
    const content = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Knowledge content' });
    expect(content.value).toBe('Course A costs 100 units.');
    expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({ revision: 3, content: 'Course A costs 100 units.' });
    expect(onSaved).not.toHaveBeenCalled();
  });
  it('reuses the same creation command after a lost response', async () => {
    request.mockRejectedValueOnce(new Error('lost reply')).mockResolvedValueOnce({ ok: true });
    const onSaved = vi.fn();
    render(<KnowledgeForm brandId="brand" onSaved={onSaved} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Save knowledge' }));
    await screen.findByRole('alert');
    const first = JSON.parse(request.mock.calls[0][1].body);
    fireEvent.click(screen.getByRole('button', { name: 'Save knowledge' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(JSON.parse(request.mock.calls[1][1].body)).toEqual(first);
    expect(first.commandId).toMatch(/^[a-f0-9-]{36}$/);
  });
});
