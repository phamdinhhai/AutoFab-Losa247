import { createHash, randomUUID } from 'node:crypto';
import { inject, vi } from 'vitest';
import { getTestPrisma } from '../../../testing/test-db';
import type { FileService } from '../file/file.service';
import type { GroupDistributionService } from '../group-distribution/group-distribution.service';
import type { PrismaService } from '../prisma.service';
import { DRIVE_CONNECTION_KEY } from '../storage/storage.repository';
import { ContentDraftRepository } from './content-draft.repository';
import { ContentDraftService } from './content-draft.service';

describe('Canonical text Drive snapshot projection (PostgreSQL)', () => {
  it('saves and reviews while Drive is down, coalesces idle saves, and fences the retry receipt', async () => {
    const prisma = getTestPrisma(inject('dbUrl')) as PrismaService;
    const org = randomUUID();
    const disconnectedOrg = randomUUID();
    const producer = randomUUID();
    const reviewer = randomUUID();
    const drafts = new ContentDraftService(new ContentDraftRepository(prisma),
      {} as FileService, { lockActiveDraftTarget: async () => null } as unknown as GroupDistributionService);
    vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    vi.stubEnv('DRIVE_MANAGED_PILOT_ORGANIZATION_ID', org);

    try {
      await prisma.organization.createMany({ data: [{ id: org, name: 'Drive workspace' }, { id: disconnectedOrg, name: 'Standalone' }] });
      const draft = await drafts.create(org, producer, randomUUID(), { content: 'Bản nháp đầu tiên' });
      expect(draft.driveSnapshots).toEqual([expect.objectContaining({ kind: 'SAVED', status: 'PENDING' })]);
      const connection = await prisma.storageProviderConfig.create({
        data: {
          organizationId: org, name: 'Drive', type: 'GOOGLE_DRIVE', accountFingerprint: DRIVE_CONNECTION_KEY,
          bucket: 'private-root', credentials: 'opaque-test-grant', lastHealthCheck: new Date(), lastHealthError: 'DRIVE_UNAVAILABLE',
        },
      });
      const material = 'Tiếng Việt 😀\nExact UTF-8 text\n';
      const second = await drafts.save(org, draft.id, 1, { content: material }, producer);
      expect(second.driveSnapshots).toEqual([expect.objectContaining({ kind: 'SAVED', status: 'PENDING' })]);
      const target = await drafts.createManualTarget(org, reviewer, {
        name: 'Manual destination', url: 'https://example.test/queue', kind: 'MANUAL',
      });
      const review = await drafts.submitReview(org, draft.id, producer, { revision: 2, commandId: randomUUID(), targetId: target.id });
      await drafts.decideReview(org, draft.id, review.id, reviewer, { decision: 'APPROVE' });
      await drafts.reportManualReceipt(org, draft.id, review.id, reviewer, 'https://example.test/already-posted');

      await drafts.save(org, draft.id, 2, { content: 'Bản nháp kế tiếp' }, producer);
      await drafts.create(disconnectedOrg, producer, randomUUID(), { content: 'Standalone draft' });
      const rows = await prisma.contentDraftDriveSnapshot.findMany({ orderBy: [{ revision: 'asc' }, { kind: 'asc' }] });
      expect(rows.map(({ revision, kind, status }) => [revision, kind, status])).toEqual([
        [1, 'SAVED', 'SUPERSEDED'], [2, 'SAVED', 'SUPERSEDED'], [2, 'SUBMITTED', 'PENDING'],
        [2, 'APPROVED', 'PENDING'], [2, 'PUBLISHED', 'PENDING'], [3, 'SAVED', 'PENDING'],
      ]);
      const approval = rows.find(({ kind }) => kind === 'APPROVED')!;
      const now = new Date();
      expect((await drafts.listPendingDriveSnapshots(org, now, 20)).map(({ id }) => id)).toContain(approval.id);
      await expect(drafts.listPendingDriveSnapshots(disconnectedOrg, now, 20)).resolves.toEqual([]);
      const claimA = randomUUID();
      const claimB = randomUUID();
      const lease = new Date(now.getTime() + 30_000);
      const [a, b] = await Promise.all([
        drafts.claimDriveSnapshot(approval.id, claimA, now, lease),
        drafts.claimDriveSnapshot(approval.id, claimB, now, lease),
      ]);
      expect([a, b].filter(Boolean)).toEqual([expect.objectContaining({
        name: draft.id + '-2-approved.txt', actorId: reviewer, text: material,
        kind: 'APPROVED', sha256: createHash('sha256').update(material, 'utf8').digest('hex'),
      })]);
      const claim = a ? claimA : claimB;
      const stale = a ? claimB : claimA;
      const retryAt = new Date(Date.now() + 1000);
      await expect(drafts.retryDriveSnapshot(approval.id, stale, 'DRIVE_UNAVAILABLE', retryAt)).resolves.toBe(false);
      await expect(drafts.retryDriveSnapshot(approval.id, claim, 'DRIVE_UNAVAILABLE', retryAt)).resolves.toBe(true);
      await expect(drafts.claimDriveSnapshot(approval.id, stale, now, lease)).resolves.toBeNull();
      await expect(drafts.claimDriveSnapshot(approval.id, stale, retryAt, lease)).resolves.toMatchObject({ text: material, attempts: 2 });

      const receipt = { storageConfigId: connection.id, rootId: 'private-root', fileId: 'drive-approval-receipt', version: '1', sha256: approval.sha256 };
      await expect(drafts.finishDriveSnapshot(approval.id, claim, receipt)).resolves.toBe(false);
      await expect(drafts.finishDriveSnapshot(approval.id, stale, { ...receipt, sha256: 'a'.repeat(64) })).resolves.toBe(false);
      await expect(drafts.finishDriveSnapshot(approval.id, stale, { ...receipt, rootId: 'different-root' })).resolves.toBe(false);
      await expect(drafts.finishDriveSnapshot(approval.id, stale, receipt)).resolves.toBe(false);
      await prisma.storageProviderConfig.update({ where: { id: connection.id }, data: { lastHealthError: null } });
      await expect(drafts.finishDriveSnapshot(approval.id, stale, receipt)).resolves.toBe(true);
      await expect(drafts.finishDriveSnapshot(approval.id, stale, receipt)).resolves.toBe(false);
      expect(await prisma.contentDraftDriveSnapshot.findUnique({ where: { id: approval.id } }))
        .toMatchObject({ status: 'READY', fileId: receipt.fileId, claimId: null });
      expect((await drafts.read(org, draft.id)).content).toBe('Bản nháp kế tiếp');
    } finally {
      vi.unstubAllEnvs();
      await prisma.organization.deleteMany({ where: { id: { in: [org, disconnectedOrg] } } });
      await prisma.$disconnect();
    }
  }, 20_000);
});
