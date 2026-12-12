import { describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { CompetitorsRepository, type AcquiredSourceSnapshot } from './competitors.repository';

const snapshot = {
  id: 'source-a', updatedAt: new Date('2026-12-01T00:00:00Z'), encryptedCredentials: 'v2:old-context',
} satisfies AcquiredSourceSnapshot;

const receipt = { runId: 'source-sync-fixture', status: 'success', warning: null } as const;

function harness() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'source-a' }]),
    competitorSource: { updateMany: vi.fn().mockResolvedValue({ count: 1 }), findFirst: vi.fn().mockResolvedValue({ updatedAt: new Date('2099-01-01T00:00:00Z') }) },
    competitorExecutionLog: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    competitorContentItem: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'item-a' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const transaction = { model: { $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)) } };
  const repository = new CompetitorsRepository({} as never, {} as never, {} as never, {} as never, transaction as never);
  const input = { sourceId: 'source-a', adapterType: 'WEBSITE_URL', platform: 'web', content: 'synthetic', contentHash: 'hash-a' };
  return { tx, repository, transaction, input };
}

describe('Atomic acquired-result source fence', () => {
  it('serializes management changes and strictly advances revision even if wall-clock time is behind', async () => {
    const h = harness();
    await h.repository.updateSource('org-a', 'source-a', { authorizationStatus: 'SUSPENDED', updatedAt: new Date(0) });
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(h.tx.competitorSource.updateMany).toHaveBeenCalledWith({
      where: { id: 'source-a', organizationId: 'org-a' },
      data: { authorizationStatus: 'SUSPENDED', updatedAt: new Date('2099-01-01T00:00:00.001Z') },
    });
  });
  it('rejects a stale/revoked revision before any item reads or persistence', async () => {
    const h = harness();
    h.tx.competitorSource.updateMany.mockResolvedValue({ count: 0 });
    await expect(h.repository.persistAcquiredItems('org-a', snapshot, [h.input], {}, 1, receipt)).rejects.toBeInstanceOf(ConflictException);
    expect(h.tx.competitorContentItem.findFirst).not.toHaveBeenCalled();
    expect(h.tx.competitorContentItem.create).not.toHaveBeenCalled();
    expect(h.tx.competitorContentItem.updateMany).not.toHaveBeenCalled();
  });

  it('checks exact org/credential/revision plus current active authorization in the transactional claim', async () => {
    const h = harness();
    const result = await h.repository.persistAcquiredItems('org-a', snapshot, [h.input], { lastSyncStatus: 'success' }, 1, receipt);
    expect(h.transaction.model.$transaction).toHaveBeenCalledTimes(1);
    expect(h.tx.competitorSource.updateMany.mock.calls[0][0]).toMatchObject({
      where: {
        id: 'source-a', organizationId: 'org-a', updatedAt: snapshot.updatedAt,
        encryptedCredentials: 'v2:old-context', active: true, authorizationStatus: 'AUTHORIZED',
        authStatus: { notIn: ['EXPIRED', 'REVOKED'] },
      },
    });
    expect(h.tx.competitorContentItem.create).toHaveBeenCalledWith({ data: { ...h.input, organizationId: 'org-a' } });
    expect(h.tx.competitorExecutionLog.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: receipt.runId, organizationId: 'org-a', entityId: 'source-a' }),
      data: expect.objectContaining({ status: 'success', itemsInserted: 1 }),
    }));
    expect(result).toMatchObject({ inserted: 1, createdIds: ['item-a'] });
  });

  it('propagates item-write failure so Prisma rolls back the fenced batch and source result', async () => {
    const h = harness();
    h.tx.competitorContentItem.create.mockRejectedValue(new Error('synthetic DB failure'));
    await expect(h.repository.persistAcquiredItems('org-a', snapshot, [h.input], { lastSyncStatus: 'success' }, 1, receipt)).rejects.toThrow('synthetic DB failure');
    expect(h.tx.competitorSource.updateMany).toHaveBeenCalledTimes(1);
  });
});
