
import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ContentDraft, ContentDraftReview, ContentDraftReviewStatus, ContentDraftSnapshotKind, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { isDriveManagedUploadEnabled } from '../storage/drive-managed-rollout';
import { DRIVE_CONNECTION_KEY } from '../storage/storage.repository';
import {
  DRAFT_COMMAND_ID, DraftAttachment, DraftCaptionProvenance, DraftComponentReview, DraftComponentSubmission, DraftInput, DraftReceipt,
  DraftTarget, draftComponentHash, draftComponentMaterial, draftHash, materialHash, normalizeDraft, readCaptionProvenance, readCaptionRework, storedAttachments,
  type DraftCaptionRework,
  type DraftMaterial,
} from './content-draft-material';

type VerifyAssets = (tx: Prisma.TransactionClient, attachments: DraftAttachment[]) => Promise<void>;
type ResolveTarget = (tx: Prisma.TransactionClient, id: string) => Promise<DraftTarget | null>;
type ReviewPlan = { id: string; componentReviewRequired: boolean; archived: boolean; deletedAt: Date | null };

const SNAPSHOT_RETRY_CEILING = 30;
const SNAPSHOT_LEASE_MAX_MS = 5 * 60 * 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type DriveSnapshotReceipt = {
  storageConfigId: string;
  rootId: string;
  fileId: string;
  version: string;
  sha256: string;
};

function textSha256(text: string) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function claimableSnapshots(now: Date): Prisma.ContentDraftDriveSnapshotWhereInput {
  return {
    OR: [
      { status: { in: ['PENDING', 'FAILED'] }, attempts: { lt: SNAPSHOT_RETRY_CEILING }, nextAttemptAt: { lte: now } },
      { status: 'PROJECTING', claimUntil: { lte: now } },
    ],
  };
}

function componentReview(review: ContentDraftReview) {
  return review.component as unknown as DraftComponentReview | null;
}

function componentFileId(review: ContentDraftReview) {
  const material = review.material as unknown as { attachments: unknown };
  return storedAttachments(material.attachments)[0]?.fileId ?? null;
}


