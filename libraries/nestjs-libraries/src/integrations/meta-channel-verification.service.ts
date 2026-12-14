import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { FACEBOOK_GRAPH_API_VERSION } from '@postmill-ai/provider-facebook';
import { safeFetch } from '../dtos/webhooks/safe.fetch';
import { IntegrationManager } from './integration.manager';
import { IntegrationService } from '../database/prisma/integrations/integration.service';
import { AuditService } from '../database/prisma/audit/audit.service';

export interface MetaDiscoveredPage {
  id: string;
  name: string;
  category: string | null;
  pictureUrl: string | null;
  tasks: string[];
  canRead: boolean;
  canPublish: boolean;
  canAnalyze: boolean;
}

export interface MetaTokenVerificationResult {
  valid: boolean;
  tokenKind: 'USER' | 'PAGE' | 'BOTH' | 'SYSTEM_USER';
  metaTokenType?: string | null;
  isNeverExpiring?: boolean;
  identity: { id: string; name: string } | null;
  expiresAt: string | null;
  dataAccessExpiresAt: string | null;
  grantedScopes: string[];
  declinedScopes: string[];
  pages: MetaDiscoveredPage[];
  capabilities: {
    canRead: boolean;
    canPublish: boolean;
    canAnalyze: boolean;
  };
  warnings: string[];
  verifiedAt: string;
}

export interface MetaReadOnlySyncResult {
  ok: boolean;
  integrationId: string;
  pageId: string;
  pageName: string;
  postCount: number;
  recentPosts: Array<{
    id: string;
    messagePreview: string;
    createdTime: string | null;
    permalinkUrl: string | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
  }>;
  insightsAvailable: boolean;
  insightsMetrics: string[];
  syncedAt: string;
}

const GRAPH_BASE = `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}`;
const SAFE_ID = /^[A-Za-z0-9_.-]{1,128}$/;

function parseTasks(tasks: unknown): string[] {
  if (!Array.isArray(tasks)) return [];
  return tasks.filter((t): t is string => typeof t === 'string');
}

function summarizePage(raw: any): MetaDiscoveredPage {
  const tasks = parseTasks(raw?.tasks);
  const hasTasks = tasks.length > 0;
  return {
    id: String(raw?.id ?? ''),
    name: String(raw?.name ?? ''),
    category: typeof raw?.category === 'string' ? raw.category : null,
    pictureUrl: typeof raw?.picture?.data?.url === 'string' ? raw.picture.data.url : null,
    tasks,
    canRead: true,
    canPublish: hasTasks ? tasks.includes('CREATE_CONTENT') || tasks.includes('MANAGE') : false,
    canAnalyze: hasTasks ? tasks.includes('ANALYZE') || tasks.includes('MANAGE') : false,
  };
}

function unixToIso(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return new Date(value * 1000).toISOString();
}

function sanitizeGraphError(body: any, fallback: string): string {
  const msg = body?.error?.message;
  const code = body?.error?.code;
  if (typeof msg === 'string' && msg.trim()) {
    // Strip any token-like strings before returning to callers.
    const cleaned = msg.replace(/EAA[A-Za-z0-9_-]{10,}/g, '[REDACTED]');
    return code ? `Meta Graph API error (${code}): ${cleaned}` : cleaned;
  }
  return fallback;
}

@Injectable()
export class MetaChannelVerificationService {
  private readonly logger = new Logger(MetaChannelVerificationService.name);

  constructor(
    private readonly integrationManager: IntegrationManager,
    private readonly integrationService: IntegrationService,
    private readonly auditService: AuditService,
  ) {}

  private async graphGet(path: string, accessToken: string, params: Record<string, string> = {}) {
    const url = new URL(`${GRAPH_BASE}${path}`);
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
    url.searchParams.set('access_token', accessToken);
    const res = await safeFetch(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(15_000),
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok && !body?.error, status: res.status, body };
  }

