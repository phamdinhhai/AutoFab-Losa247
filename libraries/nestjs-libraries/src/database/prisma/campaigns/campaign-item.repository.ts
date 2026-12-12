import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CampaignEntityType, Prisma } from '@prisma/client';
import { PrismaRepository, PrismaService } from '@postmill-ai/nestjs-libraries/database/prisma/prisma.service';

const plannedItemSelect = {
  id: true, plannedTitle: true, planningRevision: true, plannedDraftId: true,
} satisfies Prisma.CampaignItemSelect;

const facebookPlanSelect = {
  ...plannedItemSelect,
  componentSlots: {
    where: { archivedAt: null },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: {
      id: true, role: true, required: true, dueAt: true, assignment: true, assigneeUserId: true,
      selectedReviewId: true, selectedReview: { select: { status: true, revision: true } },
    },
  },
} satisfies Prisma.CampaignItemSelect;

type ComponentSlotInput = Omit<Prisma.CampaignItemComponentSlotCreateManyInput, 'campaignItemId' | 'archivedAt'>;

// Polymorphic campaign↔entity tags for the 8 non-post types. The POST type is
// special-cased onto Post.campaignId (this repo also owns that write, since a
// repository may touch multiple models — cf. StorageRepository).
@Injectable()
export class CampaignItemRepository {
  constructor(
    private _item: PrismaRepository<'campaignItem'>,
    private _post: PrismaRepository<'post'>,
    private readonly prisma: PrismaService
  ) {}

  listFacebookPlans(organizationId: string, campaignId: string, skip: number, take: number) {
    return this.prisma.campaignItem.findMany({
      where: this.facebookPlanScope(organizationId, campaignId),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
      select: facebookPlanSelect,
    });
  }

