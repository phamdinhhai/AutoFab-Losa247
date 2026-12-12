import { inngest } from '@postmill-ai/nestjs-libraries/inngest/inngest.client';
import { DriveSnapshotActivity } from '@postmill-ai/nestjs-libraries/inngest/activities/drive-snapshot.activity';
import { InngestRunService } from '@postmill-ai/nestjs-libraries/inngest/inngest-run.service';
import { trackRun } from './track-run';

export const createDriveSnapshotSweep = (activity: DriveSnapshotActivity, runService: InngestRunService) =>
  inngest.createFunction(
    { id: 'drive-snapshot-sweep', concurrency: 1, triggers: [{ cron: 'TZ=UTC */2 * * * *' }] },
    async ({ step }) => trackRun(step, runService, 'drive-snapshot-sweep', async () => {
      await step.run('project-pending', () => activity.projectPending());
    }),
  );
