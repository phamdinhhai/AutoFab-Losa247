import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MultipartUpload, Prisma } from '@prisma/client';
import { formatDriveOriginalLocator, parseDriveOriginalLocator } from '@postmill-ai/provider-google-drive';
import type { ManagedOriginalReceipt } from '@postmill-ai/provider-kernel';
import { PrismaRepository, PrismaService } from '@postmill-ai/nestjs-libraries/database/prisma/prisma.service';
import { mediaCategoryFromMime } from '../file/file.repository';
import { DRIVE_CONNECTION_KEY } from '../storage/storage.repository';

const MAX_OUTSTANDING_DRIVE_INTENTS = 8;
const MAX_RESERVED_DRIVE_BYTES = 2 ** 31;
const MAX_RESERVATION_BYTES = 2 ** 31 - 1;
const MAX_DRIVE_CLAIM_MS = 5 * 60 * 1000;
const UNSTARTED_DRIVE_RESERVATION_MS = 30 * 60 * 1000;
const OPEN_DRIVE_STATES = ['reserved', 'uploading', 'unknown'];
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const AI_IMAGE_PREFIX = 'ai-image-';
const DRIVE_FILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;
const UPLOAD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface DriveUploadScope {
  organizationId: string;
  actorId: string;
  uploadId: string;
}

export interface ReserveDriveUpload {
  key: string;
  storageConfigId: string;
  rootId: string;
  requestHash: string;
  receiptMarker: string;
  driveSourceCiphertext?: string;
  fileName: string;
  fileHash: string;
  expectedMime: string;
  totalSize: number;
}

export interface DriveUploadProgress {
  state: 'reserved' | 'uploading' | 'unknown' | 'failed';
  nextByte?: number;
  secretSessionCiphertext?: string | null;
}

function driveWhere(scope: DriveUploadScope) {
  return { ...scope, provider: 'GOOGLE_DRIVE' } as const;
}

@Injectable()
export class MultipartUploadRepository {
  constructor(
    private _multipart: PrismaRepository<'multipartUpload'>,
    private readonly prisma: PrismaService
  ) {}

  create(data: {
    organizationId: string;
    uploadId: string;
    key: string;
    fileName?: string;
    fileHash?: string;
    expectedMime?: string;
    totalSize?: number;
  }) {
    return this._multipart.model.multipartUpload.create({
      data: {
        organizationId: data.organizationId,
        uploadId: data.uploadId,
        key: data.key,
        fileName: data.fileName,
        fileHash: data.fileHash,
        expectedMime: data.expectedMime,
        totalSize: data.totalSize,
        state: 'created',
        provider: 'LEGACY',
      },
    });
  }

  findByUploadId(organizationId: string, uploadId: string) {
    return this._multipart.model.multipartUpload.findUnique({
      where: {
        provider: 'LEGACY',
        organizationId_uploadId: {
          organizationId,
          uploadId,
        },
      },
    });
  }

  findByKey(organizationId: string, key: string) {
    return this._multipart.model.multipartUpload.findFirst({
      where: {
        organizationId,
        key,
        provider: 'LEGACY',
      },
    });
  }

  updateState(orgId: string, id: string, state: string) {
    return this._multipart.model.multipartUpload.update({
      where: { id, organizationId: orgId, provider: 'LEGACY' },
      data: { state },
    });
  }

  incrementPartCount(orgId: string, id: string) {
    return this._multipart.model.multipartUpload.update({
      where: { id, organizationId: orgId, provider: 'LEGACY' },
      data: { partCount: { increment: 1 } },
    });
  }

  async markCompleted(organizationId: string, uploadId: string) {
    await this._multipart.model.multipartUpload.updateMany({
      where: {
        organizationId,
        uploadId,
        provider: 'LEGACY',
        state: { in: ['created', 'uploading'] },
      },
      data: { state: 'completed' },
    });
  }

