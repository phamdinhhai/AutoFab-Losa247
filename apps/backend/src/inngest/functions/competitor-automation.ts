import { isMarketingCore } from '@postmill-ai/nestjs-libraries/feature-flags/product-profile';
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
    async ({ event, step }) =>
      trackRun(step, runRepo, 'competitor-source-sync-sweep', async () => {
        if (event.ts === undefined || !Number.isFinite(event.ts)) return { sourcesQueued: 0 };

        const occurrence = new Date(event.ts);
        occurrence.setUTCMinutes(occurrence.getUTCMinutes() < 30 ? 0 : 30, 0, 0);
        const scheduledAt = occurrence.toISOString();
        const candidates = await step.run('get-due-auto-sync-sources', () =>
          activity.getDueAutoSyncSources(),
        );
        // A delayed sweep must not include sources that became due after its tick.
        const dueSources = candidates.filter((source) => {
          if (!source.lastSyncedAt) return true;
          const intervalMs = Math.max(source.syncIntervalMinutes || 360, 15) * 60_000;
          return occurrence.getTime() - new Date(source.lastSyncedAt).getTime() >= intervalMs;
        });
        if (dueSources.length > 0) {
          await step.sendEvent(
            'fan-out-competitor-source-sync',
            dueSources.map((src) => ({
              id: `competitor-sync:${src.organizationId}:${src.id}:${scheduledAt}`,
              name: 'competitor/sync-source' as const,
              data: {
                organizationId: src.organizationId,
                sourceId: src.id,
                scheduledAt,
                sourceRevision: new Date(src.updatedAt).toISOString(),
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
      const { organizationId, sourceId, scheduledAt, sourceRevision } = event.data;
      if (!scheduledAt || !sourceRevision) {
        if (isMarketingCore() || !event.id) {
          return { status: 'skipped', warning: 'Queued source sync has no schedule revision.' };
        }
        return step.run('sync-competitor-source-' + sourceId, () =>
          activity.syncSource(organizationId, sourceId, { key: 'legacy-event:' + event.id }),
        );
      }

      const occurrence = new Date(scheduledAt);
      const revision = new Date(sourceRevision);
      if (!Number.isFinite(occurrence.getTime()) || !Number.isFinite(revision.getTime())) {
        return { status: 'skipped', warning: 'Queued source sync has an invalid schedule revision.' };
      }
      return step.run('sync-competitor-source-' + sourceId, () =>
        activity.syncSource(organizationId, sourceId, {
          key: 'scheduled:' + occurrence.toISOString(),
          schedule: { occurrence, sourceRevision: revision },
        }),
      );
    },
  );

/**
 * Check active content rules against the minute that triggered the sweep.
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
      triggers: [{ cron: 'TZ=UTC * * * * *' }],
    },
    async ({ event, step }) =>
      trackRun(step, runRepo, 'competitor-automation-sweep', async () => {
        const { rules, scheduledAt } = await step.run('get-due-rules', async () => {
          const minute = new Date(event.ts ?? Date.now());
          minute.setUTCSeconds(0, 0);
          return { rules: await activity.getDueRules(minute), scheduledAt: minute.toISOString() };
        });
        if (rules.length > 0) {
          await step.sendEvent(
            'fan-out-competitor-rules',
            rules.map((rule) => ({
              id: `competitor-rule:${rule.organizationId}:${rule.id}:${scheduledAt}`,
              name: 'competitor/run-rule' as const,
              data: {
                organizationId: rule.organizationId,
                ruleId: rule.id,
                scheduledAt,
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
      const { organizationId, ruleId, scheduledAt } = event.data;
      return step.run(`run-competitor-rule-${ruleId}`, () =>
        activity.runRule(organizationId, ruleId, scheduledAt ?? null),
      );
    },
  );
