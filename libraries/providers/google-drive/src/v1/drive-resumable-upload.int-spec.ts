import { describe, expect, it, vi } from 'vitest';
import { DriveResumableUpload, DRIVE_MAX_CHUNK_BYTES } from './drive-resumable-upload';

const session = 'https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture';
const page = 256 * 1024;
const fileId = 'stable_file_id';
const signal = AbortSignal.timeout(5000);
const intent = { fileId, parentId: 'folder', name: 'asset.png', mime: 'image/png', size: page + 1 };

describe('Drive resumable upload protocol (synthetic)', () => {
  it('reserves a stable ID, initializes under the supplied root and resumes at Google’s confirmed offset', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ ids: [fileId] }))
      .mockResolvedValueOnce(new Response(null, { headers: { Location: session } }))
      .mockRejectedValueOnce(new Error('lost chunk response'))
      .mockResolvedValueOnce(new Response(null, { status: 308, headers: { Range: `bytes=0-${page - 1}` } }))
      .mockResolvedValueOnce(Response.json({ id: fileId }, { status: 201 }));
    const upload = new DriveResumableUpload(fetch, 'token');
    expect(await upload.reserveFileId(signal)).toBe(fileId);
    expect(await upload.start(intent, signal)).toBe(session);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ id: fileId, parents: ['folder'] });
    await expect(upload.write(session, fileId, intent.size, 0, new Uint8Array(page), signal))
      .rejects.toMatchObject({ code: 'RECONCILE' });
    expect(fetch).toHaveBeenCalledTimes(3);
    const progress = await upload.offset(session, fileId, intent.size, signal);
    expect(progress).toEqual({ status: 'INCOMPLETE', nextByte: page });
    expect(fetch.mock.calls[3][1].headers.get('Content-Range')).toBe(`bytes */${intent.size}`);
    await expect(upload.write(session, fileId, intent.size, page, new Uint8Array(1), signal)).resolves
      .toEqual({ status: 'UPLOADED', fileId });
    expect(fetch.mock.calls[4][1].headers.get('Content-Range')).toBe(`bytes ${page}-${page}/${intent.size}`);
  });

  it('rejects credential redirects and mismatched completion IDs', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, {
      status: 308, headers: { Location: 'https://example.invalid/leak' },
    })).mockResolvedValueOnce(Response.json({ id: 'another_file' }));
    const upload = new DriveResumableUpload(fetch, 'token');
    await expect(upload.offset(session.replace('www.googleapis.com', 'drive.example'), fileId, 1, signal))
      .rejects.toMatchObject({ code: 'INVALID_UPLOAD' });
    expect(fetch).not.toHaveBeenCalled();
    await expect(upload.offset(session, fileId, 1, signal)).rejects.toMatchObject({ code: 'RECONCILE', status: 308 });
    expect(fetch.mock.calls[0][1].redirect).toBe('manual');
    await expect(upload.offset(session, fileId, 1, signal)).rejects.toMatchObject({ code: 'RECONCILE', status: 200 });
  });

  it('bounds chunks before attempting the request', async () => {
    const fetch = vi.fn();
    const upload = new DriveResumableUpload(fetch, 'token');
    await expect(upload.write(session, fileId, DRIVE_MAX_CHUNK_BYTES + 1, 0,
      new Uint8Array(DRIVE_MAX_CHUNK_BYTES + 1), signal)).rejects.toMatchObject({ code: 'INVALID_UPLOAD' });
    await expect(upload.write(session, fileId, page + 1, 0, new Uint8Array(1), signal))
      .rejects.toMatchObject({ code: 'INVALID_UPLOAD' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