  async markFailed(organizationId: string, uploadId: string) {
    await this._multipart.model.multipartUpload.updateMany({
      where: {
        organizationId,
        uploadId,
        provider: 'LEGACY',
        state: { in: ['created', 'uploading'] },
      },
      data: { state: 'failed' },
    });
  }

  async markAborted(organizationId: string, uploadId: string) {
    await this._multipart.model.multipartUpload.updateMany({
      where: {
        organizationId,
        uploadId,
        provider: 'LEGACY',
        state: { in: ['created', 'uploading'] },
      },
      data: { state: 'aborted' },
    });
  }

  async cleanupStale(olderThan: Date) {
    const stale = await this._multipart.model.multipartUpload.findMany({
      where: {
        provider: 'LEGACY',
        state: { in: ['created', 'uploading'] },
        createdAt: { lt: olderThan },
      },
      select: { id: true, uploadId: true, key: true },
    });

    if (stale.length > 0) {
      await this._multipart.model.multipartUpload.updateMany({
        where: { provider: 'LEGACY', state: { in: ['created', 'uploading'] }, id: { in: stale.map((s) => s.id) } },
        data: { state: 'aborted' },
      });
    }

    return stale;
  }

  findDriveIntent(scope: DriveUploadScope) {
    return this._multipart.model.multipartUpload.findFirst({ where: driveWhere(scope) });
  }

