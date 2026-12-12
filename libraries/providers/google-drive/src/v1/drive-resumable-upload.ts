import type { SafeFetchPort } from '@postmill-ai/provider-kernel';
import { parseUrl } from './parse-url';

const uploadEndpoint = 'https://www.googleapis.com/upload/drive/v3/files';
const idPattern = /^[A-Za-z0-9_-]{1,256}$/;
const chunkUnit = 256 * 1024;
export const DRIVE_MAX_CHUNK_BYTES = 8 * 1024 * 1024;

export interface DriveUploadIntent {
  fileId: string;
  parentId: string;
  name: string;
  mime: string;
  size: number;
  appProperties?: Record<string, string>;
}

type DriveUploadProgress =
  | { status: 'INCOMPLETE'; nextByte: number }
  | { status: 'UPLOADED'; fileId: string };

export class DriveUploadError extends Error {
  constructor(readonly code: 'INVALID_UPLOAD' | 'UNAVAILABLE' | 'RECONCILE',
              readonly status?: number) {
    super(code);
  }
}

function sessionUrl(value: string) {
  if (value.length > 4096) throw new DriveUploadError('INVALID_UPLOAD');
  const url = parseUrl(value);
  if (url?.href.length && url.href.length <= 4096 &&
      url.origin === 'https://www.googleapis.com' && url.pathname === '/upload/drive/v3/files' &&
      !url.username && !url.password && !url.hash && url.searchParams.getAll('upload_id').length === 1 &&
      url.searchParams.get('upload_id')) return url;
  throw new DriveUploadError('INVALID_UPLOAD');
}

function validateIdentity(fileId: string, size: number) {
  if (!idPattern.test(fileId) || !Number.isSafeInteger(size) || size <= 0) {
    throw new DriveUploadError('INVALID_UPLOAD');
  }
}

export function validateDriveChunk(fileId: string, total: number, offset: number, chunk: Uint8Array) {
  validateIdentity(fileId, total);
  const end = offset + chunk.byteLength;
  if (!Number.isSafeInteger(offset) || offset < 0 || end > total ||
      !chunk.byteLength || chunk.byteLength > DRIVE_MAX_CHUNK_BYTES ||
      (end < total && chunk.byteLength % chunkUnit !== 0)) throw new DriveUploadError('INVALID_UPLOAD');
  return end;
}

export class DriveResumableUpload {
  constructor(private readonly fetch: SafeFetchPort, private readonly accessToken: string) {}

  async reserveFileId(signal: AbortSignal) {
    const response = await this.#request(
      new URL('https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive&type=files'),
      { method: 'GET', redirect: 'error', signal }
    );
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new DriveUploadError('UNAVAILABLE', response.status);
    }
    const result = await response.json().catch(() => null);
    const id = result?.ids?.[0];
    if (typeof id !== 'string' || !idPattern.test(id)) throw new DriveUploadError('UNAVAILABLE');
    return id;
  }

  /** Persist the intent before starting a session. The session URL itself is a secret. */
  async start(intent: DriveUploadIntent, signal: AbortSignal) {
    validateIdentity(intent.fileId, intent.size);
    if (!idPattern.test(intent.parentId) || !intent.name ||
        !/^[\w.+-]+\/[\w.+-]+$/.test(intent.mime)) throw new DriveUploadError('INVALID_UPLOAD');
    const response = await this.#request(new URL(`${uploadEndpoint}?uploadType=resumable&supportsAllDrives=true&fields=id`), {
      method: 'POST', redirect: 'error', signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Upload-Content-Type': intent.mime,
        'X-Upload-Content-Length': String(intent.size),
      },
      body: JSON.stringify({
        id: intent.fileId, parents: [intent.parentId], name: intent.name, mimeType: intent.mime,
        appProperties: intent.appProperties,
      }),
    });
    const location = response.headers.get('location');
    await response.body?.cancel().catch(() => undefined);
    if (!response.ok || !location) throw new DriveUploadError('RECONCILE', response.status);
    try {
      return sessionUrl(location).href;
    } catch {
      // A provider-issued invalid location is a failed handshake, not a caller locator.
      throw new DriveUploadError('RECONCILE', response.status);
    }
  }

  async offset(session: string, fileId: string, total: number, signal: AbortSignal) {
    validateIdentity(fileId, total);
    return this.#put(session, fileId, total, `bytes */${total}`, null, signal);
  }

  async write(session: string, fileId: string, total: number, offset: number, chunk: Uint8Array, signal: AbortSignal) {
    const end = validateDriveChunk(fileId, total, offset, chunk);
    return this.#put(session, fileId, total, `bytes ${offset}-${end - 1}/${total}`, chunk, signal);
  }

  async #put(session: string, fileId: string, total: number, range: string, chunk: Uint8Array | null,
             signal: AbortSignal): Promise<DriveUploadProgress> {
    const response = await this.#request(sessionUrl(session), {
      method: 'PUT', redirect: 'manual', signal,
      headers: { 'Content-Range': range, 'Content-Length': String(chunk?.byteLength ?? 0) },
      body: chunk === null ? null : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength) as unknown as BodyInit,
    });
    if (response.status === 308 && !response.headers.has('location')) {
      const acknowledged = response.headers.get('range');
      await response.body?.cancel().catch(() => undefined);
      if (acknowledged === null) return { status: 'INCOMPLETE', nextByte: 0 };
      const match = /^bytes=0-(\d+)$/.exec(acknowledged);
      const nextByte = match ? Number(match[1]) + 1 : NaN;
      if (!Number.isSafeInteger(nextByte) || nextByte >= total) throw new DriveUploadError('RECONCILE');
      return { status: 'INCOMPLETE', nextByte };
    }
    if (response.status === 200 || response.status === 201) {
      const body = await response.json().catch(() => null);
      if (body?.id === fileId) return { status: 'UPLOADED', fileId };
    } else {
      await response.body?.cancel().catch(() => undefined);
    }
    throw new DriveUploadError('RECONCILE', response.status);
  }

  async #request(url: URL, init: RequestInit) {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.accessToken}`);
    try {
      return await this.fetch(url, { ...init, headers });
    } catch {
      // Do not include the session URL or silently repeat a request with uncertain outcome.
      throw new DriveUploadError('RECONCILE');
    }
  }
}
