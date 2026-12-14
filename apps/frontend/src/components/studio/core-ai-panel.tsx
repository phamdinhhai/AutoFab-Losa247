'use client';

import { useCallback, useRef, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { Input } from '@postmill-ai/react/form/input';
import { Textarea } from '@postmill-ai/react/form/textarea';
import { Select } from '@postmill-ai/react/form/select';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { usePermissions } from '../layout/use-permissions';

interface Models {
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
}

interface Execution {
  id: string;
  status: string;
  requestedModel: string;
  actualModel?: string | null;
  quotedUsd: string;
  costUsd?: string | null;
  outcomeCode?: string | null;
  result?: { text?: string; baseRevision?: number; draftId?: string; fileId?: string; path?: string; name?: string; mime?: string } | null;
}

export interface CoreAiPanelProps {
  draft: { id: string; revision: number } | null;
  content: string;
  brandId?: string;
  disabled: boolean;
  dirty: boolean;
  captionRework?: { slotId: string; reviewId: string; reason?: string | null };
  imageRework?: { slotId: string; reviewId: string; reason?: string | null };
  onSaveDraft?: () => Promise<boolean>;
  onApply: (text: string, executionId: string) => Promise<boolean>;
  onAttach: (file: { id: string; name: string; path: string; mime?: string; kind: 'image' }) => void;
}

function useStudioModels(allowed: boolean) {
  const fetch = useFetch();
  const load = useCallback(async (): Promise<Models> => {
    const response = await fetch('/content-drafts/ai-models');
    if (!response.ok) throw new Error('AI_CONFIGURATION_UNAVAILABLE');
    return response.json();
  }, [fetch]);
  return useSWR<Models>(allowed ? '/content-drafts/ai-models' : null, load, {
    revalidateOnFocus: false, shouldRetryOnError: false,
  });
}

export function CoreAiPanel({ draft, content, brandId, disabled, dirty, captionRework, imageRework, onSaveDraft, onApply, onAttach }: CoreAiPanelProps) {
  const t = useT();
  const fetch = useFetch();
  const permissions = usePermissions();
  const canConfigure = permissions.hasPermission('ai-config', 'update');
  const { data: models, error: modelError, mutate } = useStudioModels(permissions.hasPermission('ai-config', 'read'));
  const [instructions, setInstructions] = useState('');
  const [imagePrompt, setImagePrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [format, setFormat] = useState('png');
  const [textModel, setTextModel] = useState<string | null>(null);
  const [imageModel, setImageModel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [execution, setExecution] = useState<Execution | null>(null);
  const [base, setBase] = useState<{
    draftId: string; revision: number; content: string; rework?: Pick<NonNullable<CoreAiPanelProps['captionRework']>, 'slotId' | 'reviewId'>;
  } | null>(null);
  const [applied, setApplied] = useState(false);
  // Retain the exact intent after a lost response. Explicit recovery replays
  // this idempotency key and payload, never a newly charged request.
  const pending = useRef<{ path: string; body: string } | null>(null);
  const inFlight = useRef(false);
  const pendingStorage = ['AI_IMAGE_OUTPUT_PENDING_STORAGE', 'AI_IMAGE_OUTPUT_NEEDS_RECONCILIATION'];
  const uncertain = Boolean(pending.current || execution && (
    ['RESERVED', 'DISPATCHING', 'UNKNOWN'].includes(execution.status) ||
    pendingStorage.includes(execution.outcomeCode ?? '')
  ));
  const stale = !base || draft?.id !== base.draftId || draft?.revision !== base.revision || content !== base.content || dirty ||
    Boolean(base.rework && (base.rework.slotId !== captionRework?.slotId || base.rework.reviewId !== captionRework?.reviewId));

  const imageStorageUnavailable = t('drive_upload_unavailable', 'Drive uploads are unavailable. Check the storage connection and try again.');
  const failure = t('studio_ai_failed_manual', 'AI could not complete this request. You can keep writing and saving manually. Check provider, model, budget and permissions in Settings.');
  const acceptExecution = (value: Execution) => {
    setExecution(value);
    setApplied(false);
    if (pendingStorage.includes(value.outcomeCode ?? '')) {
      setMessage(t('studio_ai_image_storage_pending', 'The generation receipt is recorded. The image is waiting for verified Drive storage. Check this request to recover it.'));
      return;
    }
    if (value.outcomeCode === 'AI_IMAGE_OUTPUT_UNAVAILABLE') {
      setMessage(t('studio_ai_image_output_unavailable', 'The generation receipt is recorded, but the image could not be recovered. A new generation is a separate paid request.'));
      return;
    }
    setMessage(['UNKNOWN', 'DISPATCHING', 'RESERVED'].includes(value.status)
      ? t('studio_ai_unknown', 'The provider outcome is uncertain. No automatic retry will run. Check this request before starting another.')
      : value.status !== 'SETTLED' || !value.result ? failure : '');
  };

  const dispatch = async (intent: { path: string; body: string }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage('');
    pending.current = intent;
    try {
      const response = await fetch(intent.path, { method: 'POST', body: intent.body });
      const value = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status >= 400 && response.status < 500) pending.current = null;
        if (value?.code === 'AI_IMAGE_DRIVE_STORAGE_UNAVAILABLE') {
          setMessage(imageStorageUnavailable);
        } else if (value?.code === 'AI_BUDGET_REQUIRED') {
          setMessage(t('studio_ai_budget_required', 'Set a daily or monthly AI budget cap in Settings before running paid AI requests.'));
        } else if (value?.code === 'AI_BUDGET_EXCEEDED') {
          setMessage(t('studio_ai_budget_exceeded', 'Organization AI budget cap reached. Increase the cap in Settings to continue.'));
        } else {
          setMessage(failure);
        }
        return;
      }
      if (!value?.id || typeof value.status !== 'string') throw new Error();
      pending.current = null;
      acceptExecution(value);
    } catch {
      setMessage(t('studio_ai_response_lost', 'The response was lost. Check the same request to avoid paying twice. Manual drafting remains available.'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const generateText = (task: 'AI_DRAFT' | 'AI_REFINE' | 'AI_REWORK') => {
    if (!draft || dirty || disabled || busy || uncertain) return;
    const rework = task === 'AI_REWORK' ? captionRework : undefined;
    if (task === 'AI_REWORK' ? !rework || !models?.enabled || !models.credentialConfigured || !models.textModel : !instructions.trim()) return;
    setBase({ draftId: draft.id, revision: draft.revision, content, rework });
    void dispatch({
      path: '/content-drafts/' + encodeURIComponent(draft.id) + '/ai-suggestions',
      body: JSON.stringify({
        commandId: crypto.randomUUID(), revision: draft.revision, task, instructions,
        ...(rework && { slotId: rework.slotId, expectedPreviousReviewId: rework.reviewId }),
      }),
    });
  };

  const generateImage = (fromFeedback = false) => {
    const promptText = imagePrompt.trim() || (fromFeedback && imageRework?.reason ? `Create an improved marketing image addressing reviewer feedback: ${imageRework.reason}` : '');
    if (disabled || uncertain || models?.imageAvailable !== true || !promptText) return;
    setBase(null);
    void dispatch({ path: '/content-drafts/ai-images', body: JSON.stringify({
      commandId: crypto.randomUUID(),
      prompt: promptText,
      brandId: brandId || undefined,
      ...(fromFeedback && imageRework ? {
        draftId: draft?.id,
        slotId: imageRework.slotId,
        expectedPreviousReviewId: imageRework.reviewId,
        feedbackReason: imageRework.reason || undefined,
      } : {}),
      aspectRatio, resolution: '1K', format,
    }) });
  };

  const checkStatus = async () => {
    if (busy) return;
    if (pending.current) return dispatch(pending.current);
    if (!execution) return;
    setBusy(true);
    try {
      const path = '/content-drafts/ai-executions/' + encodeURIComponent(execution.id);
      const response = execution.status === 'UNKNOWN' || pendingStorage.includes(execution.outcomeCode ?? '')
        ? await fetch(path + '/reconcile', { method: 'POST' })
        : await fetch(path);
      if (!response.ok) throw new Error();
      acceptExecution(await response.json());
    } catch { setMessage(failure); }
    finally { setBusy(false); }
  };

  const saveModels = async () => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/content-drafts/ai-models', { method: 'PUT', body: JSON.stringify({
        textModel: textModel ?? models?.textModel ?? models?.suggestedTextModel ?? '',
        imageModel: imageModel ?? models?.imageModel ?? models?.suggestedImageModel ?? '',
      }) });
      if (!response.ok) throw new Error();
      await mutate();
      setMessage(t('studio_ai_models_saved', 'Verified models saved.'));
    } catch { setMessage(failure); }
    finally { setBusy(false); }
  };

  return <section className="xl:col-span-12 flex flex-col gap-4 rounded-[12px] border border-newTableBorder bg-newBgColorInner p-4">
    <h2 className="font-semibold">{t('studio_ai_panel', 'AI Assistant')}</h2>
    <p className="text-sm text-newTableText">{t('studio_ai_manual_available', 'AI suggestions need a configured provider, verified models and available budget. Writing, uploading and saving work without AI.')}</p>
    <Link href="/settings" className="text-sm underline">{t('studio_ai_settings', 'Configure AI and budget in Settings')}</Link>
    {modelError && <p role="alert" className="text-sm text-dangerText">{failure}</p>}
    {models && <p className="text-sm text-newTableText">{models.enabled && models.credentialConfigured
      ? [models.textModel, models.imageModel].filter(Boolean).join(' · ') || t('studio_ai_models_required', 'Select verified text and image models.')
      : t('studio_ai_not_configured', 'AI is unavailable for this workspace. Configure it in Settings or continue manually.')}</p>}
    {models?.enabled && models.credentialConfigured && models.budgetConfigured === false && (
      <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-textColor">
        <span>{t('studio_ai_budget_required', 'Set a daily or monthly AI budget cap in Settings before running paid AI requests.')}</span>
        <Link href="/integrations-hub" className="font-semibold underline">
          {t('studio_ai_set_budget_now', 'Set AI Budget →')}
        </Link>
      </div>
    )}
    {canConfigure && models && <details>
      <summary className="cursor-pointer text-sm">{t('studio_ai_model_settings', 'Task models')}</summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Input disableForm name="studio-text-model" label={t('studio_ai_text_model', 'Text model')} aria-label={t('studio_ai_text_model', 'Text model')} value={textModel ?? models.textModel ?? models.suggestedTextModel} onChange={(event) => setTextModel(event.target.value)} />
        <Input disableForm name="studio-image-model" label={t('studio_ai_image_model', 'Image model')} aria-label={t('studio_ai_image_model', 'Image model')} value={imageModel ?? models.imageModel ?? models.suggestedImageModel} onChange={(event) => setImageModel(event.target.value)} />
        <Button secondary loading={busy} onClick={saveModels}>{t('studio_ai_save_models', 'Verify and save models')}</Button>
      </div>
    </details>}
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-3">
        <Textarea disableForm name="studio-ai-instructions" label={t('studio_ai_text_instruction', 'Text instructions')} aria-label={t('studio_ai_text_instruction', 'Text instructions')} maxLength={4096} value={instructions} onChange={(event) => setInstructions(event.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'hook', label: t('studio_preset_hook', 'Improve hook'), prompt: t('studio_preset_hook_prompt', 'Rewrite the opening hook to immediately grab Facebook readers in the first 2 lines.') },
            { key: 'professional', label: t('studio_preset_tone', 'Professional tone'), prompt: t('studio_preset_tone_prompt', 'Refine the tone to be clear, trustworthy, and aligned with our brand voice.') },
            { key: 'shorten', label: t('studio_preset_shorten', 'Shorten'), prompt: t('studio_preset_shorten_prompt', 'Make the post tighter, punchier, and easier to scan on mobile.') },
            { key: 'cta', label: t('studio_preset_cta', 'Stronger CTA'), prompt: t('studio_preset_cta_prompt', 'Add a clear, engaging call-to-action at the end to drive comments or inbox messages.') },
          ].map((preset) => (
            <button
              key={preset.key}
              type="button"
              disabled={disabled || busy}
              onClick={() => setInstructions(preset.prompt)}
              className="rounded-full border border-newTableBorder bg-newBgColor px-2.5 py-1 text-xs text-newTableText hover:border-btnPrimary hover:text-textColor disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>
        {(!draft || dirty) && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-newTableText">{t('studio_ai_save_first', 'Save the current draft before requesting contextual text suggestions.')}</p>
            {onSaveDraft && (
              <Button secondary disabled={disabled || busy} onClick={() => void onSaveDraft()}>
                {t('studio_ai_save_draft_now', 'Save draft now')}
              </Button>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button disabled={disabled || !draft || dirty || uncertain || !instructions.trim()} loading={busy} onClick={() => generateText('AI_DRAFT')}>{t('studio_ai_suggest_text', 'Suggest text')}</Button>
          <Button secondary disabled={disabled || !draft || dirty || uncertain || !instructions.trim()} loading={busy} onClick={() => generateText('AI_REFINE')}>{t('studio_ai_suggest_refinement', 'Suggest a revision')}</Button>
        </div>
        {captionRework && <div className="flex flex-col items-start gap-2 rounded-lg border border-newTableBorder p-3">
          <p className="font-medium">{t('studio_ai_caption_feedback', 'Caption review feedback')}</p>
          {captionRework.reason && <p className="whitespace-pre-wrap break-words text-sm">{captionRework.reason}</p>}
          <Button secondary disabled={disabled || !draft || dirty || busy || uncertain ||
            !models?.enabled || !models.credentialConfigured || !models.textModel}
            loading={busy} onClick={() => generateText('AI_REWORK')}>
            {t('studio_ai_caption_rework', 'Ask AI to revise from feedback')}
          </Button>
        </div>}
      </div>
      <div className="flex flex-col gap-3">
        <Textarea disableForm name="studio-ai-image-prompt" label={t('studio_ai_image_prompt', 'New image description')} aria-label={t('studio_ai_image_prompt', 'New image description')} maxLength={4096} value={imagePrompt} onChange={(event) => setImagePrompt(event.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Select disableForm name="studio-ai-ratio" label={t('studio_ai_ratio', 'Aspect ratio')} aria-label={t('studio_ai_ratio', 'Aspect ratio')} value={aspectRatio} onChange={(event) => setAspectRatio(event.target.value)}>
            {['1:1', '4:3', '3:4', '16:9', '9:16'].map((ratio) => <option key={ratio}>{ratio}</option>)}
          </Select>
          <Select disableForm name="studio-ai-format" label={t('studio_ai_image_format', 'Image format')} aria-label={t('studio_ai_image_format', 'Image format')} value={format} onChange={(event) => setFormat(event.target.value)}>
            {['png', 'jpeg', 'webp'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </Select>
        </div>
        {models?.enabled && models.imageAvailable === false && (
          <p role="status" className="text-sm text-newTableText">{imageStorageUnavailable}</p>
        )}
        <Button disabled={disabled || uncertain || models?.imageAvailable !== true || !imagePrompt.trim()} loading={busy} onClick={() => generateImage(false)}>{t('studio_ai_new_image', 'Generate a new image')}</Button>
        {imageRework && (
          <div className="flex flex-col items-start gap-2 rounded-lg border border-newTableBorder p-3">
            <p className="font-medium">{t('studio_ai_image_feedback', 'Image review feedback')}</p>
            {imageRework.reason && <p className="whitespace-pre-wrap break-words text-sm">{imageRework.reason}</p>}
            <Button
              secondary
              disabled={disabled || busy || uncertain || models?.imageAvailable !== true}
              loading={busy}
              onClick={() => generateImage(true)}
            >
              {t('studio_ai_image_rework', 'Generate fresh image from feedback')}
            </Button>
          </div>
        )}
      </div>
    </div>
    {message && <p role="status" className="text-sm text-newTableText">{message}</p>}
    {execution && <div className="flex flex-col gap-2 rounded-[8px] border border-newTableBorder p-3 text-sm">
      <p>{execution.status} · {execution.actualModel || execution.requestedModel} · {execution.costUsd ?? execution.quotedUsd} USD</p>
      {execution.status === 'SETTLED' && execution.result?.text && <>
        <div className="grid gap-3 md:grid-cols-2">
          <pre className="whitespace-pre-wrap break-words">{base?.content}</pre>
          <pre className="whitespace-pre-wrap break-words">{execution.result.text}</pre>
        </div>
        {stale && <p>{t('studio_ai_stale', 'The draft changed. This suggestion cannot replace your current edits. Copy text manually or request a new suggestion after saving.')}</p>}
        <Button secondary disabled={disabled || stale || applied || execution.result.draftId !== draft?.id || execution.result.baseRevision !== draft?.revision} onClick={async () => {
          if (stale || !execution.result?.text) return;
          if (await onApply(execution.result.text, execution.id)) setApplied(true);
        }}>{t('studio_ai_apply_save', 'Apply and save suggestion')}</Button>
      </>}
      {execution.status === 'SETTLED' && execution.result?.fileId && <>
        <Link href="/files" className="underline">{t('studio_ai_image_in_files', 'Generated image saved in Files')}</Link>
        {execution.result.path && <Button secondary disabled={disabled || applied} onClick={() => {
          const file = execution.result!;
          if (!file.path || !file.fileId) return;
          onAttach({ id: file.fileId, name: file.name || file.fileId, path: file.path, mime: file.mime, kind: 'image' });
          setApplied(true);
        }}>{t('studio_ai_attach_image', 'Attach generated image')}</Button>}
      </>}
    </div>}
    {uncertain && <Button secondary loading={busy} onClick={checkStatus}>{t('studio_ai_check_request', 'Check this request')}</Button>}
  </section>;
}
