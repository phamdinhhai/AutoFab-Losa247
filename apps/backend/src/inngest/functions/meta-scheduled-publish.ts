import { inngest } from '@postmill-ai/nestjs-libraries/inngest/inngest.client';
import { MetaDraftPublishService } from '@postmill-ai/nestjs-libraries/integrations/meta-draft-publish.service';

export const createMetaScheduledPublish = (service: MetaDraftPublishService) =>
  inngest.createFunction(
    {
      id: 'meta-draft-review-scheduled-publish',
      retries: 1,
      triggers: [{ event: 'meta/draft-review.publish' }],
    },
    async ({ event, step }) => {
      const data = event.data as {
        organizationId: string;
        draftId: string;
        reviewId: string;
        actorId: string;
        integrationIds: string[];
        commandId: string;
        expectedMaterialHash: string;
        expectedRevision: number;
      };
      return step.run('execute-scheduled-meta-publish', () => service.executeScheduledPublish(data));
    },
  );
