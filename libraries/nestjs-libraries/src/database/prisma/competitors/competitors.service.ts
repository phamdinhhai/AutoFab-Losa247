import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { CompetitorSource, Prisma } from '@prisma/client';
import { CompetitorsRepository, type SourceSyncSchedule } from './competitors.repository';
import { isMarketingCore } from '@postmill-ai/nestjs-libraries/feature-flags/product-profile';
import { CompetitorAdapterRegistry } from '@postmill-ai/nestjs-libraries/competitors/competitor-adapter.registry';
import {
  canonicalizeUrl,
  computeContentHash,
  computeUrlHash,
  parseStructuredCsv,
} from '@postmill-ai/nestjs-libraries/competitors/deduplication.util';
import type { NormalizedCompetitorItem } from '@postmill-ai/nestjs-libraries/competitors/acquisition-adapter.interface';
import { EncryptionService } from '@postmill-ai/nestjs-libraries/encryption/encryption.service';
import { AIModelProvider } from '@postmill-ai/nestjs-libraries/ai/ai-model.provider';
import { AiMediaService } from '@postmill-ai/nestjs-libraries/ai/governance/media.service';
import { PostsService } from '@postmill-ai/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationService } from '@postmill-ai/nestjs-libraries/database/prisma/integrations/integration.service';
import { NotificationService } from '@postmill-ai/nestjs-libraries/database/prisma/notifications/notification.service';
import { AuditService } from '@postmill-ai/nestjs-libraries/database/prisma/audit/audit.service';
import { ApiKeysService } from '@postmill-ai/nestjs-libraries/database/prisma/api-keys/api-keys.service';
import {
  DEFAULT_AUTOMATION_SCHEDULE,
  matchesAutomationSchedule,
  normalizeAutomationSchedule,
} from '@postmill-ai/nestjs-libraries/competitors/automation-schedule';
import { BudgetExceeded } from '@postmill-ai/nestjs-libraries/ai/governance/errors';
import { makeId } from '@postmill-ai/nestjs-libraries/services/make.is';
import type {
  AnalyzeCompetitorItemDto,
  BrowserClipDto,
  BulkImportCompetitorItemsDto,
  CompetitorAdapterType,
  CompetitorItemStatus,
  CompetitorPlatform,
  CreateAutomationRuleDto,
  CreateCompetitorSourceDto,
  CreateResearchInsightDto,
  GenerateDraftFromCompetitorDto,
  ManualImportItemDto,
  QueryCompetitorItemsDto,
  ResearchInsightKind,
  UpdateAutomationRuleDto,
  UpdateCompetitorSourceAuthorizationDto,
  UpdateCompetitorSourceDto,
  VerifyResearchInsightDto,
} from '@postmill-ai/nestjs-libraries/dtos/competitors/competitors.dto';

export type SourceSyncCommand = {
  key: string;
  schedule?: SourceSyncSchedule;
};

const SOURCE_SYNC_UNKNOWN =
  'The source sync may have reached its provider. Reconcile the operation before retrying.';

const competitorAnalysisSchema = z.object({
  overallScore: z.number().min(0).max(100),
  relevanceScore: z.number().min(0).max(100),
  brandFitScore: z.number().min(0).max(100),
  engagementPotentialScore: z.number().min(0).max(100),
  summary: z.string(),
  keyTakeaways: z.array(z.string()).max(8),
  topics: z.array(z.string()).max(8),
  contentAngle: z.string(),
  hookIdea: z.string(),
  recommendedFormat: z.enum(['post', 'carousel', 'video', 'story']),
  reasoning: z.string(),
});

const generatedDraftSchema = z.object({
  hook: z.string(),
  body: z.string(),
  callToAction: z.string(),
  hashtags: z.array(z.string()).max(10),
  imagePrompt: z.string().optional(),
});

function sanitizeSourceResponse<T extends { encryptedCredentials?: string | null }>(
  source: T,
) {
  const { encryptedCredentials, ...safe } = source;
  return {
    ...safe,
    hasCredentials: Boolean(encryptedCredentials),
  };
}

@Injectable()
export class CompetitorsService {
  private readonly logger = new Logger(CompetitorsService.name);

  constructor(
    private _repo: CompetitorsRepository,
    private _adapterRegistry: CompetitorAdapterRegistry,
    private _encryption: EncryptionService,
    private _aiModelProvider: AIModelProvider,
    private _postsService: PostsService,
    private _integrationService: IntegrationService,
    private _notificationService: NotificationService,
    private _auditService: AuditService,
    @Optional() private _aiMediaService?: AiMediaService,
    @Optional() private _apiKeysService?: ApiKeysService,
  ) {}

  // --- Execution History & Scoped Clipper Keys ---

  listExecutionHistory(orgId: string, kind?: string, limit = 50) {
    return this._repo.listExecutionLogs(orgId, kind, limit);
  }

  getDueAutoSyncSources() {
    return this._repo.findDueAutoSyncSources();
  }

  async createClipperKey(
    userId: string,
    orgId: string,
    name: string,
    expiresAt?: string,
  ) {
    if (!this._apiKeysService) {
      throw new BadRequestException('API key service unavailable');
    }
    return this._apiKeysService.createKey(
      userId,
      orgId,
      name.trim(),
      expiresAt,
      'competitors:clip',
    );
  }

  // --- Capabilities ---

  getAdapterCapabilities() {
    return this._adapterRegistry.getCapabilities();
  }

  // --- Sources ---

  async listSources(orgId: string) {
    const sources = await this._repo.listSources(orgId);
    return sources.map((s) => sanitizeSourceResponse(s));
  }

