
import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
  PayloadTooLargeException, ServiceUnavailableException,
} from '@nestjs/common';
import type { MultipartUpload } from '@prisma/client';
import type {
  ManagedOriginalUploadResult, ManagedOriginalWriteCapability, ManagedOriginalWriteIntent,
} from '@postmill-ai/provider-kernel';
import {
  assertDriveImportSourceCurrent, describeDriveImportSource, DriveSourceError, parseDriveFileLink,
  readDriveImportChunk, type DriveImportSourceProof,
} from '@postmill-ai/provider-google-drive';
import { safeFetch } from '@postmill-ai/nestjs-libraries/dtos/webhooks/safe.fetch';
import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { EncryptionService } from '@postmill-ai/nestjs-libraries/encryption/encryption.service';
import { ProviderResolutionService } from '@postmill-ai/nestjs-libraries/providers/provider-resolution.service';
import { fromBuffer } from '@postmill-ai/nestjs-libraries/upload/file-type.compat';
import { checkUploadLimit, UPLOAD_ALLOWED_MIME_TYPES, UPLOAD_LIMITS } from '@postmill-ai/nestjs-libraries/upload/upload-limits';
import { MultipartUploadRepository } from '../media/multipart-upload.repository';
import { isDriveManagedUploadEnabled } from '../storage/drive-managed-rollout';
import { DriveStorageConnectionService } from '../storage/drive-storage-connection.service';

