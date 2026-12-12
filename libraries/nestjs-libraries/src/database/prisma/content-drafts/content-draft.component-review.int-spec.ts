import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inject } from 'vitest';
import { getTestPrisma } from '../../../testing/test-db';
import { CampaignItemRepository } from '../campaigns/campaign-item.repository';
import { FileRepository } from '../file/file.repository';
import { FileService } from '../file/file.service';
import { GroupDistributionService } from '../group-distribution/group-distribution.service';
import type { PrismaService } from '../prisma.service';
import type { StorageService } from '../storage/storage.service';
import { ContentDraftRepository } from './content-draft.repository';
import { ContentDraftService } from './content-draft.service';

describe('Human component submissions (PostgreSQL)', () => {
  it('revises only the returned slot, preserves sibling approvals, and gates exact planned release material', async () => {
    const prisma = getTestPrisma(inject('dbUrl')) as PrismaService;
    const db = { model: prisma };
    const org = randomUUID();
    const otherOrg = randomUUID();
    const writer = randomUUID();
    const captionEditor = randomUUID();
    const creator = randomUUID();
    const reviewer = randomUUID();
    const plan = new CampaignItemRepository(db as never, db as never, prisma);
    const storage = {
      resolveAdapterForFolder: async () => ({ readFileStream: async (path: string) => createReadStream(path) }),
    } as unknown as StorageService;
    const files = new FileService(new FileRepository(db as never, db as never), storage);
    const groups = { lockActiveDraftTarget: async () => null } as unknown as GroupDistributionService;
    const drafts = new ContentDraftService(new ContentDraftRepository(prisma), files, groups);
    const temp = await mkdtemp(join(tmpdir(), 'losa-component-review-'));

    try {
      await prisma.organization.createMany({ data: [{ id: org, name: 'Plan fixture' }, { id: otherOrg, name: 'Other' }] });
      await prisma.user.createMany({ data: [writer, creator, reviewer, captionEditor].map((id) => ({
        id, email: id + '@example.invalid', providerName: 'LOCAL', activated: true,
      })) });
      await prisma.userOrganization.createMany({ data: [writer, creator, reviewer, captionEditor].map((userId) => ({ userId, organizationId: org })) });
      const campaign = await prisma.campaign.create({ data: { organizationId: org, name: 'Campaign' } });
      const item = await plan.createFacebookPlan(org, campaign.id, writer, randomUUID(), 'Managed release');
      const captionSlot = { id: randomUUID(), role: 'TEXT', required: true, position: 0, assignment: 'HUMAN', assigneeUserId: writer } as const;
      const imageSlot = { id: randomUUID(), role: 'IMAGE', required: true, position: 1, assignment: 'HUMAN', assigneeUserId: creator } as const;
      const slots = [captionSlot, imageSlot];
      await plan.replaceFacebookPlan(org, campaign.id, item.id, item.planningRevision, slots);
      const originalPath = join(temp, 'original.png');
      const newPath = join(temp, 'replacement.png');
      await copyFile(new URL('../../../../../../e2e/fixtures/asymmetric-8x2.png', import.meta.url), originalPath);
      await copyFile(new URL('../../../../../../e2e/fixtures/asymmetric-8x2.png', import.meta.url), newPath);
      const bytes = await readFile(originalPath);
      const firstFile = await prisma.file.create({
        data: {
          organizationId: org, path: originalPath, name: 'original.png', fileSize: bytes.length,
          metadata: { uploadedById: creator },
        },
      });
      const secondFile = await prisma.file.create({
        data: {
          organizationId: org, path: newPath, name: 'replacement.png', fileSize: bytes.length,
          metadata: { uploadedById: creator },
        },
      });
      const draft = await drafts.create(org, writer, randomUUID(), {
        campaignId: campaign.id, plannedItemId: item.id, content: 'Initial placeholder', attachmentIds: [firstFile.id],
      });
      expect(draft).toMatchObject({ plannedItemId: item.id, componentReviewRequired: true });
      const edited = await drafts.save(org, draft.id, draft.revision, {
        campaignId: campaign.id, content: 'Original caption',
      }, captionEditor);
      const attachmentEdit = await drafts.save(org, draft.id, edited.revision, {
        campaignId: campaign.id, content: 'Original caption', attachmentIds: [firstFile.id],
      }, creator);
      const initialRevision = attachmentEdit.revision;
      expect(await prisma.contentDraft.findUnique({ where: { id: draft.id } })).toMatchObject({
        captionEditedById: captionEditor, lastEditedById: creator,
      });
      const target = await drafts.createManualTarget(org, reviewer, {
        name: 'Manual target', kind: 'MANUAL', url: 'https://example.test/publish',
      });
      const release = (revision: number) => drafts.submitReview(org, draft.id, writer, {
        revision, commandId: randomUUID(), targetId: target.id,
      });
      await expect(release(initialRevision)).rejects.toMatchObject({ response: { code: 'PLAN_SLOT_REVIEW_REQUIRED' } });
      const captionCommand = { revision: initialRevision, commandId: randomUUID() };
      const caption = await drafts.submitComponentReview(org, draft.id, captionSlot.id, writer, captionCommand);
      await expect(drafts.submitComponentReview(org, draft.id, captionSlot.id, writer, captionCommand)).resolves.toEqual(caption);
      await expect(drafts.submitComponentReview(org, draft.id, captionSlot.id, creator, captionCommand))
        .rejects.toMatchObject({ response: { code: 'DRAFT_COMMAND_CONFLICT' } });
      await expect(drafts.submitComponentReview(otherOrg, draft.id, captionSlot.id, writer, captionCommand)).rejects.toMatchObject({ status: 404 });
      await expect(drafts.decideReview(org, draft.id, caption.id, writer, { decision: 'APPROVE' })).rejects.toMatchObject({ status: 403 });
      expect(caption.component?.materialActorId).toBe(captionEditor);
      await expect(drafts.decideReview(org, draft.id, caption.id, captionEditor, { decision: 'APPROVE' }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER' } });
      await drafts.decideReview(org, draft.id, caption.id, reviewer, { decision: 'APPROVE' });

      const imageCommand = { revision: initialRevision, commandId: randomUUID(), fileId: firstFile.id };
      await expect(drafts.submitComponentReview(org, draft.id, imageSlot.id, writer, imageCommand)).rejects.toMatchObject({ status: 403 });
      const attempts = await Promise.allSettled([
        drafts.submitComponentReview(org, draft.id, imageSlot.id, creator, imageCommand),
        drafts.submitComponentReview(org, draft.id, imageSlot.id, creator, { ...imageCommand, commandId: randomUUID() }),
      ]);
      const winner = attempts.find((result) => result.status === 'fulfilled');
      if (winner?.status !== 'fulfilled') throw new Error('No component was submitted');
      const image = winner.value;
      expect(attempts.find(({ status }) => status === 'rejected')).toMatchObject({
        reason: { response: { code: 'PLAN_SLOT_SELECTION_CHANGED' } },
      });
      expect(image).toMatchObject({
        component: { plannedItemId: item.id, slotId: imageSlot.id, role: 'IMAGE', submittedVia: 'HUMAN', materialActorId: creator },
        attachments: [{ fileId: firstFile.id, checksum: createHash('sha256').update(bytes).digest('hex') }],
      });
      await expect(drafts.decideReview(org, draft.id, image.id, creator, { decision: 'APPROVE' })).rejects.toMatchObject({ status: 403 });
      await expect(drafts.readHandoff(org, draft.id, image.id)).rejects.toMatchObject({ response: { code: 'DRAFT_TARGET_APPROVAL_REQUIRED' } });
      await drafts.decideReview(org, draft.id, image.id, reviewer, { decision: 'REQUEST_CHANGES', reason: 'Replace only the image' });

      const revised = await drafts.save(org, draft.id, initialRevision, {
        campaignId: campaign.id, content: 'Original caption', attachmentIds: [secondFile.id],
      }, creator);
      let currentPlan = await plan.findFacebookPlan(org, campaign.id, item.id);
      expect(currentPlan.componentSlots[0]).toMatchObject({ selectedReviewId: caption.id, selectedReview: { status: 'APPROVED' } });
      expect(currentPlan.componentSlots[1]).toMatchObject({ selectedReviewId: image.id, selectedReview: { status: 'CHANGES_REQUESTED' } });
      const imageRevision = { revision: revised.revision, commandId: randomUUID(), fileId: secondFile.id };
      await expect(drafts.submitComponentReview(org, draft.id, imageSlot.id, creator, imageRevision))
        .rejects.toMatchObject({ response: { code: 'PLAN_SLOT_SELECTION_CHANGED' } });
      const replacement = await drafts.submitComponentReview(org, draft.id, imageSlot.id, creator, {
        ...imageRevision, expectedPreviousReviewId: image.id,
      });
      expect(replacement.component?.previousReviewId).toBe(image.id);
      const changed = await drafts.reviews(org, draft.id, 0, 'CHANGES_REQUESTED');
      expect(changed.items).toEqual([expect.objectContaining({ id: image.id, reason: 'Replace only the image' })]);
      await drafts.decideReview(org, draft.id, replacement.id, reviewer, { decision: 'APPROVE' });

      const firstRelease = await release(revised.revision);
      await expect(drafts.decideReview(org, draft.id, firstRelease.id, captionEditor, { decision: 'APPROVE' }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER' } });
      await drafts.decideReview(org, draft.id, firstRelease.id, reviewer, { decision: 'APPROVE' });
      await expect(drafts.readHandoff(org, draft.id, firstRelease.id))
        .resolves.toMatchObject({ handoffState: 'READY', attachments: [{ fileId: secondFile.id }] });

      currentPlan = await plan.findFacebookPlan(org, campaign.id, item.id);
      const optional = { ...imageSlot, id: randomUUID(), position: 2, required: false };
      await plan.replaceFacebookPlan(org, campaign.id, item.id, currentPlan.planningRevision, [...slots, optional]);
      await expect(drafts.readHandoff(org, draft.id, firstRelease.id)).rejects.toMatchObject({ status: 409 });
      const addedRelease = await release(revised.revision);
      currentPlan = await plan.findFacebookPlan(org, campaign.id, item.id);
      await plan.replaceFacebookPlan(org, campaign.id, item.id, currentPlan.planningRevision, slots);
      await expect(drafts.decideReview(org, draft.id, addedRelease.id, reviewer, { decision: 'APPROVE' }))
        .rejects.toMatchObject({ status: 409 });
      const secondRelease = await release(revised.revision);
      expect(secondRelease.id).not.toBe(firstRelease.id);
      await expect(release(revised.revision)).rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_ALREADY_SUBMITTED' } });
      await drafts.decideReview(org, draft.id, secondRelease.id, reviewer, { decision: 'APPROVE' });
      await expect(drafts.reportManualReceipt(org, draft.id, secondRelease.id, reviewer, 'https://example.test/post'))
        .resolves.toMatchObject({ receipt: { status: 'MANUAL_REPORTED' } });

      currentPlan = await plan.findFacebookPlan(org, campaign.id, item.id);
      await plan.replaceFacebookPlan(org, campaign.id, item.id, currentPlan.planningRevision, []);
      await expect(release(revised.revision)).rejects.toMatchObject({ response: { code: 'PLAN_SLOT_MATERIAL_UNCOVERED' } });
    } finally {
      await prisma.campaignItem.deleteMany({ where: { organizationId: org } });
      await prisma.contentDraft.deleteMany({ where: { organizationId: org } });
      await prisma.campaign.deleteMany({ where: { organizationId: org } });
      await prisma.organization.deleteMany({ where: { id: { in: [org, otherOrg] } } });
      await prisma.user.deleteMany({ where: { id: { in: [writer, creator, reviewer, captionEditor] } } });
      await prisma.$disconnect();
      await rm(temp, { recursive: true, force: true });
    }
  }, 20_000);
});
