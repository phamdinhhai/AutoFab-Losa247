import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import { MetaDraftPublishService } from './meta-draft-publish.service';
import type { ContentDraftService } from '../database/prisma/content-drafts/content-draft.service';
import type { IntegrationService } from '../database/prisma/integrations/integration.service';
import type { AuditService } from '../database/prisma/audit/audit.service';

const { safeFetch } = vi.hoisted(() => ({ safeFetch: vi.fn() }));
vi.mock('../dtos/webhooks/safe.fetch', () => ({ safeFetch }));

function createFixture() {
  const drafts = {
    readReviewForOrganization: vi.fn(),
    read: vi.fn(),
    downloadReviewAttachment: vi.fn(),
    saveProviderReceipt: vi.fn(async (_org, _draft, _rev, receipt) => ({ id: 'rev-1', receipt })),
  };
  const integrations = {
    getIntegrationById: vi.fn(),
  };
  const audit = {
    create: vi.fn().mockResolvedValue(undefined),
  };
  const service = new MetaDraftPublishService(
    drafts as unknown as ContentDraftService,
    integrations as unknown as IntegrationService,
    audit as unknown as AuditService,
  );
  return { service, drafts, integrations, audit };
}

beforeEach(() => {
  safeFetch.mockReset();
});

describe('MetaDraftPublishService', () => {
  it('streams verified binary image bytes directly to Meta Graph API without public Drive links and records PROVIDER_VERIFIED receipt', async () => {
    const { service, drafts, integrations, audit } = createFixture();
    drafts.readReviewForOrganization.mockResolvedValue({
      id: 'rev-1',
      draftId: 'draft-1',
      revision: 2,
      status: 'APPROVED',
      invalidatedAt: null,
      component: null,
      content: 'Approved campaign post',
      materialHash: 'a'.repeat(64),
      receipt: null,
      attachments: [{ fileId: 'file-1', name: 'hero.png', mime: 'image/png', size: 12, checksum: 'b'.repeat(64) }],
    });
    drafts.read.mockResolvedValue({ id: 'draft-1', revision: 2 });
    integrations.getIntegrationById.mockResolvedValue({
      id: 'int-fb-1',
      internalId: 'page-99',
      name: 'Losa247 Test Page',
      providerIdentifier: 'facebook',
      token: 'page-token',
      disabled: false,
      refreshNeeded: false,
      inBetweenSteps: false,
    });
    drafts.downloadReviewAttachment.mockResolvedValue({
      stream: Readable.from([Buffer.from('PNG_BYTES_OK')]),
      asset: { name: 'hero.png', mime: 'image/png', size: 12 },
    });
    safeFetch
      .mockResolvedValueOnce(Response.json({ id: 'photo-fb-1' }))
      .mockResolvedValueOnce(Response.json({ id: 'page-99_555' }))
      .mockResolvedValueOnce(Response.json({ permalink_url: 'https://www.facebook.com/page-99/posts/555' }));

    const result = await service.publishApprovedReview('org-1', 'draft-1', 'rev-1', 'admin-1', {
      integrationId: 'int-fb-1',
      commandId: 'pub-cmd-1',
      confirmPublish: true,
    });

    expect(result.receipt).toMatchObject({
      status: 'PROVIDER_VERIFIED',
      remotePostId: 'page-99_555',
      url: 'https://www.facebook.com/page-99/posts/555',
      pageId: 'page-99',
    });
    expect(safeFetch.mock.calls[0][0]).toContain('/page-99/photos');
    expect(safeFetch.mock.calls[0][1].body).toBeInstanceOf(FormData);
    expect(safeFetch.mock.calls[1][0]).toContain('/page-99/feed');
    expect(audit.create).toHaveBeenCalledOnce();
  });

  it('blocks publishing if draft revision changed after approval', async () => {
    const { service, drafts } = createFixture();
    drafts.readReviewForOrganization.mockResolvedValue({
      id: 'rev-1', draftId: 'draft-1', revision: 2, status: 'APPROVED', invalidatedAt: null,
      component: null, content: 'Old', materialHash: 'a'.repeat(64), receipt: null, attachments: [],
    });
    drafts.read.mockResolvedValue({ id: 'draft-1', revision: 3 });

    await expect(service.publishApprovedReview('org-1', 'draft-1', 'rev-1', 'admin-1', {
      integrationId: 'int-fb-1', commandId: 'pub-cmd-2', confirmPublish: true,
    })).rejects.toMatchObject({ response: { code: 'META_PUBLISH_STALE_APPROVAL' } });
    expect(safeFetch).not.toHaveBeenCalled();
  });

  it('syncs observed metrics and distinguishes null unavailable from zero', async () => {
    const { service, drafts, integrations } = createFixture();
    drafts.readReviewForOrganization.mockResolvedValue({
      id: 'rev-1',
      draftId: 'draft-1',
      receipt: {
        status: 'PROVIDER_VERIFIED',
        remotePostId: 'page-99_555',
        channelId: 'int-fb-1',
        url: 'https://www.facebook.com/page-99/posts/555',
        reportedById: 'admin-1',
        reportedAt: '2026-12-13T10:00:00.000Z',
      },
    });
    integrations.getIntegrationById.mockResolvedValue({
      id: 'int-fb-1', internalId: 'page-99', providerIdentifier: 'facebook', token: 'page-token',
    });
    safeFetch
      .mockResolvedValueOnce(Response.json({
        permalink_url: 'https://www.facebook.com/page-99/posts/555',
        likes: { summary: { total_count: 0 } },
        comments: { summary: { total_count: 4 } },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'insights unavailable' } }), { status: 403 }));

    const result = await service.syncReviewMetrics('org-1', 'draft-1', 'rev-1');
    expect(result.receipt?.metrics).toMatchObject({
      source: 'META_GRAPH_API',
      likes: 0,
      comments: 4,
      shares: null,
      impressions: null,
      reach: null,
    });
  });

  it('schedules multi-Page publication in UTC+7 and cancels safely if approval becomes stale before publish time', async () => {
    const { service, drafts, integrations } = createFixture();
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    drafts.readReviewForOrganization.mockResolvedValue({
      id: 'rev-1',
      draftId: 'draft-1',
      revision: 2,
      status: 'APPROVED',
      invalidatedAt: null,
      component: null,
      content: 'Scheduled multi-page post',
      materialHash: 'a'.repeat(64),
      receipt: null,
      attachments: [],
    });
    drafts.read.mockResolvedValue({ id: 'draft-1', revision: 2 });
    integrations.getIntegrationById
      .mockResolvedValueOnce({ id: 'int-1', internalId: 'p1', name: 'Page A', providerIdentifier: 'facebook', token: 't1', disabled: false, refreshNeeded: false, inBetweenSteps: false })
      .mockResolvedValueOnce({ id: 'int-2', internalId: 'p2', name: 'Page B', providerIdentifier: 'facebook', token: 't2', disabled: false, refreshNeeded: false, inBetweenSteps: false });

    const scheduled = await service.publishApprovedReview('org-1', 'draft-1', 'rev-1', 'admin-1', {
      integrationIds: ['int-1', 'int-2'],
      commandId: 'sched-cmd-1',
      confirmPublish: true,
      scheduledAt: futureIso,
    });
    expect(scheduled.receipt).toMatchObject({
      status: 'SCHEDULED',
      scheduledTimezone: 'Asia/Ho_Chi_Minh',
      scheduledAt: futureIso,
    });
    expect(scheduled.receipt?.pageReceipts).toHaveLength(2);

    // Simulate draft edit before scheduled time -> worker must cancel as CANCELLED_STALE without publishing.
    drafts.read.mockResolvedValueOnce({ id: 'draft-1', revision: 3 });
    const execResult = await service.executeScheduledPublish({
      organizationId: 'org-1',
      draftId: 'draft-1',
      reviewId: 'rev-1',
      actorId: 'admin-1',
      integrationIds: ['int-1', 'int-2'],
      commandId: 'sched-cmd-1',
      expectedMaterialHash: 'a'.repeat(64),
      expectedRevision: 2,
    });
    expect(execResult).toEqual({ status: 'CANCELLED_STALE' });
    expect(safeFetch).not.toHaveBeenCalled();
  });
});
