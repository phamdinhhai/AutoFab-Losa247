
import { createHash, randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { getTestPrisma } from '../../../testing/test-db';
import type { PrismaService } from '../prisma.service';
import { AIExecutionRepository, type ReserveAIExecution } from './ai-execution.repository';

describe('Marketing Core AI execution budget (PostgreSQL)', () => {
  it('serializes Text and Image on a common cap and keeps a timed-out hold across budget windows', async () => {
    const prisma = getTestPrisma(inject('dbUrl'));
    const repository = new AIExecutionRepository(prisma as PrismaService);
    const organizationId = randomUUID();
    const foreignId = randomUUID();
    const actorId = randomUUID();

    try {
      await prisma.organization.createMany({ data: [
        { id: organizationId, name: 'Shared cap', aiBudgetDailyCap: 0.06, aiBudgetMonthlyCap: 0.06 },
        { id: foreignId, name: 'Foreign organization', aiBudgetDailyCap: 0.06 },
      ] });
      const config = await prisma.aIOrgProviderConfig.create({ data: {
        organizationId, identifier: 'openrouter', enabled: true, isActive: true, credentials: 'fixture-ciphertext',
      } });
      const makeRequest = (operation: ReserveAIExecution['operation']): ReserveAIExecution => ({
        organizationId, actorId, operation, commandId: randomUUID(),
        requestHash: createHash('sha256').update(operation).digest('hex'),
        providerVersion: config.version, providerConfigId: config.id, providerConfigAt: config.updatedAt,
        modelConfigId: null, modelConfigAt: null, requestedModel: operation === 'TEXT' ? 'fixture/text' : 'fixture/image',
        task: operation === 'TEXT' ? 'AI_DRAFT' : 'GENERATE_IMAGE', promptVersion: 'fixture-1', quoteUsd: '0.04',
      });
      const requests = [makeRequest('TEXT'), makeRequest('IMAGE')];
      const admission = await Promise.allSettled(requests.map((request) => repository.reserve(request)));
      const successful = admission.flatMap((result) => result.status === 'fulfilled' ? [result.value.execution] : []);
      expect(successful).toHaveLength(1);
      expect(admission.find((result) => result.status === 'rejected')).toMatchObject({
        reason: { response: { code: 'AI_BUDGET_EXCEEDED' } },
      });
      const winner = successful[0];
      const originalRequest = requests.find(({ commandId }) => commandId === winner.commandId)!;
      expect((await repository.reserve(originalRequest)).execution.id).toBe(winner.id);
      await expect(repository.reserve({ ...originalRequest, actorId: randomUUID() })).rejects.toMatchObject({
        response: { code: 'AI_COMMAND_CONFLICT' },
      });
      await expect(repository.findById(foreignId, winner.id)).resolves.toBeNull();

      const claimed = await Promise.all([repository.claim(winner), repository.claim(winner)]);
      expect(claimed.filter(({ claimed }) => claimed)).toHaveLength(1);
      const oldWindow = new Date('2020-01-01T00:00:00Z');
      await prisma.aIExecution.update({ where: { id: winner.id }, data: {
        createdAt: oldWindow, expiresAt: oldWindow, dispatchedAt: oldWindow,
      } });
      expect(await repository.refresh(organizationId, winner.id)).toMatchObject({ status: 'UNKNOWN', costUsd: null });
      await expect(repository.reserve(makeRequest('IMAGE'))).rejects.toMatchObject({ response: { code: 'AI_BUDGET_EXCEEDED' } });
      expect((await repository.claim(winner)).claimed).toBe(false);
      expect((await repository.releaseUndispatched(winner, 'PROVIDER_ERROR')).status).toBe('UNKNOWN');
      await expect(repository.markUnknown(winner, 'USAGE_MISSING', 'provider-fixture-id'))
        .resolves.toMatchObject({ status: 'UNKNOWN', providerRequestId: 'provider-fixture-id', costUsd: null });

      const receipt = {
        requestId: 'provider-fixture-id', model: winner.requestedModel, costUsd: '0.0150000002',
        inputTokens: 13, outputTokens: 11,
      };
      const [settled, repeat] = await Promise.all([repository.settle(winner, receipt), repository.settle(winner, receipt)]);
      expect(settled.status).toBe('SETTLED');
      expect(settled.costUsd?.toString()).toBe('0.0150000002');
      expect(repeat.id).toBe(settled.id);
      expect(await prisma.aISpendLog.count({ where: { organizationId } })).toBe(1);
      await expect(repository.settle(winner, { ...receipt, costUsd: '0.025' })).rejects.toMatchObject({
        response: { code: 'AI_PROVIDER_RECEIPT_CONFLICT' },
      });

      const image = (await repository.reserve(makeRequest('IMAGE'))).execution;
      await prisma.aIOrgProviderConfig.update({ where: { id: config.id }, data: { enabled: false } });
      expect(await repository.claim(image)).toMatchObject({
        claimed: false, execution: { status: 'NOT_EXECUTED', outcomeCode: 'AI_CONFIGURATION_CHANGED' },
      });
      await expect(repository.reserve(makeRequest('TEXT'))).rejects.toMatchObject({
        response: { code: 'AI_CONFIGURATION_CHANGED' },
      });
    } finally {
      await prisma.aISpendLog.deleteMany({ where: { organizationId } });
      await prisma.organization.deleteMany({ where: { id: { in: [organizationId, foreignId] } } });
      await prisma.$disconnect();
    }
  });
});