@Injectable()
export class ContentDraftRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(organizationId: string, id: string) {
    return this.prisma.contentDraft.findUnique({ where: { id, organizationId } });
  }

  findDraftPlan(organizationId: string, draftId: string, campaignId: string) {
    return this.prisma.campaignItem.findUnique({
      where: { organizationId, plannedDraftId: draftId, campaignId, entityType: 'FACEBOOK_PLAN' },
      select: { id: true, componentReviewRequired: true },
    });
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
          captionEditedById: actorId,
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
        await this.enqueueDriveSnapshot(tx, draft, 'SAVED', actorId);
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
      const { attachmentIds } = input;
      if (input.aiExecutionId && attachmentIds !== undefined) {
        const currentIds = storedAttachments(current.attachments).map(({ fileId }) => fileId);
        if (currentIds.length !== attachmentIds.length || currentIds.some((fileId, index) => fileId !== attachmentIds[index])) {
          throw new ConflictException({ code: 'DRAFT_AI_CAPTION_ATTACHMENTS_CHANGED' });
        }
      }
      if (current.campaignId !== content.campaignId) {
        const item = await tx.campaignItem.findUnique({ where: { plannedDraftId: id }, select: { id: true } });
        if (item) throw new ConflictException({ code: 'PLAN_DRAFT_CAMPAIGN_FIXED' });
      }
      await this.assertReferences(tx, organizationId, content);
      const plan = await this.lockReviewPlan(tx, current);
      const captionProvenance = await this.resolveCaptionProvenance(tx, current, content, actorId, input);
      if (attachments) await this.pinAssets(tx, id, attachments, verifyAssets);
      await this.storeRevision(tx, current);

      const draft = await tx.contentDraft.update({
        where: { id, organizationId },
        data: {
          ...content,
          lastEditedById: actorId ?? current.lastEditedById ?? current.createdById,
          captionEditedById: current.content === content.content && !input.aiExecutionId && input.restoreCaptionRevision === undefined
            ? current.captionEditedById
            : actorId ?? current.lastEditedById ?? current.createdById,
          captionProvenance: captionProvenance ? { ...captionProvenance } : Prisma.DbNull,
          ...(attachments ? { attachments: attachments.map((asset) => ({ ...asset })) } : {}),
          revision: { increment: 1 },
        },
      });
      await this.storeRevision(tx, draft);
      await this.enqueueDriveSnapshot(tx, draft, 'SAVED', draft.lastEditedById ?? draft.createdById);
      await this.invalidatePackageReviews(tx, draft);
      if (plan) {
        const slots = await this.readReviewSlots(tx, plan.id);
        const staleReviews = slots.flatMap(({ selectedReview }) => {
          if (!selectedReview || !componentReview(selectedReview)) return [];
          const scope = componentReview(selectedReview)!;
          const currentMaterial = draftComponentMaterial(scope.role, componentFileId(selectedReview), this.snapshot(draft));
          return currentMaterial && draftComponentHash(scope, draft.briefId, currentMaterial) === selectedReview.materialHash
            ? [] : [selectedReview.id];
        });
        if (staleReviews.length) {
          await tx.contentDraftReview.updateMany({
            where: { id: { in: staleReviews }, status: { in: ['PENDING', 'APPROVED'] } },
            data: { status: 'INVALIDATED', invalidatedAt: new Date() },
          });
        }
      }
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

  async listMyWork(organizationId: string, actorId: string) {
    const [assignedSlots, needsRevision, pendingReviews] = await Promise.all([
      this.prisma.campaignItemComponentSlot.findMany({
        where: {
          assigneeUserId: actorId,
          archivedAt: null,
          campaignItem: {
            organizationId,
            entityType: 'FACEBOOK_PLAN',
            campaign: { organizationId, deletedAt: null, archived: false },
          },
          OR: [
            { selectedReviewId: null },
            { selectedReview: { status: { not: 'APPROVED' } } },
          ],
        },
        orderBy: [{ dueAt: 'asc' }, { position: 'asc' }],
        take: 30,
        include: {
          selectedReview: { select: { id: true, status: true, reason: true } },
          campaignItem: {
            select: {
              id: true,
              campaignId: true,
              plannedTitle: true,
              plannedDraftId: true,
              campaign: { select: { id: true, name: true } },
            },
          },
        },
      }),
      this.prisma.contentDraftReview.findMany({
        where: {
          organizationId,
          status: 'CHANGES_REQUESTED',
          OR: [
            { submittedById: actorId },
            { draft: { organizationId, createdById: actorId } },
          ],
        },
        orderBy: [{ decidedAt: 'desc' }, { createdAt: 'desc' }],
        take: 25,
        include: { draft: { select: { revision: true } } },
      }),
      this.prisma.contentDraftReview.findMany({
        where: {
          organizationId,
          status: 'PENDING',
          submittedById: { not: actorId },
          draft: { organizationId },
        },
        orderBy: [{ createdAt: 'asc' }],
        take: 25,
        include: { draft: { select: { revision: true } } },
      }),
    ]);
    return { assignedSlots, needsRevision, pendingReviews };
  }

  async listProductionOverview(organizationId: string) {
    return this.prisma.campaignItem.findMany({
      where: {
        organizationId,
        entityType: 'FACEBOOK_PLAN',
        campaign: { organizationId, deletedAt: null, archived: false },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 60,
      include: {
        campaign: { select: { id: true, name: true } },
        componentSlots: {
          where: { archivedAt: null },
          orderBy: [{ position: 'asc' }],
          include: {
            selectedReview: { select: { id: true, status: true, reason: true } },
          },
        },
      },
    });
  }

  findReview(organizationId: string, draftId: string, id: string) {
    return this.prisma.contentDraftReview.findFirst({
      where: { organizationId, draftId, id, draft: { organizationId } },
      include: { draft: { select: { revision: true } } },
    });
  }

  findReviewById(organizationId: string, id: string) {
    return this.prisma.contentDraftReview.findFirst({
      where: { organizationId, id, draft: { organizationId } },
      include: { draft: { select: { revision: true } } },
    });
  }

  async saveProviderReceipt(
    organizationId: string,
    draftId: string,
    reviewId: string,
    receipt: Prisma.InputJsonValue,
  ) {
    return this.prisma.contentDraftReview.update({
      where: { id: reviewId, organizationId, draftId },
      data: { receipt },
      include: { draft: { select: { revision: true } } },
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

  async findComponentReviewReplay(
    organizationId: string, draftId: string, slotId: string, actorId: string, input: DraftComponentSubmission,
  ) {
    const review = await this.prisma.contentDraftReview.findUnique({
      where: { organizationId_commandId: { organizationId, commandId: input.commandId } },
    });
    if (review) this.assertReplay(review.requestHash, this.componentRequestHash(draftId, slotId, actorId, input));
    return review;
  }

  async readCaptionReworkFeedback(organizationId: string, draftId: string, slotId: string, reviewId: string) {
    const review = await this.prisma.contentDraftReview.findFirst({ where: { id: reviewId, organizationId, draftId } });
    return this.captionReworkFeedback(review, slotId);
  }

  assertCaptionReworkCurrent(
    organizationId: string, draftId: string, revision: number, actorId: string, rework: DraftCaptionRework,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const draft = await this.lockDraft(tx, organizationId, draftId);
      if (draft.revision !== revision) this.revisionConflict(draft.revision);
      const plan = await this.lockReviewPlan(tx, draft);
      return this.assertCaptionReworkSelection(tx, draft, plan, actorId, rework);
    });
  }

  private captionReworkFeedback(review: ContentDraftReview | null, slotId: string) {
    const component = review && componentReview(review);
    const material = review?.material as unknown as DraftMaterial | undefined;
    if (!review || review.status !== 'CHANGES_REQUESTED' || !review.reason || !component ||
        component.slotId !== slotId || component.role !== 'TEXT' || component.submittedVia !== 'AI' ||
        typeof material?.content !== 'string') {
      throw new ConflictException({ code: 'PLAN_AI_CAPTION_FEEDBACK_REQUIRED' });
    }
    return {
      reason: review.reason, original: material.content, plannedItemId: component.plannedItemId,
      rework: { slotId, reviewId: review.id, feedbackHash: draftHash([review.id, review.revision, review.materialHash, review.reason]) },
    };
  }

  private async assertCaptionReworkSelection(
    tx: Prisma.TransactionClient, draft: ContentDraft, plan: ReviewPlan | undefined, actorId: string, rework: DraftCaptionRework,
  ) {
    if (!plan || plan.archived || plan.deletedAt || !plan.componentReviewRequired) {
      throw new ConflictException({ code: 'PLAN_AI_CAPTION_FEEDBACK_REQUIRED' });
    }
    const slot = await tx.campaignItemComponentSlot.findUnique({
      where: { campaignItemId_id: { campaignItemId: plan.id, id: rework.slotId } },
      include: { selectedReview: true },
    });
    if (!slot || slot.archivedAt || slot.assignment !== 'AI' || slot.role !== 'TEXT' ||
        slot.selectedReviewId !== rework.reviewId || slot.selectedReview?.organizationId !== draft.organizationId ||
        slot.selectedReview.draftId !== draft.id) {
      throw new ConflictException({ code: 'PLAN_SLOT_SELECTION_CHANGED' });
    }
    if (slot.assigneeUserId && slot.assigneeUserId !== actorId) {
      throw new ForbiddenException({ code: 'PLAN_SLOT_ASSIGNEE_REQUIRED' });
    }
    const feedback = this.captionReworkFeedback(slot.selectedReview, slot.id);
    const component = componentReview(slot.selectedReview)!;
    const reviewedMaterial = slot.selectedReview.material as unknown as DraftMaterial;
    if (feedback.plannedItemId !== plan.id || feedback.rework.feedbackHash !== rework.feedbackHash ||
        reviewedMaterial.brandId !== draft.brandId || reviewedMaterial.campaignId !== draft.campaignId ||
        draftComponentHash(component, draft.briefId, reviewedMaterial) !== slot.selectedReview.materialHash) {
      throw new ConflictException({ code: 'PLAN_SLOT_SELECTION_CHANGED' });
    }
  }

  submitComponentReview(
    organizationId: string, draftId: string, slotId: string, actorId: string,
    input: DraftComponentSubmission, verifyAssets: VerifyAssets,
  ) {
    this.assertCommand(input.commandId);
    return this.prisma.$transaction(async (tx) => {
      const draft = await this.lockDraft(tx, organizationId, draftId);
      const requestHash = this.componentRequestHash(draftId, slotId, actorId, input);
      const where = { organizationId_commandId: { organizationId, commandId: input.commandId } };
      const replay = await tx.contentDraftReview.findUnique({ where });
      if (replay) {
        this.assertReplay(replay.requestHash, requestHash);
        return replay;
      }
      if (draft.revision !== input.revision) this.revisionConflict(draft.revision);
      const plan = await this.lockReviewPlan(tx, draft);
      if (!plan || plan.archived || plan.deletedAt || !plan.componentReviewRequired) {
        throw new NotFoundException({ code: 'PLAN_ITEM_NOT_FOUND' });
      }
      const slot = await tx.campaignItemComponentSlot.findUnique({
        where: { campaignItemId_id: { campaignItemId: plan.id, id: slotId } },
        include: { selectedReview: true },
      });
      if (!slot || slot.archivedAt) throw new NotFoundException({ code: 'PLAN_SLOT_NOT_FOUND' });
      const aiCaption = slot.assignment === 'AI' && slot.role === 'TEXT';
      const aiImage = slot.assignment === 'AI' && slot.role === 'IMAGE';
      if ((!aiCaption && !aiImage && slot.assignment !== 'HUMAN') || (slot.assigneeUserId && slot.assigneeUserId !== actorId)) {
        throw new ForbiddenException({ code: 'PLAN_SLOT_ASSIGNEE_REQUIRED' });
      }
      if (slot.selectedReviewId !== (input.expectedPreviousReviewId ?? null)) {
        throw new ConflictException({ code: 'PLAN_SLOT_SELECTION_CHANGED', selectedReviewId: slot.selectedReviewId });
      }
      const material = draftComponentMaterial(slot.role, input.fileId ?? null, this.snapshot(draft));
      if (!material) throw new BadRequestException({ code: 'PLAN_SLOT_MATERIAL_INVALID' });
      if (aiCaption) {
        const provenance = material.captionProvenance;
        if (provenance?.origin !== 'AI' || provenance.initiatingActorId !== actorId ||
            provenance.sourceSha256 !== textSha256(material.content)) {
          throw new ConflictException({ code: 'PLAN_SLOT_AI_CAPTION_REQUIRED' });
        }
        if (slot.selectedReview?.status === 'CHANGES_REQUESTED' || provenance.rework) {
          if (!provenance.rework || provenance.rework.slotId !== slot.id) {
            throw new ConflictException({ code: 'PLAN_AI_CAPTION_FEEDBACK_REQUIRED' });
          }
          await this.assertCaptionReworkSelection(tx, draft, plan, actorId, provenance.rework);
        }
      }
      await this.pinAssets(tx, draft.id, material.attachments, verifyAssets);

      let materialActorId: string | null = draft.captionEditedById ?? draft.lastEditedById ?? draft.createdById;
      if (input.fileId) {
        const file = await tx.file.findUnique({
          where: { id: input.fileId, organizationId }, select: { metadata: true },
        });
        const meta = file?.metadata as Record<string, unknown> | null;
        const isAiFile = meta?.origin === 'ai-generated' || Boolean(meta?.executionId);
        if (aiImage) {
          if (!isAiFile) {
            throw new BadRequestException({ code: 'PLAN_SLOT_AI_IMAGE_REQUIRED' });
          }
          materialActorId = typeof meta?.initiatingActorId === 'string' ? meta.initiatingActorId : actorId;
        } else {
          if (isAiFile) {
            throw new BadRequestException({ code: 'PLAN_SLOT_HUMAN_MATERIAL_REQUIRED' });
          }
          materialActorId = typeof meta?.uploadedById === 'string' ? meta.uploadedById : null;
        }
      }

      const component: DraftComponentReview = {
        plannedItemId: plan.id, slotId, role: slot.role, submittedVia: slot.assignment,
        materialActorId, previousReviewId: slot.selectedReviewId,
      };
      const expectedHash = draftComponentHash(component, draft.briefId, material);
      if (slot.selectedReview?.materialHash === expectedHash &&
          slot.selectedReview.status !== 'INVALIDATED') {
        throw new ConflictException({ code: 'PLAN_SLOT_NEW_MATERIAL_REQUIRED' });
      }
      await this.storeRevision(tx, draft);
      const inserted = await tx.contentDraftReview.createMany({
        data: {
          organizationId, draftId, revision: draft.revision, commandId: input.commandId,
          requestHash, submittedById: actorId, scopeKey: 'COMPONENT:' + slot.id + ':' + input.commandId,
          material: {
            ...material, attachments: material.attachments.map((asset) => ({ ...asset })),
            captionProvenance: material.captionProvenance ? { ...material.captionProvenance } : undefined,
          },
          component: { ...component }, materialHash: expectedHash,
        },
        skipDuplicates: true,
      });
      const review = await tx.contentDraftReview.findUniqueOrThrow({ where });
      this.assertReplay(review.requestHash, requestHash);
      if (!inserted.count) return review;

      if (slot.selectedReviewId) {
        await tx.contentDraftReview.updateMany({
          where: { id: slot.selectedReviewId, status: { in: ['PENDING', 'APPROVED'] } },
          data: { status: 'INVALIDATED', invalidatedAt: new Date() },
        });
      }
      await tx.campaignItemComponentSlot.update({
        where: { campaignItemId_id: { campaignItemId: plan.id, id: slot.id } },
        data: { selectedReviewId: review.id },
      });
      await this.invalidatePackageReviews(tx, draft);
      return review;
    });
  }

  private componentRequestHash(draftId: string, slotId: string, actorId: string, input: DraftComponentSubmission) {
    return draftHash([
      'component-review-v1', draftId, slotId, actorId, input.revision,
      input.fileId ?? null, input.expectedPreviousReviewId ?? null,
    ]);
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
      const selection = target ? await this.requireComponentSelection(tx, draft) : null;
      const targetScope = target ? target.kind + ':' + draftHash(target.url) : 'EDITORIAL';
      const scopePrefix = selection ? targetScope + ':' + selection.hash + ':' : null;
      const scopeKey = scopePrefix ? scopePrefix + commandId : targetScope;
      const duplicate = scopePrefix
        ? await tx.contentDraftReview.findFirst({
            where: {
              organizationId, draftId, revision, scopeKey: { startsWith: scopePrefix },
              status: { not: 'INVALIDATED' },
            },
          })
        : await tx.contentDraftReview.findUnique({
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
          componentSelectionHash: selection?.hash,
        },
        skipDuplicates: true,
      });
      const review = await tx.contentDraftReview.findUnique({ where: commandWhere });
      if (!review || !row.count) {
        if (!review) throw new ConflictException({ code: 'DRAFT_REVIEW_ALREADY_SUBMITTED' });
        this.assertReplay(review.requestHash, requestHash);
      }
      if (row.count) {
        await this.storeRevision(tx, draft);
        await this.enqueueDriveSnapshot(tx, draft, 'SUBMITTED', actorId);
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

      const component = componentReview(review);
      if (component) {
        if (changeTarget) throw new BadRequestException({ code: 'DRAFT_REVIEW_CHANGE_TARGET_INVALID' });
        const captionInitiator = readCaptionProvenance(draft.captionProvenance)?.initiatingActorId;
        if (component.materialActorId === actorId || (component.role === 'TEXT' &&
            (draft.captionEditedById === actorId || captionInitiator === actorId))) {
          throw new ForbiddenException({ code: 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER' });
        }
        await this.assertCurrentComponent(tx, draft, review, component, verifyAssets);
        const decided = await tx.contentDraftReview.update({
          where: { id: reviewId, organizationId },
          data: { status, reason, decidedById: actorId, decidedAt: new Date() },
        });
        if (decision === 'REQUEST_CHANGES') await this.invalidatePackageReviews(tx, draft);
        return decided;
      }

      const material = review.material as { content?: string; attachments?: unknown };
      const captionInitiator = readCaptionProvenance(draft.captionProvenance)?.initiatingActorId;
      if (material.content?.trim() && (actorId === draft.captionEditedById || actorId === captionInitiator)) {
        throw new ForbiddenException({ code: 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER' });
      }
      if (changeTarget !== null && (
        changeTarget === 'caption'
          ? !material.content?.trim()
          : !storedAttachments(material.attachments).some(({ fileId }) => changeTarget === `file:${fileId}`)
      )) throw new BadRequestException({ code: 'DRAFT_REVIEW_CHANGE_TARGET_INVALID' });

      const selection = await this.assertCurrentMaterial(tx, draft, review, resolveTarget, verifyAssets);
      if (selection?.actors.has(actorId)) throw new ForbiddenException({ code: 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER' });
      const decided = await tx.contentDraftReview.update({
        where: { id: reviewId, organizationId },
        data: { status, reason, changeTarget, decidedById: actorId, decidedAt: new Date() },
      });
      if (decision === 'APPROVE') {
        await this.storeRevision(tx, draft);
        await this.enqueueDriveSnapshot(tx, draft, 'APPROVED', actorId);
      }
      return decided;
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
      const recorded = await tx.contentDraftReview.update({
        where: { id: reviewId, organizationId },
        data: { receipt: receipt as unknown as Prisma.InputJsonValue },
      });
      await this.storeRevision(tx, draft);
      await this.enqueueDriveSnapshot(tx, draft, 'PUBLISHED', actorId);
      return recorded;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  listPendingDriveSnapshots(organizationId: string, now: Date, take: number) {
    const boundedTake = Number.isInteger(take) ? Math.min(100, Math.max(1, take)) : 1;
    return this.prisma.contentDraftDriveSnapshot.findMany({
      where: { organizationId, ...claimableSnapshots(now) },
      select: { id: true, organizationId: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: boundedTake,
    });
  }

  claimDriveSnapshot(id: string, claimId: string, now: Date, leaseUntil: Date) {
    const duration = leaseUntil.getTime() - now.getTime();
    if (!UUID_PATTERN.test(claimId) || !Number.isFinite(duration) || duration <= 0 || duration > SNAPSHOT_LEASE_MAX_MS) {
      throw new BadRequestException({ code: 'DRIVE_SNAPSHOT_CLAIM_INVALID' });
    }
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.contentDraftDriveSnapshot.updateMany({
        where: { id, ...claimableSnapshots(now) },
        data: { status: 'PROJECTING', claimId, claimUntil: leaseUntil, attempts: { increment: 1 } },
      });
      if (!claimed.count) return null;
      const row = await tx.contentDraftDriveSnapshot.findUniqueOrThrow({
        where: { id },
        include: { original: { select: { material: true, draft: { select: { organizationId: true } } } } },
      });
      const material = row.original.material as unknown as DraftMaterial;
      if (row.attempts > SNAPSHOT_RETRY_CEILING) {
        await tx.contentDraftDriveSnapshot.update({
          where: { id },
          data: { status: 'FAILED', failureCode: 'DRIVE_SNAPSHOT_RETRIES_EXHAUSTED', claimId: null, claimUntil: null },
        });
        return null;
      }
      if (row.organizationId !== row.original.draft.organizationId || typeof material?.content !== 'string' ||
          textSha256(material.content) !== row.sha256) {
        await tx.contentDraftDriveSnapshot.update({
          where: { id },
          data: { status: 'FAILED', attempts: SNAPSHOT_RETRY_CEILING, failureCode: 'DRIVE_SNAPSHOT_BYTES_CHANGED', claimId: null, claimUntil: null },
        });
        return null;
      }
      return {
        id, organizationId: row.organizationId, draftId: row.draftId, revision: row.revision,
        kind: row.kind, sha256: row.sha256, actorId: row.actorId, attempts: row.attempts,
        name: row.draftId + '-' + row.revision + '-' + row.kind.toLowerCase() + '.txt',
        text: material.content,
      };
    });
  }

  async retryDriveSnapshot(id: string, claimId: string, code: string, nextAttemptAt: Date) {
    const now = new Date();
    if (!/^DRIVE_[A-Z0-9_]{1,57}$/.test(code) || !Number.isFinite(nextAttemptAt.getTime()) || nextAttemptAt <= now) {
      throw new BadRequestException({ code: 'DRIVE_SNAPSHOT_RETRY_INVALID' });
    }
    const retry = await this.prisma.contentDraftDriveSnapshot.updateMany({
      where: { id, claimId, status: 'PROJECTING', claimUntil: { gt: now } },
      data: { status: 'FAILED', failureCode: code, nextAttemptAt, claimId: null, claimUntil: null },
    });
    return retry.count === 1;
  }

  async finishDriveSnapshot(id: string, claimId: string, receipt: DriveSnapshotReceipt) {
    const now = new Date();
    if (!receipt.storageConfigId || !/^[A-Za-z0-9_-]{1,256}$/.test(receipt.rootId) ||
        !/^[A-Za-z0-9_-]{1,256}$/.test(receipt.fileId) || !/^[1-9][0-9]{0,19}$/.test(receipt.version) ||
        !/^[a-f0-9]{64}$/.test(receipt.sha256)) {
      throw new BadRequestException({ code: 'DRIVE_SNAPSHOT_RECEIPT_INVALID' });
    }
    return this.prisma.$transaction(async (tx) => {
      const where = { id, status: 'PROJECTING' as const, claimId, sha256: receipt.sha256, claimUntil: { gt: now } };
      const snapshot = await tx.contentDraftDriveSnapshot.findFirst({ where, select: { organizationId: true } });
      if (!snapshot) return false;
      const [config] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "StorageProviderConfig"
        WHERE "organizationId" = ${snapshot.organizationId} AND "id" = ${receipt.storageConfigId}
          AND "type" = 'GOOGLE_DRIVE' AND "accountFingerprint" = ${DRIVE_CONNECTION_KEY}
          AND "bucket" = ${receipt.rootId} AND "credentials" IS NOT NULL
          AND "lastHealthCheck" IS NOT NULL AND "lastHealthError" IS NULL
        FOR SHARE
      `;
      if (!config) return false;
      const updated = await tx.contentDraftDriveSnapshot.updateMany({
        where,
        data: {
          status: 'READY', storageConfigId: receipt.storageConfigId, rootId: receipt.rootId,
          fileId: receipt.fileId, fileVersion: receipt.version, claimId: null, claimUntil: null, failureCode: null,
        },
      });
      return updated.count === 1;
    });
  }

  listDraftDriveSnapshots(organizationId: string, draftId: string, revision: number) {
    return this.prisma.contentDraftDriveSnapshot.findMany({
      where: { organizationId, draftId, revision },
      select: { kind: true, status: true, failureCode: true, updatedAt: true },
      orderBy: { kind: 'asc' },
    });
  }

  private async enqueueDriveSnapshot(
    tx: Prisma.TransactionClient, draft: ContentDraft, kind: ContentDraftSnapshotKind, actorId: string,
  ) {
    if (!draft.content.length || !isDriveManagedUploadEnabled(draft.organizationId)) return;
    if (kind === 'SAVED') {
      await tx.contentDraftDriveSnapshot.updateMany({
        where: {
          organizationId: draft.organizationId, draftId: draft.id, revision: { lt: draft.revision }, kind,
          attempts: 0, status: 'PENDING',
        },
        data: { status: 'SUPERSEDED' },
      });
    }
    await tx.contentDraftDriveSnapshot.createMany({
      data: { organizationId: draft.organizationId, draftId: draft.id, revision: draft.revision, kind, actorId, sha256: textSha256(draft.content) },
      skipDuplicates: true,
    });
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
    const selection = target ? await this.requireComponentSelection(tx, draft) : null;
    if (review.decidedById && selection?.actors.has(review.decidedById) && review.status === 'APPROVED') {
      throw new ConflictException({ code: 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER' });
    }
    if ((selection?.hash ?? null) !== review.componentSelectionHash) {
      throw new ConflictException({ code: 'PLAN_SLOT_SELECTION_CHANGED' });
    }
    await verifyAssets(tx, material.attachments);
    return selection;
  }

  private async invalidatePackageReviews(tx: Prisma.TransactionClient, draft: ContentDraft) {
    await tx.contentDraftReview.updateMany({
      where: {
        organizationId: draft.organizationId, draftId: draft.id, status: { in: ['PENDING', 'APPROVED'] },
        component: { equals: Prisma.DbNull }, receipt: { equals: Prisma.DbNull },
      },
      data: { status: 'INVALIDATED', invalidatedAt: new Date() },
    });
  }

  private async lockReviewPlan(tx: Prisma.TransactionClient, draft: ContentDraft): Promise<ReviewPlan | undefined> {
    const [plan] = await tx.$queryRaw<ReviewPlan[]>`
      SELECT item."id", item."componentReviewRequired", campaign."archived", campaign."deletedAt"
      FROM "CampaignItem" item JOIN "Campaign" campaign ON campaign."id" = item."campaignId"
      WHERE item."plannedDraftId" = ${draft.id} AND item."organizationId" = ${draft.organizationId}
        AND item."campaignId" = ${draft.campaignId} AND item."entityType" = 'FACEBOOK_PLAN'
        AND campaign."organizationId" = ${draft.organizationId}
      FOR UPDATE OF item FOR SHARE OF campaign
    `;
    return plan;
  }

  private readReviewSlots(tx: Prisma.TransactionClient, planId: string) {
    return tx.campaignItemComponentSlot.findMany({
      where: { campaignItemId: planId, archivedAt: null },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      include: { selectedReview: true },
    });
  }

  private async assertCurrentComponent(
    tx: Prisma.TransactionClient, draft: ContentDraft, review: ContentDraftReview,
    component: DraftComponentReview, verifyAssets: VerifyAssets,
  ) {
    const plan = await this.lockReviewPlan(tx, draft);
    if (!plan || plan.id !== component.plannedItemId || plan.archived || plan.deletedAt) {
      throw new ConflictException({ code: 'PLAN_SLOT_SELECTION_CHANGED' });
    }
    const slot = await tx.campaignItemComponentSlot.findUnique({
      where: { campaignItemId_id: { campaignItemId: plan.id, id: component.slotId } },
    });
    if (!slot || slot.archivedAt || slot.role !== component.role || slot.assignment !== component.submittedVia ||
        slot.selectedReviewId !== review.id) {
      throw new ConflictException({ code: 'PLAN_SLOT_SELECTION_CHANGED' });
    }
    const material = draftComponentMaterial(slot.role, componentFileId(review), this.snapshot(draft));
    if (!material || draftComponentHash(component, draft.briefId, material) !== review.materialHash) {
      throw new ConflictException({ code: 'PLAN_SLOT_MATERIAL_CHANGED' });
    }
    await verifyAssets(tx, material.attachments);
  }

  private async requireComponentSelection(tx: Prisma.TransactionClient, draft: ContentDraft) {
    const plan = await this.lockReviewPlan(tx, draft);
    if (!plan?.componentReviewRequired) return null;
    if (plan.archived || plan.deletedAt) throw new ConflictException({ code: 'PLAN_SLOT_REVIEW_REQUIRED' });
    const material = this.snapshot(draft);
    const slots = await this.readReviewSlots(tx, plan.id);
    const approved: string[][] = [];
    const media: string[] = [];
    const actors = new Set<string>();
    let caption = false;
    for (const slot of slots) {
      const review = slot.selectedReview;
      if (!review) {
        if (slot.required) throw new ConflictException({ code: 'PLAN_SLOT_REVIEW_REQUIRED', slotId: slot.id });
        continue;
      }
      const component = componentReview(review);
      const fileId = componentFileId(review);
      const selected = draftComponentMaterial(slot.role, fileId, material);
      if (!component || component.plannedItemId !== plan.id || component.slotId !== slot.id || component.role !== slot.role ||
          component.submittedVia !== slot.assignment || review.organizationId !== draft.organizationId || review.draftId !== draft.id ||
          review.status !== 'APPROVED' || !selected || draftComponentHash(component, draft.briefId, selected) !== review.materialHash) {
        throw new ConflictException({ code: 'PLAN_SLOT_REVIEW_REQUIRED', slotId: slot.id });
      }
      approved.push([slot.id, review.id, review.materialHash]);
      if (fileId) {
        media.push(fileId);
      } else {
        caption = true;
        const captionEditor = draft.captionEditedById ?? draft.lastEditedById ?? draft.createdById;
        const captionInitiator = readCaptionProvenance(draft.captionProvenance)?.initiatingActorId;
        if (review.decidedById === captionEditor || (captionInitiator && review.decidedById === captionInitiator)) {
          throw new ConflictException({ code: 'PLAN_SLOT_REVIEW_REQUIRED', slotId: slot.id });
        }
        actors.add(captionEditor);
        if (captionInitiator) actors.add(captionInitiator);
      }
      actors.add(review.submittedById);
      if (component.materialActorId) actors.add(component.materialActorId);
    }
    if (caption !== Boolean(material.content.trim()) || media.length !== material.attachments.length ||
        media.some((fileId, index) => material.attachments[index].fileId !== fileId)) {
      throw new ConflictException({ code: 'PLAN_SLOT_MATERIAL_UNCOVERED' });
    }
    // Include all ordered active slot rules so removing or adding a slot changes a pending release snapshot.
    const hash = draftHash(['component-selection-v1', plan.id, slots.map((slot) =>
      [slot.id, slot.role, slot.required, slot.assignment]), approved]);
    return { hash, actors };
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

  private async resolveCaptionProvenance(
    tx: Prisma.TransactionClient, draft: ContentDraft, content: ReturnType<typeof normalizeDraft>,
    actorId: string | undefined, input: Pick<DraftInput, 'aiExecutionId' | 'restoreCaptionRevision'>,
  ): Promise<DraftCaptionProvenance | null> {
    const { aiExecutionId: executionId, restoreCaptionRevision } = input;
    if (restoreCaptionRevision !== undefined) {
      if (executionId !== undefined) throw new BadRequestException({ code: 'DRAFT_CAPTION_SOURCE_CONFLICT' });
      if (!actorId || !Number.isSafeInteger(restoreCaptionRevision) ||
          restoreCaptionRevision < 1 || restoreCaptionRevision >= draft.revision) {
        throw new ConflictException({ code: 'DRAFT_CAPTION_RESTORE_MISMATCH' });
      }
      const version = await tx.contentDraftRevision.findUnique({
        where: { draftId_revision: { draftId: draft.id, revision: restoreCaptionRevision } },
        select: { material: true },
      });
      const material = version?.material as unknown as DraftMaterial | undefined;
      if (material?.content !== content.content) throw new ConflictException({ code: 'DRAFT_CAPTION_RESTORE_MISMATCH' });
      return readCaptionProvenance(material.captionProvenance);
    }

    const existing = readCaptionProvenance(draft.captionProvenance);
    if (executionId === undefined) {
      if (!existing) return null;
      return draft.content === content.content ? existing : { ...existing, origin: 'HYBRID' };
    }
    if (!actorId || !DRAFT_COMMAND_ID.test(executionId)) {
      throw new BadRequestException({ code: 'DRAFT_AI_EXECUTION_INVALID' });
    }

    // AIExecution owns the charge and result. A settled receipt can be applied
    // while AI is disabled because this path performs only a tenant-scoped read.
    const execution = await tx.aIExecution.findFirst({
      where: {
        id: executionId, organizationId: draft.organizationId, actorId,
        operation: 'TEXT', status: 'SETTLED', outcomeCode: null,
      },
      select: {
        result: true, actorId: true, provider: true, actualModel: true, promptVersion: true, task: true,
        providerRequestId: true, costUsd: true, settledAt: true,
      },
    });
    const result = execution?.result as {
      text?: unknown; draftId?: unknown; baseRevision?: unknown;
      context?: { brandId?: unknown; campaignId?: unknown; briefId?: unknown; rework?: unknown };
    } | null | undefined;
    if (!execution?.providerRequestId || !execution.actualModel || execution.costUsd === null || !execution.settledAt ||
        result?.draftId !== draft.id || result?.baseRevision !== draft.revision || result.text !== content.content ||
        !content.content.trim() || content.brandId !== draft.brandId || content.campaignId !== draft.campaignId ||
        (content.briefId !== undefined && content.briefId !== draft.briefId) ||
        result.context?.brandId !== draft.brandId || result.context?.campaignId !== draft.campaignId ||
        (result.context?.briefId ?? null) !== draft.briefId) {
      throw new ConflictException({ code: 'DRAFT_AI_CANDIDATE_MISMATCH' });
    }
    const rework = execution.task === 'AI_REWORK' ? readCaptionRework(result.context?.rework) : null;
    if (execution.task === 'AI_REWORK') {
      if (!rework) throw new ConflictException({ code: 'DRAFT_AI_CANDIDATE_MISMATCH' });
      await this.assertCaptionReworkSelection(tx, draft, await this.lockReviewPlan(tx, draft), actorId, rework);
    }
    return {
      origin: 'AI', executionId, initiatingActorId: execution.actorId, provider: execution.provider,
      model: execution.actualModel, promptVersion: execution.promptVersion, sourceSha256: textSha256(content.content),
      ...(rework ? { rework } : {}),
    };
  }

  private snapshot({ content, brandId, campaignId, attachments, captionProvenance }: ContentDraft) {
    const provenance = readCaptionProvenance(captionProvenance);
    return {
      content, brandId, campaignId, attachments: storedAttachments(attachments).map((asset) => ({ ...asset })),
      ...(provenance ? { captionProvenance: { ...provenance } } : {}),
    };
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
