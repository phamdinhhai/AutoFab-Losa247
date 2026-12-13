import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { FACEBOOK_GRAPH_API_VERSION } from '@postmill-ai/provider-facebook';
import type { Readable } from 'node:stream';
import { safeFetch } from '../dtos/webhooks/safe.fetch';
import { IntegrationService } from '../database/prisma/integrations/integration.service';
import { ContentDraftService } from '../database/prisma/content-drafts/content-draft.service';
import {
  DRAFT_COMMAND_ID,
  type DraftPageReceipt,
  type DraftPublicationMetrics,
  type DraftReceipt,
} from '../database/prisma/content-drafts/content-draft-material';
import { AuditService } from '../database/prisma/audit/audit.service';
import { inngest, isInngestEnabled } from '../inngest/inngest.client';

const GRAPH_BASE = `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}`;
const MAX_MULTI_PAGES = 10;
const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

async function streamToBuffer(stream: Readable, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new BadRequestException({ code: 'META_PUBLISH_MEDIA_TOO_LARGE' });
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total);
}

function sanitizeGraphMessage(body: any, fallback: string): string {
  const msg = body?.error?.message;
  if (typeof msg === 'string' && msg.trim()) {
    return msg.replace(/EAA[A-Za-z0-9_-]{10,}/g, '[REDACTED]');
  }
  return fallback;
}

export interface PublishApprovedReviewInput {
  integrationId?: string;
  integrationIds?: string[];
  commandId: string;
  confirmPublish: boolean;
  scheduledAt?: string;
}

@Injectable()
export class MetaDraftPublishService {
  private readonly logger = new Logger(MetaDraftPublishService.name);

  constructor(
    private readonly drafts: ContentDraftService,
    private readonly integrations: IntegrationService,
    private readonly audit: AuditService,
  ) {}

  private normalizeTargetIds(input: Pick<PublishApprovedReviewInput, 'integrationId' | 'integrationIds'>): string[] {
    const raw = [
      ...(Array.isArray(input.integrationIds) ? input.integrationIds : []),
      ...(input.integrationId ? [input.integrationId] : []),
    ]
      .map((id) => (typeof id === 'string' ? id.trim() : ''))
      .filter(Boolean);
    const unique = Array.from(new Set(raw));
    if (unique.length === 0) {
      throw new BadRequestException({ code: 'META_PAGE_REQUIRED' });
    }
    if (unique.length > MAX_MULTI_PAGES) {
      throw new BadRequestException({ code: 'META_TOO_MANY_PAGES' });
    }
    return unique;
  }

