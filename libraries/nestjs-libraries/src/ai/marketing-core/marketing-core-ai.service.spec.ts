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
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'false');
    vi.stubEnv('DRIVE_MANAGED_PILOT_ORGANIZATION_ID', 'org-1');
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
      releaseUndispatched: vi.fn().mockImplementation(async (_identity, outcomeCode) =>
        ({ ...execution, status: 'NOT_EXECUTED', outcomeCode })),
      settle: vi.fn().mockImplementation(async (_identity, receipt) =>
        ({ ...execution, ...receipt, status: 'SETTLED', costUsd: new Prisma.Decimal(receipt.costUsd) })),
    };
    const drafts = { read: vi.fn().mockResolvedValue({ content: 'Original', revision: 3, brandId: null, campaignId: null }) };
    const image = { quoteTextToImage: vi.fn(), executeTextToImage: vi.fn() };
    const brands = { getBrandStrict: vi.fn().mockResolvedValue({ id: 'brand-1', name: 'Education', updatedAt: configurationAt }) };
    const knowledge = { getContext: vi.fn().mockResolvedValue([{
      id: 'knowledge-1', revision: 2, source: 'Owner policy', title: 'Trial', content: 'Trial is free.',
      validFrom: null, expiresAt: null,
    }]) };
    const resolveMedia = vi.fn(() => image);
    const storage = { getBaseAdapterForOrg: vi.fn(), assertWithinProviderQuota: vi.fn() };
    const service = new MarketingCoreAiService(
      repository as any, { decrypt: () => JSON.stringify({ apiKey: 'fixture-only' }) } as any,
      { resolveAI: () => text, resolveMedia } as any,
      drafts as any, brands as any, storage as any, {} as any, knowledge as any,
    );
    return { service, repository, text, image, storage, resolveMedia, drafts, brands, knowledge };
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

  const imageRequest = {
    commandId: 'image-command', prompt: 'A landscape painting.', aspectRatio: '1:1', resolution: '1K', format: 'png' as const,
  };

  it('advertises image storage availability independently from text generation', async () => {
    const { service } = harness();
    await expect(service.settings('org-1')).resolves.toMatchObject({ enabled: true, imageAvailable: true });
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    await expect(service.settings('org-1')).resolves.toMatchObject({ enabled: true, imageAvailable: false });
    await expect(service.settings('org-2')).resolves.toMatchObject({ enabled: true, imageAvailable: true });
  });

  it('gates new image work before provider configuration, quoting, charging or local storage in Drive mode', async () => {
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    const { service, repository, image, text, resolveMedia, storage } = harness();
    await expect(service.generateImage('org-1', 'actor-1', imageRequest))
      .rejects.toMatchObject({ response: { code: 'AI_IMAGE_DRIVE_STORAGE_UNAVAILABLE' } });
    expect(repository.getProviderAndModels).not.toHaveBeenCalled();
    expect(repository.reserve).not.toHaveBeenCalled();
    expect(repository.claim).not.toHaveBeenCalled();
    expect(resolveMedia).not.toHaveBeenCalled();
    expect(image.quoteTextToImage).not.toHaveBeenCalled();
    expect(image.executeTextToImage).not.toHaveBeenCalled();
    expect(text.verifySpendLimit).not.toHaveBeenCalled();
    expect(storage.getBaseAdapterForOrg).not.toHaveBeenCalled();
  });

  it('leaves text suggestions available with managed Drive enabled', async () => {
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    const { service, repository, text, storage } = harness();
    await expect(service.suggest('org-1', 'actor-1', 'draft-1', request)).resolves.toMatchObject({
      status: 'SETTLED', result: { text: 'Suggestion' },
    });
    expect(repository.reserve).toHaveBeenCalledWith(expect.objectContaining({ operation: 'TEXT' }));
    expect(text.executeText).toHaveBeenCalledTimes(1);
    expect(storage.getBaseAdapterForOrg).not.toHaveBeenCalled();
  });

  it('lets an existing image command replay its receipt in Drive mode without a new inference', async () => {
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    const { service, repository, image, storage } = harness();
    const oldReceipt = { ...execution, operation: 'IMAGE', status: 'SETTLED' };
    repository.findReplay.mockResolvedValue(oldReceipt);
    repository.refresh.mockResolvedValue(oldReceipt);
    await expect(service.generateImage('org-1', 'actor-1', imageRequest)).resolves.toMatchObject({
      status: 'SETTLED', operation: 'IMAGE',
    });
    expect(repository.reserve).not.toHaveBeenCalled();
    expect(image.executeTextToImage).not.toHaveBeenCalled();
    expect(storage.getBaseAdapterForOrg).not.toHaveBeenCalled();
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

  it('keeps verified knowledge provenance with the suggestion and checks eligibility again before claiming', async () => {
    const { service, text, drafts, knowledge } = harness();
    drafts.read.mockResolvedValue({ content: 'Original', revision: 3, brandId: 'brand-1', campaignId: null } as any);
    await expect(service.suggest('org-1', 'actor-1', 'draft-1', request)).resolves.toMatchObject({
      result: { context: { knowledge: [{ id: 'knowledge-1', revision: 2, source: 'Owner policy' }] } },
    });
    expect(knowledge.getContext).toHaveBeenCalledTimes(2);
    expect(JSON.parse(text.executeText.mock.calls[0][0].input).brand.knowledge[0].content).toBe('Trial is free.');
  });

  it('releases a reservation if knowledge expires or is revoked during preflight without dispatching', async () => {
    const { service, repository, text, drafts, knowledge } = harness();
    drafts.read.mockResolvedValue({ content: 'Original', revision: 3, brandId: 'brand-1', campaignId: null } as any);
    knowledge.getContext.mockResolvedValueOnce([{ id: 'offer-1', revision: 1, source: 'Owner', content: 'Active offer' }] as any)
      .mockResolvedValueOnce([]);
    await expect(service.suggest('org-1', 'actor-1', 'draft-1', request)).resolves.toMatchObject({
      status: 'NOT_EXECUTED', outcomeCode: 'AI_CONTEXT_CHANGED',
    });
    expect(repository.claim).not.toHaveBeenCalled();
    expect(text.executeText).not.toHaveBeenCalled();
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
