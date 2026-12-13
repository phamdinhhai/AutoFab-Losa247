
'use client';

import { useId, useRef, useState } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import useSWR from 'swr';
import useSWRInfinite from 'swr/infinite';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { Checkbox } from '@postmill-ai/react/form/checkbox';
import { Input } from '@postmill-ai/react/form/input';
import { Select } from '@postmill-ai/react/form/select';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { useTeamMembers, type TeamMemberItem } from '@postmill-ai/frontend/components/settings/roles/hooks/use-roles';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { OverflowTabs } from '@postmill-ai/frontend/components/ui/overflow-tabs';

dayjs.extend(utc);
dayjs.extend(timezone);

const planTimezone = 'Asia/Ho_Chi_Minh';
const roles = ['TEXT', 'IMAGE', 'USER_VIDEO'] as const;
type Role = typeof roles[number];
type WorkView = 'PLAN' | 'HUMAN' | 'AI' | 'CALENDAR';
type CampaignReviewItem = {
  id: string;
  draftId: string;
  campaignId?: string | null;
  content?: string;
  status: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED' | 'INVALIDATED';
  createdAt: string;
  receipt?: {
    status: 'PROVIDER_VERIFIED' | 'MANUAL_REPORTED' | 'SCHEDULED' | 'CANCELLED_STALE';
    url?: string;
    reportedAt?: string;
    scheduledAt?: string;
    pageReceipts?: Array<{ integrationName?: string; status: string; url?: string }>;
  } | null;
};
type Slot = {
  id: string;
  role: Role;
  required: boolean;
  dueAt: string | null;
  assignment: 'HUMAN' | 'AI';
  assigneeUserId: string | null;
};
type PlanSlot = Slot & {
  selectedReviewId?: string | null;
  selectedReview?: { status: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED' | 'INVALIDATED'; revision: number } | null;
};
type Plan = { draftId: string | null; plannedItemId: string; title: string; revision: number; target: 'FACEBOOK'; slots: PlanSlot[] };
type PlanPage = { items: Plan[]; hasMore: boolean };

function useProductionPlans(campaignId: string) {
  const fetch = useFetch();
  const endpoint = '/campaigns/' + encodeURIComponent(campaignId) + '/planned-items';
  const query = useSWRInfinite<PlanPage>(
    (page, previous) => previous && !previous.hasMore ? null : endpoint + '?page=' + page,
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error();
      return response.json();
    },
  );
  return { ...query, endpoint };
}

function useProductionPlan(endpoint: string) {
  const fetch = useFetch();
  return useSWR<Plan>(endpoint, async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error();
    return response.json();
  }, { revalidateOnFocus: false });
}

function useSlotRoleLabels() {
  const t = useT();
  return {
    TEXT: t('production_plan_text', 'Text'),
    IMAGE: t('production_plan_image', 'Image'),
    USER_VIDEO: t('production_plan_user_video', 'User video'),
  };
}

function memberName(user: TeamMemberItem['user']) {
  return user.profile?.name?.trim() || user.email;
}

function productionDraftHref(campaignId: string, plan: Plan) {
  return plan.draftId
    ? '/studio?draftId=' + encodeURIComponent(plan.draftId)
    : '/studio?draft=new&campaignId=' + encodeURIComponent(campaignId) + '&plannedItemId=' + encodeURIComponent(plan.plannedItemId);
}

