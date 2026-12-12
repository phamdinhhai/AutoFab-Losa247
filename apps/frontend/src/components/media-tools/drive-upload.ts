import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

const uploadPath = '/files/drive-uploads';
const chunkBytes = 4 * 1024 * 1024;
const chunkAlignment = 256 * 1024;
const maxFileSize = 2_147_483_647;

type UploadFetch = (path: string, init?: RequestInit) => Promise<Response>;
type CommandStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface UploadAvailability {
  enabled: boolean;
  ready: boolean;
}

interface UploadProgress {
  commandId: string;
  status: 'UPLOADING' | 'UNKNOWN' | 'READY_VERIFIED' | 'FAILED_SAFE';
  nextByte: number;
  fileId: string | null;
  mime?: string;
}

export class DriveUploadClientError extends Error {
  constructor(readonly kind: 'pending' | 'rejected' | 'source_access' | 'source_changed') {
    super(kind);
  }
}

export async function getDriveUploadAvailability(fetch: UploadFetch): Promise<UploadAvailability> {
  const response = await fetch(uploadPath + '/availability');
  if (!response.ok) throw new DriveUploadClientError('rejected');
  const result = await response.json();
  if (typeof result?.enabled !== 'boolean' || typeof result.ready !== 'boolean') {
    throw new DriveUploadClientError('rejected');
  }
  return { enabled: result.enabled, ready: result.ready };
}

async function hashFile(file: File, signal: AbortSignal) {
  const hash = sha256.create();
  for (let offset = 0; offset < file.size; offset += chunkBytes) {
    signal.throwIfAborted();
    hash.update(new Uint8Array(await file.slice(offset, offset + chunkBytes).arrayBuffer()));
  }
  signal.throwIfAborted();
  return bytesToHex(hash.digest());
}

export function driveUploadCommandStore() {
  const memory = new Map<string, string>();
  function session<T>(fn: (storage: Storage) => T) {
    try { return fn(window.sessionStorage); } catch { return undefined; }
  }
  return {
    getItem(key) {
      return memory.get(key) ?? session((storage) => storage.getItem(key)) ?? null;
    },
    setItem(key, value) {
      memory.set(key, value);
      session((storage) => storage.setItem(key, value));
    },
    removeItem(key) {
      memory.delete(key);
      session((storage) => storage.removeItem(key));
    },
  } satisfies CommandStore;
}

async function requestProgress(
  fetch: UploadFetch, url: string, request: RequestInit, commandId: string, fileSize?: number,
): Promise<UploadProgress | null> {
  let response: Response;
  try {
    response = await fetch(url, request);
  } catch {
    request.signal?.throwIfAborted();
    return null;
  }
  // A dropped or unparseable response and transient provider claims leave an uncertain outcome.
  if (response.status === 429) throw new DriveUploadClientError('pending');
  if (response.status >= 500 || response.status === 408) return null;
  if (response.status === 409) {
    const body = await response.json().catch(() => null);
    if (body?.code === 'DRIVE_IMPORT_REFERENCE_ONLY') throw new DriveUploadClientError('source_access');
    if (body?.code === 'DRIVE_IMPORT_SOURCE_CHANGED') throw new DriveUploadClientError('source_changed');
    return null;
  }
  if (!response.ok) throw new DriveUploadClientError('rejected');
  const progress = await response.json().catch(() => null) as UploadProgress | null;
  if (!progress ||
      progress.commandId !== commandId ||
      !['UPLOADING', 'UNKNOWN', 'READY_VERIFIED', 'FAILED_SAFE'].includes(progress.status) ||
      !Number.isSafeInteger(progress.nextByte) || progress.nextByte < 0 || progress.nextByte > (fileSize ?? maxFileSize) ||
      (progress.status === 'READY_VERIFIED' && (typeof progress.fileId !== 'string' || !progress.fileId ||
        (fileSize !== undefined && progress.nextByte !== fileSize))) ||
      (progress.status === 'UPLOADING' && (progress.nextByte >= (fileSize ?? maxFileSize) || progress.nextByte % chunkAlignment !== 0))) {
    return null;
  }
  return progress;
}

