
import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
  PayloadTooLargeException, ServiceUnavailableException,
} from '@nestjs/common';
import type { MultipartUpload } from '@prisma/client';
import type {
  ManagedOriginalUploadResult, ManagedOriginalWriteCapability, ManagedOriginalWriteIntent,
} from '@postmill-ai/provider-kernel';
import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { isMarketingCore } from '@postmill-ai/nestjs-libraries/feature-flags/product-profile';
import { EncryptionService } from '@postmill-ai/nestjs-libraries/encryption/encryption.service';
import { ProviderResolutionService } from '@postmill-ai/nestjs-libraries/providers/provider-resolution.service';
import { fromBuffer } from '@postmill-ai/nestjs-libraries/upload/file-type.compat';
import { checkUploadLimit, UPLOAD_LIMITS } from '@postmill-ai/nestjs-libraries/upload/upload-limits';
import { MultipartUploadRepository } from '../media/multipart-upload.repository';
import { DriveStorageConnectionService } from '../storage/drive-storage-connection.service';

const MAX_CHUNK = 4 * 1024 * 1024;
const CHUNK_UNIT = 256 * 1024;
const MAX_CONCURRENT_CHUNKS = 2;
const LEASE_MS = 180_000;

type Scope = { organizationId: string; actorId: string; uploadId: string };
type UploadInput = { commandId: string; name: string; mime: string; size: number; sha256: string };

@Injectable()
export class DriveManagedUploadService {
  private activeChunks = 0;

  constructor(
    private readonly uploads: MultipartUploadRepository,
    private readonly drive: DriveStorageConnectionService,
    private readonly providers: ProviderResolutionService,
    private readonly encryption: EncryptionService,
  ) {}

  async availability(organizationId: string) {
    const enabled = this.enabled();
    if (!enabled) return { enabled, ready: false };
    const status = await this.drive.status(organizationId);
    return { enabled, ready: status.configured && status.rootAccess === 'WRITABLE' };
  }

  async begin(organizationId: string, actorId: string, input: UploadInput) {
    this.assertEnabled();
    const name = input.name.trim().normalize('NFC');
    const mime = input.mime.toLowerCase();
    if (!name || /[\u0000-\u001f\u007f/\\]/u.test(name) ||
        !/^(image|video)\//.test(mime) || input.size > UPLOAD_LIMITS.maxBytes ||
        !checkUploadLimit({ size: input.size, mimetype: mime }).ok) {
      throw new BadRequestException({ code: 'DRIVE_UPLOAD_FILE_UNSUPPORTED' });
    }

    const scope: Scope = { organizationId, actorId, uploadId: input.commandId };
    const requestHash = createHash('sha256').update(JSON.stringify([name, mime, input.size, input.sha256])).digest('hex');
    let row = await this.uploads.findDriveIntent(scope);
    if (row && row.requestHash !== requestHash) throw new ConflictException({ code: 'DRIVE_UPLOAD_COMMAND_CONFLICT' });
    if (!row) {
      const { connectionId, rootId, version, accessToken } = await this.drive.resolveManagedUploadGrant(organizationId);
      const provider = this.provider(organizationId, rootId, version);
      const key = await provider.reserveManagedOriginalId(accessToken, AbortSignal.timeout(15_000)).catch(() => {
        throw new ServiceUnavailableException({ code: 'DRIVE_UPLOAD_RESERVATION_FAILED' });
      });
      const receiptMarker = createHash('sha256').update(JSON.stringify([organizationId, connectionId, input.commandId, requestHash])).digest('hex');
      row = await this.uploads.reserveDriveIntent(scope, {
        key, storageConfigId: connectionId, rootId, requestHash, receiptMarker,
        fileName: name, fileHash: input.sha256, expectedMime: mime, totalSize: input.size,
      });
    }
    return this.publicProgress(row);
  }

