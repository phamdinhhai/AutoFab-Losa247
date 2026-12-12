'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import useSWR from 'swr';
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

interface ManualTarget {
  id: string;
  name: string;
  url: string;
  kind: 'MANUAL' | 'FACEBOOK_GROUP';
}

export interface DraftReview {
  id: string;
  draftId: string;
  revision: number;
  status: ReviewStatus;
  content: string;
  attachments: DraftAttachment[];
  brandId: string | null;
  campaignId: string | null;
  materialHash: string;
  target: ManualTarget | null;
  submittedById: string;
  decidedById: string | null;
  reason: string | null;
  changeTarget?: string | null;
  createdAt: string;
  handoffState: 'READY' | 'NOT_READY' | 'MANUAL_REPORTED';
  receipt: { url: string; status: 'MANUAL_REPORTED'; reportedAt: string } | null;
}

const labelForStatus = (status: ReviewStatus, t: ReturnType<typeof useT>) => ({
  PENDING: t('approval_pending', 'Pending approval'),
  APPROVED: t('approval_approved', 'Approved'),
  CHANGES_REQUESTED: t('draft_review_changes_requested', 'Changes requested'),
  INVALIDATED: t('draft_review_invalidated', 'Invalidated'),
})[status];

export function useDraftReviews(draftId: string | null, page = 0, status?: ReviewStatus) {
  const fetch = useFetch();
  const path = draftId ? `/content-drafts/${encodeURIComponent(draftId)}/reviews` : '/content-drafts/reviews';
  const query = new URLSearchParams({ page: String(page), ...(status ? { status } : {}) });
  return useSWR<{ items: DraftReview[]; hasMore: boolean }>(`${path}?${query}`, async (url: string) => {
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
  if (review.changeTarget === 'caption') return t('draft_review_change_caption', 'Caption');
  if (review.changeTarget?.startsWith('file:')) {
    return review.attachments.find(({ fileId }) => review.changeTarget === `file:${fileId}`)?.name
      ?? t('draft_review_change_attachment', 'Attachment');
  }
  return t('draft_review_change_package', 'Entire submission');
}

const controlClass = 'rounded-lg border border-newTableBorder bg-newBgColor px-3 py-2 text-textColor';

export function DraftReviewPanel({
  draft,
  dirty,
}: {
  draft: { id: string; revision: number };
  dirty: boolean;
}) {
  const t = useT();
  const fetch = useFetch();
  const permissions = usePermissions();
  const canSubmit = permissions.hasPermission('posts', 'update');
  const canManage = permissions.hasPermission('posts', 'manage');
  const [targetId, setTargetId] = useState('');
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<'submit' | 'target' | null>(null);
  const inFlight = useRef(false);
  const command = useRef<{ key: string; id: string } | null>(null);
  const reviews = useDraftReviews(draft.id);
  const targets = useSWR<{ items: ManualTarget[] }>(canSubmit ? '/content-drafts/manual-targets' : null, async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  });
  const submitted = reviews.data?.items.some((review) =>
    review.revision === draft.revision &&
    (review.target?.id ?? '') === targetId &&
    review.status !== 'INVALIDATED');

  async function submitReview() {
    if (inFlight.current || !canSubmit || dirty || submitted) return;
    inFlight.current = true;
    setBusy('submit');
    setMessage(null);
    const key = JSON.stringify([draft.revision, targetId]);
    if (command.current?.key !== key) command.current = { key, id: crypto.randomUUID() };
    try {
      const response = await fetch(`/content-drafts/${encodeURIComponent(draft.id)}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ revision: draft.revision, targetId: targetId || null, commandId: command.current.id }),
      });
      if (!response.ok) {
        if (response.status === 409) {
          await reviews.mutate();
          throw new Error(t('studio_text_draft_conflict', 'Someone saved a newer revision. Copy your edits before reloading.'));
        }
        throw new Error(t('studio_submit_approval_failed', 'Could not submit for review.'));
      }
      setMessage({ error: false, text: t('studio_draft_submitted_ok', 'Saved latest draft and submitted to Approval Center.') });
      await reviews.mutate();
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
      await targets.mutate();
      setTargetId(target.id);
      form.reset();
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
      {canSubmit && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            {t('studio_target_channel', 'Target Channel')}
            <select
              className={controlClass}
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
              disabled={targets.isLoading || busy !== null}
            >
              <option value="">{t('draft_review_editorial', 'Editorial review')}</option>
              {targets.data?.items.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
            </select>
          </label>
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
                {review.target?.name || t('draft_review_editorial', 'Editorial review')}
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
