// @vitest-environment node

import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { getDriveUploadAvailability, importDriveFile, uploadDriveFile } from './drive-upload';

const base = '/files/drive-uploads';
const chunkBytes = 4 * 1024 * 1024;
const signal = () => new AbortController().signal;

function fixture() {
  const stored = new Map<string, string>();
  const commands = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); },
    removeItem: (key: string) => { stored.delete(key); },
  };
  const begin = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
  return { begin, commands, stored };
}

function progress(commandId: string, status: string, nextByte: number, fileId: string | null = null) {
  return Response.json({ commandId, status, nextByte, fileId });
}

describe('managed Drive browser uploads', () => {
  it('keeps the same command after a lost reservation and resumes at verified chunk offset', async () => {
    const { begin, commands } = fixture();
    const bytes = new Uint8Array(chunkBytes + 1).fill(5);
    const file = new File([bytes], 'original.png', { type: 'image/png' });
    const checksum = createHash('sha256').update(bytes).digest('hex');
    let commandId = '';
    begin
      .mockRejectedValueOnce(new Error('lost reservation response'))
      .mockImplementationOnce(async (path, init) => {
        expect(path).toBe(base);
        const command = JSON.parse(String(init?.body));
        commandId = command.commandId;
        expect(command).toEqual({ commandId, name: file.name, mime: file.type, size: file.size, sha256: checksum });
        expect(JSON.parse(String(begin.mock.calls[0][1]?.body)).commandId).toBe(commandId);
        return progress(commandId, 'UPLOADING', 0);
      })
      .mockRejectedValueOnce(new Error('lost chunk response'))
      .mockImplementationOnce(async (path) => {
        expect(path).toBe(`${base}/${commandId}/reconcile`);
        return progress(commandId, 'UPLOADING', chunkBytes);
      })
      .mockImplementationOnce(async (path, init) => {
        expect(path).toBe(`${base}/${commandId}/chunk?offset=${chunkBytes}`);
        expect(init?.headers).toEqual({ 'Content-Type': 'application/octet-stream' });
        expect((init?.body as Blob).size).toBe(1);
        return progress(commandId, 'READY_VERIFIED', file.size, 'private-db-file');
      });
    await expect(uploadDriveFile(begin, file, 'org:actor', commands, signal())).resolves.toBe('private-db-file');
    expect((begin.mock.calls[2][1]?.body as Blob).size).toBe(chunkBytes);
    expect(begin).toHaveBeenCalledTimes(5);
  });

  it('keeps the uncertain command across selections and never resends while it is on hold', async () => {
    const { begin, commands } = fixture();
    const file = new File([new Uint8Array(2)], 'original.png', { type: 'image/png' });
    let commandId = '';
    begin.mockImplementation(async (url, init) => {
      if (url === base) {
        const received = JSON.parse(String(init?.body)).commandId;
        if (!commandId) commandId = received;
        expect(received).toBe(commandId);
      }
      return progress(commandId, 'UNKNOWN', 0);
    });
    for (let i = 0; i < 2; i++) {
      await expect(uploadDriveFile(begin, file, 'org:actor', commands, signal())).rejects.toMatchObject({ kind: 'pending' });
    }
    expect(begin.mock.calls.map(([url]) => url)).toEqual([base, `${base}/${commandId}/reconcile`, base, `${base}/${commandId}/reconcile`]);
  });

  it('discards a safely failed intent and requires a separate file selection for a new one', async () => {
    const { begin, commands, stored } = fixture();
    const file = new File([new Uint8Array(2)], 'original.png', { type: 'image/png' });
    begin.mockImplementation(async (_, init) => progress(JSON.parse(String(init?.body)).commandId, 'FAILED_SAFE', 0));
    await expect(uploadDriveFile(begin, file, 'org:actor', commands, signal())).rejects.toMatchObject({ kind: 'rejected' });
    expect(begin).toHaveBeenCalledTimes(1);
    expect(stored.size).toBe(0);
  });

  it('does not interpret a failed or malformed availability check as disabled', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ error: 'unavailable' }))
      .mockResolvedValueOnce(Response.json({ enabled: false, ready: false }));
    await expect(getDriveUploadAvailability(fetch)).rejects.toMatchObject({ kind: 'rejected' });
    await expect(getDriveUploadAvailability(fetch)).rejects.toMatchObject({ kind: 'rejected' });
    await expect(getDriveUploadAvailability(fetch)).resolves.toEqual({ enabled: false, ready: false });
  });

  it('reuses the Drive link import command after a lost response and retains no source link in session storage', async () => {
    const { begin, commands, stored } = fixture();
    const link = 'https://drive.google.com/file/d/source/view?resourcekey=private-key';
    let commandId = '';
    begin.mockImplementationOnce(async (url, init) => {
      expect(url).toBe(`${base}/imports`);
      const payload = JSON.parse(String(init?.body));
      commandId = payload.commandId;
      expect(payload).toEqual({ commandId, link, name: 'Copy.mp4' });
      return progress(commandId, 'UPLOADING', 0);
    }).mockRejectedValueOnce(new Error('lost advance response')).mockImplementationOnce(async (url) => {
      expect(url).toBe(`${base}/imports/${commandId}/advance`);
      return Response.json({ commandId, status: 'READY_VERIFIED', nextByte: 64, fileId: 'private-file', mime: 'video/mp4' });
    });
    await expect(importDriveFile(begin, link, 'Copy.mp4', 'org:actor', commands, signal())).resolves.toEqual({
      fileId: 'private-file', mime: 'video/mp4',
    });
    expect(begin.mock.calls[1][0]).toBe(begin.mock.calls[2][0]);
    expect(JSON.stringify([...stored])).not.toContain('private-key');
  });
});
