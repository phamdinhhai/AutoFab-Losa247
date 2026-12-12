import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManagedOriginalWriteIntent, ProviderRuntimeContext } from '@postmill-ai/provider-kernel';
import { googleDrivePrivateStorage } from './private-original';
import { formatDriveOriginalLocator } from './original-locator';
import { DRIVE_MAX_CHUNK_BYTES } from './drive-resumable-upload';

const secretSessionUrl = 'https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture';
const token = 'short-lived-token';
const chunkSize = 256 * 1024;
const content = Buffer.alloc(chunkSize + 1, 1);
const sha256 = createHash('sha256').update(content).digest('hex');
const intent: ManagedOriginalWriteIntent = {
  fileId: 'stable_file_id', parentId: 'root', name: 'asset.png', mime: 'image/png', size: content.length,
  sha256, receiptMarker: 'a'.repeat(64),
};
const notFound = () => new Response(null, { status: 404 });
const root = (overrides = {}) => Response.json({
  id: 'root', name: 'Losa247', mimeType: 'application/vnd.google-apps.folder',
  trashed: false, shared: false, ownedByMe: true, capabilities: { canAddChildren: true }, ...overrides,
});
const metadata = (overrides = {}) => Response.json({
  id: intent.fileId, parents: ['root'], mimeType: intent.mime, version: '7', size: String(intent.size),
  appProperties: { losa247ManagedRoot: 'root', losa247UploadReceipt: intent.receiptMarker },
  trashed: false, shared: false, capabilities: { canDownload: true }, ...overrides,
});
const resumableOffset = (nextByte: number) => new Response(null, {
  status: 308, headers: nextByte > 0 ? { Range: `bytes=0-${nextByte - 1}` } : {},
});
const verified = {
  status: 'VERIFIED', receipt: {
    fileId: intent.fileId, version: '7', mime: intent.mime, size: intent.size, sha256,
    locator: formatDriveOriginalLocator(intent.fileId, '7', intent.size, intent.sha256),
  },
};

let signal: AbortSignal;
beforeEach(() => { signal = AbortSignal.timeout(5000); });

function fixture() {
  const fetch = vi.fn<ProviderRuntimeContext['fetch']>();
  const capability = googleDrivePrivateStorage.create({
    fetch, orgId: 'org-a', extras: { rootId: 'root' },
  } as unknown as ProviderRuntimeContext);
  return {
    fetch,
    reserve: () => capability.reserveManagedOriginalId(token, signal),
    start: (payload = intent) => capability.startManagedOriginal(payload, token, signal),
    write: (offset: number, chunk: Uint8Array, session = secretSessionUrl) =>
      capability.writeManagedOriginalChunk(intent, session, offset, chunk, token, signal),
    reconcile: (session: string | null = null) => capability.reconcileManagedOriginal(intent, session, token, signal),
  };
}

