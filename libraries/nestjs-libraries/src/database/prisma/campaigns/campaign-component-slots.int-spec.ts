import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { getTestPrisma } from '@postmill-ai/nestjs-libraries/testing/test-db';
import type { PrismaRepository, PrismaService } from '../prisma.service';
import { ContentDraftRepository } from '../content-drafts/content-draft.repository';
import { CampaignItemRepository } from './campaign-item.repository';
import { CampaignComponentSlotsService } from './campaign-component-slots.service';

describe('Facebook planning (PostgreSQL)', () => {
  it('creates five replay-safe items before content, rejects stale assignments, and links one canonical draft', async () => {
    const prisma = getTestPrisma(inject('dbUrl'));
    const orgId = randomUUID();
    const otherOrgId = randomUUID();
    const [actorId, assigneeId, secondAssigneeId, outsiderId] = Array.from({ length: 4 }, () => randomUUID());
    const drafts = new ContentDraftRepository(prisma as PrismaService);
    const items = new CampaignItemRepository({ model: prisma } as PrismaRepository<'campaignItem'>,
      { model: prisma } as PrismaRepository<'post'>, prisma as PrismaService);
    const slots = new CampaignComponentSlotsService(items);
    try {
      await prisma.organization.createMany({ data: [orgId, otherOrgId].map((id) => ({ id, name: id })) });
      await prisma.user.createMany({ data: [actorId, assigneeId, secondAssigneeId, outsiderId].map((id) => ({
        id, email: id + '@example.invalid', providerName: 'LOCAL', activated: true,
      })) });
      await prisma.userOrganization.createMany({ data: [
        { userId: actorId, organizationId: orgId }, { userId: assigneeId, organizationId: orgId },
        { userId: secondAssigneeId, organizationId: orgId }, { userId: outsiderId, organizationId: otherOrgId },
      ] });
      const campaign = await prisma.campaign.create({ data: { organizationId: orgId, name: 'Plan' } });
      const other = await prisma.campaign.create({ data: { organizationId: orgId, name: 'Another campaign' } });
      const commands = Array.from({ length: 5 }, (_, index) => ({ commandId: randomUUID(), title: 'Plan ' + index }));
      const [plan] = await Promise.all(commands.map((command) => slots.create(orgId, campaign.id, actorId, command)));
      expect(plan).toMatchObject({ draftId: null, revision: 1, slots: [] });
      await expect(slots.create(orgId, campaign.id, actorId, commands[0])).resolves.toEqual(plan);
      await expect(slots.create(orgId, campaign.id, actorId, { ...commands[0], title: 'Changed title' }))
        .rejects.toMatchObject({ status: 409 });
      expect((await slots.list(orgId, campaign.id, 0)).items).toHaveLength(5);
      expect((await slots.list(otherOrgId, campaign.id, 0)).items).toHaveLength(0);
      await expect(slots.read(otherOrgId, campaign.id, plan.plannedItemId)).rejects.toMatchObject({ status: 404 });

      const image = { id: randomUUID(), role: 'IMAGE', required: true, assignment: 'HUMAN', assigneeUserId: assigneeId } as const;
      const secondImage = { ...image, id: randomUUID(), assigneeUserId: secondAssigneeId };
      const stored = await slots.set(orgId, campaign.id, plan.plannedItemId, { expectedRevision: 1, slots: [image, secondImage] });
      expect(stored.slots).toMatchObject([image, secondImage]);

      const competingA = { ...image, required: false };
      const competingB = { ...secondImage, required: false };
      const competing = await Promise.allSettled([
        slots.set(orgId, campaign.id, plan.plannedItemId, { expectedRevision: stored.revision, slots: [competingA, secondImage] }),
        slots.set(orgId, campaign.id, plan.plannedItemId, { expectedRevision: stored.revision, slots: [image, competingB] }),
      ]);
      expect(competing.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
      const rejected = competing.find((result) => result.status === 'rejected');
      expect(rejected).toMatchObject({ reason: { status: 409, response: { code: 'PLAN_REVISION_CONFLICT' } } });
      const current = await slots.read(orgId, campaign.id, plan.plannedItemId);
      expect(current.slots.map(({ id }) => id)).toEqual([image.id, secondImage.id]);
      expect(current.slots.filter(({ required }) => required)).toHaveLength(1);

      await expect(slots.set(orgId, campaign.id, plan.plannedItemId, {
        expectedRevision: current.revision, slots: [{ ...image, assigneeUserId: outsiderId }],
      })).rejects.toMatchObject({ status: 400 });
      await expect(slots.set(orgId, campaign.id, plan.plannedItemId, {
        expectedRevision: current.revision, slots: [{ ...image, role: 'USER_VIDEO' }],
      })).rejects.toMatchObject({ status: 400, response: { code: 'PLAN_SLOT_ROLE_IMMUTABLE' } });
      expect(await slots.read(orgId, campaign.id, plan.plannedItemId)).toEqual(current);

      const archived = await slots.set(orgId, campaign.id, plan.plannedItemId, { expectedRevision: current.revision, slots: [image] });
      await expect(slots.set(orgId, campaign.id, plan.plannedItemId, {
        expectedRevision: archived.revision, slots: [image, secondImage],
      })).rejects.toMatchObject({ status: 409, response: { code: 'PLAN_SLOT_ARCHIVED' } });

      const draftInput = { campaignId: campaign.id, plannedItemId: plan.plannedItemId, content: 'Canonical caption' };
      await expect(drafts.create(orgId, actorId, randomUUID(), { ...draftInput, campaignId: other.id }))
        .rejects.toMatchObject({ status: 404 });
      const commandId = randomUUID();
      const draftRacers = await Promise.allSettled([
        drafts.create(orgId, actorId, commandId, draftInput),
        drafts.create(orgId, secondAssigneeId, randomUUID(), draftInput),
      ]);
      const winner = draftRacers.find((result) => result.status === 'fulfilled');
      expect(draftRacers.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
      expect(draftRacers.find(({ status }) => status === 'rejected'))
        .toMatchObject({ reason: { status: 409, response: { code: 'PLAN_DRAFT_ALREADY_LINKED' } } });
      if (winner?.status !== 'fulfilled') throw new Error('No draft linked');
      const draft = winner.value;
      const replay = await drafts.create(orgId, draft.createdById, draft.createCommandId, draftInput);
      expect(replay.id).toBe(draft.id);
      expect(await prisma.contentDraft.count({ where: { organizationId: orgId } })).toBe(1);
      await expect(drafts.save(orgId, draft.id, draft.revision, { ...draftInput, campaignId: other.id }))
        .rejects.toMatchObject({ status: 409 });
      expect(await slots.read(orgId, campaign.id, plan.plannedItemId)).toMatchObject({
        draftId: draft.id, revision: archived.revision + 1,
      });
      expect(await items.listByCampaign(campaign.id, orgId)).toEqual([]);
    } finally {
      await prisma.$disconnect();
    }
  });
});