  private async inspectDebugToken(orgId: string, token: string, configId?: string) {
    const appInfo = await this.integrationManager
      .getClientInformation('facebook', orgId, configId)
      .catch(() => undefined);
    const appId = appInfo?.client_id || process.env.FACEBOOK_APP_ID;
    const appSecret = appInfo?.client_secret || process.env.FACEBOOK_APP_SECRET;
    if (!appId || !appSecret) return null;

    const appAccessToken = `${appId}|${appSecret}`;
    const res = await this.graphGet('/debug_token', appAccessToken, { input_token: token });
    if (!res.ok || !res.body?.data) return null;
    const data = res.body.data;
    return {
      isValid: Boolean(data.is_valid),
      type: typeof data.type === 'string' ? data.type.toUpperCase() : null,
      isNeverExpiring: data.expires_at === 0,
      expiresAt: unixToIso(data.expires_at),
      expiresAtUnix: typeof data.expires_at === 'number' ? data.expires_at : null,
      dataAccessExpiresAt: unixToIso(data.data_access_expires_at),
      scopes: Array.isArray(data.scopes)
        ? data.scopes.filter((s: unknown): s is string => typeof s === 'string')
        : [],
      profileId: typeof data.profile_id === 'string' ? data.profile_id : null,
    };
  }

  private async classifySingleToken(orgId: string, token: string, configId?: string) {
    const debugInfo = await this.inspectDebugToken(orgId, token, configId);
    if (debugInfo) {
      if (!debugInfo.isValid) {
        throw new UnauthorizedException('Meta Access Token is no longer valid.');
      }
      if (debugInfo.type === 'PAGE') {
        return { kind: 'PAGE' as const, debugInfo };
      }
      if (debugInfo.type === 'SYSTEM_USER') {
        return { kind: 'SYSTEM_USER' as const, debugInfo };
      }
      return { kind: 'USER' as const, debugInfo };
    }
    const probe = await this.graphGet('/me', token, { fields: 'id,name,category' });
    if (!probe.ok || !probe.body?.id) {
      throw new UnauthorizedException(sanitizeGraphError(probe.body, 'Invalid Meta Access Token.'));
    }
    if (typeof probe.body.category === 'string' && probe.body.category.length > 0) {
      return { kind: 'PAGE' as const, debugInfo: null };
    }
    return { kind: 'USER' as const, debugInfo: null };
  }

