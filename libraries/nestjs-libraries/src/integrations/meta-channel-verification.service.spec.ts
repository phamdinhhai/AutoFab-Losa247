import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MetaChannelVerificationService } from './meta-channel-verification.service';
import type { IntegrationManager } from './integration.manager';
import type { IntegrationService } from '../database/prisma/integrations/integration.service';
import type { AuditService } from '../database/prisma/audit/audit.service';

const { safeFetch } = vi.hoisted(() => ({ safeFetch: vi.fn() }));
vi.mock('../dtos/webhooks/safe.fetch', () => ({ safeFetch }));

function createFixture() {
  const integrationManager = {
    getClientInformation: vi.fn().mockResolvedValue({
      client_id: 'meta-app-123',
      client_secret: 'meta-secret-xyz',
    }),
    invalidateIntegrationListCache: vi.fn().mockResolvedValue(undefined),
  };
  const integrationService = {
    createOrUpdateIntegration: vi.fn().mockResolvedValue({ id: 'int-fb-1' }),
    getIntegrationById: vi.fn(),
    disconnectChannel: vi.fn().mockResolvedValue(undefined),
  };
  const auditService = {
    create: vi.fn().mockResolvedValue(undefined),
  };
  const service = new MetaChannelVerificationService(
    integrationManager as unknown as IntegrationManager,
    integrationService as unknown as IntegrationService,
    auditService as unknown as AuditService,
  );
  return { service, integrationManager, integrationService, auditService };
}

beforeEach(() => {
  safeFetch.mockReset();
});