export async function importDriveFile(
  fetch: UploadFetch, link: string, name: string, scope: string, commands: CommandStore, signal: AbortSignal,
): Promise<{ fileId: string; mime: string }> {
  // Persist only the command and a fingerprint of its inputs, never the link or resource key.
  const key = 'postmill:drive-import:' + bytesToHex(sha256(JSON.stringify([scope, link, name])));
  const commandId = commands.getItem(key) ?? crypto.randomUUID();
  commands.setItem(key, commandId);
  const path = uploadPath + '/imports';
  const begin = () => requestProgress(fetch, path, {
    method: 'POST', body: JSON.stringify({ commandId, link, name }), signal,
  }, commandId);
  const advance = () => requestProgress(fetch, path + '/' + commandId + '/advance', { method: 'PUT', signal }, commandId);
  let progress = await begin() ?? await begin();
  // At most one reconciliation per interruption, with an overall bound per user action.
  let stalled = 0;
  for (let attempt = 0; progress && attempt <= Math.ceil(maxFileSize / chunkBytes) + 2; attempt++) {
    signal.throwIfAborted();
    if (progress.status === 'READY_VERIFIED' && progress.fileId && /^(image|video)\//.test(progress.mime ?? '')) {
      return { fileId: progress.fileId, mime: progress.mime! };
    }
    if (progress.status === 'FAILED_SAFE') {
      commands.removeItem(key);
      throw new DriveUploadClientError('rejected');
    }
    const next = await advance() ?? await advance();
    if (!next) break;
    stalled = next.status === 'UNKNOWN' || next.nextByte <= progress.nextByte ? stalled + 1 : 0;
    if (stalled > 1 && next.status !== 'READY_VERIFIED' && next.status !== 'FAILED_SAFE') break;
    progress = next;
  }
  throw new DriveUploadClientError('pending');
}

export async function uploadDriveFile(
  fetch: UploadFetch,
  file: File,
  scope: string,
  commands: CommandStore,
  signal: AbortSignal,
): Promise<string> {
  const mime = file.type.toLowerCase();
  if (!/^(image|video)\/[a-z0-9.+-]{1,60}$/.test(mime) || file.size <= 0 || file.size > maxFileSize) {
    throw new DriveUploadClientError('rejected');
  }
  const name = file.name.trim().normalize('NFC');
  const checksum = await hashFile(file, signal);
  const key = 'postmill:drive-upload:' + bytesToHex(sha256(JSON.stringify([scope, name, mime, file.size, checksum])));
  const prior = commands.getItem(key);
  const commandId = prior && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(prior)
    ? prior : crypto.randomUUID();
  commands.setItem(key, commandId);
  const commandPath = uploadPath + '/' + commandId;
  const beginRequest = {
    method: 'POST',
    body: JSON.stringify({ commandId, name, mime, size: file.size, sha256: checksum }),
    signal,
  };
  const begin = () => requestProgress(fetch, uploadPath, beginRequest, commandId, file.size);
  const reconcile = () => requestProgress(fetch, commandPath + '/reconcile', { method: 'PUT', signal }, commandId, file.size);

  let progress = await begin() ?? await begin();
  if (progress?.status === 'UNKNOWN') progress = await reconcile();

  while (progress?.status === 'UPLOADING') {
    signal.throwIfAborted();
    const offset = progress.nextByte;
    const end = Math.min(file.size, offset + chunkBytes);
    progress = await requestProgress(fetch, commandPath + '/chunk?offset=' + offset, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file.slice(offset, end, 'application/octet-stream'),
      signal,
    }, commandId, file.size);
    if (!progress || progress.status === 'UNKNOWN') progress = await reconcile();
    if (progress?.status === 'UPLOADING' && (progress.nextByte <= offset || progress.nextByte > end)) {
      throw new DriveUploadClientError('pending');
    }
  }

  if (progress?.status === 'READY_VERIFIED' && progress.fileId) return progress.fileId;
  if (progress?.status === 'FAILED_SAFE') {
    commands.removeItem(key);
    throw new DriveUploadClientError('rejected');
  }
  throw new DriveUploadClientError('pending');
}