  async verifyTokens(
    orgId: string,
    input: {
      accessToken?: string;
      userAccessToken?: string;
      pageAccessToken?: string;
      pageId?: string;
      configId?: string;
    },
  ): Promise<MetaTokenVerificationResult> {
    const unifiedToken = input.accessToken?.trim() || '';
    let userToken = input.userAccessToken?.trim() || '';
    let pageToken = input.pageAccessToken?.trim() || '';
    const pageId = input.pageId?.trim() || '';
    if (!unifiedToken && !userToken && !pageToken) {
      throw new BadRequestException('Provide a Meta System User Token, User Access Token, or Page Access Token to verify.');
    }
    if (pageId && !SAFE_ID.test(pageId)) {
      throw new BadRequestException('Invalid Facebook Page ID format.');
    }

    let detectedSystemUser = false;
    let detectedMetaType: string | null = null;
    let isNeverExpiring = false;
    let precheckedDebug: Awaited<ReturnType<MetaChannelVerificationService['inspectDebugToken']>> = null;

    if (unifiedToken && !userToken && !pageToken) {
      const classified = await this.classifySingleToken(orgId, unifiedToken, input.configId);
      precheckedDebug = classified.debugInfo;
      detectedMetaType = classified.debugInfo?.type ?? classified.kind;
      if (classified.debugInfo?.isNeverExpiring) isNeverExpiring = true;
      if (classified.kind === 'PAGE') {
        pageToken = unifiedToken;
      } else {
        userToken = unifiedToken;
        if (classified.kind === 'SYSTEM_USER') detectedSystemUser = true;
      }
    }

    const warnings: string[] = [];
    const grantedScopes = new Set<string>();
    const declinedScopes = new Set<string>();
    const pagesById = new Map<string, MetaDiscoveredPage>();
    let identity: { id: string; name: string } | null = null;
    let expiresAt: string | null = null;
    let dataAccessExpiresAt: string | null = null;
    let anyValid = false;

    if (userToken) {
      const [meRes, permRes, accRes, debugInfo] = await Promise.all([
        this.graphGet('/me', userToken, { fields: 'id,name' }),
        this.graphGet('/me/permissions', userToken),
        this.graphGet('/me/accounts', userToken, { fields: 'id,name,category,tasks,picture{url}', limit: '50' }),
        precheckedDebug ? Promise.resolve(precheckedDebug) : this.inspectDebugToken(orgId, userToken, input.configId),
      ]);
      if (!meRes.ok) {
        throw new UnauthorizedException(sanitizeGraphError(meRes.body, 'Invalid Meta User Access Token.'));
      }
      anyValid = true;
      identity = { id: String(meRes.body.id), name: String(meRes.body.name || meRes.body.id) };
      if (debugInfo) {
        if (!debugInfo.isValid) {
          throw new UnauthorizedException('Meta User Access Token is no longer valid.');
        }
        if (debugInfo.type === 'SYSTEM_USER') detectedSystemUser = true;
        detectedMetaType = debugInfo.type ?? detectedMetaType;
        if (debugInfo.isNeverExpiring) isNeverExpiring = true;
        expiresAt = debugInfo.expiresAt;
        dataAccessExpiresAt = debugInfo.dataAccessExpiresAt;
        for (const s of debugInfo.scopes) grantedScopes.add(s);
      } else {
        warnings.push('Meta App ID/Secret not configured for debug_token expiry inspection.');
      }
      if (permRes.ok && Array.isArray(permRes.body?.data)) {
        for (const row of permRes.body.data) {
          if (typeof row?.permission !== 'string') continue;
          if (row.status === 'granted') grantedScopes.add(row.permission);
          else declinedScopes.add(row.permission);
        }
      }
      if (accRes.ok && Array.isArray(accRes.body?.data)) {
        for (const p of accRes.body.data) {
          if (!p?.id) continue;
          const summary = summarizePage(p);
          pagesById.set(summary.id, summary);
        }
      } else {
        warnings.push('Could not list Facebook Pages from /me/accounts (pages_show_list may be missing).');
      }
    }

    if (pageToken) {
      const targetPath = pageId ? `/${encodeURIComponent(pageId)}` : '/me';
      const [pageRes, debugInfo] = await Promise.all([
        this.graphGet(targetPath, pageToken, { fields: 'id,name,category,tasks,picture{url}' }),
        precheckedDebug && !userToken ? Promise.resolve(precheckedDebug) : this.inspectDebugToken(orgId, pageToken, input.configId),
      ]);
      if (!pageRes.ok || !pageRes.body?.id) {
        throw new UnauthorizedException(sanitizeGraphError(pageRes.body, 'Invalid Meta Page Access Token.'));
      }
      anyValid = true;
      const summary = summarizePage(pageRes.body);
      // When verified directly with a Page token, scopes from debug_token determine publish/analyze capability.
      if (debugInfo) {
        if (!debugInfo.isValid) {
          throw new UnauthorizedException('Meta Page Access Token is no longer valid.');
        }
        detectedMetaType = debugInfo.type ?? detectedMetaType;
        if (debugInfo.isNeverExpiring) isNeverExpiring = true;
        expiresAt = debugInfo.expiresAt ?? expiresAt;
        dataAccessExpiresAt = debugInfo.dataAccessExpiresAt ?? dataAccessExpiresAt;
        for (const s of debugInfo.scopes) grantedScopes.add(s);
        if (debugInfo.scopes.includes('pages_manage_posts')) summary.canPublish = true;
        if (debugInfo.scopes.includes('pages_read_engagement') || debugInfo.scopes.includes('read_insights')) {
          summary.canAnalyze = true;
        }
      } else if (!userToken) {
        warnings.push('Meta App ID/Secret not configured; Page token expiry and granular scopes could not be inspected via debug_token.');
      }
      if (!identity) {
        identity = { id: summary.id, name: summary.name };
      }
      const existing = pagesById.get(summary.id);
      pagesById.set(summary.id, existing ? {
        ...existing,
        ...summary,
        tasks: summary.tasks.length ? summary.tasks : existing.tasks,
        canPublish: existing.canPublish || summary.canPublish,
        canAnalyze: existing.canAnalyze || summary.canAnalyze,
      } : summary);
    }

    const pages = Array.from(pagesById.values());
    const canPublish = grantedScopes.has('pages_manage_posts') || pages.some((p) => p.canPublish);
    const canAnalyze = grantedScopes.has('pages_read_engagement') || grantedScopes.has('read_insights') || pages.some((p) => p.canAnalyze);
    if (!canPublish) {
      warnings.push('Publishing permission (pages_manage_posts / CREATE_CONTENT) was not confirmed; read-only mode only until granted.');
    }

    return {
      valid: anyValid,
      tokenKind: userToken && pageToken ? 'BOTH' : detectedSystemUser ? 'SYSTEM_USER' : userToken ? 'USER' : 'PAGE',
      metaTokenType: detectedMetaType,
      isNeverExpiring,
      identity,
      expiresAt,
      dataAccessExpiresAt,
      grantedScopes: Array.from(grantedScopes).sort(),
      declinedScopes: Array.from(declinedScopes).sort(),
      pages,
      capabilities: {
        canRead: anyValid,
        canPublish,
        canAnalyze,
      },
      warnings,
      verifiedAt: new Date().toISOString(),
    };
  }

