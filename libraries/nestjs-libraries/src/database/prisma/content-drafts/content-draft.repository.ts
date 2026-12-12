
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ContentDraft, ContentDraftReview, ContentDraftReviewStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import {
  DRAFT_COMMAND_ID, DraftAttachment, DraftInput, DraftReceipt, DraftTarget, draftHash, materialHash,
  normalizeDraft, storedAttachments,
} from './content-draft-material';

type VerifyAssets = (tx: Prisma.TransactionClient, attachments: DraftAttachment[]) => Promise<void>;
type ResolveTarget = (tx: Prisma.TransactionClient, id: string) => Promise<DraftTarget | null>;

@Injectable()
export class ContentDraftRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(organizationId: string, id: string) {
    return this.prisma.contentDraft.findUnique({ where: { id, organizationId } });
  }

  list(organizationId: string, skip: number, take: number, campaignId?: string) {
    return this.prisma.contentDraft.findMany({
      where: {
        organizationId,
        ...(campaignId !== undefined ? { campaignId, campaign: { organizationId, deletedAt: null } } : {}),
      },
      select: { id: true, content: true, updatedAt: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  async findCreateReplay(organizationId: string, actorId: string, commandId: string, input: DraftInput) {
    const requestHash = this.createRequestHash(actorId, input);
    const draft = await this.prisma.contentDraft.findUnique({ where: this.createWhere(organizationId, commandId) });
    if (draft) this.assertReplay(draft.createRequestHash, requestHash);
    return draft;
  }

  async create(
    organizationId: string, actorId: string, commandId: string, input: DraftInput,
    attachments: DraftAttachment[] = [], verifyAssets?: VerifyAssets,
  ) {
    this.assertCommand(commandId);
    const content = normalizeDraft(input);
    const requestHash = this.createRequestHash(actorId, input);

    return this.prisma.$transaction(async (tx) => {
      const where = this.createWhere(organizationId, commandId);
      const existing = await tx.contentDraft.findUnique({ where });
      if (existing) {
        this.assertReplay(existing.createRequestHash, requestHash);
        return existing;
      }

      await this.assertReferences(tx, organizationId, content);
      const item = input.plannedItemId
        ? await this.lockPlannedItem(tx, organizationId, content.campaignId, input.plannedItemId)
        : undefined;
      if (item?.plannedDraftId) {
        const replay = await tx.contentDraft.findUnique({ where });
        if (replay?.id !== item.plannedDraftId) throw new ConflictException({ code: 'PLAN_DRAFT_ALREADY_LINKED' });
        this.assertReplay(replay.createRequestHash, requestHash);
        return replay;
      }
      const created = await tx.contentDraft.createMany({
        data: {
          ...content,
          organizationId,
          createdById: actorId,
          lastEditedById: actorId,
          createCommandId: commandId,
          createRequestHash: requestHash,
          attachments: attachments.map((asset) => ({ ...asset })),
        },
        skipDuplicates: true,
      });
      const draft = await tx.contentDraft.findUniqueOrThrow({ where });
      this.assertReplay(draft.createRequestHash, requestHash);
      if (created.count) {
        await this.pinAssets(tx, draft.id, attachments, verifyAssets);
        await this.storeRevision(tx, draft);
        if (item) {
          await tx.campaignItem.update({
            where: { id: item.id },
            data: { plannedDraftId: draft.id, planningRevision: { increment: 1 } },
          });
        }
      }
      return draft;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async save(
    organizationId: string, id: string, expectedRevision: number, input: DraftInput,
    actorId?: string, attachments?: DraftAttachment[], verifyAssets?: VerifyAssets,
  ) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || expectedRevision >= 2147483647) {
      throw new BadRequestException({ code: 'DRAFT_INVALID_REVISION' });
    }
    const content = normalizeDraft(input);

    return this.prisma.$transaction(async (tx) => {
      const current = await this.lockDraft(tx, organizationId, id);
      if (current.revision !== expectedRevision) this.revisionConflict(current.revision);
      if (current.campaignId !== content.campaignId) {
        const item = await tx.campaignItem.findUnique({ where: { plannedDraftId: id }, select: { id: true } });
        if (item) throw new ConflictException({ code: 'PLAN_DRAFT_CAMPAIGN_FIXED' });
      }
      await this.assertReferences(tx, organizationId, content);
      if (attachments) await this.pinAssets(tx, id, attachments, verifyAssets);
      await this.storeRevision(tx, current);

      const draft = await tx.contentDraft.update({
        where: { id, organizationId },
        data: {
          ...content,
          lastEditedById: actorId ?? current.lastEditedById ?? current.createdById,
          ...(attachments ? { attachments: attachments.map((asset) => ({ ...asset })) } : {}),
          revision: { increment: 1 },
        },
      });
      await this.storeRevision(tx, draft);
      await tx.contentDraftReview.updateMany({
        where: { organizationId, draftId: id, status: { in: ['PENDING', 'APPROVED'] }, receipt: { equals: Prisma.DbNull } },
        data: { status: 'INVALIDATED', invalidatedAt: new Date() },
      });
      return draft;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async versions(organizationId: string, draftId: string, skip: number, take: number) {
    const draft = await this.findById(organizationId, draftId);
    if (!draft) throw new NotFoundException({ code: 'DRAFT_NOT_FOUND' });
    const versions = await this.prisma.contentDraftRevision.findMany({
      where: { draftId, draft: { organizationId } },
      orderBy: { revision: 'desc' },
      skip,
      take,
    });
    if (versions.length || skip) return versions;
    return [{
      draftId, revision: draft.revision, material: this.snapshot(draft),
      editedById: draft.lastEditedById ?? draft.createdById, createdAt: draft.updatedAt,
    }];
  }

  findVersion(organizationId: string, draftId: string, revision: number) {
    return this.prisma.contentDraftRevision.findFirst({
      where: { draftId, revision, draft: { organizationId } },
      select: { material: true },
    });
  }
  listManualTargets(organizationId: string, skip: number, take: number) {
    return this.prisma.contentDraftManualTarget.findMany({
      where: { organizationId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip,
      take,
      select: { id: true, name: true, url: true },
    });
  }

  createManualTarget(organizationId: string, createdById: string, name: string, url: string) {
    return this.prisma.contentDraftManualTarget.upsert({
      where: { organizationId_url: { organizationId, url } },
      create: { organizationId, createdById, name, url },
      update: {},
      select: { id: true, name: true, url: true },
    });
  }

  findManualTarget(tx: Prisma.TransactionClient, organizationId: string, id: string) {
    return tx.contentDraftManualTarget.findUnique({
      where: { id, organizationId },
      select: { id: true, name: true, url: true },
    });
  }

  listReviews(organizationId: string, draftId: string | undefined, skip: number, take: number, status?: ContentDraftReviewStatus) {
    return this.prisma.contentDraftReview.findMany({
      where: { organizationId, draft: { organizationId }, ...(draftId ? { draftId } : {}), ...(status ? { status } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
      include: { draft: { select: { revision: true } } },
    });
  }

  findReview(organizationId: string, draftId: string, id: string) {
    return this.prisma.contentDraftReview.findFirst({
      where: { organizationId, draftId, id, draft: { organizationId } },
    });
  }

  async findReviewReplay(
    organizationId: string, draftId: string, actorId: string, revision: number, commandId: string, targetId: string | null,
  ) {
    const review = await this.prisma.contentDraftReview.findUnique({
      where: { organizationId_commandId: { organizationId, commandId } },
    });
    if (review) this.assertReplay(review.requestHash, draftHash([draftId, actorId, revision, targetId]));
    return review;
  }

  submitReview(
    organizationId: string, draftId: string, actorId: string, revision: number, commandId: string,
    targetId: string | null, resolveTarget: ResolveTarget, verifyAssets: VerifyAssets,
  ) {
    this.assertCommand(commandId);
    const requestHash = draftHash([draftId, actorId, revision, targetId]);
    return this.prisma.$transaction(async (tx) => {
      const draft = await this.lockDraft(tx, organizationId, draftId);
      const commandWhere = { organizationId_commandId: { organizationId, commandId } };
      const replay = await tx.contentDraftReview.findUnique({ where: commandWhere });
      if (replay) {
        this.assertReplay(replay.requestHash, requestHash);
        return replay;
      }
      if (draft.revision !== revision) this.revisionConflict(draft.revision);
      if (!draft.content.trim() && !storedAttachments(draft.attachments).length) {
        throw new BadRequestException({ code: 'DRAFT_REVIEW_EMPTY' });
      }
      const target = targetId ? await resolveTarget(tx, targetId) : null;
      if (targetId && !target) throw new NotFoundException({ code: 'DRAFT_TARGET_NOT_FOUND' });
      const scopeKey = target ? target.kind + ':' + draftHash(target.url) : 'EDITORIAL';
      const duplicate = await tx.contentDraftReview.findUnique({
        where: { draftId_revision_scopeKey: { draftId, revision, scopeKey } },
      });
      if (duplicate) throw new ConflictException({ code: 'DRAFT_REVIEW_ALREADY_SUBMITTED' });

      const material = this.snapshot(draft);
      await verifyAssets(tx, material.attachments);
      const row = await tx.contentDraftReview.createMany({
        data: {
          organizationId, draftId, revision, scopeKey, commandId, requestHash, submittedById: actorId,
          materialHash: materialHash(draftId, revision, material, target),
          material, target: target ? { ...target } : Prisma.DbNull,
        },
        skipDuplicates: true,
      });
      const review = await tx.contentDraftReview.findUnique({ where: commandWhere });
      if (!review || !row.count) {
        if (!review) throw new ConflictException({ code: 'DRAFT_REVIEW_ALREADY_SUBMITTED' });
        this.assertReplay(review.requestHash, requestHash);
      }
      return review!;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  decideReview(
    organizationId: string, draftId: string, reviewId: string, actorId: string,
    decision: 'APPROVE' | 'REQUEST_CHANGES', reason: string | null, changeTarget: string | null,
    resolveTarget: ResolveTarget, verifyAssets: VerifyAssets,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const draft = await this.lockDraft(tx, organizationId, draftId);
      const review = await this.getReview(tx, organizationId, draftId, reviewId);
      const status = decision === 'APPROVE' ? 'APPROVED' : 'CHANGES_REQUESTED';
      if (actorId === draft.createdById || actorId === draft.lastEditedById || actorId === review.submittedById) {
        throw new ForbiddenException({ code: 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER' });
      }
      if (review.status === status && review.decidedById === actorId &&
          review.reason === reason && review.changeTarget === changeTarget) return review;
      if (review.status !== 'PENDING') throw new ConflictException({ code: 'DRAFT_REVIEW_NOT_PENDING' });

      const material = review.material as { content?: string; attachments?: unknown };
      if (changeTarget !== null && (
        changeTarget === 'caption'
          ? !material.content?.trim()
          : !storedAttachments(material.attachments).some(({ fileId }) => changeTarget === `file:${fileId}`)
      )) throw new BadRequestException({ code: 'DRAFT_REVIEW_CHANGE_TARGET_INVALID' });

      await this.assertCurrentMaterial(tx, draft, review, resolveTarget, verifyAssets);
      return tx.contentDraftReview.update({
        where: { id: reviewId, organizationId },
        data: { status, reason, changeTarget, decidedById: actorId, decidedAt: new Date() },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  readHandoff(
    organizationId: string, draftId: string, reviewId: string,
    resolveTarget: ResolveTarget, verifyAssets: VerifyAssets,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const draft = await this.lockDraft(tx, organizationId, draftId);
      const review = await this.getReview(tx, organizationId, draftId, reviewId);
      if (!review.target || review.status !== 'APPROVED' || review.receipt) {
        throw new ForbiddenException({ code: 'DRAFT_TARGET_APPROVAL_REQUIRED' });
      }
      await this.assertCurrentMaterial(tx, draft, review, resolveTarget, verifyAssets);
      return review;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
  recordReceipt(
    organizationId: string, draftId: string, reviewId: string, actorId: string, url: string,
    resolveTarget: ResolveTarget, verifyAssets: VerifyAssets,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const draft = await this.lockDraft(tx, organizationId, draftId);
      const review = await this.getReview(tx, organizationId, draftId, reviewId);
      const previous = review.receipt as unknown as DraftReceipt | null;
      if (previous) {
        if (previous.reportedById === actorId && previous.url === url) return review;
        throw new ConflictException({ code: 'DRAFT_RECEIPT_CONFLICT' });
      }
      if (!review.target || review.status !== 'APPROVED') {
        throw new ForbiddenException({ code: 'DRAFT_TARGET_APPROVAL_REQUIRED' });
      }
      await this.assertCurrentMaterial(tx, draft, review, resolveTarget, verifyAssets);
      const receipt: DraftReceipt = { status: 'MANUAL_REPORTED', url, reportedById: actorId, reportedAt: new Date().toISOString() };
      return tx.contentDraftReview.update({ where: { id: reviewId, organizationId }, data: { receipt: { ...receipt } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async getReview(tx: Prisma.TransactionClient, organizationId: string, draftId: string, id: string) {
    const review = await tx.contentDraftReview.findFirst({ where: { id, organizationId, draftId } });
    if (!review) throw new NotFoundException({ code: 'DRAFT_REVIEW_NOT_FOUND' });
    return review;
  }

  private async assertCurrentMaterial(
    tx: Prisma.TransactionClient, draft: ContentDraft, review: ContentDraftReview,
    resolveTarget: ResolveTarget, verifyAssets: VerifyAssets,
  ) {
    if (draft.revision !== review.revision) this.revisionConflict(draft.revision);
    const storedTarget = review.target as unknown as DraftTarget | null;
    const target = storedTarget ? await resolveTarget(tx, storedTarget.id) : null;
    if (storedTarget && !target) throw new ConflictException({ code: 'DRAFT_TARGET_CHANGED' });
    const material = this.snapshot(draft);
    if (materialHash(draft.id, draft.revision, material, target) !== review.materialHash) {
      throw new ConflictException({ code: 'DRAFT_REVIEW_MATERIAL_CHANGED' });
    }
    await verifyAssets(tx, material.attachments);
  }

  private createWhere(organizationId: string, createCommandId: string) {
    return { organizationId_createCommandId: { organizationId, createCommandId } };
  }

  private createRequestHash(actorId: string, input: DraftInput) {
    const { content, brandId, campaignId } = normalizeDraft(input);
    const fields = [actorId, content, brandId, campaignId];
    if (input.briefId) fields.push('brief-v1', input.briefId);
    if (input.plannedItemId) fields.push('planned-item-v1', input.plannedItemId);
    // Existing text-only command replays retain their original request digest.
    return draftHash(input.attachmentIds?.length ? [...fields, input.attachmentIds] : fields);
  }

  private assertCommand(commandId: string) {
    if (!DRAFT_COMMAND_ID.test(commandId)) throw new BadRequestException({ code: 'DRAFT_INVALID_COMMAND' });
  }

  private assertReplay(savedHash: string, requestHash: string) {
    if (savedHash !== requestHash) throw new ConflictException({ code: 'DRAFT_COMMAND_CONFLICT' });
  }

  private revisionConflict(currentRevision: number): never {
    throw new ConflictException({ code: 'DRAFT_REVISION_CONFLICT', currentRevision });
  }

  private async lockDraft(tx: Prisma.TransactionClient, organizationId: string, id: string) {
    const rows = await tx.$queryRaw<ContentDraft[]>`
      SELECT * FROM "ContentDraft" WHERE "id" = ${id} AND "organizationId" = ${organizationId} FOR UPDATE
    `;
    if (!rows[0]) throw new NotFoundException({ code: 'DRAFT_NOT_FOUND' });
    return rows[0];
  }

  private snapshot({ content, brandId, campaignId, attachments }: ContentDraft) {
    return { content, brandId, campaignId, attachments: storedAttachments(attachments).map((asset) => ({ ...asset })) };
  }

  private async pinAssets(
    tx: Prisma.TransactionClient, draftId: string, attachments: DraftAttachment[], verifyAssets?: VerifyAssets,
  ) {
    if (!attachments.length) return;
    if (!verifyAssets) throw new BadRequestException({ code: 'DRAFT_ATTACHMENT_NOT_VERIFIED' });
    await verifyAssets(tx, attachments);
    await tx.contentDraftFileReference.createMany({
      data: attachments.map(({ fileId }) => ({ draftId, fileId })),
      skipDuplicates: true,
    });
  }

  private async storeRevision(tx: Prisma.TransactionClient, draft: ContentDraft) {
    await tx.contentDraftRevision.createMany({
      data: {
        draftId: draft.id,
        revision: draft.revision,
        material: this.snapshot(draft),
        editedById: draft.lastEditedById ?? draft.createdById,
        createdAt: draft.updatedAt,
      },
      skipDuplicates: true,
    });
  }

  private async lockPlannedItem(tx: Prisma.TransactionClient, organizationId: string, campaignId: string | null, id: string) {
    if (!campaignId) throw new BadRequestException({ code: 'PLAN_CAMPAIGN_REQUIRED' });
    const [item] = await tx.$queryRaw<{ id: string; plannedDraftId: string | null }[]>`
      SELECT item."id", item."plannedDraftId" FROM "CampaignItem" item
      JOIN "Campaign" campaign ON campaign."id" = item."campaignId"
      WHERE item."id" = ${id} AND item."organizationId" = ${organizationId} AND item."campaignId" = ${campaignId}
        AND item."entityType" = 'FACEBOOK_PLAN'
        AND campaign."organizationId" = ${organizationId} AND campaign."deletedAt" IS NULL AND NOT campaign."archived"
      FOR UPDATE OF item FOR SHARE OF campaign
    `;
    if (!item) throw new NotFoundException({ code: 'PLAN_ITEM_NOT_FOUND' });
    return item;
  }

  private async assertReferences(
    tx: Prisma.TransactionClient,
    organizationId: string,
    input: Pick<DraftInput, 'brandId' | 'campaignId' | 'briefId'>,
  ) {
    const { brandId, campaignId } = input;
    if (input.briefId) {
      const brief = await tx.contentBrief.findFirst({ where: { id: input.briefId, organizationId } });
      if (!brief) throw new NotFoundException({ code: 'DRAFT_BRIEF_NOT_FOUND' });
      if (brief.brandId !== brandId || brief.campaignId !== campaignId) {
        throw new ConflictException({ code: 'DRAFT_BRIEF_CONTEXT_MISMATCH' });
      }
    }
    if (brandId !== null && brandId !== undefined) {
      const brand = await tx.aIBrandProfile.findUnique({ where: { id: brandId, organizationId }, select: { id: true } });
      if (!brand) throw new NotFoundException({ code: 'DRAFT_BRAND_NOT_FOUND' });
    }
    if (campaignId !== null && campaignId !== undefined) {
      const campaign = await tx.campaign.findUnique({
        where: { id: campaignId, organizationId, deletedAt: null, archived: false },
        select: { id: true },
      });
      if (!campaign) throw new NotFoundException({ code: 'DRAFT_CAMPAIGN_NOT_FOUND' });
      if (brandId) {
        const brands = await tx.campaignItem.findMany({
          where: { campaignId, organizationId, entityType: 'AI_BRAND_PROFILE' },
          select: { entityId: true },
        });
        if (brands.length && !brands.some(({ entityId }) => entityId === brandId)) {
          throw new ConflictException({ code: 'DRAFT_CAMPAIGN_BRAND_MISMATCH' });
        }
      }
    }
  }
}
