import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';

const fetchMock = vi.fn();
vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({ useFetch: () => fetchMock }));
vi.mock('../layout/use-permissions', () => ({ usePermissions: () => ({ hasPermission: () => true }) }));
vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('next/link', () => ({ default: ({ children, href }: any) => <a href={href}>{children}</a> }));
vi.mock('@postmill-ai/react/form/button', () => ({
  Button: ({ children, loading, secondary: _secondary, ...props }: any) => <button {...props} disabled={props.disabled || loading}>{children}</button>,
}));
vi.mock('@postmill-ai/react/form/input', () => ({
  Input: ({ label, disableForm: _disableForm, ...props }: any) => <label>{label}<input {...props} /></label>,
}));
vi.mock('@postmill-ai/react/form/textarea', () => ({
  Textarea: ({ label, disableForm: _disableForm, ...props }: any) => <label>{label}<textarea {...props} /></label>,
}));
vi.mock('@postmill-ai/react/form/select', () => ({
  Select: ({ label, disableForm: _disableForm, ...props }: any) => <label>{label}<select {...props} /></label>,
}));

import { CoreAiPanel, type CoreAiPanelProps } from './core-ai-panel';

const models = {
  enabled: true, imageAvailable: true, credentialConfigured: true, textModel: 'verified/text', imageModel: 'verified/image',
  suggestedTextModel: 'suggested/text', suggestedImageModel: 'suggested/image',
};
const response = (value: unknown, ok = true, status = 200) => ({ ok, status, json: async () => value });

function setup(overrides: Partial<CoreAiPanelProps> = {}) {
  const props: CoreAiPanelProps = {
    draft: { id: 'draft-1', revision: 3 }, content: 'Original caption', dirty: false, disabled: false,
    onApply: vi.fn().mockResolvedValue(false), onAttach: vi.fn(), ...overrides,
  };
  const cache = new Map();
  const view = render(<SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}><CoreAiPanel {...props} /></SWRConfig>);
  return { props, ...view, update: (changed: Partial<CoreAiPanelProps>) => view.rerender(
    <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}><CoreAiPanel {...props} {...changed} /></SWRConfig>,
  ) };
}

