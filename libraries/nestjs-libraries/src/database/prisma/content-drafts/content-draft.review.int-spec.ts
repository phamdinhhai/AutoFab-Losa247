
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inject, vi } from 'vitest';
import { getTestPrisma } from '../../../testing/test-db';
import { FileRepository } from '../file/file.repository';
import { FileService } from '../file/file.service';
import { GroupDistributionRepository } from '../group-distribution/group-distribution.repository';
import { GroupDistributionService } from '../group-distribution/group-distribution.service';
import type { PrismaService } from '../prisma.service';
import type { StorageService } from '../storage/storage.service';
import { ContentDraftRepository } from './content-draft.repository';
import { ContentDraftService } from './content-draft.service';

describe('Canonical ContentDraft review and custody (PostgreSQL)', () => {
  it('binds ordered originals and target to an independent review, preserving a manual receipt and historical references', async () => {
    const prisma = getTestPrisma(inject('dbUrl'));
    const db = { model: prisma };
    const orgId = randomUUID();
    const otherOrgId = randomUUID();
    const author = randomUUID();
    const reviewer = randomUUID();
    const removeFile = vi.fn();
    const boundReader = vi.fn(async (path: string) => createReadStream(path));
    const getAdapter = vi.fn(async () => ({ readFileStream: boundReader, removeFile }));
    const fileRepo = new FileRepository(db as never, db as never);
    const storage = {
      resolveAdapterForFolder: async () => ({ readFileStream: async (path: string) => createReadStream(path), removeFile }),
      getAdapter,
    } as unknown as StorageService;
    const files = new FileService(fileRepo, storage);
    const groups = new GroupDistributionService(new GroupDistributionRepository(db as never, db as never, db as never), null!, null!, null!);
    const drafts = new ContentDraftService(new ContentDraftRepository(prisma as PrismaService), files, groups);
    const temporary = await mkdtemp(join(tmpdir(), 'postmill-draft-review-'));

    try {
      await prisma.organization.createMany({ data: [
        { id: orgId, name: 'Content draft review fixture' },
        { id: otherOrgId, name: 'Separate tenant fixture' },
      ] });
      const pngPath = join(temporary, 'notice.png');
      const videoPath = join(temporary, 'demo.mp4');
      const unsupportedPath = join(temporary, 'fake.png');
      await Promise.all([
        copyFile(new URL('../../../../../../e2e/fixtures/asymmetric-8x2.png', import.meta.url), pngPath),
        copyFile(new URL('../../../../../../e2e/fixtures/motion.mp4', import.meta.url), videoPath),
        writeFile(unsupportedPath, 'plain text masquerading as PNG'),
      ]);
      const originalPhoto = await readFile(pngPath);
      const originalVideo = await readFile(videoPath);
      const fileId = randomUUID();
      const videoId = randomUUID();
      const foreignId = randomUUID();
      const invalidId = randomUUID();
      await prisma.file.createMany({ data: [
        { id: fileId, organizationId: orgId, name: 'notice.png', path: pngPath, fileSize: originalPhoto.length },
        { id: videoId, organizationId: orgId, name: 'demo.mp4', path: videoPath, fileSize: originalVideo.length, type: 'video',
          storageConfigId: 'recorded-connection' },
        { id: foreignId, organizationId: otherOrgId, name: 'foreign.png', path: pngPath, fileSize: originalPhoto.length },
        { id: invalidId, organizationId: orgId, name: 'fake.png', path: unsupportedPath },
      ] });
      const attachmentIds = [videoId, fileId];
      const commandId = randomUUID();
      const [draft, replay] = await Promise.all([
        drafts.create(orgId, author, commandId, { content: 'Original text', attachmentIds }),
        drafts.create(orgId, author, commandId, { content: 'Original text', attachmentIds }),
      ]);
      expect(replay.id).toBe(draft.id);
      expect(draft.attachments.map(({ fileId }) => fileId)).toEqual(attachmentIds);
      expect(draft.attachments[1].path).toMatch(/^\/content-drafts\/[^/]+\/attachments\//);
      expect(draft.attachments[1].checksum).toBe(createHash('sha256').update(originalPhoto).digest('hex'));
      expect(getAdapter).toHaveBeenCalledWith('recorded-connection', orgId);
      expect(boundReader).toHaveBeenCalledWith(videoPath);
      await expect(drafts.create(orgId, author, commandId, { content: 'Original text', attachmentIds: [fileId, videoId] }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_COMMAND_CONFLICT' } });
      await expect(drafts.save(orgId, draft.id, 1, { content: 'Other tenant', attachmentIds: [foreignId] }, author))
        .rejects.toMatchObject({ response: { code: 'DRAFT_ATTACHMENT_NOT_FOUND' } });
      await expect(drafts.save(orgId, draft.id, 1, { content: 'Invalid MIME', attachmentIds: [invalidId] }, author))
        .rejects.toMatchObject({ response: { code: 'DRAFT_ATTACHMENT_UNSUPPORTED' } });
      await expect(files.deleteFile(orgId, fileId)).rejects.toMatchObject({ response: { code: 'FILE_REFERENCED_BY_DRAFT' } });
      expect(removeFile).not.toHaveBeenCalled();

      const target = await drafts.createManualTarget(orgId, author, { kind: 'MANUAL', name: 'Pilot site', url: 'https://example.test/announcements' });
      const group = await drafts.createManualTarget(orgId, author, { kind: 'FACEBOOK_GROUP', name: 'Pilot community', url: 'https://m.facebook.com/groups/pilot.community/?ref=share' });
      await expect(drafts.createManualTarget(orgId, author, { kind: 'FACEBOOK_GROUP', name: 'Same group', url: 'https://www.facebook.com/groups/pilot.community' }))
        .resolves.toMatchObject({ id: group.id });
      expect(await prisma.groupDistributionTarget.count({ where: { organizationId: orgId } })).toBe(1);

      const editorial = await drafts.submitReview(orgId, draft.id, author, { revision: 1, commandId: randomUUID() });
      await expect(drafts.decideReview(orgId, draft.id, editorial.id, author, { decision: 'APPROVE' }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER' } });
      await expect(drafts.decideReview(orgId, draft.id, editorial.id, reviewer, { decision: 'APPROVE' }))
        .resolves.toMatchObject({ handoffState: 'NOT_READY' });
      await expect(drafts.reportManualReceipt(orgId, draft.id, editorial.id, reviewer, 'https://example.test/publication'))
        .rejects.toMatchObject({ response: { code: 'DRAFT_TARGET_APPROVAL_REQUIRED' } });

      const submit = { revision: 1, commandId: randomUUID(), targetId: target.id };
      const [first, duplicate] = await Promise.all([
        drafts.submitReview(orgId, draft.id, author, submit),
        drafts.submitReview(orgId, draft.id, author, submit),
      ]);
      expect(duplicate.id).toBe(first.id);
      await expect(drafts.submitReview(orgId, draft.id, reviewer, submit))
        .rejects.toMatchObject({ response: { code: 'DRAFT_COMMAND_CONFLICT' } });
      await expect(drafts.submitReview(orgId, draft.id, author, { ...submit, commandId: randomUUID() }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_ALREADY_SUBMITTED' } });
      await expect(drafts.decideReview(otherOrgId, draft.id, first.id, reviewer, { decision: 'APPROVE' }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_NOT_FOUND' } });
      const changeRequest = { decision: 'REQUEST_CHANGES' as const, reason: 'Replace the inaccessible video', changeTarget: `file:${videoId}` };
      await expect(drafts.decideReview(orgId, draft.id, first.id, reviewer, { ...changeRequest, changeTarget: `file:${foreignId}` }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_CHANGE_TARGET_INVALID' } });
      await expect(drafts.decideReview(orgId, draft.id, first.id, reviewer, { decision: 'APPROVE', changeTarget: 'caption' }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_CHANGE_TARGET_INVALID' } });
      await rm(videoPath);
      const feedback = await drafts.decideReview(orgId, draft.id, first.id, reviewer, changeRequest);
      expect(feedback).toMatchObject({ status: 'CHANGES_REQUESTED', reason: changeRequest.reason, changeTarget: changeRequest.changeTarget });
      await expect(drafts.decideReview(orgId, draft.id, first.id, reviewer, changeRequest)).resolves.toEqual(feedback);
      await expect(drafts.decideReview(orgId, draft.id, first.id, reviewer, { ...changeRequest, changeTarget: 'caption' }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_NOT_PENDING' } });
      await writeFile(videoPath, originalVideo);
      const saved = await drafts.save(orgId, draft.id, 1, { content: 'Updated text', attachmentIds: [fileId, videoId] }, author);
      expect(saved.revision).toBe(2);
      expect(saved.attachments.map(({ fileId }) => fileId)).toEqual([fileId, videoId]);
      const next = await drafts.submitReview(orgId, draft.id, author, { ...submit, revision: 2, commandId: randomUUID() });
      expect(next.materialHash).not.toBe(first.materialHash);

      const modified = Buffer.from(originalPhoto);
      modified[modified.length - 1] ^= 1;
      await writeFile(pngPath, modified);
      await expect(drafts.decideReview(orgId, draft.id, next.id, reviewer, { decision: 'APPROVE' }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_ATTACHMENT_BYTES_CHANGED' } });
      await writeFile(pngPath, originalPhoto);

      const approved = await drafts.decideReview(orgId, draft.id, next.id, reviewer, { decision: 'APPROVE' });
      expect(approved).toMatchObject({ handoffState: 'READY', status: 'APPROVED', content: 'Updated text' });
      await expect(drafts.readHandoff(orgId, draft.id, next.id)).resolves.toMatchObject({ handoffState: 'READY', content: 'Updated text' });
      const download = await drafts.downloadReviewAttachment(orgId, draft.id, next.id, videoId);
      const modifiedVideo = Buffer.from(originalVideo);
      modifiedVideo[modifiedVideo.length - 1] ^= 1;
      await writeFile(videoPath, modifiedVideo);
      const chunks: Buffer[] = [];
      for await (const chunk of download.stream) chunks.push(chunk);
      expect(Buffer.concat(chunks).equals(originalVideo)).toBe(true);
      await expect(drafts.downloadReviewAttachment(orgId, draft.id, next.id, videoId))
        .rejects.toMatchObject({ response: { code: 'DRAFT_ATTACHMENT_BYTES_CHANGED' } });
      await writeFile(videoPath, originalVideo);
      await expect(drafts.downloadReviewAttachment(otherOrgId, draft.id, next.id, videoId))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_NOT_FOUND' } });

      const groupApproval = await drafts.submitReview(orgId, draft.id, author, { revision: 2, commandId: randomUUID(), targetId: group.id });
      await drafts.decideReview(orgId, draft.id, groupApproval.id, reviewer, { decision: 'APPROVE' });
      await prisma.groupDistributionTarget.update({ where: { id: group.id }, data: { active: false } });
      await expect(drafts.readHandoff(orgId, draft.id, groupApproval.id))
        .rejects.toMatchObject({ response: { code: 'DRAFT_TARGET_CHANGED' } });
      await expect(drafts.reportManualReceipt(orgId, draft.id, groupApproval.id, reviewer, 'https://example.test/group-post'))
        .rejects.toMatchObject({ response: { code: 'DRAFT_TARGET_CHANGED' } });

      const receiptUrl = 'https://example.test/publication';
      const reported = await drafts.reportManualReceipt(orgId, draft.id, next.id, reviewer, receiptUrl);
      expect(reported).toMatchObject({ handoffState: 'MANUAL_REPORTED', receipt: { status: 'MANUAL_REPORTED', url: receiptUrl } });
      await expect(drafts.reportManualReceipt(orgId, draft.id, next.id, reviewer, receiptUrl)).resolves.toEqual(reported);
      await expect(drafts.reportManualReceipt(orgId, draft.id, next.id, reviewer, 'https://example.test/wrong'))
        .rejects.toMatchObject({ response: { code: 'DRAFT_RECEIPT_CONFLICT' } });

      await drafts.save(orgId, draft.id, 2, { content: 'Third text', attachmentIds: [] }, author);
      const { items } = await drafts.reviews(orgId, draft.id, 0);
      expect(items.find(({ id }) => id === groupApproval.id)).toMatchObject({ status: 'INVALIDATED', handoffState: 'NOT_READY' });
      expect(items.find(({ id }) => id === next.id)).toMatchObject({ receipt: reported.receipt, content: 'Updated text' });
      const earlierReview = items.find(({ id }) => id === first.id);
      expect(earlierReview?.attachments.map(({ fileId }) => fileId)).toEqual(attachmentIds);
      expect(earlierReview?.changeTarget).toBe(changeRequest.changeTarget);
      const changesQueue = await drafts.reviews(orgId, undefined, 0, 'CHANGES_REQUESTED');
      expect(changesQueue.items.map(({ id }) => id)).toEqual([first.id]);
      expect((await drafts.reviews(otherOrgId, undefined, 0, 'CHANGES_REQUESTED')).items).toEqual([]);
      const versions = await drafts.versions(orgId, draft.id, 0);
      expect(versions.items.map(({ revision }) => revision)).toEqual([3, 2, 1]);
      expect(versions.items[2].content).toBe('Original text');
      expect(versions.items[0].attachments).toEqual([]);
      const historical = await drafts.downloadVersionAttachment(orgId, draft.id, 1, videoId);
      const historicalChunks: Buffer[] = [];
      for await (const chunk of historical.stream) historicalChunks.push(chunk);
      expect(Buffer.concat(historicalChunks).equals(originalVideo)).toBe(true);
      await expect(drafts.downloadVersionAttachment(otherOrgId, draft.id, 1, videoId))
        .rejects.toMatchObject({ response: { code: 'DRAFT_VERSION_NOT_FOUND' } });
      await expect(files.deleteFile(orgId, videoId)).rejects.toMatchObject({ response: { code: 'FILE_REFERENCED_BY_DRAFT' } });
    } finally {
      await prisma.contentDraft.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
      await prisma.$disconnect();
      await rm(temporary, { recursive: true, force: true });
    }
  }, 20_000);
});
