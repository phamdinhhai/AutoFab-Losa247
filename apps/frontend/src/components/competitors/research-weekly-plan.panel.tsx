'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useCampaigns } from '@postmill-ai/frontend/components/campaigns/hooks/campaign.hooks';
import type { CompetitorContentItemRecord } from './use-competitors';

dayjs.extend(utc);
dayjs.extend(timezone);

const VN_TZ = 'Asia/Ho_Chi_Minh';

type SlotPreset = 'AI_TEXT_IMAGE' | 'HYBRID_AI_TEXT_HUMAN_IMAGE' | 'HUMAN_TEXT_IMAGE';

function deriveTitle(item: CompetitorContentItemRecord, index: number): string {
  const candidate = (item.title || item.aiSummary || item.content || '').replace(/\s+/g, ' ').trim();
  if (!candidate) return `Post #${index + 1}`;
  return candidate.length > 110 ? `${candidate.slice(0, 107)}...` : candidate;
}

function buildDefaultTitles(items: CompetitorContentItemRecord[], count: number): string[] {
  const result: string[] = [];
  for (let i = 0; i < count; i += 1) {
    if (items.length > 0) {
      const source = items[i % items.length];
      const base = deriveTitle(source, i);
      result.push(i < items.length ? base : `${base} (#${i + 1})`.slice(0, 155));
    } else {
      result.push(`Facebook Post #${i + 1}`);
    }
  }
  return result;
}

