'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

const VN_TZ = 'Asia/Ho_Chi_Minh';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { useVariables } from '@postmill-ai/react/helpers/variable.context';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useIntegrationList, type ConnectedIntegration } from '@postmill-ai/frontend/components/launches/helpers/use.integration.list';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { ErrorState } from '@postmill-ai/frontend/components/analytics/kit/states';
import { LoadingRows } from '@postmill-ai/frontend/components/ui/loading-rows';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import {
  type DraftReview,
  type DraftAttachment,
  type ReviewQueue,
  type ReviewStatus,
  draftReviewChangeLabel,
  draftComponentRoleLabel,
  useDraftReviews,
  useDraftReviewStatus,
} from '@postmill-ai/frontend/components/studio/draft-review-panel';

const linkClass = 'text-sm font-medium text-btnPrimaryAccent underline';
const fieldClass = 'rounded-lg border border-newTableBorder bg-newBgColor px-3 py-2 text-textColor';
const reviewStatuses: ReviewStatus[] = ['PENDING', 'CHANGES_REQUESTED', 'APPROVED', 'INVALIDATED'];
const reviewQueues: ReviewQueue[] = ['ALL', 'HUMAN', 'AI', 'HYBRID', 'PACKAGE', 'CHANGES_REQUESTED'];

function ReviewOriginalPreview({ file, url }: { file: DraftAttachment; url: string }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  if (failed) return <p role="status" className="text-sm text-dangerText">
    {t('draft_review_preview_unavailable', 'Could not load this original. Reopen the preview to retry.')}
  </p>;
  return file.mime.startsWith('video/')
    ? <video src={url} controls preload="metadata" aria-label={file.name} className="max-h-[240px] w-full object-contain" onError={() => setFailed(true)}>
        <track kind="captions" label={t('no_captions', 'No captions')} />
      </video>
    : <Image src={url} alt={file.name} width={960} height={540} unoptimized className="max-h-[240px] w-full object-contain" onError={() => setFailed(true)} />;
}