describe('Marketing Core contextual AI', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (path: string) => path === '/content-drafts/ai-models'
      ? response(models) : response({ id: 'execution-1', status: 'SETTLED', requestedModel: 'verified/text',
        quotedUsd: '0.01', costUsd: '0.001', result: { text: 'Suggested caption', draftId: 'draft-1', baseRevision: 3 } }));
  });

  it('shows a suggestion without mutating the draft until explicit apply', async () => {
    const { props } = setup();
    fireEvent.change(screen.getByLabelText('Text instructions'), { target: { value: 'Make the CTA clearer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a revision' }));
    await screen.findByText('Suggested caption');
    expect(props.onApply).not.toHaveBeenCalled();
    const request = fetchMock.mock.calls.find(([path]) => path.endsWith('/ai-suggestions'))!;
    expect(JSON.parse(request[1].body)).toMatchObject({ revision: 3, task: 'AI_REFINE', instructions: 'Make the CTA clearer' });
    fireEvent.click(screen.getByRole('button', { name: 'Apply and save suggestion' }));
    expect(props.onApply).toHaveBeenCalledWith('Suggested caption', 'execution-1');
  });

  it('preserves edits made while the provider response is in flight', async () => {
    let resolveRequest!: (value: unknown) => void;
    fetchMock.mockImplementation((path: string) => path === '/content-drafts/ai-models'
      ? Promise.resolve(response(models)) : new Promise((resolve) => { resolveRequest = resolve; }));
    const { props, update } = setup();
    fireEvent.change(screen.getByLabelText('Text instructions'), { target: { value: 'Rewrite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest text' }));
    await waitFor(() => expect(resolveRequest).toBeDefined());
    update({ content: 'New local edits', dirty: true });
    await act(async () => resolveRequest(response({ id: 'execution-1', status: 'SETTLED', quotedUsd: '0.01',
      requestedModel: 'verified/text', result: { text: 'Late result', draftId: 'draft-1', baseRevision: 3 } })));
    expect((screen.getByRole('button', { name: 'Apply and save suggestion' }) as HTMLButtonElement).disabled).toBe(true);
    expect(props.onApply).not.toHaveBeenCalled();
  });

  it('rechecks a lost response with the identical command and blocks new generation', async () => {
    let requests = 0;
    fetchMock.mockImplementation(async (path: string) => {
      if (path === '/content-drafts/ai-models') return response(models);
      if (requests++ === 0) throw new Error('Response lost');
      return response({ id: 'execution-1', status: 'UNKNOWN', quotedUsd: '0.01', requestedModel: 'verified/text' });
    });
    setup();
    fireEvent.change(screen.getByLabelText('Text instructions'), { target: { value: 'Rewrite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest text' }));
    await screen.findByText(/The response was lost/);
    expect((screen.getByRole('button', { name: 'Suggest text' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Check this request' }));
    await screen.findByText(/provider outcome is uncertain/);
    const requestsSent = fetchMock.mock.calls.filter(([path]) => path.endsWith('/ai-suggestions'));
    expect(requestsSent).toHaveLength(2);
    expect(requestsSent[0][1].body).toBe(requestsSent[1][1].body);
  });

  it('attaches a generated image only after the user confirms and sends text-to-image parameters', async () => {
    fetchMock.mockImplementation(async (path: string) => path === '/content-drafts/ai-models' ? response(models)
      : response({ id: 'image-1', status: 'SETTLED', requestedModel: 'verified/image', quotedUsd: '0.1', costUsd: '0.08',
        result: { fileId: 'file-1', path: '/uploads/image.png', name: 'Generated image', mime: 'image/png' } }));
    const { props } = setup({ brandId: 'brand-1' });
    fireEvent.change(screen.getByLabelText('New image description'), { target: { value: 'A classroom in warm light' } });
    fireEvent.change(screen.getByLabelText('Aspect ratio'), { target: { value: '16:9' } });
    const generate = screen.getByRole<HTMLButtonElement>('button', { name: 'Generate a new image' });
    await waitFor(() => expect(generate.disabled).toBe(false));
    fireEvent.click(generate);
    await screen.findByText('Generated image saved in Files');
    expect(props.onAttach).not.toHaveBeenCalled();
    expect(JSON.parse(fetchMock.mock.calls.find(([path]) => path === '/content-drafts/ai-images')![1].body))
      .toMatchObject({ prompt: 'A classroom in warm light', aspectRatio: '16:9', resolution: '1K', format: 'png', brandId: 'brand-1' });
    fireEvent.click(screen.getByRole('button', { name: 'Attach generated image' }));
    expect(props.onAttach).toHaveBeenCalledWith({ id: 'file-1', path: '/uploads/image.png', name: 'Generated image', mime: 'image/png', kind: 'image' });
  });

  it('disables image generation until storage is available and keeps text suggestions usable', async () => {
    fetchMock.mockImplementation(async (path: string) => path === '/content-drafts/ai-models'
      ? response({ ...models, imageAvailable: false })
      : response({ id: 'text-1', status: 'SETTLED', requestedModel: 'verified/text', quotedUsd: '0.01',
        result: { text: 'A revised caption', draftId: 'draft-1', baseRevision: 3 } }));
    setup();
    fireEvent.change(screen.getByLabelText('New image description'), { target: { value: 'A scene' } });
    await screen.findByText(/^Drive uploads are unavailable/);
    const generate = screen.getByRole<HTMLButtonElement>('button', { name: 'Generate a new image' });
    expect(generate.disabled).toBe(true);
    fireEvent.click(generate);
    expect(fetchMock.mock.calls.some(([path]) => path === '/content-drafts/ai-images')).toBe(false);
    fireEvent.change(screen.getByLabelText('Text instructions'), { target: { value: 'Rewrite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest text' }));
    await screen.findByText('A revised caption');
  });

  it('keeps an actionable manual fallback on provider rejection without exposing upstream errors', async () => {
    fetchMock.mockImplementation(async (path: string) => path === '/content-drafts/ai-models' ? response(models)
      : response({ code: 'AI_PROVIDER_CONFIGURATION_REQUIRED', message: 'SECRET_UPSTREAM_SENTINEL' }, false, 409));
    const { props } = setup();
    fireEvent.change(screen.getByLabelText('Text instructions'), { target: { value: 'Rewrite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest text' }));
    await screen.findByText(/AI could not complete this request/);
    expect(screen.queryByText('SECRET_UPSTREAM_SENTINEL')).toBeNull();
    expect(props.onApply).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Configure AI and budget in Settings' }).getAttribute('href')).toBe('/settings');
  });
});
