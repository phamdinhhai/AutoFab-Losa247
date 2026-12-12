import { randomUUID } from 'node:crypto';
import { inject, vi } from 'vitest';
import { CompetitorAdapterRegistry } from '@postmill-ai/nestjs-libraries/competitors/competitor-adapter.registry';
import { getTestPrisma } from '@postmill-ai/nestjs-libraries/testing/test-db';
import { PrismaRepository, type PrismaService, PrismaTransaction } from '../prisma.service';
import { CompetitorsRepository } from './competitors.repository';
import { CompetitorsService } from './competitors.service';

function buildRepository(prisma: PrismaService) {
  return new CompetitorsRepository(
    new PrismaRepository(prisma),
    new PrismaRepository(prisma),
    new PrismaRepository(prisma),
    new PrismaRepository(prisma),
    new PrismaTransaction(prisma),
  );
}

describe('Competitor source sync receipts (PostgreSQL)', () => {
  it('serializes concurrent and replayed commands and commits research with its terminal receipt', async () => {
    const prisma = getTestPrisma(inject('dbUrl'));
    const repository = buildRepository(prisma as PrismaService);
    const organizationId = randomUUID();
    const otherOrgId = randomUUID();
    try {
      await prisma.organization.createMany({ data: [
        { id: organizationId, name: 'Source sync fixture' },
        { id: otherOrgId, name: 'Other source sync fixture' },
      ] });
      const source = await prisma.competitorSource.create({
        data: {
          organizationId,
          name: 'Synthetic feed',
          adapterType: 'RSS_FEED',
          authorizationStatus: 'AUTHORIZED',
          sourceUrl: 'https://example.invalid/feed',
          platform: 'web',
        },
      });
      const command = 'source-sync-' + randomUUID();
      const concurrent = await Promise.all([
        repository.claimSourceSync(organizationId, source, command),
        repository.claimSourceSync(organizationId, source, command),
      ]);
      expect(concurrent.map((claim) => claim.kind).sort()).toEqual(['claimed', 'replay']);
      expect(await prisma.competitorExecutionLog.count({ where: { organizationId } })).toBe(1);
      await expect(repository.claimSourceSync(organizationId, source, randomUUID()))
        .resolves.toMatchObject({ kind: 'held', run: { id: command, status: 'running' } });
      await expect(repository.claimSourceSync(otherOrgId, source, randomUUID()))
        .resolves.toMatchObject({ kind: 'stale' });

      await prisma.competitorExecutionLog.update({
        where: { id: command },
        data: { startedAt: new Date(Date.now() - 16 * 60_000) },
      });
      await expect(repository.claimSourceSync(organizationId, source, command))
        .resolves.toMatchObject({ kind: 'replay', run: { id: command, status: 'unknown' } });

      const material = {
        sourceId: source.id,
        adapterType: 'RSS_FEED',
        platform: 'web',
        externalId: 'fixture-1',
        content: 'The provider fixture returned this item.',
        contentHash: 'fixture-content-sha',
      };
      await expect(repository.persistAcquiredItems(
        organizationId, source, [material], { lastSyncStatus: 'success' }, 1,
        { runId: command, status: 'success', warning: null },
      )).resolves.toMatchObject({ inserted: 1 });
      await expect(repository.claimSourceSync(organizationId, source, command))
        .resolves.toMatchObject({ kind: 'replay', run: { status: 'success', itemsInserted: 1 } });
      expect(await prisma.competitorContentItem.count({ where: { organizationId, sourceId: source.id } })).toBe(1);
    } finally {
      await prisma.organization.deleteMany({ where: { id: { in: [organizationId, otherOrgId] } } });
      await prisma.$disconnect();
    }
  });

  it('holds an unfinished job after a restart and discards its response after revocation', async () => {
    const prisma = getTestPrisma(inject('dbUrl'));
    const repository = buildRepository(prisma as PrismaService);
    const organizationId = randomUUID();
    try {
      await prisma.organization.create({ data: { id: organizationId, name: 'Source recovery fixture' } });
      const source = await prisma.competitorSource.create({
        data: {
          organizationId,
          name: 'Synthetic scheduled feed',
          adapterType: 'RSS_FEED',
          authorizationStatus: 'AUTHORIZED',
          autoSyncEnabled: true,
        },
      });
      const command = 'source-sync-' + randomUUID();
      const schedule = { occurrence: new Date(), sourceRevision: source.updatedAt };
      await expect(repository.claimSourceSync(organizationId, source, command, schedule))
        .resolves.toEqual({ kind: 'claimed' });
      await prisma.competitorExecutionLog.update({
        where: { id: command },
        data: { startedAt: new Date(Date.now() - 16 * 60_000) },
      });

      const restarted = buildRepository(prisma as PrismaService);
      await expect(restarted.claimSourceSync(organizationId, source, randomUUID()))
        .resolves.toMatchObject({ kind: 'held', run: { id: command, status: 'unknown', completedAt: null } });

      await restarted.updateSource(organizationId, source.id, {
        authorizationStatus: 'SUSPENDED',
        autoSyncEnabled: false,
      });
      await expect(restarted.persistAcquiredItems(
        organizationId, source, [], { lastSyncStatus: 'success' }, 0,
        { runId: command, status: 'success', warning: null },
      )).rejects.toThrow('Source changed or access was revoked');
      await expect(restarted.claimSourceSync(organizationId, source, randomUUID(), schedule))
        .resolves.toMatchObject({ kind: 'stale' });
      await expect(prisma.competitorExecutionLog.findUnique({ where: { id: command } }))
        .resolves.toMatchObject({ status: 'unknown' });
    } finally {
      await prisma.organization.deleteMany({ where: { id: organizationId } });
      await prisma.$disconnect();
    }
  });

  it('uses one provider invocation for a replay and rejects its response after authorization is suspended', async () => {
    const prisma = getTestPrisma(inject('dbUrl'));
    const repository = buildRepository(prisma as PrismaService);
    const organizationId = randomUUID();
    const registry = new CompetitorAdapterRegistry();
    let dispatched!: () => void;
    const dispatchStarted = new Promise<void>((resolve) => { dispatched = resolve; });
    let complete!: () => void;
    const dispatchResponse = new Promise<void>((resolve) => { complete = resolve; });
    const fetchItems = vi.fn(async () => {
      dispatched();
      await dispatchResponse;
      return { items: [{ platform: 'web' as const, content: 'Synthetic provider response' }] };
    });
    registry.register({ capability: registry.getAdapter('RSS_FEED').capability, fetchItems });
    const service = new CompetitorsService(
      repository, registry, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    );

    try {
      await prisma.organization.create({ data: { id: organizationId, name: 'Source in-flight fixture' } });
      const source = await prisma.competitorSource.create({
        data: {
          organizationId,
          name: 'Authorized mock feed',
          adapterType: 'RSS_FEED',
          platform: 'web',
          sourceUrl: 'https://example.invalid/feed',
          authorizationStatus: 'AUTHORIZED',
        },
      });
      const command = { key: 'manual:replay-fixture' };
      const first = service.syncSource(organizationId, source.id, command);
      const rejected = expect(first).rejects.toThrow('Source changed or access was revoked');
      await dispatchStarted;
      await expect(service.syncSource(organizationId, source.id, command))
        .resolves.toMatchObject({ status: 'running', replayed: true });

      await repository.updateSource(organizationId, source.id, { authorizationStatus: 'SUSPENDED' });
      complete();
      await rejected;
      expect(fetchItems).toHaveBeenCalledOnce();
      expect(await prisma.competitorContentItem.count({ where: { organizationId } })).toBe(0);
      await expect(prisma.competitorExecutionLog.findFirst({ where: { organizationId } }))
        .resolves.toMatchObject({ status: 'skipped', itemsInserted: 0 });
    } finally {
      complete();
      await prisma.organization.deleteMany({ where: { id: organizationId } });
      await prisma.$disconnect();
    }
  });
});