  async reconcile(scope: Scope) {
    this.assertEnabled();
    const row = await this.find(scope);
    if (row.state === 'completed' || row.state === 'reserved' || row.state === 'failed') return this.publicProgress(row);
    this.admitChunk();
    const claimId = randomUUID();
    let locked = false;
    try {
      const claimed = await this.claim(scope, claimId);
      locked = claimed.claimId === claimId;
      if (!locked) return this.publicProgress(claimed);
      const { intent, provider, accessToken } = await this.resolve(claimed);
      const result = await provider.reconcileManagedOriginal(
        intent, this.session(claimed), accessToken, AbortSignal.timeout(90_000),
      );
      return await this.record(scope, claimId, result);
    } finally {
      try {
        if (locked) await this.unlock(scope, claimId);
      } finally {
        this.activeChunks--;
      }
    }
  }

  async uploadChunk(scope: Scope, offset: number, request: IncomingMessage) {
    this.assertEnabled();
    const size = Number(request.headers['content-length']);
    if (request.headers['content-type'] !== 'application/octet-stream' || request.headers['content-encoding'] ||
        !Number.isSafeInteger(size) || size <= 0 || size > MAX_CHUNK ||
        !Number.isSafeInteger(offset) || offset < 0 || offset % CHUNK_UNIT !== 0) {
      throw new BadRequestException({ code: 'DRIVE_UPLOAD_CHUNK_INVALID' });
    }
    this.admitChunk();
    const claimId = randomUUID();
    let locked = false;
    try {
      const row = await this.find(scope);
      if (row.state === 'completed' || row.state === 'failed') return this.publicProgress(row);
      const claimed = await this.claim(scope, claimId);
      locked = claimed.claimId === claimId;
      if (!locked) return this.publicProgress(claimed);

      const total = claimed.totalSize!;
      if (offset + size > total || (offset + size < total && size % CHUNK_UNIT !== 0)) {
        throw new BadRequestException({ code: 'DRIVE_UPLOAD_CHUNK_INVALID' });
      }
      if (claimed.state === 'unknown' || offset !== claimed.nextByte) {
        throw new ConflictException({ code: 'DRIVE_UPLOAD_RECONCILE', nextByte: claimed.nextByte });
      }

      const bytes = await this.readChunk(request, size);
      if (offset === 0) {
        const signature = await fromBuffer(bytes.subarray(0, 8192)).catch(() => undefined);
        if (signature?.mime !== claimed.expectedMime) {
          throw new BadRequestException({ code: 'DRIVE_UPLOAD_SIGNATURE_MISMATCH' });
        }
      }

      const { intent, provider, accessToken } = await this.resolve(claimed);
      const signal = AbortSignal.timeout(90_000);
      let session = this.session(claimed);
      if (!session) {
        // Persist the uncertain-start state before a provider side effect.
        await this.uploads.commitDriveProgress(scope, claimId, { state: 'unknown' });
        const started = await provider.startManagedOriginal(intent, accessToken, signal);
        if (started.status !== 'OPEN') return await this.record(scope, claimId, started);
        session = started.secretSessionUrl;
        await this.uploads.commitDriveProgress(scope, claimId, {
          state: 'uploading', secretSessionCiphertext: this.encryption.encrypt(session),
        });
      }

      // On a crash or dropped response, another call first reconciles the exact intent.
      await this.uploads.commitDriveProgress(scope, claimId, { state: 'unknown' });
      const result = await provider.writeManagedOriginalChunk(intent, session, offset, bytes, accessToken, signal);
      return await this.record(scope, claimId, result);
    } finally {
      try {
        if (locked) await this.unlock(scope, claimId);
      } finally {
        this.activeChunks--;
      }
    }
  }

  private enabled() {
    return isMarketingCore() && process.env.DRIVE_MANAGED_UPLOAD_ENABLED === 'true';
  }

