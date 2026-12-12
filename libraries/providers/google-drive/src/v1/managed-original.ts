import type {
  ManagedOriginalUploadResult,
  ManagedOriginalWriteCapability,
  ManagedOriginalWriteIntent,
  ManagedOriginalStartResult,
  ProviderRuntimeContext,
} from '@postmill-ai/provider-kernel';
import { DriveResumableUpload, DriveUploadError, validateDriveChunk } from './drive-resumable-upload';
import { DriveSource, DriveSourceError } from './drive-source';
import { formatDriveOriginalLocator } from './original-locator';

const idPattern = /^[A-Za-z0-9_-]{1,256}(?![\s\S])/;
const digestPattern = /^[a-f0-9]{64}(?![\s\S])/;

type Unresolved = Extract<ManagedOriginalUploadResult, { status: 'UNRESOLVED' }>;

function accessDenied(error: DriveSourceError | DriveUploadError) {
  return error.status === 401 || error.status === 403;
}

function unresolved(error: unknown): Unresolved {
  if (error instanceof DriveSourceError) {
    if (error.code === 'INVALID_SOURCE' || error.code === 'NOT_DOWNLOADABLE' || error.code === 'SOURCE_CHANGED') {
      return { status: 'UNRESOLVED', reason: 'INTEGRITY_MISMATCH' };
    }
    if (accessDenied(error)) return { status: 'UNRESOLVED', reason: 'ACCESS_DENIED' };
  }
  if (error instanceof DriveUploadError) {
    if (error.code === 'INVALID_UPLOAD') throw error;
    if (accessDenied(error)) return { status: 'UNRESOLVED', reason: 'ACCESS_DENIED' };
    if (error.status === 404 || error.status === 410) return { status: 'UNRESOLVED', reason: 'SESSION_NOT_VISIBLE' };
  }
  return { status: 'UNRESOLVED', reason: 'PROVIDER_UNKNOWN' };
}

export class DriveManagedOriginal implements ManagedOriginalWriteCapability {
  constructor(private readonly ctx: ProviderRuntimeContext) {}

  private rootId(accessToken: string) {
    const rootId = this.ctx.extras?.rootId;
    if (!this.ctx.orgId || typeof rootId !== 'string' || !idPattern.test(rootId) || !accessToken) {
      throw new DriveUploadError('INVALID_UPLOAD');
    }
    return rootId;
  }

  private validateIntent(intent: ManagedOriginalWriteIntent, accessToken: string) {
    const rootId = this.rootId(accessToken);
    if (!idPattern.test(intent.fileId) || intent.fileId === rootId || intent.parentId !== rootId ||
        !Number.isSafeInteger(intent.size) || intent.size <= 0 || intent.size > 2_147_483_647 ||
        !digestPattern.test(intent.sha256) || !digestPattern.test(intent.receiptMarker) ||
        !intent.name.trim() || Buffer.byteLength(intent.name, 'utf8') > 255 || /[\u0000-\u001f\u007f/\\]/.test(intent.name) ||
        intent.mime.length > 127 || !/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*(?![\s\S])/.test(intent.mime) ||
        intent.mime.startsWith('application/vnd.google-apps.')) {
      throw new DriveUploadError('INVALID_UPLOAD');
    }
    return rootId;
  }

  private async checkRoot(drive: DriveSource, rootId: string, signal: AbortSignal) {
    const root = await drive.inspectRoot({ fileId: rootId }, signal);
    if (!root.privateMyDrive || !root.ownedByMe) throw new DriveSourceError('INVALID_SOURCE');
    if (!root.canAddChildren) throw new DriveSourceError('UNAVAILABLE', 403);
  }

  private async proof(drive: DriveSource, rootId: string, intent: ManagedOriginalWriteIntent, signal: AbortSignal) {
    const proven = await drive.proveManagedOriginal(rootId, intent.fileId, {
      size: intent.size, checksum: intent.sha256, mime: intent.mime, marker: intent.receiptMarker,
    }, signal);
    if (!proven) return null;
    // Recheck the private root after readback, before handing a locator to the caller.
    await this.checkRoot(drive, rootId, signal);
    return {
      status: 'VERIFIED' as const,
      receipt: {
        fileId: intent.fileId,
        version: proven.version,
        mime: intent.mime,
        size: proven.size,
        sha256: proven.checksum,
        locator: formatDriveOriginalLocator(intent.fileId, proven.version, proven.size, proven.checksum),
      },
    };
  }

