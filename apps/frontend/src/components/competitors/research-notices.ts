import type { useT } from '@postmill-ai/react/translation/get.transation.service.client';

type Translate = ReturnType<typeof useT>;

export function sourceCredentialLabel(t: Translate, status?: string | null) {
  switch (status) {
    case 'CONNECTED': return t('competitors_auth_connected', 'Connected');
    case 'EXPIRED': return t('competitors_auth_expired', 'Expired');
    case 'REVOKED': return t('competitors_auth_revoked', 'Revoked');
    case 'ERROR': return t('competitors_auth_error', 'Needs attention');
    default: return t('competitors_auth_none', 'No auth needed');
  }
}

export function sourceAuthorizationLabel(t: Translate, status?: string | null) {
  switch (status) {
    case 'AUTHORIZED': return t('competitors_authz_authorized', 'Authorized');
    case 'SUSPENDED': return t('competitors_authz_suspended', 'Suspended');
    default: return t('competitors_authz_pending', 'Pending approval');
  }
}

export function researchErrorMessage(t: Translate, message: unknown) {
  switch (message) {
    case 'The collector is unavailable. Ask an administrator to check the collector service and configuration.':
      return t('research_error_collector_unavailable', message);
    case 'Enter a Meta Ad Library search keyword or Facebook Page ID.':
      return t('research_error_meta_keyword', message);
    case 'The source did not respond in time. Try again later.':
      return t('research_error_source_timeout', message);
    case 'Could not access the source. Check its URL, visibility, and credentials.':
      return t('research_error_source_access', message);
    case 'Public Facebook Page could not be resolved. Check its visibility or provide its numeric Page ID.':
      return t('research_error_facebook_page_unresolved', message);
    case 'Source must be active and explicitly AUTHORIZED before external access.':
      return t('research_error_source_authorization', message);
    case 'Source credentials are revoked or expired; reconnect before external access.':
    case 'Source credentials have expired; reconnect before external access.':
      return t('research_error_source_credentials', 'Source credentials expired or were revoked. Reconnect the source.');
    case 'Enter a valid five-field cron schedule in UTC.':
      return t('research_error_schedule', message);
    case 'Community sharing requires current approved material and an unchanged approved caption':
      return t('research_error_approved_caption', message);
    default:
      return typeof message === 'string' ? message : null;
  }
}

export function researchSyncNotice(
  t: Translate,
  result: { status?: string; runId?: string; warning?: string | null; inserted?: number; duplicates?: number },
) {
  if (result.status === 'unknown') {
    return t('research_sync_unknown', 'Result unknown. Reconcile run {{id}} in history before syncing again.', { id: result.runId });
  }
  if (result.status === 'running') {
    return t('research_sync_running', 'Run {{id}} is already in progress. Check history for its result.', { id: result.runId });
  }
  if (result.status === 'skipped') {
    return t('research_sync_skipped', 'The source changed or its schedule is paused. Check its settings before syncing.');
  }
  if (result.warning) {
    return t('research_sync_warning', 'Sync finished with a notice. Check the source status for details.');
  }
  return t('research_sync_complete', 'Synced {{inserted}} new items and skipped {{duplicates}} duplicates.', {
    inserted: result.inserted ?? 0,
    duplicates: result.duplicates ?? 0,
  });
}