const MAX_CHUNK = 4 * 1024 * 1024;
const CHUNK_UNIT = 256 * 1024;
const MAX_CONCURRENT_CHUNKS = 2;
const importMime = new Set([...UPLOAD_ALLOWED_MIME_TYPES].filter((mime) => /^(image|video)\//.test(mime)));
const driveFetch = (url: URL | string, init?: RequestInit) => safeFetch(String(url), init);
const LEASE_MS = 180_000;
const MAX_GENERATED_IMAGE_BYTES = Math.min(10 * 1024 * 1024, UPLOAD_LIMITS.image.maxBytes, UPLOAD_LIMITS.maxBytes);
const GENERATED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);

type Scope = { organizationId: string; actorId: string; uploadId: string };
type UploadInput = { commandId: string; name: string; mime: string; size: number; sha256: string };
type SnapshotInput = { id: string; organizationId: string; actorId: string; name: string; sha256: string; text: string };
type GeneratedImageExecution = { organizationId: string; actorId: string; executionId: string };
type UploadResult = ManagedOriginalUploadResult & { secretSessionCiphertext?: string };

export type GeneratedImageStoragePin = { connectionId: string; rootId: string; version: string; fileId: string };
type GeneratedImageResult = { fileId: string; path: string; name: string; mime: string; checksum: string; size: number };
export type GeneratedImageReconciliation =
  | { status: 'VERIFIED'; result: GeneratedImageResult }
  | { status: 'NO_INTENT' | 'INCOMPLETE' | 'UNRESOLVED' };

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
    const enabled = isDriveManagedUploadEnabled(organizationId);
    if (!enabled) return { enabled, ready: false };
    const status = await this.drive.status(organizationId);
    return { enabled, ready: status.configured && status.rootAccess === 'WRITABLE' };
  }

  async prepareGeneratedImage(organizationId: string): Promise<GeneratedImageStoragePin> {
    this.assertEnabled(organizationId);
    const { connectionId, rootId, version, accessToken } = await this.drive.resolveManagedUploadGrant(organizationId);
    await this.uploads.assertDriveCapacity(organizationId, connectionId, rootId, MAX_GENERATED_IMAGE_BYTES);
    const fileId = await this.provider(organizationId, rootId, version)
      .reserveManagedOriginalId(accessToken, AbortSignal.timeout(15_000));
    return { connectionId, rootId, version, fileId };
  }

  async storeGeneratedImage(input: GeneratedImageExecution & {
    bytes: Buffer; mime: string; name: string; storagePin: GeneratedImageStoragePin;
  }): Promise<GeneratedImageResult> {
    const { organizationId, bytes, mime, storagePin } = input;
    this.assertEnabled(organizationId);
    const name = input.name.trim().normalize('NFC');
    if (!GENERATED_IMAGE_MIME.has(mime) || !bytes.length || bytes.length > MAX_GENERATED_IMAGE_BYTES ||
        !name || Buffer.byteLength(name) > 255 || /[\u0000-\u001f\u007f/\\]/u.test(name)) {
      throw new BadRequestException({ code: 'DRIVE_UPLOAD_FILE_UNSUPPORTED' });
    }
    await this.verifyImageOrVideoSignature(bytes, mime);
    const scope = this.generatedImageScope(input);
    const checksum = createHash('sha256').update(bytes).digest('hex');
    const requestHash = this.generatedImageHash(name, mime, bytes.length, checksum, storagePin.version);
    const receiptMarker = createHash('sha256')
      .update(JSON.stringify([organizationId, storagePin.connectionId, scope.uploadId, requestHash])).digest('hex');
    this.admitChunk();
    const claimId = randomUUID();
    let locked = false;
    try {
      const current = await this.drive.resolveReadGrant(organizationId, storagePin.connectionId);
      if (current.rootId !== storagePin.rootId || current.version !== storagePin.version) {
        throw new ConflictException({ code: 'DRIVE_UPLOAD_ROOT_CHANGED' });
      }
      let row = await this.uploads.reserveDriveIntent(scope, {
        key: storagePin.fileId, storageConfigId: storagePin.connectionId, rootId: storagePin.rootId,
        requestHash, receiptMarker, fileName: name, expectedMime: mime, fileHash: checksum, totalSize: bytes.length,
      });
      if (row.key !== storagePin.fileId) throw new ConflictException({ code: 'DRIVE_UPLOAD_COMMAND_CONFLICT' });
      if (row.state !== 'completed') {
        row = await this.claim(scope, claimId);
        locked = row.claimId === claimId;
      }
      if (locked) {
        const { intent, provider, accessToken } = await this.resolveGeneratedImage(row);
        const signal = AbortSignal.timeout(90_000);
        if (row.state === 'unknown' && this.session(row)) {
          const reconciled = await provider.reconcileManagedOriginal(intent, this.session(row), accessToken, signal);
          await this.record(scope, claimId, reconciled);
          row = await this.find(scope);
        }
        while (row.state === 'uploading' || row.state === 'reserved' || (row.state === 'unknown' && !this.session(row))) {
          const offset = row.nextByte;
          this.assertGeneratedImageOffset(offset, intent.size);
          const chunk = bytes.subarray(offset, offset + MAX_CHUNK);
          const result = await this.writeClaimedChunk(scope, claimId, intent, provider,
            accessToken, this.session(row), offset, chunk, signal);
          await this.record(scope, claimId, result);
          row = await this.find(scope);
          if (result.status !== 'INCOMPLETE' || result.nextByte <= offset) break;
        }
      }
      const result = this.completedGeneratedImage(row);
      if (!result) throw new ConflictException({ code: 'DRIVE_IMAGE_UPLOAD_UNCONFIRMED' });
      return result;
    } finally {
      try {
        if (locked) await this.unlock(scope, claimId);
      } finally {
        this.activeChunks--;
      }
    }
  }

  async reconcileGeneratedImage(input: GeneratedImageExecution): Promise<GeneratedImageReconciliation> {
    this.assertEnabled(input.organizationId);
    const scope = this.generatedImageScope(input);
    let row = await this.uploads.findDriveIntent(scope);
    if (!row) return { status: 'NO_INTENT' };
    const verified = this.completedGeneratedImage(row);
    if (verified) return { status: 'VERIFIED', result: verified };
    if (row.state === 'failed') return { status: 'INCOMPLETE' };
    // The request that settled the charge may still be between reservation and claim.
    if (row.state === 'reserved' && row.createdAt.getTime() > Date.now() - LEASE_MS) return { status: 'UNRESOLVED' };
    this.admitChunk();
    const claimId = randomUUID();
    let locked = false;
    try {
      row = await this.claim(scope, claimId);
      locked = row.claimId === claimId;
      if (locked) {
        if (row.state === 'reserved') {
          await this.uploads.releaseDriveIntent(scope, claimId, { state: 'failed' });
          locked = false;
          return { status: 'INCOMPLETE' };
        }
        const { intent, provider, accessToken } = await this.resolveGeneratedImage(row);
        const session = this.session(row);
        const result = await provider.reconcileManagedOriginal(intent, session, accessToken, AbortSignal.timeout(90_000));
        const lostBeforeFirstChunk = row.state === 'unknown' && session === null && row.nextByte === 0 &&
          result.status === 'UNRESOLVED' && result.reason === 'OBJECT_NOT_VISIBLE';
        if (result.status === 'INCOMPLETE' || lostBeforeFirstChunk) {
          // The generating request no longer holds the bytes. A missing session at
          // offset zero proves no chunk was sent under this intent.
          await this.uploads.releaseDriveIntent(scope, claimId, {
            state: 'failed', nextByte: result.status === 'INCOMPLETE' ? result.nextByte : row.nextByte,
          });
          locked = false;
          return { status: 'INCOMPLETE' };
        }
        await this.record(scope, claimId, result);
        row = await this.find(scope);
      }
      const result = this.completedGeneratedImage(row);
      if (result) return { status: 'VERIFIED', result };
      return { status: row.state === 'failed' ? 'INCOMPLETE' : 'UNRESOLVED' };
    } finally {
      try {
        if (locked) await this.unlock(scope, claimId);
      } finally {
        this.activeChunks--;
      }
    }
  }

  private generatedImageScope({ organizationId, actorId, executionId }: GeneratedImageExecution): Scope {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(executionId)) {
      throw new BadRequestException({ code: 'DRIVE_UPLOAD_INTENT_INVALID' });
    }
    return { organizationId, actorId, uploadId: 'ai-image-' + executionId };
  }

  private generatedImageHash(name: string, mime: string, size: number, checksum: string, version: string) {
    return createHash('sha256').update(JSON.stringify(['AI_IMAGE', name, mime, size, checksum, version])).digest('hex');
  }

  private async resolveGeneratedImage(row: MultipartUpload) {
    const resolved = await this.resolve(row);
    const { name, mime, size, sha256 } = resolved.intent;
    if (row.requestHash !== this.generatedImageHash(name, mime, size, sha256, resolved.version)) {
      throw new ConflictException({ code: 'DRIVE_UPLOAD_ROOT_CHANGED' });
    }
    return resolved;
  }

  private assertGeneratedImageOffset(offset: number, size: number) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= size || offset % CHUNK_UNIT !== 0) {
      throw new ConflictException({ code: 'DRIVE_UPLOAD_RECONCILE' });
    }
  }

  private completedGeneratedImage(row: MultipartUpload): GeneratedImageResult | null {
    const { resultFileId, resultVersion, fileName, expectedMime, fileHash, totalSize } = row;
    if (row.state !== 'completed' || !resultFileId || !resultVersion || !fileName || !expectedMime || !fileHash || !totalSize) return null;
    return {
      fileId: resultFileId, path: '/files/drive-uploads/originals/' + encodeURIComponent(resultFileId),
      name: fileName, mime: expectedMime, checksum: fileHash, size: totalSize,
    };
  }

  async begin(organizationId: string, actorId: string, input: UploadInput) {
    this.assertEnabled(organizationId);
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

  async projectTextSnapshot(input: SnapshotInput) {
    const { organizationId, actorId, id, name, sha256 } = input;
    this.assertEnabled(organizationId);
    const bytes = Buffer.from(input.text, 'utf8');
    const mime = 'text/plain';
    if (!bytes.length || bytes.length > 4 * 65_536 || createHash('sha256').update(bytes).digest('hex') !== sha256) {
      throw new ConflictException({ code: 'DRIVE_SNAPSHOT_BYTES_CHANGED' });
    }
    const scope = { organizationId, actorId, uploadId: 'snapshot-' + id };
    const requestHash = createHash('sha256').update(JSON.stringify([name, mime, bytes.length, sha256])).digest('hex');
    this.admitChunk();
    const claimId = randomUUID();
    let locked = false;
    try {
      let row = await this.uploads.findDriveIntent(scope);
      if (!row) {
        const { connectionId, rootId, version, accessToken } = await this.drive.resolveManagedUploadGrant(organizationId);
        const key = await this.provider(organizationId, rootId, version)
          .reserveManagedOriginalId(accessToken, AbortSignal.timeout(15_000));
        const receiptMarker = createHash('sha256')
          .update(JSON.stringify([organizationId, connectionId, scope.uploadId, requestHash])).digest('hex');
        row = await this.uploads.reserveDriveIntent(scope, {
          key, storageConfigId: connectionId, rootId, fileName: name, fileHash: sha256,
          totalSize: bytes.length, expectedMime: mime, receiptMarker, requestHash,
        });
      }
      if (row.requestHash !== requestHash) throw new ConflictException({ code: 'DRIVE_UPLOAD_COMMAND_CONFLICT' });
      if (row.state !== 'completed') {
        row = await this.claim(scope, claimId);
        locked = row.claimId === claimId;
      }
      if (locked) {
        const { intent, provider, accessToken } = await this.resolve(row);
        const session = this.session(row);
        const signal = AbortSignal.timeout(60_000);
        // No chunk can have been sent before the session was committed. A missing
        // session can be reopened against the same reserved ID and receipt marker.
        let result = row.state === 'unknown' && session
          ? await provider.reconcileManagedOriginal(intent, session, accessToken, signal)
          : await this.writeClaimedChunk(scope, claimId, intent, provider, accessToken, session, row.nextByte, bytes.subarray(row.nextByte), signal);
        if (row.state === 'unknown' && session && result.status === 'INCOMPLETE' && result.nextByte < intent.size) {
          await this.record(scope, claimId, result);
          result = await this.writeClaimedChunk(scope, claimId, intent, provider, accessToken, session, result.nextByte,
            bytes.subarray(result.nextByte), signal);
        }
        await this.record(scope, claimId, result);
        row = await this.find(scope);
      }
      if (row.state !== 'completed' || !row.storageConfigId || !row.rootId || !row.resultVersion) {
        throw new ConflictException({ code: 'DRIVE_SNAPSHOT_UNCONFIRMED' });
      }
      return { storageConfigId: row.storageConfigId, rootId: row.rootId, fileId: row.key, version: row.resultVersion, sha256 };
    } finally {
      try {
        if (locked) await this.unlock(scope, claimId);
      } finally {
        this.activeChunks--;
      }
    }
  }

  async beginImport(organizationId: string, actorId: string, input: {
    commandId: string; link: string; name: string;
  }) {
    this.assertEnabled(organizationId);
    const source = parseDriveFileLink(input.link);
    const name = input.name.trim().normalize('NFC');
    if (!source || !name || Buffer.byteLength(name) > 255 || /[\u0000-\u001f\u007f/\\]/u.test(name)) {
      throw new BadRequestException({ code: 'DRIVE_IMPORT_INVALID_SOURCE' });
    }
    const scope: Scope = { organizationId, actorId, uploadId: input.commandId };
    const requestHash = createHash('sha256')
      .update(JSON.stringify(['DRIVE_IMPORT', source.fileId, source.resourceKey ?? null, name])).digest('hex');
    const previous = await this.uploads.findDriveIntent(scope);
    if (previous) {
      if (previous.requestHash !== requestHash || !previous.driveSourceCiphertext) {
        throw new ConflictException({ code: 'DRIVE_UPLOAD_COMMAND_CONFLICT' });
      }
      return this.publicProgress(previous);
    }

    this.admitChunk();
    try {
      const { connectionId, rootId, version, accessToken } = await this.drive.resolveManagedUploadGrant(organizationId);
      const proof = await this.importRead(() => describeDriveImportSource(
        driveFetch, accessToken, source, importMime, Math.min(UPLOAD_LIMITS.maxBytes, 2_147_483_647), AbortSignal.timeout(90_000),
        (mime) => mime.startsWith('image/') ? UPLOAD_LIMITS.image.maxBytes : UPLOAD_LIMITS.video.maxBytes,
      ));
      if (!checkUploadLimit({ size: proof.size, mimetype: proof.mime }).ok) {
        throw new BadRequestException({ code: 'DRIVE_UPLOAD_FILE_UNSUPPORTED' });
      }
      const provider = this.provider(organizationId, rootId, version);
      const key = await provider.reserveManagedOriginalId(accessToken, AbortSignal.timeout(15_000)).catch(() => {
        throw new ServiceUnavailableException({ code: 'DRIVE_UPLOAD_RESERVATION_FAILED' });
      });
      if (key === proof.source.fileId) throw new ConflictException({ code: 'DRIVE_UPLOAD_FILE_ID_CONFLICT' });
      const receiptMarker = createHash('sha256')
        .update(JSON.stringify([organizationId, connectionId, input.commandId, requestHash, proof.sha256])).digest('hex');
      const row = await this.uploads.reserveDriveIntent(scope, {
        key, storageConfigId: connectionId, rootId, requestHash, receiptMarker,
        fileName: name, fileHash: proof.sha256, expectedMime: proof.mime, totalSize: proof.size,
        driveSourceCiphertext: this.encryption.encrypt(JSON.stringify(proof)),
      });
      return this.publicProgress(row);
    } finally {
      this.activeChunks--;
    }
  }

  /** Advance one bounded source chunk or reconcile one uncertain provider outcome. */
  async advanceImport(scope: Scope) {
    this.assertEnabled(scope.organizationId);
    const row = await this.find(scope);
    if (!row.driveSourceCiphertext) throw new NotFoundException({ code: 'DRIVE_UPLOAD_NOT_FOUND' });
    if (row.state === 'completed' || row.state === 'failed') return this.publicProgress(row);
    this.admitChunk();
    const claimId = randomUUID();
    let locked = false;
    try {
      const claimed = await this.claim(scope, claimId);
      locked = claimed.claimId === claimId;
      if (!locked) return this.publicProgress(claimed);
      const { intent, provider, accessToken } = await this.resolve(claimed);
      const proof = this.importProof(claimed, intent);
      const signal = AbortSignal.timeout(90_000);
      const session = this.session(claimed);
      let result: UploadResult;
      if (claimed.state === 'unknown') {
        result = await this.reconcileOriginal(claimed, { intent, provider, accessToken }, signal);
      } else {
        const offset = claimed.nextByte;
        if (!Number.isSafeInteger(offset) || offset < 0 || offset >= intent.size || offset % CHUNK_UNIT !== 0) {
          throw new ConflictException({ code: 'DRIVE_UPLOAD_RECONCILE' });
        }
        const bytes = await this.importRead(() => readDriveImportChunk(
          driveFetch, accessToken, proof, offset, Math.min(MAX_CHUNK, intent.size - offset), signal,
        ));
        if (offset === 0) await this.verifyImageOrVideoSignature(bytes, intent.mime);
        result = await this.writeClaimedChunk(scope, claimId, intent, provider, accessToken, session, offset, bytes, signal);
      }
      if (result.status === 'VERIFIED') {
        // Do not expose a ready File until both the complete destination SHA and source grant are verified.
        await this.importRead(() => assertDriveImportSourceCurrent(driveFetch, accessToken, proof, signal));
      }
      return await this.record(scope, claimId, result);
    } finally {
      try {
        if (locked) await this.unlock(scope, claimId);
      } finally {
        this.activeChunks--;
      }
    }
  }

  private importProof(row: MultipartUpload, intent: ManagedOriginalWriteIntent) {
    try {
      const proof = JSON.parse(this.encryption.decrypt(row.driveSourceCiphertext!)) as DriveImportSourceProof;
      if (!proof.source?.fileId || proof.source.fileId === intent.fileId || proof.sha256 !== intent.sha256 ||
          proof.mime !== intent.mime || proof.size !== intent.size || !proof.version) throw new Error();
      return proof;
    } catch {
      throw new ConflictException({ code: 'DRIVE_IMPORT_INTENT_INVALID' });
    }
  }

  private async importRead<T>(operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof DriveSourceError) {
        if (error.code === 'SIZE_LIMIT') throw new PayloadTooLargeException({ code: 'DRIVE_UPLOAD_FILE_UNSUPPORTED' });
        if (error.code === 'NOT_DOWNLOADABLE' || error.status === 401 || error.status === 403 || error.status === 404) {
          throw new ConflictException({ code: 'DRIVE_IMPORT_REFERENCE_ONLY' });
        }
        if (error.code === 'SOURCE_CHANGED') throw new ConflictException({ code: 'DRIVE_IMPORT_SOURCE_CHANGED' });
      }
      throw new ServiceUnavailableException({ code: 'DRIVE_IMPORT_SOURCE_UNAVAILABLE' });
    }
  }

  async reconcile(scope: Scope) {
    this.assertEnabled(scope.organizationId);
    const row = await this.find(scope);
    if (row.driveSourceCiphertext) throw new NotFoundException({ code: 'DRIVE_UPLOAD_NOT_FOUND' });
    if (row.state === 'completed' || row.state === 'reserved' || row.state === 'failed') return this.publicProgress(row);
    this.admitChunk();
    const claimId = randomUUID();
    let locked = false;
    try {
      const claimed = await this.claim(scope, claimId);
      locked = claimed.claimId === claimId;
      if (!locked) return this.publicProgress(claimed);
      const binding = await this.resolve(claimed);
      const result = await this.reconcileOriginal(claimed, binding, AbortSignal.timeout(90_000));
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
    this.assertEnabled(scope.organizationId);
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
      if (row.driveSourceCiphertext) throw new NotFoundException({ code: 'DRIVE_UPLOAD_NOT_FOUND' });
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
      if (offset === 0) await this.verifyImageOrVideoSignature(bytes, claimed.expectedMime!);
      const { intent, provider, accessToken } = await this.resolve(claimed);
      const result = await this.writeClaimedChunk(
        scope, claimId, intent, provider, accessToken, this.session(claimed), offset, bytes, AbortSignal.timeout(90_000),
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

  private async verifyImageOrVideoSignature(bytes: Buffer, mime: string) {
    const signature = await fromBuffer(bytes.subarray(0, 8192)).catch(() => undefined);
    if (signature?.mime !== mime) throw new BadRequestException({ code: 'DRIVE_UPLOAD_SIGNATURE_MISMATCH' });
  }

  private async reconcileOriginal(row: MultipartUpload, binding: {
    intent: ManagedOriginalWriteIntent; provider: ManagedOriginalWriteCapability; accessToken: string;
  }, signal: AbortSignal): Promise<UploadResult> {
    const { intent, provider, accessToken } = binding;
    const session = this.session(row);
    const result = await provider.reconcileManagedOriginal(intent, session, accessToken, signal);
    if (row.state !== 'unknown' || session !== null || row.nextByte !== 0 ||
        result.status !== 'UNRESOLVED' || result.reason !== 'OBJECT_NOT_VISIBLE') return result;

    // Sending a chunk requires a session already stored under the claim. With
    // no session and no offset, only the session-creation response can be lost.
    // Drive checks the same reserved object ID again before opening a session.
    const reopened = await provider.startManagedOriginal(intent, accessToken, signal);
    if (reopened.status !== 'OPEN') return reopened;
    return { status: 'INCOMPLETE', nextByte: 0, secretSessionCiphertext: this.encryption.encrypt(reopened.secretSessionUrl) };
  }

  private async writeClaimedChunk(scope: Scope, claimId: string, intent: ManagedOriginalWriteIntent,
    provider: ManagedOriginalWriteCapability, accessToken: string, session: string | null, offset: number, bytes: Buffer, signal: AbortSignal) {
    if (!session) {
      // Persist uncertainty before opening a provider session.
      await this.uploads.commitDriveProgress(scope, claimId, { state: 'unknown' });
      const started = await provider.startManagedOriginal(intent, accessToken, signal);
      if (started.status !== 'OPEN') return started;
      session = started.secretSessionUrl;
      await this.uploads.commitDriveProgress(scope, claimId, {
        state: 'uploading', secretSessionCiphertext: this.encryption.encrypt(session),
      });
    }
    // A retry must reconcile the same provider command after a dropped response.
    await this.uploads.commitDriveProgress(scope, claimId, { state: 'unknown' });
    return provider.writeManagedOriginalChunk(intent, session, offset, bytes, accessToken, signal);
  }

  private assertEnabled(organizationId: string) {
    if (!isDriveManagedUploadEnabled(organizationId)) {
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
    return { intent, accessToken, version, provider: this.provider(row.organizationId, rootId, version) };
  }

  private session(row: MultipartUpload) {
    return row.secretSessionCiphertext ? this.encryption.decrypt(row.secretSessionCiphertext) : null;
  }

  private async record(scope: Scope, claimId: string, result: UploadResult) {
    if (result.status === 'VERIFIED') {
      return this.publicProgress(await this.uploads.finalizeDriveIntent(scope, claimId, result.receipt));
    }
    if (result.status === 'INCOMPLETE') {
      const row = await this.uploads.commitDriveProgress(scope, claimId, {
        state: 'uploading', nextByte: result.nextByte,
        ...(result.secretSessionCiphertext ? { secretSessionCiphertext: result.secretSessionCiphertext } : {}),
      });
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
      ...(row.driveSourceCiphertext && row.expectedMime ? { mime: row.expectedMime } : {}),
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
