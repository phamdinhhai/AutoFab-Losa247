import { describe, expect, it, vi } from 'vitest';
import { ContentBriefService } from './content-brief.service';
import type { ContentBriefRepository } from './content-brief.repository';
import type { CompetitorsService } from '../competitors/competitors.service';
import type { ContentDraftService } from '../content-drafts/content-draft.service';

describe('ContentBriefService — Performance-to-Learning-to-Brief (L13)', () => {
  it('captures observed published review metrics as immutable learning evidence on a new brief', async () => {
    const repository = {
      replay: vi.fn().mockResolvedValue(null),
      create: vi.fn(async (_org, _actor, _hash, _input, evidence) => ({ id: 'brief-1', evidence })),
      find: vi.fn().mockResolvedValue({
        id: 'brief-1',
        commandId: 'cmd-1',
        commandHash: 'h',
        title: 'Next campaign brief',
        evidence: [],
      }),
    };
    const research = {
      getItemById: vi.fn(),
    };
    const drafts = {
      readReviewForOrganization: vi.fn().mockResolvedValue({
        id: 'rev-1',
        revision: 3,
        content: 'Previous winning caption',
        target: null,
        receipt: {
          status: 'PROVIDER_VERIFIED',
          url: 'https://www.facebook.com/page-99/posts/555',
          reportedAt: '2026-12-13T10:00:00.000Z',
          channelId: 'int-fb-1',
          pageName: 'Losa247 Test Page',
          metrics: {
            syncedAt: '2026-12-13T12:00:00.000Z',
            source: 'META_GRAPH_API',
            likes: 42,
            comments: 7,
            shares: 5,
            impressions: 900,
            reach: 710,
          },
        },
      }),
    };

    const service = new ContentBriefService(
      repository as unknown as ContentBriefRepository,
      research as unknown as CompetitorsService,
      drafts as unknown as ContentDraftService,
    );

    await service.create('org-1', 'user-1', {
      commandId: 'brief-l13-1',
      title: 'Next campaign brief',
      objective: 'Double down on winning hooks',
      instructions: 'Reuse concise opening structure',
      itemIds: [],
      reviewIds: ['rev-1'],
      performanceNotes: 'Short hooks outperformed long intros by 2x.',
    });

    expect(repository.create).toHaveBeenCalledOnce();
    const savedEvidence = repository.create.mock.calls[0][4];
    expect(savedEvidence).toHaveLength(1);
    expect(savedEvidence[0]).toMatchObject({
      itemId: 'rev-1',
      kind: 'PERFORMANCE_LEARNING',
      canonicalUrl: 'https://www.facebook.com/page-99/posts/555',
    });
    expect(savedEvidence[0].content).toContain('likes=42');
    expect(savedEvidence[0].content).toContain('Short hooks outperformed long intros by 2x.');
  });
});
