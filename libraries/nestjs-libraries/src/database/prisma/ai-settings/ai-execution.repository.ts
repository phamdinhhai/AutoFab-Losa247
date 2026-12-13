
import { ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AIExecution, AIExecutionOperation, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma.service';

const PRE_DISPATCH_LEASE_MS = 30_000;
const EXECUTION_LEASE_MS = 180_000;
const EXPIRING_HOLD = ['RESERVED', 'DISPATCHING', 'UNKNOWN'] as const;
const PROVIDER = 'openrouter';

export const MANAGED_IMAGE_PENDING = 'AI_IMAGE_OUTPUT_PENDING_STORAGE';
export const MANAGED_IMAGE_RECONCILIATION = 'AI_IMAGE_OUTPUT_NEEDS_RECONCILIATION';
export const MANAGED_IMAGE_UNAVAILABLE = 'AI_IMAGE_OUTPUT_UNAVAILABLE';

export function awaitingManagedImage(outcomeCode: string | null) {
  return outcomeCode === MANAGED_IMAGE_PENDING || outcomeCode === MANAGED_IMAGE_RECONCILIATION;
}

interface LockedOrganization {
  aiBudgetDailyCap: number | null;
  aiBudgetMonthlyCap: number | null;
  now: Date;
}

interface ExecutionIdentity {
  organizationId: string;
  id: string;
  fenceToken: string;
}

export interface AIExecutionConfigSnapshot {
  providerConfigId: string;
  providerConfigAt: Date;
  providerVersion: string;
  modelConfigId: string | null;
  modelConfigAt: Date | null;
  requestedModel: string;
}

export interface ReserveAIExecution extends AIExecutionConfigSnapshot {
  organizationId: string;
  actorId: string;
  commandId: string;
  requestHash: string;
  operation: AIExecutionOperation;
  task: string;
  promptVersion: string;
  quoteUsd: string | number | Prisma.Decimal;
}

export interface AIExecutionReceipt {
  requestId: string;
  model: string;
  costUsd: string | number | Prisma.Decimal;
  inputTokens?: number;
  outputTokens?: number;
  result?: Prisma.InputJsonValue;
  outcomeCode?: string;
}

function money(value: string | number | Prisma.Decimal): Prisma.Decimal {
  const amount = new Prisma.Decimal(value);
  if (!amount.isFinite() || amount.isNegative() || amount.gt(1_000_000)) {
    throw new ConflictException({ code: 'AI_COST_INVALID' });
  }
  return amount;
}

function budgetExceeded() {
  return new HttpException({ code: 'AI_BUDGET_EXCEEDED' }, HttpStatus.PAYMENT_REQUIRED);
}

@Injectable()
export class AIExecutionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getProviderAndModels(organizationId: string) {
    const [provider, models] = await Promise.all([
      this.prisma.aIOrgProviderConfig.findFirst({
        where: { organizationId, identifier: PROVIDER, enabled: true, isActive: true, credentials: { not: null } },
        orderBy: { id: 'asc' },
      }),
      this.prisma.orgDefaultModel.findMany({
        where: { organizationId, OR: [
          { domain: 'ai', category: 'high-reasoning' },
          { domain: 'media', category: 'text-to-image' },
        ] },
      }),
    ]);
    return { provider, models };
  }

  saveStudioModels(
    organizationId: string, actorId: string, config: AIExecutionConfigSnapshot, textModel: string, imageModel: string,
  ) {
    return this.withOrgLock(organizationId, async (tx) => {
      if (!await this.lockCurrentConfig(tx, organizationId, config)) {
        throw new ConflictException({ code: 'AI_CONFIGURATION_CHANGED' });
      }
      for (const entry of [
        { domain: 'ai', category: 'high-reasoning', model: textModel },
        { domain: 'media', category: 'text-to-image', model: imageModel },
      ]) {
        const current = await tx.orgDefaultModel.findUnique({
          where: { organizationId_domain_category: { organizationId, domain: entry.domain, category: entry.category } },
        });
        if (current?.model === entry.model && current.providerId === PROVIDER && current.version === config.providerVersion) continue;
        await tx.orgDefaultModel.upsert({
          where: { organizationId_domain_category: { organizationId, domain: entry.domain, category: entry.category } },
          create: { organizationId, providerId: PROVIDER, version: config.providerVersion, ...entry },
          update: { model: entry.model, providerId: PROVIDER, version: config.providerVersion },
        });
        await tx.auditLog.create({
          data: {
            organizationId, userId: actorId, action: 'studio.ai_model_updated', entity: 'ai_model',
            entityName: entry.category, details: JSON.stringify({ model: entry.model, provider: PROVIDER, before: current?.model ?? null }),
          },
        });
      }
    });
  }
  findById(organizationId: string, id: string) {
    return this.prisma.aIExecution.findUnique({
      where: { id, organizationId },
    });
  }

  listRecent(organizationId: string, limit = 25, actorId?: string) {
    const capped = Math.max(1, Math.min(50, limit));
    return this.prisma.aIExecution.findMany({
      where: { organizationId, ...(actorId ? { actorId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: capped,
    });
  }

  async getBudgetSummary(organizationId: string) {
    const [org, pendingReconciliations] = await Promise.all([
      this.prisma.organization.findUnique({
        where: { id: organizationId },
        select: { aiBudgetDailyCap: true, aiBudgetMonthlyCap: true, aiBudgetAlertThresholdPct: true },
      }),
      this.prisma.aIExecution.count({
        where: {
          organizationId,
          OR: [
            { status: 'UNKNOWN' },
            { outcomeCode: { in: [MANAGED_IMAGE_PENDING, MANAGED_IMAGE_RECONCILIATION] } },
          ],
        },
      }),
    ]);
    return {
      dailyCapUsd: org?.aiBudgetDailyCap ?? null,
      monthlyCapUsd: org?.aiBudgetMonthlyCap ?? null,
      alertThresholdPct: org?.aiBudgetAlertThresholdPct ?? null,
      budgetConfigured: org?.aiBudgetDailyCap != null || org?.aiBudgetMonthlyCap != null,
      pendingReconciliations,
    };
  }

  async findReplay(organizationId: string, actorId: string, commandId: string, requestHash: string) {
    const previous = await this.prisma.aIExecution.findUnique({
      where: { organizationId_commandId: { organizationId, commandId } },
    });
    if (previous) this.assertReplay(previous, actorId, requestHash);
    return previous;
  }

  reserve(input: ReserveAIExecution) {
    const quoteUsd = money(input.quoteUsd).toDecimalPlaces(12, Prisma.Decimal.ROUND_UP);
    return this.withOrgLock(input.organizationId, async (tx, organization) => {
      const previous = await tx.aIExecution.findUnique({
        where: { organizationId_commandId: { organizationId: input.organizationId, commandId: input.commandId } },
      });
      if (previous) {
        this.assertReplay(previous, input.actorId, input.requestHash);
        return { execution: previous, created: false };
      }
      const providerCaps = await this.lockCurrentConfig(tx, input.organizationId, input);
      if (!providerCaps) throw new ConflictException({ code: 'AI_CONFIGURATION_CHANGED' });
      await this.assertBudget(tx, input.organizationId, organization, providerCaps, quoteUsd);
      const execution = await tx.aIExecution.create({
        data: {
          ...input, quoteUsd, provider: PROVIDER, fenceToken: randomUUID(),
          expiresAt: new Date(organization.now.getTime() + PRE_DISPATCH_LEASE_MS),
          createdAt: organization.now,
        },
      });
      return { execution, created: true };
    });
  }

  claim(identity: ExecutionIdentity) {
    return this.withOrgLock(identity.organizationId, async (tx, organization) => {
      const current = await this.getFenced(tx, identity);
      if (current.status !== 'RESERVED') return { claimed: false, execution: current };
      const providerCaps = await this.lockCurrentConfig(tx, identity.organizationId, current);
      if (!providerCaps) {
        const execution = await this.update(tx, current, {
          status: 'NOT_EXECUTED', outcomeCode: 'AI_CONFIGURATION_CHANGED', settledAt: organization.now,
        });
        return { claimed: false, execution };
      }
      try {
        // The reserved quote is already included, alongside competing holds.
        await this.assertBudget(tx, identity.organizationId, organization, providerCaps, money(0));
      } catch (error) {
        if (!(error instanceof HttpException) || error.getStatus() !== HttpStatus.PAYMENT_REQUIRED) throw error;
        const execution = await this.update(tx, current, {
          status: 'NOT_EXECUTED', outcomeCode: 'AI_BUDGET_EXCEEDED', settledAt: organization.now,
        });
        return { claimed: false, execution };
      }
      const execution = await this.update(tx, current, {
        status: 'DISPATCHING', dispatchedAt: organization.now,
        expiresAt: new Date(organization.now.getTime() + EXECUTION_LEASE_MS),
      });
      return { claimed: true, execution };
    });
  }

  markUnknown(identity: ExecutionIdentity, outcomeCode: string, providerRequestId?: string) {
    return this.withOrgLock(identity.organizationId, async (tx) => {
      const current = await this.getFenced(tx, identity);
      if (!['DISPATCHING', 'UNKNOWN'].includes(current.status)) return current;
      if (current.providerRequestId && providerRequestId && current.providerRequestId !== providerRequestId) {
        throw new ConflictException({ code: 'AI_PROVIDER_RECEIPT_CONFLICT' });
      }
      if (providerRequestId) await this.assertProviderReceiptUnused(tx, current, providerRequestId);
      return this.update(tx, current, { status: 'UNKNOWN', outcomeCode, providerRequestId });
    });
  }

  releaseUndispatched(identity: ExecutionIdentity, outcomeCode: string) {
    return this.withOrgLock(identity.organizationId, async (tx, organization) => {
      const current = await this.getFenced(tx, identity);
      if (current.status !== 'RESERVED') return current;
      return this.update(tx, current, { status: 'NOT_EXECUTED', outcomeCode, settledAt: organization.now });
    });
  }

  settle(identity: ExecutionIdentity, receipt: AIExecutionReceipt) {
    const costUsd = money(receipt.costUsd);
    if (costUsd.decimalPlaces() > 12 || !receipt.requestId || !receipt.model) {
      throw new ConflictException({ code: 'AI_PROVIDER_RECEIPT_INVALID' });
    }
    return this.withOrgLock(identity.organizationId, async (tx, organization) => {
      const current = await this.getFenced(tx, identity);
      if (current.status === 'SETTLED') {
        if (current.providerRequestId !== receipt.requestId || current.actualModel !== receipt.model ||
          !current.costUsd?.equals(costUsd) || current.inputTokens !== (receipt.inputTokens ?? null) ||
          current.outputTokens !== (receipt.outputTokens ?? null)) {
          throw new ConflictException({ code: 'AI_PROVIDER_RECEIPT_CONFLICT' });
        }
        return current;
      }
      if (!['DISPATCHING', 'UNKNOWN'].includes(current.status) ||
        (current.providerRequestId && current.providerRequestId !== receipt.requestId)) {
        throw new ConflictException({ code: 'AI_PROVIDER_RECEIPT_CONFLICT' });
      }
      await this.assertProviderReceiptUnused(tx, current, receipt.requestId);
      const actor = await tx.user.findUnique({ where: { id: current.actorId }, select: { id: true } });
      await tx.aISpendLog.create({
        data: {
          organizationId: current.organizationId, userId: actor?.id, provider: current.provider,
          model: receipt.model, scope: 'generator', costUsd: costUsd.toNumber(),
          inputTokens: receipt.inputTokens ?? 0, outputTokens: receipt.outputTokens ?? 0,
          createdAt: organization.now,
        },
      });
      return this.update(tx, current, {
        status: 'SETTLED', providerRequestId: receipt.requestId, actualModel: receipt.model, costUsd,
        inputTokens: receipt.inputTokens, outputTokens: receipt.outputTokens, result: receipt.result,
        outcomeCode: costUsd.gt(current.quoteUsd) ? 'AI_QUOTE_EXCEEDED' : receipt.outcomeCode ?? null,
        settledAt: organization.now,
      });
    });
  }

  async refresh(organizationId: string, id: string) {
    return this.withOrgLock(organizationId, async (tx) =>
      tx.aIExecution.findUnique({ where: { id, organizationId } }));
  }

  recordManagedImageFailure(identity: ExecutionIdentity,
    outcomeCode: typeof MANAGED_IMAGE_RECONCILIATION | typeof MANAGED_IMAGE_UNAVAILABLE) {
    return this.withOrgLock(identity.organizationId, async (tx) => {
      const current = await this.getFenced(tx, identity);
      if (!this.hasPendingManagedImage(current)) return current;
      return this.update(tx, current, { outcomeCode });
    });
  }

  finalizeManagedImage(identity: ExecutionIdentity, fileId: string) {
    return this.withOrgLock(identity.organizationId, async (tx) => {
      const current = await this.getFenced(tx, identity);
      if (!this.hasPendingManagedImage(current)) return current;
      const upload = await tx.multipartUpload.findFirst({
        where: {
          organizationId: current.organizationId, actorId: current.actorId, uploadId: 'ai-image-' + current.id,
          provider: 'GOOGLE_DRIVE', state: 'completed', resultFileId: fileId,
        },
      });
      const file = upload && await tx.file.findFirst({
        where: { id: fileId, organizationId: current.organizationId, deletedAt: null, storageConfigId: upload.storageConfigId },
        select: { name: true, fileSize: true, metadata: true },
      });
      const metadata = file?.metadata as { origin?: unknown; executionId?: unknown; checksum?: unknown } | null;
      if (!file || !upload?.storageConfigId || !upload.resultVersion || !upload.expectedMime?.startsWith('image/') ||
          !upload.fileHash || file.fileSize !== upload.totalSize || metadata?.origin !== 'ai-generated' ||
          metadata.executionId !== current.id || metadata.checksum !== upload.fileHash) {
        throw new ConflictException({ code: 'AI_IMAGE_STORAGE_RECEIPT_INVALID' });
      }
      return this.update(tx, current, {
        outcomeCode: null,
        result: { fileId, path: '/files/drive-uploads/originals/' + fileId, name: file.name,
          mime: upload.expectedMime, checksum: upload.fileHash, size: file.fileSize },
      });
    });
  }

  private hasPendingManagedImage(execution: AIExecution) {
    return execution.operation === 'IMAGE' && execution.status === 'SETTLED' && awaitingManagedImage(execution.outcomeCode);
  }

  private withOrgLock<T>(
    organizationId: string, run: (tx: Prisma.TransactionClient, organization: LockedOrganization) => Promise<T>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const [organization] = await tx.$queryRaw<LockedOrganization[]>`
        SELECT "aiBudgetDailyCap", "aiBudgetMonthlyCap", clock_timestamp() AS "now"
        FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE
      `;
      if (!organization) throw new NotFoundException({ code: 'AI_ORGANIZATION_NOT_FOUND' });
      const expired = { organizationId, expiresAt: { lte: organization.now } };
      await tx.aIExecution.updateMany({
        where: { ...expired, status: 'RESERVED' },
        data: { status: 'NOT_EXECUTED', outcomeCode: 'AI_RESERVATION_EXPIRED', settledAt: organization.now },
      });
      await tx.aIExecution.updateMany({
        where: { ...expired, status: 'DISPATCHING' },
        data: { status: 'UNKNOWN', outcomeCode: 'AI_DISPATCH_OUTCOME_UNKNOWN' },
      });
      return run(tx, organization);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async lockCurrentConfig(
    tx: Prisma.TransactionClient, organizationId: string, snapshot: AIExecutionConfigSnapshot,
  ) {
    const [config] = await tx.$queryRaw<Array<{ budgetDailyCap: number | null; budgetMonthlyCap: number | null }>>`
      SELECT "budgetDailyCap", "budgetMonthlyCap"
      FROM "AIOrgProviderConfig"
      WHERE "id" = ${snapshot.providerConfigId} AND "organizationId" = ${organizationId}
        AND "identifier" = ${PROVIDER} AND "version" = ${snapshot.providerVersion}
        AND "updatedAt" = ${snapshot.providerConfigAt} AND "enabled" = true AND "isActive" = true
        AND "credentials" IS NOT NULL
      FOR SHARE
    `;
    if (!config) return null;
    if (snapshot.modelConfigId) {
      const [model] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "OrgDefaultModel"
        WHERE "id" = ${snapshot.modelConfigId} AND "organizationId" = ${organizationId}
          AND "providerId" = ${PROVIDER} AND "version" = ${snapshot.providerVersion}
          AND "model" = ${snapshot.requestedModel} AND "updatedAt" = ${snapshot.modelConfigAt}
        FOR SHARE
      `;
      if (!model) return null;
    }
    return config;
  }

  private async assertBudget(
    tx: Prisma.TransactionClient, organizationId: string, organization: LockedOrganization,
    providerCaps: { budgetDailyCap: number | null; budgetMonthlyCap: number | null },
    quote: Prisma.Decimal,
  ) {
    const { aiBudgetDailyCap, aiBudgetMonthlyCap, now } = organization;
    if (aiBudgetDailyCap === null && aiBudgetMonthlyCap === null) {
      throw new HttpException({ code: 'AI_BUDGET_REQUIRED' }, HttpStatus.PAYMENT_REQUIRED);
    }

    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const ZERO = money(0);

    const [cost] = await tx.$queryRaw<Array<{
      day: Prisma.Decimal | null;
      month: Prisma.Decimal | null;
      providerDay: Prisma.Decimal | null;
      providerMonth: Prisma.Decimal | null;
    }>>`
      SELECT
        SUM("costUsd"::numeric) FILTER (WHERE "createdAt" >= ${day}) AS "day",
        SUM("costUsd"::numeric) AS "month",
        SUM("costUsd"::numeric) FILTER (WHERE "provider" = ${PROVIDER} AND "createdAt" >= ${day}) AS "providerDay",
        SUM("costUsd"::numeric) FILTER (WHERE "provider" = ${PROVIDER}) AS "providerMonth"
      FROM "AISpendLog" WHERE "organizationId" = ${organizationId} AND "createdAt" >= ${month}
    `;
    const holds = await tx.aIExecution.groupBy({
      by: ['provider'],
      where: { organizationId, status: { in: [...EXPIRING_HOLD] } },
      _sum: { quoteUsd: true },
    });
    const held = holds.reduce((sum, row) => sum.add(row._sum.quoteUsd ?? ZERO), ZERO);
    const providerHeld = holds.find(({ provider }) => provider === PROVIDER)?._sum.quoteUsd ?? ZERO;

    const checks = [
      { cap: aiBudgetDailyCap, spent: cost.day, held },
      { cap: aiBudgetMonthlyCap, spent: cost.month, held },
      { cap: providerCaps.budgetDailyCap, spent: cost.providerDay, held: providerHeld },
      { cap: providerCaps.budgetMonthlyCap, spent: cost.providerMonth, held: providerHeld },
    ];
    for (const window of checks) {
      if (window.cap === null) continue;
      const limit = money(window.cap);
      if (limit.isZero() || window.held.plus(window.spent ?? ZERO).plus(quote).gt(limit)) throw budgetExceeded();
    }
  }

  private assertReplay(row: AIExecution, actorId: string, requestHash: string) {
    if (row.actorId !== actorId || row.requestHash !== requestHash) {
      throw new ConflictException({ code: 'AI_COMMAND_CONFLICT' });
    }
  }

  private async getFenced(tx: Prisma.TransactionClient, { id, organizationId, fenceToken }: ExecutionIdentity) {
    const current = await tx.aIExecution.findUnique({ where: { id, organizationId } });
    if (!current) throw new NotFoundException({ code: 'AI_EXECUTION_NOT_FOUND' });
    if (current.fenceToken !== fenceToken) throw new ConflictException({ code: 'AI_EXECUTION_FENCE_CONFLICT' });
    return current;
  }

  private async assertProviderReceiptUnused(tx: Prisma.TransactionClient, execution: AIExecution, providerRequestId: string) {
    const previous = await tx.aIExecution.findUnique({
      where: { organizationId_provider_providerRequestId: {
        organizationId: execution.organizationId, provider: execution.provider, providerRequestId,
      } },
      select: { id: true },
    });
    if (previous && previous.id !== execution.id) throw new ConflictException({ code: 'AI_PROVIDER_RECEIPT_CONFLICT' });
  }

  private update(tx: Prisma.TransactionClient, execution: AIExecution, data: Prisma.AIExecutionUncheckedUpdateInput) {
    return tx.aIExecution.update({ where: { id: execution.id, organizationId: execution.organizationId }, data });
  }
}
