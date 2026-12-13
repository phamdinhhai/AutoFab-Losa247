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
  type DraftPublicationMetrics,
  type DraftReceipt,
} from '../database/prisma/content-drafts/content-draft-material';
import { AuditService } from '../database/prisma/audit/audit.service';

const GRAPH_BASE = `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}`;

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

@Injectable()
export class MetaDraftPublishService {
  private readonly logger = new Logger(MetaDraftPublishService.name);

  constructor(
    private readonly drafts: ContentDraftService,
    private readonly integrations: IntegrationService,
    private readonly audit: AuditService,
  ) {}

  async publishApprovedReview(
    orgId: string,
    draftId: string,
    reviewId: string,
    actorId: string,
    input: { integrationId: string; commandId: string; confirmPublish: boolean },
  ) {
    if (!input.confirmPublish) {
      throw new BadRequestException({ code: 'META_PUBLISH_EXPLICIT_CONFIRMATION_REQUIRED' });
    }
    if (!DRAFT_COMMAND_ID.test(input.commandId)) {
      throw new BadRequestException({ code: 'DRAFT_INVALID_COMMAND' });
    }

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

    // Idempotent replay / double-publish fence: never publish twice for an already dispatched review.
    if (review.receipt?.status === 'PROVIDER_VERIFIED' || review.receipt?.status === 'UNKNOWN') {
      return review;
    }

    // Re-read current draft to ensure revision has not drifted since approval.
    const currentDraft = await this.drafts.read(orgId, draftId);
    if (currentDraft.revision !== review.revision) {
      throw new ConflictException({ code: 'META_PUBLISH_STALE_APPROVAL' });
    }

    const integration = await this.integrations.getIntegrationById(orgId, input.integrationId);
    if (!integration || integration.providerIdentifier !== 'facebook') {
      throw new NotFoundException({ code: 'META_PAGE_NOT_FOUND' });
    }
    if (integration.disabled || integration.refreshNeeded || integration.inBetweenSteps) {
      throw new ConflictException({ code: 'META_PAGE_NOT_READY' });
    }

    const pageId = integration.internalId;
    const accessToken = integration.token;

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

    try {
      let remotePostId: string | null = null;

      if (videos.length === 1) {
        const video = videos[0];
        const form = new FormData();
        form.append('access_token', accessToken);
        if (review.content.trim()) form.append('description', review.content);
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
        if (review.content.trim()) feedParams.set('message', review.content);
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
          message: review.content,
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

      // Best-effort permalink lookup for verified receipt URL.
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

      const receipt: DraftReceipt = {
        status: 'PROVIDER_VERIFIED',
        url: permalinkUrl,
        reportedById: actorId,
        reportedAt: new Date().toISOString(),
        remotePostId,
        channelId: integration.id,
        pageId,
        pageName: integration.name,
        commandId: input.commandId,
        materialHash: review.materialHash,
      };
      const updated = await this.drafts.saveProviderReceipt(orgId, draftId, reviewId, receipt);
      await this.audit.create({
        organizationId: orgId,
        action: 'content_draft.facebook_published',
        entity: 'content_draft_review',
        entityId: reviewId,
        entityName: integration.name,
        details: JSON.stringify({
          actorId,
          draftId,
          revision: review.revision,
          pageId,
          remotePostId,
          materialHash: review.materialHash,
          attachmentCount: verifiedFiles.length,
        }),
      }).catch((err) => this.logger.warn(`Audit log failed: ${(err as Error)?.message}`));
      return updated;
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ConflictException || error instanceof NotFoundException) {
        throw error;
      }
      // Ambiguous transport/timeout failure after external dispatch: hold as UNKNOWN to prevent duplicate reposting.
      const unknownReceipt: DraftReceipt = {
        status: 'UNKNOWN',
        url: `https://www.facebook.com/${encodeURIComponent(pageId)}`,
        reportedById: actorId,
        reportedAt: new Date().toISOString(),
        remotePostId: null,
        channelId: integration.id,
        pageId,
        pageName: integration.name,
        commandId: input.commandId,
        materialHash: review.materialHash,
        errorCode: 'META_PUBLISH_OUTCOME_UNKNOWN',
      };
      return this.drafts.saveProviderReceipt(orgId, draftId, reviewId, unknownReceipt);
    }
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

    // Explicitly preserve null when a metric is unavailable rather than inventing 0.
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