  async connectWithManualToken(
    orgId: string,
    actorId: string,
    input: {
      pageId?: string;
      accessToken?: string;
      pageAccessToken?: string;
      userAccessToken?: string;
      configId?: string;
    },
  ) {
    const unifiedToken = input.accessToken?.trim() || '';
    let userToken = input.userAccessToken?.trim() || '';
    let directPageToken = input.pageAccessToken?.trim() || '';
    const requestedPageId = input.pageId?.trim() || '';
    if (!unifiedToken && !userToken && !directPageToken) {
      throw new BadRequestException('Provide a Meta System User Token, Page Access Token, or User Access Token.');
    }
    if (requestedPageId && !SAFE_ID.test(requestedPageId)) {
      throw new BadRequestException('Invalid Facebook Page ID format.');
    }

    if (unifiedToken && !userToken && !directPageToken) {
      const classified = await this.classifySingleToken(orgId, unifiedToken, input.configId);
      if (classified.kind === 'PAGE') {
        directPageToken = unifiedToken;
      } else {
        userToken = unifiedToken;
      }
    }

    let resolvedPageToken = directPageToken;
    let resolvedPage: MetaDiscoveredPage | null = null;
    let rootUserId: string | undefined;

    if (directPageToken) {
      const targetPath = requestedPageId ? `/${encodeURIComponent(requestedPageId)}` : '/me';
      const pageRes = await this.graphGet(targetPath, directPageToken, {
        fields: 'id,name,category,tasks,picture{url}',
      });
      if (!pageRes.ok || !pageRes.body?.id) {
        throw new UnauthorizedException(sanitizeGraphError(pageRes.body, 'Could not verify Meta Page Access Token.'));
      }
      resolvedPage = summarizePage(pageRes.body);
    } else if (userToken) {
      const meRes = await this.graphGet('/me', userToken, { fields: 'id,name' });
      if (!meRes.ok || !meRes.body?.id) {
        throw new UnauthorizedException(sanitizeGraphError(meRes.body, 'Invalid Meta User Access Token.'));
      }
      rootUserId = String(meRes.body.id);
      const accRes = await this.graphGet('/me/accounts', userToken, {
        fields: 'id,name,access_token,category,tasks,picture{url}',
        limit: '50',
      });
      if (!accRes.ok || !Array.isArray(accRes.body?.data)) {
        throw new UnauthorizedException(sanitizeGraphError(accRes.body, 'Could not discover Pages from Meta User Access Token.'));
      }
      const match = requestedPageId
        ? accRes.body.data.find((p: any) => String(p?.id) === requestedPageId)
        : accRes.body.data.length === 1
          ? accRes.body.data[0]
          : null;
      if (!match || typeof match.access_token !== 'string' || !match.access_token) {
        throw new BadRequestException(
          requestedPageId
            ? `Page ${requestedPageId} was not found or has no Page Access Token under this User token.`
            : 'Specify a Facebook Page ID when connecting via a User Access Token with multiple Pages.',
        );
      }
      resolvedPageToken = match.access_token;
      resolvedPage = summarizePage(match);
    }

    if (!resolvedPage || !resolvedPageToken) {
      throw new BadRequestException('Failed to resolve a valid Facebook Page token.');
    }

    const debugInfo = await this.inspectDebugToken(orgId, resolvedPageToken, input.configId);
    if (debugInfo && !debugInfo.isValid) {
      throw new UnauthorizedException('Resolved Facebook Page Access Token is not valid.');
    }
    const isNeverExpiring = debugInfo?.isNeverExpiring === true;
    const expiresInSeconds = isNeverExpiring
      ? 10 * 365 * 24 * 60 * 60
      : debugInfo?.expiresAtUnix && debugInfo.expiresAtUnix > Math.floor(Date.now() / 1000)
        ? debugInfo.expiresAtUnix - Math.floor(Date.now() / 1000)
        : 59 * 24 * 60 * 60;

    const grantedScopes = debugInfo?.scopes ?? [];
    const canPublish = resolvedPage.canPublish || grantedScopes.includes('pages_manage_posts');
    const canAnalyze = resolvedPage.canAnalyze || grantedScopes.includes('pages_read_engagement') || grantedScopes.includes('read_insights');

    const diagnosticsSetting = {
      title: 'meta_connection_diagnostics',
      description: 'Redacted Meta Page verification metadata',
      type: 'text' as const,
      value: JSON.stringify({
        connectionMethod: 'MANUAL_TOKEN',
        tokenKind: directPageToken ? 'PAGE' : debugInfo?.type === 'SYSTEM_USER' ? 'SYSTEM_USER_DERIVED_PAGE' : 'USER_DERIVED_PAGE',
        metaTokenType: debugInfo?.type ?? null,
        isNeverExpiring,
        connectedBy: actorId,
        lastVerifiedAt: new Date().toISOString(),
        expiresAt: debugInfo?.expiresAt ?? null,
        grantedScopes,
        tasks: resolvedPage.tasks,
        canRead: true,
        canPublish,
        canAnalyze,
      }),
    };

    const integration = await this.integrationService.createOrUpdateIntegration(
      [diagnosticsSetting],
      false,
      orgId,
      resolvedPage.name,
      resolvedPage.pictureUrl || undefined,
      'social',
      resolvedPage.id,
      'facebook',
      resolvedPageToken,
      '',
      expiresInSeconds,
      resolvedPage.id,
      false,
      undefined,
      undefined,
      undefined,
      input.configId,
      'v1',
      rootUserId || resolvedPage.id,
    );

    await this.integrationManager.invalidateIntegrationListCache(orgId);
    await this.auditService.create({
      organizationId: orgId,
      action: 'integration.meta_manual_connect',
      entity: 'integration',
      entityId: integration?.id,
      entityName: resolvedPage.name,
      details: JSON.stringify({
        actorId,
        pageId: resolvedPage.id,
        tokenKind: directPageToken ? 'PAGE' : 'USER_DERIVED_PAGE',
        canPublish,
        canAnalyze,
      }),
    }).catch((err) => this.logger.warn(`Audit log failed for meta manual connect: ${(err as Error)?.message}`));

    return {
      integrationId: integration?.id,
      page: { ...resolvedPage, canPublish, canAnalyze },
      expiresAt: debugInfo?.expiresAt ?? null,
      grantedScopes,
      verifiedAt: new Date().toISOString(),
    };
  }

