import { ConflictException, Injectable, Optional } from '@nestjs/common';
import { CompetitorExecutionLog, CompetitorSource, Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@postmill-ai/nestjs-libraries/database/prisma/prisma.service';
import type {
  CompetitorItemStatus,
  QueryCompetitorItemsDto,
} from '@postmill-ai/nestjs-libraries/dtos/competitors/competitors.dto';

const SOURCE_SYNC_KIND = 'SOURCE_SYNC';
const SOURCE_SYNC_STALE_MS = 15 * 60_000;
const SOURCE_SYNC_UNRESOLVED = ['running', 'unknown'];
const SOURCE_SYNC_LOST =
  'The previous source sync has no confirmed result. Reconcile it before retrying.';

export type SourceSyncSchedule = { occurrence: Date; sourceRevision: Date };
type SourceSyncClaim =
  | { kind: 'claimed' }
  | { kind: 'stale' | 'not_due' }
  | { kind: 'replay' | 'held'; run: CompetitorExecutionLog };

export type AcquiredSourceSnapshot = Pick<CompetitorSource, 'id' | 'updatedAt' | 'encryptedCredentials'>;

@Injectable()
export class CompetitorsRepository {
  constructor(
    private _source: PrismaRepository<'competitorSource'>,
    private _item: PrismaRepository<'competitorContentItem'>,
    private _rule: PrismaRepository<'contentAutomationRule'>,
    private _log: PrismaRepository<'competitorExecutionLog'>,
    private _transaction: PrismaTransaction,
    @Optional() private _insight?: PrismaRepository<'researchInsight'>,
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
    await this._log.model.competitorExecutionLog.updateMany({
      where: {
        kind: SOURCE_SYNC_KIND,
        id: { startsWith: 'source-sync-' },
        status: 'running',
        startedAt: { lte: new Date(Date.now() - SOURCE_SYNC_STALE_MS) },
      },
      data: { status: 'unknown', error: SOURCE_SYNC_LOST },
    });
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
        updatedAt: true,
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
    return this._transaction.model.$transaction(async (tx) => {
      // Serialize management changes and make the existing revision timestamp
      // strictly monotonic, including rapid revoke/re-authorize in one clock tick.
      await this.lockSourceRow(tx, orgId, id);
      const current = await tx.competitorSource.findFirst({ where: { id, organizationId: orgId }, select: { updatedAt: true } });
      if (!current) return { count: 0 };
      return tx.competitorSource.updateMany({
        where: { id, organizationId: orgId },
        data: { ...data, updatedAt: new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1)) },
      });
    });
  }


  private lockSourceRow(tx: Prisma.TransactionClient, orgId: string, sourceId: string) {
    return tx.$queryRaw`
      SELECT "id" FROM "CompetitorSource"
      WHERE "id" = ${sourceId} AND "organizationId" = ${orgId}
      FOR UPDATE
    `;
  }

  /**
   * Persist dispatch intent under the source row lock. A second command
   * cannot overtake an unresolved operation after an executor restart.
   */
  claimSourceSync(
    orgId: string,
    source: AcquiredSourceSnapshot,
    runId: string,
    schedule?: SourceSyncSchedule,
  ): Promise<SourceSyncClaim> {
    return this._transaction.model.$transaction<SourceSyncClaim>(async (tx) => {
      await this.lockSourceRow(tx, orgId, source.id);
      const scope = { organizationId: orgId, kind: SOURCE_SYNC_KIND, entityId: source.id };
      const previous = await tx.competitorExecutionLog.findFirst({ where: { ...scope, id: runId } });
      if (previous) {
        return { kind: 'replay', run: await this.markStaleSyncUnknown(tx, previous) };
      }

      const current = await tx.competitorSource.findFirst({ where: this.currentSourceWhere(orgId, source) });
      if (!current || (schedule && current.updatedAt.getTime() !== schedule.sourceRevision.getTime())) {
        return { kind: 'stale' };
      }

      if (schedule) {
        const intervalMs = Math.max(current.syncIntervalMinutes || 360, 15) * 60_000;
        if (!current.autoSyncEnabled ||
            (current.lastSyncedAt && schedule.occurrence.getTime() - current.lastSyncedAt.getTime() < intervalMs)) {
          return { kind: 'not_due' };
        }
      }

      const unresolved = await tx.competitorExecutionLog.findFirst({
        where: { ...scope, status: { in: SOURCE_SYNC_UNRESOLVED } },
        orderBy: { startedAt: 'asc' },
      });
      if (unresolved) {
        return { kind: 'held', run: await this.markStaleSyncUnknown(tx, unresolved) };
      }

      await tx.competitorExecutionLog.create({
        data: {
          ...scope,
          id: runId,
          entityName: current.name,
          status: 'running',
        },
      });
      return { kind: 'claimed' };
    });
  }

  private async markStaleSyncUnknown(tx: Prisma.TransactionClient, run: CompetitorExecutionLog) {
    if (run.status !== 'running' || Date.now() - run.startedAt.getTime() < SOURCE_SYNC_STALE_MS) {
      return run;
    }
    const error = SOURCE_SYNC_LOST;
    const updated = await tx.competitorExecutionLog.updateMany({
      where: { id: run.id, organizationId: run.organizationId, status: 'running' },
      data: { status: 'unknown', error },
    });
    return updated.count === 1
      ? { ...run, status: 'unknown', error }
      : await tx.competitorExecutionLog.findFirstOrThrow({
        where: { id: run.id, organizationId: run.organizationId },
      });
  }

  settleSourceSync(
    orgId: string,
    sourceId: string,
    runId: string,
    status: 'unknown' | 'skipped',
    reason: string,
  ) {
    return this._log.model.competitorExecutionLog.updateMany({
      where: {
        id: runId,
        organizationId: orgId,
        kind: SOURCE_SYNC_KIND,
        entityId: sourceId,
        status: { in: SOURCE_SYNC_UNRESOLVED },
      },
      data: {
        status,
        error: reason,
        ...(status === 'skipped' ? { completedAt: new Date() } : {}),
      },
    });
  }

  /** Commit acquired data only while the exact authorized source revision remains current.
   * The conditional write locks the source row until all item writes commit. A revoke
   * that commits first rejects this operation; a revoke waiting on this transaction
   * takes effect after these already-committed results. No external I/O runs in here.
   */
  persistAcquiredItems(
    orgId: string,
    source: AcquiredSourceSnapshot,
    inputs: Array<Omit<Prisma.CompetitorContentItemUncheckedCreateInput, 'organizationId'>>,
    sourceResult: Prisma.CompetitorSourceUncheckedUpdateInput,
    totalReceived: number,
    receipt: { runId: string; status: 'success' | 'partial'; warning: string | null },
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const claimed = await tx.competitorSource.updateMany({
        where: this.currentSourceWhere(orgId, source),
        data: { updatedAt: new Date(Math.max(Date.now(), source.updatedAt.getTime() + 1)) },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Source changed or access was revoked; acquired results were discarded.');
      }
      let inserted = 0;
      let updated = 0;
      let duplicates = 0;
      const createdIds: string[] = [];
      for (const input of inputs) {
        const existing = await tx.competitorContentItem.findFirst({
          where: {
            organizationId: orgId,
            OR: [
              { contentHash: input.contentHash },
              ...(input.urlHash ? [{ urlHash: input.urlHash }] : []),
              ...(input.sourceId && input.externalId
                ? [{ sourceId: input.sourceId, externalId: input.externalId }] : []),
            ],
          },
          select: { id: true },
        });
        if (existing) {
          if (input.metrics && typeof input.metrics === 'object' &&
              Object.values(input.metrics).some((value) => typeof value === 'number')) {
            await tx.competitorContentItem.updateMany({
              where: { id: existing.id, organizationId: orgId },
              data: { metrics: input.metrics },
            });
            updated++;
          }
          duplicates++;
        } else {
          const created = await tx.competitorContentItem.create({ data: { ...input, organizationId: orgId } });
          inserted++;
          createdIds.push(created.id);
        }
      }
      await tx.competitorSource.updateMany({
        where: { id: source.id, organizationId: orgId },
        data: { ...sourceResult, updatedAt: new Date(Math.max(Date.now(), source.updatedAt.getTime() + 2)) },
      });
      const completed = await tx.competitorExecutionLog.updateMany({
        where: {
          id: receipt.runId,
          organizationId: orgId,
          kind: SOURCE_SYNC_KIND,
          entityId: source.id,
          status: { in: SOURCE_SYNC_UNRESOLVED },
        },
        data: {
          status: receipt.status,
          itemsReceived: totalReceived,
          itemsInserted: inserted,
          itemsUpdated: updated,
          duplicatesSkipped: duplicates,
          summary: receipt.warning ?? `Synced +${inserted} new, ${updated} metrics refreshed, ${duplicates} duplicates`,
          completedAt: new Date(),
          error: null,
        },
      });
      if (completed.count !== 1) {
        throw new ConflictException('The source sync receipt is no longer open.');
      }
      return { totalReceived, inserted, updated, duplicates, skipped: totalReceived - inputs.length, createdIds };
    });
  }

  private currentSourceWhere(orgId: string, source: AcquiredSourceSnapshot): Prisma.CompetitorSourceWhereInput {
    return {
      id: source.id,
      organizationId: orgId,
      updatedAt: source.updatedAt,
      encryptedCredentials: source.encryptedCredentials,
      active: true,
      authorizationStatus: 'AUTHORIZED',
      authStatus: { notIn: ['EXPIRED', 'REVOKED'] },
      OR: [{ tokenExpiresAt: null }, { tokenExpiresAt: { gt: new Date() } }],
    };
  }

  updateCurrentSource(orgId: string, source: AcquiredSourceSnapshot, data: Prisma.CompetitorSourceUncheckedUpdateInput) {
    return this._source.model.competitorSource.updateMany({
      where: this.currentSourceWhere(orgId, source),
      data: { ...data, updatedAt: new Date(Math.max(Date.now(), source.updatedAt.getTime() + 1)) },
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
      ...(query.adsOnly === 'true' ? {
        AND: [{
          OR: [
            { adapterType: 'META_AD_LIBRARY' },
            { canonicalUrl: { contains: '/ads/library' } },
          ],
        }],
      } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.platform ? { platform: query.platform } : {}),
      ...(query.minScore !== undefined
        ? { aiOverallScore: { gte: query.minScore } }
        : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? (/^\d{4}-\d{2}-\d{2}$/.test(query.to)
                ? { lte: new Date(`${query.to}T23:59:59.999Z`) }
                : { lte: new Date(query.to) }) : {}),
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
        ? [{ aiOverallScore: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]
        : query.sortBy === 'published'
          ? [{ publishedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]
          : [{ createdAt: 'desc' }, { id: 'desc' }];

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
      select: { id: true, organizationId: true, scheduleCron: true },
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

  // --- Research Insights ---

  findItemsByIds(orgId: string, ids: string[]) {
    return this._item.model.competitorContentItem.findMany({
      where: {
        organizationId: orgId,
        id: { in: ids },
      },
      select: {
        id: true,
        title: true,
        authorName: true,
        canonicalUrl: true,
        contentHash: true,
        platform: true,
        aiOverallScore: true,
      },
    });
  }

  listInsights(orgId: string, kind?: string) {
    const model = (this._insight ?? this._source).model.researchInsight;
    return model.findMany({
      where: {
        organizationId: orgId,
        ...(kind ? { kind } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  findInsightById(orgId: string, id: string) {
    const model = (this._insight ?? this._source).model.researchInsight;
    return model.findFirst({
      where: { id, organizationId: orgId },
    });
  }

  createInsight(
    orgId: string,
    data: Omit<Prisma.ResearchInsightUncheckedCreateInput, 'organizationId'>,
  ) {
    const model = (this._insight ?? this._source).model.researchInsight;
    return model.create({
      data: { ...data, organizationId: orgId },
    });
  }

  verifyInsight(
    orgId: string,
    id: string,
    verifiedById: string,
    verificationNote?: string,
  ) {
    const model = (this._insight ?? this._source).model.researchInsight;
    return model.updateMany({
      where: { id, organizationId: orgId },
      data: {
        kind: 'HUMAN_VERIFIED',
        verifiedById,
        verifiedAt: new Date(),
        verificationNote: verificationNote?.trim() || null,
      },
    });
  }

  deleteInsight(orgId: string, id: string) {
    const model = (this._insight ?? this._source).model.researchInsight;
    return model.deleteMany({
      where: { id, organizationId: orgId },
    });
  }
}
