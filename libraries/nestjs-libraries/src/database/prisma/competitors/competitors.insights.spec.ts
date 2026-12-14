import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CompetitorsService } from './competitors.service';

function makeService() {
  const items = [
    {
      id: 'item-1',
      title: 'Competitor Promo Hook',
      authorName: 'Page A',
      canonicalUrl: 'https://facebook.com/pagea/posts/1',
      contentHash: 'a'.repeat(64),
      platform: 'facebook',
      aiOverallScore: 86,
    },
  ];
  const insights: any[] = [];
  const repo = {
    findItemsByIds: vi.fn(async (orgId: string, ids: string[]) =>
      orgId === 'org-1' ? items.filter((i) => ids.includes(i.id)) : [],
    ),
    listInsights: vi.fn(async (orgId: string, kind?: string) =>
      insights.filter((ins) => ins.organizationId === orgId && (!kind || ins.kind === kind)),
    ),
    findInsightById: vi.fn(async (orgId: string, id: string) =>
      insights.find((ins) => ins.organizationId === orgId && ins.id === id) || null,
    ),
    createInsight: vi.fn(async (orgId: string, data: any) => {
      const created = { id: `ins-${insights.length + 1}`, organizationId: orgId, ...data };
      insights.push(created);
      return created;
    }),
    verifyInsight: vi.fn(async (orgId: string, id: string, verifiedById: string, verificationNote?: string) => {
      const target = insights.find((ins) => ins.organizationId === orgId && ins.id === id);
      if (target) {
        target.kind = 'HUMAN_VERIFIED';
        target.verifiedById = verifiedById;
        target.verifiedAt = new Date();
        target.verificationNote = verificationNote?.trim() || null;
      }
      return { count: target ? 1 : 0 };
    }),
    deleteInsight: vi.fn(async (orgId: string, id: string) => {
      const idx = insights.findIndex((ins) => ins.organizationId === orgId && ins.id === id);
      if (idx >= 0) insights.splice(idx, 1);
      return { count: idx >= 0 ? 1 : 0 };
    }),
  };

  const service = new CompetitorsService(
    repo as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
  return { service, repo, insights };
}

describe('CompetitorsService Research Insights (IA V2 W2)', () => {
  it('records evidence provenance snapshot and distinguishes OBSERVATION vs AI_PROPOSAL', async () => {
    const { service } = makeService();
    const obs = await service.createInsight(
      'org-1',
      {
        title: 'Question hooks win',
        summary: 'Short question hooks drove 2x comments across tracked posts.',
        kind: 'OBSERVATION',
        evidenceItemIds: ['item-1'],
      },
      'user-1',
    );
    expect(obs.kind).toBe('OBSERVATION');
    expect(obs.evidenceSnapshot).toEqual([
      expect.objectContaining({
        itemId: 'item-1',
        contentHash: 'a'.repeat(64),
      }),
    ]);
    expect(obs.aiExecutionId).toBeNull();

    const aiProp = await service.createInsight(
      'org-1',
      {
        title: 'AI suggested angle',
        summary: 'Test comparison carousel.',
        kind: 'AI_PROPOSAL',
        evidenceItemIds: ['item-1'],
        aiExecutionId: 'exec-123',
      },
      'user-1',
    );
    expect(aiProp.kind).toBe('AI_PROPOSAL');
    expect(aiProp.aiExecutionId).toBe('exec-123');
    expect(aiProp.verifiedById).toBeUndefined();
  });

  it('rejects missing or cross-organization evidence items', async () => {
    const { service } = makeService();
    await expect(
      service.createInsight(
        'org-2',
        {
          title: 'Cross org attempt',
          summary: 'Should fail',
          evidenceItemIds: ['item-1'],
        },
        'user-2',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('promotes an insight to HUMAN_VERIFIED only via explicit verifyInsight with actor attribution', async () => {
    const { service } = makeService();
    const created = await service.createInsight(
      'org-1',
      {
        title: 'Proposal to verify',
        summary: 'Angle from top post',
        kind: 'AI_PROPOSAL',
        evidenceItemIds: ['item-1'],
      },
      'user-1',
    );

    const verified = await service.verifyInsight(
      'org-1',
      created.id,
      { verificationNote: 'Confirmed with sales team' },
      'manager-1',
    );
    expect(verified?.kind).toBe('HUMAN_VERIFIED');
    expect(verified?.verifiedById).toBe('manager-1');
    expect(verified?.verificationNote).toBe('Confirmed with sales team');

    await expect(
      service.verifyInsight('org-2', created.id, {}, 'manager-2'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
