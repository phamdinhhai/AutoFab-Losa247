// Google Drive v3 protocol fixtures derived from the published API; no live OAuth grant.
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ProviderRuntimeContext, SafeFetchPort } from '@postmill-ai/provider-kernel';
import { assertDriveImportSourceCurrent, describeDriveImportSource, readDriveImportChunk } from './drive-import';
import { googleDrivePrivateStorage } from './private-original';

const source = { fileId: 'picked-file', resourceKey: 'picker-key' };
const allowedMime = new Set(['image/png']);
const signal = () => new AbortController().signal;
const original = new Uint8Array(256 * 1024 + 8).fill(18);
const sha256 = createHash('sha256').update(original).digest('hex');
const fingerprint = { source, mime: 'image/png', size: original.length, version: '9', sha256 };
const maxBytes = 2 * original.length;
const link = 'https://drive.google.com/file/d/picked-file/view?resourcekey=picker-key';

function metadata(overrides = {}) {
  return Response.json({
    id: source.fileId, mimeType: fingerprint.mime, size: String(original.length), version: fingerprint.version,
    trashed: false, capabilities: { canDownload: true, canCopy: true },
    ...overrides,
  });
}

const lastOffset = 256 * 1024;
const range = `bytes ${lastOffset}-${original.length - 1}/${original.length}`;
function partial(body: Uint8Array = original.slice(lastOffset), headers = {}, status = 206) {
  return new Response(new Uint8Array(body), { status, headers: { 'Content-Range': range, ...headers } });
}

