'use client';

import { FC, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';

interface StudioAiModelsSummary {
  enabled: boolean;
  imageAvailable: boolean;
  credentialConfigured: boolean;
  textModel: string | null;
  imageModel: string | null;
  suggestedTextModel: string;
  suggestedImageModel: string;
  budgetConfigured?: boolean;
  dailyCapUsd?: number | null;
  monthlyCapUsd?: number | null;
  pendingReconciliations?: number;
}

interface ModelCatalogResponse {
  source: string;
  textModels: Array<{ id: string; name: string; modality: string }>;
  imageModels: Array<{ id: string; name: string; modality: string }>;
}

interface ExecutionReceipt {
  id: string;
  operation: string;
  task: string;
  status: string;
  requestedModel: string;
  actualModel: string | null;
  costUsd: string | null;
  quotedUsd: string;
  outcomeCode: string | null;
  createdAt: string;
  needsReconciliation?: boolean;
}

interface OpenRouterOperationsPanelProps {
  canReadConfig: boolean;
  canUpdateConfig: boolean;
}

const selectClass =
  'w-full rounded-[10px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[12px] text-textColor';

export const OpenRouterOperationsPanel: FC<OpenRouterOperationsPanelProps> = ({
  canReadConfig,
  canUpdateConfig,
}) => {
  const t = useT();
  const fetch = useFetch();
  const [selectedText, setSelectedText] = useState('');
  const [selectedImage, setSelectedImage] = useState('');
  const [saving, setSaving] = useState(false);
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);

  const fetcher = async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  };

  const models = useSWR<StudioAiModelsSummary>(canReadConfig ? '/content-drafts/ai-models' : null, fetcher, {
    revalidateOnFocus: false,
  });
  const catalog = useSWR<ModelCatalogResponse>(canReadConfig ? '/content-drafts/ai-models/catalog' : null, fetcher, {
    revalidateOnFocus: false,
  });
  const executions = useSWR<{ items: ExecutionReceipt[] }>(
    canReadConfig ? '/content-drafts/ai-executions?limit=8' : null,
    fetcher,
    { revalidateOnFocus: false },
  );

  const effectiveText = selectedText || models.data?.textModel || models.data?.suggestedTextModel || '';
  const effectiveImage = selectedImage || models.data?.imageModel || models.data?.suggestedImageModel || '';

  const handleSaveModels = async () => {
    if (!effectiveText || !effectiveImage) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/content-drafts/ai-models', {
        method: 'PUT',
        body: JSON.stringify({ textModel: effectiveText, imageModel: effectiveImage }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof body?.code === 'string'
            ? body.code
            : typeof body?.message === 'string'
              ? body.message
              : t('openrouter_models_save_failed', 'Could not verify and save OpenRouter models.'),
        );
      }
      await models.mutate(body, { revalidate: false });
      setFeedback({ error: false, text: t('openrouter_models_saved', 'Verified text and image models saved.') });
    } catch (err) {
      setFeedback({
        error: true,
        text: err instanceof Error ? err.message : t('openrouter_models_save_failed', 'Could not verify and save OpenRouter models.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReconcile = async (id: string) => {
    setReconcilingId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/content-drafts/ai-executions/${encodeURIComponent(id)}/reconcile-org`, {
        method: 'POST',
      });
      if (!res.ok) throw new Error(t('openrouter_reconcile_failed', 'Reconciliation failed.'));
      await Promise.all([executions.mutate(), models.mutate()]);
      setFeedback({ error: false, text: t('openrouter_reconcile_done', 'Execution receipt reconciled.') });
    } catch (err) {
      setFeedback({
        error: true,
        text: err instanceof Error ? err.message : t('openrouter_reconcile_failed', 'Reconciliation failed.'),
      });
    } finally {
      setReconcilingId(null);
    }
  };

  if (!canReadConfig) {
    return (
      <p className="text-[12px] text-newTableText">
        {t('openrouter_admin_only_details', 'Workspace administrators manage OpenRouter credentials, model discovery, and budgets.')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex flex-wrap items-center gap-[8px] text-[12px]">
        <StatusPill
          status={models.data?.credentialConfigured ? 'green' : 'amber'}
          label={models.data?.credentialConfigured
            ? t('openrouter_key_configured', 'API key configured')
            : t('studio_not_configured', 'Not configured')}
        />
        <StatusPill
          status={models.data?.budgetConfigured ? 'green' : 'amber'}
          label={models.data?.budgetConfigured
            ? t('openrouter_budget_active', 'Budget capped ({{daily}} / {{monthly}} USD)', {
                daily: models.data.dailyCapUsd ?? '—',
                monthly: models.data.monthlyCapUsd ?? '—',
              })
            : t('openrouter_budget_missing', 'Budget cap required')}
        />
        {(models.data?.pendingReconciliations ?? 0) > 0 && (
          <StatusPill
            status="red"
            label={t('openrouter_pending_reconcile', '{{count}} pending reconciliation', {
              count: models.data?.pendingReconciliations ?? 0,
            })}
          />
        )}
      </div>

      {canUpdateConfig && models.data?.credentialConfigured && (
        <div className="grid grid-cols-1 gap-[10px] md:grid-cols-2">
          <label className="flex flex-col gap-[4px] text-[12px] font-[500]">
            {t('openrouter_text_model', 'Verified Text Model')}
            <select
              className={selectClass}
              value={effectiveText}
              onChange={(e) => setSelectedText(e.target.value)}
            >
              {(catalog.data?.textModels || []).map((m) => (
                <option key={m.id} value={m.id}>{m.name} ({m.id})</option>
              ))}
              {effectiveText && !(catalog.data?.textModels || []).some((m) => m.id === effectiveText) && (
                <option value={effectiveText}>{effectiveText}</option>
              )}
            </select>
          </label>
          <label className="flex flex-col gap-[4px] text-[12px] font-[500]">
            {t('openrouter_image_model', 'Verified Text-to-Image Model')}
            <select
              className={selectClass}
              value={effectiveImage}
              onChange={(e) => setSelectedImage(e.target.value)}
            >
              {(catalog.data?.imageModels || []).map((m) => (
                <option key={m.id} value={m.id}>{m.name} ({m.id})</option>
              ))}
              {effectiveImage && !(catalog.data?.imageModels || []).some((m) => m.id === effectiveImage) && (
                <option value={effectiveImage}>{effectiveImage}</option>
              )}
            </select>
          </label>
        </div>
      )}

      {feedback && (
        <p role={feedback.error ? 'alert' : 'status'} className={`text-[12px] ${feedback.error ? 'text-dangerText' : 'text-positive'}`}>
          {feedback.text}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-[8px]">
        {canUpdateConfig && models.data?.credentialConfigured && (
          <Button secondary type="button" loading={saving} onClick={() => void handleSaveModels()}>
            {t('openrouter_verify_save_models', 'Verify & Save Models')}
          </Button>
        )}
        <Link
          href="/settings/ai/llm-providers"
          className="inline-flex h-[38px] items-center rounded-full bg-btnPrimary px-[18px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover"
        >
          {t('integ_manage_ai', 'Configure AI Providers →')}
        </Link>
      </div>

      {(executions.data?.items?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-[6px] pt-[4px]">
          <div className="text-[12px] font-[600]">{t('openrouter_recent_receipts', 'Recent AI Usage Receipts')}</div>
          <div className="flex flex-col gap-[6px]">
            {executions.data!.items.slice(0, 5).map((exec) => (
              <div
                key={exec.id}
                className="flex flex-wrap items-center justify-between gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[10px] py-[6px] text-[11px]"
              >
                <div className="min-w-0">
                  <span className="font-[600]">{exec.operation}</span> · {exec.task} ·{' '}
                  <span className="text-newTableText">{exec.actualModel || exec.requestedModel}</span>
                  {exec.outcomeCode && <span className="ms-[6px] text-newTableText">({exec.outcomeCode})</span>}
                </div>
                <div className="flex items-center gap-[8px]">
                  <span className="font-mono text-newTableText">
                    {exec.costUsd ? `$${Number(exec.costUsd).toFixed(4)}` : `~$${Number(exec.quotedUsd).toFixed(4)}`}
                  </span>
                  <StatusPill
                    status={exec.needsReconciliation ? 'red' : exec.status === 'SETTLED' ? 'green' : 'amber'}
                    label={exec.status}
                  />
                  {exec.needsReconciliation && canUpdateConfig && (
                    <Button
                      secondary
                      type="button"
                      loading={reconcilingId === exec.id}
                      onClick={() => void handleReconcile(exec.id)}
                    >
                      {t('reconcile', 'Reconcile')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
