import { randomUUID } from 'crypto';
import { inngest } from '@postmill-ai/nestjs-libraries/inngest/inngest.client';
import {
  competitorRunRuleEvent,
  competitorSyncSourceEvent,
} from '@postmill-ai/nestjs-libraries/inngest/inngest.types';
import { CompetitorAutomationActivity } from '@postmill-ai/nestjs-libraries/inngest/activities/competitor-automation.activity';
import { InngestRunService } from '@postmill-ai/nestjs-libraries/inngest/inngest-run.service';
import { trackRun } from './track-run';

/**
 * Independent recurring source synchronization sweep (every 30 minutes).
 * Only fans out `competitor/sync-source` for active sources with
 * `autoSyncEnabled = true`, valid authorization, and elapsed `syncIntervalMinutes`.
 */
export const createCompetitorSourceSyncSweep = (
  activity: CompetitorAutomationActivity,
  runRepo: InngestRunService,
) =>
  inngest.createFunction(
    {
      id: 'competitor-source-sync-sweep',
      concurrency: 1,
      triggers: [{ cron: 'TZ=UTC */30 * * * *' }],
    },
    async ({ step }) =>
      trackRun(step, runRepo, 'competitor-source-sync-sweep', async () => {
        const dueSources = await step.run('get-due-auto-sync-sources', () =>
          activity.getDueAutoSyncSources(),
        );
        if (dueSources.length > 0) {
          const bucket = new Date().toISOString().slice(0, 16);
          await step.sendEvent(
            'fan-out-competitor-source-sync',
            dueSources.map((src) => ({
              id: `competitor-sync:${src.organizationId}:${src.id}:${bucket}:${randomUUID()}`,
              name: 'competitor/sync-source' as const,
              data: {
                organizationId: src.organizationId,
                sourceId: src.id,
              },
            })),
          );
        }
        return { sourcesQueued: dueSources.length };
      }),
  );

export const createCompetitorSyncSource = (
  activity: CompetitorAutomationActivity,
) =>
  inngest.createFunction(
    {
      id: 'competitor-sync-source',
      concurrency: { limit: 1, key: 'event.data.sourceId' },
      triggers: [competitorSyncSourceEvent],
    },
    async ({ event, step }) => {
      const { organizationId, sourceId } = event.data;
      return step.run(`sync-competitor-source-${sourceId}`, () =>
        activity.syncSource(organizationId, sourceId),
      );
    },
  );

/**
 * Hourly cron sweep for recurring content generation rules (`ContentAutomationRule`).
 * Separate from source synchronization so operators can run acquisition without
 * generating drafts, or generate drafts from clipped/imported + synced content.
 */
export const createCompetitorAutomationSweep = (
  activity: CompetitorAutomationActivity,
  runRepo: InngestRunService,
) =>
  inngest.createFunction(
    {
      id: 'competitor-automation-sweep',
      concurrency: 1,
      triggers: [{ cron: 'TZ=UTC 0 * * * *' }],
    },
    async ({ step }) =>
      trackRun(step, runRepo, 'competitor-automation-sweep', async () => {
        const rules = await step.run('get-active-rules', () =>
          activity.getActiveRules(),
        );
        if (rules.length > 0) {
          const runBucket = new Date().toISOString().slice(0, 13);
          await step.sendEvent(
            'fan-out-competitor-rules',
            rules.map((rule) => ({
              id: `competitor-rule:${rule.organizationId}:${rule.id}:${runBucket}:${randomUUID()}`,
              name: 'competitor/run-rule' as const,
              data: {
                organizationId: rule.organizationId,
                ruleId: rule.id,
              },
            })),
          );
        }
        return { rulesQueued: rules.length };
      }),
  );

export const createCompetitorRunRule = (
  activity: CompetitorAutomationActivity,
) =>
  inngest.createFunction(
    {
      id: 'competitor-run-rule',
      concurrency: { limit: 1, key: 'event.data.ruleId' },
      triggers: [competitorRunRuleEvent],
    },
    async ({ event, step }) => {
      const { organizationId, ruleId } = event.data;
      return step.run(`run-competitor-rule-${ruleId}`, () =>
        activity.runRule(organizationId, ruleId),
      );
    },
  );
