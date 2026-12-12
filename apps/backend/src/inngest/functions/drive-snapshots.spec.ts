import { describe, expect, it, vi } from 'vitest';
import type { DriveSnapshotActivity } from '@postmill-ai/nestjs-libraries/inngest/activities/drive-snapshot.activity';
import type { InngestRunService } from '@postmill-ai/nestjs-libraries/inngest/inngest-run.service';
import { inngest } from '@postmill-ai/nestjs-libraries/inngest/inngest.client';
import { createDriveSnapshotSweep } from './drive-snapshots';
import { captureFunctionHandler, createMockStep } from '../test/step.mock';

vi.mock('@postmill-ai/nestjs-libraries/inngest/inngest.client', () => ({ inngest: { createFunction: vi.fn() } }));

describe('Drive snapshot sweep', () => {
  it('runs one tracked, bounded projection batch each interval', async () => {
    const handler = captureFunctionHandler(vi.mocked(inngest.createFunction));
    const activity = { projectPending: vi.fn().mockResolvedValue(undefined) };
    const runs = { recordStart: vi.fn().mockResolvedValue('started'), recordComplete: vi.fn().mockResolvedValue(undefined) };
    createDriveSnapshotSweep(activity as unknown as DriveSnapshotActivity, runs as unknown as InngestRunService);
    expect(inngest.createFunction).toHaveBeenCalledWith({
      id: 'drive-snapshot-sweep', concurrency: 1, triggers: [{ cron: 'TZ=UTC */2 * * * *' }],
    }, expect.any(Function));
    const step = createMockStep();
    await handler()({ step });
    expect(activity.projectPending).toHaveBeenCalledOnce();
    expect(step.run).toHaveBeenCalledWith('project-pending', expect.any(Function));
    expect(runs.recordComplete).toHaveBeenCalledWith('drive-snapshot-sweep', 'started');
  });
});
