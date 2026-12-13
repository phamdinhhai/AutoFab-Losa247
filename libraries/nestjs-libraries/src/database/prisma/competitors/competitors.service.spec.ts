import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { CompetitorsService } from './competitors.service';
import { CompetitorAdapterRegistry } from '@postmill-ai/nestjs-libraries/competitors/competitor-adapter.registry';

function createHarness() {
  const repo = {
    listSources: vi.fn().mockResolvedValue([]),
    findSourceById: vi.fn(),
    findActiveSyncableSources: vi.fn().mockResolvedValue([]),
    createSource: vi.fn(),
    updateSource: vi.fn().mockResolvedValue({ count: 1 }),
    updateCurrentSource: vi.fn().mockResolvedValue({ count: 1 }),
    persistAcquiredItems: vi.fn().mockResolvedValue({ totalReceived: 0, inserted: 0, updated: 0, duplicates: 0, skipped: 0, createdIds: [] }),
    deleteSource: vi.fn(),
    findDuplicateItem: vi.fn().mockResolvedValue(null),
    createItem: vi.fn(),
    findItemById: vi.fn(),
    queryItems: vi.fn(),
    updateItem: vi.fn().mockResolvedValue({ count: 1 }),
    findUnscoredItems: vi.fn().mockResolvedValue([]),
    findTopCandidatesForGeneration: vi.fn().mockResolvedValue([]),
    claimItemForGeneration: vi.fn().mockResolvedValue(1),
    releaseGenerationClaim: vi.fn().mockResolvedValue({ count: 1 }),
    createExecutionLog: vi.fn().mockResolvedValue({ id: 'log_1' }),
    listExecutionLogs: vi.fn().mockResolvedValue([]),
    countRuleDraftsGeneratedToday: vi.fn().mockResolvedValue(0),
    updateItemStatus: vi.fn(),
    listRules: vi.fn(),
    findRuleById: vi.fn(),
    findAllActiveRules: vi.fn(),
    createRule: vi.fn(),
    updateRule: vi.fn().mockResolvedValue({ count: 1 }),
    deleteRule: vi.fn(),
  };

  const encryption = {
    encrypt: vi.fn((val: string) => `v2:enc:${val}`),
    decrypt: vi.fn((val: string) => val.replace(/^v2:enc:/, '')),
  };

  const aiModelProvider = {
    generateObject: vi.fn(),
  };

  const postsService = {
    findFreeDateTime: vi.fn().mockResolvedValue('2026-12-09T10:00:00'),
    createPost: vi.fn().mockResolvedValue([{ postId: 'post_123', integration: 'int_1' }]),
    setDraftPending: vi.fn().mockResolvedValue({ id: 'post_123', approvalStatus: 'pending' }),
  };

  const integrationService = {
    getIntegrationsByIds: vi.fn().mockResolvedValue([
      { id: 'int_1', providerIdentifier: 'facebook', disabled: false },
    ]),
  };

  const notificationService = {
    notify: vi.fn().mockResolvedValue(undefined),
  };

  const auditService = {
    create: vi.fn().mockResolvedValue(undefined),
  };

  const registry = new CompetitorAdapterRegistry();

  const service = new CompetitorsService(
    repo as any,
    registry,
    encryption as any,
    aiModelProvider as any,
    postsService as any,
    integrationService as any,
    notificationService as any,
    auditService as any,
  );

  return {
    service,
    repo,
    encryption,
    aiModelProvider,
    postsService,
    integrationService,
    notificationService,
    registry,
  };
}

