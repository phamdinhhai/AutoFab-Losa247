import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { SafeFetchPort } from '@postmill-ai/provider-kernel';
import { parseUrl } from './parse-url';

const identifier = /^[A-Za-z0-9_-]{1,256}(?![\s\S])/;
const driveApi = 'https://www.googleapis.com/drive/v3/files';
const probeMime = 'text/plain';
const probeContent = 'Losa247 Drive storage verification\n';
const probeChecksum = createHash('sha256').update(probeContent).digest('hex');
const probeProperties = { losa247Purpose: 'storage-probe' };
const probeMimeTypes = new Set([probeMime]);

export const MANAGED_DRIVE_FOLDERS = [
  { key: 'brandKnowledge', name: '01_Brand_Knowledge' },
  { key: 'research', name: '02_Research' },
  { key: 'assets', name: '03_Assets' },
  { key: 'campaigns', name: '04_Campaigns' },
  { key: 'exports', name: '05_Exports' },
  { key: 'systemReceipts', name: '99_System_Receipts' },
] as const;

export type ManagedDriveFolderKey = (typeof MANAGED_DRIVE_FOLDERS)[number]['key'];

export interface DriveStorageQuota {
  limitBytes: string | null;
  usageBytes: string | null;
  usageInDriveBytes: string | null;
  usageInDriveTrashBytes: string | null;
}
const importChunkMax = 4 * 1024 * 1024;
const driveChunkUnit = 256 * 1024;

export interface DriveSourceId {
  fileId: string;
  resourceKey?: string;
}

/** Persist resource keys only in a protected import intent. They are not display metadata. */
export interface DriveImportSourceProof {
  source: DriveSourceId;
  version: string;
  mime: string;
  size: number;
  sha256: string;
}

export function parseDriveFileLink(input: string): DriveSourceId | null {
  if (input.length > 2048) return null;
  const url = parseUrl(input);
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
  constructor(readonly code: 'INVALID_SOURCE' | 'UNAVAILABLE' | 'NOT_DOWNLOADABLE' | 'SOURCE_CHANGED' | 'SIZE_LIMIT',
              readonly status?: number) {
    super(code);
  }
}

