'use client';

import { FC } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import { Button } from '@postmill-ai/react/form/button';

dayjs.extend(utc);
dayjs.extend(timezone);

const VN_TZ = 'Asia/Ho_Chi_Minh';

interface AssignedSlotItem {
  slotId: string;
  plannedItemId: string;
  plannedTitle: string;
  campaignId: string;
  campaignName: string;
  draftId: string | null;
  role: 'TEXT' | 'IMAGE' | 'USER_VIDEO';
  assignment: 'HUMAN' | 'AI';
  required: boolean;
  dueAt: string | null;
  reviewStatus: string | null;
  reviewReason: string | null;
}

interface ReviewSummaryItem {
  id: string;
  draftId: string;
  revision: number;
  status: string;
  content: string;
  reason: string | null;
  changeTarget?: string | null;
  originSummary?: 'HUMAN' | 'AI' | 'HYBRID';
  createdAt: string;
}

interface MyWorkResponse {
  assignedSlots: AssignedSlotItem[];
  needsRevision: ReviewSummaryItem[];
  pendingApprovals: ReviewSummaryItem[];
}

export const MyWorkPanel: FC<{ compact?: boolean }> = ({ compact = false }) => {
  const t = useT();
  const fetch = useFetch();
  const permissions = usePermissions();
  const canRead = permissions.isResolved && permissions.hasPermission('posts', 'read');
  const canApprove = permissions.isResolved && permissions.hasPermission('posts', 'manage');

  const { data, error, isLoading, mutate } = useSWR<MyWorkResponse>(
    canRead ? '/content-drafts/my-work' : null,
    async (url: string) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    },
    { revalidateOnFocus: false },
  );

  if (!canRead) return null;

  const limit = compact ? 4 : 30;
  const assigned = (data?.assignedSlots ?? []).slice(0, limit);
  const revisions = (data?.needsRevision ?? []).slice(0, limit);
  const approvals = canApprove ? (data?.pendingApprovals ?? []).slice(0, limit) : [];
  const totalCount =
    (data?.assignedSlots?.length ?? 0) +
    (data?.needsRevision?.length ?? 0) +
    (canApprove ? (data?.pendingApprovals?.length ?? 0) : 0);

  const roleLabels: Record<AssignedSlotItem['role'], string> = {
    TEXT: t('production_plan_text', 'Text'),
    IMAGE: t('production_plan_image', 'Image'),
    USER_VIDEO: t('production_plan_user_video', 'User video'),
  };

  return (
    <section className="rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <div className="flex items-center gap-[8px]">
          <h2 className="text-[15px] font-[600] text-textColor">
            {t('my_work_title', 'My Work')}
          </h2>
          <StatusPill
            status={totalCount > 0 ? 'blue' : 'green'}
            label={String(totalCount)}
          />
        </div>
        <div className="flex items-center gap-[10px]">
          <Button secondary onClick={() => void mutate()}>
            {t('refresh', 'Refresh')}
          </Button>
          {compact && (
            <Link href="/my-work" className="text-[13px] font-[600] text-btnPrimaryAccent underline">
              {t('my_work_open_all', 'Open My Work →')}
            </Link>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="h-[88px] animate-pulse rounded-[10px] bg-newBgColor" />
      ) : error ? (
        <p role="alert" className="text-[13px] text-dangerText">
          {t('my_work_load_failed', 'Could not load your work items.')}
        </p>
      ) : (
        <div className={`grid grid-cols-1 gap-[12px] ${canApprove ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
          {/* Column 1: Assigned to me */}
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColor p-[12px] flex flex-col gap-[8px]">
            <div className="flex items-center justify-between gap-[8px]">
              <h3 className="text-[13px] font-[600] text-textColor">
                {t('my_work_assigned', 'Assigned to me')}
              </h3>
              <span className="text-[12px] text-newTableText">{data?.assignedSlots?.length ?? 0}</span>
            </div>
            {assigned.length === 0 ? (
              <p className="text-[12px] text-newTableText">
                {t('my_work_no_assigned', 'No pending production slots assigned to you.')}
              </p>
            ) : (
              assigned.map((item) => {
                const overdue = item.dueAt ? dayjs(item.dueAt).isBefore(dayjs()) : false;
                const href = item.draftId
                  ? `/studio?draftId=${encodeURIComponent(item.draftId)}`
                  : `/studio?draft=new&campaignId=${encodeURIComponent(item.campaignId)}&plannedItemId=${encodeURIComponent(item.plannedItemId)}`;
                return (
                  <div key={`${item.plannedItemId}:${item.slotId}`} className="rounded-[8px] border border-newTableBorder bg-newBgColorInner p-[10px] flex flex-col gap-[4px]">
                    <div className="flex items-center justify-between gap-[6px]">
                      <span className="text-[13px] font-[600] truncate">{item.plannedTitle}</span>
                      <StatusPill status={overdue ? 'red' : 'blue'} label={roleLabels[item.role]} />
                    </div>
                    <div className="text-[11px] text-newTableText truncate">
                      {item.campaignName}
                      {item.dueAt ? ` · ${dayjs(item.dueAt).tz(VN_TZ).format('DD/MM HH:mm')} (UTC+7)` : ''}
                    </div>
                    {item.reviewReason && (
                      <p className="text-[11px] text-dangerText line-clamp-2">{item.reviewReason}</p>
                    )}
                    <Link href={href} className="text-[12px] font-[600] text-btnPrimaryAccent underline self-start">
                      {t('my_work_open_studio', 'Open in Studio →')}
                    </Link>
                  </div>
                );
              })
            )}
          </div>

          {/* Column 2: Requested changes */}
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColor p-[12px] flex flex-col gap-[8px]">
            <div className="flex items-center justify-between gap-[8px]">
              <h3 className="text-[13px] font-[600] text-textColor">
                {t('my_work_needs_revision', 'Changes requested')}
              </h3>
              <span className="text-[12px] text-newTableText">{data?.needsRevision?.length ?? 0}</span>
            </div>
            {revisions.length === 0 ? (
              <p className="text-[12px] text-newTableText">
                {t('my_work_no_revisions', 'No drafts waiting for your revision.')}
              </p>
            ) : (
              revisions.map((rev) => (
                <div key={rev.id} className="rounded-[8px] border border-dangerText/30 bg-newBgColorInner p-[10px] flex flex-col gap-[4px]">
                  <div className="text-[13px] font-[600] line-clamp-1">
                    {rev.content?.trim() || t('untitled_draft', 'Untitled draft')}
                  </div>
                  {rev.reason && (
                    <p className="text-[12px] text-dangerText line-clamp-2">{rev.reason}</p>
                  )}
                  <Link
                    href={`/studio?draftId=${encodeURIComponent(rev.draftId)}`}
                    className="text-[12px] font-[600] text-btnPrimaryAccent underline self-start"
                  >
                    {t('my_work_revise_now', 'Fix now in Studio →')}
                  </Link>
                </div>
              ))
            )}
          </div>

          {/* Column 3: Waiting for my approval */}
          {canApprove && (
            <div className="rounded-[12px] border border-newTableBorder bg-newBgColor p-[12px] flex flex-col gap-[8px]">
              <div className="flex items-center justify-between gap-[8px]">
                <h3 className="text-[13px] font-[600] text-textColor">
                  {t('my_work_pending_approvals', 'Waiting for my review')}
                </h3>
                <span className="text-[12px] text-newTableText">{data?.pendingApprovals?.length ?? 0}</span>
              </div>
              {approvals.length === 0 ? (
                <p className="text-[12px] text-newTableText">
                  {t('my_work_no_approvals', 'No submissions waiting for your approval.')}
                </p>
              ) : (
                approvals.map((rev) => (
                  <div key={rev.id} className="rounded-[8px] border border-newTableBorder bg-newBgColorInner p-[10px] flex flex-col gap-[4px]">
                    <div className="flex items-center justify-between gap-[6px]">
                      <span className="text-[13px] font-[600] line-clamp-1">
                        {rev.content?.trim() || t('untitled_draft', 'Untitled draft')}
                      </span>
                      {rev.originSummary && <StatusPill status="amber" label={rev.originSummary} />}
                    </div>
                    <Link
                      href={`/approvals?reviewId=${encodeURIComponent(rev.id)}`}
                      className="text-[12px] font-[600] text-btnPrimaryAccent underline self-start"
                    >
                      {t('my_work_review_now', 'Review & Decide →')}
                    </Link>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export const MyWorkPageContent: FC = () => {
  const t = useT();
  return (
    <div className="flex flex-col gap-[16px] p-[16px] lg:p-[24px]">
      <PageHeader
        title={t('my_work_title', 'My Work')}
        description={t(
          'my_work_desc',
          'Track assigned content slots, address requested revisions, and review pending submissions from one personal queue.',
        )}
      />
      <MyWorkPanel />
    </div>
  );
};
