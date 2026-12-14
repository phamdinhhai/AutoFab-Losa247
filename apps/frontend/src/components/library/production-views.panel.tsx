'use client';

import { FC, useMemo, useState } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';

dayjs.extend(utc);
dayjs.extend(timezone);

const VN_TZ = 'Asia/Ho_Chi_Minh';

export interface ProductionSlotSummary {
  slotId: string;
  role: 'TEXT' | 'IMAGE' | 'USER_VIDEO';
  assignment: 'HUMAN' | 'AI';
  assigneeUserId: string | null;
  required: boolean;
  dueAt: string | null;
  reviewStatus: string | null;
  reviewReason: string | null;
}

export interface ProductionDeliverableItem {
  plannedItemId: string;
  plannedTitle: string;
  campaignId: string;
  campaignName: string;
  draftId: string | null;
  mode: 'HUMAN' | 'AI' | 'HYBRID';
  slots: ProductionSlotSummary[];
  updatedAt: string;
}

interface ProductionOverviewResponse {
  items: ProductionDeliverableItem[];
  counts: { human: number; ai: number; hybrid: number };
}

interface AiExecutionReceipt {
  id: string;
  task: string;
  status: string;
  requestedModel: string;
  actualModel: string | null;
  quotedUsd: number;
  costUsd: number | null;
  outcomeCode: string | null;
  needsReconciliation: boolean;
  createdAt: string;
}

interface ProductionViewsPanelProps {
  mode: 'human' | 'ai' | 'hybrid';
}