  /** The caller must durably store this ID before creating any resumable session. */
  async reserveManagedOriginalId(accessToken: string, signal: AbortSignal) {
    const rootId = this.rootId(accessToken);
    await this.checkRoot(new DriveSource(this.ctx.fetch, accessToken), rootId, signal);
    return new DriveResumableUpload(this.ctx.fetch, accessToken).reserveFileId(signal);
  }

  /** Start a reserved command, or recover proof if the object already exists. Caller serializes by intent. */
  async startManagedOriginal(intent: ManagedOriginalWriteIntent, accessToken: string,
    signal: AbortSignal): Promise<ManagedOriginalStartResult> {
    const rootId = this.validateIntent(intent, accessToken);
    const drive = new DriveSource(this.ctx.fetch, accessToken);
    const upload = new DriveResumableUpload(this.ctx.fetch, accessToken);
    try {
      await this.checkRoot(drive, rootId, signal);
      const proof = await this.proof(drive, rootId, intent, signal);
      if (proof) return proof;
      try {
        const secretSessionUrl = await upload.start({
          ...intent,
          appProperties: { losa247ManagedRoot: rootId, losa247UploadReceipt: intent.receiptMarker },
        }, signal);
        return { status: 'OPEN', secretSessionUrl };
      } catch (error) {
        // A conflict or a lost response may belong to a completed write with this reserved ID.
        if (error instanceof DriveUploadError && error.code === 'RECONCILE' && !accessDenied(error)) {
          const recovered = await this.proof(drive, rootId, intent, signal);
          if (recovered) return recovered;
        }
        return unresolved(error);
      }
    } catch (error) {
      return unresolved(error);
    }
  }

  async reconcileManagedOriginal(intent: ManagedOriginalWriteIntent, secretSessionUrl: string | null,
    accessToken: string, signal: AbortSignal): Promise<ManagedOriginalUploadResult> {
    const rootId = this.validateIntent(intent, accessToken);
    const drive = new DriveSource(this.ctx.fetch, accessToken);
    try {
      await this.checkRoot(drive, rootId, signal);
      const verified = await this.proof(drive, rootId, intent, signal);
      if (verified) return verified;
      if (secretSessionUrl === null) return { status: 'UNRESOLVED', reason: 'OBJECT_NOT_VISIBLE' };

      const upload = new DriveResumableUpload(this.ctx.fetch, accessToken);
      const result = await upload.offset(secretSessionUrl, intent.fileId, intent.size, signal);
      if (result.status === 'INCOMPLETE') return result;
      return await this.proof(drive, rootId, intent, signal) ?? { status: 'UNRESOLVED', reason: 'PROVIDER_UNKNOWN' };
    } catch (error) {
      return unresolved(error);
    }
  }

  async writeManagedOriginalChunk(intent: ManagedOriginalWriteIntent, secretSessionUrl: string,
    offset: number, chunk: Uint8Array, accessToken: string, signal: AbortSignal): Promise<ManagedOriginalUploadResult> {
    const rootId = this.validateIntent(intent, accessToken);
    validateDriveChunk(intent.fileId, intent.size, offset, chunk);
    const ready = await this.reconcileManagedOriginal(intent, secretSessionUrl, accessToken, signal);
    if (ready.status !== 'INCOMPLETE' || ready.nextByte !== offset) return ready;

    const upload = new DriveResumableUpload(this.ctx.fetch, accessToken);
    const drive = new DriveSource(this.ctx.fetch, accessToken);
    try {
      const result = await upload.write(secretSessionUrl, intent.fileId, intent.size, offset, chunk, signal);
      if (result.status === 'INCOMPLETE') {
        return result.nextByte >= offset && result.nextByte <= offset + chunk.byteLength
          ? result : { status: 'UNRESOLVED', reason: 'PROVIDER_UNKNOWN' };
      }
      return await this.proof(drive, rootId, intent, signal) ?? { status: 'UNRESOLVED', reason: 'PROVIDER_UNKNOWN' };
    } catch (error) {
      // Returning a verified receipt is safe after an ambiguous write; replaying bytes here is not.
      if (error instanceof DriveUploadError && error.code === 'RECONCILE' && !accessDenied(error)) {
        return this.reconcileManagedOriginal(intent, secretSessionUrl, accessToken, signal);
      }
      return unresolved(error);
    }
  }
}