  assertDriveCapacity(organizationId: string, storageConfigId: string, rootId: string, bytes: number) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockDriveOrganization(tx, organizationId);
      const { quotaBytes } = await this.lockDriveRoot(tx, organizationId, storageConfigId, rootId);
      await this.checkDriveCapacity(tx, organizationId, storageConfigId, bytes, quotaBytes);
    });
  }

  reserveDriveIntent(scope: DriveUploadScope, input: ReserveDriveUpload) {
    if (!scope.actorId || !UPLOAD_ID_PATTERN.test(scope.uploadId) || !DRIVE_FILE_ID_PATTERN.test(input.key) ||
        !DRIVE_FILE_ID_PATTERN.test(input.rootId) || !SHA256_PATTERN.test(input.requestHash) ||
        !SHA256_PATTERN.test(input.fileHash) || !SHA256_PATTERN.test(input.receiptMarker) ||
        (input.driveSourceCiphertext !== undefined && !/^v2:[A-Za-z0-9+/=]{40,4096}$/.test(input.driveSourceCiphertext)) ||
        !Number.isSafeInteger(input.totalSize) || input.totalSize <= 0 || input.totalSize > MAX_RESERVATION_BYTES ||
        !input.fileName.trim() || input.fileName.length > 255 || !/^[a-z][a-z0-9.+-]*\/[a-z0-9.+-]+$/.test(input.expectedMime)) {
      throw new BadRequestException({ code: 'DRIVE_UPLOAD_INTENT_INVALID' });
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockDriveOrganization(tx, scope.organizationId);
      const now = new Date();
      await tx.multipartUpload.updateMany({
        where: {
          organizationId: scope.organizationId, provider: 'GOOGLE_DRIVE', state: 'reserved',
          createdAt: { lt: new Date(now.getTime() - UNSTARTED_DRIVE_RESERVATION_MS) },
          secretSessionCiphertext: null, nextByte: 0,
          OR: [{ claimId: null }, { claimExpiresAt: { lte: now } }],
        },
        data: { state: 'failed', claimId: null, claimExpiresAt: null },
      });
      const where = { organizationId_uploadId: { organizationId: scope.organizationId, uploadId: scope.uploadId } };
      const existing = await tx.multipartUpload.findUnique({ where });
      if (existing) {
        this.assertDriveReplay(existing, scope, input);
        return existing;
      }

      const config = await this.lockDriveRoot(tx, scope.organizationId, input.storageConfigId, input.rootId);
      if (scope.uploadId.startsWith(AI_IMAGE_PREFIX)) {
        await this.assertGeneratedImageExecution(tx, scope, input.expectedMime);
      }
      const keyReuse = await tx.multipartUpload.findFirst({
        where: { organizationId: scope.organizationId, storageConfigId: input.storageConfigId, provider: 'GOOGLE_DRIVE', key: input.key },
        select: { id: true },
      });
      if (keyReuse) throw new ConflictException({ code: 'DRIVE_UPLOAD_FILE_ID_CONFLICT' });
      await this.checkDriveCapacity(tx, scope.organizationId, input.storageConfigId, input.totalSize, config.quotaBytes);

      const created = await tx.multipartUpload.createMany({
        data: { ...input, ...driveWhere(scope), state: 'reserved' },
        skipDuplicates: true,
      });
      const record = await tx.multipartUpload.findUniqueOrThrow({ where });
      if (!created.count) this.assertDriveReplay(record, scope, input);
      return record;
    });
  }

  private async checkDriveCapacity(tx: Prisma.TransactionClient, organizationId: string, storageConfigId: string,
    bytes: number, quotaBytes: bigint | null) {
    const reserved = await tx.multipartUpload.aggregate({
      where: { organizationId, provider: 'GOOGLE_DRIVE', state: { in: OPEN_DRIVE_STATES } },
      _count: true, _sum: { totalSize: true },
    });
    const nextReservationBytes = BigInt(reserved._sum.totalSize ?? 0) + BigInt(bytes);
    if (reserved._count >= MAX_OUTSTANDING_DRIVE_INTENTS || nextReservationBytes > BigInt(MAX_RESERVED_DRIVE_BYTES)) {
      throw new ConflictException({ code: 'DRIVE_UPLOAD_RESERVATION_LIMIT' });
    }
    if (quotaBytes === null) return;
    const [usage] = await tx.$queryRaw<{ bytes: bigint }[]>`
      SELECT (COALESCE((SELECT SUM("fileSize") FROM "File"
        WHERE "organizationId" = ${organizationId} AND "storageConfigId" = ${storageConfigId}), 0)
        + COALESCE((SELECT SUM("totalSize") FROM "MultipartUpload"
          WHERE "organizationId" = ${organizationId} AND "storageConfigId" = ${storageConfigId}
            AND "provider" = 'GOOGLE_DRIVE' AND "expectedMime" = 'text/plain' AND "state" = 'completed'), 0))::bigint AS bytes
    `;
    if (usage.bytes + nextReservationBytes > quotaBytes) throw new ConflictException({ code: 'DRIVE_UPLOAD_QUOTA_LIMIT' });
  }

  claimDriveIntent(scope: DriveUploadScope, claimId: string, claimExpiresAt: Date) {
    const now = new Date();
    const duration = claimExpiresAt.getTime() - now.getTime();
    if (!UUID_PATTERN.test(claimId) || !Number.isFinite(duration) || duration <= 0 || duration > MAX_DRIVE_CLAIM_MS) {
      throw new BadRequestException({ code: 'DRIVE_UPLOAD_CLAIM_INVALID' });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.multipartUpload.updateMany({
        where: {
          ...driveWhere(scope),
          state: { in: OPEN_DRIVE_STATES },
          OR: [{ claimId: null }, { claimExpiresAt: { lte: now } }],
        },
        data: { claimId, claimExpiresAt },
      });
      return updated.count ? tx.multipartUpload.findFirst({ where: { ...driveWhere(scope), claimId } }) : null;
    });
  }

  commitDriveProgress(scope: DriveUploadScope, claimId: string, patch: DriveUploadProgress) {
    return this.updateDriveProgress(scope, claimId, patch, false);
  }

  releaseDriveIntent(scope: DriveUploadScope, claimId: string, patch?: DriveUploadProgress) {
    return this.updateDriveProgress(scope, claimId, patch, true);
  }

  finalizeDriveIntent(scope: DriveUploadScope, claimId: string, receipt: ManagedOriginalReceipt) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockDriveOrganization(tx, scope.organizationId);
      // Hold the intent until File creation and completion commit together. A stale
      // claim that received a provider result cannot materialize a File.
      const intent = await this.lockDriveIntent(tx, scope);
      const { key, fileName, fileHash, expectedMime, totalSize, storageConfigId, rootId } = intent;
      const snapshot = expectedMime === 'text/plain' && scope.uploadId.startsWith('snapshot-');
      const generatedImage = scope.uploadId.startsWith(AI_IMAGE_PREFIX);
      const locator = parseDriveOriginalLocator(receipt.locator);
      if (!locator || !storageConfigId || !rootId || !fileName || !totalSize || !fileHash || !expectedMime ||
          receipt.fileId !== key || receipt.sha256 !== fileHash || receipt.size !== totalSize || receipt.mime !== expectedMime ||
          receipt.locator !== formatDriveOriginalLocator(key, receipt.version, totalSize, fileHash)) {
        throw new ConflictException({ code: 'DRIVE_UPLOAD_RECEIPT_MISMATCH' });
      }
      if (intent.state === 'completed' && (snapshot || intent.resultFileId) && intent.resultVersion === receipt.version) return intent;
      this.assertDriveClaim(intent, claimId);
      await this.lockDriveRoot(tx, scope.organizationId, storageConfigId, rootId);
      if (generatedImage) await this.assertGeneratedImageExecution(tx, scope, expectedMime);

      const file = snapshot ? null : await tx.file.create({
        data: {
          name: fileName, originalName: fileName, organizationId: scope.organizationId,
          storageConfigId, path: receipt.locator, fileSize: totalSize, type: mediaCategoryFromMime(expectedMime),
          metadata: {
            source: intent.driveSourceCiphertext ? 'google-drive-import' : 'google-drive', mimeType: expectedMime, originalName: fileName, fileSize: totalSize,
            sha256: fileHash, uploadedById: scope.actorId,
            ...(generatedImage ? { origin: 'ai-generated', executionId: scope.uploadId.slice(AI_IMAGE_PREFIX.length), checksum: fileHash } : {}),
          },
        },
        select: { id: true },
      });
      return tx.multipartUpload.update({
        where: { id: intent.id },
        data: {
          state: 'completed', resultFileId: file?.id ?? null, resultVersion: receipt.version, nextByte: totalSize,
          secretSessionCiphertext: null, claimId: null, claimExpiresAt: null,
        },
      });
    });
  }

  private async assertGeneratedImageExecution(tx: Prisma.TransactionClient, scope: DriveUploadScope, mime: string) {
    const execution = await tx.aIExecution.findFirst({
      where: {
        id: scope.uploadId.slice(AI_IMAGE_PREFIX.length), organizationId: scope.organizationId,
        actorId: scope.actorId, operation: 'IMAGE', status: 'SETTLED', costUsd: { not: null },
        providerRequestId: { not: null }, actualModel: { not: null },
        outcomeCode: { in: ['AI_IMAGE_OUTPUT_PENDING_STORAGE', 'AI_IMAGE_OUTPUT_NEEDS_RECONCILIATION'] },
      },
      select: { actualModel: true, requestedModel: true, providerRequestId: true },
    });
    if (!mime.startsWith('image/') || !execution?.providerRequestId || !execution.actualModel ||
        execution.actualModel !== execution.requestedModel) {
      throw new ConflictException({ code: 'DRIVE_IMAGE_EXECUTION_UNVERIFIED' });
    }
  }

  private assertDriveReplay(intent: MultipartUpload, scope: DriveUploadScope, input: ReserveDriveUpload) {
    if (intent.provider !== 'GOOGLE_DRIVE' || intent.actorId !== scope.actorId || intent.requestHash !== input.requestHash ||
        intent.storageConfigId !== input.storageConfigId || intent.rootId !== input.rootId ||
        Boolean(intent.driveSourceCiphertext) !== Boolean(input.driveSourceCiphertext) ||
        intent.fileName !== input.fileName || intent.fileHash !== input.fileHash ||
        intent.expectedMime !== input.expectedMime || intent.totalSize !== input.totalSize) {
      throw new ConflictException({ code: 'DRIVE_UPLOAD_COMMAND_CONFLICT' });
    }
  }

  private updateDriveProgress(scope: DriveUploadScope, claimId: string, patch: DriveUploadProgress | undefined, release: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const intent = await this.lockDriveIntent(tx, scope);
      this.assertDriveClaim(intent, claimId);
      if (patch) {
        const { nextByte, secretSessionCiphertext } = patch;
        if ((nextByte !== undefined && (!Number.isSafeInteger(nextByte) || nextByte < intent.nextByte || nextByte > (intent.totalSize ?? 0))) ||
            (secretSessionCiphertext && !/^v2:[A-Za-z0-9+/=]{40,4096}$/.test(secretSessionCiphertext)) ||
            (secretSessionCiphertext === '' || (patch.state === 'failed' ? !release : !OPEN_DRIVE_STATES.includes(patch.state)))) {
          throw new BadRequestException({ code: 'DRIVE_UPLOAD_PROGRESS_INVALID' });
        }
      }
      return tx.multipartUpload.update({
        where: { id: intent.id },
        data: {
          state: patch?.state,
          nextByte: patch?.nextByte,
          secretSessionCiphertext: patch?.state === 'failed' ? null : patch?.secretSessionCiphertext,
          ...(release ? { claimId: null, claimExpiresAt: null } : {}),
        },
      });
    });
  }

  private async lockDriveOrganization(tx: Prisma.TransactionClient, organizationId: string) {
    const [org] = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE
    `;
    if (!org) throw new NotFoundException({ code: 'DRIVE_UPLOAD_ORG_NOT_FOUND' });
  }

  private async lockDriveRoot(tx: Prisma.TransactionClient, organizationId: string, storageConfigId: string, rootId: string) {
    const [config] = await tx.$queryRaw<{ quotaBytes: bigint | null }[]>`
      SELECT "quotaBytes" FROM "StorageProviderConfig"
      WHERE "organizationId" = ${organizationId} AND "id" = ${storageConfigId} AND "bucket" = ${rootId}
        AND "type" = 'GOOGLE_DRIVE' AND "accountFingerprint" = ${DRIVE_CONNECTION_KEY}
        AND "credentials" IS NOT NULL AND "lastHealthCheck" IS NOT NULL AND "lastHealthError" IS NULL
      FOR SHARE
    `;
    if (!config) throw new ConflictException({ code: 'DRIVE_UPLOAD_ROOT_CHANGED' });
    return config;
  }

  private async lockDriveIntent(tx: Prisma.TransactionClient, scope: DriveUploadScope) {
    const [intent] = await tx.$queryRaw<MultipartUpload[]>`
      SELECT * FROM "MultipartUpload"
      WHERE "organizationId" = ${scope.organizationId} AND "uploadId" = ${scope.uploadId}
        AND "actorId" = ${scope.actorId} AND "provider" = 'GOOGLE_DRIVE'
      FOR UPDATE
    `;
    if (!intent) throw new NotFoundException({ code: 'DRIVE_UPLOAD_NOT_FOUND' });
    return intent;
  }

  private assertDriveClaim(intent: MultipartUpload, claimId: string) {
    if (!claimId || intent.claimId !== claimId || !intent.claimExpiresAt ||
        intent.claimExpiresAt.getTime() <= Date.now() || !OPEN_DRIVE_STATES.includes(intent.state)) {
      throw new ConflictException({ code: 'DRIVE_UPLOAD_CLAIM_LOST' });
    }
  }
}