  async verifyConnectedChannel(orgId: string, integrationId: string) {
    const integration = await this.integrationService.getIntegrationById(orgId, integrationId);
    if (!integration || integration.providerIdentifier !== 'facebook') {
      throw new NotFoundException('Connected Facebook Page channel not found.');
    }

    const [pageRes, debugInfo] = await Promise.all([
      this.graphGet(`/${encodeURIComponent(integration.internalId)}`, integration.token, {
        fields: 'id,name,category,tasks,picture{url}',
      }),
      this.inspectDebugToken(orgId, integration.token, integration.providerConfigId || undefined),
    ]);

    if (!pageRes.ok || (debugInfo && !debugInfo.isValid)) {
      const code = pageRes.body?.error?.code;
      if (code === 190 || pageRes.status === 401 || (debugInfo && !debugInfo.isValid)) {
        await this.integrationService.disconnectChannel(orgId, integration).catch(() => undefined);
        await this.integrationManager.invalidateIntegrationListCache(orgId);
      }
      return {
        ok: false,
        status: 'RECONNECT_REQUIRED',
        integrationId: integration.id,
        pageId: integration.internalId,
        pageName: integration.name,
        error: sanitizeGraphError(pageRes.body, 'Facebook Page token expired or revoked. Reconnect required.'),
        verifiedAt: new Date().toISOString(),
      };
    }

    const page = summarizePage(pageRes.body);
    const scopes = debugInfo?.scopes ?? [];
    const canPublish = page.canPublish || scopes.includes('pages_manage_posts');
    const canAnalyze = page.canAnalyze || scopes.includes('pages_read_engagement') || scopes.includes('read_insights');

    return {
      ok: true,
      status: 'CONNECTION_VERIFIED',
      integrationId: integration.id,
      pageId: page.id,
      pageName: page.name,
      category: page.category,
      expiresAt: debugInfo?.expiresAt ?? integration.tokenExpiration?.toISOString() ?? null,
      grantedScopes: scopes,
      capabilities: {
        canRead: true,
        canPublish,
        canAnalyze,
      },
      verifiedAt: new Date().toISOString(),
    };
  }