describe('managed private Drive originals (synthetic)', () => {
  it('reserves an ID and starts under the owned, private root with receipt identity', async () => {
    const { fetch, reserve, start } = fixture();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(Response.json({ ids: [intent.fileId] }))
      .mockResolvedValueOnce(root()).mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(new Response(null, { headers: { Location: secretSessionUrl } }));

    await expect(reserve()).resolves.toBe(intent.fileId);
    await expect(start()).resolves.toEqual({ status: 'OPEN', secretSessionUrl });
    const [endpoint, request] = fetch.mock.calls[4];
    expect(new URL(String(endpoint)).searchParams.get('uploadType')).toBe('resumable');
    expect(request?.redirect).toBe('error');
    expect(JSON.parse(request?.body as string)).toEqual({
      id: intent.fileId, parents: ['root'], name: intent.name, mimeType: intent.mime,
      appProperties: { losa247ManagedRoot: 'root', losa247UploadReceipt: intent.receiptMarker },
    });
  });

  it('checks confirmed offsets and returns proof after a lost final upload response', async () => {
    const { fetch, write } = fixture();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(resumableOffset(chunkSize))
      .mockRejectedValueOnce(new Error('lost PUT response'))
      .mockResolvedValueOnce(root()).mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(new Uint8Array(content))).mockResolvedValueOnce(metadata()).mockResolvedValueOnce(root());

    await expect(write(chunkSize, content.subarray(chunkSize))).resolves.toEqual(verified);
    const requests = fetch.mock.calls.filter(([, request]) => request?.method === 'PUT');
    expect(requests).toHaveLength(2);
    const ranges = requests.map(([, request]) => new Headers(request?.headers).get('Content-Range'));
    expect(ranges).toEqual([`bytes */${intent.size}`, `bytes ${chunkSize}-${chunkSize}/${intent.size}`]);
  });

  it('returns the same receipt for a previously committed ID without uploading again', async () => {
    const { fetch, start } = fixture();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(new Uint8Array(content))).mockResolvedValueOnce(metadata()).mockResolvedValueOnce(root());
    await expect(start()).resolves.toEqual(verified);
    expect(fetch.mock.calls.some(([, request]) => request?.method === 'POST')).toBe(false);
  });

  it('does not resend a chunk the provider already acknowledged', async () => {
    const { fetch, write } = fixture();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(notFound()).mockResolvedValueOnce(resumableOffset(chunkSize));
    await expect(write(0, content.subarray(0, chunkSize))).resolves.toEqual({ status: 'INCOMPLETE', nextByte: chunkSize });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[2][1]?.body).toBeNull();
  });

  it('refuses an acknowledgement beyond the sent range', async () => {
    const { fetch } = fixture();
    const larger = { ...intent, size: chunkSize * 2 };
    // Directly resolve a capability with a size large enough for an impossible non-final acknowledgement.
    const capability = googleDrivePrivateStorage.create({
      fetch, orgId: 'org-a', extras: { rootId: 'root' },
    } as unknown as ProviderRuntimeContext);
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(resumableOffset(0)).mockResolvedValueOnce(resumableOffset(chunkSize + 1));
    await expect(capability.writeManagedOriginalChunk(larger, secretSessionUrl, 0, content.subarray(0, chunkSize), token, signal))
      .resolves.toEqual({ status: 'UNRESOLVED', reason: 'PROVIDER_UNKNOWN' });
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('distinguishes hidden objects, expired sessions and denied access without issuing new writes', async () => {
    const { fetch, reconcile } = fixture();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(notFound());
    await expect(reconcile()).resolves.toEqual({ status: 'UNRESOLVED', reason: 'OBJECT_NOT_VISIBLE' });
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(notFound()).mockResolvedValueOnce(notFound());
    await expect(reconcile(secretSessionUrl)).resolves.toEqual({ status: 'UNRESOLVED', reason: 'SESSION_NOT_VISIBLE' });
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(reconcile(secretSessionUrl)).resolves.toEqual({ status: 'UNRESOLVED', reason: 'ACCESS_DENIED' });
    expect(fetch.mock.calls.some(([, req]) => req?.method === 'POST')).toBe(false);
  });

  it.each([
    { appProperties: { losa247ManagedRoot: 'root', losa247UploadReceipt: 'wrong' } },
    { parents: ['other-root'] },
    { mimeType: 'video/mp4' },
    { shared: true },
  ])('refuses proof for a mismatched object (%j)', async (overrides) => {
    const { fetch, reconcile } = fixture();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(metadata(overrides));
    await expect(reconcile()).resolves.toEqual({ status: 'UNRESOLVED', reason: 'INTEGRITY_MISMATCH' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('fails closed for content mismatch even when Drive omits a checksum', async () => {
    const { fetch, reconcile } = fixture();
    fetch.mockResolvedValueOnce(root()).mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(new Uint8Array(intent.size).fill(2)));
    await expect(reconcile()).resolves.toEqual({ status: 'UNRESOLVED', reason: 'INTEGRITY_MISMATCH' });
  });

  it('bounds chunk sizes and refuses other parents or shared/non-owned roots', async () => {
    const { fetch, start, write } = fixture();
    await expect(start({ ...intent, parentId: 'other-root' })).rejects.toMatchObject({ code: 'INVALID_UPLOAD' });
    await expect(write(0, Buffer.alloc(DRIVE_MAX_CHUNK_BYTES + 1))).rejects.toMatchObject({ code: 'INVALID_UPLOAD' });
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(root({ ownedByMe: false })).mockResolvedValueOnce(root({ shared: true }));
    await expect(start()).resolves.toEqual({ status: 'UNRESOLVED', reason: 'INTEGRITY_MISMATCH' });
    await expect(start()).resolves.toEqual({ status: 'UNRESOLVED', reason: 'INTEGRITY_MISMATCH' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
