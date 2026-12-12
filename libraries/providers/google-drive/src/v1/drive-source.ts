import { createHash } from 'node:crypto';
import type { SafeFetchPort } from '@postmill-ai/provider-kernel';

const identifier = /^[A-Za-z0-9_-]{1,256}$/;
const driveApi = 'https://www.googleapis.com/drive/v3/files';

export interface DriveSourceId {
  fileId: string;
  resourceKey?: string;
}

export function parseDriveFileLink(input: string): DriveSourceId | null {
  if (input.length > 2048) return null;
  const url = URL.parse(input);
  if (url?.origin !== 'https://drive.google.com' || url.username || url.password) return null;
  const ids = url.searchParams.getAll('id');
  const keys = url.searchParams.getAll('resourcekey');
  const pathId = /^\/file\/d\/([A-Za-z0-9_-]+)(?:\/(?:view|preview))?\/?$/.exec(url.pathname)?.[1];
  const fileId = url.pathname === '/open' && ids.length === 1 ? ids[0] : ids.length === 0 ? pathId : undefined;
  const resourceKey = keys[0];
  if (!fileId || !identifier.test(fileId) || keys.length > 1 ||
      (resourceKey !== undefined && !identifier.test(resourceKey))) return null;
  return resourceKey ? { fileId, resourceKey } : { fileId };
}

export class DriveSourceError extends Error {
  constructor(readonly code: 'INVALID_SOURCE' | 'UNAVAILABLE' | 'NOT_DOWNLOADABLE' | 'SOURCE_CHANGED',
              readonly status?: number) {
    super(code);
  }
}

/** Read-only Drive operations for an access token already scoped to the requesting organization. */
export class DriveSource {
  constructor(private readonly fetch: SafeFetchPort, private readonly accessToken: string) {}

  async account(signal: AbortSignal) {
    const url = new URL('https://www.googleapis.com/drive/v3/about');
    url.searchParams.set('fields', 'user(permissionId,emailAddress)');
    const response = await this.fetch(url, {
      headers: { Authorization: `Bearer ${this.accessToken}` }, redirect: 'error', signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new DriveSourceError('UNAVAILABLE', response.status);
    }
    const info = await response.json().catch(() => null);
    if (typeof info?.user?.permissionId !== 'string' || !info.user.permissionId ||
        typeof info.user.emailAddress !== 'string' || !info.user.emailAddress) {
      throw new DriveSourceError('UNAVAILABLE');
    }
    return { id: info.user.permissionId as string, email: info.user.emailAddress as string };
  }

  /** The caller must durably reserve the generated ID before creating the folder. */
  async createRoot(fileId: string, signal: AbortSignal) {
    if (!identifier.test(fileId)) throw new DriveSourceError('INVALID_SOURCE');
    const response = await this.fetch(driveApi + '?supportsAllDrives=true&fields=id', {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: fileId, name: 'Losa247 Marketing', mimeType: 'application/vnd.google-apps.folder' }),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      // A previous create may have succeeded with the reserved ID.
      if (response.status === 409) return this.inspectRoot({ fileId }, signal);
      throw new DriveSourceError('UNAVAILABLE', response.status);
    }
    const result = await response.json().catch(() => null);
    if (result?.id !== fileId) throw new DriveSourceError('UNAVAILABLE');
    return this.inspectRoot({ fileId }, signal);
  }

  async #get(source: DriveSourceId, query: Record<string, string>, signal: AbortSignal) {
    const { fileId, resourceKey } = source;
    if (!identifier.test(fileId) || (resourceKey !== undefined && !identifier.test(resourceKey))) {
      throw new DriveSourceError('INVALID_SOURCE');
    }
    const url = new URL(`${driveApi}/${fileId}`);
    url.search = new URLSearchParams({ supportsAllDrives: 'true', ...query }).toString();
    const headers = new Headers({ Authorization: `Bearer ${this.accessToken}` });
    if (resourceKey) headers.set('X-Goog-Drive-Resource-Keys', `${fileId}/${resourceKey}`);
    const response = await this.fetch(url, { headers, redirect: 'error', signal });
    if (!response.ok) {
      await response.body?.cancel();
      throw new DriveSourceError('UNAVAILABLE', response.status);
    }
    return response;
  }

  async inspect(source: DriveSourceId, maxBytes: number, allowedMime: ReadonlySet<string>, signal: AbortSignal) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new DriveSourceError('INVALID_SOURCE');
    const response = await this.#get(source, {
      fields: 'id,mimeType,size,version,trashed,capabilities(canDownload),sha256Checksum',
    }, signal);
    const info = await response.json();
    const size = Number(info?.size);
    if (info?.id !== source.fileId || info.trashed !== false || info.capabilities?.canDownload !== true ||
        typeof info.mimeType !== 'string' || info.mimeType.startsWith('application/vnd.google-apps.') ||
        !allowedMime.has(info.mimeType) || typeof info.size !== 'string' || !/^\d+$/.test(info.size) ||
        !Number.isSafeInteger(size) || size <= 0 || size > maxBytes ||
        typeof info.version !== 'string' || !/^\d+$/.test(info.version)) {
      throw new DriveSourceError('NOT_DOWNLOADABLE');
    }
    return {
      size,
      mime: info.mimeType as string,
      version: info.version as string,
      checksum: typeof info.sha256Checksum === 'string' && /^[a-f\d]{64}$/.test(info.sha256Checksum)
        ? info.sha256Checksum : null,
    };
  }

  /** Check the proposed managed root without promoting it or modifying it. */
  async inspectRoot(source: DriveSourceId, signal: AbortSignal) {
    const response = await this.#get(source, {
      fields: 'id,driveId,name,mimeType,trashed,capabilities(canAddChildren)',
    }, signal);
    const info = await response.json().catch(() => null);
    if (info?.id !== source.fileId || info.mimeType !== 'application/vnd.google-apps.folder' ||
        info.trashed !== false || typeof info.name !== 'string' ||
        (info.driveId !== undefined && (typeof info.driveId !== 'string' || !identifier.test(info.driveId)))) {
      throw new DriveSourceError('INVALID_SOURCE');
    }
    return {
      fileId: source.fileId,
      name: info.name as string,
      driveId: (info.driveId ?? null) as string | null,
      canAddChildren: info.capabilities?.canAddChildren === true,
    };
  }

  /** Hash actual bytes without persisting or buffering the original. */
  async verify(source: DriveSourceId, maxBytes: number, allowedMime: ReadonlySet<string>, signal: AbortSignal) {
    const expected = await this.inspect(source, maxBytes, allowedMime, signal);
    const response = await this.#get(source, { alt: 'media' }, signal);
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw new DriveSourceError('UNAVAILABLE', response.status);
    }
    const hash = createHash('sha256');
    const reader = response.body.getReader();
    let size = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > expected.size) throw new DriveSourceError('SOURCE_CHANGED');
        hash.update(value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    const checksum = hash.digest('hex');
    if (size !== expected.size || (expected.checksum && expected.checksum !== checksum)) {
      throw new DriveSourceError('SOURCE_CHANGED');
    }
    // A matching version brackets this read. Consumers still must pin or reverify the bytes they deliver.
    const actual = await this.inspect(source, maxBytes, allowedMime, signal);
    if (actual.version !== expected.version || actual.size !== size || actual.mime !== expected.mime ||
        (actual.checksum && actual.checksum !== checksum)) {
      throw new DriveSourceError('SOURCE_CHANGED');
    }
    return { ...actual, checksum };
  }
}
