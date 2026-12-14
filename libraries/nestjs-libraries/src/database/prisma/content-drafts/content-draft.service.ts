
import { parseDriveOriginalLocator } from '@postmill-ai/provider-google-drive';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { ContentDraft, ContentDraftReview, ContentDraftReviewStatus, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { mkdtemp, open, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromBuffer } from '../../../upload/file-type.compat';
import { assertStorageHeadroom } from '../../../upload/storage-headroom';
import { checkUploadLimit, UPLOAD_LIMITS } from '../../../upload/upload-limits';
import { FileService } from '../file/file.service';
import { GroupDistributionService } from '../group-distribution/group-distribution.service';
import {
  DRAFT_COMMAND_ID, DraftAttachment, DraftComponentReview, DraftComponentSubmission, DraftInput, DraftMaterial,
  DraftProvenanceOrigin, DraftReceipt, DraftReviewQueue, DraftTarget, draftLink, readCaptionProvenance,
  normalizeDraft, storedAttachments,
} from './content-draft-material';
import { isDriveManagedUploadEnabled } from '../storage/drive-managed-rollout';
import { ContentDraftRepository, type DriveSnapshotReceipt } from './content-draft.repository';

const PAGE_SIZE = 50;
const FILE_SIGNATURE_BYTES = 8192;
const FILE_READ_TIMEOUT_MS = 30_000;
const FILE_DOWNLOAD_TIMEOUT_MS = 120_000;
const MAX_CONCURRENT_DOWNLOADS = 6;

function privateAttachmentLinks(value: unknown, resourcePath: string) {
  return storedAttachments(value).map((asset) => ({
    ...asset,
    path: resourcePath + '/attachments/' + encodeURIComponent(asset.fileId) + '?inline=1',
  }));
}

function reviewAssets(review: ContentDraftReview) {
  return storedAttachments((review.material as unknown as DraftMaterial).attachments);
}
function draftResponse({ id, revision, content, brandId, campaignId, briefId, attachments, captionProvenance }: ContentDraft) {
  return {
    id, revision, content, brandId, campaignId, briefId, captionProvenance: readCaptionProvenance(captionProvenance),
    attachments: privateAttachmentLinks(attachments, '/content-drafts/' + encodeURIComponent(id)),
  };
}

function computeOriginSummary(
  component: DraftComponentReview | null,
  captionProvenance: ReturnType<typeof readCaptionProvenance>,
  attachments: DraftAttachment[],
): DraftProvenanceOrigin {
  if (component) {
    if (component.role === 'TEXT' && captionProvenance?.origin === 'HYBRID') return 'HYBRID';
    return component.submittedVia === 'AI' ? 'AI' : 'HUMAN';
  }
  if (captionProvenance?.origin === 'HYBRID') return 'HYBRID';
  const hasAiCaption = captionProvenance?.origin === 'AI';
  const hasAiAttachment = attachments.some((a) => a.name.startsWith('studio-'));
  const hasHumanAttachment = attachments.some((a) => !a.name.startsWith('studio-'));
  if (hasAiCaption && hasHumanAttachment) return 'HYBRID';
  if (!hasAiCaption && hasAiAttachment && (hasHumanAttachment || Boolean(captionProvenance === null))) return 'HYBRID';
  if (hasAiCaption || hasAiAttachment) return 'AI';
  return 'HUMAN';
}

function reviewResponse(review: ContentDraftReview & { draft?: { revision: number } }) {
  const {
    id, draftId, revision, status, material, materialHash, submittedById, decidedById, reason,
    createdAt, decidedAt, invalidatedAt, receipt, target, changeTarget, component,
  } = review;
  const snapshot = material as unknown as DraftMaterial;
  const manualReceipt = receipt as unknown as DraftReceipt | null;
  const parsedComponent = component as unknown as DraftComponentReview | null;
  const parsedCaption = readCaptionProvenance(snapshot.captionProvenance);
  const parsedAttachments = storedAttachments(snapshot.attachments);
  const originSummary = computeOriginSummary(parsedComponent, parsedCaption, parsedAttachments);
  return {
    id, draftId, revision, status, content: snapshot.content, brandId: snapshot.brandId,
    captionProvenance: parsedCaption,
    originSummary,
    campaignId: snapshot.campaignId, attachments: privateAttachmentLinks(
      snapshot.attachments, '/content-drafts/' + encodeURIComponent(draftId) + '/reviews/' + encodeURIComponent(id),
    ),
    target: target as unknown as DraftTarget | null, materialHash, submittedById, decidedById,
    reason, changeTarget, component: parsedComponent,
    createdAt, decidedAt, invalidatedAt, receipt: manualReceipt,
    handoffState: manualReceipt?.status ?? (
      target && status === 'APPROVED' && (!review.draft || review.draft.revision === revision) ? 'READY' : 'NOT_READY'
    ),
  };
}

function groupReference(url: string) {
  try {
    const link = draftLink(url, 'DRAFT_TARGET_INVALID_URL');
    const matches = /^\/groups\/([A-Za-z0-9._-]+)\/?$/.exec(link.pathname);
    if (!matches || link.port || !['facebook.com', 'www.facebook.com', 'm.facebook.com'].includes(link.hostname)) {
      return null;
    }
    const groupId = matches[1].toLowerCase();
    if (groupId === '.' || groupId === '..' || groupId === 'feed' || groupId === 'discover') return null;
    return { groupId, url: 'https://www.facebook.com/groups/' + groupId };
  } catch {
    return null;
  }
}

@Injectable()
export class ContentDraftService {
  private activeDownloads = 0;
  private reservedDownloadBytes = 0;
  constructor(
    private readonly repository: ContentDraftRepository,
    private readonly files: FileService,
    private readonly groups: GroupDistributionService,
  ) {}

  async list(organizationId: string, page: number, campaignId?: string) {
    if (campaignId !== undefined && (typeof campaignId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(campaignId))) {
      throw new BadRequestException('Invalid campaign ID');
    }
    const rows = await this.repository.list(organizationId, this.offset(page), PAGE_SIZE + 1, campaignId);
    return this.page(rows, ({ id, content, updatedAt }) => ({ id, content: content.slice(0, 1024), updatedAt }));
  }

  async read(organizationId: string, id: string) {
    return this.withPlanning(await this.requireDraft(organizationId, id));
  }

  private async withPlanning(draft: ContentDraft) {
    const [plan, driveSnapshots] = await Promise.all([
      draft.campaignId ? this.repository.findDraftPlan(draft.organizationId, draft.id, draft.campaignId) : null,
      isDriveManagedUploadEnabled(draft.organizationId)
        ? this.repository.listDraftDriveSnapshots(draft.organizationId, draft.id, draft.revision) : [],
    ]);
    return {
      ...draftResponse(draft), plannedItemId: plan?.id ?? null,
      componentReviewRequired: plan?.componentReviewRequired ?? false,
      driveSnapshots,
    };
  }

  listPendingDriveSnapshots(organizationId: string, now: Date, take: number) {
    return this.repository.listPendingDriveSnapshots(organizationId, now, take);
  }

  claimDriveSnapshot(id: string, claimId: string, now: Date, leaseUntil: Date) {
    return this.repository.claimDriveSnapshot(id, claimId, now, leaseUntil);
  }

  retryDriveSnapshot(id: string, claimId: string, code: string, nextAttemptAt: Date) {
    return this.repository.retryDriveSnapshot(id, claimId, code, nextAttemptAt);
  }

  finishDriveSnapshot(id: string, claimId: string, receipt: DriveSnapshotReceipt) {
    return this.repository.finishDriveSnapshot(id, claimId, receipt);
  }

  private async requireDraft(organizationId: string, id: string) {
    const draft = await this.repository.findById(organizationId, id);
    if (!draft) throw new NotFoundException({ code: 'DRAFT_NOT_FOUND' });
    return draft;
  }

  async create(organizationId: string, actorId: string, commandId: string, input: DraftInput) {
    normalizeDraft(input);
    if (!DRAFT_COMMAND_ID.test(commandId)) throw new BadRequestException({ code: 'DRAFT_INVALID_COMMAND' });
    if (!input.attachmentIds?.length) {
      return this.withPlanning(await this.repository.create(organizationId, actorId, commandId, input));
    }

    const replay = await this.repository.findCreateReplay(organizationId, actorId, commandId, input);
    if (replay) return this.withPlanning(replay);
    const checked = await this.inspectAssets(organizationId, input.attachmentIds);
    return this.withPlanning(await this.repository.create(
      organizationId, actorId, commandId, input, checked.assets, checked.verify,
    ));
  }

  async save(organizationId: string, id: string, revision: number, input: DraftInput, actorId: string) {
    normalizeDraft(input);
    if (input.attachmentIds === undefined || input.aiExecutionId) {
      return this.withPlanning(await this.repository.save(organizationId, id, revision, input, actorId));
    }

    const draft = await this.requireDraft(organizationId, id);
    if (draft.revision !== revision) throw new ConflictException({ code: 'DRAFT_REVISION_CONFLICT', currentRevision: draft.revision });
    const checked = await this.inspectAssets(organizationId, input.attachmentIds);
    // Reordering or retaining an existing reference must not silently replace its bytes.
    this.compareAssets(storedAttachments(draft.attachments).filter((asset) => input.attachmentIds!.includes(asset.fileId)), checked.assets);
    return this.withPlanning(await this.repository.save(
      organizationId, id, revision, input, actorId, checked.assets, checked.verify,
    ));
  }

  async versions(organizationId: string, id: string, page: number) {
    const rows = await this.repository.versions(organizationId, id, this.offset(page), PAGE_SIZE + 1);
    return this.page(rows, ({ revision, material, editedById, createdAt }) => {
      const { content, brandId, campaignId, attachments } = material as unknown as DraftMaterial;
      return {
        revision, editedById, createdAt, content, brandId, campaignId,
        captionProvenance: readCaptionProvenance((material as unknown as DraftMaterial).captionProvenance),
        attachments: privateAttachmentLinks(attachments, '/content-drafts/' + encodeURIComponent(id) + '/versions/' + revision),
      };
    });
  }

  async manualTargets(organizationId: string, page: number) {
    const offset = this.offset(page);
    const [manual, groups] = await Promise.all([
      this.repository.listManualTargets(organizationId, offset, PAGE_SIZE + 1),
      this.groups.listActiveDraftTargets(organizationId, offset, PAGE_SIZE + 1),
    ]);
    const groupTargets = new Map<string, DraftTarget>();
    for (const group of groups.slice(0, PAGE_SIZE)) {
      const reference = groupReference(group.groupUrl);
      if (reference && !groupTargets.has(reference.url)) {
        groupTargets.set(reference.url, { id: group.id, name: group.name, url: reference.url, kind: 'FACEBOOK_GROUP' });
      }
    }
    return {
      items: [
        ...manual.slice(0, PAGE_SIZE).map((entry): DraftTarget => ({ ...entry, kind: 'MANUAL' })),
        ...groupTargets.values(),
      ],
      hasMore: manual.length > PAGE_SIZE || groups.length > PAGE_SIZE,
    };
  }

  async createManualTarget(
    organizationId: string, actorId: string, input: { name: string; url: string; kind: DraftTarget['kind'] },
  ): Promise<DraftTarget> {
    const name = input.name.trim();
    if (!name) throw new BadRequestException({ code: 'DRAFT_TARGET_NAME_REQUIRED' });
    const url = draftLink(input.url, 'DRAFT_TARGET_INVALID_URL').href;
    if (url.length > 2048) throw new BadRequestException({ code: 'DRAFT_TARGET_INVALID_URL' });
    const group = groupReference(url);
    if (input.kind === 'FACEBOOK_GROUP') {
      if (!group) throw new BadRequestException({ code: 'DRAFT_TARGET_INVALID_GROUP_URL' });
      const row = await this.groups.registerDraftTarget(organizationId, name, group.url, group.groupId);
      if (!row.active) throw new ConflictException({ code: 'DRAFT_TARGET_INACTIVE' });
      return { id: row.id, name: row.name, url: group.url, kind: 'FACEBOOK_GROUP' };
    }
    if (group) throw new BadRequestException({ code: 'DRAFT_TARGET_REQUIRES_GROUP_KIND' });
    return { ...await this.repository.createManualTarget(organizationId, actorId, name, url), kind: 'MANUAL' };
  }

  async reviews(
    organizationId: string,
    draftId: string | undefined,
    page: number,
    status?: ContentDraftReviewStatus,
    queue?: DraftReviewQueue,
  ) {
    if (draftId) await this.read(organizationId, draftId);
    const effectiveStatus = queue === 'CHANGES_REQUESTED' ? 'CHANGES_REQUESTED' : status;
    const rows = await this.repository.listReviews(organizationId, draftId, this.offset(page), PAGE_SIZE + 1, effectiveStatus);
    const mapped = this.page(rows, reviewResponse);
    if (!queue || queue === 'ALL' || queue === 'CHANGES_REQUESTED') return mapped;
    const filtered = mapped.items.filter((item) => {
      if (queue === 'PACKAGE') return !item.component;
      return item.originSummary === queue;
    });
    return { items: filtered, hasMore: mapped.hasMore };
  }

  async myWork(organizationId: string, actorId: string) {
    const { assignedSlots, needsRevision, pendingReviews } = await this.repository.listMyWork(organizationId, actorId);
    const eligibleApprovals = pendingReviews
      .map(reviewResponse)
      .filter((review) =>
        review.submittedById !== actorId &&
        review.component?.materialActorId !== actorId &&
        review.captionProvenance?.initiatingActorId !== actorId,
      );
    return {
      assignedSlots: assignedSlots.map((slot) => ({
        slotId: slot.id,
        plannedItemId: slot.campaignItem.id,
        plannedTitle: slot.campaignItem.plannedTitle || slot.campaignItem.id,
        campaignId: slot.campaignItem.campaignId,
        campaignName: slot.campaignItem.campaign.name,
        draftId: slot.campaignItem.plannedDraftId,
        role: slot.role,
        assignment: slot.assignment,
        required: slot.required,
        dueAt: slot.dueAt ? slot.dueAt.toISOString() : null,
        reviewStatus: slot.selectedReview?.status ?? null,
        reviewReason: slot.selectedReview?.reason ?? null,
      })),
      needsRevision: needsRevision.map(reviewResponse),
      pendingApprovals: eligibleApprovals,
    };
  }

  async productionOverview(organizationId: string) {
    const items = await this.repository.listProductionOverview(organizationId);
    const mapped = items.map((item) => {
      const slots = item.componentSlots.map((slot) => ({
        slotId: slot.id,
        role: slot.role,
        assignment: slot.assignment,
        assigneeUserId: slot.assigneeUserId,
        required: slot.required,
        dueAt: slot.dueAt ? slot.dueAt.toISOString() : null,
        reviewStatus: slot.selectedReview?.status ?? null,
        reviewReason: slot.selectedReview?.reason ?? null,
      }));
      const hasHuman = slots.some((s) => s.assignment === 'HUMAN');
      const hasAi = slots.some((s) => s.assignment === 'AI');
      const mode: 'HUMAN' | 'AI' | 'HYBRID' =
        hasHuman && hasAi ? 'HYBRID' : hasAi ? 'AI' : 'HUMAN';
      return {
        plannedItemId: item.id,
        plannedTitle: item.plannedTitle || item.id,
        campaignId: item.campaignId,
        campaignName: item.campaign.name,
        draftId: item.plannedDraftId,
        mode,
        slots,
        updatedAt: item.updatedAt.toISOString(),
      };
    });
    return {
      items: mapped,
      counts: {
        human: mapped.filter((i) => i.mode === 'HUMAN').length,
        ai: mapped.filter((i) => i.mode === 'AI').length,
        hybrid: mapped.filter((i) => i.mode === 'HYBRID').length,
      },
    };
  }

  async readReviewForOrganization(organizationId: string, reviewId: string) {
    const review = await this.repository.findReviewById(organizationId, reviewId);
    if (!review) throw new NotFoundException({ code: 'DRAFT_REVIEW_NOT_FOUND' });
    return reviewResponse(review);
  }

  async saveProviderReceipt(
    organizationId: string,
    draftId: string,
    reviewId: string,
    receipt: DraftReceipt,
  ) {
    const updated = await this.repository.saveProviderReceipt(
      organizationId,
      draftId,
      reviewId,
      receipt as unknown as Prisma.InputJsonValue,
    );
    return reviewResponse(updated);
  }

  async submitReview(
    organizationId: string, id: string, actorId: string,
    { revision, commandId, targetId = null }: { revision: number; commandId: string; targetId?: string | null },
  ) {
    if (!DRAFT_COMMAND_ID.test(commandId)) throw new BadRequestException({ code: 'DRAFT_INVALID_COMMAND' });
    const replay = await this.repository.findReviewReplay(organizationId, id, actorId, revision, commandId, targetId);
    if (replay) return reviewResponse(replay);
    const draft = await this.requireDraft(organizationId, id);
    if (draft.revision !== revision) throw new ConflictException({ code: 'DRAFT_REVISION_CONFLICT', currentRevision: draft.revision });
    const verify = await this.checkSnapshotAssets(organizationId, storedAttachments(draft.attachments));
    return reviewResponse(await this.repository.submitReview(
      organizationId, id, actorId, revision, commandId, targetId, this.targetResolver(organizationId), verify,
    ));
  }

  readCaptionReworkFeedback(organizationId: string, draftId: string, slotId: string, reviewId: string) {
    return this.repository.readCaptionReworkFeedback(organizationId, draftId, slotId, reviewId);
  }

  assertCaptionReworkCurrent(
    ...args: Parameters<ContentDraftRepository['assertCaptionReworkCurrent']>
  ) {
    return this.repository.assertCaptionReworkCurrent(...args);
  }

  async submitComponentReview(
    organizationId: string, id: string, slotId: string, actorId: string, input: DraftComponentSubmission,
  ) {
    if (!DRAFT_COMMAND_ID.test(input.commandId)) throw new BadRequestException({ code: 'DRAFT_INVALID_COMMAND' });
    const replay = await this.repository.findComponentReviewReplay(organizationId, id, slotId, actorId, input);
    if (replay) return reviewResponse(replay);
    const draft = await this.requireDraft(organizationId, id);
    if (draft.revision !== input.revision) {
      throw new ConflictException({ code: 'DRAFT_REVISION_CONFLICT', currentRevision: draft.revision });
    }
    const expected = input.fileId ? storedAttachments(draft.attachments).filter(({ fileId }) => fileId === input.fileId) : [];
    if (input.fileId && !expected.length) throw new BadRequestException({ code: 'PLAN_SLOT_MATERIAL_INVALID' });
    const verify = await this.checkSnapshotAssets(organizationId, expected);
    return reviewResponse(await this.repository.submitComponentReview(organizationId, id, slotId, actorId, input, verify));
  }

  async decideReview(
    organizationId: string, id: string, reviewId: string, actorId: string,
    { decision, reason, changeTarget }: { decision: 'APPROVE' | 'REQUEST_CHANGES'; reason?: string; changeTarget?: string },
  ) {
    const feedback = reason?.trim() || null;
    if (decision === 'REQUEST_CHANGES' && !feedback) throw new BadRequestException({ code: 'DRAFT_REVIEW_REASON_REQUIRED' });
    if (changeTarget !== undefined && decision !== 'REQUEST_CHANGES') {
      throw new BadRequestException({ code: 'DRAFT_REVIEW_CHANGE_TARGET_INVALID' });
    }
    const review = await this.requireReview(organizationId, id, reviewId);
    const verify = decision === 'APPROVE'
      ? await this.checkSnapshotAssets(organizationId, reviewAssets(review))
      : async () => {};
    return reviewResponse(await this.repository.decideReview(
      organizationId, id, reviewId, actorId, decision, feedback, changeTarget ?? null, this.targetResolver(organizationId), verify,
    ));
  }

  async reportManualReceipt(organizationId: string, id: string, reviewId: string, actorId: string, input: string) {
    const url = draftLink(input, 'DRAFT_RECEIPT_INVALID_URL').href;
    if (url.length > 2048) throw new BadRequestException({ code: 'DRAFT_RECEIPT_INVALID_URL' });
    const review = await this.requireReview(organizationId, id, reviewId);
    const verify = review.receipt ? async (): Promise<void> => {} : await this.checkSnapshotAssets(organizationId, reviewAssets(review));
    return reviewResponse(await this.repository.recordReceipt(
      organizationId, id, reviewId, actorId, url, this.targetResolver(organizationId), verify,
    ));
  }

  async readHandoff(organizationId: string, id: string, reviewId: string) {
    const review = await this.requireReview(organizationId, id, reviewId);
    if (!review.target || review.status !== 'APPROVED' || review.receipt) throw new ConflictException({ code: 'DRAFT_TARGET_APPROVAL_REQUIRED' });
    const verify = await this.checkSnapshotAssets(organizationId, reviewAssets(review));
    return reviewResponse(await this.repository.readHandoff(
      organizationId, id, reviewId, this.targetResolver(organizationId), verify,
    ));
  }

  async downloadDraftAttachment(organizationId: string, id: string, fileId: string) {
    const draft = await this.requireDraft(organizationId, id);
    return this.downloadAttachment(organizationId, storedAttachments(draft.attachments), fileId);
  }
  async downloadVersionAttachment(organizationId: string, id: string, revision: number, fileId: string) {
    const version = await this.repository.findVersion(organizationId, id, revision);
    if (!version) throw new NotFoundException({ code: 'DRAFT_VERSION_NOT_FOUND' });
    const material = version.material as unknown as DraftMaterial;
    return this.downloadAttachment(organizationId, storedAttachments(material.attachments), fileId);
  }
  async downloadReviewAttachment(organizationId: string, id: string, reviewId: string, fileId: string) {
    const review = await this.requireReview(organizationId, id, reviewId);
    return this.downloadAttachment(organizationId, reviewAssets(review), fileId);
  }

  async downloadManagedOriginal(organizationId: string, fileId: string) {
    const file = await this.files.getFileById(organizationId, fileId);
    const original = file ? parseDriveOriginalLocator(file.path) : null;
    const metadata = file?.metadata as Record<string, unknown> | null | undefined;
    const mime = metadata?.mimeType;
    if (!file || file.deletedAt || !file.storageConfigId || !original || original.size !== file.fileSize ||
        metadata?.internal || metadata?.aiDesigner || typeof mime !== 'string' || !/^(image|video)\//.test(mime)) {
      throw new NotFoundException({ code: 'DRIVE_ORIGINAL_NOT_FOUND' });
    }
    return this.downloadAttachment(organizationId, [{
      fileId, name: file.originalName || file.name, path: file.path, mime,
      checksum: original.checksum, size: original.size,
    }], fileId);
  }

  private async downloadAttachment(organizationId: string, attachments: DraftAttachment[], fileId: string) {
    const expected = attachments.find((asset) => asset.fileId === fileId);
    if (!expected) throw new NotFoundException({ code: 'DRAFT_ATTACHMENT_NOT_FOUND' });
    if (this.activeDownloads >= MAX_CONCURRENT_DOWNLOADS) {
      throw new ServiceUnavailableException({ code: 'DRAFT_ATTACHMENT_DOWNLOAD_BUSY' });
    }
    this.activeDownloads += 1;
    this.reservedDownloadBytes += expected.size;
    let directory: string | undefined;
    let path: string | undefined;
    const release = async () => {
      try {
        if (path) await unlink(path).catch(() => undefined);
        if (directory) await rmdir(directory).catch(() => undefined);
      } finally {
        this.activeDownloads -= 1;
        this.reservedDownloadBytes -= expected.size;
      }
    };
    try {
      await assertStorageHeadroom(tmpdir(), this.reservedDownloadBytes);
      directory = await mkdtemp(join(tmpdir(), 'postmill-draft-original-'));
      path = join(directory, 'original');
      const copy = await open(path, 'wx+', 0o600);
      try {
        // Production runs on Linux. Keep only the open file descriptor so an
        // interrupted worker cannot leave staged bytes behind.
        if (process.platform !== 'win32') {
          await unlink(path);
          path = undefined;
          await rmdir(directory);
          directory = undefined;
        }
        const { assets } = await this.inspectAssets(organizationId, [fileId], async (bytes) => {
          for (let offset = 0; offset < bytes.length;) {
            const { bytesWritten } = await copy.write(bytes, offset, bytes.length - offset);
            if (bytesWritten === 0) throw new Error('Could not stage draft attachment');
            offset += bytesWritten;
          }
        }, expected.size);
        this.compareAssets([expected], assets);
        const stream = copy.createReadStream({ start: 0 });
        const deadline = setTimeout(
          () => stream.destroy(new Error('Draft attachment download timed out')), FILE_DOWNLOAD_TIMEOUT_MS,
        );
        deadline.unref();
        stream.once('close', () => {
          clearTimeout(deadline);
          void release();
        });
        return { stream, asset: expected };
      } catch (error) {
        await copy.close().catch(() => undefined);
        throw error;
      }
    } catch (error) {
      await release();
      throw error;
    }
  }

  private async requireReview(organizationId: string, draftId: string, reviewId: string) {
    const row = await this.repository.findReview(organizationId, draftId, reviewId);
    if (!row) throw new NotFoundException({ code: 'DRAFT_REVIEW_NOT_FOUND' });
    return row;
  }

  private targetResolver(organizationId: string) {
    return async (tx: Prisma.TransactionClient, targetId: string): Promise<DraftTarget | null> => {
      const manual = await this.repository.findManualTarget(tx, organizationId, targetId);
      if (manual) return { ...manual, kind: 'MANUAL' };
      const group = await this.groups.lockActiveDraftTarget(tx, organizationId, targetId);
      const reference = group && groupReference(group.groupUrl);
      return group && reference ? { id: group.id, name: group.name, url: reference.url, kind: 'FACEBOOK_GROUP' } : null;
    };
  }

  private async checkSnapshotAssets(organizationId: string, expected: DraftAttachment[]) {
    const checked = await this.inspectAssets(organizationId, expected.map(({ fileId }) => fileId));
    this.compareAssets(expected, checked.assets);
    return checked.verify;
  }

  private compareAssets(expected: DraftAttachment[], actual: DraftAttachment[]) {
    const byId = new Map(actual.map((asset) => [asset.fileId, asset]));
    for (const asset of expected) {
      const found = byId.get(asset.fileId);
      if (!found || found.path !== asset.path || found.checksum !== asset.checksum || found.mime !== asset.mime || found.size !== asset.size) {
        throw new ConflictException({ code: 'DRAFT_ATTACHMENT_BYTES_CHANGED' });
      }
    }
  }

  private async inspectAssets(
    organizationId: string, ids: string[], stage?: (bytes: Buffer) => Promise<void>, expectedSize?: number,
  ) {
    const rows = ids.length ? await this.files.getByIds(organizationId, ids) : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const files = ids.map((id) => {
      const file = byId.get(id);
      const metadata = file?.metadata as Record<string, unknown> | null;
      if (!file || metadata?.internal || metadata?.aiDesigner || !/^(image|video)(\/|$)/.test(file.type)) {
        throw new NotFoundException({ code: 'DRAFT_ATTACHMENT_NOT_FOUND' });
      }
      return file;
    });
    const assets: DraftAttachment[] = [];
    for (const file of files) assets.push(await this.inspectAsset(organizationId, file, stage, expectedSize));
    return {
      assets,
      files,
      verify: async (tx: Prisma.TransactionClient, expected: DraftAttachment[]) => {
        this.compareAssets(expected, assets);
        if (!expected.length) return;
        const live = await this.files.lockDraftAssetFiles(tx, organizationId, ids);
        const locked = new Map(live.map((file) => [file.id, file]));
        for (const file of files) {
          const current = locked.get(file.id);
          if (!current || current.path !== file.path || current.folderId !== file.folderId ||
              current.storageConfigId !== file.storageConfigId) {
            throw new ConflictException({ code: 'DRAFT_ATTACHMENT_BYTES_CHANGED' });
          }
        }
      },
    };
  }

  private async inspectAsset(
    organizationId: string, file: { id: string; name: string; originalName: string | null; path: string; folderId: string | null; fileSize: number; storageConfigId?: string | null },
    stage?: (bytes: Buffer) => Promise<void>, expectedSize?: number,
  ): Promise<DraftAttachment> {
    const maxBytes = Math.min(UPLOAD_LIMITS.maxBytes, Math.max(UPLOAD_LIMITS.image.maxBytes, UPLOAD_LIMITS.video.maxBytes));
    if (file.fileSize > maxBytes) throw new BadRequestException({ code: 'DRAFT_ATTACHMENT_SIZE_LIMIT' });
    let stream;
    try {
      stream = await this.files.readStoredOriginal(organizationId, file);
    } catch {
      throw new ConflictException({ code: 'DRAFT_ATTACHMENT_UNAVAILABLE' });
    }
    const hash = createHash('sha256');
    const prefix = Buffer.alloc(FILE_SIGNATURE_BYTES);
    let size = 0;
    const deadline = setTimeout(() => stream.destroy(new Error('Draft asset read exceeded its deadline')), FILE_READ_TIMEOUT_MS);
    try {
      for await (const chunk of stream) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (size < prefix.length) bytes.copy(prefix, size, 0, Math.min(bytes.length, prefix.length - size));
        size += bytes.length;
        if (size > maxBytes) throw new BadRequestException({ code: 'DRAFT_ATTACHMENT_SIZE_LIMIT' });
        if (expectedSize !== undefined && size > expectedSize) {
          throw new ConflictException({ code: 'DRAFT_ATTACHMENT_BYTES_CHANGED' });
        }
        hash.update(bytes);
        await stage?.(bytes);
      }
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ConflictException) throw error;
      throw new ConflictException({ code: 'DRAFT_ATTACHMENT_UNAVAILABLE' });
    } finally {
      clearTimeout(deadline);
    }
    const mime = (await fromBuffer(prefix.subarray(0, Math.min(size, prefix.length))).catch(() => undefined))?.mime;
    if (!mime || !/^(image|video)\//.test(mime) || !checkUploadLimit({ size, mimetype: mime }).ok) {
      throw new BadRequestException({ code: 'DRAFT_ATTACHMENT_UNSUPPORTED' });
    }
    if (file.fileSize > 0 && file.fileSize !== size) throw new ConflictException({ code: 'DRAFT_ATTACHMENT_BYTES_CHANGED' });
    return { fileId: file.id, name: file.originalName || file.name, path: file.path, mime, checksum: hash.digest('hex'), size };
  }

  private offset(page: number) {
    if (!Number.isInteger(page) || page < 0 || page > 100) throw new BadRequestException({ code: 'DRAFT_INVALID_PAGE' });
    return page * PAGE_SIZE;
  }

  private page<T, R>(rows: T[], map: (row: T) => R) {
    return { items: rows.slice(0, PAGE_SIZE).map(map), hasMore: rows.length > PAGE_SIZE };
  }
}
