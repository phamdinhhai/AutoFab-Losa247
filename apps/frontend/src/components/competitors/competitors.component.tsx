'use client';

import { FC, useMemo, useState } from 'react';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { OverflowTabs } from '@postmill-ai/frontend/components/ui/overflow-tabs';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import {
  CompetitorContentItemRecord,
  useAutomationRules,
  useBrandsForCompetitors,
  useCompetitorAdapters,
  useCompetitorHistory,
  useCompetitorItems,
  useCompetitorSources,
  useGroupDistributionQueue,
  useGroupTargets,
  useIntegrationsForCompetitors,
} from './use-competitors';

type ActiveTab = 'inbox' | 'sources' | 'automation' | 'history' | 'groups';

export const CompetitorsComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();

  const [tab, setTab] = useState<ActiveTab>('inbox');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Inbox filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [platformFilter, setPlatformFilter] = useState('');
  const [minScore, setMinScore] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'score' | 'published'>('score');

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    if (search.trim()) p.set('search', search.trim());
    if (statusFilter) p.set('status', statusFilter);
    if (platformFilter) p.set('platform', platformFilter);
    if (minScore) p.set('minScore', minScore);
    if (sortBy) p.set('sortBy', sortBy);
    return p.toString();
  }, [search, statusFilter, platformFilter, minScore, sortBy]);

  const { data: adaptersData } = useCompetitorAdapters();
  const { data: sources, mutate: mutateSources } = useCompetitorSources();
  const { data: itemsData, mutate: mutateItems } = useCompetitorItems(queryString);
  const { data: rules, mutate: mutateRules } = useAutomationRules();
  const { data: historyLogs, mutate: mutateHistory } = useCompetitorHistory();
  const { data: groupTargets, mutate: mutateTargets } = useGroupTargets();
  const { data: groupQueue, mutate: mutateQueue } = useGroupDistributionQueue();
  const { data: integrationsData } = useIntegrationsForCompetitors();
  const { data: brands } = useBrandsForCompetitors();

  const integrations = useMemo(
    () => (integrationsData?.integrations || []).filter((i) => !i.disabled),
    [integrationsData],
  );

  // Quick manual import state
  const [showImport, setShowImport] = useState(false);
  const [importMode, setImportMode] = useState<'single' | 'csv'>('single');
  const [importAuthor, setImportAuthor] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [importContent, setImportContent] = useState('');
  const [importPlatform, setImportPlatform] = useState('facebook');
  const [csvText, setCsvText] = useState('');

  // Generate draft target selections
  const [selectedBrandId, setSelectedBrandId] = useState('');
  const [selectedIntegrationId, setSelectedIntegrationId] = useState('');
  const [draftLanguage, setDraftLanguage] = useState('vi');
  const [generateMedia, setGenerateMedia] = useState(false);

  // New source form state
  const [sourceName, setSourceName] = useState('');
  const [sourceAdapter, setSourceAdapter] = useState('FACEBOOK_GQL_COLLECTOR');
  const [sourcePlatform, setSourcePlatform] = useState('facebook');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceExternalId, setSourceExternalId] = useState('');
  const [sourceToken, setSourceToken] = useState('');
  const [collectorMode, setCollectorMode] = useState<'page' | 'group' | 'ad_library'>('page');
  const [collectorCountry, setCollectorCountry] = useState('VN');
  const [collectorSearchQuery, setCollectorSearchQuery] = useState('');
  const [sourceAutoSync, setSourceAutoSync] = useState(false);
  const [sourceIntervalMins, setSourceIntervalMins] = useState('360');
  const [mintedClipperKey, setMintedClipperKey] = useState<string | null>(null);

  // New automation rule form state
  const [ruleName, setRuleName] = useState('');
  const [ruleMinScore, setRuleMinScore] = useState('70');
  const [ruleMaxDrafts, setRuleMaxDrafts] = useState('2');
  const [ruleDailyCap, setRuleDailyCap] = useState('5');
  const [ruleFreshDays, setRuleFreshDays] = useState('14');
  const [ruleLang, setRuleLang] = useState('vi');
  const [ruleGenMedia, setRuleGenMedia] = useState(false);

  // New Facebook group target state
  const [groupName, setGroupName] = useState('');
  const [groupUrl, setGroupUrl] = useState('');
  const [groupCategory, setGroupCategory] = useState('');
  const [groupNotes, setGroupNotes] = useState('');

  const notify = (type: 'ok' | 'err', text: string) => setFeedback({ type, text });

  const handleManualImport = async () => {
    setBusyId('import');
    try {
      const endpoint = importMode === 'single' ? '/competitors/import' : '/competitors/import/bulk';
      const payload =
        importMode === 'single'
          ? {
              platform: importPlatform,
              authorName: importAuthor || undefined,
              url: importUrl || undefined,
              title: importTitle || undefined,
              content: importContent,
            }
          : {
              defaultPlatform: importPlatform,
              csvText,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Import failed');
      notify(
        'ok',
        t(
          'competitor_import_result',
          `Imported ${data.inserted ?? 0} item(s), ${data.duplicates ?? 0} duplicate(s) skipped.`,
        ),
      );
      setImportContent('');
      setImportTitle('');
      setImportUrl('');
      setCsvText('');
      setShowImport(false);
      await mutateItems();
    } catch (err: any) {
      notify('err', err?.message || 'Import failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleAnalyzeItem = async (item: CompetitorContentItemRecord) => {
    setBusyId(`analyze-${item.id}`);
    try {
      const res = await fetch(`/competitors/items/${item.id}/analyze`, {
        method: 'POST',
        body: JSON.stringify({
          brandId: selectedBrandId || undefined,
          language: draftLanguage,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'AI analysis failed');
      notify('ok', `AI scored "${item.title || item.id}": ${data.aiOverallScore}/100`);
      await mutateItems();
    } catch (err: any) {
      notify('err', err?.message || 'AI analysis failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleGenerateDraft = async (item: CompetitorContentItemRecord) => {
    const targetId = selectedIntegrationId || integrations[0]?.id;
    if (!targetId) {
      notify('err', t('competitor_select_channel', 'Connect and select at least one target channel first.'));
      return;
    }
    setBusyId(`gen-${item.id}`);
    try {
      const res = await fetch(`/competitors/items/${item.id}/generate-draft`, {
        method: 'POST',
        body: JSON.stringify({
          integrationIds: [targetId],
          brandId: selectedBrandId || undefined,
          language: draftLanguage,
          generateMedia,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Draft generation failed');
      notify(
        'ok',
        t('competitor_draft_created', `Created native Postmill draft (${data.generatedPostId}). Ready in Approvals & Posts.`),
      );
      await mutateItems();
    } catch (err: any) {
      notify('err', err?.message || 'Draft generation failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateSource = async () => {
    if (!sourceName.trim()) {
      notify('err', 'Source name is required');
      return;
    }
    setBusyId('create-source');
    try {
      const metadata: Record<string, unknown> = {};
      if (sourceAdapter === 'FACEBOOK_GQL_COLLECTOR') {
        metadata.collectorMode = collectorMode;
        if (collectorMode === 'ad_library') {
          metadata.country = collectorCountry.trim().toUpperCase() || 'VN';
          if (collectorSearchQuery.trim()) {
            metadata.searchQuery = collectorSearchQuery.trim();
          }
        }
      } else if (sourceAdapter === 'META_AD_LIBRARY') {
        metadata.country = collectorCountry.trim().toUpperCase() || 'VN';
        if (collectorSearchQuery.trim()) {
          metadata.searchQuery = collectorSearchQuery.trim();
        }
      }

      const res = await fetch('/competitors/sources', {
        method: 'POST',
        body: JSON.stringify({
          name: sourceName,
          adapterType: sourceAdapter,
          platform: sourcePlatform,
          sourceUrl: sourceUrl || undefined,
          externalSourceId: sourceExternalId || undefined,
          accessToken: sourceToken || undefined,
          autoSyncEnabled: sourceAutoSync,
          syncIntervalMinutes: Number(sourceIntervalMins) || 360,
          metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Could not create source');
      setSourceName('');
      setSourceUrl('');
      setSourceExternalId('');
      setSourceToken('');
      setCollectorSearchQuery('');
      setSourceAutoSync(false);
      notify('ok', `Added competitor source "${data.name}"`);
      await mutateSources();
    } catch (err: any) {
      notify('err', err?.message || 'Could not create source');
    } finally {
      setBusyId(null);
    }
  };

  const handleMintClipperKey = async () => {
    setBusyId('clipper-key');
    try {
      const res = await fetch('/competitors/clipper-keys', {
        method: 'POST',
        body: JSON.stringify({
          name: `Chrome Clipper (${new Date().toISOString().slice(0, 10)})`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Could not create clipper key');
      setMintedClipperKey(data.plaintext);
      notify(
        'ok',
        t(
          'competitors_clipper_key_created',
          'Created minimal-privilege Clipper Key (competitors:clip only). Copy it now — it will not be shown again.',
        ),
      );
    } catch (err: any) {
      notify('err', err?.message || 'Failed to mint clipper key');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifySource = async (id: string) => {
    setBusyId(`verify-${id}`);
    try {
      const res = await fetch(`/competitors/sources/${id}/verify`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok || data.ok === false) {
        throw new Error(data?.message || 'Verification failed');
      }
      notify('ok', data.message || 'Source connection verified.');
      await mutateSources();
    } catch (err: any) {
      notify('err', err?.message || 'Verification failed');
      await mutateSources();
    } finally {
      setBusyId(null);
    }
  };

  const handleSetSourceAuthorization = async (
    id: string,
    authorizationStatus: 'AUTHORIZED' | 'SUSPENDED',
  ) => {
    setBusyId(`authz-${id}`);
    try {
      const res = await fetch(`/competitors/sources/${id}/authorization`, {
        method: 'PUT',
        body: JSON.stringify({ authorizationStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Authorization update failed');
      notify(
        'ok',
        authorizationStatus === 'AUTHORIZED'
          ? t('competitors_source_authorized_ok', 'Source authorized for automated collection.')
          : t('competitors_source_suspended_ok', 'Source collection suspended.'),
      );
      await mutateSources();
    } catch (err: any) {
      notify('err', err?.message || 'Authorization update failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncSource = async (id: string) => {
    setBusyId(`sync-${id}`);
    try {
      const res = await fetch(`/competitors/sources/${id}/sync`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Sync failed');
      notify(
        'ok',
        data.warning
          ? `Sync finished with notice: ${data.warning}`
          : `Synced +${data.inserted ?? 0} new item(s) (${data.duplicates ?? 0} duplicates skipped).`,
      );
      await Promise.all([mutateSources(), mutateItems()]);
    } catch (err: any) {
      notify('err', err?.message || 'Sync failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeSourceCreds = async (id: string) => {
    setBusyId(`revoke-${id}`);
    try {
      const res = await fetch(`/competitors/sources/${id}/revoke-credentials`, { method: 'POST' });
      if (!res.ok) throw new Error('Revoke failed');
      notify('ok', 'Stored credentials revoked and cleared.');
      await mutateSources();
    } catch (err: any) {
      notify('err', err?.message || 'Revoke failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateRule = async () => {
    const targetId = selectedIntegrationId || integrations[0]?.id;
    if (!ruleName.trim() || !targetId) {
      notify('err', 'Rule name and a connected target channel are required.');
      return;
    }
    setBusyId('create-rule');
    try {
      const res = await fetch('/competitors/automation-rules', {
        method: 'POST',
        body: JSON.stringify({
          name: ruleName,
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
      notify('ok', `Created automation rule "${data.name}"`);
      await mutateRules();
    } catch (err: any) {
      notify('err', err?.message || 'Rule creation failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunRuleNow = async (id: string) => {
    setBusyId(`run-${id}`);
    try {
      const res = await fetch(`/competitors/automation-rules/${id}/run`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Rule run failed');
      notify('ok', data.summary || 'Automation rule executed.');
      await Promise.all([mutateRules(), mutateItems(), mutateHistory()]);
    } catch (err: any) {
      notify('err', err?.message || 'Rule run failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateGroupTarget = async () => {
    if (!groupName.trim() || !groupUrl.trim()) {
      notify('err', 'Group name and Facebook Group URL are required.');
      return;
    }
    setBusyId('create-group');
    try {
      const res = await fetch('/group-distribution/targets', {
        method: 'POST',
        body: JSON.stringify({
          name: groupName,
          groupUrl,
          category: groupCategory || undefined,
          notes: groupNotes || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Failed to add group');
      setGroupName('');
      setGroupUrl('');
      setGroupCategory('');
      setGroupNotes('');
      notify('ok', `Added Facebook Group "${data.name}"`);
      await mutateTargets();
    } catch (err: any) {
      notify('err', err?.message || 'Failed to add group');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkGroupShared = async (id: string, status: 'SHARED' | 'SKIPPED') => {
    setBusyId(`dist-${id}`);
    try {
      const res = await fetch(`/group-distribution/queue/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Update failed');
      notify('ok', `Marked distribution as ${status}.`);
      await mutateQueue();
    } catch (err: any) {
      notify('err', err?.message || 'Update failed');
    } finally {
      setBusyId(null);
    }
  };

  const tabs = [
    { key: 'inbox', label: t('competitors_tab_discovery', 'Content Discovery') },
    { key: 'sources', label: t('competitors_tab_sources', 'Competitor Sources') },
    { key: 'automation', label: t('competitors_tab_automation', 'Automation Rules') },
    { key: 'history', label: t('competitors_tab_history', 'Execution History') },
    { key: 'groups', label: t('competitors_tab_groups', 'Group Distribution') },
  ];

  return (
    <div className="flex flex-col gap-[20px] p-[20px] text-textColor">
      <PageHeader
        title={t('competitors_title', 'Competitor Intelligence')}
        description={t(
          'competitors_description',
          'Collect authorized competitor posts, score them with AI against your Brand Voice, generate native Postmill drafts, and coordinate Facebook Group distribution.',
        )}
        action={
          <Button onClick={() => setShowImport((v) => !v)}>
            {showImport
              ? t('close', 'Close')
              : t('competitors_import_action', 'Import Competitor Post')}
          </Button>
        }
      />

      {feedback && (
        <div
          className={`rounded-[12px] border px-[16px] py-[12px] text-sm ${
            feedback.type === 'err'
              ? 'border-dangerText/40 bg-dangerText/10 text-dangerText'
              : 'border-positive/40 bg-positive/10 text-positive'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {showImport && (
        <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
          <div className="flex items-center justify-between gap-[12px]">
            <h3 className="text-base font-semibold">
              {t('competitors_manual_import_title', 'Manual & Structured Import')}
            </h3>
            <div className="flex gap-[8px]">
              <Button
                secondary={importMode !== 'single'}
                onClick={() => setImportMode('single')}
              >
                {t('competitors_single_post', 'Single Post')}
              </Button>
              <Button
                secondary={importMode !== 'csv'}
                onClick={() => setImportMode('csv')}
              >
                {t('competitors_bulk_csv', 'Bulk CSV')}
              </Button>
            </div>
          </div>

          {importMode === 'single' ? (
            <div className="grid grid-cols-1 gap-[10px] md:grid-cols-3">
              <select
                value={importPlatform}
                onChange={(e) => setImportPlatform(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-sm text-textColor"
              >
                <option value="facebook">Facebook</option>
                <option value="web">Web / Blog</option>
                <option value="instagram">Instagram</option>
                <option value="youtube">YouTube</option>
                <option value="tiktok">TikTok</option>
              </select>
              <input
                value={importAuthor}
                onChange={(e) => setImportAuthor(e.target.value)}
                placeholder={t('competitors_author_placeholder', 'Competitor Page / Author')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-sm text-textColor"
              />
              <input
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                placeholder={t('competitors_url_placeholder', 'Post URL (optional, deduplicated)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-sm text-textColor"
              />
              <input
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
                placeholder={t('competitors_post_title_placeholder', 'Title or Hook (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-sm text-textColor md:col-span-3"
              />
              <textarea
                value={importContent}
                onChange={(e) => setImportContent(e.target.value)}
                rows={4}
                placeholder={t('competitors_content_placeholder', 'Paste competitor post text here...')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-sm text-textColor md:col-span-3"
              />
            </div>
          ) : (
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={6}
              placeholder="authorName,url,title,content,likes,comments,shares"
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-sm font-mono text-textColor"
            />
          )}

          <div className="flex justify-end">
            <Button loading={busyId === 'import'} onClick={handleManualImport}>
              {t('competitors_save_to_inbox', 'Save & Deduplicate')}
            </Button>
          </div>
        </div>
      )}

      <OverflowTabs
        items={tabs}
        activeKey={tab}
        onSelect={(key) => setTab(key as ActiveTab)}
        variant="underline"
        semantics="tabs"
        ariaLabel={t('more_tabs', 'More tabs')}
      />

      {tab === 'inbox' && (
        <div className="flex flex-col gap-[16px]">
          <div className="grid grid-cols-1 gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] md:grid-cols-5">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('search', 'Search...')}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
            >
              <option value="">{t('all_statuses', 'All statuses')}</option>
              <option value="NEW">NEW</option>
              <option value="ANALYZED">ANALYZED</option>
              <option value="SELECTED">SELECTED</option>
              <option value="GENERATED">GENERATED</option>
              <option value="DISMISSED">DISMISSED</option>
            </select>
            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
            >
              <option value="">{t('all_platforms', 'All platforms')}</option>
              <option value="facebook">Facebook</option>
              <option value="web">Web / RSS</option>
              <option value="instagram">Instagram</option>
              <option value="youtube">YouTube</option>
            </select>
            <input
              type="number"
              min={0}
              max={100}
              value={minScore}
              onChange={(e) => setMinScore(e.target.value)}
              placeholder={t('competitors_min_score', 'Min AI Score (0-100)')}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
            />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
            >
              <option value="score">{t('competitors_sort_score', 'Highest AI Score')}</option>
              <option value="recent">{t('competitors_sort_recent', 'Most Recent')}</option>
              <option value="published">{t('competitors_sort_published', 'Published Date')}</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] md:grid-cols-4">
            <select
              value={selectedBrandId}
              onChange={(e) => setSelectedBrandId(e.target.value)}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
            >
              <option value="">{t('competitors_default_brand', 'Default Brand Voice')}</option>
              {(brands || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              value={selectedIntegrationId}
              onChange={(e) => setSelectedIntegrationId(e.target.value)}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
            >
              <option value="">
                {integrations[0]
                  ? `Default: ${integrations[0].name}`
                  : t('competitors_no_channels', 'No connected channel')}
              </option>
              {integrations.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.providerIdentifier})
                </option>
              ))}
            </select>
            <select
              value={draftLanguage}
              onChange={(e) => setDraftLanguage(e.target.value)}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
            >
              <option value="vi">Tiếng Việt (vi)</option>
              <option value="en">English (en)</option>
            </select>
            <label className="flex items-center gap-[8px] text-sm text-newTableText">
              <input
                type="checkbox"
                checked={generateMedia}
                onChange={(e) => setGenerateMedia(e.target.checked)}
              />
              {t('competitors_generate_ai_image', 'Auto-generate AI image')}
            </label>
          </div>

          {(itemsData?.items || []).length === 0 ? (
            <EmptyState
              title={t('competitors_empty_title', 'No competitor content collected yet')}
              description={t(
                'competitors_empty_desc',
                'Import a Facebook post manually, clip with the Postmill Chrome extension, or sync an authorized source to begin AI scoring and draft creation.',
              )}
            />
          ) : (
            <div className="flex flex-col gap-[12px]">
              {(itemsData?.items || []).map((item) => (
                <div
                  key={item.id}
                  className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-[8px]">
                    <div className="flex flex-wrap items-center gap-[8px]">
                      <StatusPill
                        status={
                          item.status === 'GENERATED'
                            ? 'green'
                            : item.status === 'ANALYZED' || item.status === 'SELECTED'
                              ? 'blue'
                              : item.status === 'DISMISSED'
                                ? 'red'
                                : 'amber'
                        }
                        label={item.status}
                      />
                      <span className="text-xs uppercase text-newTableText">
                        {item.platform} · {item.adapterType}
                      </span>
                      {item.authorName && (
                        <span className="text-sm font-medium">{item.authorName}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-[8px]">
                      {item.aiOverallScore !== null && item.aiOverallScore !== undefined && (
                        <span className="rounded-[8px] bg-btnPrimary/15 px-[10px] py-[4px] text-xs font-semibold text-btnPrimaryAccent">
                          AI Score: {item.aiOverallScore}/100
                        </span>
                      )}
                      <Button
                        secondary
                        loading={busyId === `analyze-${item.id}`}
                        onClick={() => handleAnalyzeItem(item)}
                      >
                        {t('competitors_analyze_ai', 'AI Analyze')}
                      </Button>
                      <Button
                        loading={busyId === `gen-${item.id}`}
                        onClick={() => handleGenerateDraft(item)}
                      >
                        {item.generatedPostId
                          ? t('competitors_draft_generated', 'Draft Created')
                          : t('competitors_generate_draft', 'Generate Draft')}
                      </Button>
                    </div>
                  </div>

                  {item.title && <h4 className="text-sm font-semibold">{item.title}</h4>}
                  <p className="text-sm text-newTableText whitespace-pre-line line-clamp-4">
                    {item.content}
                  </p>

                  {item.aiSummary && (
                    <div className="rounded-[8px] border border-newTableBorder bg-newBgColor p-[12px] text-xs flex flex-col gap-[4px]">
                      <div>
                        <strong>{t('competitors_ai_summary', 'AI Summary')}:</strong> {item.aiSummary}
                      </div>
                      {item.aiContentAngle && (
                        <div>
                          <strong>{t('competitors_content_angle', 'Recommended Angle')}:</strong>{' '}
                          {item.aiContentAngle}
                        </div>
                      )}
                      {item.aiHookIdea && (
                        <div>
                          <strong>{t('competitors_hook_idea', 'Hook Idea')}:</strong> {item.aiHookIdea}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'sources' && (
        <div className="flex flex-col gap-[16px]">
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
            <h3 className="text-base font-semibold">
              {t('competitors_add_source', 'Add Competitor Source')}
            </h3>
            <div className="grid grid-cols-1 gap-[10px] md:grid-cols-3">
              <input
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder={t('competitors_source_name', 'Source Name (e.g. Competitor A Page)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <select
                value={sourceAdapter}
                onChange={(e) => setSourceAdapter(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              >
                {(adaptersData?.adapters || []).map((a) => (
                  <option key={a.adapterType} value={a.adapterType}>
                    {a.label}
                  </option>
                ))}
              </select>
              <select
                value={sourcePlatform}
                onChange={(e) => setSourcePlatform(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              >
                <option value="facebook">Facebook</option>
                <option value="web">Web / Blog / RSS</option>
                <option value="youtube">YouTube</option>
                <option value="instagram">Instagram</option>
              </select>
              <input
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder={t('competitors_source_url', 'Feed / Page / Website URL')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <input
                value={sourceExternalId}
                onChange={(e) => setSourceExternalId(e.target.value)}
                placeholder={t('competitors_external_id', 'Facebook Page ID / Username (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <input
                type="password"
                value={sourceToken}
                onChange={(e) => setSourceToken(e.target.value)}
                placeholder={
                  sourceAdapter === 'FACEBOOK_GQL_COLLECTOR'
                    ? t(
                        'competitors_session_cookies',
                        'Optional Facebook Session Cookies JSON (leave blank for public mode)',
                      )
                    : t('competitors_access_token', 'Meta Graph Token (encrypted at rest, optional)')
                }
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              {sourceAdapter === 'FACEBOOK_GQL_COLLECTOR' && (
                <select
                  value={collectorMode}
                  onChange={(e) =>
                    setCollectorMode(e.target.value as 'page' | 'group' | 'ad_library')
                  }
                  className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
                >
                  <option value="page">
                    {t('competitors_collector_mode_page', 'Mode: Facebook Page / Profile')}
                  </option>
                  <option value="group">
                    {t('competitors_collector_mode_group', 'Mode: Facebook Public Group')}
                  </option>
                  <option value="ad_library">
                    {t('competitors_collector_mode_ad_library', 'Mode: Facebook Ad Library')}
                  </option>
                </select>
              )}
              {((sourceAdapter === 'FACEBOOK_GQL_COLLECTOR' && collectorMode === 'ad_library') ||
                sourceAdapter === 'META_AD_LIBRARY') && (
                <>
                  <input
                    value={collectorSearchQuery}
                    onChange={(e) => setCollectorSearchQuery(e.target.value)}
                    placeholder={t(
                      'competitors_ad_search_query',
                      'Ad Library keyword / brand query (e.g. shopee)',
                    )}
                    className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
                  />
                  <input
                    value={collectorCountry}
                    onChange={(e) => setCollectorCountry(e.target.value)}
                    placeholder={t('competitors_ad_country', 'Country ISO (e.g. VN)')}
                    className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
                  />
                </>
              )}
              <label className="flex items-center gap-[8px] text-sm text-newTableText">
                <input
                  type="checkbox"
                  checked={sourceAutoSync}
                  onChange={(e) => setSourceAutoSync(e.target.checked)}
                />
                {t('competitors_auto_sync', 'Enable scheduled sync')}
              </label>
              <input
                type="number"
                min={15}
                value={sourceIntervalMins}
                onChange={(e) => setSourceIntervalMins(e.target.value)}
                placeholder="Sync interval (mins, e.g. 360)"
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-[8px]">
              <Button
                secondary
                loading={busyId === 'clipper-key'}
                onClick={handleMintClipperKey}
              >
                {t('competitors_mint_clipper_key', 'Generate Scoped Chrome Clipper Key')}
              </Button>
              <Button loading={busyId === 'create-source'} onClick={handleCreateSource}>
                {t('competitors_create_source', 'Create Source')}
              </Button>
            </div>
            {mintedClipperKey && (
              <div className="rounded-[8px] border border-positive/40 bg-positive/10 p-[10px] text-xs font-mono break-all">
                {mintedClipperKey}
              </div>
            )}
          </div>

          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[8px]">
            <h4 className="text-sm font-semibold">
              {t('competitors_adapter_capabilities', 'Connector Capabilities & Authorization Modes')}
            </h4>
            <div className="grid grid-cols-1 gap-[8px] md:grid-cols-2">
              {(adaptersData?.adapters || []).map((a) => (
                <div
                  key={a.adapterType}
                  className="rounded-[8px] border border-newTableBorder bg-newBgColor p-[10px] text-xs flex flex-col gap-[4px]"
                >
                  <div className="font-semibold text-textColor">
                    {a.label} · {a.supportsAutomatedSync ? 'Scheduled Pull' : 'Human / Push'}
                  </div>
                  <div className="text-newTableText">{a.complianceNote}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2">
            {(sources || []).map((src) => (
              <div
                key={src.id}
                className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[8px]"
              >
                <div className="flex items-center justify-between gap-[8px]">
                  <div>
                    <div className="font-semibold">{src.name}</div>
                    <div className="text-xs text-newTableText">
                      {src.adapterType} · {src.platform} · {src._count?.items ?? 0} items
                    </div>
                  </div>
                  <div className="flex items-center gap-[6px]">
                    <StatusPill
                      status={
                        src.authorizationStatus === 'AUTHORIZED'
                          ? 'green'
                          : src.authorizationStatus === 'SUSPENDED'
                            ? 'red'
                            : 'amber'
                      }
                      label={src.authorizationStatus || 'PENDING'}
                    />
                    <StatusPill
                      status={
                        src.authStatus === 'CONNECTED' || src.authStatus === 'NONE'
                          ? 'green'
                          : src.authStatus === 'EXPIRED'
                            ? 'amber'
                            : 'red'
                      }
                      label={src.authStatus}
                    />
                  </div>
                </div>
                {src.lastSyncError && (
                  <p className="text-xs text-dangerText">{src.lastSyncError}</p>
                )}
                <div className="flex flex-wrap gap-[8px] pt-[4px]">
                  <Button
                    secondary
                    loading={busyId === `verify-${src.id}`}
                    onClick={() => handleVerifySource(src.id)}
                  >
                    {t('competitors_verify_source', 'Verify Connection')}
                  </Button>
                  {src.authorizationStatus !== 'AUTHORIZED' ? (
                    <Button
                      loading={busyId === `authz-${src.id}`}
                      onClick={() => handleSetSourceAuthorization(src.id, 'AUTHORIZED')}
                    >
                      {t('competitors_authorize_source', 'Authorize Collection')}
                    </Button>
                  ) : (
                    <>
                      <Button
                        secondary
                        loading={busyId === `sync-${src.id}`}
                        onClick={() => handleSyncSource(src.id)}
                      >
                        {t('competitors_sync_now', 'Sync Now')}
                      </Button>
                      <Button
                        danger
                        loading={busyId === `authz-${src.id}`}
                        onClick={() => handleSetSourceAuthorization(src.id, 'SUSPENDED')}
                      >
                        {t('competitors_suspend_source', 'Suspend')}
                      </Button>
                    </>
                  )}
                  {src.hasCredentials && (
                    <Button
                      danger
                      loading={busyId === `revoke-${src.id}`}
                      onClick={() => handleRevokeSourceCreds(src.id)}
                    >
                      {t('competitors_revoke_token', 'Revoke Token')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'automation' && (
        <div className="flex flex-col gap-[16px]">
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
            <h3 className="text-base font-semibold">
              {t('competitors_create_automation', 'Create Recurring Content Automation Rule')}
            </h3>
            <div className="grid grid-cols-1 gap-[10px] md:grid-cols-4">
              <input
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder={t('competitors_rule_name', 'Rule Name (e.g. Daily FB Competitor Digest)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor md:col-span-2"
              />
              <input
                type="number"
                value={ruleMinScore}
                onChange={(e) => setRuleMinScore(e.target.value)}
                placeholder="Min Score (70)"
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <input
                type="number"
                value={ruleMaxDrafts}
                onChange={(e) => setRuleMaxDrafts(e.target.value)}
                placeholder="Max Drafts/Run (2)"
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <input
                type="number"
                value={ruleDailyCap}
                onChange={(e) => setRuleDailyCap(e.target.value)}
                placeholder="Daily Draft Cap (5)"
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <input
                type="number"
                value={ruleFreshDays}
                onChange={(e) => setRuleFreshDays(e.target.value)}
                placeholder="Max Age Days (14)"
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <select
                value={ruleLang}
                onChange={(e) => setRuleLang(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              >
                <option value="vi">Tiếng Việt (vi)</option>
                <option value="en">English (en)</option>
              </select>
              <label className="flex items-center gap-[8px] text-sm text-newTableText">
                <input
                  type="checkbox"
                  checked={ruleGenMedia}
                  onChange={(e) => setRuleGenMedia(e.target.checked)}
                />
                {t('competitors_generate_ai_image', 'Auto-generate AI image')}
              </label>
            </div>
            <div className="flex justify-end">
              <Button loading={busyId === 'create-rule'} onClick={handleCreateRule}>
                {t('competitors_save_rule', 'Save Automation Rule')}
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-[10px]">
            {(rules || []).map((rule) => (
              <div
                key={rule.id}
                className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-wrap items-center justify-between gap-[12px]"
              >
                <div className="flex flex-col gap-[4px]">
                  <div className="font-semibold">{rule.name}</div>
                  <div className="text-xs text-newTableText">
                    Min Score ≥ {rule.minScoreThreshold} · Max {rule.maxDraftsPerRun} draft(s)/run · Lang: {rule.language}
                  </div>
                  {rule.lastRunSummary && (
                    <div className="text-xs text-newTableText">
                      Last run: {rule.lastRunSummary}
                    </div>
                  )}
                </div>
                <Button
                  loading={busyId === `run-${rule.id}`}
                  onClick={() => handleRunRuleNow(rule.id)}
                >
                  {t('competitors_run_now', 'Run Now')}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="flex flex-col gap-[12px]">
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
                    <span className="text-xs font-semibold uppercase">{log.kind}</span>
                    {log.entityName && (
                      <span className="text-sm font-medium">{log.entityName}</span>
                    )}
                  </div>
                  <span className="text-xs text-newTableText">
                    {new Date(log.startedAt).toLocaleString()}
                  </span>
                </div>
                <div className="text-xs text-newTableText">
                  +{log.itemsInserted} new · {log.itemsUpdated} refreshed · {log.duplicatesSkipped} duplicates · {log.draftsCreated} draft(s)
                </div>
                {log.summary && <div className="text-xs text-textColor">{log.summary}</div>}
                {log.error && <div className="text-xs text-dangerText">{log.error}</div>}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'groups' && (
        <div className="flex flex-col gap-[16px]">
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
            <h3 className="text-base font-semibold">
              {t('group_dist_add_target', 'Add Authorized Facebook Group Target')}
            </h3>
            <p className="text-xs text-newTableText">
              {t(
                'group_dist_compliance_note',
                'Meta deprecated the Facebook Groups API in Graph v19.0. Manage authorized internal/partner Groups here for 1-click compliant caption copy, launch, and sharing audit.',
              )}
            </p>
            <div className="grid grid-cols-1 gap-[10px] md:grid-cols-3">
              <input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={t('group_dist_name', 'Group Name')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <input
                value={groupUrl}
                onChange={(e) => setGroupUrl(e.target.value)}
                placeholder="https://www.facebook.com/groups/..."
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <input
                value={groupCategory}
                onChange={(e) => setGroupCategory(e.target.value)}
                placeholder={t('group_dist_category', 'Category (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor"
              />
              <input
                value={groupNotes}
                onChange={(e) => setGroupNotes(e.target.value)}
                placeholder={t('group_dist_notes', 'Group posting rules / tone notes (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-sm text-textColor md:col-span-3"
              />
            </div>
            <div className="flex justify-end">
              <Button loading={busyId === 'create-group'} onClick={handleCreateGroupTarget}>
                {t('group_dist_add_btn', 'Add Group')}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2">
            {(groupTargets || []).map((g) => (
              <div
                key={g.id}
                className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] flex items-center justify-between gap-[10px]"
              >
                <div>
                  <div className="font-semibold">{g.name}</div>
                  <div className="text-xs text-newTableText">{g.groupUrl}</div>
                </div>
                <a
                  href={g.groupUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-medium text-btnPrimaryAccent underline"
                >
                  {t('open', 'Open')}
                </a>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-[10px]">
            <h3 className="text-base font-semibold">
              {t('group_dist_queue_title', 'Group Sharing Queue')}
            </h3>
            {(groupQueue || []).length === 0 ? (
              <EmptyState
                title={t('group_dist_queue_empty', 'No posts queued for Facebook Groups yet')}
                description={t(
                  'group_dist_queue_empty_desc',
                  'Assign approved or published Page posts to target Groups to generate community captions and track sharing.',
                )}
              />
            ) : (
              (groupQueue || []).map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] flex flex-col gap-[8px]"
                >
                  <div className="flex items-center justify-between gap-[8px]">
                    <div className="font-semibold">{entry.target.name}</div>
                    <StatusPill
                      status={
                        entry.status === 'SHARED'
                          ? 'green'
                          : entry.status === 'SKIPPED'
                            ? 'red'
                            : 'amber'
                      }
                      label={entry.status}
                    />
                  </div>
                  <p className="text-sm text-newTableText whitespace-pre-line">
                    {entry.customCaption || entry.post.content}
                  </p>
                  <div className="flex flex-wrap gap-[8px]">
                    <Button
                      secondary
                      onClick={() => {
                        navigator.clipboard?.writeText(
                          entry.customCaption || entry.post.content,
                        );
                        notify('ok', 'Copied caption to clipboard.');
                      }}
                    >
                      {t('group_dist_copy_caption', 'Copy Caption')}
                    </Button>
                    <a
                      href={entry.target.groupUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center rounded-[8px] border border-newTableBorder px-[12px] py-[6px] text-xs font-medium text-textColor"
                    >
                      {t('group_dist_open_group', 'Open Group')}
                    </a>
                    {entry.status === 'PENDING' && (
                      <>
                        <Button
                          loading={busyId === `dist-${entry.id}`}
                          onClick={() => handleMarkGroupShared(entry.id, 'SHARED')}
                        >
                          {t('group_dist_mark_shared', 'Mark Shared')}
                        </Button>
                        <Button
                          danger
                          loading={busyId === `dist-${entry.id}`}
                          onClick={() => handleMarkGroupShared(entry.id, 'SKIPPED')}
                        >
                          {t('skip', 'Skip')}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