export const ProductionViewsPanel: FC<ProductionViewsPanelProps> = ({ mode }) => {
  const t = useT();
  const fetch = useFetch();
  const user = useUser();
  const permissions = usePermissions();
  const canReadAi = permissions.isResolved && permissions.hasPermission('ai-config', 'read');
  const canReconcileAi = permissions.isResolved && permissions.hasPermission('ai-config', 'update');

  const [mineOnly, setMineOnly] = useState(false);
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<{ err: boolean; text: string } | null>(null);

  const { data, error, isLoading, mutate } = useSWR<ProductionOverviewResponse>(
    '/content-drafts/production-overview',
    async (url: string) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    { revalidateOnFocus: false },
  );

  const {
    data: aiExecs,
    error: aiExecsError,
    isLoading: aiExecsLoading,
    mutate: mutateAiExecs,
  } = useSWR<{ executions?: AiExecutionReceipt[]; items?: AiExecutionReceipt[] } | AiExecutionReceipt[]>(
    mode === 'ai' && canReadAi ? '/content-drafts/ai-executions?limit=40' : null,
    async (url: string) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    { revalidateOnFocus: false },
  );

  const executionList: AiExecutionReceipt[] = useMemo(() => {
    if (!aiExecs) return [];
    if (Array.isArray(aiExecs)) return aiExecs;
    return aiExecs.executions || aiExecs.items || [];
  }, [aiExecs]);

  const roleLabels: Record<ProductionSlotSummary['role'], string> = {
    TEXT: t('production_plan_text', 'Text'),
    IMAGE: t('production_plan_image', 'Image'),
    USER_VIDEO: t('production_plan_user_video', 'User video'),
  };

  const deliverables = useMemo(() => {
    const all = data?.items ?? [];
    const targetMode = mode.toUpperCase() as 'HUMAN' | 'AI' | 'HYBRID';
    return all.filter((item) => {
      if (targetMode === 'HYBRID') {
        return item.mode === 'HYBRID';
      }
      const matchesMode =
        item.mode === targetMode || item.slots.some((s) => s.assignment === targetMode);
      if (!matchesMode) return false;
      if (mineOnly && user?.id) {
        return item.slots.some((s) => s.assigneeUserId === user.id);
      }
      return true;
    });
  }, [data, mode, mineOnly, user?.id]);

  const slotHref = (item: ProductionDeliverableItem, slotId: string) =>
    item.draftId
      ? `/studio?draftId=${encodeURIComponent(item.draftId)}&slotId=${encodeURIComponent(slotId)}`
      : `/studio?draft=new&campaignId=${encodeURIComponent(item.campaignId)}&plannedItemId=${encodeURIComponent(item.plannedItemId)}&slotId=${encodeURIComponent(slotId)}`;

  const handleReconcile = async (execId: string) => {
    setReconcilingId(execId);
    setAiNotice(null);
    try {
      const res = await fetch(`/content-drafts/ai-executions/${encodeURIComponent(execId)}/reconcile-org`, {
        method: 'POST',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((body as { message?: string })?.message || `HTTP ${res.status}`);
      }
      await mutateAiExecs();
      setAiNotice({
        err: false,
        text: t('production_ai_reconcile_ok', 'Reconciled AI execution state without repeating paid generation.'),
      });
    } catch (err: any) {
      setAiNotice({
        err: true,
        text: err?.message || t('production_ai_reconcile_failed', 'Could not reconcile AI execution.'),
      });
    } finally {
      setReconcilingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-[16px]">
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <div className="flex items-center gap-[12px]">
          <span className="text-[13px] text-newTableText">
            {mode === 'human'
              ? t(
                  'production_human_desc',
                  'Deliverables with human-assigned caption, image, or video slots. Work directly on your assigned slot without touching unrelated components.',
                )
              : mode === 'ai'
                ? t(
                    'production_ai_desc',
                    'AI-assisted deliverables and centralized AI execution receipts, model provenance, costs, and storage reconciliation.',
                  )
                : t(
                    'production_hybrid_desc',
                    'Mixed Human + AI deliverables over shared canonical production slots, preserving independent component provenance and review.',
                  )}
          </span>
        </div>
        <div className="flex items-center gap-[10px]">
          {mode !== 'ai' && (
            <label className="inline-flex items-center gap-[6px] text-[12px] text-textColor cursor-pointer">
              <input
                type="checkbox"
                checked={mineOnly}
                onChange={(e) => setMineOnly(e.target.checked)}
              />
              {t('production_mine_only', 'Only my assigned slots')}
            </label>
          )}
          <Button secondary onClick={() => void mutate()}>
            {t('refresh', 'Refresh')}
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-[13px] text-dangerText">
          {t('production_load_failed', 'Could not load production deliverables.')}
        </p>
      )}

      {isLoading ? (
        <div className="h-[100px] animate-pulse rounded-[12px] bg-newBgColorInner" />
      ) : deliverables.length === 0 ? (
        <EmptyState
          title={t('production_empty_title', 'No planned deliverables in this view yet')}
          description={t(
            'production_empty_desc',
            'Create a campaign production plan with Text, Image, or User Video slots in Campaigns & Planning, or start a standalone post in Studio.',
          )}
        />
      ) : (
        <div className="flex flex-col gap-[12px]">
          {deliverables.map((item) => (
            <div
              key={item.plannedItemId}
              className="rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-[8px]">
                <div className="flex flex-wrap items-center gap-[8px]">
                  <StatusPill
                    status={item.mode === 'HYBRID' ? 'blue' : item.mode === 'AI' ? 'amber' : 'green'}
                    label={item.mode}
                  />
                  <h3 className="text-[15px] font-[600] text-textColor">{item.plannedTitle}</h3>
                  <Link
                    href={`/campaigns/${encodeURIComponent(item.campaignId)}`}
                    className="text-[12px] text-btnPrimaryAccent hover:underline"
                  >
                    {item.campaignName}
                  </Link>
                </div>
                <Link
                  href={
                    item.draftId
                      ? `/studio?draftId=${encodeURIComponent(item.draftId)}`
                      : `/studio?draft=new&campaignId=${encodeURIComponent(item.campaignId)}&plannedItemId=${encodeURIComponent(item.plannedItemId)}`
                  }
                  className="inline-flex h-[32px] items-center rounded-full bg-btnPrimary px-[14px] text-[12px] font-[600] text-white hover:bg-btnPrimaryHover"
                >
                  {item.draftId
                    ? t('library_open_in_studio', 'Open in AI Studio')
                    : t('brief_start_draft', 'Start content draft')}
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-[8px] md:grid-cols-3">
                {item.slots.map((slot) => (
                  <div
                    key={slot.slotId}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor p-[10px] flex flex-col gap-[6px]"
                  >
                    <div className="flex items-center justify-between gap-[6px]">
                      <span className="text-[12px] font-[600] text-textColor">
                        {roleLabels[slot.role]} · {slot.assignment}
                      </span>
                      <StatusPill
                        status={
                          slot.reviewStatus === 'APPROVED'
                            ? 'green'
                            : slot.reviewStatus === 'CHANGES_REQUESTED'
                              ? 'red'
                              : slot.reviewStatus === 'PENDING'
                                ? 'amber'
                                : 'blue'
                        }
                        label={slot.reviewStatus || t('status_draft', 'Draft')}
                      />
                    </div>
                    {slot.dueAt && (
                      <div className="text-[11px] text-newTableText">
                        {t('production_deadline', 'Production due')}:{' '}
                        {dayjs(slot.dueAt).tz(VN_TZ).format('DD/MM HH:mm')} (UTC+7)
                      </div>
                    )}
                    {slot.reviewReason && (
                      <div className="text-[11px] text-dangerText line-clamp-2">
                        {slot.reviewReason}
                      </div>
                    )}
                    <div className="pt-[2px]">
                      <Link
                        href={slotHref(item, slot.slotId)}
                        className="text-[12px] font-[600] text-btnPrimaryAccent hover:underline"
                      >
                        {t('production_work_on_slot', 'Work on this slot →')}
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {mode === 'ai' && canReadAi && (
        <section className="rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <div>
              <h3 className="text-[15px] font-[600] text-textColor">
                {t('production_ai_executions_title', 'Centralized AI Executions, Receipts & Storage Reconciliation')}
              </h3>
              <p className="text-[12px] text-newTableText">
                {t(
                  'production_ai_executions_desc',
                  'Audit model provenance, settled spend, and Drive storage reconciliation. Paid AI runs are never repeated automatically on storage failure.',
                )}
              </p>
            </div>
            <Link
              href="/integrations-hub"
              className="text-[12px] font-[600] text-btnPrimaryAccent hover:underline"
            >
              {t('openrouter_manage_models', 'Manage OpenRouter & Models')} →
            </Link>
          </div>

          {aiNotice && (
            <div
              role="status"
              className={`rounded-[8px] px-[12px] py-[8px] text-[12px] ${
                aiNotice.err
                  ? 'bg-dangerText/10 text-dangerText'
                  : 'bg-positive/10 text-positive'
              }`}
            >
              {aiNotice.text}
            </div>
          )}

          {aiExecsError ? (
            <p role="alert" className="text-[12px] text-dangerText">
              {t('production_ai_executions_failed', 'Could not load AI execution receipts.')}
            </p>
          ) : aiExecsLoading ? (
            <div className="h-[64px] animate-pulse rounded-[8px] bg-newBgColor" />
          ) : executionList.length === 0 ? (
            <p className="text-[12px] text-newTableText">
              {t('production_ai_executions_empty', 'No AI production executions recorded yet.')}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-[12px]">
                <thead className="border-b border-newTableBorder text-[11px] uppercase text-newTableText">
                  <tr>
                    <th className="py-[8px] pe-[12px]">{t('task', 'Task')}</th>
                    <th className="py-[8px] pe-[12px]">{t('model', 'Model')}</th>
                    <th className="py-[8px] pe-[12px]">{t('status', 'Status')}</th>
                    <th className="py-[8px] pe-[12px]">{t('cost', 'Cost (USD)')}</th>
                    <th className="py-[8px] pe-[12px]">{t('time', 'Time')}</th>
                    <th className="py-[8px] text-end">{t('actions', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-newTableBorder/60">
                  {executionList.map((exec) => (
                    <tr key={exec.id}>
                      <td className="py-[8px] pe-[12px] font-[500] text-textColor">{exec.task}</td>
                      <td className="py-[8px] pe-[12px] font-mono text-[11px] text-newTableText">
                        {exec.actualModel || exec.requestedModel}
                      </td>
                      <td className="py-[8px] pe-[12px]">
                        <StatusPill
                          status={
                            exec.status === 'SETTLED'
                              ? 'green'
                              : exec.needsReconciliation || exec.status === 'UNKNOWN'
                                ? 'amber'
                                : exec.status === 'FAILED'
                                  ? 'red'
                                  : 'blue'
                          }
                          label={exec.outcomeCode ? `${exec.status} (${exec.outcomeCode})` : exec.status}
                        />
                      </td>
                      <td className="py-[8px] pe-[12px] font-mono">
                        {typeof exec.costUsd === 'number'
                          ? `$${exec.costUsd.toFixed(4)}`
                          : `~$${(exec.quotedUsd ?? 0).toFixed(4)}`}
                      </td>
                      <td className="py-[8px] pe-[12px] text-newTableText">
                        {new Date(exec.createdAt).toLocaleString()}
                      </td>
                      <td className="py-[8px] text-end">
                        {exec.needsReconciliation && canReconcileAi && (
                          <Button
                            secondary
                            loading={reconcilingId === exec.id}
                            onClick={() => handleReconcile(exec.id)}
                          >
                            {t('reconcile', 'Reconcile')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
