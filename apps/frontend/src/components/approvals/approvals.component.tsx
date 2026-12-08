'use client';

import { FC, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { OverflowTabs } from '@postmill-ai/frontend/components/ui/overflow-tabs';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';

interface ApprovalPolicy {
  requirePostApproval: boolean;
  allowSelfApproval: boolean;
}

interface ApprovalDraft {
  id: string;
  content: string;
  publishDate: string;
  approvalStatus?: string | null;
  approvalRejectionReason?: string | null;
  approvedAt?: string | null;
  integration?: { id: string; name: string; providerIdentifier: string };
  brand?: { id: string; name: string } | null;
  campaign?: { id: string; name: string } | null;
  competitorItem?: { id: string; title?: string | null; aiOverallScore?: number | null } | null;
}

export const ApprovalsComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const permissions = usePermissions();

  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data, mutate } = useSWR<{ policy: ApprovalPolicy; items: ApprovalDraft[] }>(
    `/posts/approvals?status=${statusFilter}`,
    (url) => fetch(url).then((r) => r.json()),
  );

  const canApprove = !permissions.isResolved || permissions.hasPermission('posts', 'manage');
  const canEditPolicy = !permissions.isResolved || permissions.hasPermission('organization', 'update');

  const updatePolicy = async (next: ApprovalPolicy) => {
    setBusyId('policy');
    try {
      const res = await fetch('/settings/approval-policy', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Could not update approval policy');
      setFeedback({ type: 'ok', text: t('approvals_policy_saved', 'Organization approval policy updated.') });
      await mutate();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Update failed' });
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
      if (!res.ok) throw new Error(json?.message || `Action ${action} failed`);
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
      setFeedback({ type: 'err', text: err?.message || 'Action failed' });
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

  return (
    <div className="flex flex-col gap-[20px] p-[20px] text-textColor">
      <PageHeader
        title={t('approvals_title', 'Approval Queue')}
        description={t(
          'approvals_description',
          'Enforce mandatory human review before scheduling or publishing any social media post.',
        )}
      />

      {feedback && (
        <div
          className={`rounded-[12px] border px-[16px] py-[12px] text-sm ${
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
          <div className="font-semibold">
            {t('approvals_policy_title', 'Mandatory Approval Governance')}
          </div>
          <div className="text-xs text-newTableText">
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
          <div className="flex flex-wrap items-center gap-[12px]">
            <label className="flex items-center gap-[8px] text-sm">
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
            <label className="flex items-center gap-[8px] text-sm">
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

      <OverflowTabs
        items={tabs}
        activeKey={statusFilter}
        onSelect={(key) => setStatusFilter(key as any)}
        variant="underline"
        semantics="tabs"
        ariaLabel={t('more_tabs', 'More tabs')}
      />

      {(data?.items || []).length === 0 ? (
        <EmptyState
          title={t('approvals_empty_title', 'No drafts in this queue')}
          description={t(
            'approvals_empty_desc',
            'Drafts created manually or generated from Competitor Intelligence will appear here for review.',
          )}
        />
      ) : (
        <div className="flex flex-col gap-[12px]">
          {(data?.items || []).map((post) => (
            <div
              key={post.id}
              className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-[8px]">
                <div className="flex flex-wrap items-center gap-[8px]">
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
                  {post.integration && (
                    <span className="text-sm font-medium">
                      {post.integration.name} ({post.integration.providerIdentifier})
                    </span>
                  )}
                  {post.brand && (
                    <span className="text-xs text-newTableText">
                      Brand: {post.brand.name}
                    </span>
                  )}
                  {post.competitorItem && (
                    <span className="rounded-[6px] bg-btnPrimary/15 px-[8px] py-[2px] text-xs text-btnPrimaryAccent">
                      From Competitor (AI {post.competitorItem.aiOverallScore ?? '—'})
                    </span>
                  )}
                </div>
                <span className="text-xs text-newTableText">
                  {new Date(post.publishDate).toLocaleString()}
                </span>
              </div>

              <p className="text-sm whitespace-pre-line">{post.content}</p>

              {post.approvalRejectionReason && (
                <div className="text-xs text-dangerText">
                  {t('approvals_rejection_reason', 'Rejection reason')}:{' '}
                  {post.approvalRejectionReason}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-[8px] pt-[4px]">
                {canApprove && post.approvalStatus !== 'approved' && (
                  <>
                    <Button
                      loading={busyId === `approve-${post.id}`}
                      onClick={() => handleAction(post.id, 'approve')}
                    >
                      {t('approve', 'Approve')}
                    </Button>
                    <input
                      value={rejectReasons[post.id] || ''}
                      onChange={(e) =>
                        setRejectReasons((prev) => ({
                          ...prev,
                          [post.id]: e.target.value,
                        }))
                      }
                      placeholder={t('approvals_reject_reason_placeholder', 'Rejection note (optional)')}
                      className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[6px] text-xs text-textColor"
                    />
                    <Button
                      danger
                      loading={busyId === `reject-${post.id}`}
                      onClick={() => handleAction(post.id, 'reject')}
                    >
                      {t('reject', 'Reject')}
                    </Button>
                  </>
                )}
                {post.approvalStatus === 'approved' && (
                  <Button
                    loading={busyId === `promote-${post.id}`}
                    onClick={() => handleAction(post.id, 'promote')}
                  >
                    {t('approvals_promote_schedule', 'Schedule Approved Post')}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
