'use client';

import { FC } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { WorkspaceKpiCard } from '@postmill-ai/frontend/components/ui/kpi-card';

interface WorkspacePulseProps {
  upcomingCount: number;
  summaryLoading?: boolean;
}

export const WorkspacePulse: FC<WorkspacePulseProps> = ({
  upcomingCount,
  summaryLoading,
}) => {
  const fetch = useFetch();
  const t = useT();
  const permissions = usePermissions();

  const canReadPosts =
    !permissions.isResolved || permissions.hasPermission('posts', 'read');
  const canApprove =
    !permissions.isResolved || permissions.hasPermission('posts', 'manage');
  const isAdmin = permissions.isAdmin || permissions.isOwner || permissions.isSuperAdmin;

  const fetchJson = async (url: string) => {
    const r = await fetch(url);
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      throw new Error((body as { message?: string })?.message || `HTTP ${r.status}`);
    }
    return body;
  };

  const {
    data: approvalsData,
    error: approvalsError,
    isLoading: approvalsLoading,
  } = useSWR<{
    items?: Array<{ id: string }>;
    policy?: { requirePostApproval: boolean };
  }>(canReadPosts ? '/posts/approvals?status=pending' : null, fetchJson);

  const {
    data: competitorItems,
    error: itemsError,
    isLoading: itemsLoading,
  } = useSWR<{
    total?: number;
    items?: Array<{ id: string; aiOverallScore?: number | null; status: string }>;
  }>(canReadPosts ? '/competitors/items?limit=10' : null, fetchJson);

  const {
    data: sourcesData,
    error: sourcesError,
    isLoading: sourcesLoading,
  } = useSWR<
    Array<{ id: string; authStatus: string; authorizationStatus?: string; lastSyncStatus?: string }>
  >(canReadPosts ? '/competitors/sources' : null, fetchJson);

  const { data: historyData, error: historyError } = useSWR<
    Array<{ id: string; status: string }>
  >(canReadPosts ? '/competitors/history?limit=10' : null, fetchJson);

  const pendingApprovals = Array.isArray(approvalsData?.items)
    ? approvalsData.items.length
    : 0;
  const totalInsights = competitorItems?.total ?? 0;
  const highScoreCount = (competitorItems?.items || []).filter(
    (i) => typeof i.aiOverallScore === 'number' && i.aiOverallScore >= 70,
  ).length;
  const sourceIssues = (Array.isArray(sourcesData) ? sourcesData : []).filter(
    (s) => s.authStatus === 'EXPIRED' || s.authStatus === 'ERROR' || s.lastSyncStatus === 'error',
  ).length;
  const recentErrors = (Array.isArray(historyData) ? historyData : []).filter(
    (h) => h.status === 'error',
  ).length;
  const totalOpsAlerts = sourceIssues + recentErrors;
  const opsFetchError = sourcesError || historyError;

  const roleFocusHint = isAdmin
    ? t(
        'dashboard_role_admin_hint',
        'Admin view: monitor channel connections, source authorization, and approval governance.',
      )
    : canApprove
      ? t(
          'dashboard_role_manager_hint',
          'Manager view: review pending approvals, automation runs, and 7-day publishing plan.',
        )
      : t(
          'dashboard_role_creator_hint',
          'Creator view: explore competitor insights and generate brand-aligned drafts in AI Studio.',
        );

  return (
    <div className="flex flex-col gap-[12px]">
      <div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2 lg:grid-cols-4">
        <WorkspaceKpiCard
          label={t('pulse_pending_approvals', 'Pending Approvals')}
          value={approvalsError ? '—' : pendingApprovals}
          tone={approvalsError ? 'danger' : pendingApprovals > 0 ? 'warning' : 'success'}
          hint={
            approvalsError
              ? t('pulse_load_failed', 'Failed to load data — open to retry')
              : approvalsData?.policy?.requirePostApproval
                ? t('pulse_approval_enforced', 'Mandatory approval active')
                : t('pulse_approval_queue_hint', 'Review drafts before publish')
          }
          href="/approvals"
          loading={approvalsLoading}
        />
        <WorkspaceKpiCard
          label={t('pulse_market_insights', 'Competitor Insights')}
          value={itemsError ? '—' : totalInsights}
          tone={itemsError ? 'danger' : 'ai'}
          hint={
            itemsError
              ? t('pulse_load_failed', 'Failed to load data — open to retry')
              : highScoreCount > 0
                ? t('pulse_high_score_count', `${highScoreCount} high-potential item(s)`)
                : t('pulse_open_intelligence', 'Explore research & ads')
          }
          href="/competitors"
          loading={itemsLoading}
        />
        <WorkspaceKpiCard
          label={t('pulse_upcoming_posts', 'Scheduled (7 Days)')}
          value={upcomingCount}
          tone="primary"
          hint={t('pulse_open_calendar', 'Open publishing calendar')}
          href="/posts"
          loading={summaryLoading}
        />
        <WorkspaceKpiCard
          label={t('pulse_ops_alerts', 'Source & Automation Alerts')}
          value={opsFetchError ? '—' : totalOpsAlerts}
          tone={opsFetchError || totalOpsAlerts > 0 ? 'danger' : 'success'}
          hint={
            opsFetchError
              ? t('pulse_load_failed', 'Failed to load data — open to retry')
              : totalOpsAlerts > 0
                ? t('pulse_check_alerts', 'Inspect expired connections or errors')
                : t('pulse_systems_healthy', 'All configured sources healthy')
          }
          href={sourceIssues > 0 ? '/integrations-hub' : '/automation'}
          loading={sourcesLoading}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[16px] py-[10px]">
        <span className="text-[12px] text-newTableText">{roleFocusHint}</span>
        <div className="flex flex-wrap items-center gap-[8px]">
          <Link
            href="/studio"
            className="inline-flex items-center gap-[6px] rounded-[8px] bg-ai/12 px-[10px] py-[6px] text-[12px] font-[600] text-aiAccent hover:bg-ai/20 transition-colors"
          >
            {t('nav_ai_studio', 'AI Content Studio')}
          </Link>
          <Link
            href="/competitors"
            className="inline-flex items-center gap-[6px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[6px] text-[12px] font-[500] text-textColor hover:bg-boxHover transition-colors"
          >
            {t('competitors', 'Market Intelligence')}
          </Link>
          <Link
            href="/approvals"
            className="inline-flex items-center gap-[6px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[6px] text-[12px] font-[500] text-textColor hover:bg-boxHover transition-colors"
          >
            {t('approvals', 'Approval Center')}
          </Link>
          {isAdmin && (
            <Link
              href="/integrations-hub"
              className="inline-flex items-center gap-[6px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[6px] text-[12px] font-[500] text-textColor hover:bg-boxHover transition-colors"
            >
              {t('nav_integrations', 'Integration Center')}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
