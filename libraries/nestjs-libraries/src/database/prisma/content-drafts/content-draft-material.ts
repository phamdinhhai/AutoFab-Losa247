
import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';

export const DRAFT_MAX_ATTACHMENTS = 10;
export const DRAFT_COMMAND_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export interface DraftAttachment {
  fileId: string;
  name: string;
  path: string;
  mime: string;
  checksum: string;
  size: number;
}

export interface DraftInput {
  content: string;
  brandId?: string | null;
  campaignId?: string | null;
  briefId?: string;
  plannedItemId?: string;
  attachmentIds?: string[];
  aiExecutionId?: string;
  restoreCaptionRevision?: number;
}

export interface DraftCaptionProvenance {
  origin: 'AI' | 'HYBRID';
  executionId: string;
  initiatingActorId: string;
  provider: string;
  model: string;
  promptVersion: string;
  sourceSha256: string;
  rework?: DraftCaptionRework;
}

export type DraftCaptionRework = {
  slotId: string;
  reviewId: string;
  feedbackHash: string;
};

export function readCaptionRework(value: unknown): DraftCaptionRework | null {
  const record = value as Partial<DraftCaptionRework> | null;
  if (!record || typeof record.slotId !== 'string' || !DRAFT_COMMAND_ID.test(record.slotId) ||
      typeof record.reviewId !== 'string' || !DRAFT_COMMAND_ID.test(record.reviewId) ||
      typeof record.feedbackHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.feedbackHash)) return null;
  return { slotId: record.slotId, reviewId: record.reviewId, feedbackHash: record.feedbackHash };
}

export function readCaptionProvenance(value: unknown): DraftCaptionProvenance | null {
  const record = value as Partial<DraftCaptionProvenance> | null;
  if (!record || (record.origin !== 'AI' && record.origin !== 'HYBRID') ||
      typeof record.executionId !== 'string' || typeof record.initiatingActorId !== 'string' ||
      typeof record.provider !== 'string' || typeof record.model !== 'string' ||
      typeof record.promptVersion !== 'string' || typeof record.sourceSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(record.sourceSha256)) return null;
  const { origin, executionId, initiatingActorId, provider, model, promptVersion, sourceSha256 } = record;
  const rework = readCaptionRework(record.rework);
  return { origin, executionId, initiatingActorId, provider, model, promptVersion, sourceSha256, ...(rework ? { rework } : {}) };
}

export interface DraftMaterial {
  content: string;
  brandId: string | null;
  campaignId: string | null;
  attachments: DraftAttachment[];
  captionProvenance?: DraftCaptionProvenance;
}

export type DraftComponentRole = 'TEXT' | 'IMAGE' | 'USER_VIDEO';

export interface DraftComponentSubmission {
  revision: number;
  commandId: string;
  fileId?: string;
  expectedPreviousReviewId?: string | null;
}

export interface DraftComponentReview {
  plannedItemId: string;
  slotId: string;
  role: DraftComponentRole;
  submittedVia: 'HUMAN' | 'AI';
  materialActorId: string | null;
  previousReviewId: string | null;
}

export function draftComponentHash(
  component: Pick<DraftComponentReview, 'plannedItemId' | 'slotId' | 'role'>,
  briefId: string | null,
  material: DraftMaterial,
) {
  const materialParts = [
    material.brandId, material.campaignId, briefId, material.content,
    material.attachments.map(({ fileId, path, mime, checksum, size }) => [fileId, path, mime, checksum, size]),
  ];
  const caption = component.role === 'TEXT' ? material.captionProvenance : undefined;
  return draftHash([
    caption ? 'draft-component-v2' : 'draft-component-v1', component.plannedItemId, component.slotId, component.role,
    ...materialParts,
    ...(caption ? [[caption.origin, caption.executionId, caption.initiatingActorId, caption.sourceSha256]] : []),
    ...(caption?.rework ? [[caption.rework.slotId, caption.rework.reviewId, caption.rework.feedbackHash]] : []),
  ]);
}

export function draftComponentMaterial(
  role: DraftComponentRole,
  fileId: string | null,
  draft: DraftMaterial,
): DraftMaterial | null {
  if (role === 'TEXT') {
    return !fileId && draft.content.trim() ? { ...draft, attachments: [] } : null;
  }
  const attachment = draft.attachments.find((asset) => asset.fileId === fileId);
  if (!attachment || !(role === 'IMAGE' ? attachment.mime.startsWith('image/') : attachment.mime.startsWith('video/'))) {
    return null;
  }
  return { content: '', brandId: draft.brandId, campaignId: draft.campaignId, attachments: [attachment] };
}

