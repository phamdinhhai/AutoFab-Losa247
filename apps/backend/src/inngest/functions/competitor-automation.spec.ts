import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@postmill-ai/nestjs-libraries/inngest/inngest.client', () => ({
  inngest: { createFunction: vi.fn() },
}));

import { inngest } from '@postmill-ai/nestjs-libraries/inngest/inngest.client';
import {
  createCompetitorAutomationSweep,
  createCompetitorSourceSyncSweep,
  createCompetitorSyncSource,
} from './competitor-automation';
import { captureFunctionHandler, createMockStep } from '../test/step.mock';

afterEach(() => vi.unstubAllEnvs());

it('uses the UTC sweep occurrence for source eligibility and stable event IDs', async () => {
  const getHandler = captureFunctionHandler(vi.mocked(inngest.createFunction));
  const getDueAutoSyncSources = vi.fn().mockResolvedValue([
    { id: 'due', organizationId: 'org', lastSyncedAt: null, syncIntervalMinutes: 30, updatedAt: '2026-12-10T00:00:00.000Z' },
    {
      id: 'later', organizationId: 'org', lastSyncedAt: '2026-12-11T02:00:01.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
      syncIntervalMinutes: 30,
    },
  ]);
  createCompetitorSourceSyncSweep({ getDueAutoSyncSources } as any, {
    recordStart: vi.fn(),
    recordComplete: vi.fn(),
    recordFailed: vi.fn(),
  } as any);

  const ts = Date.parse('2026-12-11T02:30:10.456Z');
  const step = createMockStep();
  await getHandler()({ event: { ts }, step });
  expect(step.sendEvent).toHaveBeenCalledWith('fan-out-competitor-source-sync', [{
    id: 'competitor-sync:org:due:2026-12-11T02:30:00.000Z',
    name: 'competitor/sync-source',
    data: {
      organizationId: 'org',
      sourceId: 'due',
      scheduledAt: '2026-12-11T02:30:00.000Z',
      sourceRevision: '2026-12-10T00:00:00.000Z',
    },
  }]);

  const replay = createMockStep();
  await getHandler()({ event: { ts }, step: replay });
  expect(replay.sendEvent.mock.calls).toEqual(step.sendEvent.mock.calls);

  const next = createMockStep();
  await getHandler()({ event: { ts: ts + 30 * 60_000 }, step: next });
  expect(next.sendEvent).toHaveBeenCalledWith('fan-out-competitor-source-sync', [
    expect.objectContaining({ id: 'competitor-sync:org:due:2026-12-11T03:00:00.000Z' }),
    expect.objectContaining({ id: 'competitor-sync:org:later:2026-12-11T03:00:00.000Z' }),
  ]);
});

it('fans out once per rule and scheduled minute, using the trigger timestamp on replay', async () => {
  const getHandler = captureFunctionHandler(vi.mocked(inngest.createFunction));
  const getDueRules = vi.fn().mockResolvedValue([{ id: 'rule', organizationId: 'org' }]);
  createCompetitorAutomationSweep({ getDueRules } as any, {
    recordStart: vi.fn(),
    recordComplete: vi.fn(),
    recordFailed: vi.fn(),
  } as any);
  expect(inngest.createFunction).toHaveBeenCalledWith(
    expect.objectContaining({ triggers: [{ cron: 'TZ=UTC * * * * *' }] }),
    expect.any(Function),
  );

  const ts = Date.parse('2026-12-11T02:15:09.123Z');
  const event = { ts };
  const step = createMockStep();
  await getHandler()({ event, step });
  const replay = createMockStep();
  await getHandler()({ event, step: replay });
  expect(getDueRules).toHaveBeenCalledWith(new Date('2026-12-11T02:15:00.000Z'));
  expect(replay.sendEvent.mock.calls).toEqual(step.sendEvent.mock.calls);
  expect(step.sendEvent).toHaveBeenCalledWith('fan-out-competitor-rules', [{
    id: 'competitor-rule:org:rule:2026-12-11T02:15:00.000Z',
    name: 'competitor/run-rule',
    data: { organizationId: 'org', ruleId: 'rule', scheduledAt: '2026-12-11T02:15:00.000Z' },
  }]);

  const next = createMockStep();
  await getHandler()({ event: { ts: ts + 60_000 }, step: next });
  expect(next.sendEvent.mock.calls).not.toEqual(step.sendEvent.mock.calls);
});


it('keeps the occurrence key stable across workers and skips unfenced entries in Marketing Core', async () => {
  vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
  const getHandler = captureFunctionHandler(vi.mocked(inngest.createFunction));
  const syncSource = vi.fn().mockResolvedValue({ status: 'success' });
  createCompetitorSyncSource({ syncSource } as any);
  const data = {
    organizationId: 'org',
    sourceId: 'source',
    scheduledAt: '2026-12-11T02:30:00.000Z',
    sourceRevision: '2026-12-10T00:00:00.000Z',
  };
  await getHandler()({ event: { data }, step: createMockStep() });
  await getHandler()({ event: { data }, step: createMockStep() });
  expect(syncSource.mock.calls[0]).toEqual(syncSource.mock.calls[1]);
  expect(syncSource).toHaveBeenCalledWith('org', 'source', {
    key: 'scheduled:2026-12-11T02:30:00.000Z',
    schedule: { occurrence: new Date(data.scheduledAt), sourceRevision: new Date(data.sourceRevision) },
  });

  const { organizationId, sourceId } = data;
  await expect(getHandler()({
    event: { id: 'prior-legacy-queue-id', data: { organizationId, sourceId } },
    step: createMockStep(),
  })).resolves.toMatchObject({ status: 'skipped' });
  expect(syncSource).toHaveBeenCalledTimes(2);
});
