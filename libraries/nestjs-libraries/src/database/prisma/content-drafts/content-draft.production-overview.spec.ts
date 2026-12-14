import { describe, expect, it, vi } from 'vitest';
import { ContentDraftService } from './content-draft.service';

describe('ContentDraftService.productionOverview (IA V2 W3)', () => {
  it('classifies HUMAN, AI, and HYBRID deliverables over shared canonical component slots', async () => {
    const now = new Date('2026-12-14T03:00:00Z');
    const repository = {
      listProductionOverview: vi.fn(async () => [
        {
          id: 'item-human',
          campaignId: 'camp-1',
          plannedTitle: 'Human Shoot Reel',
          plannedDraftId: 'draft-1',
          createdAt: now,
          campaign: { id: 'camp-1', name: 'Tet Campaign' },
          componentSlots: [
            { id: 's1', role: 'TEXT', assignment: 'HUMAN', assigneeUserId: 'u1', required: true, dueAt: now, selectedReview: null },
            { id: 's2', role: 'USER_VIDEO', assignment: 'HUMAN', assigneeUserId: 'u2', required: true, dueAt: now, selectedReview: null },
          ],
        },
        {
          id: 'item-ai',
          campaignId: 'camp-1',
          plannedTitle: 'AI Promo Visual',
          plannedDraftId: 'draft-2',
          createdAt: now,
          campaign: { id: 'camp-1', name: 'Tet Campaign' },
          componentSlots: [
            { id: 's3', role: 'TEXT', assignment: 'AI', assigneeUserId: null, required: true, dueAt: now, selectedReview: { id: 'r1', status: 'PENDING', reason: null } },
            { id: 's4', role: 'IMAGE', assignment: 'AI', assigneeUserId: null, required: true, dueAt: now, selectedReview: null },
          ],
        },
        {
          id: 'item-hybrid',
          campaignId: 'camp-1',
          plannedTitle: 'Hybrid Launch Post',
          plannedDraftId: 'draft-3',
          createdAt: now,
          campaign: { id: 'camp-1', name: 'Tet Campaign' },
          componentSlots: [
            { id: 's5', role: 'TEXT', assignment: 'AI', assigneeUserId: null, required: true, dueAt: now, selectedReview: { id: 'r2', status: 'APPROVED', reason: null } },
            { id: 's6', role: 'IMAGE', assignment: 'HUMAN', assigneeUserId: 'u2', required: true, dueAt: now, selectedReview: { id: 'r3', status: 'CHANGES_REQUESTED', reason: 'Fix logo' } },
          ],
        },
      ]),
    };

    const service = new ContentDraftService(repository as any, {} as any);
    const result = await service.productionOverview('org-1');

    expect(result.counts).toEqual({ human: 1, ai: 1, hybrid: 1 });
    expect(result.items.map((i) => ({ id: i.plannedItemId, mode: i.mode }))).toEqual([
      { id: 'item-human', mode: 'HUMAN' },
      { id: 'item-ai', mode: 'AI' },
      { id: 'item-hybrid', mode: 'HYBRID' },
    ]);
    expect(result.items[2].slots[1].reviewReason).toBe('Fix logo');
  });
});
