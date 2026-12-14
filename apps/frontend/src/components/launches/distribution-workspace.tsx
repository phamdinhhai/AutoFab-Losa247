'use client';

import { FC, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { isMarketingCoreNavigation } from '@postmill-ai/frontend/components/layout/top.menu';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { OverflowTabs } from '@postmill-ai/frontend/components/ui/overflow-tabs';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import {
  type DraftReview,
  useDraftReviews,
} from '@postmill-ai/frontend/components/studio/draft-review-panel';
import {
  type GroupTargetRecord,
  useGroupDistributionQueue,
  useGroupTargets,
} from '@postmill-ai/frontend/components/competitors/use-competitors';
import { LaunchesComponent } from './launches.component';

dayjs.extend(utc);
dayjs.extend(timezone);

const VN_TZ = 'Asia/Ho_Chi_Minh';

type DistributionTab = 'calendar' | 'ready' | 'groups' | 'history';

export const DistributionWorkspace: FC = () => {
  const user = useUser();
  const marketingCore = isMarketingCoreNavigation(user?.productProfile);
  if (!marketingCore) {
    return <LaunchesComponent />;
  }
  return <MarketingCoreDistributionWorkspace />;
};

const MarketingCoreDistributionWorkspace: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const permissions = usePermissions();
  const searchParams = useSearchParams();

  const canCreate = permissions.hasPermission('posts', 'create');
  const canUpdate = permissions.hasPermission('posts', 'update');
  const canManage = permissions.hasPermission('posts', 'manage');
  const canDelete = permissions.hasPermission('posts', 'delete');

  const [tab, setTab] = useState<DistributionTab>('calendar');
  const [feedback, setFeedback] = useState<{ err: boolean; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Group target form state
  const [editingGroup, setEditingGroup] = useState<GroupTargetRecord | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupUrl, setGroupUrl] = useState('');
  const [groupCategory, setGroupCategory] = useState('');
  const [groupNotes, setGroupNotes] = useState('');
  const [reconcileUrls, setReconcileUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const qTab = searchParams.get('tab');
    if (qTab === 'calendar' || qTab === 'ready' || qTab === 'groups' || qTab === 'history') {
      setTab(qTab);
    }
  }, [searchParams]);

  const {
    data: approvedData,
    isLoading: approvedLoading,
    mutate: mutateApproved,
  } = useDraftReviews(null, 0, 'APPROVED', true, 'PACKAGE');

  const { data: groupTargets, mutate: mutateTargets } = useGroupTargets();
  const { data: groupQueue, mutate: mutateQueue } = useGroupDistributionQueue();

  const { data: approvedLegacyPosts } = useSWR<{
    items?: Array<{ id: string; content: string; integration?: { name: string } }>;
  }>(tab === 'groups' ? '/posts/approvals?status=approved' : null, async (url: string) => {
    const res = await fetch(url);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { items: [] };
    return body;
  });

  const [assignPostId, setAssignPostId] = useState('');
  const [assignTargetId, setAssignTargetId] = useState('');

  const approvedReviews: DraftReview[] = useMemo(
    () => approvedData?.items || [],
    [approvedData],
  );

  const readyToPublish = useMemo(
    () =>
      approvedReviews.filter(
        (r) => !r.receipt || r.receipt.status === 'CANCELLED_STALE',
      ),
    [approvedReviews],
  );

  const scheduledOrPublished = useMemo(
    () =>
      approvedReviews.filter(
        (r) => Boolean(r.receipt && r.receipt.status !== 'CANCELLED_STALE'),
      ),
    [approvedReviews],
  );

  const receiptItems = useMemo(
    () => approvedReviews.filter((r) => Boolean(r.receipt)),
    [approvedReviews],
  );

  const resetGroupForm = () => {
    setEditingGroup(null);
    setGroupName('');
    setGroupUrl('');
    setGroupCategory('');
    setGroupNotes('');
  };

  const handleSaveGroupTarget = async () => {
    if (!groupName.trim() || !groupUrl.trim()) {
      setFeedback({ err: true, text: t('group_dist_name_url_required', 'Enter group name and URL.') });
      return;
    }
    setBusyId('save-group');
    setFeedback(null);
    try {
      const endpoint = editingGroup
        ? `/group-distribution/targets/${encodeURIComponent(editingGroup.id)}`
        : '/group-distribution/targets';
      const res = await fetch(endpoint, {
        method: editingGroup ? 'PUT' : 'POST',
        body: JSON.stringify({
          name: groupName.trim(),
          groupUrl: groupUrl.trim(),
          category: groupCategory.trim() || undefined,
          notes: groupNotes.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((body as { message?: string })?.message || `HTTP ${res.status}`);
      }
      resetGroupForm();
      await mutateTargets();
      setFeedback({ err: false, text: t('group_dist_target_saved', 'Facebook Group target saved.') });
    } catch (err: any) {
      setFeedback({ err: true, text: err?.message || t('group_dist_save_failed', 'Could not save Group target.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteGroupTarget = async (id: string) => {
    setBusyId(`del-group-${id}`);
    try {
      const res = await fetch(`/group-distribution/targets/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await mutateTargets();
      setFeedback({ err: false, text: t('group_dist_target_deleted', 'Facebook Group target removed.') });
    } catch (err: any) {
      setFeedback({ err: true, text: err?.message || t('delete_failed', 'Delete failed') });
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignLegacyPost = async () => {
    const postId = assignPostId || approvedLegacyPosts?.items?.[0]?.id;
    const targetId = assignTargetId || groupTargets?.[0]?.id;
    if (!postId || !targetId) return;
    setBusyId('assign-group');
    try {
      const res = await fetch('/group-distribution/assign', {
        method: 'POST',
        body: JSON.stringify({ postId, targetId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((body as { message?: string })?.message || `HTTP ${res.status}`);
      await mutateQueue();
      setFeedback({ err: false, text: t('group_dist_assigned_ok', 'Assigned approved post to Facebook Group queue.') });
    } catch (err: any) {
      setFeedback({ err: true, text: err?.message || t('group_dist_assign_failed', 'Assignment failed') });
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkQueueStatus = async (id: string, status: 'SHARED' | 'SKIPPED') => {
    setBusyId(`queue-${id}`);
    try {
      const res = await fetch(`/group-distribution/queue/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await mutateQueue();
      setFeedback({ err: false, text: t('group_dist_status_updated', 'Distribution status updated.') });
    } catch (err: any) {
      setFeedback({ err: true, text: err?.message || t('workspace_update_failed', 'Update failed') });
    } finally {
      setBusyId(null);
    }
  };

  const handleReconcileUnknown = async (review: DraftReview) => {
    const url = (reconcileUrls[review.id] || '').trim();
    if (!url) {
      setFeedback({
        err: true,
        text: t('distribution_reconcile_url_required', 'Enter the verified published Facebook URL to reconcile.'),
      });
      return;
    }
    setBusyId(`reconcile-${review.id}`);
    setFeedback(null);
    try {
      const res = await fetch(
        `/content-drafts/${encodeURIComponent(review.draftId)}/reviews/${encodeURIComponent(review.id)}/manual-receipt`,
        {
          method: 'POST',
          body: JSON.stringify({
            commandId: `reconcile-${review.id.slice(0, 12)}-${Date.now()}`,
            url,
          }),
        },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((body as { message?: string })?.message || `HTTP ${res.status}`);
      await mutateApproved();
      setFeedback({
        err: false,
        text: t('distribution_reconcile_ok', 'Reconciled publication receipt with verified URL.'),
      });
    } catch (err: any) {
      setFeedback({
        err: true,
        text: err?.message || t('distribution_reconcile_failed', 'Could not reconcile publication receipt.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const tabs = [
    { key: 'calendar', label: t('dist_tab_calendar', 'Page Publication Calendar') },
    { key: 'ready', label: `${t('dist_tab_ready', 'Ready to Publish')} (${readyToPublish.length})` },
    { key: 'groups', label: t('competitors_tab_groups', 'Community Distribution') },
    { key: 'history', label: `${t('dist_tab_receipts', 'Receipts & Reconciliation')} (${receiptItems.length})` },
  ];

  return (
    <div className="flex flex-col flex-1 min-w-0">
      <div className="flex flex-col gap-[12px] px-[16px] lg:px-[24px] pt-[16px] pb-[8px]">
        <PageHeader
          title={t('dist_workspace_title', 'Calendar & Distribution')}
          description={t(
            'dist_workspace_desc',
            'Separate production deadlines from actual publication schedules. Publish approved packages to Facebook Pages, track receipts, and coordinate human-assisted Group sharing.',
          )}
          action={
            <div className="flex items-center gap-[8px]">
              <Link
                href="/approvals"
                className="inline-flex h-[36px] items-center rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[12px] text-[12px] font-[600] text-textColor hover:bg-boxHover"
              >
                {t('approvals', 'Approval Center')}
              </Link>
              <Link
                href="/studio"
                className="inline-flex h-[36px] items-center rounded-[8px] bg-btnPrimary px-[14px] text-[12px] font-[600] text-white hover:bg-btnPrimaryHover"
              >
                + {t('new_post', 'New Post')}
              </Link>
            </div>
          }
        />

        {feedback && (
          <div
            role="status"
            className={`rounded-[10px] border px-[14px] py-[10px] text-[13px] ${
              feedback.err
                ? 'border-dangerText/40 bg-dangerText/10 text-dangerText'
                : 'border-positive/40 bg-positive/10 text-positive'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <OverflowTabs
          items={tabs}
          activeKey={tab}
          onSelect={(k) => setTab(k as DistributionTab)}
          variant="underline"
          semantics="tabs"
          ariaLabel={t('more_tabs', 'More tabs')}
        />
      </div>

      {tab === 'calendar' && (
        <div className="flex flex-col flex-1 min-w-0">
          {scheduledOrPublished.length > 0 && (
            <div className="px-[16px] lg:px-[24px] py-[10px]">
              <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[12px] flex flex-col gap-[8px]">
                <div className="flex items-center justify-between gap-[8px]">
                  <span className="text-[12px] font-[600] text-textColor">
                    {t('dist_approved_schedule_strip', 'Approved Facebook Page Schedule & Recent Publications')} (UTC+7)
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab('history')}
                    className="text-[12px] font-[600] text-btnPrimaryAccent hover:underline"
                  >
                    {t('dist_view_all_receipts', 'View all receipts →')}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-[8px] md:grid-cols-3">
                  {scheduledOrPublished.slice(0, 6).map((rev) => {
                    const rec = rev.receipt!;
                    const when = rec.scheduledAt || rec.reportedAt;
                    return (
                      <div
                        key={rev.id}
                        className="rounded-[10px] border border-newTableBorder bg-newBgColor p-[10px] flex flex-col gap-[4px]"
                      >
                        <div className="flex items-center justify-between gap-[6px]">
                          <StatusPill
                            status={
                              rec.status === 'PROVIDER_VERIFIED' || rec.status === 'MANUAL_REPORTED'
                                ? 'green'
                                : rec.status === 'SCHEDULED'
                                  ? 'blue'
                                  : 'amber'
                            }
                            label={rec.status}
                          />
                          {when && (
                            <span className="text-[11px] text-newTableText">
                              {dayjs(when).tz(VN_TZ).format('DD/MM HH:mm')}
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-textColor line-clamp-2">{rev.content}</p>
                        <Link
                          href={`/approvals?reviewId=${encodeURIComponent(rev.id)}`}
                          className="text-[11px] font-[600] text-btnPrimaryAccent hover:underline"
                        >
                          {t('dist_open_receipt_details', 'Inspect target receipt →')}
                        </Link>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          <LaunchesComponent />
        </div>
      )}

      {tab === 'ready' && (
        <div className="px-[16px] lg:px-[24px] py-[12px] flex flex-col gap-[12px]">
          {approvedLoading ? (
            <div className="h-[96px] animate-pulse rounded-[12px] bg-newBgColorInner" />
          ) : readyToPublish.length === 0 ? (
            <EmptyState
              title={t('dist_ready_empty', 'No approved packages awaiting publication')}
              description={t(
                'dist_ready_empty_desc',
                'Only final packages approved via four-eyes review in Approvals can enter the publication queue.',
              )}
            />
          ) : (
            readyToPublish.map((rev) => (
              <div
                key={rev.id}
                className="rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-[8px]">
                  <div className="flex flex-wrap items-center gap-[8px]">
                    <StatusPill status="green" label={t('approval_approved', 'Approved')} />
                    {rev.originSummary && (
                      <StatusPill status="blue" label={rev.originSummary} />
                    )}
                    <span className="text-[12px] text-newTableText">
                      Rev #{rev.revision}
                      {rev.target?.name ? ` · ${rev.target.name}` : ''}
                    </span>
                  </div>
                  <Link
                    href={`/approvals?reviewId=${encodeURIComponent(rev.id)}`}
                    className="inline-flex h-[34px] items-center rounded-full bg-btnPrimary px-[14px] text-[12px] font-[600] text-white hover:bg-btnPrimaryHover"
                  >
                    {t('dist_schedule_or_publish', 'Schedule / Publish Package →')}
                  </Link>
                </div>
                <p className="text-[13px] text-textColor whitespace-pre-wrap line-clamp-4">
                  {rev.content}
                </p>
                {rev.receipt?.status === 'CANCELLED_STALE' && (
                  <p className="text-[12px] text-dangerText">
                    {t(
                      'dist_cancelled_stale_notice',
                      'Previous scheduled dispatch was cancelled because approval or material changed. Re-verify before publishing.',
                    )}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'groups' && (
        <div className="px-[16px] lg:px-[24px] py-[12px] flex flex-col gap-[16px]">
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
            <h3 className="text-[15px] font-[600]">
              {t('group_dist_add_target', 'Add Authorized Facebook Group Target')}
            </h3>
            <p className="text-[12px] text-newTableText">
              {t(
                'group_dist_compliance_note',
                'Meta deprecated the Facebook Groups API in Graph v19.0. Manage authorized internal/partner Groups here for 1-click compliant caption copy, launch, and sharing audit.',
              )}
            </p>
            <div className="grid grid-cols-1 gap-[10px] md:grid-cols-3">
              <input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={t('group_dist_name', 'Group Name')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
              <input
                value={groupUrl}
                onChange={(e) => setGroupUrl(e.target.value)}
                placeholder="https://www.facebook.com/groups/..."
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
              <input
                value={groupCategory}
                onChange={(e) => setGroupCategory(e.target.value)}
                placeholder={t('group_dist_category', 'Category (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
              <input
                value={groupNotes}
                onChange={(e) => setGroupNotes(e.target.value)}
                placeholder={t('group_dist_notes', 'Group posting rules / tone notes (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor md:col-span-3"
              />
            </div>
            <div className="flex justify-end gap-[8px]">
              {editingGroup && (
                <Button secondary onClick={resetGroupForm}>
                  {t('cancel', 'Cancel')}
                </Button>
              )}
              <Button
                disabled={editingGroup ? !canUpdate : !canCreate}
                loading={busyId === 'save-group'}
                onClick={handleSaveGroupTarget}
              >
                {editingGroup ? t('save_changes', 'Save changes') : t('group_dist_add_btn', 'Add Group')}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-[10px] md:grid-cols-2">
            {(groupTargets || []).map((g) => (
              <div
                key={g.id}
                className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] flex items-center justify-between gap-[10px]"
              >
                <div className="min-w-0">
                  <div className="font-[600] truncate">{g.name}</div>
                  <div className="text-[12px] text-newTableText truncate">{g.groupUrl}</div>
                </div>
                <div className="flex items-center gap-[6px] shrink-0">
                  <a
                    href={g.groupUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[12px] font-[600] text-btnPrimaryAccent underline"
                  >
                    {t('open', 'Open')}
                  </a>
                  {canUpdate && (
                    <Button
                      secondary
                      onClick={() => {
                        setEditingGroup(g);
                        setGroupName(g.name);
                        setGroupUrl(g.groupUrl);
                        setGroupCategory(g.category || '');
                        setGroupNotes(g.notes || '');
                      }}
                    >
                      {t('edit', 'Edit')}
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      danger
                      loading={busyId === `del-group-${g.id}`}
                      onClick={() => handleDeleteGroupTarget(g.id)}
                    >
                      {t('delete', 'Delete')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Canonical approved packages for compliant manual Group handoff */}
          <div className="rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]">
            <h3 className="text-[15px] font-[600]">
              {t('dist_groups_approved_packages', 'Approved Packages Ready for Manual Group Sharing')}
            </h3>
            {approvedReviews.length === 0 ? (
              <p className="text-[12px] text-newTableText">
                {t('group_dist_no_approved_posts', 'No approved posts available yet')}
              </p>
            ) : (
              <div className="flex flex-col gap-[8px]">
                {approvedReviews.slice(0, 10).map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor p-[12px] flex flex-wrap items-center justify-between gap-[10px]"
                  >
                    <p className="text-[13px] text-textColor line-clamp-2 flex-1 min-w-[220px]">
                      {rev.content}
                    </p>
                    <div className="flex items-center gap-[8px]">
                      <Button
                        secondary
                        onClick={() => {
                          navigator.clipboard?.writeText(rev.content);
                          setFeedback({
                            err: false,
                            text: t('group_dist_caption_copied', 'Copied caption to clipboard.'),
                          });
                        }}
                      >
                        {t('group_dist_copy_caption', 'Copy Caption')}
                      </Button>
                      <Link
                        href={`/approvals?reviewId=${encodeURIComponent(rev.id)}`}
                        className="text-[12px] font-[600] text-btnPrimaryAccent underline"
                      >
                        {t('dist_manual_handoff_link', 'Handoff & Receipt →')}
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Existing Group Sharing Queue for native approved posts */}
          {(approvedLegacyPosts?.items?.length || 0) > 0 && (
            <div className="rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]">
              <h3 className="text-[14px] font-[600]">
                {t('group_dist_assign_title', 'Assign Approved Post to Facebook Group')}
              </h3>
              <div className="grid grid-cols-1 gap-[10px] md:grid-cols-3">
                <select
                  value={assignPostId || approvedLegacyPosts?.items?.[0]?.id || ''}
                  onChange={(e) => setAssignPostId(e.target.value)}
                  className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                >
                  {(approvedLegacyPosts?.items || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.integration?.name ? `[${p.integration.name}] ` : ''}
                      {p.content.slice(0, 70)}
                    </option>
                  ))}
                </select>
                <select
                  value={assignTargetId || groupTargets?.[0]?.id || ''}
                  onChange={(e) => setAssignTargetId(e.target.value)}
                  className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                >
                  {(groupTargets || []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <div className="flex justify-end">
                  <Button
                    loading={busyId === 'assign-group'}
                    disabled={!canUpdate || !groupTargets?.length}
                    onClick={handleAssignLegacyPost}
                  >
                    {t('group_dist_assign_btn', 'Add to Sharing Queue')}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {(groupQueue || []).length > 0 && (
            <div className="flex flex-col gap-[10px]">
              <h3 className="text-[15px] font-[600]">
                {t('group_dist_queue_title', 'Group Sharing Queue')}
              </h3>
              {(groupQueue || []).map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] flex flex-col gap-[8px]"
                >
                  <div className="flex items-center justify-between gap-[8px]">
                    <div className="font-[600]">{entry.target.name}</div>
                    <StatusPill
                      status={entry.status === 'SHARED' ? 'green' : entry.status === 'SKIPPED' ? 'red' : 'amber'}
                      label={entry.status}
                    />
                  </div>
                  <p className="text-[13px] text-newTableText whitespace-pre-line">
                    {entry.customCaption || entry.post.content}
                  </p>
                  <div className="flex flex-wrap gap-[8px]">
                    <Button
                      secondary
                      onClick={() => {
                        navigator.clipboard?.writeText(entry.customCaption || entry.post.content);
                        setFeedback({ err: false, text: t('group_dist_caption_copied', 'Copied caption to clipboard.') });
                      }}
                    >
                      {t('group_dist_copy_caption', 'Copy Caption')}
                    </Button>
                    <a
                      href={entry.target.groupUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center rounded-[8px] border border-newTableBorder px-[12px] py-[6px] text-[12px] font-[500] text-textColor hover:bg-boxHover"
                    >
                      {t('group_dist_open_group', 'Open Group')}
                    </a>
                    {entry.status === 'PENDING' && canUpdate && (
                      <>
                        <Button
                          loading={busyId === `queue-${entry.id}`}
                          onClick={() => handleMarkQueueStatus(entry.id, 'SHARED')}
                        >
                          {t('group_dist_mark_shared', 'Mark Shared')}
                        </Button>
                        <Button
                          danger
                          loading={busyId === `queue-${entry.id}`}
                          onClick={() => handleMarkQueueStatus(entry.id, 'SKIPPED')}
                        >
                          {t('skip', 'Skip')}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="px-[16px] lg:px-[24px] py-[12px] flex flex-col gap-[12px]">
          {receiptItems.length === 0 ? (
            <EmptyState
              title={t('dist_receipts_empty', 'No publication receipts recorded yet')}
              description={t(
                'dist_receipts_empty_desc',
                'Verified Facebook Page publications, scheduled dispatches, manual handoff receipts, and unknown-state reconciliations appear here.',
              )}
            />
          ) : (
            receiptItems.map((rev) => {
              const rec = rev.receipt!;
              const isUnknown = rec.status === 'UNKNOWN';
              return (
                <div
                  key={rev.id}
                  className="rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-[8px]">
                    <div className="flex flex-wrap items-center gap-[8px]">
                      <StatusPill
                        status={
                          rec.status === 'PROVIDER_VERIFIED' || rec.status === 'MANUAL_REPORTED'
                            ? 'green'
                            : rec.status === 'SCHEDULED'
                              ? 'blue'
                              : isUnknown
                                ? 'amber'
                                : 'red'
                        }
                        label={rec.status}
                      />
                      <span className="text-[12px] text-newTableText">
                        Rev #{rev.revision}
                        {rec.scheduledAt
                          ? ` · ${dayjs(rec.scheduledAt).tz(VN_TZ).format('DD/MM/YYYY HH:mm')} (UTC+7)`
                          : rec.reportedAt
                            ? ` · ${dayjs(rec.reportedAt).tz(VN_TZ).format('DD/MM/YYYY HH:mm')} (UTC+7)`
                            : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-[10px]">
                      {rec.url && (
                        <a
                          href={rec.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[12px] font-[600] text-btnPrimaryAccent underline"
                        >
                          {t('library_view_published', 'View Published Post →')}
                        </a>
                      )}
                      <Link
                        href={`/approvals?reviewId=${encodeURIComponent(rev.id)}`}
                        className="text-[12px] text-newTableText hover:text-textColor underline"
                      >
                        {t('details', 'Details')}
                      </Link>
                    </div>
                  </div>
                  <p className="text-[13px] text-textColor line-clamp-3">{rev.content}</p>
                  {Array.isArray(rec.pageReceipts) && rec.pageReceipts.length > 0 && (
                    <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2">
                      {rec.pageReceipts.map((pr, idx) => (
                        <div
                          key={`${pr.channelId}-${idx}`}
                          className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[6px] text-[12px] flex items-center justify-between gap-[6px]"
                        >
                          <span className="truncate font-[500]">{pr.pageName || pr.pageId}</span>
                          <span className="shrink-0 text-[11px] font-mono text-newTableText">
                            {pr.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {isUnknown && canManage && (
                    <div className="flex flex-wrap items-center gap-[8px] pt-[8px] border-t border-newTableBorder/60">
                      <input
                        value={reconcileUrls[rev.id] || ''}
                        onChange={(e) =>
                          setReconcileUrls((prev) => ({ ...prev, [rev.id]: e.target.value }))
                        }
                        placeholder={t('dist_reconcile_url_ph', 'Paste verified Facebook post URL to resolve UNKNOWN state...')}
                        className="flex-1 min-w-[220px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[6px] text-[12px] text-textColor"
                      />
                      <Button
                        secondary
                        loading={busyId === `reconcile-${rev.id}`}
                        onClick={() => handleReconcileUnknown(rev)}
                      >
                        {t('dist_reconcile_btn', 'Reconcile Receipt')}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
