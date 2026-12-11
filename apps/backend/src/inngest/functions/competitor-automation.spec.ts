import { expect, it, vi } from 'vitest';

vi.mock('@postmill-ai/nestjs-libraries/inngest/inngest.client', () => ({
  inngest: { createFunction: vi.fn() },
}));

import { inngest } from '@postmill-ai/nestjs-libraries/inngest/inngest.client';
import { createCompetitorAutomationSweep } from './competitor-automation';
import { captureFunctionHandler, createMockStep } from '../test/step.mock';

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
