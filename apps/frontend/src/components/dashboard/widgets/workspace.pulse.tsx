'use client';

import { FC } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { isMarketingCoreNavigation } from '@postmill-ai/frontend/components/layout/top.menu';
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
  const user = useUser();
  const marketingCore = isMarketingCoreNavigation(user?.productProfile);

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
  }>(
    canReadPosts
      ? marketingCore
        ? '/content-drafts/reviews?status=PENDING&page=0'
        : '/posts/approvals?status=pending'
      : null,
    fetchJson,
  );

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
  const configuredSourcesCount = Array.isArray(sourcesData) ? sourcesData.length : 0;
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
          tone={
            opsFetchError || totalOpsAlerts > 0
              ? 'danger'
              : configuredSourcesCount === 0
                ? 'default'
                : 'success'
          }
          hint={
            opsFetchError
              ? t('pulse_load_failed', 'Failed to load data — open to retry')
              : totalOpsAlerts > 0
                ? t('pulse_check_alerts', 'Inspect expired connections or errors')
                : configuredSourcesCount === 0
                  ? t('pulse_no_sources_yet', 'No sources configured yet')
                  : t('pulse_systems_healthy', 'All configured sources healthy')
          }
          href={sourceIssues > 0 ? '/integrations-hub' : configuredSourcesCount === 0 ? '/competitors?tab=sources' : '/automation'}
          loading={sourcesLoading}
        />
      </div>

      <div className="grid grid-cols-1 gap-[14px] lg:grid-cols-12">
        {/* Actionable Attention List (Google Workspace pattern) */}
        <div className="lg:col-span-7 flex flex-col gap-[10px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[18px]">
          <div className="flex items-center justify-between gap-[8px]">
            <h3 className="text-[15px] font-[600] text-textColor">
              {t('pulse_needs_attention', 'Needs your attention')}
            </h3>
            <Link
              href="/approvals"
              className="text-[12px] font-[600] text-btnPrimaryAccent hover:underline"
            >
              {t('view_all', 'View all')}
            </Link>
          </div>
          <div className="flex flex-col divide-y divide-newTableBorder">
            <Link
              href="/approvals"
              className="flex items-center justify-between gap-[12px] py-[10px] hover:bg-boxHover/50 rounded-[8px] px-[8px] -mx-[8px] transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-[600] text-textColor">
                  {approvalsError
                    ? t('pulse_load_failed', 'Failed to load data — open to retry')
                    : pendingApprovals > 0
                      ? t('pulse_action_approvals_pending', `${pendingApprovals} draft(s) awaiting approval`)
                      : t('pulse_action_approvals_clear', 'Approval queue is up to date')}
                </div>
                <div className="text-[12px] text-newTableText">
                  {t('approvals', 'Approval Center')}
                </div>
              </div>
              <span className="text-newTableText text-[14px]">›</span>
            </Link>
            <Link
              href="/competitors"
              className="flex items-center justify-between gap-[12px] py-[10px] hover:bg-boxHover/50 rounded-[8px] px-[8px] -mx-[8px] transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-[600] text-textColor">
                  {itemsError
                    ? t('pulse_load_failed', 'Failed to load data — open to retry')
                    : highScoreCount > 0
                      ? t('pulse_action_research_ready', `${highScoreCount} high-scoring content opportunity(ies)`)
                      : t('pulse_open_intelligence', 'Explore research & ads')}
                </div>
                <div className="text-[12px] text-newTableText">
                  {t('competitors', 'Market Intelligence')}
                </div>
              </div>
              <span className="text-newTableText text-[14px]">›</span>
            </Link>
            <Link
              href={sourceIssues > 0 ? '/integrations-hub' : '/automation'}
              className="flex items-center justify-between gap-[12px] py-[10px] hover:bg-boxHover/50 rounded-[8px] px-[8px] -mx-[8px] transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-[600] text-textColor">
                  {opsFetchError
                    ? t('pulse_load_failed', 'Failed to load data — open to retry')
                    : totalOpsAlerts > 0
                      ? t('pulse_action_check_connections', `${totalOpsAlerts} connection or sync alert(s) need review`)
                      : configuredSourcesCount === 0
                        ? t('pulse_no_sources_yet', 'No sources configured yet')
                        : t('pulse_systems_healthy', 'All configured sources healthy')}
                </div>
                <div className="text-[12px] text-newTableText">
                  {t('nav_integrations', 'Integration Center')}
                </div>
              </div>
              <span className="text-newTableText text-[14px]">›</span>
            </Link>
          </div>
        </div>

        {/* AI Marketing Assistant Launcher */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-[12px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[18px]">
          <div className="flex flex-col gap-[6px]">
            <div className="flex items-center justify-between gap-[8px]">
              <h3 className="text-[15px] font-[600] text-textColor">
                {t('pulse_ai_assistant_title', 'AI Marketing Assistant')}
              </h3>
              <span className="rounded-full bg-boxFocused px-[10px] py-[2px] text-[11px] font-[600] text-textItemFocused">
                Losa247 AI
              </span>
            </div>
            <p className="text-[13px] text-newTableText leading-relaxed">
              {roleFocusHint}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <Link
              href="/studio"
              className="inline-flex h-[38px] items-center gap-[6px] rounded-full bg-btnPrimary px-[16px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover transition-colors"
            >
              + {t('nav_ai_studio', 'AI Content Studio')}
            </Link>
            <Link
              href="/competitors"
              className="inline-flex h-[38px] items-center gap-[6px] rounded-full border border-newTableBorder bg-newBgColor px-[14px] text-[13px] font-[500] text-textColor hover:bg-boxHover transition-colors"
            >
              {t('competitors', 'Market Intelligence')}
            </Link>
            {isAdmin && (
              <Link
                href="/integrations-hub"
                className="inline-flex h-[38px] items-center gap-[6px] rounded-full border border-newTableBorder bg-newBgColor px-[14px] text-[13px] font-[500] text-textColor hover:bg-boxHover transition-colors"
              >
                {t('nav_integrations', 'Integration Center')}
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