describe('MetaChannelVerificationService', () => {
  it('verifies user and page tokens and never echoes raw tokens in diagnostics', async () => {
    const { service } = createFixture();
    safeFetch.mockImplementation(async (url: string) => {
      if (url.includes('/me?')) return Response.json({ id: 'user-1', name: 'Owner User' });
      if (url.includes('/me/permissions')) {
        return Response.json({
          data: [
            { permission: 'pages_show_list', status: 'granted' },
            { permission: 'pages_manage_posts', status: 'granted' },
            { permission: 'pages_read_engagement', status: 'granted' },
          ],
        });
      }
      if (url.includes('/me/accounts')) {
        return Response.json({
          data: [{
            id: 'page-99',
            name: 'Losa247 Test Page',
            category: 'Software',
            tasks: ['CREATE_CONTENT', 'ANALYZE'],
            picture: { data: { url: 'https://cdn.example/pic.jpg' } },
          }],
        });
      }
      if (url.includes('/debug_token')) {
        return Response.json({
          data: {
            is_valid: true,
            type: 'USER',
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            scopes: ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement'],
          },
        });
      }
      return Response.json({ id: 'page-99', name: 'Losa247 Test Page', tasks: ['CREATE_CONTENT', 'ANALYZE'] });
    });

    const result = await service.verifyTokens('org-1', {
      userAccessToken: 'EAAB_SECRET_USER_TOKEN_999',
      pageAccessToken: 'EAAB_SECRET_PAGE_TOKEN_888',
      pageId: 'page-99',
    });

    expect(result.valid).toBe(true);
    expect(result.tokenKind).toBe('BOTH');
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]).toMatchObject({ id: 'page-99', canPublish: true, canAnalyze: true });
    expect(result.capabilities).toEqual({ canRead: true, canPublish: true, canAnalyze: true });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('EAAB_SECRET_USER_TOKEN_999');
    expect(serialized).not.toContain('EAAB_SECRET_PAGE_TOKEN_888');
  });

  it('connects a verified Page token through encrypted native IntegrationService and audits without secrets', async () => {
    const { service, integrationService, integrationManager, auditService } = createFixture();
    safeFetch.mockImplementation(async (url: string) => {
      if (url.includes('/debug_token')) {
        return Response.json({
          data: {
            is_valid: true,
            type: 'PAGE',
            expires_at: 0,
            scopes: ['pages_manage_posts', 'pages_read_engagement'],
          },
        });
      }
      return Response.json({
        id: 'page-99',
        name: 'Losa247 Test Page',
        category: 'Software',
        tasks: ['CREATE_CONTENT', 'ANALYZE'],
      });
    });

    const connected = await service.connectWithManualToken('org-1', 'admin-1', {
      pageId: 'page-99',
      pageAccessToken: 'EAAB_SECRET_PAGE_TOKEN_777',
    });

    expect(connected.integrationId).toBe('int-fb-1');
    expect(integrationService.createOrUpdateIntegration).toHaveBeenCalledOnce();
    expect(integrationManager.invalidateIntegrationListCache).toHaveBeenCalledWith('org-1');
    expect(auditService.create).toHaveBeenCalledOnce();
    const auditDetails = auditService.create.mock.calls[0][0].details;
    expect(auditDetails).not.toContain('EAAB_SECRET_PAGE_TOKEN_777');
  });

  it('marks channel refreshNeeded when verifyConnectedChannel detects Meta error 190', async () => {
    const { service, integrationService } = createFixture();
    integrationService.getIntegrationById.mockResolvedValue({
      id: 'int-fb-1',
      internalId: 'page-99',
      name: 'Losa247 Test Page',
      providerIdentifier: 'facebook',
      token: 'expired-token',
      providerConfigId: null,
    });
    safeFetch.mockImplementation(async (url: string) => {
      if (url.includes('/debug_token')) {
        return Response.json({ data: { is_valid: false } });
      }
      return new Response(
        JSON.stringify({ error: { code: 190, message: 'Error validating access token' } }),
        { status: 401 },
      );
    });

    const result = await service.verifyConnectedChannel('org-1', 'int-fb-1');
    expect(result.ok).toBe(false);
    expect(result.status).toBe('RECONNECT_REQUIRED');
    expect(integrationService.disconnectChannel).toHaveBeenCalledOnce();
  });

  it('performs read-only Page feed and insights sync without mutating Facebook', async () => {
    const { service, integrationService } = createFixture();
    integrationService.getIntegrationById.mockResolvedValue({
      id: 'int-fb-1',
      internalId: 'page-99',
      name: 'Losa247 Test Page',
      providerIdentifier: 'facebook',
      token: 'valid-token',
      providerConfigId: null,
    });
    safeFetch.mockImplementation(async (url: string) => {
      if (url.includes('/published_posts')) {
        return Response.json({
          data: [{
            id: 'page-99_101',
            message: 'Hello Losa247',
            created_time: '2026-12-13T10:00:00+0000',
            permalink_url: 'https://facebook.com/page-99/posts/101',
            likes: { summary: { total_count: 12 } },
            comments: { summary: { total_count: 3 } },
            shares: { count: 2 },
          }],
        });
      }
      return Response.json({ data: [{ name: 'page_impressions' }] });
    });

    const sync = await service.readOnlySync('org-1', 'int-fb-1');
    expect(sync.ok).toBe(true);
    expect(sync.postCount).toBe(1);
    expect(sync.recentPosts[0]).toMatchObject({ likes: 12, comments: 3, shares: 2 });
    expect(sync.insightsAvailable).toBe(true);
    expect(safeFetch.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
  });

  it('auto-classifies a single never-expiring Business System User token and discovers assigned Pages', async () => {
    const { service } = createFixture();
    safeFetch.mockImplementation(async (url: string) => {
      if (url.includes('/debug_token')) {
        return Response.json({
          data: {
            is_valid: true,
            type: 'SYSTEM_USER',
            expires_at: 0,
            scopes: ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement', 'read_insights'],
          },
        });
      }
      if (url.includes('/me/accounts')) {
        return Response.json({
          data: [{
            id: 'page-sys-1',
            name: 'Losa247 Official',
            category: 'Software',
            tasks: ['MANAGE', 'CREATE_CONTENT', 'ANALYZE'],
          }],
        });
      }
      if (url.includes('/me/permissions')) {
        return Response.json({ data: [] });
      }
      return Response.json({ id: 'sys-user-1', name: 'Losa247 System Bot' });
    });

    const result = await service.verifyTokens('org-1', {
      accessToken: 'EAAB_SYSTEM_USER_TOKEN_SECRET',
    });

    expect(result.valid).toBe(true);
    expect(result.tokenKind).toBe('SYSTEM_USER');
    expect(result.isNeverExpiring).toBe(true);
    expect(result.expiresAt).toBeNull();
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]).toMatchObject({ id: 'page-sys-1', canPublish: true, canAnalyze: true });
    expect(JSON.stringify(result)).not.toContain('EAAB_SYSTEM_USER_TOKEN_SECRET');
  });

  it('connects a single never-expiring Page accessToken directly without requiring pageId', async () => {
    const { service, integrationService } = createFixture();
    safeFetch.mockImplementation(async (url: string) => {
      if (url.includes('/debug_token')) {
        return Response.json({
          data: {
            is_valid: true,
            type: 'PAGE',
            expires_at: 0,
            scopes: ['pages_manage_posts', 'pages_read_engagement'],
          },
        });
      }
      return Response.json({
        id: 'page-direct-1',
        name: 'Losa247 Direct Page',
        category: 'Business',
        tasks: ['CREATE_CONTENT', 'ANALYZE'],
      });
    });

    const connected = await service.connectWithManualToken('org-1', 'admin-1', {
      accessToken: 'EAAB_DIRECT_PAGE_SECRET',
    });

    expect(connected.integrationId).toBe('int-fb-1');
    expect(connected.page).toMatchObject({ id: 'page-direct-1', canPublish: true, canAnalyze: true });
    // Permanent token gets 10-year expiry window instead of 59-day fallback.
    expect(integrationService.createOrUpdateIntegration.mock.calls[0][10]).toBe(10 * 365 * 24 * 60 * 60);
  });
});
