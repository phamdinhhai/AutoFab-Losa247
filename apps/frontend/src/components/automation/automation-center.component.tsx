'use client';

import { FC, useMemo, useState } from 'react';
import Link from 'next/link';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { OverflowTabs } from '@postmill-ai/frontend/components/ui/overflow-tabs';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import { M3FeedbackBanner } from '@postmill-ai/frontend/components/ui/m3-primitives';
import { OperationsWorkspaceShell } from '@postmill-ai/frontend/components/ui/workspace-shells';
import {
  useAutomationRules,
  useBrandsForCompetitors,
  useCompetitorHistory,
  useCompetitorSources,
  useIntegrationsForCompetitors,
} from '@postmill-ai/frontend/components/competitors/use-competitors';

type AutoTab = 'sources' | 'content' | 'history';

export const AutomationCenterComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();

  const [tab, setTab] = useState<AutoTab>('content');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data: sources, error: sourcesError, mutate: mutateSources } = useCompetitorSources();
  const { data: rules, error: rulesError, mutate: mutateRules } = useAutomationRules();
  const { data: historyLogs, error: historyError, mutate: mutateHistory } = useCompetitorHistory();
  const { data: brands } = useBrandsForCompetitors();
  const { data: integrationsData } = useIntegrationsForCompetitors();

  const integrations = useMemo(
    () => (integrationsData?.integrations || []).filter((i) => !i.disabled),
    [integrationsData],
  );

  // New AI Content Rule form
  const [ruleName, setRuleName] = useState('');
  const [selectedBrandId, setSelectedBrandId] = useState('');
  const [selectedIntegrationId, setSelectedIntegrationId] = useState('');
  const [ruleMinScore, setRuleMinScore] = useState('70');
  const [ruleMaxDrafts, setRuleMaxDrafts] = useState('2');
  const [ruleDailyCap, setRuleDailyCap] = useState('5');
  const [ruleFreshDays, setRuleFreshDays] = useState('14');
  const [ruleLang, setRuleLang] = useState('vi');
  const [ruleGenMedia, setRuleGenMedia] = useState(false);

  const pullSources = useMemo(
    () =>
      (sources || []).filter(
        (s) => s.adapterType !== 'MANUAL_IMPORT' && s.adapterType !== 'BROWSER_CLIP',
      ),
    [sources],
  );

  const notify = (type: 'ok' | 'err', text: string) => setFeedback({ type, text });

  const handleToggleSourceAutoSync = async (id: string, nextEnabled: boolean) => {
    setBusyId(`src-toggle-${id}`);
    try {
      const res = await fetch(`/competitors/sources/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ autoSyncEnabled: nextEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Update failed');
      notify('ok', t('auto_source_schedule_saved', 'Source schedule updated.'));
      await mutateSources();
    } catch (err: any) {
      notify('err', err?.message || 'Update failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncSourceNow = async (id: string) => {
    setBusyId(`src-sync-${id}`);
    try {
      const res = await fetch(`/competitors/sources/${id}/sync`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Sync failed');
      notify(
        'ok',
        data.warning ||
          `Synced +${data.inserted ?? 0} item(s), ${data.duplicates ?? 0} duplicates skipped.`,
      );
      await Promise.all([mutateSources(), mutateHistory()]);
    } catch (err: any) {
      notify('err', err?.message || 'Sync failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateRule = async () => {
    const targetId = selectedIntegrationId || integrations[0]?.id;
    if (!ruleName.trim() || !targetId) {
      notify('err', t('auto_rule_required_fields', 'Rule name and a connected target channel are required.'));
      return;
    }
    setBusyId('create-rule');
    try {
      const res = await fetch('/competitors/automation-rules', {
        method: 'POST',
        body: JSON.stringify({
          name: ruleName,
          active: false,
          brandId: selectedBrandId || undefined,
          integrationIds: [targetId],
          minScoreThreshold: Number(ruleMinScore) || 70,
          maxDraftsPerRun: Number(ruleMaxDrafts) || 2,
          dailyDraftCap: Number(ruleDailyCap) || 5,
          maxItemAgeDays: Number(ruleFreshDays) || 14,
          language: ruleLang,
          generateMedia: ruleGenMedia,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Rule creation failed');
      setRuleName('');
      notify(
        'ok',
        `${data.name}: ${t(
          'auto_rule_created_paused',
          'Created automation rule in PAUSED state. Review settings and enable when ready.',
        )}`,
      );
      await mutateRules();
    } catch (err: any) {
      notify('err', err?.message || 'Rule creation failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleRule = async (id: string, active: boolean) => {
    setBusyId(`rule-toggle-${id}`);
    try {
      const res = await fetch(`/competitors/automation-rules/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ active }),
      });
      if (!res.ok) throw new Error('Update failed');
      await mutateRules();
    } catch (err: any) {
      notify('err', err?.message || 'Update failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunRuleNow = async (id: string) => {
    setBusyId(`rule-run-${id}`);
    try {
      const res = await fetch(`/competitors/automation-rules/${id}/run`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Run failed');
      notify('ok', data.summary || 'Automation rule executed.');
      await Promise.all([mutateRules(), mutateHistory()]);
    } catch (err: any) {
      notify('err', err?.message || 'Run failed');
    } finally {
      setBusyId(null);
    }
  };

  const tabs = [
    { key: 'content', label: t('auto_tab_content', 'AI Content Automation') },
    { key: 'sources', label: t('auto_tab_sources', 'Source Acquisition Automation') },
    { key: 'history', label: t('auto_tab_history', 'Publishing & Execution Logs') },
  ];

  const activeLoadError =
    tab === 'content'
      ? rulesError
      : tab === 'sources'
        ? sourcesError
        : historyError;

  return (
    <OperationsWorkspaceShell
      header={
        <PageHeader
          title={t('nav_automation', 'Automation Center')}
          description={t(
            'auto_center_description',
            'Manage scheduled competitor data collection, recurring AI draft generation with daily caps, and background execution logs powered by Inngest.',
          )}
          action={
            <Link
              href="/approvals"
              className="inline-flex h-[38px] items-center rounded-full border border-newTableBorder bg-newBgColorInner px-[16px] text-[13px] font-[500] text-textColor hover:bg-boxHover"
            >
              {t('approvals', 'Approval Center')}
            </Link>
          }
        />
      }
      feedback={
        <>
          {feedback && (
            <M3FeedbackBanner
              tone={feedback.type === 'err' ? 'error' : 'success'}
              message={feedback.text}
            />
          )}
          {activeLoadError && (
            <M3FeedbackBanner
              tone="error"
              title={t('auto_load_failed', 'Failed to load automation data')}
              message={activeLoadError.message || t('auto_load_failed', 'Failed to load automation data')}
              actionLabel={t('retry', 'Retry')}
              onAction={() => {
                if (tab === 'content') void mutateRules();
                else if (tab === 'sources') void mutateSources();
                else void mutateHistory();
              }}
            />
          )}
        </>
      }
      tabs={
        <OverflowTabs
          items={tabs}
          activeKey={tab}
          onSelect={(key) => setTab(key as AutoTab)}
          variant="underline"
          semantics="tabs"
          ariaLabel={t('more_tabs', 'More tabs')}
        />
      }
    >

      {tab === 'content' && (
        <div className="flex flex-col gap-[16px]">
          <div className="rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[20px] flex flex-col gap-[16px]">
            <div>
              <h3 className="text-[16px] font-[600] text-textColor">
                {t('competitors_create_automation', 'Create Recurring Content Automation Rule')}
              </h3>
              <p className="text-[12px] text-newTableText mt-[4px]">
                {t(
                  'auto_draft_safety_note',
                  'All generated posts are created as native drafts in Approval Center — recurring automation never bypasses human approval. New rules start paused until you review and enable them.',
                )}
              </p>
            </div>

            {/* Section 1: Objective & Target */}
            <div className="flex flex-col gap-[10px]">
              <div className="text-[11px] font-[600] uppercase tracking-wider text-newTableText">
                {t('auto_section_objective', '1. Objective & Destination')}
              </div>
              <div className="grid grid-cols-1 gap-[12px] md:grid-cols-4">
                <label className="flex flex-col gap-[4px] md:col-span-2">
                  <span className="text-[12px] font-[500] text-newTableText">
                    {t('auto_label_rule_name', 'Rule Name')} *
                  </span>
                  <input
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder={t('competitors_rule_name', 'e.g. Daily Facebook Competitor Digest')}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                  />
                </label>
                <label className="flex flex-col gap-[4px]">
                  <span className="text-[12px] font-[500] text-newTableText">
                    {t('auto_label_brand', 'Brand Voice')}
                  </span>
                  <select
                    value={selectedBrandId}
                    onChange={(e) => setSelectedBrandId(e.target.value)}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                  >
                    <option value="">{t('competitors_default_brand', 'Default Brand Voice')}</option>
                    {(brands || []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-[4px]">
                  <span className="text-[12px] font-[500] text-newTableText">
                    {t('auto_label_channel', 'Target Channel')} *
                  </span>
                  <select
                    value={selectedIntegrationId}
                    onChange={(e) => setSelectedIntegrationId(e.target.value)}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                  >
                    <option value="">
                      {integrations[0]
                        ? integrations[0].name
                        : t('competitors_no_channels', 'No connected channel')}
                    </option>
                    {integrations.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.providerIdentifier})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Section 2: Content Selection Criteria */}
            <div className="flex flex-col gap-[10px]">
              <div className="text-[11px] font-[600] uppercase tracking-wider text-newTableText">
                {t('auto_section_criteria', '2. Content Selection & Limits')}
              </div>
              <div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2 lg:grid-cols-4">
                <label className="flex flex-col gap-[4px]">
                  <span className="text-[12px] font-[500] text-newTableText">
                    {t('auto_label_min_score', 'Minimum AI Score (0–100)')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={ruleMinScore}
                    onChange={(e) => setRuleMinScore(e.target.value)}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                  />
                </label>
                <label className="flex flex-col gap-[4px]">
                  <span className="text-[12px] font-[500] text-newTableText">
                    {t('auto_label_max_drafts_run', 'Max Drafts per Run (posts)')}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={ruleMaxDrafts}
                    onChange={(e) => setRuleMaxDrafts(e.target.value)}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                  />
                </label>
                <label className="flex flex-col gap-[4px]">
                  <span className="text-[12px] font-[500] text-newTableText">
                    {t('auto_label_daily_cap', 'Daily Draft Cap (posts/day)')}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={ruleDailyCap}
                    onChange={(e) => setRuleDailyCap(e.target.value)}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                  />
                </label>
                <label className="flex flex-col gap-[4px]">
                  <span className="text-[12px] font-[500] text-newTableText">
                    {t('auto_label_max_age', 'Content Freshness Window (days)')}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={ruleFreshDays}
                    onChange={(e) => setRuleFreshDays(e.target.value)}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                  />
                </label>
              </div>
            </div>

            {/* Section 3: Output & Governance */}
            <div className="flex flex-wrap items-end justify-between gap-[12px] border-t border-newTableBorder pt-[12px]">
              <div className="flex flex-wrap items-center gap-[16px]">
                <label className="flex flex-col gap-[4px]">
                  <span className="text-[12px] font-[500] text-newTableText">
                    {t('studio_language', 'Output Language')}
                  </span>
                  <select
                    value={ruleLang}
                    onChange={(e) => setRuleLang(e.target.value)}
                    className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                  >
                    <option value="vi">Tiếng Việt (vi)</option>
                    <option value="en">English (en)</option>
                  </select>
                </label>
                <label className="flex items-center gap-[8px] text-[13px] text-textColor pt-[18px]">
                  <input
                    type="checkbox"
                    checked={ruleGenMedia}
                    onChange={(e) => setRuleGenMedia(e.target.checked)}
                  />
                  {t('competitors_generate_ai_image', 'Auto-generate AI image')}
                </label>
              </div>
              <Button loading={busyId === 'create-rule'} onClick={handleCreateRule}>
                {t('competitors_save_rule', 'Save Rule (Paused)')}
              </Button>
            </div>
          </div>

          {(rules || []).length === 0 ? (
            <EmptyState
              title={t('auto_rules_empty', 'No AI content automation rules yet')}
              description={t(
                'auto_rules_empty_desc',
                'Create a rule above to automatically score fresh competitor insights and draft brand-aligned posts on a recurring schedule.',
              )}
            />
          ) : (
            <div className="flex flex-col gap-[10px]">
              {(rules || []).map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-wrap items-center justify-between gap-[12px]"
                >
                  <div className="flex flex-col gap-[4px] min-w-0">
                    <div className="flex items-center gap-[8px]">
                      <span className="font-[600]">{rule.name}</span>
                      <StatusPill
                        status={rule.active ? 'green' : 'amber'}
                        label={rule.active ? 'ACTIVE' : 'PAUSED'}
                      />
                    </div>
                    <div className="text-[12px] text-newTableText">
                      AI ≥ {rule.minScoreThreshold} · Max {rule.maxDraftsPerRun}/run · Daily cap {rule.dailyDraftCap ?? 5} · Fresh ≤ {rule.maxItemAgeDays ?? 14}d · {rule.language}
                    </div>
                    {rule.lastRunSummary && (
                      <div className="text-[12px] text-newTableText">
                        {t('auto_last_run', 'Last run')}: {rule.lastRunSummary}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-[8px]">
                    <Button
                      secondary
                      loading={busyId === `rule-toggle-${rule.id}`}
                      onClick={() => handleToggleRule(rule.id, !rule.active)}
                    >
                      {rule.active ? t('auto_pause', 'Pause') : t('auto_enable', 'Enable')}
                    </Button>
                    <Button
                      loading={busyId === `rule-run-${rule.id}`}
                      onClick={() => handleRunRuleNow(rule.id)}
                    >
                      {t('competitors_run_now', 'Run Now')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'sources' && (
        <div className="flex flex-col gap-[12px]">
          {pullSources.length === 0 ? (
            <EmptyState
              title={t('auto_sources_empty', 'No automated acquisition sources configured')}
              description={t(
                'auto_sources_empty_desc',
                'Add and authorize a Facebook Page, Ad Library, RSS, or Website source in Market Intelligence to schedule background syncing.',
              )}
            />
          ) : (
            pullSources.map((src) => {
              const isAuthorized = src.authorizationStatus === 'AUTHORIZED';
              return (
                <div
                  key={src.id}
                  className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-wrap items-center justify-between gap-[12px]"
                >
                  <div className="flex flex-col gap-[4px] min-w-0">
                    <div className="flex flex-wrap items-center gap-[8px]">
                      <span className="font-[600]">{src.name}</span>
                      <StatusPill
                        status={isAuthorized ? 'green' : 'amber'}
                        label={src.authorizationStatus || 'PENDING'}
                      />
                      <StatusPill
                        status={
                          src.authStatus === 'CONNECTED' || src.authStatus === 'NONE'
                            ? 'blue'
                            : 'red'
                        }
                        label={
                          src.authStatus === 'NONE'
                            ? t('competitors_auth_none', 'No auth needed')
                            : src.authStatus === 'CONNECTED'
                              ? t('competitors_auth_connected', 'Connected')
                              : src.authStatus
                        }
                      />
                    </div>
                    <div className="text-[12px] text-newTableText">
                      {t('auto_every_mins', 'Every')} {src.syncIntervalMinutes ?? 360} min ·{' '}
                      {src.lastSyncedAt
                        ? `${t('auto_last_sync', 'Last sync')}: ${new Date(src.lastSyncedAt).toLocaleString()}`
                        : t('auto_never_synced', 'Not synced yet')}
                    </div>
                    {src.lastSyncError && (
                      <div className="text-[12px] text-dangerText">{src.lastSyncError}</div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-[8px]">
                    <Button
                      secondary
                      disabled={!isAuthorized}
                      loading={busyId === `src-toggle-${src.id}`}
                      onClick={() => handleToggleSourceAutoSync(src.id, !src.autoSyncEnabled)}
                    >
                      {src.autoSyncEnabled
                        ? t('auto_disable_schedule', 'Disable Auto-Sync')
                        : t('auto_enable_schedule', 'Enable Auto-Sync')}
                    </Button>
                    <Button
                      disabled={!isAuthorized}
                      loading={busyId === `src-sync-${src.id}`}
                      onClick={() => handleSyncSourceNow(src.id)}
                    >
                      {t('competitors_sync_now', 'Run Now')}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="flex flex-col gap-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[16px] py-[12px]">
            <div className="text-[13px] text-newTableText">
              {t(
                'auto_publishing_engine_note',
                'Scheduled social publishing runs on Postmill’s native Inngest engine with server-side approval checks.',
              )}
            </div>
            <Link
              href="/posts"
              className="text-[12px] font-[600] text-btnPrimaryAccent underline"
            >
              {t('pulse_open_calendar', 'Open Publishing Calendar →')}
            </Link>
          </div>

          {(historyLogs || []).length === 0 ? (
            <EmptyState
              title={t('competitors_history_empty', 'No acquisition or automation runs logged yet')}
              description={t(
                'competitors_history_empty_desc',
                'Source syncs, Chrome Extension clips, and recurring automation rule runs are recorded here.',
              )}
            />
          ) : (
            (historyLogs || []).map((log) => (
              <div
                key={log.id}
                className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] flex flex-col gap-[6px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-[8px]">
                  <div className="flex items-center gap-[8px]">
                    <StatusPill
                      status={
                        log.status === 'success'
                          ? 'green'
                          : log.status === 'partial' || log.status === 'running'
                            ? 'amber'
                            : log.status === 'error'
                              ? 'red'
                              : 'blue'
                      }
                      label={log.status}
                    />
                    <span className="text-[11px] font-[600] uppercase text-newTableText">{log.kind}</span>
                    {log.entityName && <span className="text-[13px] font-[600]">{log.entityName}</span>}
                  </div>
                  <span className="text-[12px] text-newTableText">
                    {new Date(log.startedAt).toLocaleString()}
                  </span>
                </div>
                <div className="text-[12px] text-newTableText">
                  +{log.itemsInserted} new · {log.itemsUpdated} refreshed · {log.duplicatesSkipped} duplicates · {log.draftsCreated} draft(s)
                </div>
                {log.summary && <div className="text-[12px] text-textColor">{log.summary}</div>}
                {log.error && <div className="text-[12px] text-dangerText">{log.error}</div>}
              </div>
            ))
          )}
        </div>
      )}
    </OperationsWorkspaceShell>
  );
};