  async readOnlySync(orgId: string, integrationId: string): Promise<MetaReadOnlySyncResult> {
    const integration = await this.integrationService.getIntegrationById(orgId, integrationId);
    if (!integration || integration.providerIdentifier !== 'facebook') {
      throw new NotFoundException('Connected Facebook Page channel not found.');
    }

    const [postsRes, insightsRes] = await Promise.all([
      this.graphGet(`/${encodeURIComponent(integration.internalId)}/published_posts`, integration.token, {
        fields: 'id,message,created_time,permalink_url,shares,likes.summary(true),comments.summary(true)',
        limit: '5',
      }),
      this.graphGet(`/${encodeURIComponent(integration.internalId)}/insights`, integration.token, {
        metric: 'page_impressions,page_post_engagements',
        period: 'day',
      }),
    ]);

    if (!postsRes.ok) {
      const code = postsRes.body?.error?.code;
      if (code === 190 || postsRes.status === 401) {
        await this.integrationService.disconnectChannel(orgId, integration).catch(() => undefined);
        await this.integrationManager.invalidateIntegrationListCache(orgId);
      }
      throw new UnauthorizedException(
        sanitizeGraphError(postsRes.body, 'Read-only Facebook Page synchronization failed.'),
      );
    }

    const rawPosts = Array.isArray(postsRes.body?.data) ? postsRes.body.data : [];
    const recentPosts = rawPosts.map((p: any) => ({
      id: String(p?.id ?? ''),
      messagePreview: typeof p?.message === 'string' ? p.message.slice(0, 140) : '',
      createdTime: typeof p?.created_time === 'string' ? p.created_time : null,
      permalinkUrl: typeof p?.permalink_url === 'string' ? p.permalink_url : null,
      likes: typeof p?.likes?.summary?.total_count === 'number' ? p.likes.summary.total_count : null,
      comments: typeof p?.comments?.summary?.total_count === 'number' ? p.comments.summary.total_count : null,
      shares: typeof p?.shares?.count === 'number' ? p.shares.count : null,
    }));

    const insightsMetrics = insightsRes.ok && Array.isArray(insightsRes.body?.data)
      ? insightsRes.body.data
          .map((m: any) => m?.name)
          .filter((name: unknown): name is string => typeof name === 'string')
      : [];

    return {
      ok: true,
      integrationId: integration.id,
      pageId: integration.internalId,
      pageName: integration.name,
      postCount: recentPosts.length,
      recentPosts,
      insightsAvailable: insightsRes.ok && insightsMetrics.length > 0,
      insightsMetrics,
      syncedAt: new Date().toISOString(),
    };
  }
}
