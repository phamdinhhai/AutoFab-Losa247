import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { formatDriveOriginalLocator } from '@postmill-ai/provider-google-drive';
import { getTestPrisma } from '../../../testing/test-db';
import type { PrismaRepository, PrismaService } from '../prisma.service';
import { RetentionRepository } from '../retention/retention.repository';
import { DRIVE_CONNECTION_KEY } from '../storage/storage.repository';
import { AIExecutionRepository, MANAGED_IMAGE_PENDING } from '../ai-settings/ai-execution.repository';
import { MultipartUploadRepository } from './multipart-upload.repository';

const sha256 = 'a'.repeat(64);
const claimDeadline = () => new Date(Date.now() + 60_000);

describe('Durable Drive upload receipts (PostgreSQL)', () => {
  it('requires a settled charge before storing a generated image and attaches just one verified receipt', async () => {
    const db = getTestPrisma(inject('dbUrl')) as PrismaService;
    const uploads = new MultipartUploadRepository({ model: db } as PrismaRepository<'multipartUpload'>, db);
    const ai = new AIExecutionRepository(db);
    const organizationId = randomUUID();
    const actorId = randomUUID();
    await db.organization.create({ data: { id: organizationId, name: 'Managed image pilot', aiBudgetDailyCap: 1 } });
    try {
      const drive = await db.storageProviderConfig.create({ data: {
        organizationId, name: 'Drive', type: 'GOOGLE_DRIVE', accountFingerprint: DRIVE_CONNECTION_KEY,
        bucket: 'private-root', credentials: 'fixture-grant', lastHealthCheck: new Date(),
      } });
      const model = 'fixture/image';
      const provider = await db.aIOrgProviderConfig.create({ data: {
        organizationId, identifier: 'openrouter', enabled: true, isActive: true, credentials: 'fixture-key',
      } });
      const { execution } = await ai.reserve({
        organizationId, actorId, commandId: randomUUID(), requestHash: sha256, operation: 'IMAGE', task: 'GENERATE_IMAGE',
        providerVersion: provider.version, providerConfigId: provider.id, providerConfigAt: provider.updatedAt,
        modelConfigId: null, modelConfigAt: null, requestedModel: model, promptVersion: 'fixture', quoteUsd: '0.04',
      });
      const scope = { organizationId, actorId, uploadId: 'ai-image-' + execution.id };
      const intent = { key: 'reserved-image', storageConfigId: drive.id, rootId: 'private-root', requestHash: sha256,
        receiptMarker: sha256, fileName: 'fixture.png', fileHash: sha256, expectedMime: 'image/png', totalSize: 42 };
      const claim = await ai.claim(execution);
      expect(claim.claimed).toBe(true);
      await expect(uploads.reserveDriveIntent(scope, intent)).rejects.toMatchObject({ response: { code: 'DRIVE_IMAGE_EXECUTION_UNVERIFIED' } });
      const settled = await ai.settle(execution, {
        requestId: 'paid-generation', model, costUsd: '0.02', outcomeCode: MANAGED_IMAGE_PENDING,
      });
      expect(settled).toMatchObject({ status: 'SETTLED', outcomeCode: MANAGED_IMAGE_PENDING, result: null });
      await uploads.reserveDriveIntent(scope, intent);
      await expect(ai.finalizeManagedImage(settled, randomUUID())).rejects.toMatchObject({ response: { code: 'AI_IMAGE_STORAGE_RECEIPT_INVALID' } });

      const claimId = randomUUID();
      await uploads.claimDriveIntent(scope, claimId, claimDeadline());
      const verified = await uploads.finalizeDriveIntent(scope, claimId, {
        fileId: intent.key, version: '1', size: intent.totalSize, mime: intent.expectedMime,
        sha256, locator: formatDriveOriginalLocator(intent.key, '1', intent.totalSize, sha256),
      });
      expect(verified.resultFileId).toBeTruthy();
      const id = verified.resultFileId!;
      const results = await Promise.all([ai.finalizeManagedImage(settled, id), ai.finalizeManagedImage(settled, id)]);
      for (const result of results) expect(result).toMatchObject({ status: 'SETTLED', outcomeCode: null,
        result: { fileId: id, checksum: sha256, mime: 'image/png', size: intent.totalSize } });
      expect(await db.aISpendLog.count({ where: { organizationId } })).toBe(1);
      expect(await db.file.count({ where: { organizationId } })).toBe(1);
    } finally {
      await db.organization.deleteMany({ where: { id: organizationId } });
      await db.$disconnect();
    }
  });

  it('fences claims, scopes Drive intents, protects replay from legacy cleanup, and creates one verified File', async () => {
    const db = getTestPrisma(inject('dbUrl')) as PrismaService;
    const ledger = new MultipartUploadRepository({ model: db } as PrismaRepository<'multipartUpload'>, db);
    const keep = new RetentionRepository(db);
    const organizationId = randomUUID();
    const otherOrg = randomUUID();
    const actorId = randomUUID();

    try {
      await db.organization.createMany({
        data: [
          { id: organizationId, name: 'Drive upload test organization' },
          { id: otherOrg, name: 'Other organization' },
        ],
      });
      const config = await db.storageProviderConfig.create({
        data: {
          organizationId, name: 'Drive', type: 'GOOGLE_DRIVE', accountFingerprint: DRIVE_CONNECTION_KEY,
          bucket: 'private-root', credentials: 'encrypted-fixture', lastHealthCheck: new Date(), quotaBytes: 1200n,
        },
      });
      const scope = { organizationId, actorId, uploadId: randomUUID() };
      const input = {
        key: 'generated-drive-id', storageConfigId: config.id, rootId: 'private-root',
        requestHash: 'b'.repeat(64), receiptMarker: 'c'.repeat(64), fileName: 'asset.png',
        fileHash: sha256, expectedMime: 'image/png', totalSize: 1000,
      };

      const [one, two] = await Promise.all([
        ledger.reserveDriveIntent(scope, input),
        ledger.reserveDriveIntent(scope, { ...input, key: 'other-generated-drive-id' }),
      ]);
      expect(two).toEqual(one);
      expect(one).toMatchObject({ state: 'reserved', provider: 'GOOGLE_DRIVE', actorId, rootId: input.rootId, nextByte: 0 });
      await expect(ledger.reserveDriveIntent({ ...scope, actorId: randomUUID() }, input))
        .rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_COMMAND_CONFLICT' } });
      await expect(ledger.reserveDriveIntent(scope, { ...input, totalSize: 10 }))
        .rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_COMMAND_CONFLICT' } });
      await expect(ledger.reserveDriveIntent({ ...scope, organizationId: otherOrg }, input))
        .rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_ROOT_CHANGED' } });
      await expect(ledger.reserveDriveIntent({ ...scope, uploadId: randomUUID() }, { ...input, key: one.key }))
        .rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_FILE_ID_CONFLICT' } });
      await expect(ledger.reserveDriveIntent({ ...scope, uploadId: randomUUID() }, { ...input, key: 'second-drive-id' }))
        .rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_QUOTA_LIMIT' } });
      expect(await ledger.findByUploadId(organizationId, scope.uploadId)).toBeNull();
      expect(await ledger.findByKey(organizationId, one.key)).toBeNull();
      expect(await ledger.findDriveIntent({ ...scope, actorId: randomUUID() })).toBeNull();

      const claimA = randomUUID();
      const claimB = randomUUID();
      const [a, b] = await Promise.all([
        ledger.claimDriveIntent(scope, claimA, claimDeadline()),
        ledger.claimDriveIntent(scope, claimB, claimDeadline()),
      ]);
      expect([a, b].filter(Boolean)).toHaveLength(1);
      const active = a ? claimA : claimB;
      const stale = a ? claimB : claimA;
      await expect(ledger.releaseDriveIntent(scope, stale, { state: 'unknown' }))
        .rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_CLAIM_LOST' } });
      await expect(ledger.commitDriveProgress(scope, active, {
        state: 'uploading', secretSessionCiphertext: 'plaintext-session',
      })).rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_PROGRESS_INVALID' } });
      await ledger.commitDriveProgress(scope, active, { state: 'unknown', secretSessionCiphertext: 'v2:' + 'a'.repeat(45) });
      await ledger.releaseDriveIntent(scope, active, { state: 'uploading', nextByte: 500 });
      const midway = await ledger.claimDriveIntent(scope, stale, claimDeadline());
      expect(midway).toMatchObject({ claimId: stale, nextByte: 500 });
      expect(await ledger.cleanupStale(new Date(Date.now() + 1000))).toEqual([]);
      expect(await keep.deleteIncompleteMultipartUploadsOlderThan(new Date(Date.now() + 1000))).toBe(0);

      const receipt = {
        fileId: one.key, size: input.totalSize, version: '7', mime: input.expectedMime,
        sha256, locator: formatDriveOriginalLocator(one.key, '7', input.totalSize, sha256),
      };
      await expect(ledger.finalizeDriveIntent(scope, active, receipt))
        .rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_CLAIM_LOST' } });
      await expect(ledger.finalizeDriveIntent(scope, stale, { ...receipt, sha256: 'd'.repeat(64) }))
        .rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_RECEIPT_MISMATCH' } });
      await db.storageProviderConfig.update({ where: { id: config.id }, data: { bucket: 'changed-root' } });
      await expect(ledger.finalizeDriveIntent(scope, stale, receipt))
        .rejects.toMatchObject({ response: { code: 'DRIVE_UPLOAD_ROOT_CHANGED' } });
      expect(await db.file.count({ where: { organizationId } })).toBe(0);
      await db.storageProviderConfig.update({ where: { id: config.id }, data: { bucket: input.rootId } });
      const [done, replay] = await Promise.all([
        ledger.finalizeDriveIntent(scope, stale, receipt),
        ledger.finalizeDriveIntent(scope, stale, receipt),
      ]);
      expect(replay.resultFileId).toBe(done.resultFileId);
      expect(done).toMatchObject({
        state: 'completed', nextByte: input.totalSize, claimId: null, resultVersion: '7', secretSessionCiphertext: null,
      });
      const [file] = await db.file.findMany({ where: { organizationId } });
      expect(file).toMatchObject({
        id: done.resultFileId, storageConfigId: config.id, path: receipt.locator, fileSize: receipt.size,
        type: 'image', metadata: { source: 'google-drive', uploadedById: actorId, sha256 },
      });
      await db.file.delete({ where: { id: file.id } });
      await expect(ledger.finalizeDriveIntent(scope, stale, receipt)).resolves.toMatchObject({ resultFileId: file.id });
      expect(await db.file.count({ where: { organizationId } })).toBe(0);

      await db.storageProviderConfig.update({ where: { id: config.id }, data: { quotaBytes: null } });
      const reservationCommands = Array.from({ length: 9 }, (_, index) => ({
        scope: { ...scope, uploadId: randomUUID() },
        input: { ...input, key: 'quota-file-' + index },
      }));
      const reservations = await Promise.allSettled(reservationCommands.map((command) =>
        ledger.reserveDriveIntent(command.scope, command.input)));
      expect(reservations.filter(({ status }) => status === 'fulfilled')).toHaveLength(8);
      expect(reservations.find(({ status }) => status === 'rejected')).toMatchObject({
        reason: { response: { code: 'DRIVE_UPLOAD_RESERVATION_LIMIT' } },
      });

      const [expired, unknown, uploading, claimed] = reservations.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : []);
      const createdAt = new Date(Date.now() - 31 * 60 * 1000);
      await db.multipartUpload.updateMany({
        where: { id: { in: [expired.id, unknown.id, uploading.id, claimed.id] } }, data: { createdAt },
      });
      await db.multipartUpload.update({ where: { id: unknown.id }, data: { state: 'unknown' } });
      await db.multipartUpload.update({ where: { id: uploading.id }, data: { state: 'uploading' } });
      await ledger.claimDriveIntent({ ...scope, uploadId: claimed.uploadId }, randomUUID(), claimDeadline());

      const next = { ...scope, uploadId: randomUUID() };
      await expect(ledger.reserveDriveIntent(next, { ...input, key: 'after-expiration' }))
        .resolves.toMatchObject({ state: 'reserved' });
      const expiredCommand = reservationCommands.find((command) => command.scope.uploadId === expired.uploadId)!;
      await expect(ledger.reserveDriveIntent(expiredCommand.scope, expiredCommand.input))
        .resolves.toMatchObject({ id: expired.id, key: expired.key, state: 'failed', nextByte: 0, claimId: null });
      await expect(ledger.claimDriveIntent(expiredCommand.scope, randomUUID(), claimDeadline())).resolves.toBeNull();
      expect(await db.multipartUpload.findUnique({ where: { id: unknown.id } })).toMatchObject({ state: 'unknown' });
      expect(await db.multipartUpload.findUnique({ where: { id: uploading.id } })).toMatchObject({ state: 'uploading' });
      expect(await db.multipartUpload.findUnique({ where: { id: claimed.id } })).toMatchObject({ state: 'reserved' });

    } finally {
      await db.organization.deleteMany({ where: { id: { in: [organizationId, otherOrg] } } });
      await db.$disconnect();
    }
  });
});
