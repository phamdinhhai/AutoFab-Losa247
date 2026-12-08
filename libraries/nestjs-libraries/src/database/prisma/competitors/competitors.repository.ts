import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@postmill-ai/nestjs-libraries/database/prisma/prisma.service';
import type {
  CompetitorItemStatus,
  QueryCompetitorItemsDto,
} from '@postmill-ai/nestjs-libraries/dtos/competitors/competitors.dto';

@Injectable()
export class CompetitorsRepository {
  constructor(
    private _source: PrismaRepository<'competitorSource'>,
    private _item: PrismaRepository<'competitorContentItem'>,
    private _rule: PrismaRepository<'contentAutomationRule'>,
    private _log: PrismaRepository<'competitorExecutionLog'>,
  ) {}

  // --- Sources ---

  listSources(orgId: string) {
    return this._source.model.competitorSource.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { items: true } },
      },
    });
  }

  findSourceById(orgId: string, id: string) {
    return this._source.model.competitorSource.findFirst({
      where: { id, organizationId: orgId },
    });
  }

  findActiveSyncableSources(orgId: string, sourceIds?: string[] | null) {
    return this._source.model.competitorSource.findMany({
      where: {
        organizationId: orgId,
        active: true,
        adapterType: {
          in: [
            'FACEBOOK_GQL_COLLECTOR',
            'FACEBOOK_GRAPH_API',
            'META_AD_LIBRARY',
            'RSS_FEED',
            'WEBSITE_URL',
            'FACEBOOK_GQL_BRIDGE',
          ],
        },
        authStatus: { notIn: ['EXPIRED', 'REVOKED'] },
        authorizationStatus: 'AUTHORIZED',
        ...(sourceIds && sourceIds.length > 0 ? { id: { in: sourceIds } } : {}),
      },
    });
  }

  async findDueAutoSyncSources() {
    const candidates = await this._source.model.competitorSource.findMany({
      where: {
        active: true,
        autoSyncEnabled: true,
        adapterType: {
          in: [
            'FACEBOOK_GQL_COLLECTOR',
            'FACEBOOK_GRAPH_API',
            'META_AD_LIBRARY',
            'RSS_FEED',
            'WEBSITE_URL',
            'FACEBOOK_GQL_BRIDGE',
          ],
        },
        authStatus: { notIn: ['EXPIRED', 'REVOKED'] },
        authorizationStatus: 'AUTHORIZED',
      },
      select: {
        id: true,
        organizationId: true,
        name: true,
        syncIntervalMinutes: true,
        lastSyncedAt: true,
      },
    });

    const now = Date.now();
    return candidates.filter((src) => {
      if (!src.lastSyncedAt) return true;
      const intervalMs = Math.max(src.syncIntervalMinutes || 360, 15) * 60_000;
      return now - src.lastSyncedAt.getTime() >= intervalMs;
    });
  }

  createSource(
    orgId: string,
    data: Omit<Prisma.CompetitorSourceUncheckedCreateInput, 'organizationId'>,
  ) {
    return this._source.model.competitorSource.create({
      data: { ...data, organizationId: orgId },
    });
  }

  updateSource(
    orgId: string,
    id: string,
    data: Prisma.CompetitorSourceUncheckedUpdateInput,
  ) {
    return this._source.model.competitorSource.updateMany({
      where: { id, organizationId: orgId },
      data,
    });
  }

  deleteSource(orgId: string, id: string) {
    return this._source.model.competitorSource.deleteMany({
      where: { id, organizationId: orgId },
    });
  }

  // --- Content Items & Deduplication ---

  async findDuplicateItem(
    orgId: string,
    params: {
      sourceId?: string | null;
      externalId?: string | null;
      urlHash?: string | null;
      contentHash: string;
    },
  ) {
    const orConditions: Prisma.CompetitorContentItemWhereInput[] = [
      { contentHash: params.contentHash },
    ];

    if (params.urlHash) {
      orConditions.push({ urlHash: params.urlHash });
    }
    if (params.sourceId && params.externalId) {
      orConditions.push({
        sourceId: params.sourceId,
        externalId: params.externalId,
      });
    }

    return this._item.model.competitorContentItem.findFirst({
      where: {
        organizationId: orgId,
        OR: orConditions,
      },
      select: { id: true, status: true, generatedPostId: true },
    });
  }

  createItem(
    orgId: string,
    data: Omit<
      Prisma.CompetitorContentItemUncheckedCreateInput,
      'organizationId'
    >,
  ) {
    return this._item.model.competitorContentItem.create({
      data: { ...data, organizationId: orgId },
    });
  }

  findItemById(orgId: string, id: string) {
    return this._item.model.competitorContentItem.findFirst({
      where: { id, organizationId: orgId },
      include: {
        source: {
          select: { id: true, name: true, adapterType: true, platform: true },
        },
      },
    });
  }

  async queryItems(orgId: string, query: QueryCompetitorItemsDto) {
    const where: Prisma.CompetitorContentItemWhereInput = {
      organizationId: orgId,
      ...(query.sourceId ? { sourceId: query.sourceId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.platform ? { platform: query.platform } : {}),
      ...(query.minScore !== undefined
        ? { aiOverallScore: { gte: query.minScore } }
        : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { content: { contains: query.search, mode: 'insensitive' } },
              { authorName: { contains: query.search, mode: 'insensitive' } },
              { aiSummary: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.CompetitorContentItemOrderByWithRelationInput[] =
      query.sortBy === 'score'
        ? [{ aiOverallScore: 'desc' }, { createdAt: 'desc' }]
        : query.sortBy === 'published'
          ? [{ publishedAt: 'desc' }, { createdAt: 'desc' }]
          : [{ createdAt: 'desc' }];

    const take = Math.min(Math.max(query.limit ?? 30, 1), 100);
    const skip = Math.max(query.offset ?? 0, 0);

    const [items, total] = await Promise.all([
      this._item.model.competitorContentItem.findMany({
        where,
        orderBy,
        take,
        skip,
        include: {
          source: {
            select: {
              id: true,
              name: true,
              adapterType: true,
              platform: true,
            },
          },
        },
      }),
      this._item.model.competitorContentItem.count({ where }),
    ]);

    return { items, total, limit: take, offset: skip };
  }

  updateItem(
    orgId: string,
    id: string,
    data: Prisma.CompetitorContentItemUncheckedUpdateInput,
  ) {
    return this._item.model.competitorContentItem.updateMany({
      where: { id, organizationId: orgId },
      data,
    });
  }

  findUnscoredItems(orgId: string, sourceIds?: string[] | null, limit = 10) {
    return this._item.model.competitorContentItem.findMany({
      where: {
        organizationId: orgId,
        status: 'NEW',
        aiAnalyzedAt: null,
        ...(sourceIds && sourceIds.length > 0
          ? { sourceId: { in: sourceIds } }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  findTopCandidatesForGeneration(
    orgId: string,
    minScore: number,
    sourceIds?: string[] | null,
    limit = 5,
    maxItemAgeDays = 14,
  ) {
    const cutoff = new Date(Date.now() - Math.max(maxItemAgeDays, 1) * 86_400_000);
    return this._item.model.competitorContentItem.findMany({
      where: {
        organizationId: orgId,
        status: { in: ['ANALYZED', 'SELECTED'] },
        generatedPostId: null,
        aiOverallScore: { gte: minScore },
        OR: [
          { publishedAt: { gte: cutoff } },
          { publishedAt: null, createdAt: { gte: cutoff } },
        ],
        ...(sourceIds && sourceIds.length > 0
          ? { sourceId: { in: sourceIds } }
          : {}),
      },
      orderBy: [{ aiOverallScore: 'desc' }, { createdAt: 'desc' }],
      take: limit,
    });
  }

  /**
   * Atomic DB-level claim to prevent concurrent Inngest runs or retries from
   * generating duplicate drafts for the same CompetitorContentItem.
   * Returns 1 when claimed, 0 when already claimed/generated.
   */
  async claimItemForGeneration(orgId: string, itemId: string): Promise<number> {
    const res = await this._item.model.competitorContentItem.updateMany({
      where: {
        id: itemId,
        organizationId: orgId,
        generatedPostId: null,
        status: { in: ['NEW', 'ANALYZED', 'SELECTED'] },
      },
      data: {
        generatedPostId: 'CLAIMING',
      },
    });
    return res.count;
  }

  async releaseGenerationClaim(orgId: string, itemId: string) {
    return this._item.model.competitorContentItem.updateMany({
      where: {
        id: itemId,
        organizationId: orgId,
        generatedPostId: 'CLAIMING',
      },
      data: {
        generatedPostId: null,
      },
    });
  }

  // --- Execution Logs & Daily Cap Accounting ---

  createExecutionLog(
    orgId: string,
    data: Omit<Prisma.CompetitorExecutionLogUncheckedCreateInput, 'organizationId'>,
  ) {
    return this._log.model.competitorExecutionLog.create({
      data: { ...data, organizationId: orgId },
    });
  }

  listExecutionLogs(orgId: string, kind?: string, limit = 50) {
    return this._log.model.competitorExecutionLog.findMany({
      where: {
        organizationId: orgId,
        ...(kind ? { kind } : {}),
      },
      orderBy: { startedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
    });
  }

  async countRuleDraftsGeneratedToday(orgId: string, ruleId: string): Promise<number> {
    const startOfUtcDay = new Date();
    startOfUtcDay.setUTCHours(0, 0, 0, 0);
    const agg = await this._log.model.competitorExecutionLog.aggregate({
      where: {
        organizationId: orgId,
        kind: 'AUTOMATION_RULE',
        entityId: ruleId,
        startedAt: { gte: startOfUtcDay },
      },
      _sum: { draftsCreated: true },
    });
    return agg._sum.draftsCreated ?? 0;
  }

  updateItemStatus(orgId: string, id: string, status: CompetitorItemStatus) {
    return this._item.model.competitorContentItem.updateMany({
      where: { id, organizationId: orgId },
      data: { status },
    });
  }

  // --- Automation Rules ---

  listRules(orgId: string) {
    return this._rule.model.contentAutomationRule.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
    });
  }

  findRuleById(orgId: string, id: string) {
    return this._rule.model.contentAutomationRule.findFirst({
      where: { id, organizationId: orgId },
    });
  }

  findAllActiveRules() {
    return this._rule.model.contentAutomationRule.findMany({
      where: { active: true },
      select: { id: true, organizationId: true, name: true },
    });
  }

  createRule(
    orgId: string,
    data: Omit<
      Prisma.ContentAutomationRuleUncheckedCreateInput,
      'organizationId'
    >,
  ) {
    return this._rule.model.contentAutomationRule.create({
      data: { ...data, organizationId: orgId },
    });
  }

  updateRule(
    orgId: string,
    id: string,
    data: Prisma.ContentAutomationRuleUncheckedUpdateInput,
  ) {
    return this._rule.model.contentAutomationRule.updateMany({
      where: { id, organizationId: orgId },
      data,
    });
  }

  deleteRule(orgId: string, id: string) {
    return this._rule.model.contentAutomationRule.deleteMany({
      where: { id, organizationId: orgId },
    });
  }
}