function SlotWorkView({ plans, view, memberNames, campaignId, canCreate }: {
  plans: Plan[];
  view: 'HUMAN' | 'AI';
  memberNames: Map<string, string>;
  campaignId: string;
  canCreate: boolean;
}) {
  const t = useT();
  const labels = useSlotRoleLabels();
  const actorId = useUser()?.id;
  const [mineOnly, setMineOnly] = useState(false);
  const reviewLabels = {
    PENDING: t('approval_pending', 'Pending approval'),
    APPROVED: t('approval_approved', 'Approved'),
    CHANGES_REQUESTED: t('draft_review_changes_requested', 'Changes requested'),
    INVALIDATED: t('draft_review_invalidated', 'Invalidated'),
  };
  const work = plans.flatMap((plan) => plan.slots
    .filter((slot) => slot.assignment === view && (!mineOnly || slot.assigneeUserId === actorId))
    .map((slot) => ({ plan, slot })));
  return (
    <div className="flex flex-col gap-2" data-testid={'production-plan-work-' + view.toLowerCase()}>
      {actorId && (
        <Checkbox disableForm checked={mineOnly} label={t('production_plan_my_work_only', 'Only my assigned work')}
          onChange={({ target }) => setMineOnly(target.value)} />
      )}
      {work.length ? work.map(({ plan, slot }) => (
        <div key={plan.plannedItemId + ':' + slot.id} data-testid={'production-work-slot-' + slot.id} data-slot-role={slot.role}
          className="flex flex-wrap items-start justify-between gap-3 rounded-[8px] border border-newTableBorder p-3"
        >
          <div>
            <p className="text-[13px] font-semibold text-textColor">{plan.title}</p>
            <p className="text-[12px] text-newTableText">
              {labels[slot.role]} · {slot.required ? t('production_plan_required', 'Required') : t('production_plan_optional', 'Optional')}
            </p>
            <p className="text-[12px] text-newTableText">
              {slot.assigneeUserId === actorId
                ? t('production_plan_assigned_to_me', 'Assigned to me')
                : slot.assigneeUserId
                  ? memberNames.get(slot.assigneeUserId) || t('production_plan_current_assignee', 'Current assignee')
                  : t('production_plan_unassigned', 'Unassigned')}
            </p>
            <p className="text-[12px] text-newTableText">{slot.selectedReview
              ? reviewLabels[slot.selectedReview.status]
              : t('production_plan_not_submitted', 'Not submitted for review')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {slot.dueAt && (
              <time dateTime={slot.dueAt} title={planTimezone} className="text-[12px] text-newTableText">
                {dayjs(slot.dueAt).tz(planTimezone).format('YYYY-MM-DD HH:mm Z')}
              </time>
            )}
            {(plan.draftId || canCreate) && (
              <Link href={productionDraftHref(campaignId, plan)} className="text-[13px] font-semibold text-btnPrimaryAccent underline">
                {plan.draftId ? t('production_plan_open_draft', 'Open draft') : t('production_plan_new_draft', 'New campaign draft')}
              </Link>
            )}
          </div>
        </div>
      )) : <EmptyState title={t('production_plan_no_work', 'No work in this view.')}
        description={mineOnly ? t('production_plan_no_my_work', 'You have no assigned work in this view.') : t('production_plan_no_work_description', 'Slots assigned to this work view will appear here.')} />}
    </div>
  );
}

type CalendarStage = 'ALL' | 'PLANNED' | 'SCHEDULED' | 'PUBLISHED';

function ProductionScheduleCalendarView({ plans, campaignId, memberNames, canCreate }: {
  plans: Plan[];
  campaignId: string;
  memberNames: Map<string, string>;
  canCreate: boolean;
}) {
  const t = useT();
  const fetch = useFetch();
  const labels = useSlotRoleLabels();
  const [stageFilter, setStageFilter] = useState<CalendarStage>('ALL');
  const { data: reviewData } = useSWR<{ items: CampaignReviewItem[] }>(
    '/content-drafts/reviews?page=0',
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) return { items: [] };
      return response.json();
    },
    { revalidateOnFocus: false },
  );

  const planByDraftId = new Map(
    plans.filter((p): p is Plan & { draftId: string } => Boolean(p.draftId)).map((p) => [p.draftId, p]),
  );
  const campaignReviews = (reviewData?.items ?? []).filter(
    (review) => review.campaignId === campaignId || planByDraftId.has(review.draftId),
  );

  type CalendarEntry = {
    key: string;
    dateIso: string | null;
    dayKey: string;
    stage: Exclude<CalendarStage, 'ALL'>;
    badge: string;
    badgeTone: 'neutral' | 'amber' | 'blue' | 'green' | 'red';
    title: string;
    subtitle: string;
    href: string;
    actionLabel: string;
    externalUrl?: string;
  };

  const entries: CalendarEntry[] = [];

  for (const plan of plans) {
    for (const slot of plan.slots) {
      const dayKey = slot.dueAt ? dayjs(slot.dueAt).tz(planTimezone).format('YYYY-MM-DD') : 'UNSCHEDULED';
      const assigneeName = slot.assigneeUserId
        ? memberNames.get(slot.assigneeUserId) || t('production_plan_current_assignee', 'Current assignee')
        : t('production_plan_unassigned', 'Unassigned');
      const reviewStatus = slot.selectedReview?.status;
      const badge = reviewStatus === 'APPROVED'
        ? t('approval_approved', 'Approved')
        : reviewStatus === 'PENDING'
          ? t('approval_pending', 'Pending approval')
          : reviewStatus === 'CHANGES_REQUESTED'
            ? t('draft_review_changes_requested', 'Changes requested')
            : t('production_plan_stage_planned', 'Planned');
      const badgeTone = reviewStatus === 'APPROVED'
        ? 'green'
        : reviewStatus === 'PENDING'
          ? 'amber'
          : reviewStatus === 'CHANGES_REQUESTED'
            ? 'red'
            : 'neutral';
      entries.push({
        key: `slot:${plan.plannedItemId}:${slot.id}`,
        dateIso: slot.dueAt,
        dayKey,
        stage: 'PLANNED',
        badge,
        badgeTone,
        title: plan.title,
        subtitle: `${labels[slot.role]} · ${slot.assignment} · ${assigneeName}`,
        href: productionDraftHref(campaignId, plan),
        actionLabel: plan.draftId
          ? t('production_plan_open_draft', 'Open draft')
          : canCreate
            ? t('production_plan_new_draft', 'New campaign draft')
            : t('production_plan_open_draft', 'Open draft'),
      });
    }
  }

  for (const review of campaignReviews) {
    const receipt = review.receipt;
    const reviewTitle =
      planByDraftId.get(review.draftId)?.title ||
      review.content?.replace(/\s+/g, ' ').trim().slice(0, 72) ||
      review.draftId;
    if (receipt?.status === 'SCHEDULED' && receipt.scheduledAt) {
      const pageCount = receipt.pageReceipts?.length ?? 1;
      entries.push({
        key: `review-scheduled:${review.id}`,
        dateIso: receipt.scheduledAt,
        dayKey: dayjs(receipt.scheduledAt).tz(planTimezone).format('YYYY-MM-DD'),
        stage: 'SCHEDULED',
        badge: t('draft_review_scheduled', 'Scheduled'),
        badgeTone: 'blue',
        title: reviewTitle,
        subtitle: t('production_plan_calendar_scheduled_pages', 'Auto-publish scheduled ({{count}} Page)', {
          count: pageCount,
        }),
        href: `/approvals?reviewId=${encodeURIComponent(review.id)}`,
        actionLabel: t('open_approval_inbox', 'Open approval'),
      });
    } else if (receipt?.status === 'PROVIDER_VERIFIED' || receipt?.status === 'MANUAL_REPORTED') {
      const publishedAt = receipt.reportedAt || review.createdAt;
      entries.push({
        key: `review-published:${review.id}`,
        dateIso: publishedAt,
        dayKey: dayjs(publishedAt).tz(planTimezone).format('YYYY-MM-DD'),
        stage: 'PUBLISHED',
        badge: receipt.status === 'PROVIDER_VERIFIED'
          ? t('draft_receipt_provider_verified', 'Published via Meta')
          : t('draft_receipt_manual_reported', 'Published (manual receipt)'),
        badgeTone: 'green',
        title: reviewTitle,
        subtitle: t('production_plan_calendar_published_meta', 'Published & ready for performance tracking'),
        href: `/approvals?reviewId=${encodeURIComponent(review.id)}`,
        actionLabel: t('open_approval_inbox', 'Open approval'),
        externalUrl: receipt.url,
      });
    } else if (receipt?.status === 'CANCELLED_STALE') {
      entries.push({
        key: `review-stale:${review.id}`,
        dateIso: receipt.scheduledAt || review.createdAt,
        dayKey: dayjs(receipt.scheduledAt || review.createdAt).tz(planTimezone).format('YYYY-MM-DD'),
        stage: 'SCHEDULED',
        badge: t('draft_review_cancelled_stale', 'Cancelled (content changed)'),
        badgeTone: 'red',
        title: reviewTitle,
        subtitle: t('production_plan_calendar_stale_hint', 'Re-approve before re-scheduling publication.'),
        href: `/approvals?reviewId=${encodeURIComponent(review.id)}`,
        actionLabel: t('open_approval_inbox', 'Open approval'),
      });
    }
  }

  const plannedCount = entries.filter((e) => e.stage === 'PLANNED').length;
  const scheduledCount = entries.filter((e) => e.stage === 'SCHEDULED').length;
  const publishedCount = entries.filter((e) => e.stage === 'PUBLISHED').length;

  const filtered = stageFilter === 'ALL' ? entries : entries.filter((e) => e.stage === stageFilter);
  const grouped = new Map<string, CalendarEntry[]>();
  for (const entry of filtered) {
    const list = grouped.get(entry.dayKey) ?? [];
    list.push(entry);
    grouped.set(entry.dayKey, list);
  }
  const sortedDays = [...grouped.keys()].sort((a, b) => {
    if (a === 'UNSCHEDULED') return 1;
    if (b === 'UNSCHEDULED') return -1;
    return a.localeCompare(b);
  });

  const toneClasses: Record<CalendarEntry['badgeTone'], string> = {
    neutral: 'border-newTableBorder bg-newBgColor text-newTableText',
    amber: 'border-amber-500/40 bg-amber-500/10 text-amber-600',
    blue: 'border-btnPrimary/40 bg-btnPrimary/10 text-btnPrimaryAccent',
    green: 'border-positive/40 bg-positive/10 text-positive',
    red: 'border-dangerText/40 bg-dangerText/10 text-dangerText',
  };

  return (
    <div className="flex flex-col gap-3" data-testid="production-plan-calendar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          {(
            [
              ['ALL', `${t('all', 'All')} (${entries.length})`],
              ['PLANNED', `${t('production_plan_stage_planned', 'Planned')} (${plannedCount})`],
              ['SCHEDULED', `${t('draft_review_scheduled', 'Scheduled')} (${scheduledCount})`],
              ['PUBLISHED', `${t('published', 'Published')} (${publishedCount})`],
            ] as Array<[CalendarStage, string]>
          ).map(([stage, label]) => (
            <button
              key={stage}
              type="button"
              onClick={() => setStageFilter(stage)}
              className={`rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                stageFilter === stage
                  ? 'border-btnPrimary bg-btnPrimary text-white'
                  : 'border-newTableBorder bg-newBgColor text-newTableText hover:text-textColor'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-newTableText">
          {t('production_plan_timezone_note', 'All times shown in Vietnam time (UTC+7)')}
        </span>
      </div>

      {sortedDays.length === 0 ? (
        <EmptyState
          title={t('production_plan_calendar_empty', 'No scheduled items yet')}
          description={t(
            'production_plan_calendar_empty_desc',
            'Add due dates to production slots or schedule approved posts in Approval Center to see your unified timeline.',
          )}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {sortedDays.map((dayKey) => {
            const dayItems = (grouped.get(dayKey) ?? []).sort((a, b) =>
              (a.dateIso ?? '').localeCompare(b.dateIso ?? ''),
            );
            const heading =
              dayKey === 'UNSCHEDULED'
                ? t('unscheduled', 'Unscheduled')
                : dayjs.tz(dayKey, planTimezone).format('dddd, DD/MM/YYYY');
            return (
              <div key={dayKey} className="rounded-[10px] border border-newTableBorder bg-newBgColor p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <h5 className="text-[13px] font-semibold text-textColor">{heading}</h5>
                  <span className="text-[11px] text-newTableText">{dayItems.length}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {dayItems.map((entry) => (
                    <div
                      key={entry.key}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-newTableBorder bg-newBgColorInner px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${toneClasses[entry.badgeTone]}`}>
                            {entry.badge}
                          </span>
                          {entry.dateIso && (
                            <time dateTime={entry.dateIso} className="text-[12px] font-medium text-newTableText">
                              {dayjs(entry.dateIso).tz(planTimezone).format('HH:mm')} (UTC+7)
                            </time>
                          )}
                          <span className="text-[13px] font-semibold text-textColor truncate">{entry.title}</span>
                        </div>
                        <p className="mt-0.5 text-[12px] text-newTableText">{entry.subtitle}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {entry.externalUrl && (
                          <a
                            href={entry.externalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[12px] text-btnPrimaryAccent underline"
                          >
                            {t('view_live_post', 'View live post')}
                          </a>
                        )}
                        <Link href={entry.href} className="text-[12px] font-semibold text-btnPrimaryAccent underline">
                          {entry.actionLabel}
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SlotEditor({ campaignId, endpoint, canCreate, canEdit, onSave, team, teamError, chooseAssignees }: {
  campaignId: string;
  endpoint: string;
  canCreate: boolean;
  canEdit: boolean;
  onSave: (plan: Plan) => void;
  team?: TeamMemberItem[];
  teamError: boolean;
  chooseAssignees?: () => void;
}) {
  const t = useT();
  const labels = useSlotRoleLabels();
  const fetch = useFetch();
  const { data, error, mutate } = useProductionPlan(endpoint);
  const members = team?.filter(({ disabled, user }) => !disabled && user.activated !== false) ?? [];
  const [edits, setEdits] = useState<{ expectedRevision: number; slots: Slot[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<'saved' | 'error' | 'conflict' | null>(null);
  const slots = edits?.slots ?? data?.slots ?? [];
  const dueDate = t('production_plan_due_vietnam', 'Due date (Vietnam time)');
  const assignment = t('production_plan_assignment', 'Assignment');
  const assignee = t('production_plan_assignee', 'Assignee');
  const human = t('production_plan_human', 'Human');

  function editSlots(next: Slot[]) {
    if (!data) return;
    if (status !== 'conflict') setStatus(null);
    setEdits({ expectedRevision: edits?.expectedRevision ?? data.revision, slots: next });
  }

  function editSlot(slot: Slot) {
    editSlots(slots.map((current) => current.id === slot.id ? slot : current));
  }

  async function save() {
    if (!canEdit || saving || !edits || status === 'conflict') return;
    setSaving(true);
    setStatus(null);
    try {
      const writableSlots = edits.slots.map(({ id, role, required, dueAt, assignment, assigneeUserId }) => ({
        id, role, required, dueAt, assignment, assigneeUserId,
      }));
      const body = JSON.stringify({ expectedRevision: edits.expectedRevision, slots: writableSlots });
      const response = await fetch(endpoint, { method: 'PUT', body });
      if (response.status === 409) {
        setStatus('conflict');
        return;
      }
      if (!response.ok) throw new Error();
      const saved: Plan = await response.json();
      await mutate(saved, { revalidate: false });
      onSave(saved);
      setEdits(null);
      setStatus('saved');
    } catch {
      setStatus('error');
    } finally {
      setSaving(false);
    }
  }

  async function reload() {
    setSaving(true);
    try {
      const current = await mutate();
      if (!current) return;
      onSave(current);
      setEdits(null);
      setStatus(null);
    } catch {
      setStatus('conflict');
    } finally {
      setSaving(false);
    }
  }

  if (!data) return error ? (
    <div className="flex items-center gap-3 text-[13px] text-dangerText" role="alert">
      {t('production_plan_load_failed', 'Could not load the production plan.')}
      <Button secondary onClick={() => void mutate()}>{t('retry', 'Retry')}</Button>
    </div>
  ) : <p role="status" className="text-[13px] text-newTableText">{t('loading', 'Loading')}</p>;

  const draftHref = productionDraftHref(campaignId, data);
  const mediaSlots = slots.filter(({ role }) => role !== 'TEXT').length;

  return (
    <form className="flex min-w-0 flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {(data.draftId || canCreate) && (
        <Link data-testid="production-plan-new-draft" href={draftHref} className="self-start text-[13px] font-semibold text-btnPrimaryAccent underline">
          {data.draftId ? t('production_plan_open_draft', 'Open draft') : t('production_plan_new_draft', 'New campaign draft')}
        </Link>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          {roles.map((role) => (
            <Button key={role} type="button" secondary data-testid={'production-plan-add-' + role}
              disabled={saving || (role === 'TEXT' ? slots.some((slot) => slot.role === role) : mediaSlots >= 10)}
              onClick={() => editSlots([...slots, {
                id: crypto.randomUUID(), role, required: true, dueAt: null, assignment: 'HUMAN', assigneeUserId: null,
              }])}
            >
              {t('production_plan_add_slot', 'Add slot')} · {labels[role]}
            </Button>
          ))}
        </div>
      )}
      {slots.map((slot, index) => {
        const { id, role } = slot;
        const video = role === 'USER_VIDEO';
        return (
          <fieldset key={id} data-testid={'production-slot-' + id} data-slot-role={role}
            disabled={!canEdit || saving} className="min-w-0 rounded-[8px] border border-newTableBorder p-3"
          >
            <legend className="px-1 text-[13px] font-semibold">{labels[role]} {index + 1}</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Input disableForm removeError label={dueDate} aria-label={dueDate} name={id + '-due-date'}
                type="datetime-local" value={slot.dueAt ? dayjs(slot.dueAt).tz(planTimezone).format('YYYY-MM-DDTHH:mm') : ''}
                onChange={(event) => editSlot({
                  ...slot, dueAt: event.target.value ? dayjs.tz(event.target.value, planTimezone).toISOString() : null,
                })}
              />
              <Select disableForm hideErrors label={assignment} aria-label={assignment} name={id + '-assignment'}
                data-testid="production-slot-assignment" disabled={video} value={slot.assignment}
                onChange={(event) => {
                  const assignment = event.target.value === 'AI' ? 'AI' : 'HUMAN';
                  editSlot({ ...slot, assignment, assigneeUserId: assignment === 'AI' && role === 'IMAGE' ? null : slot.assigneeUserId });
                }}
              >
                <option value="HUMAN">{human}</option>
                {!video && <option value="AI">{t('production_plan_ai', 'AI')}</option>}
              </Select>
              {(slot.assignment === 'HUMAN' || role === 'TEXT') && (
                <Select disableForm hideErrors label={assignee} aria-label={assignee} name={id + '-assignee'}
                  disabled={!team && !slot.assigneeUserId} value={slot.assigneeUserId ?? ''}
                  onChange={(event) => editSlot({ ...slot, assigneeUserId: event.target.value || null })}
                >
                  <option value="">{t('production_plan_unassigned', 'Unassigned')}</option>
                  {slot.assigneeUserId && !members.some(({ user }) => user.id === slot.assigneeUserId) && (
                    <option value={slot.assigneeUserId}>{t('production_plan_current_assignee', 'Current assignee')}</option>
                  )}
                  {members.map(({ user }) => <option key={user.id} value={user.id}>{memberName(user)}</option>)}
                </Select>
              )}
              <Checkbox disableForm disabled={!canEdit || saving} checked={slot.required}
                label={t('production_plan_required', 'Required')}
                onChange={({ target }) => editSlot({ ...slot, required: target.value })}
              />
            </div>
            {canEdit && (
              <Button secondary type="button" className="mt-3" onClick={() => editSlots(slots.filter((current) => current.id !== id))}>
                {t('production_plan_remove_slot', 'Remove slot')}
              </Button>
            )}
          </fieldset>
        );
      })}
      {chooseAssignees && slots.some(({ assignment, role }) => assignment === 'HUMAN' || role === 'TEXT') && (
        <Button type="button" className="self-start" secondary onClick={chooseAssignees}>
          {t('production_plan_choose_assignees', 'Choose assignees')}
        </Button>
      )}
      {teamError && (
        <p role="status" className="text-[13px] text-newTableText">
          {t('production_plan_team_load_failed', 'Could not load team members. You can still plan unassigned work.')}
        </p>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" data-testid="production-plan-save" loading={saving} disabled={saving || !edits || status === 'conflict'}>
            {t('production_plan_save', 'Save production plan')}
          </Button>
          {status === 'saved' && <span role="status" className="text-[13px] text-positive">{t('production_plan_saved', 'Production plan saved.')}</span>}
          {status === 'error' && <span role="alert" className="text-[13px] text-dangerText">{t('production_plan_save_failed', 'Could not save the production plan.')}</span>}
          {status === 'conflict' && (
            <>
              <span role="alert" className="text-[13px] text-dangerText">
                {t('production_plan_revision_conflict', 'Someone changed this item. Your edits are still here. Reload to discard them and see the current plan.')}
              </span>
              <Button type="button" secondary disabled={saving} onClick={() => void reload()}>
                {t('production_plan_reload_current', 'Reload current plan')}
              </Button>
            </>
          )}
        </div>
      )}
    </form>
  );
}

function ProductionPlanPanel({ campaignId, canCreate, canEdit, canListMembers }: {
  campaignId: string;
  canCreate: boolean;
  canEdit: boolean;
  canListMembers: boolean;
}) {
  const t = useT();
  const fetch = useFetch();
  const titleId = useId();
  const { data, error, isValidating, setSize, mutate, endpoint } = useProductionPlans(campaignId);
  const [selection, setSelection] = useState<string>();
  const [view, setView] = useState<WorkView>('PLAN');
  const [showAssignees, setShowAssignees] = useState(false);
  const [openedWork, setOpenedWork] = useState(false);
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(false);
  const createCommand = useRef<{ id: string; title: string } | null>(null);
  const plans = [...new Map(data?.flatMap(({ items }) => items.map((plan) => [plan.plannedItemId, plan] as const))).values()];
  const selected = plans.find(({ plannedItemId }) => plannedItemId === selection) ?? plans[0];
  const needsMemberNames = openedWork && plans.some((plan) => plan.slots.some((slot) => slot.assigneeUserId));
  const { data: team, error: teamError } = useTeamMembers(canListMembers && (
    (canEdit && showAssignees) || needsMemberNames
  ));
  const memberNames = new Map(team?.map(({ user }) => [user.id, memberName(user)]));

  const itemLabel = t('production_plan_select_item', 'Planned content');
  const titleLabel = t('production_plan_item_title', 'Planned content title');

  async function create() {
    const itemTitle = title.trim();
    if (!canCreate || !itemTitle || creating) return;
    if (createCommand.current?.title !== itemTitle) createCommand.current = { id: crypto.randomUUID(), title: itemTitle };
    setCreating(true);
    setCreateError(false);
    try {
      const response = await fetch(endpoint, { method: 'POST', body: JSON.stringify({ commandId: createCommand.current.id, title: itemTitle }) });
      if (!response.ok) throw new Error();
      const plan: Plan = await response.json();
      await mutate((pages) => [
        { items: [plan, ...(pages?.[0]?.items ?? []).filter((item) => item.plannedItemId !== plan.plannedItemId)], hasMore: pages?.[0]?.hasMore ?? false },
        ...(pages?.slice(1) ?? []),
      ], { revalidate: false });
      setSelection(plan.plannedItemId);
      setTitle('');
      createCommand.current = null;
      setView('PLAN');
    } catch {
      setCreateError(true);
    } finally {
      setCreating(false);
    }
  }

  function syncSaved(plan: Plan) {
    void mutate((pages) => pages?.map((page) => ({
      ...page,
      items: page.items.map((item) => item.plannedItemId === plan.plannedItemId ? plan : item),
    })), { revalidate: false });
  }

  const viewItems = [
    { key: 'PLAN', label: t('production_plan_view_plan', 'Plan editor'), onClick: () => setView('PLAN') },
    { key: 'CALENDAR', label: t('production_plan_view_calendar', 'Schedule calendar'), testId: 'production-plan-view-calendar', onClick: () => { setOpenedWork(true); setView('CALENDAR'); } },
    { key: 'HUMAN', label: t('production_plan_view_human', 'Human work'), testId: 'production-plan-view-human', onClick: () => { setOpenedWork(true); setView('HUMAN'); } },
    { key: 'AI', label: t('production_plan_view_ai', 'AI work'), testId: 'production-plan-view-ai', onClick: () => { setOpenedWork(true); setView('AI'); } },
  ];
  return (
    <section aria-labelledby={titleId} data-testid="facebook-production-plan"
      className="flex min-w-0 flex-col gap-3 rounded-[12px] border border-newTableBorder bg-newBgColorInner p-4"
    >
      <h4 id={titleId} className="text-[15px] font-semibold text-textColor">{t('production_plan_facebook', 'Facebook production plan')}</h4>
      <OverflowTabs items={viewItems} activeKey={view} semantics="toolbar" variant="pill"
        ariaLabel={t('production_plan_view_more', 'More work views')}
        listAriaLabel={t('production_plan_view_label', 'Work view')}
      />
      {canCreate && view === 'PLAN' && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <Input disableForm removeError data-testid="production-plan-create-title" name="planned-content-title"
            label={titleLabel} aria-label={titleLabel} value={title} maxLength={160}
            disabled={creating} onChange={(event) => setTitle(event.target.value)}
          />
          <Button type="submit" data-testid="production-plan-create" loading={creating} disabled={creating || !title.trim()}>
            {t('production_plan_create_item', 'Add planned content')}
          </Button>
          {createError && <span role="alert" className="text-[13px] text-dangerText">{t('production_plan_create_failed', 'Could not create planned content.')}</span>}
        </form>
      )}
      {error && (
        <div className="flex items-center gap-3 text-[13px] text-dangerText" role="alert">
          {t('production_plan_items_load_failed', 'Could not load planned content.')}
          <Button secondary onClick={() => void mutate()}>{t('retry', 'Retry')}</Button>
        </div>
      )}
      {!data && !error && <p role="status" className="text-[13px] text-newTableText">{t('loading', 'Loading')}</p>}
      {data && !error && !selected && (
        <p className="text-[13px] text-newTableText">{t('production_plan_no_items', 'No planned content yet.')}</p>
      )}
      {selected && view === 'PLAN' && (
        <Select disableForm hideErrors label={itemLabel} aria-label={itemLabel} name="planned-content"
          data-testid="production-plan-item" className="max-w-full" value={selected.plannedItemId} onChange={(event) => setSelection(event.target.value)}
        >
          {plans.map((plan) => <option key={plan.plannedItemId} value={plan.plannedItemId}>{plan.title}</option>)}
        </Select>
      )}
      {data?.at(-1)?.hasMore && (
        <Button secondary className="self-start" loading={isValidating} disabled={isValidating} onClick={() => void setSize((size) => size + 1)}>
          {t('production_plan_more_items', 'Load more planned content')}
        </Button>
      )}
      {selected && (
        <div hidden={view !== 'PLAN'}>
          <SlotEditor key={selected.plannedItemId} campaignId={campaignId}
            endpoint={endpoint + '/' + encodeURIComponent(selected.plannedItemId) + '/slots'}
            canCreate={canCreate} canEdit={canEdit} onSave={syncSaved}
            team={team} teamError={showAssignees && Boolean(teamError)}
            chooseAssignees={canEdit && canListMembers && !team && !showAssignees ? () => setShowAssignees(true) : undefined}
          />
        </div>
      )}
      {(view === 'HUMAN' || view === 'AI') && data && (
        <SlotWorkView plans={plans} view={view} memberNames={memberNames} campaignId={campaignId} canCreate={canCreate} />
      )}
      {view === 'CALENDAR' && data && (
        <ProductionScheduleCalendarView plans={plans} campaignId={campaignId} memberNames={memberNames} canCreate={canCreate} />
      )}
    </section>
  );
}

export function FacebookProductionPlan({ campaignId }: { campaignId: string }) {
  const { hasPermission } = usePermissions();
  if (!hasPermission('posts', 'read')) return null;
  return <ProductionPlanPanel key={campaignId} campaignId={campaignId}
    canCreate={hasPermission('posts', 'create')} canEdit={hasPermission('posts', 'update')}
    canListMembers={hasPermission('settings', 'read')}
  />;
}