function ReviewCard({ review, previousReview, refresh, previewKey, setPreviewKey, facebookPages }: {
  review: DraftReview; previousReview?: DraftReview | null; refresh: () => Promise<unknown>;
  previewKey: string | null; setPreviewKey: (key: string | null) => void;
  facebookPages: ConnectedIntegration[];
}) {
  const t = useT();
  const fetch = useFetch();
  const router = useRouter();
  const user = useUser();
  const permissions = usePermissions();
  const { backendUrl } = useVariables();
  const status = useDraftReviewStatus();
  const canManage = permissions.isResolved && permissions.hasPermission('posts', 'manage');
  const canCreateBrief = permissions.isResolved && permissions.hasPermission('posts', 'create');
  const canDecide = canManage && review.status === 'PENDING' && !!user?.id && user.id !== review.submittedById &&
    user.id !== review.component?.materialActorId && user.id !== review.captionProvenance?.initiatingActorId;
  const handoffReady = review.handoffState === 'READY';
  const [reason, setReason] = useState('');
  const [changeTarget, setChangeTarget] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>([]);
  const [scheduledVnTime, setScheduledVnTime] = useState('');
  const [confirmLivePublish, setConfirmLivePublish] = useState(false);
  const [compareImages, setCompareImages] = useState(false);
  const [showLearningForm, setShowLearningForm] = useState(false);
  const [learningTitle, setLearningTitle] = useState('');
  const [learningObjective, setLearningObjective] = useState('');
  const [learningNotes, setLearningNotes] = useState('');
  const [createdBriefId, setCreatedBriefId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<'approve' | 'changes' | 'receipt' | 'publish' | 'metrics' | 'brief' | null>(null);
  const inFlight = useRef(false);
  const endpoint = `/content-drafts/${encodeURIComponent(review.draftId)}/reviews/${encodeURIComponent(review.id)}`;

  const currentImages = review.attachments.filter((a) => a.mime.startsWith('image/'));
  const previousImages = (previousReview?.attachments || []).filter((a) => a.mime.startsWith('image/'));
  const canCompareImages = currentImages.length > 0 && previousImages.length > 0 && Boolean(previousReview);

  const togglePageSelection = (pageId: string) => {
    setSelectedPageIds((prev) => (prev.includes(pageId) ? prev.filter((id) => id !== pageId) : [...prev, pageId]));
  };

  async function publishToFacebookPage() {
    if (inFlight.current || selectedPageIds.length === 0 || !confirmLivePublish) return;
    inFlight.current = true;
    setBusy('publish');
    setFeedback(null);
    try {
      const commandId = `fbpub-${review.id.slice(0, 16)}-${Date.now()}`;
      const scheduledIso = scheduledVnTime.trim()
        ? dayjs.tz(scheduledVnTime.trim(), VN_TZ).toISOString()
        : undefined;
      const response = await fetch(
        `/integrations/meta/drafts/${encodeURIComponent(review.draftId)}/reviews/${encodeURIComponent(review.id)}/publish`,
        {
          method: 'POST',
          body: JSON.stringify({
            integrationIds: selectedPageIds,
            commandId,
            confirmPublish: true,
            ...(scheduledIso ? { scheduledAt: scheduledIso } : {}),
          }),
        },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof body?.message === 'string' ? body.message : t('workspace_update_failed', 'Update failed'));
      }
      setConfirmLivePublish(false);
      await refresh();
      setFeedback({
        error: false,
        text: scheduledIso
          ? t('meta_publish_scheduled_ok', 'Scheduled Facebook Page publication (UTC+7). Approval & bytes will be re-verified before publish.')
          : t('meta_publish_verified', 'Published to Facebook Page with verified receipt.'),
      });
    } catch (error) {
      setFeedback({
        error: true,
        text: error instanceof Error ? error.message : t('workspace_update_failed', 'Update failed'),
      });
      await refresh().catch(() => undefined);
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function createLearningBrief() {
    if (inFlight.current || !learningTitle.trim() || !learningObjective.trim()) return;
    inFlight.current = true;
    setBusy('brief');
    setFeedback(null);
    try {
      const response = await fetch('/content-briefs', {
        method: 'POST',
        body: JSON.stringify({
          commandId: `learn-${review.id.slice(0, 14)}-${Date.now()}`,
          title: learningTitle.trim(),
          objective: learningObjective.trim(),
          instructions: learningNotes.trim() || learningObjective.trim(),
          brandId: review.brandId ?? null,
          campaignId: review.campaignId ?? null,
          itemIds: [],
          reviewIds: [review.id],
          performanceNotes: learningNotes.trim(),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.id) {
        throw new Error(typeof body?.message === 'string' ? body.message : t('workspace_update_failed', 'Update failed'));
      }
      setCreatedBriefId(body.id);
      setShowLearningForm(false);
      setFeedback({ error: false, text: t('learning_brief_created', 'Learning brief created from observed post results.') });
    } catch (error) {
      setFeedback({
        error: true,
        text: error instanceof Error ? error.message : t('workspace_update_failed', 'Update failed'),
      });
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function startDraftFromLearningBrief(briefId: string) {
    try {
      const res = await fetch(`/content-briefs/${encodeURIComponent(briefId)}/draft`, {
        method: 'POST',
        body: JSON.stringify({ commandId: `ldraft-${briefId.slice(0, 14)}-${Date.now()}` }),
      });
      const draft = await res.json().catch(() => ({}));
      if (res.ok && draft?.id) {
        router.push(`/studio?draftId=${encodeURIComponent(draft.id)}`);
      }
    } catch {
      // User can also click the Brief link directly.
    }
  }

  async function syncMetrics() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy('metrics');
    setFeedback(null);
    try {
      const response = await fetch(
        `/integrations/meta/drafts/${encodeURIComponent(review.draftId)}/reviews/${encodeURIComponent(review.id)}/metrics/sync`,
        { method: 'POST' },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof body?.message === 'string' ? body.message : t('workspace_update_failed', 'Update failed'));
      }
      await refresh();
      setFeedback({ error: false, text: t('meta_metrics_synced', 'Observed post metrics synced from Meta.') });
    } catch (error) {
      setFeedback({
        error: true,
        text: error instanceof Error ? error.message : t('workspace_update_failed', 'Update failed'),
      });
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function update(action: 'approve' | 'changes' | 'receipt') {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(action);
    setFeedback(null);
    try {
      const isReceipt = action === 'receipt';
      const response = await fetch(`${endpoint}/${isReceipt ? 'manual-receipt' : 'decision'}`, {
        method: 'POST',
        body: JSON.stringify(isReceipt ? { url: receiptUrl.trim() } : {
          decision: action === 'approve' ? 'APPROVE' : 'REQUEST_CHANGES',
          ...(action === 'changes' ? {
            reason: reason.trim(),
            ...(changeTarget ? { changeTarget } : {}),
          } : {}),
        }),
      });
      if (!response.ok) throw new Error();
      await refresh();
    } catch {
      setFeedback({ error: true, text: t('workspace_update_failed', 'Update failed') });
      await refresh().catch(() => undefined);
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function copyCaption() {
    try {
      const response = await fetch(endpoint + '/handoff');
      if (!response.ok) {
        await refresh();
        setFeedback({ error: true, text: t('draft_review_handoff_changed', 'The handoff changed. Refresh the review before copying.') });
        return;
      }
      const current: DraftReview = await response.json();
      await navigator.clipboard.writeText(current.content);
      setFeedback({ error: false, text: t('copied_to_clipboard', 'Copied to clipboard') });
    } catch {
      setFeedback({ error: true, text: t('draft_review_copy_failed', 'Select the text and copy it manually.') });
    }
  }

  return (
    <article id={review.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-newTableBorder bg-newBgColorInner p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">{review.component ? draftComponentRoleLabel(review.component.role, t) :
            review.target?.name || t('draft_review_editorial', 'Editorial review')}</h2>
          {review.originSummary && (
            <span className="rounded-full border border-newTableBorder bg-newBgColor px-2 py-0.5 text-xs text-newTableText">
              {review.originSummary === 'AI'
                ? t('approvals_queue_ai', 'AI produced')
                : review.originSummary === 'HYBRID'
                  ? t('approvals_queue_hybrid', 'Hybrid')
                  : t('approvals_queue_human', 'Human produced')}
            </span>
          )}
        </div>
        <p className="text-sm">
          {t('draft_review_revision', 'Revision {{number}}', { number: review.revision })} · {status(review.status)}
        </p>
      </div>
      {review.captionProvenance && <p className="text-sm text-newTableText">
        {review.captionProvenance.origin === 'AI'
          ? t('studio_caption_origin_ai', 'AI caption · {{model}}', { model: review.captionProvenance.model })
          : t('studio_caption_origin_hybrid', 'AI caption edited by a person · {{model}}', { model: review.captionProvenance.model })}
      </p>}
      {review.content && <p className="whitespace-pre-wrap break-words rounded-lg bg-newBgColor p-3">{review.content}</p>}
      {review.attachments.length > 0 && (
        <div className="flex flex-col gap-2">
          {canCompareImages && (
            <div>
              <Button secondary type="button" onClick={() => setCompareImages((prev) => !prev)}>
                {compareImages
                  ? t('approvals_hide_compare', 'Hide side-by-side comparison')
                  : t('approvals_compare_previous_image', 'Compare previous vs new image')}
              </Button>
            </div>
          )}
          {compareImages && canCompareImages && previousReview && (
            <div className="grid gap-3 rounded-lg border border-newTableBorder bg-newBgColor p-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-newTableText">
                  {t('approvals_previous_version', 'Previous revision ({{rev}})', { rev: previousReview.revision })}
                </span>
                <ReviewOriginalPreview
                  file={previousImages[0]}
                  url={`${(backendUrl || '').replace(/\/$/, '')}/content-drafts/${encodeURIComponent(previousReview.draftId)}/reviews/${encodeURIComponent(previousReview.id)}/attachments/${encodeURIComponent(previousImages[0].fileId)}?inline=1`}
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-btnPrimaryAccent">
                  {t('approvals_current_version', 'Current revision ({{rev}})', { rev: review.revision })}
                </span>
                <ReviewOriginalPreview
                  file={currentImages[0]}
                  url={`${(backendUrl || '').replace(/\/$/, '')}${endpoint}/attachments/${encodeURIComponent(currentImages[0].fileId)}?inline=1`}
                />
              </div>
            </div>
          )}
          <ol className="grid gap-2 sm:grid-cols-2">
            {review.attachments.map((file) => {
              const url = (backendUrl || '').replace(/\/$/, '') + `${endpoint}/attachments/${encodeURIComponent(file.fileId)}`;
              const key = review.id + ':' + file.fileId;
              const previewing = key === previewKey;
              return (
                <li key={file.fileId} className="flex min-w-0 flex-col gap-2 rounded-lg border border-newTableBorder p-2">
                  {previewing && <ReviewOriginalPreview file={file} url={url + '?inline=1'} />}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button secondary aria-expanded={previewing} onClick={() => setPreviewKey(previewing ? null : key)}>
                      {previewing ? t('close', 'Close') : t('preview', 'Preview')}
                    </Button>
                    <a className={linkClass + ' break-all'} href={url} download={file.name}>{t('download', 'Download')} {file.name}</a>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {review.reason && (
        <p className="break-words whitespace-pre-wrap text-sm">
          <strong>{draftReviewChangeLabel(review, t)}</strong>{' '}{review.reason}
        </p>
      )}
      <Link href={`/studio?draftId=${encodeURIComponent(review.draftId)}`} className={linkClass}>
        {t('approvals_edit_in_studio', 'Open in Studio')}
      </Link>
      {canDecide && (
        <div className="flex flex-wrap items-end gap-2">
          <Button loading={busy === 'approve'} disabled={busy !== null} onClick={() => void update('approve')}>{t('approve', 'Approve')}</Button>
          {!review.component && <label className="flex flex-col gap-1 text-sm">
            {t('draft_review_change_target', 'What needs changes?')}
            <select className={fieldClass} value={changeTarget} onChange={(event) => setChangeTarget(event.target.value)}>
              <option value="">{t('draft_review_change_package', 'Entire submission')}</option>
              {review.content.trim() && <option value="caption">{t('draft_review_change_caption', 'Caption')}</option>}
              {review.attachments.map((file) => <option key={file.fileId} value={`file:${file.fileId}`}>{file.name}</option>)}
            </select>
          </label>}
          <label className="flex flex-col gap-1 text-sm">
            {t('approvals_rejection_reason', 'Reason')}
            <input className={fieldClass} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} />
          </label>
          <Button secondary loading={busy === 'changes'} disabled={!reason.trim() || busy !== null} onClick={() => void update('changes')}>
            {t('draft_review_request_changes', 'Request changes')}
          </Button>
        </div>
      )}
      {review.receipt ? (
        <div className="flex flex-col gap-2 rounded-lg border border-newTableBorder bg-newBgColor p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {review.receipt.status === 'PROVIDER_VERIFIED'
                ? t('draft_review_provider_verified', 'Published via Meta Graph API (Verified receipt)')
                : review.receipt.status === 'SCHEDULED'
                  ? t('draft_review_scheduled', 'Scheduled for {{time}} (UTC+7)', {
                      time: review.receipt.scheduledAt
                        ? dayjs(review.receipt.scheduledAt).tz(VN_TZ).format('DD/MM/YYYY HH:mm')
                        : '—',
                    })
                  : review.receipt.status === 'CANCELLED_STALE'
                    ? t('draft_review_cancelled_stale', 'Scheduled publish cancelled — content changed before publish time')
                    : review.receipt.status === 'UNKNOWN'
                      ? t('draft_review_publish_unknown', 'Publish outcome unconfirmed — reconcile before retrying')
                      : t('draft_review_reported', 'Reported manually')}{' '}
              {review.receipt.url && (
                <a className={linkClass} href={review.receipt.url} target="_blank" rel="noopener noreferrer">
                  {t('original_link', 'Original link')}
                </a>
              )}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {review.receipt.status === 'PROVIDER_VERIFIED' && canManage && (
                <Button secondary loading={busy === 'metrics'} disabled={busy !== null} onClick={() => void syncMetrics()}>
                  {t('meta_sync_metrics', 'Sync metrics')}
                </Button>
              )}
              {(review.receipt.status === 'PROVIDER_VERIFIED' || review.receipt.status === 'MANUAL_REPORTED') && canCreateBrief && (
                <Button
                  secondary
                  type="button"
                  onClick={() => {
                    setShowLearningForm((prev) => !prev);
                    if (!learningTitle) {
                      setLearningTitle(
                        t('learning_brief_default_title', 'Follow-up brief · {{page}}', {
                          page: review.receipt?.pageName || review.target?.name || `Rev ${review.revision}`,
                        }),
                      );
                    }
                    if (!learningObjective) {
                      setLearningObjective(t('learning_brief_default_objective', 'Apply verified post performance learnings to the next content piece.'));
                    }
                  }}
                >
                  {t('learning_brief_open_btn', 'Create Brief from Learning')}
                </Button>
              )}
            </div>
          </div>
          {review.receipt.pageReceipts && review.receipt.pageReceipts.length > 1 && (
            <div className="flex flex-wrap gap-2 text-xs text-newTableText">
              {review.receipt.pageReceipts.map((pr) => (
                <span key={pr.channelId} className="rounded-md border border-newTableBorder px-2 py-0.5">
                  {pr.pageName}: {pr.status}
                  {pr.url && pr.status === 'PROVIDER_VERIFIED' && (
                    <> · <a className="underline text-btnPrimaryAccent" href={pr.url} target="_blank" rel="noopener noreferrer">{t('open', 'Open')}</a></>
                  )}
                </span>
              ))}
            </div>
          )}
          {review.receipt.metrics && (
            <p className="text-xs text-newTableText">
              {t('meta_metrics_summary', 'Likes: {{likes}} · Comments: {{comments}} · Shares: {{shares}} · Reach: {{reach}}', {
                likes: review.receipt.metrics.likes ?? '—',
                comments: review.receipt.metrics.comments ?? '—',
                shares: review.receipt.metrics.shares ?? '—',
                reach: review.receipt.metrics.reach ?? '—',
              })}
            </p>
          )}
          {showLearningForm && (
            <div className="flex flex-col gap-2 rounded-lg border border-newTableBorder bg-newBgColorInner p-3">
              <label className="flex flex-col gap-1 text-xs font-medium">
                {t('brief_title', 'Brief title')}
                <input className={fieldClass} value={learningTitle} onChange={(e) => setLearningTitle(e.target.value)} maxLength={200} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                {t('brief_objective', 'Objective')}
                <input className={fieldClass} value={learningObjective} onChange={(e) => setLearningObjective(e.target.value)} maxLength={1000} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                {t('learning_brief_notes', 'What worked / key takeaway')}
                <textarea
                  className={fieldClass}
                  rows={2}
                  value={learningNotes}
                  onChange={(e) => setLearningNotes(e.target.value)}
                  placeholder={t('learning_brief_notes_placeholder', 'e.g. Short question hook drove strong comments; reuse structure next week.')}
                  maxLength={2000}
                />
              </label>
              <div className="flex flex-wrap justify-end gap-2">
                <Button secondary type="button" onClick={() => setShowLearningForm(false)}>{t('cancel', 'Cancel')}</Button>
                <Button
                  type="button"
                  loading={busy === 'brief'}
                  disabled={busy !== null || !learningTitle.trim() || !learningObjective.trim()}
                  onClick={() => void createLearningBrief()}
                >
                  {t('learning_brief_save', 'Save Learning Brief')}
                </Button>
              </div>
            </div>
          )}
          {createdBriefId && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <Link href={`/briefs?briefId=${encodeURIComponent(createdBriefId)}`} className={linkClass}>
                {t('learning_brief_view', 'Open Learning Brief →')}
              </Link>
              <Button secondary type="button" onClick={() => void startDraftFromLearningBrief(createdBriefId)}>
                {t('brief_start_draft', 'Start content draft')}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          {handoffReady && (
            <div className="flex flex-col gap-2 rounded-lg border border-newTableBorder p-3">
              <h3 className="font-semibold">{t('draft_review_handoff', 'Ready for manual posting')}</h3>
              <div className="flex flex-wrap items-center gap-2">
                <Button secondary onClick={() => void copyCaption()}>{t('copy', 'Copy')}</Button>
                <a className={linkClass} href={review.target?.url} target="_blank" rel="noopener noreferrer">{review.target?.name}</a>
              </div>
              {canManage && (
                <form onSubmit={(event) => { event.preventDefault(); void update('receipt'); }} className="flex flex-wrap items-end gap-2">
                  <label className="flex flex-col gap-1 text-sm">
                    {t('draft_review_receipt_url', 'Published post URL')}
                    <input
                      className={fieldClass}
                      value={receiptUrl}
                      onChange={(event) => setReceiptUrl(event.target.value)}
                      type="url"
                      required
                      maxLength={2048}
                    />
                  </label>
                  <Button type="submit" disabled={!receiptUrl.trim() || busy !== null} loading={busy === 'receipt'}>
                    {t('draft_review_record_receipt', 'Record manual result')}
                  </Button>
                </form>
              )}
            </div>
          )}
          {canManage && review.status === 'APPROVED' && !review.component && facebookPages.length > 0 && (
            <div className="flex flex-col gap-3 rounded-lg border border-newTableBorder p-3">
              <h3 className="font-semibold">{t('meta_controlled_publish_title', 'Controlled Facebook Page Publish')}</h3>
              <div className="flex flex-col gap-1 text-sm">
                <span className="font-medium">{t('meta_select_pages_multi', 'Target Facebook Page(s)')}</span>
                <div className="flex flex-wrap gap-3">
                  {facebookPages.map((page) => (
                    <label key={page.id} className="flex items-center gap-1.5 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedPageIds.includes(page.id)}
                        onChange={() => togglePageSelection(page.id)}
                      />
                      <span>{page.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  {t('meta_schedule_vn_optional', 'Schedule time (Vietnam UTC+7, optional)')}
                  <input
                    type="datetime-local"
                    className={fieldClass}
                    value={scheduledVnTime}
                    onChange={(event) => setScheduledVnTime(event.target.value)}
                  />
                </label>
                <label className="flex items-center gap-2 text-xs text-newTableText">
                  <input
                    type="checkbox"
                    checked={confirmLivePublish}
                    onChange={(event) => setConfirmLivePublish(event.target.checked)}
                  />
                  {t('meta_confirm_live_publish', 'Confirm authorized publication of exact approved material')}
                </label>
                <Button
                  loading={busy === 'publish'}
                  disabled={selectedPageIds.length === 0 || !confirmLivePublish || busy !== null}
                  onClick={() => void publishToFacebookPage()}
                >
                  {scheduledVnTime.trim()
                    ? t('meta_schedule_approved', 'Schedule Publication (UTC+7)')
                    : t('meta_publish_approved', 'Publish to Facebook Page')}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
      {feedback && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-dangerText' : 'text-positive'}>{feedback.text}</p>}
    </article>
  );
}

export function DraftReviewsWorkspace() {
  const t = useT();
  const search = useSearchParams();
  const draftId = search.get('draftId');
  const reviewId = search.get('reviewId');
  const [filter, setFilter] = useState<ReviewStatus | ''>('');
  const [queue, setQueue] = useState<ReviewQueue>('ALL');
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const statusLabel = useDraftReviewStatus();
  const { data: integrations } = useIntegrationList<ConnectedIntegration[]>();
  const facebookPages = (integrations || []).filter(
    (ch) => ch.identifier === 'facebook' && !ch.disabled && !ch.refreshNeeded && !ch.inBetweenSteps,
  );
  const [{ forDraft, page: requestedPage }, setPage] = useState<{ forDraft: string | null; page: number }>({ forDraft: draftId, page: 0 });
  const page = forDraft === draftId ? requestedPage : 0;
  const { data, error, isLoading, mutate } = useDraftReviews(draftId, page, filter || undefined, true, queue);
  const items = data?.items ?? [];
  const focused = reviewId ? items.find((review) => review.id === reviewId) : null;
  const ordered = focused ? [focused, ...items.filter((review) => review.id !== focused.id)] : items;

  const queueLabels: Record<ReviewQueue, string> = {
    ALL: t('approvals_queue_all', 'All'),
    HUMAN: t('approvals_queue_human', 'Human produced'),
    AI: t('approvals_queue_ai', 'AI produced'),
    HYBRID: t('approvals_queue_hybrid', 'Hybrid'),
    PACKAGE: t('approvals_queue_package', 'Final package'),
    CHANGES_REQUESTED: t('approvals_queue_changes', 'Needs revision'),
  };

  return (
    <div className="flex flex-col gap-4 p-4 lg:p-6">
      <PageHeader
        title={t('approvals_title', 'Approval Center')}
        action={<Link className={linkClass} href={draftId ? '/approvals' : '/approvals?legacy=1'}>
          {draftId ? t('approvals_tab_all', 'All Drafts') : t('draft_review_legacy', 'Previous post approvals')}
        </Link>}
      />
      {!draftId && (
        <div role="tablist" aria-label={t('approvals_queues_label', 'Review queues')} className="flex flex-wrap gap-2">
          {reviewQueues.map((q) => (
            <button
              key={q}
              type="button"
              role="tab"
              aria-selected={queue === q}
              onClick={() => {
                setQueue(q);
                setPage({ forDraft: draftId, page: 0 });
              }}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                queue === q
                  ? 'border-btnPrimary bg-btnPrimary text-white'
                  : 'border-newTableBorder bg-newBgColorInner text-textColor hover:bg-boxHover'
              }`}
            >
              {queueLabels[q]}
            </button>
          ))}
        </div>
      )}
      <label className="flex w-fit flex-col gap-1 text-sm">
        {t('draft_review_status_filter', 'Review status')}
        <select className={fieldClass} value={filter} onChange={(event) => {
          const value = event.target.value;
          setFilter(reviewStatuses.find((status) => status === value) ?? '');
          setPage({ forDraft: draftId, page: 0 });
        }}>
          <option value="">{t('approvals_tab_all', 'All Drafts')}</option>
          {reviewStatuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
        </select>
      </label>
      {error ? <ErrorState onRetry={() => void mutate()} />
        : isLoading ? <LoadingRows />
          : ordered.length ? ordered.map((review) => {
              const previousReview = review.component?.previousReviewId
                ? items.find((candidate) => candidate.id === review.component?.previousReviewId)
                : items.find((candidate) =>
                    candidate.draftId === review.draftId &&
                    candidate.id !== review.id &&
                    candidate.revision < review.revision &&
                    candidate.attachments.some((a) => a.mime.startsWith('image/')),
                  );
              return (
                <ReviewCard
                  key={review.id}
                  review={review}
                  previousReview={previousReview}
                  refresh={mutate}
                  previewKey={previewKey}
                  setPreviewKey={setPreviewKey}
                  facebookPages={facebookPages}
                />
              );
            })
            : <EmptyState title={t('approvals_empty_title', 'No drafts to review')} />}
      {(page > 0 || data?.hasMore) && (
        <div className="flex gap-2">
          <Button secondary disabled={page === 0} onClick={() => setPage({ forDraft: draftId, page: page - 1 })}>{t('previous', 'Previous')}</Button>
          <Button secondary disabled={!data?.hasMore} onClick={() => setPage({ forDraft: draftId, page: page + 1 })}>{t('next', 'Next')}</Button>
        </div>
      )}
    </div>
  );
}
