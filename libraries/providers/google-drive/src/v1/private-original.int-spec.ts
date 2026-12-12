import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ProviderRuntimeContext } from '@postmill-ai/provider-kernel';
import { googleDrivePrivateStorage } from './private-original';

const content = 'owned file';
const checksum = createHash('sha256').update(content).digest('hex');
const locator = `drive-object:v1:owned_id:5:${Buffer.byteLength(content)}:${checksum}`;
const root = () => Response.json({
  id: 'root', name: 'Losa247', mimeType: 'application/vnd.google-apps.folder',
  trashed: false, shared: false,
});
const metadata = (overrides = {}) => Response.json({
  id: 'owned_id', mimeType: 'image/png', size: String(Buffer.byteLength(content)),
  version: '5', parents: ['root'], appProperties: { losa247ManagedRoot: 'root' },
  capabilities: { canDownload: true }, trashed: false, shared: false,
  ...overrides,
});

function fixture() {
  const fetch = vi.fn<ProviderRuntimeContext['fetch']>();
  const capability = googleDrivePrivateStorage.create({
    fetch, orgId: 'org-a', extras: { rootId: 'root' },
  } as unknown as ProviderRuntimeContext);
  return { fetch, read: (path = locator, size = Buffer.byteLength(content)) =>
    capability.readPrivateOriginal(path, size, 'fixture-token') };
}

describe('private Drive originals', () => {
  it('reads private bytes and verifies the pinned version again before EOF', async () => {
    const { read, fetch } = fixture();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(content)).mockResolvedValueOnce(metadata());
    const stream = await read();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await stream.toArray()).toEqual([Buffer.from(content)]);
    expect(fetch).toHaveBeenCalledTimes(4);
    const [endpoint, options] = fetch.mock.calls[2];
    expect(String(endpoint)).toBe('https://www.googleapis.com/drive/v3/files/owned_id?supportsAllDrives=true&alt=media');
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer fixture-token');
    expect(options?.redirect).toBe('error');
  });

  it('rejects public URLs, malformed locators, and objects outside the bound root', async () => {
    const { read, fetch } = fixture();
    await expect(read('https://drive.google.com/open?id=owned_id')).rejects.toMatchObject({ code: 'INVALID_SOURCE' });
    await expect(read(locator, 2)).rejects.toMatchObject({ code: 'INVALID_SOURCE' });
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(metadata({ parents: ['other-root'] }));
    await expect(read()).rejects.toMatchObject({ code: 'NOT_DOWNLOADABLE' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['different bytes', 'wrong file', {}],
    ['changed Drive version', content, { version: '6' }],
    ['changed sharing', content, { shared: true }],
    ['excess bytes', content + ' extra', {}],
  ])('does not complete a stream with %s', async (_, bytes, changes) => {
    const { read, fetch } = fixture();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(bytes)).mockResolvedValueOnce(metadata(changes));
    const stream = await read();
    await expect(stream.toArray()).rejects.toBeInstanceOf(Error);
  });
});
