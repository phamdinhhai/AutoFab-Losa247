'use client';

import { FC, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import clsx from 'clsx';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { OverflowTabs } from '@postmill-ai/frontend/components/ui/overflow-tabs';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import { isMarketingCoreNavigation } from '@postmill-ai/frontend/components/layout/top.menu';
import { DraftReviewsWorkspace } from './draft-reviews-workspace';

interface ApprovalPolicy {
  requirePostApproval: boolean;
  allowSelfApproval: boolean;
}

interface ApprovalDraft {
  id: string;
  content: string;
  publishDate: string;
  createdById?: string | null;
  approvalStatus?: string | null;
  approvalRejectionReason?: string | null;
  approvedAt?: string | null;
  image?: string | null;
  integration?: { id: string; name: string; providerIdentifier: string };
  brand?: { id: string; name: string } | null;
  campaign?: { id: string; name: string } | null;
  competitorItem?: { id: string; title?: string | null; aiOverallScore?: number | null } | null;
}

function parseMediaPreview(rawImage?: string | null): string[] {
  if (!rawImage) return [];
  try {
    const parsed = JSON.parse(rawImage);
    if (Array.isArray(parsed)) {
      return parsed
        .map((m) => (typeof m === 'string' ? m : m?.url || m?.path))
        .filter((path): path is string => typeof path === 'string' && Boolean(path.trim()))
        .map((path) => {
          if (/^https?:\/\//i.test(path)) return path;
          const directory = process.env.NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY || 'uploads';
          const relative = path.replace(/^\/+/, '');
          return relative.startsWith(`${directory}/`) ? `/${relative}` : `/${directory}/${relative}`;
        });
    }
  } catch {
    /* ignore malformed JSON */
  }
  return [];
}

function isVideoUrl(url: string): boolean {
  return /\.(mp4|mov|webm|m4v|ogg)(\?|#|$)/i.test(url);
}

export const ApprovalsComponent: FC = () => {
  const marketingCore = isMarketingCoreNavigation(useUser()?.productProfile);
  const search = useSearchParams();
  return marketingCore && search.get('legacy') !== '1'
    ? <DraftReviewsWorkspace />
    : <NativeApprovalsComponent readOnly={marketingCore} />;
};

const NativeApprovalsComponent: FC<{ readOnly: boolean }> = ({ readOnly }) => {
  const t = useT();
  const fetch = useFetch();
  const permissions = usePermissions();
  const user = useUser();

  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data, error, isLoading, mutate } = useSWR<{ policy: ApprovalPolicy; items: ApprovalDraft[] }>(
    `/posts/approvals?status=${statusFilter}`,
    async (url: string) => {
      const r = await fetch(url);
      const body = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(
          (body as { message?: string })?.message || `Failed to load approvals (${r.status})`,
        );
      }
      return body;
    },
  );

  const canApprove = !readOnly && permissions.isResolved && permissions.hasPermission('posts', 'manage');
  const canEditPolicy = !readOnly && permissions.isResolved && permissions.hasPermission('organization', 'update');

  const filteredItems = useMemo(() => {
    const raw = data?.items || [];
    const q = search.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((item) =>
      `${item.content} ${item.integration?.name || ''} ${item.brand?.name || ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [data, search]);

  const activeDraft = useMemo(() => {
    if (filteredItems.length === 0) return null;
    return filteredItems.find((i) => i.id === selectedId) || filteredItems[0];
  }, [filteredItems, selectedId]);

  const updatePolicy = async (next: ApprovalPolicy) => {
    setBusyId('policy');
    try {
      const res = await fetch('/settings/approval-policy', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message || t('approvals_update_policy_failed', 'Could not update approval policy'));
      setFeedback({ type: 'ok', text: t('approvals_policy_saved', 'Organization approval policy updated.') });
      await mutate();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('workspace_update_failed', 'Update failed') });
    } finally {
      setBusyId(null);
    }
  };

  const handleAction = async (
    id: string,
    action: 'approve' | 'reject' | 'promote',
  ) => {
    setBusyId(`${action}-${id}`);
    try {
      const res = await fetch(`/posts/${id}/${action}`, {
        method: 'POST',
        body:
          action === 'reject'
            ? JSON.stringify({ reason: rejectReasons[id] || '' })
            : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message || t('approvals_action_failed', 'Action failed'));
      setFeedback({
        type: 'ok',
        text:
          action === 'approve'
            ? t('approvals_approved_ok', 'Draft approved.')
            : action === 'reject'
              ? t('approvals_rejected_ok', 'Draft rejected.')
              : t('approvals_promoted_ok', 'Approved draft scheduled for publishing.'),
      });
      await mutate();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('approvals_action_failed', 'Action failed') });
    } finally {
      setBusyId(null);
    }
  };

  const tabs = [
    { key: 'pending', label: t('approvals_tab_pending', 'Pending Review') },
    { key: 'approved', label: t('approvals_tab_approved', 'Approved') },
    { key: 'rejected', label: t('approvals_tab_rejected', 'Rejected') },
    { key: 'all', label: t('approvals_tab_all', 'All Drafts') },
  ];

  const policy = data?.policy || {
    requirePostApproval: false,
    allowSelfApproval: false,
  };

  const activeMedia = activeDraft ? parseMediaPreview(activeDraft.image) : [];

  return (
    <div className="flex flex-col gap-[16px] p-[16px] lg:p-[24px] text-textColor">
      <PageHeader
        title={t('approvals_title', 'Approval Center')}
        description={
          filteredItems.length > 0
            ? `${filteredItems.length} ${t('approvals_items_in_view', 'item(s) in current review queue')} · ${t(
                'approvals_description',
                'Enforce mandatory human review before scheduling or publishing any social media post.',
              )}`
            : t(
                'approvals_description',
                'Enforce mandatory human review before scheduling or publishing any social media post.',
              )
        }
        action={
          <Link
            href={readOnly ? '/approvals' : '/studio'}
            className="inline-flex h-[38px] items-center rounded-full bg-btnPrimary px-[18px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover"
          >
            {readOnly ? t('approvals_title', 'Approval Center') : '+ ' + t('nav_ai_studio', 'AI Content Studio')}
          </Link>
        }
      />

      {feedback && (
        <div
          className={`rounded-[12px] border px-[16px] py-[12px] text-[13px] ${
            feedback.type === 'err'
              ? 'border-dangerText/40 bg-dangerText/10 text-dangerText'
              : 'border-positive/40 bg-positive/10 text-positive'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-wrap items-center justify-between gap-[12px]">
        <div className="flex flex-col gap-[4px]">
          <div className="flex items-center gap-[8px]">
            <span className="text-[14px] font-[600]">
              {t('approvals_policy_title', 'Mandatory Approval Governance')}
            </span>
            <StatusPill
              status={policy.requirePostApproval ? 'green' : 'amber'}
              label={policy.requirePostApproval ? 'ENFORCED' : 'OPTIONAL'}
            />
          </div>
          <div className="text-[12px] text-newTableText">
            {policy.requirePostApproval
              ? t(
                  'approvals_policy_active',
                  'Active: Direct scheduling/publishing is blocked server-side until an approver (posts:manage) approves the draft.',
                )
              : t(
                  'approvals_policy_inactive',
                  'Optional: Enable mandatory approval to block unapproved scheduling and publishing across the organization.',
                )}
          </div>
        </div>
        {canEditPolicy && (
          <div className="flex flex-wrap items-center gap-[14px]">
            <label className="flex items-center gap-[8px] text-[13px] font-[500]">
              <input
                type="checkbox"
                checked={policy.requirePostApproval}
                disabled={busyId === 'policy'}
                onChange={(e) =>
                  updatePolicy({
                    ...policy,
                    requirePostApproval: e.target.checked,
                  })
                }
              />
              {t('approvals_require_toggle', 'Require Approval Before Publish')}
            </label>
            <label className="flex items-center gap-[8px] text-[13px] text-newTableText">
              <input
                type="checkbox"
                checked={policy.allowSelfApproval}
                disabled={busyId === 'policy' || !policy.requirePostApproval}
                onChange={(e) =>
                  updatePolicy({
                    ...policy,
                    allowSelfApproval: e.target.checked,
                  })
                }
              />
              {t('approvals_self_toggle', 'Allow Self-Approval')}
            </label>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <OverflowTabs
          items={tabs}
          activeKey={statusFilter}
          onSelect={(key) => {
            setStatusFilter(key as any);
            setSelectedId(null);
          }}
          variant="underline"
          semantics="tabs"
          ariaLabel={t('more_tabs', 'More tabs')}
        />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('approvals_search_placeholder', 'Filter drafts by text, channel, brand...')}
          className="w-full sm:w-[260px] rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[12px] py-[7px] text-[13px] text-textColor"
        />
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-[16px] lg:grid-cols-12">
          <div className="lg:col-span-5 h-[280px] animate-pulse rounded-[12px] bg-newBgColorInner border border-newTableBorder" />
          <div className="lg:col-span-7 h-[280px] animate-pulse rounded-[12px] bg-newBgColorInner border border-newTableBorder" />
        </div>
      ) : error ? (
        <div className="flex flex-wrap items-center justify-between gap-[12px] rounded-[12px] border border-dangerText/40 bg-dangerText/10 p-[16px] text-[13px] text-dangerText">
          <span>
            {error.message ||
              t('approvals_load_failed', 'Could not load approval queue. Please try again.')}
          </span>
          <Button secondary onClick={() => mutate()}>
            {t('retry', 'Retry')}
          </Button>
        </div>
      ) : filteredItems.length === 0 ? (
        <EmptyState
          title={t('approvals_empty_title', 'No drafts in this queue')}
          description={t(
            'approvals_empty_desc',
            'Drafts created manually or generated from Market Intelligence will appear here for review.',
          )}
        />
      ) : (
        <div className="grid grid-cols-1 gap-[16px] lg:grid-cols-12">
          {/* Left Inbox Queue */}
          <div className="lg:col-span-5 flex flex-col gap-[8px]">
            {filteredItems.map((post) => {
              const selected = activeDraft?.id === post.id;
              return (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => setSelectedId(post.id)}
                  className={clsx(
                    'w-full text-start rounded-[12px] border p-[14px] flex flex-col gap-[8px] transition-colors',
                    selected
                      ? 'border-btnPrimary bg-boxFocused/60'
                      : 'border-newTableBorder bg-newBgColorInner hover:bg-boxHover/60',
                  )}
                >
                  <div className="flex items-center justify-between gap-[8px]">
                    <div className="flex items-center gap-[6px] min-w-0">
                      <StatusPill
                        status={
                          post.approvalStatus === 'approved'
                            ? 'green'
                            : post.approvalStatus === 'rejected'
                              ? 'red'
                              : 'amber'
                        }
                        label={post.approvalStatus || 'draft'}
                      />
                      <span className="text-[12px] font-[600] truncate">
                        {post.integration?.name || 'Channel'}
                      </span>
                    </div>
                    <span className="text-[11px] text-newTableText shrink-0">
                      {new Date(post.publishDate).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-[13px] text-textColor line-clamp-2 whitespace-pre-line">
                    {post.content}
                  </p>
                  <div className="flex flex-wrap items-center gap-[6px] text-[11px] text-newTableText">
                    {post.brand && <span>{post.brand.name}</span>}
                    {post.competitorItem && (
                      <span className="rounded-[5px] bg-ai/15 px-[6px] py-[1px] font-[600] text-aiAccent">
                        AI · {post.competitorItem.aiOverallScore ?? '—'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Review & Preview Pane */}
          {activeDraft && (
            <div className="lg:col-span-7 flex flex-col gap-[14px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[20px]">
              <div className="flex flex-wrap items-center justify-between gap-[8px] border-b border-newTableBorder pb-[12px]">
                <div className="flex flex-wrap items-center gap-[8px]">
                  <StatusPill
                    status={
                      activeDraft.approvalStatus === 'approved'
                        ? 'green'
                        : activeDraft.approvalStatus === 'rejected'
                          ? 'red'
                          : 'amber'
                    }
                    label={activeDraft.approvalStatus || 'pending'}
                  />
                  {activeDraft.integration && (
                    <span className="text-[14px] font-[600]">
                      {activeDraft.integration.name} ({activeDraft.integration.providerIdentifier})
                    </span>
                  )}
                </div>
                <span className="text-[12px] text-newTableText">
                  {t('approvals_planned_time', 'Target time')}:{' '}
                  {new Date(activeDraft.publishDate).toLocaleString()}
                </span>
              </div>

              <div className="flex flex-wrap gap-[8px] text-[12px]">
                {activeDraft.brand && (
                  <span className="rounded-[6px] border border-newTableBorder bg-newBgColor px-[8px] py-[3px]">
                    Brand: <strong>{activeDraft.brand.name}</strong>
                  </span>
                )}
                {activeDraft.campaign && (
                  <span className="rounded-[6px] border border-newTableBorder bg-newBgColor px-[8px] py-[3px]">
                    Campaign: <strong>{activeDraft.campaign.name}</strong>
                  </span>
                )}
                {activeDraft.competitorItem && (
                  <span className="rounded-[6px] bg-ai/15 px-[8px] py-[3px] font-[600] text-aiAccent">
                    {t('approvals_from_research', 'From Market Intelligence')} (AI{' '}
                    {activeDraft.competitorItem.aiOverallScore ?? '—'})
                  </span>
                )}
              </div>

              <div className="rounded-[12px] border border-newTableBorder bg-newBgColor p-[16px] flex flex-col gap-[12px]">
                <p className="text-[14px] leading-relaxed whitespace-pre-line text-textColor">
                  {activeDraft.content}
                </p>
                {activeMedia.length > 0 && (
                  <div className="grid grid-cols-2 gap-[8px]">
                    {activeMedia.map((url, idx) =>
                      isVideoUrl(url) ? (
                        <video
                          key={`${url}-${idx}`}
                          src={url}
                          controls
                          preload="metadata"
                          className="h-[180px] w-full rounded-[8px] border border-newTableBorder bg-black/80 object-contain"
                        />
                      ) : (
                        <img
                          key={`${url}-${idx}`}
                          src={url}
                          alt={`Media ${idx + 1}`}
                          className="h-[180px] w-full rounded-[8px] border border-newTableBorder object-cover"
                        />
                      ),
                    )}
                  </div>
                )}
              </div>

              {activeDraft.approvalRejectionReason && (
                <div className="rounded-[8px] border border-dangerText/30 bg-dangerText/10 px-[12px] py-[8px] text-[12px] text-dangerText">
                  <strong>{t('approvals_rejection_reason', 'Rejection reason')}:</strong>{' '}
                  {activeDraft.approvalRejectionReason}
                </div>
              )}

              <div className="flex flex-col gap-[10px] border-t border-newTableBorder pt-[14px]">
                {canApprove && activeDraft.approvalStatus !== 'approved' && (
                  <div className="flex flex-col gap-[8px]">
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={rejectReasons[activeDraft.id] || ''}
                      onChange={(e) =>
                        setRejectReasons((prev) => ({
                          ...prev,
                          [activeDraft.id]: e.target.value,
                        }))
                      }
                      placeholder={t(
                        'approvals_reject_reason_placeholder',
                        'Review note or revision request (optional when rejecting)',
                      )}
                      className="w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                    />
                    <div className="flex flex-wrap items-center gap-[8px]">
                      <Button
                        disabled={Boolean(policy?.requirePostApproval && !policy.allowSelfApproval &&
                          activeDraft.createdById && activeDraft.createdById === user?.id)}
                        loading={busyId === `approve-${activeDraft.id}`}
                        onClick={() => handleAction(activeDraft.id, 'approve')}
                      >
                        {t('approve', 'Approve')}
                      </Button>
                      <Button
                        danger
                        loading={busyId === `reject-${activeDraft.id}`}
                        onClick={() => handleAction(activeDraft.id, 'reject')}
                      >
                        {t('reject', 'Request Revision / Reject')}
                      </Button>
                      <Link
                        href={`/studio?postId=${encodeURIComponent(activeDraft.id)}`}
                        className="inline-flex h-[36px] items-center rounded-[8px] border border-newTableBorder px-[12px] text-[12px] font-[500] text-btnPrimaryAccent hover:bg-boxHover"
                      >
                        {t('approvals_edit_in_studio', 'Edit in Studio')}
                      </Link>
                      <Link
                        href="/posts"
                        className="inline-flex h-[36px] items-center rounded-[8px] border border-newTableBorder px-[12px] text-[12px] font-[500] text-textColor hover:bg-boxHover"
                      >
                        {t('approvals_open_in_posts', 'Open in Calendar')}
                      </Link>
                    </div>
                  </div>
                )}

                {activeDraft.approvalStatus === 'approved' && (
                  <div className="flex flex-wrap items-center gap-[8px]">
                    <Button
                      disabled={!permissions.isResolved || !permissions.hasPermission('posts', 'update')}
                      loading={busyId === `promote-${activeDraft.id}`}
                      onClick={() => handleAction(activeDraft.id, 'promote')}
                    >
                      {t('approvals_promote_schedule', 'Schedule Approved Post')}
                    </Button>
                    <Link
                      href="/posts"
                      className="inline-flex h-[36px] items-center rounded-[8px] border border-newTableBorder px-[12px] text-[12px] font-[500] text-textColor hover:bg-boxHover"
                    >
                      {t('approvals_open_in_posts', 'Open in Calendar')}
                    </Link>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
