'use client';

import { FC, useState } from 'react';
import Link from 'next/link';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import { M3FilterChip } from '@postmill-ai/frontend/components/ui/m3-primitives';
import {
  type CompetitorContentItemRecord,
  type ResearchInsightRecord,
  useResearchInsights,
} from './use-competitors';

interface ResearchInsightsPanelProps {
  items: CompetitorContentItemRecord[];
  preselectedItemIds?: string[];
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

export const ResearchInsightsPanel: FC<ResearchInsightsPanelProps> = ({
  items,
  preselectedItemIds = [],
  canCreate,
  canUpdate,
  canDelete,
  onNotify,
}) => {
  const t = useT();
  const fetch = useFetch();

  const [kindFilter, setKindFilter] = useState<string>('');
  const { data: insights, error, isLoading, mutate } = useResearchInsights(kindFilter || undefined);

  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [kind, setKind] = useState<'OBSERVATION' | 'AI_PROPOSAL'>('OBSERVATION');
  const [selectedIds, setSelectedIds] = useState<string[]>(preselectedItemIds);
  const [verifyNotes, setVerifyNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const toggleEvidence = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 20 ? [...prev, id] : prev,
    );
  };

  const handleCreate = async () => {
    if (!title.trim() || !summary.trim() || selectedIds.length === 0) {
      onNotify(
        'err',
        t(
          'research_insight_required_fields',
          'Enter a title, conclusion summary, and select at least one evidence item.',
        ),
      );
      return;
    }
    setBusyId('create');
    try {
      const res = await fetch('/competitors/insights', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          summary: summary.trim(),
          kind,
          evidenceItemIds: selectedIds,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((body as { message?: string })?.message || `HTTP ${res.status}`);
      }
      setTitle('');
      setSummary('');
      setSelectedIds([]);
      await mutate();
      onNotify('ok', t('research_insight_created', 'Research insight saved with evidence provenance.'));
    } catch (err: any) {
      onNotify('err', err?.message || t('research_insight_create_failed', 'Failed to save research insight.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleVerify = async (insight: ResearchInsightRecord) => {
    setBusyId(`verify-${insight.id}`);
    try {
      const res = await fetch(`/competitors/insights/${encodeURIComponent(insight.id)}/verify`, {
        method: 'POST',
        body: JSON.stringify({ verificationNote: verifyNotes[insight.id]?.trim() || undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((body as { message?: string })?.message || `HTTP ${res.status}`);
      }
      await mutate();
      onNotify('ok', t('research_insight_verified', 'Marked as human-verified conclusion.'));
    } catch (err: any) {
      onNotify('err', err?.message || t('research_insight_verify_failed', 'Could not verify insight.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(`delete-${id}`);
    try {
      const res = await fetch(`/competitors/insights/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await mutate();
      onNotify('ok', t('research_insight_deleted', 'Research insight removed.'));
    } catch (err: any) {
      onNotify('err', err?.message || t('research_insight_delete_failed', 'Could not delete insight.'));
    } finally {
      setBusyId(null);
    }
  };

  const kindBadge = (k: ResearchInsightRecord['kind']) => {
    if (k === 'HUMAN_VERIFIED') {
      return {
        status: 'green' as const,
        label: t('research_insight_kind_verified', 'Human-verified conclusion'),
      };
    }
    if (k === 'AI_PROPOSAL') {
      return {
        status: 'blue' as const,
        label: t('research_insight_kind_ai', 'AI proposal (unverified)'),
      };
    }
    return {
      status: 'amber' as const,
      label: t('research_insight_kind_observation', 'Observation'),
    };
  };

  return (
    <div className="flex flex-col gap-[16px]">
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <div className="flex flex-wrap items-center gap-[8px]">
          <M3FilterChip
            selected={kindFilter === ''}
            onClick={() => setKindFilter('')}
            label={t('all', 'All')}
          />
          <M3FilterChip
            selected={kindFilter === 'OBSERVATION'}
            onClick={() => setKindFilter('OBSERVATION')}
            label={t('research_insight_kind_observation', 'Observation')}
          />
          <M3FilterChip
            selected={kindFilter === 'AI_PROPOSAL'}
            onClick={() => setKindFilter('AI_PROPOSAL')}
            label={t('research_insight_kind_ai', 'AI proposal (unverified)')}
          />
          <M3FilterChip
            selected={kindFilter === 'HUMAN_VERIFIED'}
            onClick={() => setKindFilter('HUMAN_VERIFIED')}
            label={t('research_insight_kind_verified', 'Human-verified conclusion')}
          />
        </div>
        <Link
          href="/briefs"
          className="text-[13px] font-[600] text-btnPrimaryAccent hover:underline"
        >
          {t('brief_library', 'Content briefs')} →
        </Link>
      </div>

      {canCreate && (
        <div className="rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
          <div>
            <h3 className="text-[15px] font-[600] text-textColor">
              {t('research_insight_new_title', 'Record Evidence-Backed Research Insight')}
            </h3>
            <p className="text-[12px] text-newTableText mt-[2px]">
              {t(
                'research_insight_new_desc',
                'Separate raw observations and AI proposals from human-verified conclusions. Every insight locks immutable evidence provenance.',
              )}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-[10px] md:grid-cols-3">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('research_insight_title_ph', 'Insight headline (e.g. Question hooks double comments)')}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor md:col-span-2"
            />
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as 'OBSERVATION' | 'AI_PROPOSAL')}
              aria-label={t('research_insight_type_label', 'Insight classification')}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
            >
              <option value="OBSERVATION">
                {t('research_insight_kind_observation', 'Observation')}
              </option>
              <option value="AI_PROPOSAL">
                {t('research_insight_kind_ai', 'AI proposal (unverified)')}
              </option>
            </select>
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              rows={3}
              placeholder={t(
                'research_insight_summary_ph',
                'Summarize what was observed in the evidence and the actionable takeaway for our campaigns...',
              )}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor md:col-span-3"
            />
          </div>

          <div className="flex flex-col gap-[6px]">
            <div className="text-[12px] font-[600] text-textColor">
              {t('research_insight_pick_evidence', 'Attach supporting research evidence')} ({selectedIds.length})
            </div>
            {items.length === 0 ? (
              <p className="text-[12px] text-newTableText">
                {t(
                  'research_insight_no_items',
                  'Import or sync competitor posts in Research Feed first so insights have verified evidence.',
                )}
              </p>
            ) : (
              <div className="max-h-[160px] overflow-y-auto grid grid-cols-1 gap-[6px] md:grid-cols-2">
                {items.slice(0, 20).map((item) => {
                  const checked = selectedIds.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex items-start gap-[8px] rounded-[8px] border px-[10px] py-[8px] text-[12px] cursor-pointer ${
                        checked
                          ? 'border-btnPrimary bg-boxFocused/40'
                          : 'border-newTableBorder bg-newBgColor'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEvidence(item.id)}
                        className="mt-[2px]"
                      />
                      <span className="min-w-0 truncate text-textColor">
                        {item.title || item.content.slice(0, 72)}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <Button loading={busyId === 'create'} onClick={handleCreate}>
              {t('research_insight_save_btn', 'Save Insight')}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="text-[13px] text-dangerText">
          {error.message || t('research_insights_load_failed', 'Failed to load research insights.')}
        </div>
      )}

      {isLoading ? (
        <div className="h-[96px] animate-pulse rounded-[12px] bg-newBgColorInner" />
      ) : (insights || []).length === 0 ? (
        <EmptyState
          title={t('research_insights_empty', 'No research insights recorded yet')}
          description={t(
            'research_insights_empty_desc',
            'Synthesize winning competitor patterns here with locked evidence provenance, then promote verified conclusions into Content Briefs.',
          )}
        />
      ) : (
        <div className="flex flex-col gap-[12px]">
          {(insights || []).map((ins) => {
            const badge = kindBadge(ins.kind);
            const snapshot = Array.isArray(ins.evidenceSnapshot) ? ins.evidenceSnapshot : [];
            const firstEvidenceId = snapshot[0]?.itemId || ins.evidenceItemIds?.[0];
            return (
              <div
                key={ins.id}
                className="rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]"
              >
                <div className="flex flex-wrap items-start justify-between gap-[8px]">
                  <div className="flex flex-col gap-[4px]">
                    <div className="flex flex-wrap items-center gap-[8px]">
                      <StatusPill status={badge.status} label={badge.label} />
                      <h4 className="text-[15px] font-[600] text-textColor">{ins.title}</h4>
                    </div>
                    <span className="text-[11px] text-newTableText">
                      {new Date(ins.createdAt).toLocaleString()}
                      {ins.verifiedAt
                        ? ` · ${t('research_insight_verified_at', 'Verified')} ${new Date(ins.verifiedAt).toLocaleString()}`
                        : ''}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-[8px]">
                    {firstEvidenceId && (
                      <Link
                        href={`/briefs?itemId=${encodeURIComponent(firstEvidenceId)}`}
                        className="inline-flex h-[32px] items-center rounded-[8px] border border-newTableBorder px-[10px] text-[12px] font-[600] text-btnPrimaryAccent hover:bg-boxHover"
                      >
                        {t('brief_from_research', 'Create brief from evidence')} →
                      </Link>
                    )}
                    {canDelete && (
                      <Button
                        danger
                        loading={busyId === `delete-${ins.id}`}
                        onClick={() => handleDelete(ins.id)}
                      >
                        {t('delete', 'Delete')}
                      </Button>
                    )}
                  </div>
                </div>

                <p className="text-[13px] leading-[1.6] text-textColor whitespace-pre-wrap">
                  {ins.summary}
                </p>

                {ins.verificationNote && (
                  <p className="rounded-[8px] bg-positive/10 px-[10px] py-[6px] text-[12px] text-positive">
                    {t('research_insight_verification_note', 'Verification note')}: {ins.verificationNote}
                  </p>
                )}

                {snapshot.length > 0 && (
                  <div className="flex flex-wrap items-center gap-[6px]">
                    <span className="text-[11px] font-[600] text-newTableText">
                      {t('research_insight_evidence_label', 'Evidence')}:
                    </span>
                    {snapshot.map((ev) => (
                      <Link
                        key={ev.itemId}
                        href={`/competitors?itemId=${encodeURIComponent(ev.itemId)}`}
                        className="inline-flex items-center gap-[4px] rounded-full border border-newTableBorder bg-newBgColor px-[10px] py-[2px] text-[11px] text-btnPrimaryAccent hover:underline"
                      >
                        <span>{ev.title || ev.authorName || ev.itemId.slice(0, 8)}</span>
                      </Link>
                    ))}
                  </div>
                )}

                {canUpdate && ins.kind !== 'HUMAN_VERIFIED' && (
                  <div className="flex flex-wrap items-center gap-[8px] pt-[6px] border-t border-newTableBorder/60">
                    <input
                      value={verifyNotes[ins.id] || ''}
                      onChange={(e) =>
                        setVerifyNotes((prev) => ({ ...prev, [ins.id]: e.target.value }))
                      }
                      placeholder={t('research_insight_verify_note_ph', 'Optional verification note...')}
                      className="flex-1 min-w-[200px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[6px] text-[12px] text-textColor"
                    />
                    <Button
                      secondary
                      loading={busyId === `verify-${ins.id}`}
                      onClick={() => handleVerify(ins)}
                    >
                      {t('research_insight_verify_btn', 'Verify as Human Conclusion')}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