  private parseScheduledAt(scheduledAt?: string): Date | null {
    if (!scheduledAt?.trim()) return null;
    const parsed = new Date(scheduledAt.trim());
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException({ code: 'META_SCHEDULE_TIME_INVALID' });
    }
    const maxFutureMs = 365 * 24 * 60 * 60 * 1000;
    if (parsed.getTime() > Date.now() + maxFutureMs) {
      throw new BadRequestException({ code: 'META_SCHEDULE_TIME_TOO_FAR' });
    }
    return parsed;
  }

  private async publishToSinglePage(
    pageId: string,
    accessToken: string,
    content: string,
    images: Array<{ name: string; mime: string; bytes: Buffer }>,
    videos: Array<{ name: string; mime: string; bytes: Buffer }>,
  ): Promise<{ remotePostId: string; permalinkUrl: string }> {
    let remotePostId: string;

    if (videos.length === 1) {
      const video = videos[0];
      const form = new FormData();
      form.append('access_token', accessToken);
      if (content.trim()) form.append('description', content);
      form.append('source', new Blob([new Uint8Array(video.bytes)], { type: video.mime }), video.name);

      const res = await safeFetch(`${GRAPH_BASE}/${encodeURIComponent(pageId)}/videos`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(120_000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.id) {
        throw new BadRequestException(sanitizeGraphMessage(body, 'Facebook video publishing failed.'));
      }
      remotePostId = String(body.id);
    } else if (images.length > 0) {
      const mediaFbids: string[] = [];
      for (const image of images) {
        const form = new FormData();
        form.append('access_token', accessToken);
        form.append('published', 'false');
        form.append('source', new Blob([new Uint8Array(image.bytes)], { type: image.mime }), image.name);

        const uploadRes = await safeFetch(`${GRAPH_BASE}/${encodeURIComponent(pageId)}/photos`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(60_000),
        });
        const uploadBody = await uploadRes.json().catch(() => ({}));
        if (!uploadRes.ok || !uploadBody?.id) {
          throw new BadRequestException(sanitizeGraphMessage(uploadBody, 'Facebook photo binary upload failed.'));
        }
        mediaFbids.push(String(uploadBody.id));
      }

      const feedParams = new URLSearchParams({ access_token: accessToken });
      if (content.trim()) feedParams.set('message', content);
      mediaFbids.forEach((fbid, idx) => {
        feedParams.set(`attached_media[${idx}]`, JSON.stringify({ media_fbid: fbid }));
      });

      const feedRes = await safeFetch(`${GRAPH_BASE}/${encodeURIComponent(pageId)}/feed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: feedParams.toString(),
        signal: AbortSignal.timeout(30_000),
      });
      const feedBody = await feedRes.json().catch(() => ({}));
      if (!feedRes.ok || !feedBody?.id) {
        throw new BadRequestException(sanitizeGraphMessage(feedBody, 'Facebook photo feed post failed.'));
      }
      remotePostId = String(feedBody.id);
    } else {
      const feedParams = new URLSearchParams({
        access_token: accessToken,
        message: content,
      });
      const feedRes = await safeFetch(`${GRAPH_BASE}/${encodeURIComponent(pageId)}/feed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: feedParams.toString(),
        signal: AbortSignal.timeout(30_000),
      });
      const feedBody = await feedRes.json().catch(() => ({}));
      if (!feedRes.ok || !feedBody?.id) {
        throw new BadRequestException(sanitizeGraphMessage(feedBody, 'Facebook text post publishing failed.'));
      }
      remotePostId = String(feedBody.id);
    }

    let permalinkUrl = `https://www.facebook.com/${encodeURIComponent(remotePostId)}`;
    const lookupUrl = new URL(`${GRAPH_BASE}/${encodeURIComponent(remotePostId)}`);
    lookupUrl.searchParams.set('fields', 'permalink_url');
    lookupUrl.searchParams.set('access_token', accessToken);
    const lookupRes = await safeFetch(lookupUrl.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (lookupRes?.ok) {
      const lookupBody = await lookupRes.json().catch(() => ({}));
      if (typeof lookupBody?.permalink_url === 'string' && lookupBody.permalink_url.startsWith('https://')) {
        permalinkUrl = lookupBody.permalink_url;
      }
    }

    return { remotePostId, permalinkUrl };
  }

  async publishApprovedReview(
    orgId: string,
    draftId: string,
    reviewId: string,
    actorId: string,
    input: PublishApprovedReviewInput,
  ) {
    if (!input.confirmPublish) {
      throw new BadRequestException({ code: 'META_PUBLISH_EXPLICIT_CONFIRMATION_REQUIRED' });
    }
    if (!DRAFT_COMMAND_ID.test(input.commandId)) {
      throw new BadRequestException({ code: 'DRAFT_INVALID_COMMAND' });
    }

    const targetIds = this.normalizeTargetIds(input);
    const scheduledDate = this.parseScheduledAt(input.scheduledAt);
    const isFutureSchedule = scheduledDate !== null && scheduledDate.getTime() > Date.now() + 30_000;

    const review = await this.drafts.readReviewForOrganization(orgId, reviewId);
    if (review.draftId !== draftId) {
      throw new NotFoundException({ code: 'DRAFT_REVIEW_NOT_FOUND' });
    }
    if (review.component) {
      throw new ConflictException({ code: 'META_PUBLISH_REQUIRES_PACKAGE_APPROVAL' });
    }
    if (review.status !== 'APPROVED' || review.invalidatedAt) {
      throw new ConflictException({ code: 'META_PUBLISH_APPROVAL_REQUIRED' });
    }

    // Idempotent replay / double-publish fence.
    if (
      review.receipt?.status === 'PROVIDER_VERIFIED' ||
      review.receipt?.status === 'UNKNOWN' ||
      (isFutureSchedule && review.receipt?.status === 'SCHEDULED' && review.receipt.commandId === input.commandId)
    ) {
      return review;
    }

    const currentDraft = await this.drafts.read(orgId, draftId);
    if (currentDraft.revision !== review.revision) {
      throw new ConflictException({ code: 'META_PUBLISH_STALE_APPROVAL' });
    }

    const resolvedPages = await Promise.all(
      targetIds.map(async (id) => {
        const integration = await this.integrations.getIntegrationById(orgId, id);
        if (!integration || integration.providerIdentifier !== 'facebook') {
          throw new NotFoundException({ code: 'META_PAGE_NOT_FOUND' });
        }
        if (integration.disabled || integration.refreshNeeded || integration.inBetweenSteps) {
          throw new ConflictException({ code: 'META_PAGE_NOT_READY' });
        }
        return integration;
      }),
    );

    // If scheduled for a future time (UTC+7 display, stored in ISO UTC), persist SCHEDULED receipt and enqueue Inngest.
    if (isFutureSchedule && scheduledDate) {
      const pageReceipts: DraftPageReceipt[] = resolvedPages.map((p) => ({
        channelId: p.id,
        pageId: p.internalId,
        pageName: p.name,
        status: 'SCHEDULED',
        scheduledAt: scheduledDate.toISOString(),
      }));
      const scheduledReceipt: DraftReceipt = {
        status: 'SCHEDULED',
        url: `https://www.facebook.com/${encodeURIComponent(resolvedPages[0].internalId)}`,
        reportedById: actorId,
        reportedAt: new Date().toISOString(),
        channelId: resolvedPages[0].id,
        pageId: resolvedPages[0].internalId,
        pageName: resolvedPages.map((p) => p.name).join(', '),
        commandId: input.commandId,
        materialHash: review.materialHash,
        scheduledAt: scheduledDate.toISOString(),
        scheduledTimezone: VN_TIMEZONE,
        pageReceipts,
      };
      const updated = await this.drafts.saveProviderReceipt(orgId, draftId, reviewId, scheduledReceipt);
      if (isInngestEnabled()) {
        await inngest.send({
          id: `meta-sched-${reviewId}-${input.commandId}`,
          name: 'meta/draft-review.publish',
          ts: scheduledDate.getTime(),
          data: {
            organizationId: orgId,
            draftId,
            reviewId,
            actorId,
            integrationIds: targetIds,
            commandId: input.commandId,
            expectedMaterialHash: review.materialHash,
            expectedRevision: review.revision,
          },
        }).catch((err) => this.logger.warn(`Failed to enqueue scheduled Meta publish event: ${(err as Error)?.message}`));
      }
      await this.audit.create({
        organizationId: orgId,
        action: 'content_draft.facebook_scheduled',
        entity: 'content_draft_review',
        entityId: reviewId,
        entityName: scheduledReceipt.pageName || undefined,
        details: JSON.stringify({
          actorId,
          draftId,
          revision: review.revision,
          pageIds: resolvedPages.map((p) => p.internalId),
          scheduledAt: scheduledDate.toISOString(),
          timezone: VN_TIMEZONE,
        }),
      }).catch(() => undefined);
      return updated;
    }

    // Stream & verify exact SHA-256 verified attachment bytes before external dispatch.
    const verifiedFiles: Array<{ fileId: string; name: string; mime: string; bytes: Buffer }> = [];
    for (const attachment of review.attachments) {
      const { stream, asset } = await this.drafts.downloadReviewAttachment(orgId, draftId, reviewId, attachment.fileId);
      const bytes = await streamToBuffer(stream, Math.max(asset.size, 100 * 1024 * 1024));
      verifiedFiles.push({
        fileId: attachment.fileId,
        name: asset.name,
        mime: asset.mime,
        bytes,
      });
    }

    const images = verifiedFiles.filter((f) => f.mime.startsWith('image/'));
    const videos = verifiedFiles.filter((f) => f.mime.startsWith('video/'));
    if (images.length > 0 && videos.length > 0) {
      throw new BadRequestException({ code: 'META_PUBLISH_MIXED_MEDIA_UNSUPPORTED' });
    }
    if (videos.length > 1) {
      throw new BadRequestException({ code: 'META_PUBLISH_SINGLE_VIDEO_ONLY' });
    }

    const pageReceipts: DraftPageReceipt[] = [];
    for (const integration of resolvedPages) {
      try {
        const { remotePostId, permalinkUrl } = await this.publishToSinglePage(
          integration.internalId,
          integration.token,
          review.content,
          images,
          videos,
        );
        pageReceipts.push({
          channelId: integration.id,
          pageId: integration.internalId,
          pageName: integration.name,
          status: 'PROVIDER_VERIFIED',
          remotePostId,
          url: permalinkUrl,
        });
      } catch (error) {
        if (resolvedPages.length === 1 && error instanceof BadRequestException) {
          throw error;
        }
        const isBadReq = error instanceof BadRequestException;
        pageReceipts.push({
          channelId: integration.id,
          pageId: integration.internalId,
          pageName: integration.name,
          status: isBadReq ? 'FAILED' : 'UNKNOWN',
          url: `https://www.facebook.com/${encodeURIComponent(integration.internalId)}`,
          error: isBadReq ? error.message : 'META_PUBLISH_OUTCOME_UNKNOWN',
        });
      }
    }

    const firstVerified = pageReceipts.find((r) => r.status === 'PROVIDER_VERIFIED');
    const anyUnknown = pageReceipts.some((r) => r.status === 'UNKNOWN');
    const receipt: DraftReceipt = {
      status: firstVerified ? 'PROVIDER_VERIFIED' : anyUnknown ? 'UNKNOWN' : 'UNKNOWN',
      url: firstVerified?.url || `https://www.facebook.com/${encodeURIComponent(resolvedPages[0].internalId)}`,
      reportedById: actorId,
      reportedAt: new Date().toISOString(),
      remotePostId: firstVerified?.remotePostId ?? null,
      channelId: firstVerified?.channelId ?? resolvedPages[0].id,
      pageId: firstVerified?.pageId ?? resolvedPages[0].internalId,
      pageName: resolvedPages.map((p) => p.name).join(', '),
      commandId: input.commandId,
      materialHash: review.materialHash,
      pageReceipts,
      ...(firstVerified ? {} : { errorCode: 'META_PUBLISH_OUTCOME_UNKNOWN' }),
    };

    const updated = await this.drafts.saveProviderReceipt(orgId, draftId, reviewId, receipt);
    await this.audit.create({
      organizationId: orgId,
      action: 'content_draft.facebook_published',
      entity: 'content_draft_review',
      entityId: reviewId,
      entityName: receipt.pageName || undefined,
      details: JSON.stringify({
        actorId,
        draftId,
        revision: review.revision,
        pageIds: resolvedPages.map((p) => p.internalId),
        verifiedCount: pageReceipts.filter((r) => r.status === 'PROVIDER_VERIFIED').length,
        materialHash: review.materialHash,
        attachmentCount: verifiedFiles.length,
      }),
    }).catch((err) => this.logger.warn(`Audit log failed: ${(err as Error)?.message}`));

    return updated;
  }

  /**
   * Executed by Inngest at scheduledAt. Strictly re-verifies approval, current draft revision,
   * and materialHash before external publication; if anything changed, holds as CANCELLED_STALE.
   */
  async executeScheduledPublish(payload: {
    organizationId: string;
    draftId: string;
    reviewId: string;
    actorId: string;
    integrationIds: string[];
    commandId: string;
    expectedMaterialHash: string;
    expectedRevision: number;
  }) {
    const review = await this.drafts.readReviewForOrganization(payload.organizationId, payload.reviewId).catch(() => null);
    if (!review || review.draftId !== payload.draftId) return { status: 'NOT_FOUND' };
    if (review.receipt?.status === 'PROVIDER_VERIFIED' || review.receipt?.status === 'UNKNOWN') {
      return { status: 'ALREADY_PROCESSED' };
    }
    const currentDraft = await this.drafts.read(payload.organizationId, payload.draftId).catch(() => null);
    const stillValid =
      review.status === 'APPROVED' &&
      !review.invalidatedAt &&
      review.materialHash === payload.expectedMaterialHash &&
      review.revision === payload.expectedRevision &&
      currentDraft?.revision === payload.expectedRevision;

    if (!stillValid) {
      const staleReceipt: DraftReceipt = {
        ...(review.receipt ?? {
          url: '',
          reportedById: payload.actorId,
          reportedAt: new Date().toISOString(),
        }),
        status: 'CANCELLED_STALE',
        errorCode: 'META_SCHEDULED_PUBLISH_APPROVAL_STALE',
        pageReceipts: (review.receipt?.pageReceipts ?? []).map((pr: DraftPageReceipt) => ({
          ...pr,
          status: 'CANCELLED_STALE' as const,
          error: 'Draft or approval changed before scheduled publish time',
        })),
      };
      await this.drafts.saveProviderReceipt(payload.organizationId, payload.draftId, payload.reviewId, staleReceipt);
      return { status: 'CANCELLED_STALE' };
    }

    await this.publishApprovedReview(payload.organizationId, payload.draftId, payload.reviewId, payload.actorId, {
      integrationIds: payload.integrationIds,
      commandId: payload.commandId,
      confirmPublish: true,
    });
    return { status: 'DISPATCHED' };
  }

  async syncReviewMetrics(orgId: string, draftId: string, reviewId: string) {
    const review = await this.drafts.readReviewForOrganization(orgId, reviewId);
    if (review.draftId !== draftId) {
      throw new NotFoundException({ code: 'DRAFT_REVIEW_NOT_FOUND' });
    }
    const existing = review.receipt;
    if (!existing || existing.status !== 'PROVIDER_VERIFIED' || !existing.remotePostId || !existing.channelId) {
      throw new ConflictException({ code: 'META_METRICS_REQUIRES_VERIFIED_RECEIPT' });
    }

    const integration = await this.integrations.getIntegrationById(orgId, existing.channelId);
    if (!integration || integration.providerIdentifier !== 'facebook') {
      throw new NotFoundException({ code: 'META_PAGE_NOT_FOUND' });
    }

    const postUrl = new URL(`${GRAPH_BASE}/${encodeURIComponent(existing.remotePostId)}`);
    postUrl.searchParams.set('fields', 'permalink_url,shares,likes.summary(true),comments.summary(true)');
    postUrl.searchParams.set('access_token', integration.token);

    const insightsUrl = new URL(`${GRAPH_BASE}/${encodeURIComponent(existing.remotePostId)}/insights`);
    insightsUrl.searchParams.set('metric', 'post_impressions,post_impressions_unique');
    insightsUrl.searchParams.set('access_token', integration.token);

    const [postRes, insightsRes] = await Promise.all([
      safeFetch(postUrl.toString(), { method: 'GET', signal: AbortSignal.timeout(15_000) }),
      safeFetch(insightsUrl.toString(), { method: 'GET', signal: AbortSignal.timeout(15_000) }).catch(() => null),
    ]);

    const postBody = await postRes.json().catch(() => ({}));
    if (!postRes.ok || postBody?.error) {
      throw new BadRequestException(sanitizeGraphMessage(postBody, 'Failed to sync Facebook post metrics.'));
    }

    let impressions: number | null = null;
    let reach: number | null = null;
    if (insightsRes?.ok) {
      const insightsBody = await insightsRes.json().catch(() => ({}));
      const list = Array.isArray(insightsBody?.data) ? insightsBody.data : [];
      for (const metric of list) {
        const latest = Array.isArray(metric?.values) ? metric.values[0]?.value : undefined;
        if (metric?.name === 'post_impressions' && typeof latest === 'number') impressions = latest;
        if (metric?.name === 'post_impressions_unique' && typeof latest === 'number') reach = latest;
      }
    }

    const metrics: DraftPublicationMetrics = {
      syncedAt: new Date().toISOString(),
      source: 'META_GRAPH_API',
      likes: typeof postBody?.likes?.summary?.total_count === 'number' ? postBody.likes.summary.total_count : null,
      comments: typeof postBody?.comments?.summary?.total_count === 'number' ? postBody.comments.summary.total_count : null,
      shares: typeof postBody?.shares?.count === 'number' ? postBody.shares.count : null,
      impressions,
      reach,
    };

    const nextReceipt: DraftReceipt = {
      ...existing,
      url: typeof postBody?.permalink_url === 'string' && postBody.permalink_url.startsWith('https://')
        ? postBody.permalink_url
        : existing.url,
      metrics,
    };
    return this.drafts.saveProviderReceipt(orgId, draftId, reviewId, nextReceipt);
  }
}
