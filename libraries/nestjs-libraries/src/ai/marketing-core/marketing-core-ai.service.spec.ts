import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { MarketingCoreAiService } from './marketing-core-ai.service';

const configurationAt = new Date('2026-12-12T00:00:00Z');
const execution = {
  id: 'execution-1', organizationId: 'org-1', actorId: 'actor-1', commandId: 'command-1',
  operation: 'TEXT', task: 'AI_DRAFT', status: 'DISPATCHING', requestedModel: 'fixture/text',
  quoteUsd: new Prisma.Decimal('0.03'), costUsd: null, providerConfigId: 'config-1',
  providerConfigAt: configurationAt, providerRequestId: null,
};

describe('Marketing Core AI admission and uncertain outcomes', () => {
  beforeEach(() => {
    vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
    vi.stubEnv('MARKETING_CORE_AI_ENABLED', 'true');
  });
  afterEach(() => vi.unstubAllEnvs());

  function harness() {
    const text = {
      quoteText: vi.fn().mockResolvedValue({ maxUsd: 0.03 }),
      verifySpendLimit: vi.fn().mockResolvedValue(undefined),
      executeText: vi.fn().mockResolvedValue({ text: 'Suggestion', receipt: {
        requestId: 'gen-1', model: 'fixture/text', costUsd: 0.01, inputTokens: 10, outputTokens: 3,
      } }),
      readGenerationReceipt: vi.fn().mockResolvedValue({ requestId: 'gen-1', model: 'fixture/text', costUsd: 0.01 }),
    };
    const repository = {
      findReplay: vi.fn().mockResolvedValue(null),
      getProviderAndModels: vi.fn().mockResolvedValue({
        provider: { id: 'config-1', credentials: 'encrypted', version: 'v1', updatedAt: configurationAt },
        models: [{ id: 'model-1', domain: 'ai', model: 'fixture/text', providerId: 'openrouter', version: 'v1', updatedAt: configurationAt }],
      }),
      reserve: vi.fn().mockResolvedValue({ execution, created: true }),
      claim: vi.fn().mockResolvedValue({ execution, claimed: true }),
      refresh: vi.fn().mockResolvedValue(execution),
      markUnknown: vi.fn().mockImplementation(async (_identity, outcomeCode, providerRequestId) =>
        ({ ...execution, status: 'UNKNOWN', outcomeCode, providerRequestId })),
      settle: vi.fn().mockImplementation(async (_identity, receipt) =>
        ({ ...execution, ...receipt, status: 'SETTLED', costUsd: new Prisma.Decimal(receipt.costUsd) })),
    };
    const drafts = { read: vi.fn().mockResolvedValue({ content: 'Original', revision: 3, brandId: null, campaignId: null }) };
    const image = { quoteTextToImage: vi.fn(), executeTextToImage: vi.fn() };
    const service = new MarketingCoreAiService(
      repository as any, { decrypt: () => JSON.stringify({ apiKey: 'fixture-only' }) } as any,
      { resolveAI: () => text, resolveMedia: () => image } as any,
      drafts as any, {} as any, {} as any, {} as any,
    );
    return { service, repository, text, drafts };
  }

  const request = { commandId: 'command-1', revision: 3, task: 'AI_DRAFT' as const, instructions: 'Shorten this.' };

  it('denies disabled inference before any lookup or provider call', async () => {
    const { service, repository, text } = harness();
    vi.stubEnv('MARKETING_CORE_AI_ENABLED', 'false');
    await expect(service.suggest('org-1', 'actor-1', 'draft-1', request))
      .rejects.toMatchObject({ response: { code: 'AI_STUDIO_LIVE_DISABLED' } });
    expect(repository.reserve).not.toHaveBeenCalled();
    expect(text.quoteText).not.toHaveBeenCalled();
  });

  it('rejects a stale draft before reserving or dispatching and leaves the original untouched', async () => {
    const { service, repository, text, drafts } = harness();
    await expect(service.suggest('org-1', 'actor-1', 'draft-1', { ...request, revision: 2 }))
      .rejects.toMatchObject({ response: { code: 'DRAFT_REVISION_CONFLICT', currentRevision: 3 } });
    expect(repository.reserve).not.toHaveBeenCalled();
    expect(text.executeText).not.toHaveBeenCalled();
    expect(drafts.read).toHaveBeenCalledExactlyOnceWith('org-1', 'draft-1');
  });

  it('returns a revision-bound suggestion without writing the draft', async () => {
    const { service, repository, text } = harness();
    await expect(service.suggest('org-1', 'actor-1', 'draft-1', request)).resolves.toMatchObject({
      status: 'SETTLED', result: { text: 'Suggestion', draftId: 'draft-1', baseRevision: 3 },
    });
    expect(repository.reserve).toHaveBeenCalledWith(expect.objectContaining({ operation: 'TEXT', quoteUsd: 0.03, requestedModel: 'fixture/text' }));
    expect(text.executeText).toHaveBeenCalledTimes(1);
  });

  it('retains uncertainty after one failed dispatch and never automatically retries', async () => {
    const { service, repository, text } = harness();
    text.executeText.mockRejectedValue(new Error('private upstream secret must not escape'));
    await expect(service.suggest('org-1', 'actor-1', 'draft-1', request)).resolves.toMatchObject({
      status: 'UNKNOWN', outcomeCode: 'AI_DISPATCH_OUTCOME_UNKNOWN',
    });
    expect(text.executeText).toHaveBeenCalledTimes(1);
    expect(repository.settle).not.toHaveBeenCalled();
  });

  it('does not expose output or settle a receipt with missing cost', async () => {
    const { service, repository, text } = harness();
    text.executeText.mockResolvedValue({ text: 'Unaccounted output', receipt: { requestId: 'gen-1', model: 'fixture/text', costUsd: null } } as any);
    await expect(service.suggest('org-1', 'actor-1', 'draft-1', request)).resolves.toMatchObject({
      status: 'UNKNOWN', outcomeCode: 'AI_PROVIDER_RECEIPT_INCOMPLETE', providerRequestId: 'gen-1',
    });
    expect(repository.settle).not.toHaveBeenCalled();
  });

  it('reconciles an observed receipt without another generation and rejects other actors', async () => {
    const { service, repository, text } = harness();
    repository.refresh.mockResolvedValue({ ...execution, status: 'UNKNOWN', providerRequestId: 'gen-1' });
    await expect(service.reconcile('org-1', 'other-actor', 'execution-1'))
      .rejects.toMatchObject({ response: { code: 'AI_EXECUTION_NOT_FOUND' } });
    await expect(service.reconcile('org-1', 'actor-1', 'execution-1')).resolves.toMatchObject({
      status: 'SETTLED', outcomeCode: 'AI_RECEIPT_RECONCILED_OUTPUT_UNAVAILABLE',
    });
    expect(text.readGenerationReceipt).toHaveBeenCalledExactlyOnceWith('gen-1', { apiKey: 'fixture-only' });
    expect(text.executeText).not.toHaveBeenCalled();
  });
});