/** Drive operations for an access token already scoped to the requesting organization. */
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

  async readQuota(signal: AbortSignal): Promise<DriveStorageQuota | null> {
    const url = new URL('https://www.googleapis.com/drive/v3/about');
    url.searchParams.set('fields', 'storageQuota(limit,usage,usageInDrive,usageInDriveTrash)');
    const response = await this.fetch(url, {
      headers: { Authorization: `Bearer ${this.accessToken}` }, redirect: 'error', signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const info = await response.json().catch(() => null);
    const q = info?.storageQuota;
    if (!q || typeof q !== 'object') return null;
    const numeric = (value: unknown) => typeof value === 'string' && /^\d+$/.test(value) ? value : null;
    return {
      limitBytes: numeric(q.limit),
      usageBytes: numeric(q.usage),
      usageInDriveBytes: numeric(q.usageInDrive),
      usageInDriveTrashBytes: numeric(q.usageInDriveTrash),
    };
  }

  async ensureManagedFolder(
    fileId: string,
    name: string,
    rootId: string,
    folderKey: ManagedDriveFolderKey,
    signal: AbortSignal,
  ) {
    if (!identifier.test(rootId) || rootId === fileId) throw new DriveSourceError('INVALID_SOURCE');
    const inspect = async () => {
      const response = await this.#get({ fileId }, {
        fields: 'id,name,mimeType,parents,appProperties,trashed,capabilities(canAddChildren)',
      }, signal);
      const info = await response.json().catch(() => null);
      if (info?.id !== fileId || info.mimeType !== 'application/vnd.google-apps.folder' || info.trashed !== false ||
          info.appProperties?.losa247Purpose !== 'managed-folder' ||
          info.appProperties?.losa247FolderKey !== folderKey ||
          !Array.isArray(info.parents) || info.parents.length !== 1 || info.parents[0] !== rootId ||
          info.capabilities?.canAddChildren !== true) {
        throw new DriveSourceError('INVALID_SOURCE');
      }
      return { id: info.id as string, name: (typeof info.name === 'string' ? info.name : name) };
    };
    try {
      return await inspect();
    } catch (error) {
      if (!(error instanceof DriveSourceError) || error.status !== 404) throw error;
    }
    await this.#createFolder(fileId, name, signal, {
      parents: [rootId],
      appProperties: { losa247Purpose: 'managed-folder', losa247FolderKey: folderKey },
    });
    return inspect();
  }

  /** The caller must durably reserve the generated ID before creating the folder. */
  async createRoot(fileId: string, signal: AbortSignal) {
    await this.#createFolder(fileId, 'Losa247 Marketing', signal);
    return this.inspectRoot({ fileId }, signal);
  }

  async ensureProbeFolder(fileId: string, rootId: string, signal: AbortSignal) {
    if (!identifier.test(rootId) || rootId === fileId) throw new DriveSourceError('INVALID_SOURCE');
    const inspect = async () => {
      const response = await this.#get({ fileId }, { fields: 'id,mimeType,parents,appProperties,trashed,capabilities(canAddChildren)' }, signal);
      const info = await response.json().catch(() => null);
      if (info?.id !== fileId || info.mimeType !== 'application/vnd.google-apps.folder' || info.trashed !== false ||
          info.appProperties?.losa247Purpose !== 'storage-probe-folder' ||
          !Array.isArray(info.parents) || info.parents.length !== 1 || info.parents[0] !== rootId ||
          info.capabilities?.canAddChildren !== true) {
        throw new DriveSourceError('INVALID_SOURCE');
      }
    };
    try {
      await inspect();
      return;
    } catch (error) {
      if (!(error instanceof DriveSourceError) || error.status !== 404) throw error;
    }
    await this.#createFolder(fileId, '.losa247-storage-checks', signal, {
      parents: [rootId], appProperties: { losa247Purpose: 'storage-probe-folder' },
    });
    await inspect();
  }

  async #createFolder(fileId: string, name: string, signal: AbortSignal, extra?: {
    parents: string[]; appProperties: Record<string, string>;
  }) {
    if (!identifier.test(fileId)) throw new DriveSourceError('INVALID_SOURCE');
    const response = await this.fetch(driveApi + '?supportsAllDrives=true&fields=id', {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: fileId, name, mimeType: 'application/vnd.google-apps.folder', ...extra }),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      // A previous create may have succeeded with the reserved ID.
      if (response.status === 409) return;
      throw new DriveSourceError('UNAVAILABLE', response.status);
    }
    const result = await response.json().catch(() => null);
    if (result?.id !== fileId) throw new DriveSourceError('UNAVAILABLE');
  }

  /** The caller must persist the generated probe ID before creating this temporary file. */
  async ensureProbe(fileId: string, rootId: string, signal: AbortSignal) {
    try {
      await this.#probeMetadata(fileId, rootId, signal);
      return;
    } catch (error) {
      if (!(error instanceof DriveSourceError) || error.status !== 404) throw error;
    }

    const boundary = 'losa247_' + randomUUID();
    const metadata = { id: fileId, parents: [rootId], name: '.losa247-storage-check.txt', mimeType: probeMime,
      appProperties: probeProperties };
    const url = new URL('https://www.googleapis.com/upload/drive/v3/files');
    url.search = new URLSearchParams({ uploadType: 'multipart', supportsAllDrives: 'true', fields: 'id' }).toString();
    const response = await this.fetch(url, {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: [
        `--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(metadata),
        `--${boundary}`, `Content-Type: ${probeMime}`, '', probeContent,
        `--${boundary}--`, '',
      ].join('\r\n'),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status !== 409) throw new DriveSourceError('UNAVAILABLE', response.status);
    } else {
      const result = await response.json().catch(() => null);
      if (result?.id !== fileId) throw new DriveSourceError('UNAVAILABLE');
    }
    await this.#probeMetadata(fileId, rootId, signal);
  }

  async verifyProbe(fileId: string, signal: AbortSignal) {
    // Google Drive asynchronously bumps file.version (1 -> 2 -> 3) right after
    // multipart upload as background indexing completes; retry read-only verify
    // briefly when version changes mid-read, while still requiring an exact
    // bracketed version match and exact probe checksum.
    for (let attempt = 0; attempt < 3; attempt++) {
      let verified: Awaited<ReturnType<DriveSource['verify']>>;
      try {
        verified = await this.verify({ fileId }, Buffer.byteLength(probeContent), probeMimeTypes, signal);
      } catch (error) {
        if (error instanceof DriveSourceError && error.code === 'SOURCE_CHANGED' && attempt < 2) {
          await new Promise<void>((resolve, reject) => {
            if (signal.aborted) {
              reject(signal.reason);
              return;
            }
            const timer = setTimeout(() => {
              signal.removeEventListener('abort', onAbort);
              resolve();
            }, 400 * (attempt + 1));
            const onAbort = () => {
              clearTimeout(timer);
              reject(signal.reason);
            };
            signal.addEventListener('abort', onAbort, { once: true });
          });
          continue;
        }
        throw error;
      }
      if (verified.checksum !== probeChecksum) throw new DriveSourceError('SOURCE_CHANGED');
      return;
    }
  }

  async removeProbe(fileId: string, rootId: string, signal: AbortSignal) {
    const info = await this.#probeMetadata(fileId, rootId, signal);
    if (info.capabilities?.canDelete !== true) throw new DriveSourceError('UNAVAILABLE', 403);

    const url = new URL(`${driveApi}/${fileId}?supportsAllDrives=true`);
    const response = await this.fetch(url, {
      method: 'DELETE', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    await response.body?.cancel().catch(() => undefined);
    if (!response.ok) throw new DriveSourceError('UNAVAILABLE', response.status);
  }

  async #probeMetadata(fileId: string, rootId: string, signal: AbortSignal) {
    if (!identifier.test(rootId) || rootId === fileId) throw new DriveSourceError('INVALID_SOURCE');
    const response = await this.#get({ fileId }, {
      fields: 'id,mimeType,parents,appProperties,trashed,capabilities(canDelete)',
    }, signal);
    const info = await response.json().catch(() => null);
    if (info?.id !== fileId || info.mimeType !== probeMime || info.trashed !== false ||
        info.appProperties?.losa247Purpose !== probeProperties.losa247Purpose ||
        !Array.isArray(info.parents) || info.parents.length !== 1 || info.parents[0] !== rootId) {
      throw new DriveSourceError('INVALID_SOURCE');
    }
    return info;
  }

  async #get(source: DriveSourceId, query: Record<string, string>, signal: AbortSignal, range?: string) {
    const { fileId, resourceKey } = source;
    if (typeof fileId !== 'string' || !identifier.test(fileId) ||
        (resourceKey !== undefined && (typeof resourceKey !== 'string' || !identifier.test(resourceKey)))) {
      throw new DriveSourceError('INVALID_SOURCE');
    }
    const url = new URL(`${driveApi}/${fileId}`);
    url.search = new URLSearchParams({ supportsAllDrives: 'true', ...query }).toString();
    const headers = new Headers({ Authorization: `Bearer ${this.accessToken}` });
    if (resourceKey) headers.set('X-Goog-Drive-Resource-Keys', `${fileId}/${resourceKey}`);
    if (range) {
      headers.set('Range', range);
      headers.set('Accept-Encoding', 'identity');
    }
    let response: Response;
    try {
      response = await this.fetch(url, { headers, redirect: 'error', signal });
    } catch {
      // Raw transport errors can include provider request identifiers.
      throw new DriveSourceError('UNAVAILABLE');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new DriveSourceError('UNAVAILABLE', response.status);
    }
    return response;
  }

  async inspect(source: DriveSourceId, maxBytes: number, allowedMime: ReadonlySet<string>, signal: AbortSignal,
    requireCopy = false) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new DriveSourceError('INVALID_SOURCE');
    const capabilities = requireCopy ? 'canDownload,canCopy' : 'canDownload';
    const response = await this.#get(source, {
      fields: `id,mimeType,size,version,trashed,capabilities(${capabilities}),sha256Checksum`,
    }, signal);
    const info = await response.json().catch(() => null);
    if (!info) throw new DriveSourceError('UNAVAILABLE', response.status);
    const size = Number(info.size);
    if (info.id !== source.fileId || info.trashed !== false || info.capabilities?.canDownload !== true ||
        (requireCopy && info.capabilities.canCopy !== true) ||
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

  /** Revalidate source permission and fingerprint metadata. No bytes are considered proven by this alone. */
  async assertImportSourceCurrent(expected: DriveImportSourceProof, signal: AbortSignal) {
    if (!/^[a-f0-9]{64}$/.test(expected.sha256)) throw new DriveSourceError('INVALID_SOURCE');
    const actual = await this.inspect(expected.source, expected.size, new Set([expected.mime]), signal, true);
    if (actual.version !== expected.version || actual.size !== expected.size ||
        (actual.checksum !== null && actual.checksum !== expected.sha256)) {
      throw new DriveSourceError('SOURCE_CHANGED');
    }
  }

  /** Read a resumable source range without buffering more than a single managed-upload chunk. */
  async readImportChunk(expected: DriveImportSourceProof, offset: number, length: number, signal: AbortSignal) {
    const end = offset + length;
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length <= 0 ||
        length > importChunkMax || !Number.isSafeInteger(end) || end > expected.size ||
        (end < expected.size && length % driveChunkUnit !== 0)) {
      throw new DriveSourceError('INVALID_SOURCE');
    }

    await this.assertImportSourceCurrent(expected, signal);
    const range = `bytes=${offset}-${end - 1}`;
    const response = await this.#get(expected.source, { alt: 'media' }, signal, range);
    const contentRange = response.headers.get('content-range');
    const encoding = response.headers.get('content-encoding');
    const declaredSize = response.headers.get('content-length');
    const exactRange = response.status === 206 && contentRange === `bytes ${offset}-${end - 1}/${expected.size}`;
    const fullFile = response.status === 200 && offset === 0 && end === expected.size && contentRange === null;
    if ((!exactRange && !fullFile) || !response.body || (encoding !== null && encoding !== 'identity') ||
        (declaredSize !== null && declaredSize !== String(length))) {
      await response.body?.cancel().catch(() => undefined);
      throw new DriveSourceError('SOURCE_CHANGED', response.status);
    }

    const bytes = Buffer.alloc(length);
    const reader = response.body.getReader();
    let received = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        if (received + value.byteLength > length) throw new DriveSourceError('SOURCE_CHANGED');
        bytes.set(value, received);
        received += value.byteLength;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (received !== length) throw new DriveSourceError('SOURCE_CHANGED');
    await this.assertImportSourceCurrent(expected, signal);
    return bytes;
  }

  /** Check the proposed managed root without promoting it or modifying it. */
  async inspectRoot(source: DriveSourceId, signal: AbortSignal) {
    const response = await this.#get(source, {
      fields: 'id,driveId,name,mimeType,trashed,shared,ownedByMe,capabilities(canAddChildren)',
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
      privateMyDrive: info.driveId === undefined && info.shared === false,
      ownedByMe: info.ownedByMe === true,
    };
  }

  async readManagedOriginal(rootId: string, fileId: string, expected: {
    version: string; size: number; checksum: string;
  }, signal: AbortSignal) {
    const root = await this.inspectRoot({ fileId: rootId }, signal);
    if (!root.privateMyDrive || rootId === fileId) throw new DriveSourceError('INVALID_SOURCE');

    const inspect = () => this.#managedMetadata(rootId, fileId, expected, signal);
    await inspect();
    return this.#verifiedManagedStream(fileId, expected, inspect, signal);
  }

  async proveManagedOriginal(rootId: string, fileId: string, expected: {
    size: number; checksum: string; mime: string; marker: string;
  }, signal: AbortSignal) {
    let initial;
    try {
      initial = await this.#managedMetadata(rootId, fileId, expected, signal);
    } catch (error) {
      if (error instanceof DriveSourceError && error.status === 404) return null;
      throw error;
    }
    const inspect = () => this.#managedMetadata(rootId, fileId, { ...expected, version: initial.version }, signal);
    const stream = this.#verifiedManagedStream(fileId, expected, inspect, signal);
    for await (const _chunk of stream) {
      // The stream verifies size, hash and final provider identity before EOF.
    }
    return { version: initial.version, checksum: expected.checksum, size: expected.size };
  }

  async #managedMetadata(rootId: string, fileId: string, expected: {
    version?: string; size: number; checksum: string; mime?: string; marker?: string;
  }, signal: AbortSignal) {
    const response = await this.#get({ fileId }, {
      fields: 'id,parents,appProperties,shared,mimeType,trashed,size,version,sha256Checksum,capabilities(canDownload)',
    }, signal);
    const info = await response.json().catch(() => null);
    if (!info) throw new DriveSourceError('UNAVAILABLE');
    if (info.id !== fileId || info.trashed !== false || info.shared !== false ||
        info.appProperties?.losa247ManagedRoot !== rootId ||
        (expected.marker !== undefined && info.appProperties?.losa247UploadReceipt !== expected.marker) ||
        !Array.isArray(info.parents) || info.parents.length !== 1 || info.parents[0] !== rootId ||
        info.capabilities?.canDownload !== true || typeof info.mimeType !== 'string' ||
        info.mimeType.startsWith('application/vnd.google-apps.')) {
      throw new DriveSourceError('NOT_DOWNLOADABLE');
    }
    if (typeof info.version !== 'string' || !/^[1-9][0-9]{0,19}$/.test(info.version) ||
        (expected.version !== undefined && info.version !== expected.version) ||
        (expected.mime !== undefined && info.mimeType !== expected.mime) ||
        info.size !== String(expected.size) ||
        (info.sha256Checksum !== undefined && info.sha256Checksum !== expected.checksum)) {
      throw new DriveSourceError('SOURCE_CHANGED');
    }
    return { version: info.version as string };
  }

  #verifiedManagedStream(fileId: string, expected: { size: number; checksum: string },
    inspect: () => Promise<unknown>, signal: AbortSignal) {
    const open = () => this.#get({ fileId }, { alt: 'media' }, signal);
    async function* verifyStream() {
      const response = await open();
      if (response.status !== 200 || !response.body) {
        await response.body?.cancel();
        throw new DriveSourceError('UNAVAILABLE', response.status);
      }
      const reader = response.body.getReader();
      const hash = createHash('sha256');
      let size = 0;
      try {
        while (true) {
          signal.throwIfAborted();
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > expected.size) throw new DriveSourceError('SOURCE_CHANGED');
          hash.update(value);
          yield Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        }
        if (size !== expected.size || hash.digest('hex') !== expected.checksum) {
          throw new DriveSourceError('SOURCE_CHANGED');
        }
        // A consumer must complete this stream before treating the staged bytes as accepted.
        await inspect();
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
    }
    return Readable.from(verifyStream(), { objectMode: false });
  }

  /** Hash actual bytes without persisting or buffering the original. */
  async verify(source: DriveSourceId, maxBytes: number, allowedMime: ReadonlySet<string>, signal: AbortSignal,
    requireCopy = false, maxBytesForMime?: (mime: string) => number) {
    const expected = await this.inspect(source, maxBytes, allowedMime, signal, requireCopy);
    if (maxBytesForMime && expected.size > maxBytesForMime(expected.mime)) throw new DriveSourceError('SIZE_LIMIT');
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
    const actual = await this.inspect(source, maxBytes, allowedMime, signal, requireCopy);
    if (actual.version !== expected.version || actual.size !== size || actual.mime !== expected.mime ||
        (actual.checksum && actual.checksum !== checksum)) {
      throw new DriveSourceError('SOURCE_CHANGED');
    }
    return { ...actual, checksum };
  }
}
