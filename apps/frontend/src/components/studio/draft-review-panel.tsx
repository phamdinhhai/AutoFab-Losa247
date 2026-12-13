'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import useSWR from 'swr';
import useSWRInfinite from 'swr/infinite';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';

export interface DraftAttachment {
  fileId: string;
  name: string;
  path: string;
  mime: string;
  checksum: string;
  size: number;
}

export type ReviewStatus = 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED' | 'INVALIDATED';
export type ReviewQueue = 'ALL' | 'HUMAN' | 'AI' | 'HYBRID' | 'PACKAGE' | 'CHANGES_REQUESTED';

interface ManualTarget {
  id: string;
  name: string;
  url: string;
  kind: 'MANUAL' | 'FACEBOOK_GROUP' | 'FACEBOOK_PAGE';
}

export interface DraftReview {
  id: string;
  draftId: string;
  revision: number;
  status: ReviewStatus;
  content: string;
  originSummary?: 'HUMAN' | 'AI' | 'HYBRID';
  captionProvenance?: { origin: 'AI' | 'HYBRID'; model: string; initiatingActorId?: string } | null;
  attachments: DraftAttachment[];
  brandId: string | null;
  campaignId: string | null;
  materialHash: string;
  target: ManualTarget | null;
  component?: {
    slotId: string; role: ComponentRole; submittedVia?: 'HUMAN' | 'AI'; materialActorId?: string | null; previousReviewId?: string | null;
  } | null;
  submittedById: string;
  decidedById: string | null;
  reason: string | null;
  changeTarget?: string | null;
  createdAt: string;
  handoffState: 'READY' | 'NOT_READY' | 'MANUAL_REPORTED' | 'PROVIDER_VERIFIED' | 'SCHEDULED' | 'CANCELLED_STALE' | 'UNKNOWN';
  receipt: {
    url: string;
    status: 'MANUAL_REPORTED' | 'PROVIDER_VERIFIED' | 'SCHEDULED' | 'CANCELLED_STALE' | 'UNKNOWN';
    reportedAt: string;
    remotePostId?: string | null;
    channelId?: string | null;
    pageId?: string | null;
    pageName?: string | null;
    scheduledAt?: string | null;
    scheduledTimezone?: string | null;
    pageReceipts?: Array<{
      channelId: string;
      pageId: string;
      pageName: string;
      status: string;
      remotePostId?: string | null;
      url?: string | null;
      scheduledAt?: string | null;
      error?: string | null;
    }> | null;
    metrics?: {
      syncedAt: string;
      source: 'META_GRAPH_API';
      likes: number | null;
      comments: number | null;
      shares: number | null;
      impressions: number | null;
      reach: number | null;
    } | null;
  } | null;
}

type ComponentRole = 'TEXT' | 'IMAGE' | 'USER_VIDEO';
type ComponentSlot = {
  id: string;
  role: ComponentRole;
  required: boolean;
  assignment: 'HUMAN' | 'AI';
  assigneeUserId: string | null;
  selectedReviewId?: string | null;
  selectedReview?: { status: ReviewStatus; revision: number } | null;
};
type ReviewableDraft = {
  id: string; revision: number; campaignId?: string | null;
  plannedItemId?: string | null; componentReviewRequired?: boolean;
  captionProvenance?: {
    origin: 'AI' | 'HYBRID'; initiatingActorId?: string; rework?: { slotId: string; reviewId: string };
  } | null;
};
type ReviewableAttachment = { id: string; name: string; mime: string };

export function draftComponentRoleLabel(role: ComponentRole, t: ReturnType<typeof useT>) {
  return {
    TEXT: t('draft_review_change_caption', 'Caption'),
    IMAGE: t('production_plan_image', 'Image'),
    USER_VIDEO: t('production_plan_user_video', 'User video'),
  }[role];
}

const labelForStatus = (status: ReviewStatus, t: ReturnType<typeof useT>) => ({
  PENDING: t('approval_pending', 'Pending approval'),
  APPROVED: t('approval_approved', 'Approved'),
  CHANGES_REQUESTED: t('draft_review_changes_requested', 'Changes requested'),
  INVALIDATED: t('draft_review_invalidated', 'Invalidated'),
})[status];

export function useDraftReviews(
  draftId: string | null,
  page = 0,
  status?: ReviewStatus,
  enabled = true,
  queue?: ReviewQueue,
) {
  const fetch = useFetch();
  const path = draftId ? `/content-drafts/${encodeURIComponent(draftId)}/reviews` : '/content-drafts/reviews';
  const query = new URLSearchParams({
    page: String(page),
    ...(status ? { status } : {}),
    ...(!draftId && queue && queue !== 'ALL' ? { queue } : {}),
  });
  return useSWR<{ items: DraftReview[]; hasMore: boolean }>(enabled ? `${path}?${query}` : null, async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  });
}