export function ResearchWeeklyPlanPanel({
  selectedItems,
  brands,
  defaultBrandId,
  onClose,
  onCompleted,
}: {
  selectedItems: CompetitorContentItemRecord[];
  brands: Array<{ id: string; name: string }>;
  defaultBrandId: string;
  onClose: () => void;
  onCompleted: (summary: { briefId: string; campaignId: string | null; plannedCount: number }) => void;
}) {
  const t = useT();
  const fetch = useFetch();
  const { data: campaigns } = useCampaigns();

  const tomorrowVn = useMemo(
    () => dayjs().tz(VN_TZ).add(1, 'day').format('YYYY-MM-DD'),
    [],
  );

  const initialCount = Math.min(7, Math.max(3, selectedItems.length || 5));
  const [title, setTitle] = useState(
    t('research_weekly_plan_default_title', 'Weekly Content Plan ({{date}})', {
      date: dayjs().tz(VN_TZ).format('DD/MM/YYYY'),
    }),
  );
  const [objective, setObjective] = useState(
    t(
      'research_weekly_plan_default_objective',
      'Convert top-performing competitor hooks and ads into original Brand Voice Facebook posts for the week.',
    ),
  );
  const [campaignId, setCampaignId] = useState('');
  const [brandId, setBrandId] = useState(defaultBrandId);
  const [startDate, setStartDate] = useState(tomorrowVn);
  const [publishHour, setPublishHour] = useState('09:00');
  const [postCount, setPostCount] = useState(initialCount);
  const [slotPreset, setSlotPreset] = useState<SlotPreset>('HYBRID_AI_TEXT_HUMAN_IMAGE');
  const [postTitles, setPostTitles] = useState<string[]>(() =>
    buildDefaultTitles(selectedItems, initialCount),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    briefId: string;
    campaignId: string | null;
    plannedCount: number;
  } | null>(null);

  const effectiveCampaignId = campaignId || campaigns?.[0]?.id || '';

  const updatePostCount = (next: number) => {
    const clamped = Math.min(7, Math.max(1, next));
    setPostCount(clamped);
    setPostTitles((prev) => {
      const defaults = buildDefaultTitles(selectedItems, clamped);
      return defaults.map((fallback, idx) => prev[idx]?.trim() ? prev[idx] : fallback);
    });
  };

  const handleSubmit = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(t('research_weekly_plan_title_required', 'Enter a title for the weekly plan.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const instructionsLines = [
        objective.trim(),
        '',
        ...postTitles.slice(0, postCount).map((line, i) => `${i + 1}. ${line.trim() || `Post #${i + 1}`}`),
      ];
      const briefRes = await fetch('/content-briefs', {
        method: 'POST',
        body: JSON.stringify({
          commandId: crypto.randomUUID(),
          title: cleanTitle.slice(0, 200),
          objective: (objective.trim() || cleanTitle).slice(0, 4096),
          instructions: instructionsLines.join('\n').slice(0, 8192),
          brandId: brandId || null,
          campaignId: effectiveCampaignId || null,
          itemIds: selectedItems.map((i) => i.id).slice(0, 20),
        }),
      });
      const briefBody = await briefRes.json().catch(() => ({}));
      if (!briefRes.ok || !briefBody?.id) {
        throw new Error(briefBody?.message || t('research_weekly_plan_failed', 'Could not create weekly plan.'));
      }

      let plannedCount = 0;
      if (effectiveCampaignId) {
        const textAssignment: 'AI' | 'HUMAN' = slotPreset === 'HUMAN_TEXT_IMAGE' ? 'HUMAN' : 'AI';
        const imageAssignment: 'AI' | 'HUMAN' = slotPreset === 'AI_TEXT_IMAGE' ? 'AI' : 'HUMAN';

        for (let i = 0; i < postCount; i += 1) {
          const itemTitle = (postTitles[i] || `Post #${i + 1}`).trim().slice(0, 160);
          const dueAtIso = dayjs
            .tz(`${startDate}T${publishHour || '09:00'}`, VN_TZ)
            .add(i, 'day')
            .toISOString();

          const createRes = await fetch(`/campaigns/${encodeURIComponent(effectiveCampaignId)}/planned-items`, {
            method: 'POST',
            body: JSON.stringify({
              commandId: crypto.randomUUID(),
              title: itemTitle,
            }),
          });
          if (!createRes.ok) {
            throw new Error(t('research_weekly_plan_partial_failed', 'Brief saved, but creating one of the planned items failed.'));
          }
          const createdPlan = await createRes.json();
          const slotsRes = await fetch(
            `/campaigns/${encodeURIComponent(effectiveCampaignId)}/planned-items/${encodeURIComponent(createdPlan.plannedItemId)}/slots`,
            {
              method: 'PUT',
              body: JSON.stringify({
                expectedRevision: createdPlan.revision ?? 1,
                slots: [
                  {
                    id: crypto.randomUUID(),
                    role: 'TEXT',
                    required: true,
                    dueAt: dueAtIso,
                    assignment: textAssignment,
                    assigneeUserId: null,
                  },
                  {
                    id: crypto.randomUUID(),
                    role: 'IMAGE',
                    required: true,
                    dueAt: dueAtIso,
                    assignment: imageAssignment,
                    assigneeUserId: null,
                  },
                ],
              }),
            },
          );
          if (slotsRes.ok) {
            plannedCount += 1;
          }
        }
      }

      const summary = {
        briefId: briefBody.id as string,
        campaignId: effectiveCampaignId || null,
        plannedCount,
      };
      setResult(summary);
      onCompleted(summary);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : t('research_weekly_plan_failed', 'Could not create weekly plan.'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      data-testid="research-weekly-plan-panel"
      className="rounded-[12px] border border-btnPrimary/40 bg-newBgColorInner p-[16px] flex flex-col gap-[12px]"
    >
      <div className="flex flex-wrap items-start justify-between gap-[10px]">
        <div>
          <h3 className="text-[15px] font-[600] text-textColor">
            {t('research_weekly_plan_title', 'Generate Weekly Content Plan from Research')}
          </h3>
          <p className="text-[12px] text-newTableText">
            {t(
              'research_weekly_plan_desc',
              'Creates a grounded Content Brief linked to {{count}} selected competitor items and schedules structured Facebook production slots in Vietnam time (UTC+7).',
              { count: selectedItems.length },
            )}
          </p>
        </div>
        <Button secondary type="button" onClick={onClose}>
          {t('close', 'Close')}
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-[8px] border border-dangerText/40 bg-dangerText/10 px-[12px] py-[8px] text-[12px] text-dangerText">
          {error}
        </div>
      )}

      {result ? (
        <div className="rounded-[10px] border border-positive/40 bg-positive/10 p-[14px] flex flex-col gap-[10px]">
          <p className="text-[13px] font-[600] text-positive">
            {result.plannedCount > 0
              ? t(
                  'research_weekly_plan_created_both',
                  'Created Content Brief and {{count}} planned Facebook posts with TEXT + IMAGE slots (UTC+7).',
                  { count: result.plannedCount },
                )
              : t(
                  'research_weekly_plan_created_brief_only',
                  'Created grounded Content Brief from selected research items.',
                )}
          </p>
          <div className="flex flex-wrap items-center gap-[10px]">
            {result.campaignId && (
              <Link
                href={`/campaigns/${encodeURIComponent(result.campaignId)}`}
                className="inline-flex h-[34px] items-center rounded-[8px] bg-btnPrimary px-[14px] text-[12px] font-[600] text-white"
              >
                {t('research_weekly_plan_open_campaign', 'Open Campaign Plan →')}
              </Link>
            )}
            <Link
              href={`/briefs?briefId=${encodeURIComponent(result.briefId)}`}
              className="inline-flex h-[34px] items-center rounded-[8px] border border-newTableBorder bg-newBgColor px-[14px] text-[12px] font-[600] text-textColor"
            >
              {t('research_weekly_plan_open_brief', 'Open Content Brief →')}
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-[10px] md:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-[4px] text-[12px] md:col-span-2">
              <span className="text-newTableText">{t('research_weekly_plan_name', 'Weekly plan / Brief title')}</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[7px] text-[13px] text-textColor"
              />
            </label>
            <label className="flex flex-col gap-[4px] text-[12px]">
              <span className="text-newTableText">{t('research_weekly_plan_campaign', 'Target Campaign')}</span>
              <select
                value={effectiveCampaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[7px] text-[13px] text-textColor"
              >
                <option value="">{t('research_weekly_plan_brief_only', 'Brief only (no campaign slots)')}</option>
                {(campaigns || []).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-[4px] text-[12px]">
              <span className="text-newTableText">{t('brand_voice', 'Brand')}</span>
              <select
                value={brandId}
                onChange={(e) => setBrandId(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[7px] text-[13px] text-textColor"
              >
                <option value="">{t('competitors_default_brand', 'Default Brand Voice')}</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-[10px] md:grid-cols-4">
            <label className="flex flex-col gap-[4px] text-[12px]">
              <span className="text-newTableText">{t('research_weekly_plan_start_date', 'Start date (UTC+7)')}</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[7px] text-[13px] text-textColor"
              />
            </label>
            <label className="flex flex-col gap-[4px] text-[12px]">
              <span className="text-newTableText">{t('research_weekly_plan_hour', 'Daily target time (UTC+7)')}</span>
              <input
                type="time"
                value={publishHour}
                onChange={(e) => setPublishHour(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[7px] text-[13px] text-textColor"
              />
            </label>
            <label className="flex flex-col gap-[4px] text-[12px]">
              <span className="text-newTableText">{t('research_weekly_plan_post_count', 'Posts to plan (1–7)')}</span>
              <select
                value={postCount}
                onChange={(e) => updatePostCount(Number(e.target.value))}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[7px] text-[13px] text-textColor"
              >
                {[3, 4, 5, 6, 7].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-[4px] text-[12px]">
              <span className="text-newTableText">{t('research_weekly_plan_slot_mode', 'Production split')}</span>
              <select
                value={slotPreset}
                onChange={(e) => setSlotPreset(e.target.value as SlotPreset)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[7px] text-[13px] text-textColor"
              >
                <option value="HYBRID_AI_TEXT_HUMAN_IMAGE">
                  {t('research_weekly_plan_preset_hybrid', 'Hybrid (AI Caption + Human Media)')}
                </option>
                <option value="AI_TEXT_IMAGE">
                  {t('research_weekly_plan_preset_ai', 'AI-Assisted (AI Caption + AI Image)')}
                </option>
                <option value="HUMAN_TEXT_IMAGE">
                  {t('research_weekly_plan_preset_human', 'Human-Led (Human Caption + Human Media)')}
                </option>
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-[4px] text-[12px]">
            <span className="text-newTableText">{t('brief_objective', 'Objective')}</span>
            <textarea
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              rows={2}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[7px] text-[13px] text-textColor"
            />
          </label>

          {effectiveCampaignId && (
            <div className="flex flex-col gap-[6px]">
              <span className="text-[12px] font-[600] text-textColor">
                {t('research_weekly_plan_posts_preview', 'Planned posts schedule (staggered daily, UTC+7)')}
              </span>
              <div className="grid grid-cols-1 gap-[6px]">
                {postTitles.slice(0, postCount).map((postTitle, idx) => {
                  const dateLabel = dayjs.tz(`${startDate}T${publishHour || '09:00'}`, VN_TZ).add(idx, 'day').format('DD/MM HH:mm');
                  return (
                    <div key={idx} className="flex items-center gap-[8px]">
                      <span className="w-[96px] shrink-0 rounded-[6px] border border-newTableBorder bg-newBgColor px-[8px] py-[6px] text-center text-[11px] font-[600] text-newTableText">
                        {dateLabel}
                      </span>
                      <input
                        value={postTitle}
                        onChange={(e) =>
                          setPostTitles((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                        }
                        maxLength={160}
                        className="flex-1 rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[6px] text-[12px] text-textColor"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-[8px]">
            <Button secondary type="button" onClick={onClose}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button type="button" loading={busy} disabled={busy} onClick={() => void handleSubmit()}>
              {effectiveCampaignId
                ? t('research_weekly_plan_submit_full', 'Create Brief & {{count}} Planned Posts', { count: postCount })
                : t('research_weekly_plan_submit_brief', 'Create Grounded Brief')}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
