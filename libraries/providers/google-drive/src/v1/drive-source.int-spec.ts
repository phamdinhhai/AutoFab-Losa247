// Google v3 protocol fixtures derived from the public API reference. Unverified with live credentials.
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { DriveSource, parseDriveFileLink } from './drive-source';

const source = { fileId: 'file_123', resourceKey: 'key-678' };
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const checksum = createHash('sha256').update(png).digest('hex');
const allowed = new Set(['image/png']);
const signal = AbortSignal.timeout(5000);

const metadata = (overrides: Record<string, unknown> = {}) => Response.json({
  id: source.fileId, mimeType: 'image/png', size: String(png.length), version: '1',
  trashed: false, capabilities: { canDownload: true }, ...overrides,
});

describe('Drive source verification', () => {
  it('keeps a readable root distinct from a writable managed root', async () => {
    const folder = { id: source.fileId, driveId: 'shared_drive', name: 'Losa247',
      mimeType: 'application/vnd.google-apps.folder', trashed: false };
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ ...folder, capabilities: { canAddChildren: false } }))
      .mockResolvedValueOnce(Response.json({ ...folder, capabilities: { canAddChildren: true } }))
      .mockResolvedValueOnce(Response.json({ ...folder, trashed: true }));
    const drive = new DriveSource(fetch, 'test-token');
    await expect(drive.inspectRoot(source, signal)).resolves.toMatchObject({ canAddChildren: false });
    await expect(drive.inspectRoot(source, signal)).resolves.toMatchObject({
      fileId: source.fileId, driveId: 'shared_drive', canAddChildren: true,
    });
    await expect(drive.inspectRoot(source, signal)).rejects.toMatchObject({ code: 'INVALID_SOURCE' });
  });

  it('extracts only supported Drive links without granting access to them', () => {
    expect(parseDriveFileLink('https://drive.google.com/file/d/file_123/view?resourcekey=key-678')).toEqual(source);
    expect(parseDriveFileLink('https://drive.google.com/open?id=file_123')).toEqual({ fileId: source.fileId });
    for (const url of [
      'https://drive.google.com.example/file/d/file_123/view',
      'https://user@drive.google.com/file/d/file_123/view',
      'http://drive.google.com/file/d/file_123/view',
      'https://drive.google.com/drive/folders/file_123',
      'https://drive.google.com/open?id=first&id=second',
      'https://drive.google.com/file/d/file_123/view?resourcekey=%0Ainjected',
    ]) expect(parseDriveFileLink(url)).toBeNull();
  });

  it('reads actual bytes through the fixed Drive endpoint and returns a SHA-256 receipt', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(new Uint8Array(png)))
      .mockResolvedValueOnce(metadata());
    await expect(new DriveSource(fetch, 'test-token').verify(source, 64, allowed, signal))
      .resolves.toEqual({ size: png.length, mime: 'image/png', version: '1', checksum });
    expect(fetch).toHaveBeenCalledTimes(3);
    const [download, options] = fetch.mock.calls[1];
    expect(download.href).toBe('https://www.googleapis.com/drive/v3/files/file_123?supportsAllDrives=true&alt=media');
    expect(options.headers.get('X-Goog-Drive-Resource-Keys')).toBe('file_123/key-678');
    expect(options.redirect).toBe('error');
  });

  it.each([
    { trashed: true },
    { mimeType: 'application/vnd.google-apps.document' },
    { capabilities: { canDownload: false } },
    { size: '9007199254740993' },
  ])('rejects unusable metadata before reading bytes (%j)', async (overrides) => {
    const fetch = vi.fn().mockResolvedValueOnce(metadata(overrides));
    await expect(new DriveSource(fetch, 'test-token').verify(source, 64, allowed, signal))
      .rejects.toMatchObject({ code: 'NOT_DOWNLOADABLE' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    { version: '2' }, { sha256Checksum: 'a'.repeat(64) },
  ])('fails when metadata no longer matches verified bytes (%j)', async (overrides) => {
    const fetch = vi.fn().mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(new Uint8Array(png))).mockResolvedValueOnce(metadata(overrides));
    await expect(new DriveSource(fetch, 'test-token').verify(source, 64, allowed, signal))
      .rejects.toMatchObject({ code: 'SOURCE_CHANGED' });
  });

  it('bounds the download to the metadata size and treats revoked access as unavailable', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(new Uint8Array(png.length + 1)));
    const drive = new DriveSource(fetch, 'test-token');
    await expect(drive.verify(source, 64, allowed, signal)).rejects.toMatchObject({ code: 'SOURCE_CHANGED' });
    fetch.mockResolvedValueOnce(new Response('internal upstream detail', { status: 404 }));
    await expect(drive.verify(source, 64, allowed, signal)).rejects.toMatchObject({ code: 'UNAVAILABLE', status: 404 });
  });
});