export function useDraftReviewStatus() {
  const t = useT();
  return (status: ReviewStatus) => labelForStatus(status, t);
}

export function draftReviewChangeLabel(review: DraftReview, t: ReturnType<typeof useT>) {
  if (review.component) return review.attachments[0]?.name || draftComponentRoleLabel(review.component.role, t);
  if (review.changeTarget === 'caption') return t('draft_review_change_caption', 'Caption');
  if (review.changeTarget?.startsWith('file:')) {
    return review.attachments.find(({ fileId }) => review.changeTarget === `file:${fileId}`)?.name
      ?? t('draft_review_change_attachment', 'Attachment');
  }
  return t('draft_review_change_package', 'Entire submission');
}

const controlClass = 'rounded-lg border border-newTableBorder bg-newBgColor px-3 py-2 text-textColor';

export function useDraftComponentSlots(draft: ReviewableDraft | null) {
  const fetch = useFetch();
  const path = draft?.componentReviewRequired && draft.campaignId && draft.plannedItemId
    ? '/campaigns/' + encodeURIComponent(draft.campaignId) + '/planned-items/' +
      encodeURIComponent(draft.plannedItemId) + '/slots'
    : null;
  return useSWR<{ slots: ComponentSlot[] }>(path, async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error();
    return response.json();
  });
}

