import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { getTestPrisma } from '@postmill-ai/nestjs-libraries/testing/test-db';
import { PrismaService } from '../prisma.service';
import { BrandKnowledgeRepository } from './brand-knowledge.repository';

describe('Brand knowledge lifecycle (PostgreSQL)', () => {
  it('preserves versions under concurrent edits and admits only current verified tenant context', async () => {
    const db = getTestPrisma(inject('dbUrl'));
    const repository = new BrandKnowledgeRepository(db as PrismaService);
    const organizationId = randomUUID();
    const foreignOrgId = randomUUID();
    const actorId = randomUUID();
    const now = new Date('2026-12-12T00:00:00Z');
    const base = { kind: 'offer', title: 'Verified tuition', content: 'Course A tuition is 100 units.', source: 'Signed price list v1', status: 'verified', validFrom: null, expiresAt: null };
    try {
      await db.organization.createMany({ data: [{ id: organizationId, name: 'Knowledge fixture' }, { id: foreignOrgId, name: 'Foreign fixture' }] });
      const brand = await db.aIBrandProfile.create({ data: { organizationId, name: 'School A' } });
      const second = await db.aIBrandProfile.create({ data: { organizationId, name: 'School B' } });
      const commandId = randomUUID();
      const [entry, replay] = await Promise.all([
        repository.create(organizationId, brand.id, actorId, commandId, 'hash-v1', base),
        repository.create(organizationId, brand.id, actorId, commandId, 'hash-v1', base),
      ]);
      expect(entry.id).toBe(replay.id);
      await expect(repository.create(organizationId, brand.id, actorId, commandId, 'changed-hash', base))
        .rejects.toMatchObject({ response: { code: 'KNOWLEDGE_COMMAND_CONFLICT' } });
      const outcomes = await Promise.allSettled(['First', 'Second'].map((title) =>
        repository.update(organizationId, brand.id, actorId, entry.id, 1, { ...base, title })));
      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      expect(outcomes.find((outcome) => outcome.status === 'rejected')).toMatchObject({ reason: { response: { code: 'KNOWLEDGE_REVISION_CONFLICT', currentRevision: 2 } } });
      const history = await repository.history(organizationId, brand.id, entry.id);
      expect(history.map((version) => version.revision)).toEqual([2, 1]);
      expect(history[1].snapshot).toMatchObject({ source: base.source, content: base.content });
      for (const [index, values] of [
        { status: 'unverified' }, { status: 'disabled' },
        { expiresAt: new Date('2026-12-11T23:59:59Z') },
        { expiresAt: now }, { validFrom: new Date('2026-12-13T00:00:00Z') },
      ].entries()) {
        await repository.create(organizationId, brand.id, actorId, randomUUID(), `excluded-${index}`, { ...base, ...values });
      }
      await repository.create(organizationId, second.id, actorId, randomUUID(), 'other-brand', base);
      expect(await repository.context(organizationId, brand.id, now)).toHaveLength(1);
      expect(await repository.context(foreignOrgId, brand.id, now)).toEqual([]);
      expect((await repository.list(foreignOrgId, brand.id, '', 0)).total).toBe(0);
      await expect(repository.history(foreignOrgId, brand.id, entry.id)).rejects.toMatchObject({ response: { code: 'KNOWLEDGE_NOT_FOUND' } });
      await expect(repository.update(foreignOrgId, brand.id, actorId, entry.id, 2, base)).rejects.toMatchObject({ response: { code: 'KNOWLEDGE_NOT_FOUND' } });
      await db.aIBrandProfile.update({ where: { id: brand.id }, data: { enabled: false } });
      expect(await repository.context(organizationId, brand.id, now)).toEqual([]);
    } finally {
      await db.organization.deleteMany({ where: { id: { in: [organizationId, foreignOrgId] } } });
      await db.$disconnect();
    }
  });
});
