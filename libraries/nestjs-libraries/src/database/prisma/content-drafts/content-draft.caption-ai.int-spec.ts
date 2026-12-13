import { createHash, randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { getTestPrisma } from '../../../testing/test-db';
import { CampaignItemRepository } from '../campaigns/campaign-item.repository';
import type { FileService } from '../file/file.service';
import type { GroupDistributionService } from '../group-distribution/group-distribution.service';
import type { PrismaService } from '../prisma.service';
import { ContentDraftRepository } from './content-draft.repository';
import { ContentDraftService } from './content-draft.service';

describe('Apply a settled AI caption (PostgreSQL)', () => {
  it('admits only a returned AI caption rework linked to the selected feedback', async () => {
    const prisma = getTestPrisma(inject('dbUrl')) as PrismaService;
    const organizationId = randomUUID();
    const actor = randomUUID();
    const reviewer = randomUUID();
    const slotId = randomUUID();
    let campaignId: string | undefined;
    const repository = new ContentDraftRepository(prisma);
    const draftService = new ContentDraftService(repository, {} as FileService, {} as GroupDistributionService);
    const db = { model: prisma };
    const plans = new CampaignItemRepository(db as never, db as never, prisma);
    try {
      await prisma.organization.create({ data: { id: organizationId, name: 'AI rework' } });
      await prisma.user.create({ data: { id: actor, email: actor + '@example.invalid', providerName: 'LOCAL', activated: true } });
      await prisma.userOrganization.create({ data: { userId: actor, organizationId } });
      const campaign = await prisma.campaign.create({ data: { organizationId, name: 'Caption rework campaign' } });
      campaignId = campaign.id;
      const plan = await plans.createFacebookPlan(organizationId, campaign.id, actor, randomUUID(), 'AI caption plan');
      await plans.replaceFacebookPlan(organizationId, campaign.id, plan.id, plan.planningRevision, [
        { id: slotId, role: 'TEXT', position: 0, required: true, assignment: 'AI', assigneeUserId: actor },
      ]);
      const originalFile = await prisma.file.create({ data: { organizationId, name: 'Original.png', path: '/fixtures/original.png' } });
      const attachment = {
        fileId: originalFile.id, name: originalFile.name, path: originalFile.path, mime: 'image/png', size: 4,
        checksum: createHash('sha256').update('original').digest('hex'),
      };
      const draft = await repository.create(organizationId, actor, randomUUID(), {
        content: 'Starting caption', campaignId: campaign.id, plannedItemId: plan.id, attachmentIds: [originalFile.id],
      }, [attachment], async () => {});
      const settled = async (revision: number, text: string, rework?: { slotId: string; reviewId: string; feedbackHash: string }) => {
        const now = new Date();
        const run = await prisma.aIExecution.create({ data: {
          organizationId, actorId: actor, commandId: randomUUID(), fenceToken: randomUUID(), providerRequestId: randomUUID(),
          requestHash: 'request-hash', operation: 'TEXT', task: rework ? 'AI_REWORK' : 'AI_REFINE',
          provider: 'openrouter', providerVersion: 'v1', providerConfigId: 'configured-provider', providerConfigAt: now,
          requestedModel: 'test/model', actualModel: 'test/model', promptVersion: 'seeded-prompt',
          quoteUsd: 0.01, costUsd: 0.004, expiresAt: now, settledAt: now, status: 'SETTLED',
          result: { text, draftId: draft.id, baseRevision: revision,
            context: { brandId: null, campaignId: campaign.id, briefId: null, ...(rework ? { rework } : {}) } },
        } });
        const caption = { campaignId: campaign.id, content: text, aiExecutionId: run.id };
        await expect(draftService.save(organizationId, draft.id, revision, { ...caption, attachmentIds: [] }, actor))
          .rejects.toMatchObject({ response: { code: 'DRAFT_AI_CAPTION_ATTACHMENTS_CHANGED' } });
        return draftService.save(organizationId, draft.id, revision, caption, actor);
      };
      const submit = (revision: number, expectedPreviousReviewId?: string) => draftService.submitComponentReview(
        organizationId, draft.id, slotId, actor, { revision, commandId: randomUUID(), expectedPreviousReviewId },
      );
      await expect(submit(draft.revision)).rejects.toMatchObject({ response: { code: 'PLAN_SLOT_AI_CAPTION_REQUIRED' } });
      const first = await settled(draft.revision, 'First AI caption');
      const review = await submit(first.revision);
      expect(review.component?.submittedVia).toBe('AI');
      await draftService.decideReview(organizationId, draft.id, review.id, reviewer, { decision: 'REQUEST_CHANGES', reason: 'Use the approved offer' });
      const { rework, reason, original } = await draftService.readCaptionReworkFeedback(organizationId, draft.id, slotId, review.id);
      expect({ reason, original }).toEqual({ reason: 'Use the approved offer', original: 'First AI caption' });
      await expect(draftService.assertCaptionReworkCurrent(organizationId, draft.id, first.revision, reviewer, rework))
        .rejects.toMatchObject({ response: { code: 'PLAN_SLOT_ASSIGNEE_REQUIRED' } });
      const generic = await settled(first.revision, 'Generic suggestion');
      await expect(submit(generic.revision, review.id)).rejects.toMatchObject({ response: { code: 'PLAN_AI_CAPTION_FEEDBACK_REQUIRED' } });
      const updated = await settled(generic.revision, 'Caption with the approved offer', rework);
      const replacement = await submit(updated.revision, review.id);
      expect(replacement.component).toMatchObject({ submittedVia: 'AI', previousReviewId: review.id });
      expect(replacement.captionProvenance?.rework).toEqual(rework);
      expect((await repository.findById(organizationId, draft.id))?.attachments).toEqual([attachment]);
      expect(await prisma.contentDraftFileReference.findMany({ where: { draftId: draft.id } }))
        .toEqual([{ draftId: draft.id, fileId: originalFile.id }]);
      await expect(draftService.assertCaptionReworkCurrent(organizationId, draft.id, updated.revision, actor, rework))
        .rejects.toMatchObject({ response: { code: 'PLAN_SLOT_SELECTION_CHANGED' } });
    } finally {
      if (campaignId) {
        await prisma.campaignItemComponentSlot.deleteMany({ where: { campaignItem: { campaignId } } });
        await prisma.campaignItem.deleteMany({ where: { campaignId } });
        await prisma.campaign.deleteMany({ where: { id: campaignId } });
      }
      await prisma.contentDraft.deleteMany({ where: { organizationId } });
      await prisma.aIExecution.deleteMany({ where: { organizationId } });
      await prisma.userOrganization.deleteMany({ where: { organizationId } });
      await prisma.organization.deleteMany({ where: { id: organizationId } });
      await prisma.user.deleteMany({ where: { id: actor } });
      await prisma.$disconnect();
    }
  });

  it('accepts the exact scoped text receipt and preserves provenance across later local edits', async () => {
    const prisma = getTestPrisma(inject('dbUrl')) as PrismaService;
    const editor = randomUUID();
    const collaborator = randomUUID();
    const draftCreator = randomUUID();
    const organizationId = randomUUID();
    const outsider = randomUUID();
    const drafts = new ContentDraftService(new ContentDraftRepository(prisma), {} as FileService, {} as GroupDistributionService);
    try {
      await prisma.organization.createMany({ data: [
        { id: organizationId, name: 'Workspace' }, { id: outsider, name: 'Other workspace' },
      ] });
      const first = await drafts.create(organizationId, draftCreator, randomUUID(), { content: 'Initial caption' });
      const other = await drafts.create(organizationId, editor, randomUUID(), { content: 'Different draft' });
      const suggested = 'Nội dung đề xuất ✨';
      const now = new Date();
      const result = {
        text: suggested, draftId: first.id, baseRevision: first.revision, context: { brandId: null, campaignId: null, briefId: null },
      };
      const seed = {
        organizationId, actorId: editor, requestHash: 'request-hash', operation: 'TEXT' as const,
        task: 'AI_REFINE', provider: 'openrouter', providerVersion: 'v1',
        providerConfigId: 'configured-provider', providerConfigAt: now,
        requestedModel: 'test/model', actualModel: 'test/model', promptVersion: 'seeded-prompt',
        quoteUsd: 0.01, costUsd: 0.004, expiresAt: now, settledAt: now,
        status: 'SETTLED' as const, result,
      };
      const candidate = await prisma.aIExecution.create({ data: {
        ...seed, commandId: randomUUID(), fenceToken: randomUUID(), providerRequestId: randomUUID(),
      } });
      const abnormal = await prisma.aIExecution.create({ data: {
        ...seed, commandId: randomUUID(), fenceToken: randomUUID(), providerRequestId: randomUUID(), status: 'UNKNOWN',
      } });
      const crossTenant = await prisma.aIExecution.create({ data: {
        ...seed, organizationId: outsider, commandId: randomUUID(), fenceToken: randomUUID(), providerRequestId: randomUUID(),
      } });
      const input = { content: suggested, aiExecutionId: candidate.id };
      const mismatch = { response: { code: 'DRAFT_AI_CANDIDATE_MISMATCH' } };
      await expect(drafts.save(organizationId, first.id, 1, { ...input, content: 'Modified before apply' }, editor)).rejects.toMatchObject(mismatch);
      await expect(drafts.save(organizationId, first.id, 1, input, collaborator)).rejects.toMatchObject(mismatch);
      await expect(drafts.save(organizationId, other.id, 1, input, editor)).rejects.toMatchObject(mismatch);
      await expect(drafts.save(organizationId, first.id, 1, { ...input, aiExecutionId: abnormal.id }, editor)).rejects.toMatchObject(mismatch);
      await expect(drafts.save(organizationId, first.id, 1, { ...input, aiExecutionId: crossTenant.id }, editor)).rejects.toMatchObject(mismatch);

      const results = await Promise.allSettled([
        drafts.save(organizationId, first.id, 1, input, editor),
        drafts.save(organizationId, first.id, 1, input, editor),
      ]);
      expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
      expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
        reason: { response: { code: 'DRAFT_REVISION_CONFLICT', currentRevision: 2 } },
      });
      const provenance = {
        origin: 'AI', executionId: candidate.id, initiatingActorId: editor,
        provider: 'openrouter', model: 'test/model', promptVersion: 'seeded-prompt',
        sourceSha256: createHash('sha256').update(suggested, 'utf8').digest('hex'),
      };
      expect(await drafts.read(organizationId, first.id)).toMatchObject({ revision: 2, captionProvenance: provenance });
      await expect(drafts.save(organizationId, first.id, 2, input, editor)).rejects.toMatchObject(mismatch);
      await expect(drafts.save(organizationId, first.id, 2, { content: suggested, attachmentIds: [] }, collaborator))
        .resolves.toMatchObject({ revision: 3, captionProvenance: provenance });
      const editorial = await drafts.submitReview(organizationId, first.id, collaborator, { revision: 3, commandId: randomUUID() });
      expect(editorial.captionProvenance).toEqual(provenance);
      await expect(drafts.decideReview(organizationId, first.id, editorial.id, editor, { decision: 'APPROVE' }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER' } });
      await expect(drafts.decideReview(organizationId, first.id, editorial.id, randomUUID(), { decision: 'APPROVE' }))
        .resolves.toMatchObject({ status: 'APPROVED' });
      const hybrid = { ...provenance, origin: 'HYBRID' };
      await expect(drafts.save(organizationId, first.id, 3, { content: 'Edited by a human after apply' }, collaborator))
        .resolves.toMatchObject({ revision: 4, captionProvenance: hybrid });
      expect((await drafts.versions(organizationId, first.id, 0)).items).toMatchObject([
        { revision: 4, captionProvenance: hybrid }, { revision: 3, captionProvenance: provenance },
        { revision: 2, captionProvenance: provenance }, { revision: 1, captionProvenance: null },
      ]);
      await expect(drafts.save(organizationId, first.id, 4, { ...input, restoreCaptionRevision: 2 }, editor))
        .rejects.toMatchObject({ response: { code: 'DRAFT_CAPTION_SOURCE_CONFLICT' } });
      await expect(drafts.save(organizationId, first.id, 4, { content: 'Forged', restoreCaptionRevision: 2 }, editor))
        .rejects.toMatchObject({ response: { code: 'DRAFT_CAPTION_RESTORE_MISMATCH' } });
      await expect(drafts.save(organizationId, first.id, 4, { content: suggested, restoreCaptionRevision: 2 }, collaborator))
        .resolves.toMatchObject({ revision: 5, captionProvenance: provenance });
      await expect(drafts.save(organizationId, first.id, 5, {
        content: 'Initial caption', restoreCaptionRevision: 1,
      }, collaborator)).resolves.toMatchObject({ revision: 6, captionProvenance: null });
      expect(await prisma.contentDraft.findUnique({ where: { id: first.id } })).toMatchObject({ captionEditedById: collaborator });
      expect(await prisma.aIExecution.count({ where: { organizationId } })).toBe(2);
    } finally {
      await prisma.organization.deleteMany({ where: { id: { in: [organizationId, outsider] } } });
      await prisma.$disconnect();
    }
  });
});