function DraftComponentSlots({ draft, attachments, dirty, canSubmit, onChange }: {
  draft: ReviewableDraft;
  attachments: ReviewableAttachment[];
  dirty: boolean;
  canSubmit: boolean;
  onChange: () => Promise<unknown>;
}) {
  const t = useT();
  const fetch = useFetch();
  const userId = useUser()?.id;
  const plan = useDraftComponentSlots(draft);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const active = useRef(false);
  const commands = useRef(new Map<string, string>());

  async function submit(slot: ComponentSlot, fileId?: string) {
    if (active.current || dirty || !canSubmit) return;
    active.current = true;
    setBusy(slot.id);
    setFailed(null);
    const material = {
      revision: draft.revision, fileId, expectedPreviousReviewId: slot.selectedReviewId || undefined,
    };
    const key = JSON.stringify([slot.id, material]);
    const commandId = commands.current.get(key) ?? crypto.randomUUID();
    commands.current.set(key, commandId);
    try {
      const response = await fetch('/content-drafts/' + encodeURIComponent(draft.id) +
        '/component-reviews/' + encodeURIComponent(slot.id), {
        method: 'POST', body: JSON.stringify({ ...material, commandId }),
      });
      if (!response.ok) throw new Error();
      await Promise.all([plan.mutate(), onChange()]);
    } catch {
      setFailed(slot.id);
      await plan.mutate().catch(() => undefined);
    } finally {
      active.current = false;
      setBusy(null);
    }
  }

  if (!draft.campaignId || !draft.plannedItemId) return null;
  if (plan.error) return <Button secondary onClick={() => void plan.mutate()}>{t('retry', 'Retry')}</Button>;
  if (plan.isLoading) return <p role="status">{t('loading', 'Loading')}</p>;
  return (
    <div className="flex flex-col gap-2">
      {plan.data?.slots.map((slot) => {
        const role = draftComponentRoleLabel(slot.role, t);
        const candidate = picks[slot.id];
        const caption = slot.role === 'TEXT';
        const eligible = attachments.filter(({ mime }) => mime.startsWith(slot.role === 'IMAGE' ? 'image/' : 'video/'));
        const aiCaption = slot.assignment === 'AI' && caption;
        const aiImage = slot.assignment === 'AI' && slot.role === 'IMAGE' && eligible.length > 0;
        const canAct = canSubmit && (slot.assignment === 'HUMAN' || aiCaption || aiImage) &&
          (!slot.assigneeUserId || slot.assigneeUserId === userId);
        const provenance = draft.captionProvenance;
        const review = slot.selectedReview;
        const needsAiCandidate = aiCaption && (provenance?.origin !== 'AI' || provenance.initiatingActorId !== userId ||
          (review?.status === 'CHANGES_REQUESTED' &&
            (provenance.rework?.slotId !== slot.id || provenance.rework?.reviewId !== slot.selectedReviewId)));
        const waiting = review?.status === 'PENDING' ||
          (review?.status === 'APPROVED' && review.revision === draft.revision);
        return (
          <div key={slot.id} className="flex flex-wrap items-end gap-2 rounded-lg border border-newTableBorder p-3"
            data-testid={'component-review-slot-' + slot.id}>
            <div className="me-auto">
              <p className="font-medium">{role}</p>
              <p className="text-sm text-newTableText">
                {slot.assignment === 'AI' ? t('production_plan_ai', 'AI') : t('production_plan_human', 'Human')}
                {' ? '}
                {review ? labelForStatus(review.status, t) :
                  slot.required ? t('production_plan_required', 'Required') : t('production_plan_optional', 'Optional')}
              </p>
            </div>
            {canAct && !waiting && (
              <>
                {!caption && <select className={controlClass} aria-label={role} value={candidate || ''}
                  onChange={(event) => setPicks((previous) => ({ ...previous, [slot.id]: event.target.value }))}>
                  <option value="">{t('draft_review_change_attachment', 'Attachment')}</option>
                  {eligible.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>}
                <Button secondary loading={busy === slot.id} disabled={dirty || busy !== null || needsAiCandidate || (!caption && !candidate)}
                  onClick={() => void submit(slot, caption ? undefined : candidate)}>
                  {t('studio_submit_approval', 'Submit for Approval')}
                </Button>
              </>
            )}
            {canAct && !waiting && needsAiCandidate && <p className="text-sm text-newTableText">
              {t('studio_ai_save_candidate_for_review', 'Apply and save an AI caption before submitting this slot.')}
            </p>}
            {failed === slot.id && <p role="alert" className="text-dangerText">
              {t('studio_submit_approval_failed', 'Could not submit for review.')}
            </p>}
          </div>
        );
      })}
    </div>
  );
}

export function DraftReviewPanel({
  draft,
  dirty,
  attachments = [],
}: {
  draft: ReviewableDraft;
  dirty: boolean;
  attachments?: ReviewableAttachment[];
}) {
  const t = useT();
  const fetch = useFetch();
  const permissions = usePermissions();
  const canSubmit = permissions.hasPermission('posts', 'update');
  const canManage = permissions.hasPermission('posts', 'manage');
  const [targetId, setTargetId] = useState('');
  const [registeredTarget, setRegisteredTarget] = useState<ManualTarget | null>(null);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<'submit' | 'target' | null>(null);
  const inFlight = useRef(false);
  const commands = useRef<{ revision: number; ids: Map<string, string> } | null>(null);
  const reviews = useDraftReviews(draft.id);
  const targets = useSWRInfinite<{ items: ManualTarget[]; hasMore: boolean }>(
    (page: number, previous: { hasMore: boolean } | null) => {
      if (!canSubmit || previous?.hasMore === false) return null;
      return page === 0 ? '/content-drafts/manual-targets' : '/content-drafts/manual-targets?page=' + page;
    },
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    },
  );
  const availableTargets = new Map(
    (targets.data ?? []).flatMap(({ items }) => items.map((target) => [target.id, target] as const)),
  );
  if (registeredTarget && !availableTargets.has(registeredTarget.id)) {
    availableTargets.set(registeredTarget.id, registeredTarget);
  }
  const submitted = reviews.data?.items.some((review) =>
    !review.component &&
    review.revision === draft.revision &&
    (review.target?.id ?? '') === targetId &&
    review.status !== 'INVALIDATED');

  async function submitReview() {
    if (inFlight.current || !canSubmit || dirty || submitted) return;
    inFlight.current = true;
    setBusy('submit');
    setMessage(null);
    if (commands.current?.revision !== draft.revision) {
      commands.current = { revision: draft.revision, ids: new Map() };
    }
    const commandId = commands.current.ids.get(targetId) ?? crypto.randomUUID();
    commands.current.ids.set(targetId, commandId);
    try {
      const response = await fetch(`/content-drafts/${encodeURIComponent(draft.id)}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ revision: draft.revision, targetId: targetId || null, commandId }),
      });
      if (!response.ok) {
        if (response.status === 409) {
          const error = await response.json().catch(() => null);
          await reviews.mutate();
          if (['PLAN_SLOT_REVIEW_REQUIRED', 'PLAN_SLOT_MATERIAL_UNCOVERED'].includes(error?.code)) {
            throw new Error(t('production_component_reviews_required',
              'Approve the required components in this plan before submitting the complete post for release.'));
          }
          throw new Error(t('studio_text_draft_conflict', 'Someone saved a newer revision. Copy your edits before reloading.'));
        }
        throw new Error(t('studio_submit_approval_failed', 'Could not submit for review.'));
      }
      const saved: DraftReview = await response.json();
      commands.current?.ids.delete(targetId);
      await reviews.mutate();
      if (saved.status === 'INVALIDATED') {
        throw new Error(t('draft_review_handoff_changed', 'The review changed. Refresh it before continuing.'));
      }
      setMessage({ error: false, text: t('studio_draft_submitted_ok', 'Saved latest draft and submitted to Approval Center.') });
    } catch (error) {
      setMessage({
        error: true,
        text: error instanceof Error ? error.message : t('studio_submit_approval_failed', 'Could not submit for review.'),
      });
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function registerTarget(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !canManage) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    inFlight.current = true;
    setBusy('target');
    setMessage(null);
    try {
      const response = await fetch('/content-drafts/manual-targets', {
        method: 'POST',
        body: JSON.stringify({ name: fields.get('name'), url: fields.get('url'), kind: fields.get('kind') }),
      });
      if (!response.ok) throw new Error();
      const target: ManualTarget = await response.json();
      setRegisteredTarget(target);
      setTargetId(target.id);
      form.reset();
      void targets.mutate().catch(() => undefined);
    } catch {
      setMessage({ error: true, text: t('workspace_update_failed', 'Update failed') });
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-newTableBorder bg-newBgColorInner p-4">
      <h2 className="font-semibold">{t('approvals_title', 'Approval Center')}</h2>
      {draft.componentReviewRequired && <DraftComponentSlots
        draft={draft} attachments={attachments} dirty={dirty} canSubmit={canSubmit} onChange={reviews.mutate}
      />}
      {canSubmit && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            {t('studio_target_channel', 'Target Channel')}
            <select
              className={controlClass}
              value={targetId}
              onChange={(event) => { setTargetId(event.target.value); setMessage(null); }}
              disabled={targets.isLoading || busy !== null}
            >
              <option value="">{t('draft_review_editorial', 'Editorial review')}</option>
              {[...availableTargets.values()].map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
            </select>
          </label>
          {!targets.error && targets.data?.at(-1)?.hasMore && (
            <Button secondary disabled={targets.isValidating || busy !== null} onClick={() => void targets.setSize(targets.size + 1)}>
              {t('templates_panel_load_more', 'Load more')}
            </Button>
          )}
          <Button
            loading={busy === 'submit'}
            disabled={dirty || submitted || busy !== null || reviews.isLoading}
            onClick={submitReview}
          >{t('studio_submit_approval', 'Submit for Approval')}</Button>
          {dirty && <span className="text-sm text-newTableText">{t('studio_unsaved_changes', 'Unsaved edits')}</span>}
        </div>
      )}
      {targets.error && (
        <Button secondary onClick={() => void targets.mutate()}>{t('retry', 'Retry')}</Button>
      )}
      {canSubmit && canManage && (
        <details>
          <summary className="cursor-pointer text-sm text-btnPrimaryAccent">{t('draft_review_register_target', 'Register manual target')}</summary>
          <form onSubmit={registerTarget} className="mt-2 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm">
              {t('name', 'Name')}
              <input className={controlClass} name="name" required maxLength={120} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t('link', 'Link')}
              <input className={controlClass} name="url" required type="url" maxLength={2048} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t('type', 'Type')}
              <select className={controlClass} name="kind">
                <option value="MANUAL">{t('manual', 'Manual')}</option>
                <option value="FACEBOOK_GROUP">{t('draft_review_facebook_group', 'Facebook group')}</option>
              </select>
            </label>
            <Button type="submit" loading={busy === 'target'} disabled={busy !== null}>{t('save', 'Save')}</Button>
          </form>
        </details>
      )}
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={message.error ? 'text-dangerText' : 'text-positive'}>{message.text}</p>
      )}
      {reviews.error && (
        <p role="alert" className="text-dangerText">{t('approvals_load_failed', 'Could not load approvals')}</p>
      )}
      {reviews.data?.items.length ? (
        <ul className="flex flex-col gap-2">
          {reviews.data.items.map((review) => (
            <li key={review.id} className="flex flex-wrap items-center gap-x-3 text-sm">
              <Link className="text-btnPrimaryAccent underline" href={`/approvals?reviewId=${encodeURIComponent(review.id)}&draftId=${encodeURIComponent(draft.id)}`}>
                {review.component ? draftComponentRoleLabel(review.component.role, t) :
                  review.target?.name || t('draft_review_editorial', 'Editorial review')}
              </Link>
              <span>{t('draft_review_revision', 'Revision {{number}}', { number: review.revision })}</span>
              <span>{review.receipt ? t('draft_review_reported', 'Reported manually') : labelForStatus(review.status, t)}</span>
              {review.reason && (
                <span className="text-newTableText">
                  <strong>{draftReviewChangeLabel(review, t)}</strong>{' '}{review.reason}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