describe('Drive source import proof and range transfer', () => {
  it.each([link, source])('accepts an authorized %j selection and verifies actual whole-source bytes', async (selection) => {
    const fetch = vi.fn<SafeFetchPort>().mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(original)).mockResolvedValueOnce(metadata());
    await expect(describeDriveImportSource(fetch, 'source-access-token', selection, allowedMime, maxBytes, signal()))
      .resolves.toEqual(fingerprint);
    for (const [endpoint, options] of fetch.mock.calls) {
      expect(new URL(String(endpoint)).origin).toBe('https://www.googleapis.com');
      expect(new Headers(options?.headers).get('X-Goog-Drive-Resource-Keys')).toBe('picked-file/picker-key');
      expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer source-access-token');
      expect(options?.redirect).toBe('error');
    }
  });

  it('does not request arbitrary hosts or malformed Picker IDs', async () => {
    const fetch = vi.fn<SafeFetchPort>();
    await expect(describeDriveImportSource(fetch, 'token', 'https://other.example/drive/file',
      allowedMime, maxBytes, signal())).rejects.toMatchObject({ code: 'INVALID_SOURCE' });
    await expect(describeDriveImportSource(fetch, 'token', { fileId: 'picked-file\n' },
      allowedMime, maxBytes, signal())).rejects.toMatchObject({ code: 'INVALID_SOURCE' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('checks the media category limit before downloading any source bytes', async () => {
    const fetch = vi.fn<SafeFetchPort>().mockResolvedValueOnce(metadata());
    await expect(describeDriveImportSource(fetch, 'token', source, allowedMime, maxBytes, signal(),
      () => original.length - 1)).rejects.toMatchObject({ code: 'SIZE_LIMIT' });
    expect(fetch).toHaveBeenCalledOnce();
    expect(String(fetch.mock.calls[0][0])).not.toContain('alt=media');
  });

  it.each([
    { capabilities: { canDownload: false, canCopy: true } },
    { capabilities: { canDownload: true, canCopy: false } },
    { mimeType: 'application/vnd.google-apps.shortcut' },
    { mimeType: 'application/vnd.google-apps.document' },
    { size: String(maxBytes + 1) },
  ])('keeps a disallowed or unsupported source outside the copy path (%j)', async (overrides) => {
    const fetch = vi.fn<SafeFetchPort>().mockResolvedValueOnce(metadata(overrides));
    await expect(describeDriveImportSource(fetch, 'token', source, allowedMime, maxBytes, signal()))
      .rejects.toMatchObject({ code: 'NOT_DOWNLOADABLE' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('does not treat a hidden Drive source as an authorized Picker file', async () => {
    const fetch = vi.fn<SafeFetchPort>().mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(describeDriveImportSource(fetch, 'token', source, allowedMime, maxBytes, signal()))
      .rejects.toMatchObject({ code: 'UNAVAILABLE', status: 404 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('returns only the requested bounded range at a confirmed destination offset', async () => {
    const fetch = vi.fn<SafeFetchPort>().mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(partial()).mockResolvedValueOnce(metadata());
    await expect(readDriveImportChunk(fetch, 'token', fingerprint, lastOffset, 8, signal()))
      .resolves.toEqual(Buffer.from(original.subarray(lastOffset)));
    const [endpoint, request] = fetch.mock.calls[1];
    expect(String(endpoint)).toBe('https://www.googleapis.com/drive/v3/files/picked-file?supportsAllDrives=true&alt=media');
    expect(new Headers(request?.headers).get('Range')).toBe(`bytes=${lastOffset}-${original.length - 1}`);
    expect(new Headers(request?.headers).get('Accept-Encoding')).toBe('identity');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each([
    () => partial(original.subarray(lastOffset), { 'Content-Range': 'bytes 0-7/8' }),
    () => partial(original.subarray(lastOffset), { 'Content-Encoding': 'gzip' }),
    () => partial(original.subarray(lastOffset), { 'Content-Length': '50' }),
    () => partial(original.subarray(lastOffset), {}, 200),
    () => partial(new Uint8Array(9)),
    () => partial(new Uint8Array(7)),
  ])('rejects the wrong range, length or encoding (%#)', async (response) => {
    const fetch = vi.fn<SafeFetchPort>().mockResolvedValueOnce(metadata()).mockResolvedValueOnce(response());
    await expect(readDriveImportChunk(fetch, 'token', fingerprint, lastOffset, 8, signal()))
      .rejects.toMatchObject({ code: 'SOURCE_CHANGED' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('blocks after a source change and on final authorization recheck', async () => {
    const fetch = vi.fn<SafeFetchPort>().mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(partial()).mockResolvedValueOnce(metadata({ version: '10' }));
    await expect(readDriveImportChunk(fetch, 'token', fingerprint, lastOffset, 8, signal()))
      .rejects.toMatchObject({ code: 'SOURCE_CHANGED' });
    fetch.mockResolvedValueOnce(metadata({ capabilities: { canDownload: true, canCopy: false } }));
    await expect(assertDriveImportSourceCurrent(fetch, 'token', fingerprint, signal()))
      .rejects.toMatchObject({ code: 'NOT_DOWNLOADABLE' });
  });

  it('validates alignment and bounds before fetching', async () => {
    const fetch = vi.fn<SafeFetchPort>();
    for (const length of [0, 1, 4 * 1024 * 1024 + 1]) {
      await expect(readDriveImportChunk(fetch, 'token', fingerprint, 0, length, signal()))
        .rejects.toMatchObject({ code: 'INVALID_SOURCE' });
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});


describe('bounded Drive import through the managed writer', () => {
  it('copies only verified source bytes into a separately reserved private destination', async () => {
    const sourceBytes = original.slice(lastOffset);
    const sourceMeta = () => metadata({ size: String(sourceBytes.length) });
    const root = () => Response.json({
      id: 'root', name: 'Losa247', mimeType: 'application/vnd.google-apps.folder',
      trashed: false, shared: false, ownedByMe: true, capabilities: { canAddChildren: true },
    });
    const managed = () => Response.json({
      id: 'managed-file', parents: ['root'], mimeType: 'image/png', version: '3',
      size: String(sourceBytes.length), appProperties: { losa247ManagedRoot: 'root', losa247UploadReceipt: 'a'.repeat(64) },
      trashed: false, shared: false, capabilities: { canDownload: true },
    });
    const secret = 'https://www.googleapis.com/upload/drive/v3/files?upload_id=destination-session';
    const fetch = vi.fn<SafeFetchPort>()
      .mockResolvedValueOnce(sourceMeta()).mockResolvedValueOnce(new Response(sourceBytes)).mockResolvedValueOnce(sourceMeta())
      .mockResolvedValueOnce(root()).mockResolvedValueOnce(Response.json({ ids: ['managed-file'] }))
      .mockResolvedValueOnce(root()).mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { headers: { Location: secret } }))
      .mockResolvedValueOnce(sourceMeta()).mockResolvedValueOnce(new Response(sourceBytes)).mockResolvedValueOnce(sourceMeta())
      .mockResolvedValueOnce(root()).mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 308 }))
      .mockResolvedValueOnce(Response.json({ id: 'managed-file' }, { status: 201 }))
      .mockResolvedValueOnce(managed()).mockResolvedValueOnce(new Response(sourceBytes))
      .mockResolvedValueOnce(managed()).mockResolvedValueOnce(root())
      .mockResolvedValueOnce(sourceMeta());

    const reading = signal();
    const proof = await describeDriveImportSource(fetch, 'scoped-source-grant', link, allowedMime, maxBytes, reading);
    const writer = googleDrivePrivateStorage.create({
      fetch, orgId: 'org-a', extras: { rootId: 'root' },
    } as unknown as ProviderRuntimeContext);
    const managedId = await writer.reserveManagedOriginalId('managed-root-grant', reading);
    const intent = {
      fileId: managedId, parentId: 'root', name: 'original.png', size: proof.size, mime: proof.mime,
      sha256: proof.sha256, receiptMarker: 'a'.repeat(64),
    };
    expect(managedId).not.toBe(proof.source.fileId);
    const opened = await writer.startManagedOriginal(intent, 'managed-root-grant', reading);
    expect(opened).toEqual({ status: 'OPEN', secretSessionUrl: secret });
    const chunk = await readDriveImportChunk(fetch, 'scoped-source-grant', proof, 0, proof.size, reading);
    await expect(writer.writeManagedOriginalChunk(intent, secret, 0, chunk, 'managed-root-grant', reading))
      .resolves.toEqual({
        status: 'VERIFIED',
        receipt: {
          fileId: 'managed-file', mime: proof.mime, size: proof.size, sha256: proof.sha256, version: '3',
          locator: `drive-object:v1:managed-file:3:${proof.size}:${proof.sha256}`,
        },
      });
    await assertDriveImportSourceCurrent(fetch, 'scoped-source-grant', proof, reading);

    const sourceCalls = fetch.mock.calls.filter(([endpoint]) => new URL(String(endpoint)).pathname.endsWith('/picked-file'));
    expect(sourceCalls).toHaveLength(7);
    for (const [, request] of sourceCalls) {
      expect(request?.method ?? 'GET').toBe('GET');
      expect(new Headers(request?.headers).get('Authorization')).toBe('Bearer scoped-source-grant');
    }
    const binaryWrites = fetch.mock.calls.filter(([, request]) => request?.method === 'PUT' && request.body);
    expect(binaryWrites).toHaveLength(1);
    expect(binaryWrites[0][1]?.body).toEqual(Buffer.from(sourceBytes));
  });
});