  async createSource(orgId: string, dto: CreateCompetitorSourceDto, userId?: string) {
    const adapter = this._adapterRegistry.getAdapter(dto.adapterType);
    const hasToken = Boolean(dto.accessToken?.trim());
    const encryptedCredentials = hasToken
      ? this._encryption.encrypt(dto.accessToken!.trim())
      : null;

    const authStatus = hasToken
      ? 'CONNECTED'
      : adapter.capability.requiresCredentials
        ? 'REVOKED'
        : 'NONE';

    // Pull-based sources start PENDING until explicitly authorized by a manager (posts:manage)
    const authorizationStatus = adapter.capability.supportsAutomatedSync
      ? 'PENDING'
      : 'AUTHORIZED';

    const created = await this._repo.createSource(orgId, {
      name: dto.name.trim(),
      adapterType: dto.adapterType,
      platform:
        dto.platform ??
        (dto.adapterType === 'FACEBOOK_GRAPH_API' ||
        dto.adapterType === 'FACEBOOK_GQL_COLLECTOR' ||
        dto.adapterType === 'META_AD_LIBRARY'
          ? 'facebook'
          : 'web'),
      sourceUrl: dto.sourceUrl?.trim() || null,
      externalSourceId: dto.externalSourceId?.trim() || null,
      encryptedCredentials,
      authStatus,
      authorizationStatus,
      tokenExpiresAt: dto.tokenExpiresAt ? new Date(dto.tokenExpiresAt) : null,
      active: dto.active ?? true,
      autoSyncEnabled: adapter.capability.supportsAutomatedSync
        ? Boolean(dto.autoSyncEnabled)
        : false,
      syncIntervalMinutes: dto.syncIntervalMinutes ?? 360,
      metadata: (dto.metadata as any) ?? undefined,
    });

    await this._auditService.create({
      organizationId: orgId,
      userId,
      action: 'competitor.source.create',
      entity: 'competitor_source',
      entityId: created.id,
      entityName: created.name,
      details: JSON.stringify({
        adapterType: created.adapterType,
        platform: created.platform,
        hasCredentials: hasToken,
      }),
    });

    return sanitizeSourceResponse(created);
  }

  async updateSource(
    orgId: string,
    id: string,
    dto: UpdateCompetitorSourceDto,
    userId?: string,
  ) {
    const existing = await this._repo.findSourceById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Competitor source not found');
    }