  createFacebookPlan(organizationId: string, campaignId: string, actorId: string, commandId: string, title: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockPlanningCampaign(tx, organizationId, campaignId);
      const identity = { campaignId, entityType: 'FACEBOOK_PLAN', entityId: commandId } as const;
      await tx.campaignItem.createMany({
        data: { ...identity, organizationId, createdById: actorId, plannedTitle: title },
        skipDuplicates: true,
      });
      const item = await tx.campaignItem.findUniqueOrThrow({
        where: { organizationId, campaignId_entityType_entityId: identity },
        select: { ...facebookPlanSelect, createdById: true },
      });
      if (item.createdById !== actorId || item.plannedTitle !== title) {
        throw new ConflictException({ code: 'PLAN_COMMAND_CONFLICT' });
      }
      return item;
    });
  }

  async findFacebookPlan(organizationId: string, campaignId: string, itemId: string) {
    const item = await this.prisma.campaignItem.findUnique({
      where: { id: itemId, ...this.facebookPlanScope(organizationId, campaignId) },
      select: facebookPlanSelect,
    });
    if (!item) throw new NotFoundException({ code: 'PLAN_ITEM_NOT_FOUND' });
    return item;
  }

  replaceFacebookPlan(
    organizationId: string, campaignId: string, itemId: string, expectedRevision: number, slots: ComponentSlotInput[],
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockPlanningCampaign(tx, organizationId, campaignId);
      const where = { id: itemId, ...this.facebookPlanScope(organizationId, campaignId) };
      const updated = await tx.campaignItem.updateMany({
        where: { ...where, planningRevision: expectedRevision },
        data: { planningRevision: { increment: 1 }, ...(slots.length ? { componentReviewRequired: true } : {}) },
      });
      if (!updated.count) {
        const item = await tx.campaignItem.findUnique({ where, select: { planningRevision: true } });
        if (!item) throw new NotFoundException({ code: 'PLAN_ITEM_NOT_FOUND' });
        throw new ConflictException({ code: 'PLAN_REVISION_CONFLICT', currentRevision: item.planningRevision });
      }

      const previous = await tx.campaignItemComponentSlot.findMany({
        where: { campaignItemId: itemId, archivedAt: null },
        select: { id: true, role: true, assigneeUserId: true, assignment: true, required: true, position: true, selectedReviewId: true },
      });
      const active = new Map(previous.map((slot) => [slot.id, slot]));
      await this.validateNewAssignees(tx, organizationId, slots.filter((slot) => {
        const existing = active.get(slot.id);
        return !existing || existing.assigneeUserId !== slot.assigneeUserId;
      }));

      const incoming = new Map(slots.map((slot) => [slot.id, slot]));
      const staleReviews = previous.flatMap((slot) => {
        const next = incoming.get(slot.id);
        return slot.selectedReviewId && (!next || next.assignment !== slot.assignment) ? [slot.selectedReviewId] : [];
      });
      const changedSelection = previous.length !== slots.length || slots.some((slot) => {
        const prior = active.get(slot.id);
        return !prior || prior.assignment !== slot.assignment || prior.required !== slot.required || prior.position !== slot.position;
      });
      if (staleReviews.length) {
        await tx.contentDraftReview.updateMany({
          where: { organizationId, id: { in: staleReviews }, status: { in: ['PENDING', 'APPROVED'] } },
          data: { status: 'INVALIDATED', invalidatedAt: new Date() },
        });
      }
      if (changedSelection) {
        const { plannedDraftId } = await tx.campaignItem.findUniqueOrThrow({ where, select: { plannedDraftId: true } });
        if (plannedDraftId) {
          await tx.contentDraftReview.updateMany({
            where: {
              organizationId, draftId: plannedDraftId, status: { in: ['PENDING', 'APPROVED'] },
              component: { equals: Prisma.DbNull }, target: { not: Prisma.DbNull }, receipt: { equals: Prisma.DbNull },
            },
            data: { status: 'INVALIDATED', invalidatedAt: new Date() },
          });
        }
      }

      // Archive removed slots so their identities cannot be reallocated to other work.
      await tx.campaignItemComponentSlot.updateMany({
        where: { campaignItemId: itemId, archivedAt: null, id: { notIn: slots.map((slot) => slot.id) } },
        data: { archivedAt: new Date() },
      });
      for (const { id, role, ...slot } of slots) {
        const existing = active.get(id);
        if (existing && existing.role !== role) throw new BadRequestException({ code: 'PLAN_SLOT_ROLE_IMMUTABLE' });
        if (existing) {
          await tx.campaignItemComponentSlot.update({
            where: { campaignItemId_id: { campaignItemId: itemId, id } },
            data: slot,
          });
        } else {
          const created = await tx.campaignItemComponentSlot.createMany({
            data: { campaignItemId: itemId, id, role, ...slot },
            skipDuplicates: true,
          });
          if (!created.count) throw new ConflictException({ code: 'PLAN_SLOT_ARCHIVED' });
        }
      }
      return tx.campaignItem.findUniqueOrThrow({ where, select: facebookPlanSelect });
    });
  }

  private facebookPlanScope(organizationId: string, campaignId: string) {
    return { campaignId, organizationId, entityType: 'FACEBOOK_PLAN' as const, campaign: { organizationId, deletedAt: null } };
  }

  private async lockPlanningCampaign(tx: Prisma.TransactionClient, organizationId: string, campaignId: string) {
    const campaign = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Campaign"
      WHERE "id" = ${campaignId} AND "organizationId" = ${organizationId} AND "deletedAt" IS NULL AND NOT "archived"
      FOR SHARE
    `;
    if (!campaign.length) throw new NotFoundException({ code: 'PLAN_CAMPAIGN_NOT_FOUND' });
  }

  private async validateNewAssignees(tx: Prisma.TransactionClient, organizationId: string, slots: ComponentSlotInput[]) {
    const assignees = [...new Set(slots.flatMap(({ assigneeUserId }) => assigneeUserId ? [assigneeUserId] : []))];
    if (!assignees.length) return;
    const members = await tx.$queryRaw<{ userId: string }[]>`
      SELECT membership."userId" FROM "UserOrganization" membership
      JOIN "User" u ON u."id" = membership."userId"
      WHERE membership."organizationId" = ${organizationId}
        AND membership."userId" IN (${Prisma.join(assignees)})
        AND NOT membership."disabled" AND u."activated"
      FOR SHARE OF membership, u
    `;
    if (members.length !== assignees.length) throw new BadRequestException({ code: 'PLAN_ASSIGNEE_NOT_ACTIVE' });
  }

  tag(data: {
    campaignId: string;
    organizationId: string;
    entityType: CampaignEntityType;
    entityId: string;
    createdById?: string;
  }) {
    return this._item.model.campaignItem.upsert({
      where: {
        campaignId_entityType_entityId: {
          campaignId: data.campaignId,
          entityType: data.entityType,
          entityId: data.entityId,
        },
      },
      create: data,
      update: {}, // idempotent — re-tagging is a no-op
    });
  }

  untag(
    campaignId: string,
    organizationId: string,
    entityType: CampaignEntityType,
    entityId: string
  ) {
    return this._item.model.campaignItem.deleteMany({
      where: { campaignId, organizationId, entityType, entityId },
    });
  }

  listByCampaign(campaignId: string, organizationId: string) {
    return this._item.model.campaignItem.findMany({
      where: { campaignId, organizationId, entityType: { not: 'FACEBOOK_PLAN' } },
      orderBy: [{ entityType: 'asc' }, { createdAt: 'desc' }],
    });
  }

  // Reverse lookup: which campaigns is this (non-post) entity tagged on.
  async listCampaignIdsForItem(
    organizationId: string,
    entityType: CampaignEntityType,
    entityId: string
  ): Promise<string[]> {
    const rows = await this._item.model.campaignItem.findMany({
      where: { organizationId, entityType, entityId },
      select: { campaignId: true },
    });
    return rows.map((r) => r.campaignId);
  }

  countByCampaignGroupedByType(campaignId: string, organizationId: string) {
    return this._item.model.campaignItem.groupBy({
      by: ['entityType'],
      where: { campaignId, organizationId, entityType: { not: 'FACEBOOK_PLAN' } },
      _count: { _all: true },
    });
  }

  async copyAllToCampaign(
    fromCampaignId: string,
    toCampaignId: string,
    organizationId: string,
    createdById?: string
  ) {
    const rows = await this._item.model.campaignItem.findMany({
      where: { campaignId: fromCampaignId, organizationId, entityType: { not: 'FACEBOOK_PLAN' } },
    });
    if (rows.length === 0) return 0;
    const result = await this._item.model.campaignItem.createMany({
      data: rows.map((r) => ({
        campaignId: toCampaignId,
        organizationId,
        entityType: r.entityType,
        entityId: r.entityId,
        createdById,
      })),
      skipDuplicates: true,
    });
    return result.count;
  }

  // Daily purge: drop tags whose campaign ended more than `days` ago. Ongoing
  // campaigns (endDate null) are never purged.
  deleteExpired(days: number, now: Date) {
    const cutoff = new Date(now.getTime() - days * 86400000);
    return this._item.model.campaignItem.deleteMany({
      where: { entityType: { not: 'FACEBOOK_PLAN' }, campaign: { endDate: { not: null, lt: cutoff } } },
    });
  }

  // ── POST special-case (Post.campaignId) ──
  async setPostCampaign(
    organizationId: string,
    postId: string,
    campaignId: string | null
  ) {
    return this._post.model.post.updateMany({
      where: { id: postId, organizationId },
      data: { campaignId },
    });
  }

  async getPostCampaignId(
    organizationId: string,
    postId: string
  ): Promise<string | null> {
    const post = await this._post.model.post.findFirst({
      where: { id: postId, organizationId },
      select: { campaignId: true },
    });
    return post?.campaignId ?? null;
  }
}