describe('CompetitorsService', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('selects due schedules at the UTC sweep minute and skips malformed legacy rules', async () => {
    const { service, repo } = createHarness();
    const due = { id: 'due', scheduleCron: '15 2 * * MON-FRI' };
    repo.findAllActiveRules.mockResolvedValue([
      { id: 'wrong-minute', scheduleCron: '16 2 * * *' },
      { id: 'malformed', scheduleCron: 'invalid cron' },
      due,
    ]);

    await expect(service.getDueAutomationRules(new Date('2026-12-11T09:15:00+07:00')))
      .resolves.toEqual([due]);
  });

  it('validates a schedule before writing and keeps the stored default for new rules', async () => {
    const { service, repo } = createHarness();
    const dto = { name: 'Rule', integrationIds: ['channel'] };
    expect(() => service.createAutomationRule('org', { ...dto, scheduleCron: '* * * * * *' }))
      .toThrow(BadRequestException);
    expect(repo.createRule).not.toHaveBeenCalled();
    service.createAutomationRule('org', dto);
    expect(repo.createRule).toHaveBeenCalledWith('org', expect.objectContaining({ scheduleCron: '0 */6 * * *' }));

    repo.findRuleById.mockResolvedValue({ id: 'rule' });
    await service.updateAutomationRule('org', 'rule', { scheduleCron: ' 15  2 * * * ' });
    expect(repo.updateRule).toHaveBeenCalledWith('org', 'rule', { scheduleCron: '15 2 * * *' });
  });

  it('drops queued executions after a rule is paused, removed, or rescheduled', async () => {
    const { service, repo } = createHarness();
    repo.findRuleById
      .mockResolvedValueOnce({ active: false })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ active: true, scheduleCron: '0 3 * * *' });
    for (let i = 0; i < 3; i++) {
      await expect(service.runAutomationRule('org', 'rule', '2026-12-11T02:00:00.000Z'))
        .resolves.toMatchObject({ status: 'skipped' });
    }
    expect(repo.findActiveSyncableSources).not.toHaveBeenCalled();
  });

  it('defaults Marketing Core rules to paused and preserves an explicit activation', () => {
    vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
    const { service, repo } = createHarness();
    const dto = { name: 'Rule', integrationIds: ['channel'] };

    service.createAutomationRule('org', dto);
    service.createAutomationRule('org', { ...dto, active: true });

    expect(repo.createRule).toHaveBeenNthCalledWith(1, 'org', expect.objectContaining({ active: false }));
    expect(repo.createRule).toHaveBeenNthCalledWith(2, 'org', expect.objectContaining({ active: true }));
  });

  it.each([
    { profile: 'MARKETING_CORE', shouldSync: false },
    { profile: undefined, shouldSync: true },
  ])('runs content rules with profile $profile and acquisition=$shouldSync', async ({ profile, shouldSync }) => {
    vi.stubEnv('PRODUCT_PROFILE', profile);
    const { service, repo } = createHarness();
    repo.findRuleById.mockResolvedValue({
      id: 'rule', active: true, scheduleCron: '0 2 * * *',
      sourceIds: ['source'], integrationIds: ['channel'], maxDraftsPerRun: 2,
    });
    repo.findActiveSyncableSources.mockResolvedValue([{ id: 'source' }]);
    const syncSource = vi.spyOn(service, 'syncSource').mockResolvedValue({ status: 'success', inserted: 1 } as any);

    for (const scheduledAt of [undefined, '2026-12-11T02:00:00.000Z']) {
      const result = await service.runAutomationRule('org', 'rule', scheduledAt);
      expect(result).toMatchObject({
        syncedCount: shouldSync ? 1 : 0,
        newlyIngested: shouldSync ? 1 : 0,
        status: shouldSync ? 'success' : 'skipped',
      });
    }

    expect(repo.findUnscoredItems).toHaveBeenCalledTimes(2);
    expect(repo.findUnscoredItems).toHaveBeenCalledWith('org', ['source'], 6);
    expect(repo.findActiveSyncableSources).toHaveBeenCalledTimes(shouldSync ? 2 : 0);
    expect(syncSource).toHaveBeenCalledTimes(shouldSync ? 2 : 0);
  });

  it('encrypts source access tokens at rest and strips encryptedCredentials from API output', async () => {
    const { service, repo, encryption } = createHarness();
    repo.createSource.mockImplementation(async (_orgId: string, data: any) => ({
      id: 'src_1',
      organizationId: 'org_1',
      ...data,
    }));

    const result = await service.createSource('org_1', {
      name: 'Competitor FB Page',
      adapterType: 'FACEBOOK_GRAPH_API',
      platform: 'facebook',
      externalSourceId: 'competitor_page',
      accessToken: 'EAAG_SECRET_TOKEN',
    });

    expect(encryption.encrypt).toHaveBeenCalledWith('EAAG_SECRET_TOKEN');
    expect((result as any).encryptedCredentials).toBeUndefined();
    expect(result.hasCredentials).toBe(true);
    expect(result.authStatus).toBe('CONNECTED');
    expect(result.authorizationStatus).toBe('PENDING');
  });

  it('blocks syncSource with 403 Forbidden until source is explicitly AUTHORIZED', async () => {
    const { service, repo } = createHarness();
    repo.findSourceById.mockResolvedValueOnce({
      id: 'src_pending',
      name: 'Unapproved FB Page',
      adapterType: 'FACEBOOK_GQL_COLLECTOR',
      platform: 'facebook',
      sourceUrl: 'https://www.facebook.com/example',
      authStatus: 'NONE',
      authorizationStatus: 'PENDING',
    });

    await expect(service.syncSource('org_1', 'src_pending')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('revokes stored source credentials cleanly and disables auto-sync', async () => {
    const { service, repo } = createHarness();
    repo.findSourceById
      .mockResolvedValueOnce({
        id: 'src_1',
        name: 'Competitor FB Page',
        adapterType: 'FACEBOOK_GRAPH_API',
        encryptedCredentials: 'v2:enc:secret',
        authStatus: 'CONNECTED',
        updatedAt: new Date('2026-12-01T00:00:00Z'),
      })
      .mockResolvedValueOnce({
        id: 'src_1',
        name: 'Competitor FB Page',
        adapterType: 'FACEBOOK_GRAPH_API',
        encryptedCredentials: null,
        authStatus: 'REVOKED',
        autoSyncEnabled: false,
      });

    const revoked = await service.revokeSourceCredentials('org_1', 'src_1', 'user_1');
    expect(repo.updateSource).toHaveBeenCalledWith('org_1', 'src_1', {
      encryptedCredentials: null,
      authStatus: 'REVOKED',
      tokenExpiresAt: null,
      autoSyncEnabled: false,
      updatedAt: expect.any(Date),
    });
    expect(revoked.hasCredentials).toBe(false);
    expect(revoked.authStatus).toBe('REVOKED');
  });

  it('deduplicates repeated browser clips using canonical URL and content hashes', async () => {
    const { service, repo } = createHarness();
    repo.findDuplicateItem
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'item_1', status: 'NEW', generatedPostId: null });
    repo.createItem.mockResolvedValueOnce({ id: 'item_1' });

    const first = await service.ingestBrowserClip('org_1', {
      url: 'https://www.facebook.com/page/posts/100?fbclid=abc',
      content: 'Chiến lược nội dung Facebook năm 2026',
    });
    const second = await service.ingestBrowserClip('org_1', {
      url: 'https://www.facebook.com/page/posts/100?utm_source=test',
      content: 'Chiến lược nội dung Facebook năm 2026',
    });

    expect(first.inserted).toBe(1);
    expect(second.inserted).toBe(0);
    expect(second.duplicates).toBe(1);
  });

  it('analyzes an item via canonical AIModelProvider and persists clamped scores', async () => {
    const { service, repo, aiModelProvider } = createHarness();
    repo.findItemById.mockResolvedValue({
      id: 'item_1',
      platform: 'facebook',
      authorName: 'Competitor A',
      title: 'Flash Sale',
      content: 'Giảm giá 50% cuối tuần cho khách hàng mới.',
      status: 'NEW',
      metrics: { likes: 220 },
    });

    aiModelProvider.generateObject.mockResolvedValue({
      overallScore: 86.4,
      relevanceScore: 90,
      brandFitScore: 82,
      engagementPotentialScore: 88,
      summary: 'Bài viết ưu đãi ngắn gọn, đánh trúng tâm lý mua nhanh.',
      keyTakeaways: ['CTA rõ ràng', 'Tạo cảm giác khẩn cấp'],
      topics: ['khuyến mãi', 'bán lẻ'],
      contentAngle: 'Tập trung vào giá trị thực tế thay vì chỉ giảm giá',
      hookIdea: 'Đừng chờ cuối tháng mới tiết kiệm...',
      recommendedFormat: 'post',
      reasoning: 'Tương tác cao trên Facebook.',
    });

    await service.analyzeItem('org_1', 'item_1', { brandId: 'brand_1', language: 'vi' });

    expect(aiModelProvider.generateObject).toHaveBeenCalledWith(
      'utility',
      expect.stringContaining('Giảm giá 50%'),
      expect.anything(),
      expect.objectContaining({ orgId: 'org_1', brandId: 'brand_1' }),
    );
    expect(repo.updateItem).toHaveBeenCalledWith(
      'org_1',
      'item_1',
      expect.objectContaining({
        status: 'ANALYZED',
        aiOverallScore: 86,
        aiRelevanceScore: 90,
      }),
    );
  });

  it('generates a native Postmill draft and blocks duplicate generation unless forceRegenerate is set', async () => {
    const { service, repo, aiModelProvider, postsService } = createHarness();
    repo.findItemById.mockResolvedValueOnce({
      id: 'item_1',
      platform: 'facebook',
      title: 'Competitor Insight',
      content: 'Original competitor content',
      aiSummary: 'Summary',
      generatedPostId: null,
    });
    aiModelProvider.generateObject.mockResolvedValue({
      hook: '3 sai lầm khi quản trị fanpage',
      body: 'Nội dung hoàn toàn mới theo giọng điệu thương hiệu.',
      callToAction: 'Bình luận để nhận checklist!',
      hashtags: ['Marketing', '#Facebook'],
    });

    const gen = await service.generateDraftFromItem(
      'org_1',
      'item_1',
      { integrationIds: ['int_1'], brandId: 'brand_1', language: 'vi' },
      'user_1',
    );

    expect(postsService.createPost).toHaveBeenCalledWith(
      'org_1',
      expect.objectContaining({
        type: 'draft',
        competitorItemId: 'item_1',
        brandId: 'brand_1',
      }),
      'WEB',
      'user_1',
    );
    expect(postsService.setDraftPending).toHaveBeenCalledWith('org_1', 'post_123');
    expect(gen.generatedPostId).toBe('post_123');

    // Second attempt without forceRegenerate must reject to prevent duplicates
    repo.findItemById.mockResolvedValueOnce({
      id: 'item_1',
      generatedPostId: 'post_123',
    });
    await expect(
      service.generateDraftFromItem('org_1', 'item_1', { integrationIds: ['int_1'] }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('prevents concurrent duplicate draft generation when atomic claim returns 0', async () => {
    const { service, repo } = createHarness();
    repo.findItemById.mockResolvedValueOnce({
      id: 'item_race',
      platform: 'facebook',
      content: 'Race content',
      generatedPostId: null,
    });
    repo.claimItemForGeneration.mockResolvedValueOnce(0);

    await expect(
      service.generateDraftFromItem('org_1', 'item_race', { integrationIds: ['int_1'] }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('resolves an authorized research item directly by id and throws 404 for missing/cross-org items (GR-G13)', async () => {
    const { service, repo } = createHarness();
    repo.findItemById.mockResolvedValueOnce({ id: 'item_deep', organizationId: 'org_1', content: 'Found' });

    const found = await service.getItemById('org_1', 'item_deep');
    expect(repo.findItemById).toHaveBeenCalledWith('org_1', 'item_deep');
    expect(found.id).toBe('item_deep');

    repo.findItemById.mockResolvedValueOnce(null);
    await expect(service.getItemById('org_2', 'item_deep')).rejects.toThrow('not found');
  });

  it('preserves the existing draft media when regenerating text from research', async () => {
    const { service, repo, postsService, aiModelProvider } = createHarness();
    repo.findItemById.mockResolvedValueOnce({
      id: 'item_1',
      platform: 'facebook',
      content: 'Original competitor item',
      generatedPostId: 'post_existing_1',
    });
    aiModelProvider.generateObject.mockResolvedValueOnce({
      hook: 'Updated hook',
      body: 'Updated body',
      callToAction: 'Updated CTA',
      hashtags: ['#Losa247'],
    });
    postsService.createPost.mockResolvedValueOnce([{ postId: 'post_existing_1' }]);

    await service.generateDraftFromItem(
      'org_1',
      'item_1',
      {
        integrationIds: ['int_1'],
        forceRegenerate: true,
        existingPostId: 'post_existing_1',
      },
      'user_1',
    );

    const payload = postsService.createPost.mock.calls[0][1];
    expect(payload.posts[0].value[0].id).toBe('post_existing_1');
    expect(postsService.createPost.mock.calls[0][4]).toBe('post_existing_1');
  });

  it('refreshes engagement metrics when a duplicate item is re-synced with updated counts', async () => {
    const { service, repo } = createHarness();
    repo.findDuplicateItem.mockResolvedValueOnce({
      id: 'item_existing',
      status: 'ANALYZED',
      generatedPostId: null,
    });

    const res = await service.ingestNormalizedItems(
      'org_1',
      'FACEBOOK_GRAPH_API',
      [
        {
          externalId: 'fb_999',
          platform: 'facebook',
          content: 'Existing post text',
          metrics: { likes: 540, comments: 88, shares: 31 },
        },
      ],
      'src_1',
    );

    expect(res.duplicates).toBe(1);
    expect(res.updated).toBe(1);
    expect(repo.updateItem).toHaveBeenCalledWith('org_1', 'item_existing', {
      metrics: { likes: 540, comments: 88, shares: 31 },
    });
  });
});
