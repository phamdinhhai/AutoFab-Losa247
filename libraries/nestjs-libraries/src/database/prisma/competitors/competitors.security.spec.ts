import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { CompetitorSource } from '@prisma/client';
import { CompetitorsService } from './competitors.service';
import { CompetitorAdapterRegistry } from '@postmill-ai/nestjs-libraries/competitors/competitor-adapter.registry';

function source(changes: Partial<CompetitorSource> = {}): CompetitorSource {
  return {
    id: 'source-a', organizationId: 'org-a', name: 'Synthetic source', adapterType: 'WEBSITE_URL', platform: 'web',
    sourceUrl: 'https://example.com', externalSourceId: null, encryptedCredentials: null, authStatus: 'NONE',
    authorizationStatus: 'AUTHORIZED', authorizationNote: null, authorizedById: 'manager-a', authorizedAt: new Date(),
    tokenExpiresAt: null, active: true, autoSyncEnabled: false, syncIntervalMinutes: 360,
    lastSyncedAt: null, lastSyncStatus: null, lastSyncError: null, metadata: null,
    createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'), ...changes,
  };
}

function harness(initial = source()) {
  const repo = {
    findSourceById: vi.fn().mockResolvedValue(initial),
    updateSource: vi.fn().mockResolvedValue({ count: 1 }),
    updateCurrentSource: vi.fn().mockResolvedValue({ count: 1 }),
    claimSourceSync: vi.fn().mockResolvedValue({ kind: 'claimed' }),
    settleSourceSync: vi.fn().mockResolvedValue({ count: 1 }),
    persistAcquiredItems: vi.fn().mockResolvedValue({ totalReceived: 1, inserted: 1, updated: 0, duplicates: 0, skipped: 0, createdIds: ['item-a'] }),
    createExecutionLog: vi.fn().mockResolvedValue({}),
  };
  const encryption = { decrypt: vi.fn().mockReturnValue('synthetic-cookie') };
  const registry = new CompetitorAdapterRegistry();
  const fetchItems = vi.fn().mockResolvedValue({ items: [{ content: 'Synthetic public post', platform: 'web' }], authStatus: 'NONE' });
  const verifyConnection = vi.fn().mockResolvedValue({ ok: true, authStatus: 'NONE', message: 'Anonymous target reachable' });
  const purgeOrgAuthState = vi.fn().mockResolvedValue(undefined);
  registry.register({ capability: registry.getAdapter('WEBSITE_URL').capability, fetchItems, verifyConnection, purgeOrgAuthState });
  const service = new CompetitorsService(repo as never, registry, encryption as never, {} as never, {} as never, {} as never, {} as never, { create: vi.fn().mockResolvedValue(undefined) } as never);
  return { service, repo, encryption, fetchItems, verifyConnection, purgeOrgAuthState };
}

