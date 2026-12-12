import { render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FileUploader } from './file-uploader';

const { request, startUppy } = vi.hoisted(() => ({
  request: vi.fn(),
  startUppy: vi.fn(() => ({ addFile: vi.fn() })),
}));
vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@postmill-ai/frontend/components/layout/top.menu', () => ({ isMarketingCoreNavigation: () => true }));
vi.mock('@postmill-ai/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'workspace' }) }));
vi.mock('@postmill-ai/frontend/components/layout/use-permissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));
vi.mock('@postmill-ai/frontend/components/files/new.uploader', () => ({ useUppyUploader: startUppy }));
vi.mock('@uppy/react', () => ({ Dashboard: () => null }));
vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (key: string, fallback?: string) => fallback ?? key,
}));

function renderUploader() {
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
    <FileUploader folderId={null} onUploadComplete={vi.fn()} />
  </SWRConfig>);
}

describe('Files upload policy', () => {
  beforeEach(() => vi.resetAllMocks());

  it.each([true, false])('links to Studio instead of starting Uppy when managed upload is enabled (ready=%s)', async (ready) => {
    request.mockResolvedValue({ ok: true, json: async () => ({ enabled: true, ready }) });
    renderUploader();

    expect((await screen.findByRole('link', { name: 'Open in AI Studio' })).getAttribute('href')).toBe('/studio?draft=new');
    expect(startUppy).not.toHaveBeenCalled();
  });

  it('uses the existing Uppy uploader after the server explicitly reports flag off', async () => {
    request.mockResolvedValue({ ok: true, json: async () => ({ enabled: false, ready: false }) });
    renderUploader();

    expect(await screen.findByRole('button', { name: 'Upload' })).toBeTruthy();
    expect(startUppy).toHaveBeenCalled();
  });

  it('does not fall back to legacy upload if availability cannot be verified', async () => {
    request.mockRejectedValue(new Error('Network failed'));
    renderUploader();

    expect(await screen.findByRole('status')).toBeTruthy();
    expect(startUppy).not.toHaveBeenCalled();
  });
});
