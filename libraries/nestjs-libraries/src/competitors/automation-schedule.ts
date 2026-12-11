import { Cron } from 'croner';

export const DEFAULT_AUTOMATION_SCHEDULE = '0 */6 * * *';

function parseSchedule(expression: string) {
  const pattern = expression.trim();
  if (pattern.split(/\s+/).length !== 5) {
    throw new Error('Expected five cron fields');
  }
  return new Cron(pattern, { mode: '5-part', timezone: 'UTC' });
}

export function matchesAutomationSchedule(expression: string, minute: Date) {
  try {
    return parseSchedule(expression).match(minute);
  } catch {
    // Old rows were stored without validating their cron expression.
    return false;
  }
}

export function normalizeAutomationSchedule(expression: string) {
  const normalized = expression.trim().replace(/\s+/g, ' ');
  parseSchedule(normalized);
  return normalized;
}