describe('Competitor acquisition authorization and revocation', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('requires an explicit manual command in Marketing Core before checking or using credentials', async () => {
    vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
    const h = harness();
    await expect(h.service.syncSource('org-a', 'source-a')).rejects.toThrow('stable command key');
    expect(h.repo.findSourceById).not.toHaveBeenCalled();
    expect(h.fetchItems).not.toHaveBeenCalled();
  });

  it.each(['PENDING', 'SUSPENDED', 'REVOKED'])('blocks verify and sync before external access for %s source authorization', async (authorizationStatus) => {
    const h = harness(source({ authorizationStatus, encryptedCredentials: 'v2:synthetic' }));
    await expect(h.service.verifySource('org-a', 'source-a')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(h.service.syncSource('org-a', 'source-a')).rejects.toBeInstanceOf(ForbiddenException);
    expect(h.verifyConnection).not.toHaveBeenCalled();
    expect(h.fetchItems).not.toHaveBeenCalled();
    expect(h.encryption.decrypt).not.toHaveBeenCalled();
  });

  it.each([{ active: false }, { authStatus: 'REVOKED' }, { authStatus: 'EXPIRED' }, { encryptedCredentials: 'v2:synthetic', tokenExpiresAt: new Date(0) }])('rejects inactive/revoked/expired optional-session sources', async (changes) => {
    const h = harness(source(changes));
    await expect(h.service.syncSource('org-a', 'source-a')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(h.service.verifySource('org-a', 'source-a')).rejects.toBeInstanceOf(ForbiddenException);
    expect(h.fetchItems).not.toHaveBeenCalled();
    expect(h.verifyConnection).not.toHaveBeenCalled();
  });

  it('discards results acquired before credential/source revision change rather than performing ordinary item writes', async () => {
    const h = harness();
    h.repo.persistAcquiredItems.mockRejectedValue(new ConflictException('Source changed or access was revoked'));
    await expect(h.service.syncSource('org-a', 'source-a')).rejects.toBeInstanceOf(ConflictException);
    expect(h.repo.persistAcquiredItems).toHaveBeenCalledWith('org-a', expect.objectContaining({ updatedAt: new Date('2026-12-01T00:00:00Z') }), expect.any(Array), expect.any(Object), 1, expect.objectContaining({ runId: expect.stringMatching(/^source-sync-/) }));
    expect(h.repo.updateSource).not.toHaveBeenCalled();
    expect(h.repo.updateCurrentSource).not.toHaveBeenCalled();
  });

  it('uses the same durable run ID on command replay and skips a held external pull', async () => {
    const h = harness();
    const command = { key: 'manual:fixture' };
    const first = await h.service.syncSource('org-a', 'source-a', command);
    h.repo.claimSourceSync.mockResolvedValueOnce({
      kind: 'replay',
      run: {
        id: first.runId,
        status: 'success',
        itemsReceived: 1,
        itemsInserted: 1,
        itemsUpdated: 0,
        duplicatesSkipped: 0,
      },
    });

    await expect(h.service.syncSource('org-a', 'source-a', command))
      .resolves.toMatchObject({ status: 'success', replayed: true, runId: first.runId, inserted: 1 });
    expect(h.repo.claimSourceSync.mock.calls[0][2]).toBe(h.repo.claimSourceSync.mock.calls[1][2]);
    expect(h.fetchItems).toHaveBeenCalledOnce();
    expect(h.repo.createExecutionLog).not.toHaveBeenCalled();
  });

  it('holds ambiguous provider outcomes without exposing its error or fetching again', async () => {
    const h = harness();
    h.fetchItems.mockRejectedValueOnce(new Error('Timeout with private token fixture'));
    const first = await h.service.syncSource('org-a', 'source-a', { key: 'manual:first' });
    expect(first).toMatchObject({ status: 'unknown', inserted: 0 });
    expect(JSON.stringify(first)).not.toContain('private token fixture');
    expect(h.repo.settleSourceSync).toHaveBeenCalledWith(
      'org-a', 'source-a', first.runId, 'unknown', expect.any(String),
    );
    h.repo.claimSourceSync.mockResolvedValueOnce({
      kind: 'held',
      run: {
        id: first.runId,
        status: 'unknown',
        error: first.warning,
        itemsReceived: 0,
        itemsInserted: 0,
        itemsUpdated: 0,
        duplicatesSkipped: 0,
      },
    });
    await expect(h.service.syncSource('org-a', 'source-a', { key: 'manual:second' }))
      .resolves.toMatchObject({ status: 'unknown', replayed: false, runId: first.runId });
    expect(h.fetchItems).toHaveBeenCalledOnce();
    expect(h.repo.persistAcquiredItems).not.toHaveBeenCalled();
  });

  it('does not overwrite revoked source status after in-flight verification completes', async () => {
    const h = harness();
    h.repo.updateCurrentSource.mockResolvedValue({ count: 0 });
    await expect(h.service.verifySource('org-a', 'source-a')).rejects.toBeInstanceOf(ConflictException);
    expect(h.repo.updateSource).not.toHaveBeenCalled();
  });

  it('reports purge failure after DB revocation without exposing collector errors or undoing revocation', async () => {
    const h = harness();
    h.purgeOrgAuthState.mockRejectedValue(new Error('synthetic-cookie-secret'));
    const result = await h.service.revokeSourceCredentials('org-a', 'source-a', 'manager-a');
    expect(h.repo.updateSource).toHaveBeenCalledWith('org-a', 'source-a', expect.objectContaining({ encryptedCredentials: null, authStatus: 'REVOKED', autoSyncEnabled: false }));
    expect(result.cleanupWarning).toContain('operator attention');
    expect(JSON.stringify(result)).not.toContain('synthetic-cookie-secret');
  });
});