  private assertEnabled() {
    if (!this.enabled()) {
      throw new NotFoundException({ code: 'DRIVE_UPLOAD_UNAVAILABLE' });
    }
  }

  private admitChunk() {
    if (this.activeChunks >= MAX_CONCURRENT_CHUNKS) {
      throw new ServiceUnavailableException({ code: 'DRIVE_UPLOAD_BUSY' });
    }
    this.activeChunks++;
  }

  private async find(scope: Scope) {
    const row = await this.uploads.findDriveIntent(scope);
    if (!row) throw new NotFoundException({ code: 'DRIVE_UPLOAD_NOT_FOUND' });
    return row;
  }

  private async claim(scope: Scope, claimId: string) {
    const row = await this.uploads.claimDriveIntent(scope, claimId, new Date(Date.now() + LEASE_MS));
    if (row) return row;
    const latest = await this.find(scope);
    if (latest.state === 'completed' || latest.state === 'failed') return latest;
    throw new ConflictException({ code: 'DRIVE_UPLOAD_BUSY' });
  }

  private async unlock(scope: Scope, claimId: string) {
    try {
      await this.uploads.releaseDriveIntent(scope, claimId);
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
    }
  }

  private provider(orgId: string, rootId: string, version: string) {
    return this.providers.resolveProvider<ManagedOriginalWriteCapability>('storage', 'google_drive', {
      orgId, version, extras: { rootId },
    }).capability;
  }

  private async resolve(row: MultipartUpload) {
    const { accessToken, rootId, version } = await this.drive.resolveReadGrant(row.organizationId, row.storageConfigId!);
    if (rootId !== row.rootId) throw new ConflictException({ code: 'DRIVE_UPLOAD_ROOT_CHANGED' });
    const intent: ManagedOriginalWriteIntent = {
      fileId: row.key, parentId: rootId, name: row.fileName!, mime: row.expectedMime!,
      size: row.totalSize!, sha256: row.fileHash!, receiptMarker: row.receiptMarker!,
    };
    return { intent, accessToken, provider: this.provider(row.organizationId, rootId, version) };
  }

  private session(row: MultipartUpload) {
    return row.secretSessionCiphertext ? this.encryption.decrypt(row.secretSessionCiphertext) : null;
  }

  private async record(scope: Scope, claimId: string, result: ManagedOriginalUploadResult) {
    if (result.status === 'VERIFIED') {
      return this.publicProgress(await this.uploads.finalizeDriveIntent(scope, claimId, result.receipt));
    }
    if (result.status === 'INCOMPLETE') {
      const row = await this.uploads.commitDriveProgress(scope, claimId, { state: 'uploading', nextByte: result.nextByte });
      return this.publicProgress(row);
    }
    const row = await this.uploads.commitDriveProgress(scope, claimId, { state: 'unknown' });
    return { ...this.publicProgress(row), reason: result.reason };
  }

  private publicProgress(row: MultipartUpload) {
    return {
      commandId: row.uploadId,
      status: row.state === 'completed' ? 'READY_VERIFIED' : row.state === 'failed' ? 'FAILED_SAFE' :
        row.state === 'unknown' ? 'UNKNOWN' : 'UPLOADING',
      nextByte: row.nextByte,
      fileId: row.resultFileId,
    };
  }

  private async readChunk(request: IncomingMessage, size: number) {
    const bytes = Buffer.allocUnsafe(size);
    let offset = 0;
    const timeout = setTimeout(() => request.destroy(), 30_000);
    try {
      for await (const chunk of request) {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (offset + data.length > size) throw new PayloadTooLargeException({ code: 'DRIVE_UPLOAD_CHUNK_INVALID' });
        data.copy(bytes, offset);
        offset += data.length;
      }
    } finally {
      clearTimeout(timeout);
    }
    if (offset !== size) throw new BadRequestException({ code: 'DRIVE_UPLOAD_CHUNK_INVALID' });
    return bytes;
  }
}
