import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { getTestPrisma } from '@postmill-ai/nestjs-libraries/testing/test-db';
import type { PrismaService } from '../prisma.service';
import { ContentDraftRepository } from './content-draft.repository';

describe('ContentDraftRepository (PostgreSQL)', () => {
  it('converges concurrent retries, fences revision writes and scopes draft references', async () => {
    const prisma = getTestPrisma(inject('dbUrl'));
    const repository = new ContentDraftRepository(prisma as PrismaService);
    const organizationId = randomUUID();
    const otherOrgId = randomUUID();
    const actorId = randomUUID();
    const commandId = randomUUID();
    const content = { content: 'Manual draft without a channel' };

    try {
      await prisma.organization.createMany({
        data: [{ id: organizationId, name: 'Draft fixture' }, { id: otherOrgId, name: 'Other fixture' }],
      });
      const [first, retried] = await Promise.all([
        repository.create(organizationId, actorId, commandId, content),
        repository.create(organizationId, actorId, commandId, content),
      ]);
      expect(retried.id).toBe(first.id);
      expect(first.revision).toBe(1);
      await expect(repository.create(organizationId, actorId, commandId, content)).resolves.toMatchObject({ id: first.id });
      expect(await prisma.contentDraft.count({ where: { organizationId } })).toBe(1);
      await expect(repository.create(organizationId, actorId, commandId, { content: 'Different payload' }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_COMMAND_CONFLICT' } });
      await expect(repository.create(organizationId, randomUUID(), commandId, content))
        .rejects.toMatchObject({ response: { code: 'DRAFT_COMMAND_CONFLICT' } });

      const outcomes = await Promise.allSettled(
        ['Edit one', 'Edit two'].map((text) => repository.save(organizationId, first.id, 1, { content: text })),
      );
      const successes = outcomes.filter((result) => result.status === 'fulfilled');
      expect(successes).toHaveLength(1);
      expect(outcomes.find((result) => result.status === 'rejected')).toMatchObject({
        reason: { response: { code: 'DRAFT_REVISION_CONFLICT', currentRevision: 2 } },
      });
      await expect(repository.findById(organizationId, first.id)).resolves.toMatchObject({
        content: successes[0].value.content, revision: 2,
      });
      await expect(repository.findById(otherOrgId, first.id)).resolves.toBeNull();
      await expect(repository.save(otherOrgId, first.id, 2, content))
        .rejects.toMatchObject({ response: { code: 'DRAFT_NOT_FOUND' } });

      const foreignBrand = await prisma.aIBrandProfile.create({ data: { organizationId: otherOrgId } });
      const foreignCampaign = await prisma.campaign.create({ data: { organizationId: otherOrgId, name: 'Other campaign' } });
      await expect(repository.create(organizationId, actorId, randomUUID(), { ...content, brandId: foreignBrand.id }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_BRAND_NOT_FOUND' } });
      await expect(repository.save(organizationId, first.id, 2, { ...content, campaignId: foreignCampaign.id }))
        .rejects.toMatchObject({ response: { code: 'DRAFT_CAMPAIGN_NOT_FOUND' } });
      await expect(repository.findById(organizationId, first.id)).resolves.toMatchObject({ revision: 2 });
    } finally {
      await prisma.organization.deleteMany({ where: { id: { in: [organizationId, otherOrgId] } } });
      await prisma.$disconnect();
    }
  });
});