    const adapter = this._adapterRegistry.getAdapter(
      existing.adapterType as CompetitorAdapterType,
    );
    const updateData: Record<string, any> = {};
    updateData.updatedAt = new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1));
    if (dto.name !== undefined) updateData.name = dto.name.trim();
    if (dto.platform !== undefined) updateData.platform = dto.platform;
    if (dto.sourceUrl !== undefined) updateData.sourceUrl = dto.sourceUrl?.trim() || null;
    if (dto.externalSourceId !== undefined) {
      updateData.externalSourceId = dto.externalSourceId?.trim() || null;
    }
    if (dto.active !== undefined) updateData.active = dto.active;
    if (dto.autoSyncEnabled !== undefined) {
      updateData.autoSyncEnabled = adapter.capability.supportsAutomatedSync
        ? dto.autoSyncEnabled
        : false;
    }
    if (dto.syncIntervalMinutes !== undefined) {
      updateData.syncIntervalMinutes = dto.syncIntervalMinutes;
    }
    if (dto.metadata !== undefined) updateData.metadata = dto.metadata;
    if (dto.tokenExpiresAt !== undefined) {
      updateData.tokenExpiresAt = dto.tokenExpiresAt ? new Date(dto.tokenExpiresAt) : null;
    }
    if (dto.accessToken !== undefined && dto.accessToken.trim().length > 0) {
      updateData.encryptedCredentials = this._encryption.encrypt(dto.accessToken.trim());
      updateData.authStatus = 'CONNECTED';
      updateData.lastSyncError = null;
    }
    // Authorization applies to the approved target and credential context, not
    // merely to the source row id. Editors cannot silently swap that context.
    if (dto.sourceUrl !== undefined || dto.externalSourceId !== undefined ||
        dto.metadata !== undefined || dto.accessToken !== undefined) {
      updateData.authorizationStatus = adapter.capability.supportsAutomatedSync ? 'PENDING' : 'AUTHORIZED';
      updateData.authorizedById = null;
      updateData.authorizedAt = null;
      updateData.autoSyncEnabled = false;
    }

    await this._repo.updateSource(orgId, id, updateData);
    const refreshed = await this._repo.findSourceById(orgId, id);

    await this._auditService.create({
      organizationId: orgId,
      userId,
      action: 'competitor.source.update',
      entity: 'competitor_source',
      entityId: id,
      entityName: refreshed?.name,
    });

    return sanitizeSourceResponse(refreshed!);
  }

  async revokeSourceCredentials(orgId: string, id: string, userId?: string) {
    const existing = await this._repo.findSourceById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Competitor source not found');
    }

    await this._repo.updateSource(orgId, id, {
      encryptedCredentials: null,
      authStatus: 'REVOKED',
      tokenExpiresAt: null,
      autoSyncEnabled: false,
      updatedAt: new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1)),
    });

    const adapter = this._adapterRegistry.getAdapter(
      existing.adapterType as CompetitorAdapterType,
    );
    let cleanupWarning: string | null = null;
    if (adapter.purgeOrgAuthState) {
      try {
        await adapter.purgeOrgAuthState(orgId);
      } catch {
        cleanupWarning = 'Credentials revoked; collector state cleanup failed and requires operator attention.';
        this.logger.warn('Collector state cleanup failed after credential revocation');
      }
    }

    await this._auditService.create({
      organizationId: orgId,
      userId,
      action: 'competitor.source.revoke_credentials',
      entity: 'competitor_source',
      entityId: id,
      entityName: existing.name,
    });

    const refreshed = await this._repo.findSourceById(orgId, id);
    return { ...sanitizeSourceResponse(refreshed!), cleanupWarning };
  }

  async setSourceAuthorization(
    orgId: string,
    id: string,
    dto: UpdateCompetitorSourceAuthorizationDto,
    userId?: string,
  ) {
    const existing = await this._repo.findSourceById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Competitor source not found');
    }

    const isAuthorized = dto.authorizationStatus === 'AUTHORIZED';
    await this._repo.updateSource(orgId, id, {
      authorizationStatus: dto.authorizationStatus,
      authorizationNote: dto.authorizationNote?.trim() || null,
      authorizedById: isAuthorized ? (userId ?? null) : null,
      authorizedAt: isAuthorized ? new Date() : null,
      ...(isAuthorized ? {} : { autoSyncEnabled: false }),
      updatedAt: new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1)),
    });

    await this._auditService.create({
      organizationId: orgId,
      userId,
      action: 'competitor.source.authorization',
      entity: 'competitor_source',
      entityId: id,
      entityName: existing.name,
      details: JSON.stringify({
        authorizationStatus: dto.authorizationStatus,
        hasNote: Boolean(dto.authorizationNote?.trim()),
      }),
    });

    const refreshed = await this._repo.findSourceById(orgId, id);
    return sanitizeSourceResponse(refreshed!);
  }

  async deleteSource(orgId: string, id: string) {
    const existing = await this._repo.findSourceById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Competitor source not found');
    }
    await this._repo.deleteSource(orgId, id);
    return { deleted: true, id };
  }

  async verifySource(orgId: string, sourceId: string) {
    const source = await this._repo.findSourceById(orgId, sourceId);
    if (!source) {
      throw new NotFoundException('Competitor source not found');
    }

    this.assertSourceAccess(source);
    const adapter = this._adapterRegistry.getAdapter(
      source.adapterType as CompetitorAdapterType,
    );

    let decryptedAccessToken: string | null = null;
    if (source.encryptedCredentials) {
      decryptedAccessToken = this._encryption.decrypt(source.encryptedCredentials);
    }

    if (adapter.verifyConnection) {
      const check = await adapter.verifyConnection({
        sourceId: source.id,
        organizationId: orgId,
        sourceUrl: source.sourceUrl,
        externalSourceId: source.externalSourceId,
        platform: source.platform as CompetitorPlatform,
        decryptedAccessToken,
        metadata: (source.metadata as Record<string, unknown> | null) ?? null,
      }).catch((error: unknown) => ({
        ok: false as const,
        authStatus: 'ERROR' as const,
        message: this.sourceFailureMessage(error),
      }));

      const updated = await this._repo.updateCurrentSource(orgId, source, {
        authStatus: check.authStatus,
        lastSyncError: check.ok ? null : check.message.slice(0, 1000),
      });
      if (updated.count !== 1) {
        throw new ConflictException('Source changed or access was revoked; verification result was discarded.');
      }

      return check;
    }

    return {
      ok: true,
      authStatus: source.authStatus,
      message: `Adapter ${source.adapterType} configured; external connectivity and account identity have not been verified.`,
      connectivityVerified: false,
    };
  }

  private sourceFailureMessage(error: unknown) {
    const reason = error instanceof Error ? error.message : '';
    if (reason === 'Public Facebook Page could not be resolved. Check its visibility or provide its numeric Page ID.') {
      return reason;
    }
    if (/spawn Python collector|collector script not found|FB_COLLECTOR_SECRET|Sidecar HTTP|fetch failed/i.test(reason)) {
      return 'The collector is unavailable. Ask an administrator to check the collector service and configuration.';
    }
    if (/metadata.searchTerms/.test(reason)) {
      return 'Enter a Meta Ad Library search keyword or Facebook Page ID.';
    }
    if (/timeout|timed out/i.test(reason)) {
      return 'The source did not respond in time. Try again later.';
    }
    return 'Could not access the source. Check its URL, visibility, and credentials.';
  }

  private assertSourceAccess(source: CompetitorSource) {
    if (!source.active || source.authorizationStatus !== 'AUTHORIZED') {
      throw new ForbiddenException('Source must be active and explicitly AUTHORIZED before external access.');
    }
    if (source.authStatus === 'REVOKED' || source.authStatus === 'EXPIRED') {
      throw new ForbiddenException('Source credentials are revoked or expired; reconnect before external access.');
    }
    if (source.encryptedCredentials && source.tokenExpiresAt && source.tokenExpiresAt.getTime() <= Date.now()) {
      throw new ForbiddenException('Source credentials have expired; reconnect before external access.');
    }
  }

  // --- Ingestion + Deduplication ---

  async ingestNormalizedItems(
    orgId: string,
    adapterType: CompetitorAdapterType,
    items: NormalizedCompetitorItem[],
    sourceId?: string | null,
  ) {
    let inserted = 0;
    let updated = 0;
    let duplicates = 0;
    let skipped = 0;
    const createdIds: string[] = [];

    for (const raw of items) {
      const content = (raw.content || '').trim();
      if (!content) {
        skipped++;
        continue;
      }

      const canonicalUrl = canonicalizeUrl(raw.canonicalUrl);
      const urlHash = computeUrlHash(canonicalUrl);
      const contentHash = computeContentHash(content, raw.title);

      const existing = await this._repo.findDuplicateItem(orgId, {
        sourceId: sourceId ?? null,
        externalId: raw.externalId ?? null,
        urlHash,
        contentHash,
      });

      if (existing) {
        // Refresh engagement metrics when a re-sync brings fresh counts
        const hasFreshMetrics =
          raw.metrics &&
          Object.values(raw.metrics).some((v) => typeof v === 'number');
        if (hasFreshMetrics) {
          await this._repo.updateItem(orgId, existing.id, {
            metrics: raw.metrics as any,
          });
          updated++;
        }
        duplicates++;
        continue;
      }

      const created = await this._repo.createItem(orgId, {
        sourceId: sourceId ?? null,
        adapterType,
        platform: raw.platform || 'facebook',
        externalId: raw.externalId ?? null,
        canonicalUrl,
        urlHash,
        contentHash,
        authorName: raw.authorName ?? null,
        authorUrl: raw.authorUrl ?? null,
        title: raw.title ?? content.slice(0, 120),
        content,
        mediaUrls: raw.mediaUrls ? (raw.mediaUrls as any) : undefined,
        publishedAt: raw.publishedAt ?? null,
        metrics: raw.metrics ? (raw.metrics as any) : undefined,
        language: raw.language ?? null,
        status: 'NEW',
        rawMetadata: raw.rawMetadata ? (raw.rawMetadata as any) : undefined,
      });

      inserted++;
      createdIds.push(created.id);
    }

    return {
      totalReceived: items.length,
      inserted,
      updated,
      duplicates,
      skipped,
      createdIds,
    };
  }

  async syncSource(orgId: string, sourceId: string, command?: SourceSyncCommand) {
    if (!command && isMarketingCore()) {
      throw new BadRequestException('A source sync requires a stable command key.');
    }

    const source = await this._repo.findSourceById(orgId, sourceId);
    if (!source) {
      throw new NotFoundException('Competitor source not found');
    }

    const adapter = this._adapterRegistry.getAdapter(
      source.adapterType as CompetitorAdapterType,
    );

    if (!adapter.capability.supportsAutomatedSync) {
      throw new BadRequestException(
        `Source adapter ${source.adapterType} does not support automated pull sync; use Manual Import or the Chrome Clipper instead.`,
      );
    }

    this.assertSourceAccess(source);

    let decryptedAccessToken: string | null = null;
    if (source.encryptedCredentials) {
      try {
        decryptedAccessToken = this._encryption.decrypt(source.encryptedCredentials);
      } catch {
        await this._repo.updateCurrentSource(orgId, source, {
          authStatus: 'ERROR',
          lastSyncError: 'Stored credentials could not be decrypted. Please re-enter token.',
        });
        throw new BadRequestException(
          'Stored credentials could not be decrypted. Please reconnect this source.',
        );
      }
    }

    const runId = 'source-sync-' + createHash('sha256')
      .update(JSON.stringify([orgId, source.id, command?.key ?? randomUUID()]))
      .digest('hex');
    const claim = await this._repo.claimSourceSync(orgId, source, runId, command?.schedule);
    if (claim.kind === 'stale') {
      throw new ConflictException('Source changed or access was revoked before dispatch.');
    }
    if (claim.kind === 'not_due') {
      return {
        sourceId,
        status: 'skipped',
        authStatus: source.authStatus,
        warning: 'The source sync schedule is paused or no longer due.',
        inserted: 0,
        duplicates: 0,
      };
    }
    if (claim.kind === 'replay' || claim.kind === 'held') {
      const { run } = claim;
      return {
        sourceId,
        status: run.status,
        authStatus: source.authStatus,
        warning: run.error ?? (run.status === 'partial' ? run.summary : null),
        runId: run.id,
        replayed: claim.kind === 'replay',
        totalReceived: run.itemsReceived,
        inserted: run.itemsInserted,
        updated: run.itemsUpdated,
        duplicates: run.duplicatesSkipped,
      };
    }

    try {
      const result = await adapter.fetchItems({
        sourceId: source.id,
        organizationId: orgId,
        sourceUrl: source.sourceUrl,
        externalSourceId: source.externalSourceId,
        platform: source.platform as CompetitorPlatform,
        decryptedAccessToken,
        metadata: (source.metadata as Record<string, unknown> | null) ?? null,
      });

      const warning = result.warning?.slice(0, 1000) ?? null;
      const syncStatus = warning && result.items.length === 0 ? 'partial' : 'success';
      const inputs = result.items.filter((raw) => Boolean(raw.content?.trim())).map<
        Omit<Prisma.CompetitorContentItemUncheckedCreateInput, 'organizationId'>
      >((raw) => {
        const content = raw.content.trim();
        const canonicalUrl = canonicalizeUrl(raw.canonicalUrl);
        return {
          sourceId: source.id, adapterType: source.adapterType, platform: raw.platform,
          externalId: raw.externalId ?? null, canonicalUrl, urlHash: computeUrlHash(canonicalUrl),
          contentHash: computeContentHash(content, raw.title), content,
          authorName: raw.authorName ?? null, authorUrl: raw.authorUrl ?? null,
          title: raw.title ?? content.slice(0, 120), mediaUrls: raw.mediaUrls,
          publishedAt: raw.publishedAt ?? null, language: raw.language ?? null,
          metrics: raw.metrics ? { ...raw.metrics } : undefined,
          rawMetadata: raw.rawMetadata ? z.json().parse(raw.rawMetadata) ?? undefined : undefined,
          status: 'NEW',
        };
      });
      const ingested = await this._repo.persistAcquiredItems(orgId, source, inputs, {
        lastSyncedAt: new Date(),
        lastSyncStatus: syncStatus,
        lastSyncError: warning,
        ...(result.authStatus ? { authStatus: result.authStatus } : {}),
      }, result.items.length, { runId, status: syncStatus, warning });

      return {
        sourceId: source.id,
        status: syncStatus,
        authStatus: result.authStatus ?? source.authStatus,
        warning,
        runId,
        ...ingested,
      };
    } catch (err: unknown) {
      // A source-management revision change discards a known response. All
      // other post-dispatch failures retain a hold on the source, including a
      // timeout, lost worker, or database failure before receipt commit.
      if (err instanceof ConflictException) {
        await this._repo.settleSourceSync(orgId, source.id, runId, 'skipped', err.message);
        throw err;
      }
      await this._repo.settleSourceSync(orgId, source.id, runId, 'unknown', SOURCE_SYNC_UNKNOWN)
        .catch(() => {
          // The committed running intent is itself a hold if PostgreSQL is unreachable.
        });
      return {
        sourceId,
        status: 'unknown',
        authStatus: source.authStatus,
        warning: SOURCE_SYNC_UNKNOWN,
        runId,
        inserted: 0,
        duplicates: 0,
      };
    }
  }

  async ingestManualItem(orgId: string, dto: ManualImportItemDto) {
    if (dto.sourceId) {
      const src = await this._repo.findSourceById(orgId, dto.sourceId);
      if (!src) throw new NotFoundException('Competitor source not found');
    }

    const item: NormalizedCompetitorItem = {
      externalId: dto.externalId ?? null,
      platform: dto.platform ?? 'facebook',
      canonicalUrl: dto.url ?? null,
      authorName: dto.authorName ?? null,
      authorUrl: dto.authorUrl ?? null,
      title: dto.title ?? null,
      content: dto.content,
      mediaUrls: dto.mediaUrls ?? [],
      publishedAt: dto.publishedAt ? new Date(dto.publishedAt) : null,
      metrics: dto.metrics ?? null,
      language: dto.language ?? null,
      rawMetadata: { ingestionMethod: 'manual_single' },
    };

    return this.ingestNormalizedItems(orgId, 'MANUAL_IMPORT', [item], dto.sourceId);
  }

  async ingestBulkManual(orgId: string, dto: BulkImportCompetitorItemsDto) {
    if (dto.sourceId) {
      const src = await this._repo.findSourceById(orgId, dto.sourceId);
      if (!src) throw new NotFoundException('Competitor source not found');
    }

    const defaultPlatform = dto.defaultPlatform ?? 'facebook';
    const normalized: NormalizedCompetitorItem[] = [];

    if (Array.isArray(dto.items)) {
      for (const row of dto.items) {
        normalized.push({
          externalId: row.externalId ?? null,
          platform: row.platform ?? defaultPlatform,
          canonicalUrl: row.url ?? null,
          authorName: row.authorName ?? null,
          authorUrl: row.authorUrl ?? null,
          title: row.title ?? null,
          content: row.content,
          mediaUrls: row.mediaUrls ?? [],
          publishedAt: row.publishedAt ? new Date(row.publishedAt) : null,
          metrics: row.metrics ?? null,
          language: row.language ?? null,
          rawMetadata: { ingestionMethod: 'manual_bulk_json' },
        });
      }
    }

    if (dto.csvText && dto.csvText.trim()) {
      const rows = parseStructuredCsv(dto.csvText);
      for (const row of rows) {
        const content = row.content || row.text || row.message || row.body || '';
        if (!content.trim()) continue;

        const mediaRaw = row.mediaurls || row.media || row.image || '';
        const mediaUrls = mediaRaw
          ? mediaRaw
              .split(/[|;]/)
              .map((u) => u.trim())
              .filter((u) => /^https?:\/\//i.test(u))
          : [];

        const toInt = (val?: string) => {
          if (!val) return undefined;
          const n = Number.parseInt(val.replace(/[^\d]/g, ''), 10);
          return Number.isFinite(n) ? n : undefined;
        };

        const publishedRaw = row.publishedat || row.published_at || row.date;
        const parsedDate = publishedRaw ? new Date(publishedRaw) : null;

        normalized.push({
          externalId: row.externalid || row.external_id || row.id || null,
          platform: ((row.platform as CompetitorPlatform) || defaultPlatform),
          canonicalUrl: row.url || row.permalink || row.link || null,
          authorName: row.authorname || row.author || row.page || null,
          authorUrl: row.authorurl || row.author_url || null,
          title: row.title || null,
          content,
          mediaUrls,
          publishedAt:
            parsedDate && !Number.isNaN(parsedDate.getTime())
              ? parsedDate
              : null,
          metrics: {
            likes: toInt(row.likes || row.reactions),
            comments: toInt(row.comments),
            shares: toInt(row.shares),
            views: toInt(row.views),
          },
          language: row.language || null,
          rawMetadata: { ingestionMethod: 'manual_bulk_csv' },
        });
      }
    }

    if (normalized.length === 0) {
      throw new BadRequestException(
        'Provide either non-empty items[] or csvText with a content column',
      );
    }

    return this.ingestNormalizedItems(orgId, 'MANUAL_IMPORT', normalized, dto.sourceId);
  }

  async ingestBrowserClip(orgId: string, dto: BrowserClipDto) {
    if (dto.sourceId) {
      const src = await this._repo.findSourceById(orgId, dto.sourceId);
      if (!src) throw new NotFoundException('Competitor source not found');
    }

    const detectedPlatform: CompetitorPlatform =
      dto.platform ??
      (/facebook\.com|fb\.watch/i.test(dto.url)
        ? 'facebook'
        : /instagram\.com/i.test(dto.url)
          ? 'instagram'
          : /youtube\.com|youtu\.be/i.test(dto.url)
            ? 'youtube'
            : /tiktok\.com/i.test(dto.url)
              ? 'tiktok'
              : 'web');

    const item: NormalizedCompetitorItem = {
      externalId: dto.externalId ?? null,
      platform: detectedPlatform,
      canonicalUrl: dto.url,
      authorName: dto.authorName ?? null,
      authorUrl: dto.authorUrl ?? null,
      title: dto.title ?? null,
      content: dto.content,
      mediaUrls: dto.mediaUrls ?? [],
      publishedAt: dto.publishedAt ? new Date(dto.publishedAt) : null,
      metrics: dto.metrics ?? null,
      language: dto.language ?? null,
      rawMetadata: {
        ingestionMethod: 'browser_extension_clip',
        clipperVersion: dto.clipperVersion ?? 'unknown',
      },
    };

    const ingested = await this.ingestNormalizedItems(
      orgId,
      'BROWSER_CLIP',
      [item],
      dto.sourceId,
    );

    const createdId = ingested.createdIds[0];
    let analyzedScore: number | null = null;
    let generatedPostId: string | null = null;

    if (createdId && dto.autoAnalyze) {
      try {
        const analyzed = await this.analyzeItem(orgId, createdId, {
          brandId: dto.brandId,
          language: dto.language || 'vi',
        });
        analyzedScore = analyzed?.aiOverallScore ?? null;
      } catch {
        // Non-fatal: clip is still saved in inbox
      }
    }

    if (
      createdId &&
      dto.autoGenerateDraft &&
      Array.isArray(dto.integrationIds) &&
      dto.integrationIds.length > 0
    ) {
      try {
        const gen = await this.generateDraftFromItem(orgId, createdId, {
          integrationIds: dto.integrationIds,
          brandId: dto.brandId,
          language: dto.language || 'vi',
        });
        generatedPostId = gen.generatedPostId;
      } catch {
        // Non-fatal: clip is still saved in inbox
      }
    }

    await this._repo
      .createExecutionLog(orgId, {
        kind: 'BROWSER_CLIP',
        entityId: createdId || dto.sourceId || null,
        entityName: dto.authorName || dto.title || dto.url,
        status: 'success',
        itemsReceived: 1,
        itemsInserted: ingested.inserted,
        itemsUpdated: ingested.updated,
        duplicatesSkipped: ingested.duplicates,
        draftsCreated: generatedPostId ? 1 : 0,
        summary: generatedPostId
          ? `Clipped & generated draft ${generatedPostId}`
          : ingested.inserted > 0
            ? 'Clipped to Competitor Inbox'
            : 'Duplicate clip detected',
        completedAt: new Date(),
      })
      .catch(() => {});

    return {
      ...ingested,
      analyzedScore,
      generatedPostId,
    };
  }

  // --- Discovery & Filtering ---

  listItems(orgId: string, query: QueryCompetitorItemsDto) {
    return this._repo.queryItems(orgId, query);
  }

  async getItemById(orgId: string, itemId: string) {
    const item = await this._repo.findItemById(orgId, itemId);
    if (!item) {
      throw new NotFoundException('Competitor content item not found');
    }
    return item;
  }

  async updateItemStatus(
    orgId: string,
    id: string,
    status: CompetitorItemStatus,
  ) {
    const item = await this._repo.findItemById(orgId, id);
    if (!item) {
      throw new NotFoundException('Competitor content item not found');
    }
    await this._repo.updateItemStatus(orgId, id, status);
    return { id, status };
  }

  // --- AI Analysis & Scoring (Canonical AIModelProvider, Zero Env Fallback) ---

  async analyzeItem(
    orgId: string,
    itemId: string,
    options: AnalyzeCompetitorItemDto = {},
    userId?: string,
  ) {
    const item = await this._repo.findItemById(orgId, itemId);
    if (!item) {
      throw new NotFoundException('Competitor content item not found');
    }

    const targetLanguage = options.language || item.language || 'vi';
    const prompt = [
      'Analyze the following competitor social media / content item for our brand marketing team.',
      'Score it objectively from 0 to 100 across overallScore, relevanceScore, brandFitScore, and engagementPotentialScore.',
      `Write summary, keyTakeaways, contentAngle, hookIdea, and reasoning in language: ${targetLanguage}.`,
      '',
      `Platform: ${item.platform}`,
      `Author/Source: ${item.authorName || item.source?.name || 'Unknown'}`,
      `Title: ${item.title || 'N/A'}`,
      `Metrics: ${JSON.stringify(item.metrics || {})}`,
      `URL: ${item.canonicalUrl || 'N/A'}`,
      'Content:',
      item.content.slice(0, 6000),
    ].join('\n');

    const analysis = await this._aiModelProvider.generateObject(
      'utility',
      prompt,
      competitorAnalysisSchema,
      {
        orgId,
        userId,
        brandId: options.brandId,
        platform: item.platform,
        system:
          'You are a senior social media strategist. Evaluate competitor content strictly for strategic inspiration and return valid JSON matching the schema.',
      },
    );

    const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

    await this._repo.updateItem(orgId, item.id, {
      status: item.status === 'GENERATED' ? 'GENERATED' : 'ANALYZED',
      aiOverallScore: clamp(analysis.overallScore),
      aiRelevanceScore: clamp(analysis.relevanceScore),
      aiBrandFitScore: clamp(analysis.brandFitScore),
      aiEngagementScore: clamp(analysis.engagementPotentialScore),
      aiSummary: analysis.summary,
      aiKeyTakeaways: analysis.keyTakeaways as any,
      aiTopics: analysis.topics as any,
      aiContentAngle: analysis.contentAngle,
      aiHookIdea: analysis.hookIdea,
      aiRecommendedFormat: analysis.recommendedFormat,
      aiReasoning: analysis.reasoning,
      aiAnalyzedAt: new Date(),
    });

    return this._repo.findItemById(orgId, item.id);
  }

  async analyzeBatch(
    orgId: string,
    itemIds: string[],
    options: AnalyzeCompetitorItemDto = {},
    userId?: string,
  ) {
    const results: Array<{ id: string; status: 'analyzed' | 'error'; score?: number; error?: string }> = [];
    for (const id of itemIds) {
      try {
        const updated = await this.analyzeItem(orgId, id, options, userId);
        results.push({
          id,
          status: 'analyzed',
          score: updated?.aiOverallScore ?? undefined,
        });
      } catch (err: any) {
        results.push({
          id,
          status: 'error',
          error: err?.message || 'AI analysis failed',
        });
      }
    }
    return { results };
  }

  // --- Competitor-to-Content Generation -> Native Postmill Draft ---

  async generateDraftFromItem(
    orgId: string,
    itemId: string,
    dto: GenerateDraftFromCompetitorDto,
    userId?: string,
  ) {
    const item = await this._repo.findItemById(orgId, itemId);
    if (!item) {
      throw new NotFoundException('Competitor content item not found');
    }

    if (item.generatedPostId && !dto.forceRegenerate) {
      throw new ConflictException(
        `A native draft (${item.generatedPostId}) was already generated from this competitor item. Pass forceRegenerate=true to create another variant.`,
      );
    }

    // Atomic DB claim prevents concurrent jobs/retries from creating duplicate drafts
    let claimed = false;
    if (!dto.forceRegenerate) {
      const claimCount = await this._repo.claimItemForGeneration(orgId, item.id);
      if (claimCount === 0) {
        throw new ConflictException(
          'Draft generation is already in progress or completed for this competitor item.',
        );
      }
      claimed = true;
    }

    try {
      const integrations = await this._integrationService.getIntegrationsByIds(
        orgId,
        dto.integrationIds,
      );
      const activeIntegrations = integrations.filter((i) => !i.disabled);
      if (activeIntegrations.length === 0) {
        throw new BadRequestException(
          'No active target channel integrations found for the supplied integrationIds',
        );
      }

      const targetLanguage = dto.language || 'vi';
      const primaryPlatform = activeIntegrations[0].providerIdentifier || 'facebook';

      const prompt = [
        'Create an original, brand-aligned social media post inspired by the competitor reference below.',
        'CRITICAL ORIGINALITY RULE: Never copy sentences verbatim or plagiarize the competitor. Reframe the insight with our brand voice, fresh examples, clear structure, and strong CTA.',
        `Target Language: ${targetLanguage}`,
        `Target Platform: ${primaryPlatform}`,
        `Format: ${dto.format || item.aiRecommendedFormat || 'post'}`,
        dto.tone ? `Requested Tone: ${dto.tone}` : '',
        dto.extraInstructions ? `Additional Instructions: ${dto.extraInstructions}` : '',
        '',
        '--- Competitor Reference ---',
        `Title: ${item.title || 'N/A'}`,
        `Summary: ${item.aiSummary || 'N/A'}`,
        `Recommended Angle: ${item.aiContentAngle || 'N/A'}`,
        `Hook Idea: ${item.aiHookIdea || 'N/A'}`,
        `Original Excerpt:\n${item.content.slice(0, 4000)}`,
      ]
        .filter(Boolean)
        .join('\n');

      const generated = await this._aiModelProvider.generateObject(
        'generator',
        prompt,
        generatedDraftSchema,
        {
          orgId,
          userId,
          brandId: dto.brandId,
          platform: primaryPlatform,
          system:
            'You are an expert social media copywriter. Produce high-converting, original social posts tailored to the brand profile and return valid JSON.',
        },
      );

      const hashtagsText = (generated.hashtags || [])
        .map((tag) => (tag.startsWith('#') ? tag : `#${tag.replace(/\s+/g, '')}`))
        .join(' ');

      const finalContent = [
        generated.hook.trim(),
        generated.body.trim(),
        generated.callToAction.trim(),
        hashtagsText,
      ]
        .filter(Boolean)
        .join('\n\n');

      let generatedImageUrl: string | null = null;
      if (dto.generateMedia && this._aiMediaService && generated.imagePrompt) {
        try {
          generatedImageUrl = await this._aiMediaService.generateImage(
            generated.imagePrompt,
            { orgId, userId },
          );
        } catch {
          this.logger.warn('Optional competitor AI media generation failed; upstream details withheld');
        }
      }

      const scheduleDate =
        dto.publishDate ||
        (await this._postsService.findFreeDateTime(orgId)) + 'Z';
      const preserveExistingMediaId = activeIntegrations.length === 1 && !generatedImageUrl ? dto.existingPostId : undefined;

      const createdPosts = await this._postsService.createPost(
        orgId,
        {
          type: 'draft',
          date: scheduleDate,
          order: makeId(10),
          shortLink: false,
          brandId: dto.brandId,
          campaignId: dto.campaignId,
          competitorItemId: item.id,
          tags: [],
          posts: activeIntegrations.map((integration, index) => ({
            type: 'draft',
            integration: { id: integration.id },
            group: makeId(10),
            settings: {
              __type: integration.providerIdentifier as any,
            } as any,
            value: [
              {
                id:
                  index === 0 && activeIntegrations.length === 1 && dto.existingPostId
                    ? dto.existingPostId
                    : makeId(10),
                delay: 0,
                content: finalContent,
                image: generatedImageUrl
                  ? [
                      {
                        id: makeId(10),
                        name: `competitor-ai-${makeId(6)}.png`,
                        path: generatedImageUrl,
                      } as any,
                    ]
                  : [],
              },
            ],
          })),
        },
        userId ? 'WEB' : 'AUTOPOST',
        userId,
        ...(preserveExistingMediaId ? [preserveExistingMediaId] : []),
      );

      const primaryPostId = createdPosts?.[0]?.postId ?? null;
      if (Array.isArray(createdPosts) && createdPosts.length > 0) {
        for (const created of createdPosts) {
          if (created?.postId) {
            await this._postsService.setDraftPending(orgId, created.postId).catch(() => {});
          }
        }
      }
      if (primaryPostId) {
        await this._repo.updateItem(orgId, item.id, {
          status: 'GENERATED',
          generatedPostId: primaryPostId,
        });
      } else if (claimed) {
        await this._repo.releaseGenerationClaim(orgId, item.id);
      }

      await this._auditService.create({
        organizationId: orgId,
        userId,
        action: 'competitor.draft.generate',
        entity: 'post',
        entityId: primaryPostId || item.id,
        details: JSON.stringify({
          competitorItemId: item.id,
          integrationIds: activeIntegrations.map((i) => i.id),
          generatedMedia: Boolean(generatedImageUrl),
        }),
      });

      return {
        competitorItemId: item.id,
        generatedPostId: primaryPostId,
        posts: createdPosts,
        content: finalContent,
        imageUrl: generatedImageUrl,
      };
    } catch (err) {
      if (claimed) {
        await this._repo.releaseGenerationClaim(orgId, item.id).catch(() => {});
      }
      throw err;
    }
  }

  // --- Recurring Automation Rules ---

  listAutomationRules(orgId: string) {
    return this._repo.listRules(orgId);
  }

  async getDueAutomationRules(minute: Date) {
    const activeRules = await this._repo.findAllActiveRules();
    return activeRules.filter((rule) => matchesAutomationSchedule(rule.scheduleCron, minute));
  }

  private validateAutomationSchedule(expression: string) {
    try {
      return normalizeAutomationSchedule(expression);
    } catch {
      throw new BadRequestException('Enter a valid five-field cron schedule in UTC.');
    }
  }

  createAutomationRule(orgId: string, dto: CreateAutomationRuleDto) {
    return this._repo.createRule(orgId, {
      name: dto.name.trim(),
      active: dto.active ?? !isMarketingCore(),
      brandId: dto.brandId ?? null,
      sourceIds: dto.sourceIds ? (dto.sourceIds as any) : undefined,
      integrationIds: dto.integrationIds as any,
      scheduleCron: this.validateAutomationSchedule(dto.scheduleCron ?? DEFAULT_AUTOMATION_SCHEDULE),
      minScoreThreshold: dto.minScoreThreshold ?? 70,
      maxDraftsPerRun: dto.maxDraftsPerRun ?? 2,
      dailyDraftCap: dto.dailyDraftCap ?? 5,
      maxItemAgeDays: dto.maxItemAgeDays ?? 14,
      generateMedia: dto.generateMedia ?? false,
      language: dto.language ?? 'vi',
      tone: dto.tone ?? null,
      extraInstructions: dto.extraInstructions ?? null,
    });
  }

  async updateAutomationRule(
    orgId: string,
    id: string,
    dto: UpdateAutomationRuleDto,
  ) {
    const existing = await this._repo.findRuleById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Automation rule not found');
    }

    await this._repo.updateRule(orgId, id, {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.active !== undefined ? { active: dto.active } : {}),
      ...(dto.brandId !== undefined ? { brandId: dto.brandId } : {}),
      ...(dto.sourceIds !== undefined ? { sourceIds: dto.sourceIds as any } : {}),
      ...(dto.integrationIds !== undefined
        ? { integrationIds: dto.integrationIds as any }
        : {}),
      ...(dto.scheduleCron != null ? { scheduleCron: this.validateAutomationSchedule(dto.scheduleCron) } : {}),
      ...(dto.minScoreThreshold !== undefined
        ? { minScoreThreshold: dto.minScoreThreshold }
        : {}),
      ...(dto.maxDraftsPerRun !== undefined
        ? { maxDraftsPerRun: dto.maxDraftsPerRun }
        : {}),
      ...(dto.dailyDraftCap !== undefined
        ? { dailyDraftCap: dto.dailyDraftCap }
        : {}),
      ...(dto.maxItemAgeDays !== undefined
        ? { maxItemAgeDays: dto.maxItemAgeDays }
        : {}),
      ...(dto.generateMedia !== undefined ? { generateMedia: dto.generateMedia } : {}),
      ...(dto.language !== undefined ? { language: dto.language } : {}),
      ...(dto.tone !== undefined ? { tone: dto.tone } : {}),
      ...(dto.extraInstructions !== undefined
        ? { extraInstructions: dto.extraInstructions }
        : {}),
    });

    return this._repo.findRuleById(orgId, id);
  }

  async deleteAutomationRule(orgId: string, id: string) {
    const existing = await this._repo.findRuleById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Automation rule not found');
    }
    await this._repo.deleteRule(orgId, id);
    return { deleted: true, id };
  }

  async runAutomationRule(orgId: string, ruleId: string, scheduledAt?: string | null) {
    const rule = await this._repo.findRuleById(orgId, ruleId);
    if (scheduledAt !== undefined &&
      (!rule?.active || (scheduledAt && !matchesAutomationSchedule(rule.scheduleCron, new Date(scheduledAt))))) {
      return { status: 'skipped', summary: 'Rule was removed, paused, or rescheduled.' };
    }
    if (!rule) {
      throw new NotFoundException('Automation rule not found');
    }

    const sourceIds = Array.isArray(rule.sourceIds)
      ? (rule.sourceIds as string[])
      : null;
    const integrationIds = Array.isArray(rule.integrationIds)
      ? (rule.integrationIds as string[])
      : [];

    if (integrationIds.length === 0) {
      throw new BadRequestException(
        'Automation rule must configure at least one target integrationId',
      );
    }

    const syncBeforeDrafting = !isMarketingCore();
    let syncedCount = 0;
    let newlyIngested = 0;
    let analyzedCount = 0;
    let draftsCreated = 0;
    const errors: string[] = [];

    if (syncBeforeDrafting) {
      const sources = await this._repo.findActiveSyncableSources(orgId, sourceIds);
      for (const src of sources) {
        try {
          const command = scheduledAt ? { key: JSON.stringify(['rule', rule.id, scheduledAt]) } : undefined;
          const res = await this.syncSource(orgId, src.id, command);
          if (res.status === 'success' || res.status === 'partial') {
            syncedCount++;
            newlyIngested += res.inserted ?? 0;
          } else {
            errors.push('Sync ' + src.name + ': ' + (res.warning || res.status));
          }
        } catch (err: any) {
          errors.push(`Sync ${src.name}: ${err?.message || 'failed'}`);
        }
      }
    }

    // Analyze previously collected items using the rule's source filter.
    const unscored = await this._repo.findUnscoredItems(
      orgId,
      sourceIds,
      Math.max(rule.maxDraftsPerRun * 3, 6),
    );
    for (const item of unscored) {
      try {
        await this.analyzeItem(orgId, item.id, {
          brandId: rule.brandId ?? undefined,
          language: rule.language,
        });
        analyzedCount++;
      } catch (err: any) {
        errors.push(`Analyze ${item.id}: ${err?.message || 'failed'}`);
        break; // Stop batch if AI provider is unconfigured / quota exceeded
      }
    }

    // Enforce business-level daily draft cap across retries & multiple sweeps
    const draftsToday = await this._repo.countRuleDraftsGeneratedToday(
      orgId,
      rule.id,
    );
    const remainingDailyAllowance = Math.max(
      0,
      (rule.dailyDraftCap ?? 5) - draftsToday,
    );
    const runDraftBudget = Math.min(rule.maxDraftsPerRun, remainingDailyAllowance);

    // Select top-scoring fresh candidates above threshold and generate native Postmill drafts.
    const candidates =
      runDraftBudget > 0
        ? await this._repo.findTopCandidatesForGeneration(
            orgId,
            rule.minScoreThreshold,
            sourceIds,
            runDraftBudget,
            rule.maxItemAgeDays ?? 14,
          )
        : [];

    const createdPostIds: string[] = [];
    for (const candidate of candidates) {
      try {
        const gen = await this.generateDraftFromItem(orgId, candidate.id, {
          integrationIds,
          brandId: rule.brandId ?? undefined,
          language: rule.language,
          tone: rule.tone ?? undefined,
          extraInstructions: rule.extraInstructions ?? undefined,
          generateMedia: rule.generateMedia,
        });
        if (gen.generatedPostId) {
          draftsCreated++;
          createdPostIds.push(gen.generatedPostId);
        }
      } catch (err: any) {
        if (err instanceof ConflictException) {
          continue; // Already claimed by concurrent run
        }
        errors.push(`Generate ${candidate.id}: ${err?.message || 'failed'}`);
        if (err instanceof BudgetExceeded) {
          break; // Respect org AI budget ceiling immediately
        }
      }
    }

    const capNote =
      remainingDailyAllowance === 0
        ? ` (daily cap ${rule.dailyDraftCap ?? 5} reached)`
        : '';

    const status =
      errors.length === 0
        ? draftsCreated > 0 || newlyIngested > 0 || analyzedCount > 0
          ? 'success'
          : 'skipped'
        : draftsCreated > 0
          ? 'partial'
          : 'error';

    const analysisSummary = syncBeforeDrafting
      ? `Synced ${syncedCount} sources (+${newlyIngested} items), analyzed ${analyzedCount}`
      : `Analyzed ${analyzedCount}`;
    const summary = `${analysisSummary}, generated ${draftsCreated} draft(s)${capNote}${errors.length ? ` (${errors.length} error(s): ${errors[0]})` : ''}`;

    await this._repo.updateRule(orgId, rule.id, {
      lastRunAt: new Date(),
      lastRunStatus: status,
      lastRunSummary: summary.slice(0, 1000),
      lastRunDraftCount: draftsCreated,
    });

    await this._repo
      .createExecutionLog(orgId, {
        kind: 'AUTOMATION_RULE',
        entityId: rule.id,
        entityName: rule.name,
        status,
        itemsInserted: newlyIngested,
        draftsCreated,
        summary: summary.slice(0, 1000),
        error: errors.length ? errors.join('; ').slice(0, 1000) : null,
        completedAt: new Date(),
      })
      .catch(() => {});

    if (draftsCreated > 0) {
      await this._notificationService
        .notify({
          orgId,
          category: 'agent',
          title: `Automation "${rule.name}" created ${draftsCreated} draft(s)`,
          message: `${summary}. Review and approve drafts in the Approval Queue before publishing.`,
          link: '/approvals',
        })
        .catch(() => {});
    }

    return {
      ruleId: rule.id,
      status,
      syncedCount,
      newlyIngested,
      analyzedCount,
      draftsCreated,
      createdPostIds,
      errors,
      summary,
    };
  }

  // --- Research Insights (evidence-backed observations, AI proposals & human-verified conclusions) ---

  listInsights(orgId: string, kind?: ResearchInsightKind) {
    return this._repo.listInsights(orgId, kind);
  }

  async createInsight(
    orgId: string,
    dto: CreateResearchInsightDto,
    userId?: string,
  ) {
    const uniqueIds = Array.from(
      new Set((dto.evidenceItemIds || []).map((id) => id.trim()).filter(Boolean)),
    );
    if (uniqueIds.length === 0) {
      throw new BadRequestException(
        'At least one verified research evidence item is required to record an insight.',
      );
    }

    const foundItems = await this._repo.findItemsByIds(orgId, uniqueIds);
    if (foundItems.length !== uniqueIds.length) {
      throw new BadRequestException(
        'One or more referenced research evidence items were not found in this organization.',
      );
    }

    const byId = new Map(foundItems.map((item) => [item.id, item]));
    const evidenceSnapshot = uniqueIds.map((id) => {
      const item = byId.get(id)!;
      return {
        itemId: item.id,
        title: item.title || null,
        authorName: item.authorName || null,
        canonicalUrl: item.canonicalUrl || null,
        contentHash: item.contentHash,
        platform: item.platform,
        aiOverallScore: item.aiOverallScore ?? null,
      };
    });

    const kind = dto.kind === 'AI_PROPOSAL' ? 'AI_PROPOSAL' : 'OBSERVATION';

    return this._repo.createInsight(orgId, {
      brandId: dto.brandId || null,
      title: dto.title.trim(),
      summary: dto.summary.trim(),
      kind,
      evidenceItemIds: uniqueIds as unknown as Prisma.InputJsonValue,
      evidenceSnapshot: evidenceSnapshot as unknown as Prisma.InputJsonValue,
      createdById: userId || null,
      aiExecutionId: kind === 'AI_PROPOSAL' ? dto.aiExecutionId || null : null,
    });
  }

  async verifyInsight(
    orgId: string,
    id: string,
    dto: VerifyResearchInsightDto,
    userId: string,
  ) {
    const existing = await this._repo.findInsightById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Research insight not found');
    }
    await this._repo.verifyInsight(orgId, id, userId, dto.verificationNote);
    return this._repo.findInsightById(orgId, id);
  }

  async deleteInsight(orgId: string, id: string) {
    const existing = await this._repo.findInsightById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Research insight not found');
    }
    await this._repo.deleteInsight(orgId, id);
    return { deleted: true };
  }
}