export interface DraftTarget {
  id: string;
  name: string;
  url: string;
  kind: 'MANUAL' | 'FACEBOOK_GROUP' | 'FACEBOOK_PAGE';
}

export interface DraftPublicationMetrics {
  syncedAt: string;
  source: 'META_GRAPH_API';
  likes: number | null;
  comments: number | null;
  shares: number | null;
  impressions: number | null;
  reach: number | null;
}

export interface DraftPageReceipt {
  channelId: string;
  pageId: string;
  pageName: string;
  status: 'PROVIDER_VERIFIED' | 'SCHEDULED' | 'CANCELLED_STALE' | 'FAILED' | 'UNKNOWN';
  remotePostId?: string | null;
  url?: string | null;
  scheduledAt?: string | null;
  error?: string | null;
}

export interface DraftReceipt {
  status: 'MANUAL_REPORTED' | 'PROVIDER_VERIFIED' | 'SCHEDULED' | 'CANCELLED_STALE' | 'UNKNOWN';
  url: string;
  reportedById: string;
  reportedAt: string;
  remotePostId?: string | null;
  channelId?: string | null;
  pageId?: string | null;
  pageName?: string | null;
  commandId?: string | null;
  materialHash?: string | null;
  scheduledAt?: string | null;
  scheduledTimezone?: string | null;
  pageReceipts?: DraftPageReceipt[] | null;
  errorCode?: string | null;
  metrics?: DraftPublicationMetrics | null;
}

export type DraftProvenanceOrigin = 'HUMAN' | 'AI' | 'HYBRID';
export type DraftReviewQueue = 'ALL' | 'HUMAN' | 'AI' | 'HYBRID' | 'PACKAGE' | 'CHANGES_REQUESTED';

export function draftHash(input: unknown): string {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

export function materialHash(draftId: string, revision: number, draft: DraftMaterial, target: DraftTarget | null) {
  const caption = draft.captionProvenance;
  return draftHash([
    caption ? 'content-draft-review-v2' : 'content-draft-review-v1',
    draftId,
    revision,
    draft.content,
    draft.brandId,
    draft.campaignId,
    draft.attachments.map(({ fileId, path, mime, checksum, size }) => [fileId, path, mime, checksum, size]),
    target && [target.kind, target.id, target.name, target.url],
    ...(caption ? [[caption.origin, caption.executionId, caption.initiatingActorId, caption.sourceSha256]] : []),
  ]);
}

export function normalizeDraft(input: DraftInput) {
  if (typeof input.content !== 'string' || Buffer.byteLength(input.content, 'utf8') > 65536) {
    throw new BadRequestException({ code: 'DRAFT_INVALID_CONTENT' });
  }
  const { attachmentIds } = input;
  if (attachmentIds !== undefined && (
    !Array.isArray(attachmentIds) || attachmentIds.length > DRAFT_MAX_ATTACHMENTS ||
    attachmentIds.some((id) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) ||
    new Set(attachmentIds).size !== attachmentIds.length
  )) {
    throw new BadRequestException({ code: 'DRAFT_INVALID_ATTACHMENTS' });
  }
  return {
    content: input.content, brandId: input.brandId ?? null, campaignId: input.campaignId ?? null,
    ...(input.briefId ? { briefId: input.briefId } : {}),
  };
}

export function storedAttachments(value: unknown): DraftAttachment[] {
  if (!Array.isArray(value) || value.length > DRAFT_MAX_ATTACHMENTS || value.some((asset) =>
    typeof asset?.fileId !== 'string' || typeof asset.name !== 'string' || typeof asset.path !== 'string' ||
    typeof asset.mime !== 'string' || typeof asset.checksum !== 'string' || !/^[0-9a-f]{64}$/.test(asset.checksum) ||
    !Number.isSafeInteger(asset.size) || asset.size <= 0
  )) {
    throw new ConflictException({ code: 'DRAFT_ATTACHMENT_VERSION_INVALID' });
  }
  return value;
}

export function draftLink(value: string, code: string): URL {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
    url.hash = '';
    return url;
  } catch {
    throw new BadRequestException({ code });
  }
}
