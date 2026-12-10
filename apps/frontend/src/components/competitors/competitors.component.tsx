'use client';

import { FC, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { OverflowTabs } from '@postmill-ai/frontend/components/ui/overflow-tabs';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import { DetailDrawer } from '@postmill-ai/frontend/components/ui/drawer';
import {
  CompetitorContentItemRecord,
  useBrandsForCompetitors,
  useCompetitorAdapters,
  useCompetitorHistory,
  useCompetitorItems,
  useCompetitorSources,
  useGroupDistributionQueue,
  useGroupTargets,
  useIntegrationsForCompetitors,
} from './use-competitors';

type ActiveTab = 'inbox' | 'ads' | 'saved' | 'sources' | 'history' | 'groups';

const FRIENDLY_SOURCE_LABELS: Record<string, string> = {
  FACEBOOK_GQL_COLLECTOR: 'Facebook Direct Collector (Page / Nhóm / Ad Library)',
  BROWSER_CLIP: 'Chrome Extension Clipper',
  MANUAL_IMPORT: 'Nhập thủ công / CSV',
  FACEBOOK_GRAPH_API: 'Meta Graph API chính thức',
  META_AD_LIBRARY: 'Meta Ad Library chính thức',
  RSS_FEED: 'RSS / Blog / Bản tin',
  WEBSITE_URL: 'Trang web công khai',
  FACEBOOK_GQL_BRIDGE: 'Cầu nối thu thập mở rộng',
};

function formatMetric(value?: number | null): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString()
    : '—';
}

export const CompetitorsComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const searchParams = useSearchParams();

  const [tab, setTab] = useState<ActiveTab>('inbox');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [selectedItem, setSelectedItem] = useState<CompetitorContentItemRecord | null>(null);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const qTab = searchParams.get('tab') as ActiveTab | null;
    if (qTab && ['inbox', 'ads', 'saved', 'sources', 'history', 'groups'].includes(qTab)) {
      setTab(qTab);
    }
  }, [searchParams]);

  // Discovery filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [platformFilter, setPlatformFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [minScore, setMinScore] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'score' | 'published'>('score');

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    if (search.trim()) p.set('search', search.trim());
    if (tab === 'saved') {
      p.set('status', 'SELECTED');
    } else if (statusFilter) {
      p.set('status', statusFilter);
    }
    if (platformFilter) p.set('platform', platformFilter);
    if (sourceFilter) p.set('sourceId', sourceFilter);
    if (minScore) p.set('minScore', minScore);
    if (dateFrom) p.set('from', dateFrom);
    if (dateTo) p.set('to', dateTo);
    if (sortBy) p.set('sortBy', sortBy);
    return p.toString();
  }, [tab, search, statusFilter, platformFilter, sourceFilter, minScore, dateFrom, dateTo, sortBy]);

  const { data: adaptersData } = useCompetitorAdapters();
  const { data: sources, mutate: mutateSources } = useCompetitorSources();
  const { data: itemsData, mutate: mutateItems } = useCompetitorItems(queryString);
  const { data: historyLogs } = useCompetitorHistory();
  const { data: groupTargets, mutate: mutateTargets } = useGroupTargets();
  const { data: groupQueue, mutate: mutateQueue } = useGroupDistributionQueue();
  const { data: approvedPostsData } = useSWR<{
    items?: Array<{ id: string; content: string; integration?: { name: string } }>;
  }>(tab === 'groups' ? '/posts/approvals?status=approved' : null, async (url: string) => {
    const r = await fetch(url);
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body?.message || `HTTP ${r.status}`);
    return body;
  });
  const [assignPostId, setAssignPostId] = useState('');
  const [assignTargetId, setAssignTargetId] = useState('');
  const { data: integrationsData } = useIntegrationsForCompetitors();
  const { data: brands } = useBrandsForCompetitors();

  const integrations = useMemo(
    () => (integrationsData?.integrations || []).filter((i) => !i.disabled),
    [integrationsData],
  );

  const visibleItems = useMemo(() => {
    const raw = itemsData?.items || [];
    if (tab === 'ads') {
      return raw.filter(
        (item) =>
          item.adapterType === 'META_AD_LIBRARY' ||
          (item.canonicalUrl || '').includes('/ads/library') ||
          (item.source?.adapterType === 'FACEBOOK_GQL_COLLECTOR' &&
            (item.canonicalUrl || '').includes('ads/library')),
      );
    }
    return raw;
  }, [itemsData, tab]);

  // Quick manual import state
  const [showImport, setShowImport] = useState(false);
  const [importMode, setImportMode] = useState<'single' | 'csv'>('single');
  const [importAuthor, setImportAuthor] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [importContent, setImportContent] = useState('');
  const [importPlatform, setImportPlatform] = useState('facebook');
  const [csvText, setCsvText] = useState('');

  // Generate draft defaults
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

  const handleToggleSaveItem = async (item: CompetitorContentItemRecord) => {
    const nextStatus = item.status === 'SELECTED' ? 'ANALYZED' : 'SELECTED';
    setBusyId(`save-${item.id}`);
    try {
      const res = await fetch(`/competitors/items/${item.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error('Could not update status');
      if (selectedItem?.id === item.id) {
        setSelectedItem({ ...selectedItem, status: nextStatus });
      }
      notify(
        'ok',
        nextStatus === 'SELECTED'
          ? t('intel_saved_item_ok', 'Saved to Saved Content.')
          : t('intel_unsaved_item_ok', 'Removed from Saved Content.'),
      );
      await mutateItems();
    } catch (err: any) {
      notify('err', err?.message || 'Update failed');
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
      if (selectedItem?.id === item.id) {
        setSelectedItem(data);
      }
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
        t('competitor_draft_created', `Created native draft (${data.generatedPostId}). Ready in Approval Center.`),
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

  const handleAssignPostToGroup = async () => {
    const postId = assignPostId || approvedPostsData?.items?.[0]?.id;
    const targetId = assignTargetId || groupTargets?.[0]?.id;
    if (!postId || !targetId) {
      notify(
        'err',
        t(
          'group_dist_assign_required',
          'Select an approved post and at least one target Facebook Group first.',
        ),
      );
      return;
    }
    setBusyId('assign-group');
    try {
      const res = await fetch('/group-distribution/assign', {
        method: 'POST',
        body: JSON.stringify({
          postId,
          targetIds: [targetId],
          generateGroupCaption: false,
          language: 'vi',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Failed to assign post to group');
      notify('ok', t('group_dist_assigned_ok', 'Assigned approved post to Facebook Group queue.'));
      await mutateQueue();
    } catch (err: any) {
      notify('err', err?.message || 'Assignment failed');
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
    { key: 'ads', label: t('intel_tab_ads', 'Ad Research') },
    { key: 'saved', label: t('intel_tab_saved', 'Saved Content') },
    { key: 'sources', label: t('competitors_tab_sources', 'Competitor Sources') },
    { key: 'history', label: t('competitors_tab_history', 'Acquisition History') },
    { key: 'groups', label: t('competitors_tab_groups', 'Community Distribution') },
  ];

  const isResearchListTab = tab === 'inbox' || tab === 'ads' || tab === 'saved';

  return (
    <div className="flex flex-col gap-[16px] p-[16px] lg:p-[24px] text-textColor">
      <PageHeader
        title={t('competitors_title', 'Market Intelligence')}
        description={t(
          'competitors_description',
          'Research competitor posts and active ads, score ideas with AI against your Brand Voice, and turn winning angles into native drafts.',
        )}
        action={
          <div className="flex flex-wrap items-center gap-[8px]">
            <Link
              href="/automation"
              className="inline-flex h-[36px] items-center rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[12px] text-[13px] font-[500] text-textColor hover:bg-boxHover"
            >
              {t('nav_automation', 'Automation Center')}
            </Link>
            <Button onClick={() => setShowImport((v) => !v)}>
              {showImport
                ? t('close', 'Close')
                : t('competitors_import_action', 'Import Competitor Post')}
            </Button>
          </div>
        }
      />

      {feedback && (
        <div
          className={`rounded-[12px] border px-[16px] py-[12px] text-[13px] ${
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
            <h3 className="text-[15px] font-[600]">
              {t('competitors_manual_import_title', 'Manual & Structured Import')}
            </h3>
            <div className="flex gap-[8px]">
              <Button secondary={importMode !== 'single'} onClick={() => setImportMode('single')}>
                {t('competitors_single_post', 'Single Post')}
              </Button>
              <Button secondary={importMode !== 'csv'} onClick={() => setImportMode('csv')}>
                {t('competitors_bulk_csv', 'Bulk CSV')}
              </Button>
            </div>
          </div>

          {importMode === 'single' ? (
            <div className="grid grid-cols-1 gap-[10px] md:grid-cols-3">
              <select
                value={importPlatform}
                onChange={(e) => setImportPlatform(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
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
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
              />
              <input
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                placeholder={t('competitors_url_placeholder', 'Post URL (optional, deduplicated)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
              />
              <input
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
                placeholder={t('competitors_post_title_placeholder', 'Title or Hook (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor md:col-span-3"
              />
              <textarea
                value={importContent}
                onChange={(e) => setImportContent(e.target.value)}
                rows={4}
                placeholder={t('competitors_content_placeholder', 'Paste competitor post text here...')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor md:col-span-3"
              />
            </div>
          ) : (
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={6}
              placeholder="authorName,url,title,content,likes,comments,shares"
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] font-mono text-textColor"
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

      {isResearchListTab && (
        <div className="flex flex-col gap-[14px]">
          <div className="grid grid-cols-1 gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] md:grid-cols-4 lg:grid-cols-7">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('search', 'Search...')}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor lg:col-span-2"
            />
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
            >
              <option value="">{t('intel_all_sources', 'All sources')}</option>
              {(sources || []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
            >
              <option value="">{t('all_platforms', 'All platforms')}</option>
              <option value="facebook">Facebook</option>
              <option value="web">Web / RSS</option>
              <option value="instagram">Instagram</option>
              <option value="youtube">YouTube</option>
            </select>
            {tab !== 'saved' && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              >
                <option value="">{t('all_statuses', 'All statuses')}</option>
                <option value="NEW">NEW</option>
                <option value="ANALYZED">ANALYZED</option>
                <option value="SELECTED">SAVED</option>
                <option value="GENERATED">GENERATED</option>
              </select>
            )}
            <input
              type="number"
              min={0}
              max={100}
              value={minScore}
              onChange={(e) => setMinScore(e.target.value)}
              placeholder={t('competitors_min_score', 'Min AI Score')}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
            />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
            >
              <option value="score">{t('competitors_sort_score', 'Highest AI Score')}</option>
              <option value="recent">{t('competitors_sort_recent', 'Most Recent')}</option>
              <option value="published">{t('competitors_sort_published', 'Published Date')}</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[14px] py-[10px]">
            <div className="flex flex-wrap items-center gap-[8px]">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label={t('intel_date_from', 'From date')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[8px] py-[5px] text-[12px] text-textColor"
              />
              <span className="text-[12px] text-newTableText">→</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label={t('intel_date_to', 'To date')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[8px] py-[5px] text-[12px] text-textColor"
              />
              <select
                value={selectedBrandId}
                onChange={(e) => setSelectedBrandId(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[8px] py-[5px] text-[12px] text-textColor"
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
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[8px] py-[5px] text-[12px] text-textColor"
              >
                <option value="">
                  {integrations[0]
                    ? `Channel: ${integrations[0].name}`
                    : t('competitors_no_channels', 'No connected channel')}
                </option>
                {integrations.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.providerIdentifier})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-[6px]">
              <Button secondary={viewMode !== 'cards'} onClick={() => setViewMode('cards')}>
                {t('intel_view_cards', 'Cards')}
              </Button>
              <Button secondary={viewMode !== 'table'} onClick={() => setViewMode('table')}>
                {t('intel_view_table', 'Table')}
              </Button>
            </div>
          </div>

          {visibleItems.length === 0 ? (
            <EmptyState
              title={
                tab === 'ads'
                  ? t('intel_ads_empty_title', 'No competitor ads collected yet')
                  : tab === 'saved'
                    ? t('intel_saved_empty_title', 'No saved competitor items yet')
                    : t('competitors_empty_title', 'No competitor content collected yet')
              }
              description={t(
                'competitors_empty_desc',
                'Import a Facebook post manually, clip with the Chrome Extension, or authorize and sync a competitor source to begin AI scoring.',
              )}
            />
          ) : viewMode === 'table' ? (
            <div className="overflow-x-auto rounded-[12px] border border-newTableBorder bg-newBgColorInner">
              <table className="w-full text-start text-[13px]">
                <thead className="border-b border-newTableBorder bg-newTableHeader text-[11px] uppercase text-newTableText">
                  <tr>
                    <th className="px-[14px] py-[10px] text-start">{t('intel_col_content', 'Content')}</th>
                    <th className="px-[12px] py-[10px] text-start">{t('intel_col_source', 'Source')}</th>
                    <th className="px-[12px] py-[10px] text-start">{t('intel_col_score', 'AI Score')}</th>
                    <th className="px-[12px] py-[10px] text-start">{t('intel_col_engagement', 'Engagement')}</th>
                    <th className="px-[12px] py-[10px] text-end">{t('intel_col_actions', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-newTableBorder">
                  {visibleItems.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedItem(item)}
                      className="cursor-pointer hover:bg-boxHover/60 transition-colors"
                    >
                      <td className="px-[14px] py-[12px] max-w-[420px]">
                        <div className="font-[600] truncate">{item.title || item.content.slice(0, 70)}</div>
                        <div className="text-[12px] text-newTableText truncate">{item.content}</div>
                      </td>
                      <td className="px-[12px] py-[12px] whitespace-nowrap">
                        <div className="font-[500]">{item.authorName || item.source?.name || '—'}</div>
                        <div className="text-[11px] uppercase text-newTableText">{item.platform}</div>
                      </td>
                      <td className="px-[12px] py-[12px] whitespace-nowrap">
                        {item.aiOverallScore !== null && item.aiOverallScore !== undefined ? (
                          <span className="rounded-[6px] bg-ai/15 px-[8px] py-[3px] text-[12px] font-[600] text-aiAccent">
                            {item.aiOverallScore}/100
                          </span>
                        ) : (
                          <span className="text-newTableText">—</span>
                        )}
                      </td>
                      <td className="px-[12px] py-[12px] whitespace-nowrap text-[12px] text-newTableText">
                        👍 {formatMetric(item.metrics?.likes)} · 💬 {formatMetric(item.metrics?.comments)}
                      </td>
                      <td
                        className="px-[12px] py-[12px] text-end whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-[6px]">
                          <Button secondary onClick={() => setSelectedItem(item)}>
                            {t('intel_inspect', 'Details')}
                          </Button>
                          <Link
                            href={`/studio?itemId=${item.id}`}
                            className="inline-flex h-[32px] items-center rounded-[8px] bg-btnPrimary px-[10px] text-[12px] font-[600] text-white hover:bg-btnPrimaryHover"
                          >
                            {t('intel_open_studio', 'AI Studio')}
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2">
              {visibleItems.map((item) => {
                const thumb = Array.isArray(item.mediaUrls) ? item.mediaUrls[0] : null;
                return (
                  <article
                    key={item.id}
                    className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col justify-between gap-[12px] hover:border-btnPrimary/40 transition-colors"
                  >
                    <div className="flex flex-col gap-[10px]">
                      <div className="flex items-start justify-between gap-[8px]">
                        <div className="flex flex-wrap items-center gap-[6px] min-w-0">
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
                            label={item.status === 'SELECTED' ? 'SAVED' : item.status}
                          />
                          <span className="text-[12px] font-[600] truncate">
                            {item.authorName || item.source?.name || item.platform}
                          </span>
                        </div>
                        {item.aiOverallScore !== null && item.aiOverallScore !== undefined && (
                          <span className="shrink-0 rounded-[7px] bg-ai/15 px-[8px] py-[3px] text-[12px] font-[600] text-aiAccent">
                            AI {item.aiOverallScore}/100
                          </span>
                        )}
                      </div>

                      <div className="flex gap-[12px]">
                        <div className="min-w-0 flex-1">
                          {item.title && (
                            <h4 className="text-[14px] font-[600] line-clamp-2 mb-[4px]">
                              {item.title}
                            </h4>
                          )}
                          <p className="text-[13px] text-newTableText whitespace-pre-line line-clamp-3">
                            {item.content}
                          </p>
                        </div>
                        {thumb && (
                          <img
                            src={thumb}
                            alt={item.title || 'Media preview'}
                            className="h-[80px] w-[80px] shrink-0 rounded-[8px] border border-newTableBorder object-cover"
                          />
                        )}
                      </div>

                      {item.aiSummary && (
                        <div className="rounded-[8px] border border-newTableBorder bg-newBgColor p-[10px] text-[12px]">
                          <strong className="text-aiAccent">{t('competitors_ai_summary', 'AI Summary')}:</strong>{' '}
                          <span className="text-textColor">{item.aiSummary}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-[8px] border-t border-newTableBorder pt-[10px]">
                      <div className="flex items-center gap-[10px] text-[12px] text-newTableText">
                        <span>👍 {formatMetric(item.metrics?.likes)}</span>
                        <span>💬 {formatMetric(item.metrics?.comments)}</span>
                        <span>↗ {formatMetric(item.metrics?.shares)}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-[6px]">
                        <Button secondary onClick={() => setSelectedItem(item)}>
                          {t('intel_inspect', 'Details')}
                        </Button>
                        <Button
                          secondary
                          loading={busyId === `analyze-${item.id}`}
                          onClick={() => handleAnalyzeItem(item)}
                        >
                          {t('competitors_analyze_ai', 'AI Analyze')}
                        </Button>
                        <Link
                          href={`/studio?itemId=${item.id}`}
                          className="inline-flex h-[34px] items-center rounded-[8px] bg-btnPrimary px-[12px] text-[12px] font-[600] text-white hover:bg-btnPrimaryHover"
                        >
                          {t('intel_open_studio', 'AI Studio')}
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'sources' && (
        <div className="flex flex-col gap-[16px]">
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
            <h3 className="text-[15px] font-[600]">
              {t('competitors_add_source', 'Add Competitor Source')}
            </h3>
            <div className="grid grid-cols-1 gap-[10px] md:grid-cols-3">
              <input
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder={t('competitors_source_name', 'Source Name (e.g. Competitor A Page)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
              <select
                value={sourceAdapter}
                onChange={(e) => setSourceAdapter(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              >
                {(adaptersData?.adapters || []).map((a) => (
                  <option key={a.adapterType} value={a.adapterType}>
                    {FRIENDLY_SOURCE_LABELS[a.adapterType] || a.label}
                  </option>
                ))}
              </select>
              <select
                value={sourcePlatform}
                onChange={(e) => setSourcePlatform(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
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
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
              <input
                value={sourceExternalId}
                onChange={(e) => setSourceExternalId(e.target.value)}
                placeholder={t('competitors_external_id', 'Facebook Page ID / Username (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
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
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
              {sourceAdapter === 'FACEBOOK_GQL_COLLECTOR' && (
                <select
                  value={collectorMode}
                  onChange={(e) =>
                    setCollectorMode(e.target.value as 'page' | 'group' | 'ad_library')
                  }
                  className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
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
                    className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
                  />
                  <input
                    value={collectorCountry}
                    onChange={(e) => setCollectorCountry(e.target.value)}
                    placeholder={t('competitors_ad_country', 'Country ISO (e.g. VN)')}
                    className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
                  />
                </>
              )}
              <label className="flex items-center gap-[8px] text-[13px] text-newTableText">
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
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-[8px]">
              <div className="flex flex-wrap items-center gap-[8px]">
                <Button secondary loading={busyId === 'clipper-key'} onClick={handleMintClipperKey}>
                  {t('competitors_mint_clipper_key', 'Generate Scoped Chrome Clipper Key')}
                </Button>
                <button
                  type="button"
                  onClick={() => setShowTechDetails((v) => !v)}
                  className="text-[12px] text-newTableText underline hover:text-textColor"
                >
                  {showTechDetails
                    ? t('intel_hide_tech', 'Hide connector details')
                    : t('intel_show_tech', 'Show connector details')}
                </button>
              </div>
              <Button loading={busyId === 'create-source'} onClick={handleCreateSource}>
                {t('competitors_create_source', 'Create Source')}
              </Button>
            </div>
            {mintedClipperKey && (
              <div className="rounded-[8px] border border-positive/40 bg-positive/10 p-[10px] text-[12px] font-mono break-all">
                {mintedClipperKey}
              </div>
            )}
          </div>

          {showTechDetails && (
            <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[8px]">
              <h4 className="text-[13px] font-[600]">
                {t('competitors_adapter_capabilities', 'Connector Capabilities & Authorization Modes')}
              </h4>
              <div className="grid grid-cols-1 gap-[8px] md:grid-cols-2">
                {(adaptersData?.adapters || []).map((a) => (
                  <div
                    key={a.adapterType}
                    className="rounded-[8px] border border-newTableBorder bg-newBgColor p-[10px] text-[12px] flex flex-col gap-[4px]"
                  >
                    <div className="font-[600] text-textColor">
                      {FRIENDLY_SOURCE_LABELS[a.adapterType] || a.label}
                    </div>
                    <div className="text-[11px] font-mono text-newTableText">{a.adapterType}</div>
                    <div className="text-newTableText">{a.complianceNote}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2">
            {(sources || []).map((src) => (
              <div
                key={src.id}
                className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]"
              >
                <div className="flex items-start justify-between gap-[8px]">
                  <div className="min-w-0">
                    <div className="font-[600] truncate">{src.name}</div>
                    <div className="text-[12px] text-newTableText truncate">
                      {FRIENDLY_SOURCE_LABELS[src.adapterType] || src.adapterType} · {src._count?.items ?? 0} items
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-[6px]">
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
                  <p className="text-[12px] text-dangerText">{src.lastSyncError}</p>
                )}
                <div className="flex flex-wrap gap-[8px]">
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

      {tab === 'history' && (
        <div className="flex flex-col gap-[10px]">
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

      {tab === 'groups' && (
        <div className="flex flex-col gap-[16px]">
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
            <h3 className="text-[15px] font-[600]">
              {t('group_dist_add_target', 'Add Authorized Facebook Group Target')}
            </h3>
            <p className="text-[12px] text-newTableText">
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
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
              <input
                value={groupUrl}
                onChange={(e) => setGroupUrl(e.target.value)}
                placeholder="https://www.facebook.com/groups/..."
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
              <input
                value={groupCategory}
                onChange={(e) => setGroupCategory(e.target.value)}
                placeholder={t('group_dist_category', 'Category (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
              <input
                value={groupNotes}
                onChange={(e) => setGroupNotes(e.target.value)}
                placeholder={t('group_dist_notes', 'Group posting rules / tone notes (optional)')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor md:col-span-3"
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
                <div className="min-w-0">
                  <div className="font-[600] truncate">{g.name}</div>
                  <div className="text-[12px] text-newTableText truncate">{g.groupUrl}</div>
                </div>
                <a
                  href={g.groupUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[12px] font-[600] text-btnPrimaryAccent underline shrink-0"
                >
                  {t('open', 'Open')}
                </a>
              </div>
            ))}
          </div>

          <div className="rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
            <h3 className="text-[15px] font-[600]">
              {t('group_dist_assign_title', 'Assign Approved Post to Facebook Group')}
            </h3>
            <p className="text-[12px] text-newTableText">
              {t(
                'group_dist_assign_desc',
                'Only approved posts can enter the community distribution queue. Human-assisted sharing preserves mandatory approval governance.',
              )}
            </p>
            <div className="grid grid-cols-1 gap-[10px] md:grid-cols-3">
              <select
                value={assignPostId}
                onChange={(e) => setAssignPostId(e.target.value)}
                className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
              >
                <option value="">
                  {approvedPostsData?.items?.[0]
                    ? `${approvedPostsData.items[0].content.slice(0, 60)}...`
                    : t('group_dist_no_approved_posts', 'No approved posts available yet')}
                </option>
                {(approvedPostsData?.items || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.integration?.name ? `[${p.integration.name}] ` : ''}
                    {p.content.slice(0, 70)}
                  </option>
                ))}
              </select>
              <select
                value={assignTargetId}
                onChange={(e) => setAssignTargetId(e.target.value)}
                className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
              >
                <option value="">
                  {groupTargets?.[0]
                    ? groupTargets[0].name
                    : t('group_dist_no_targets', 'Add a target group above first')}
                </option>
                {(groupTargets || []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <div className="flex justify-end">
                <Button
                  loading={busyId === 'assign-group'}
                  disabled={!(approvedPostsData?.items?.length) || !(groupTargets?.length)}
                  onClick={handleAssignPostToGroup}
                >
                  {t('group_dist_assign_btn', 'Add to Sharing Queue')}
                </Button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-[10px]">
            <h3 className="text-[15px] font-[600]">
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
                    <div className="font-[600]">{entry.target.name}</div>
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
                  <p className="text-[13px] text-newTableText whitespace-pre-line">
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
                      className="inline-flex items-center rounded-[8px] border border-newTableBorder px-[12px] py-[6px] text-[12px] font-[500] text-textColor hover:bg-boxHover"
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

      {/* Content Detail Slide-Over Drawer (§11) */}
      <DetailDrawer
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title={selectedItem?.title || selectedItem?.authorName || t('intel_detail_title', 'Content Details')}
        subtitle={
          selectedItem
            ? `${selectedItem.authorName || selectedItem.source?.name || selectedItem.platform} · ${selectedItem.publishedAt ? new Date(selectedItem.publishedAt).toLocaleString() : new Date(selectedItem.createdAt).toLocaleString()}`
            : undefined
        }
        headerBadge={
          selectedItem?.aiOverallScore !== null && selectedItem?.aiOverallScore !== undefined ? (
            <span className="rounded-[6px] bg-ai/15 px-[8px] py-[2px] text-[12px] font-[600] text-aiAccent">
              AI {selectedItem.aiOverallScore}/100
            </span>
          ) : null
        }
        footer={
          selectedItem && (
            <div className="flex flex-wrap items-center justify-between gap-[8px]">
              <div className="flex flex-wrap gap-[8px]">
                <Button
                  secondary
                  loading={busyId === `save-${selectedItem.id}`}
                  onClick={() => handleToggleSaveItem(selectedItem)}
                >
                  {selectedItem.status === 'SELECTED'
                    ? t('intel_unsave_btn', 'Saved ✓')
                    : t('intel_save_btn', 'Save Content')}
                </Button>
                <Button
                  secondary
                  loading={busyId === `analyze-${selectedItem.id}`}
                  onClick={() => handleAnalyzeItem(selectedItem)}
                >
                  {t('competitors_analyze_ai', 'AI Analyze')}
                </Button>
              </div>
              <div className="flex flex-wrap gap-[8px]">
                <Button
                  secondary
                  loading={busyId === `gen-${selectedItem.id}`}
                  onClick={() => handleGenerateDraft(selectedItem)}
                >
                  {t('competitors_generate_draft', 'Quick Draft')}
                </Button>
                <Link
                  href={`/studio?itemId=${selectedItem.id}`}
                  className="inline-flex h-[36px] items-center rounded-[8px] bg-btnPrimary px-[14px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover"
                >
                  {t('intel_open_studio', 'Open in AI Studio')}
                </Link>
              </div>
            </div>
          )
        }
      >
        {selectedItem && (
          <div className="flex flex-col gap-[16px]">
            <div className="grid grid-cols-3 gap-[8px]">
              <div className="rounded-[8px] border border-newTableBorder bg-newBgColor p-[10px] text-center">
                <div className="text-[11px] text-newTableText">{t('intel_metric_likes', 'Reactions')}</div>
                <div className="text-[16px] font-[700]">{formatMetric(selectedItem.metrics?.likes)}</div>
              </div>
              <div className="rounded-[8px] border border-newTableBorder bg-newBgColor p-[10px] text-center">
                <div className="text-[11px] text-newTableText">{t('intel_metric_comments', 'Comments')}</div>
                <div className="text-[16px] font-[700]">{formatMetric(selectedItem.metrics?.comments)}</div>
              </div>
              <div className="rounded-[8px] border border-newTableBorder bg-newBgColor p-[10px] text-center">
                <div className="text-[11px] text-newTableText">{t('intel_metric_shares', 'Shares')}</div>
                <div className="text-[16px] font-[700]">{formatMetric(selectedItem.metrics?.shares)}</div>
              </div>
            </div>

            {selectedItem.canonicalUrl && (
              <div className="flex items-center justify-between gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[12px]">
                <span className="truncate text-newTableText">{selectedItem.canonicalUrl}</span>
                <a
                  href={selectedItem.canonicalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 font-[600] text-btnPrimaryAccent underline"
                >
                  {t('open', 'Open')} ↗
                </a>
              </div>
            )}

            <div className="rounded-[10px] border border-newTableBorder bg-newBgColor p-[14px] text-[13px] leading-relaxed whitespace-pre-line">
              {selectedItem.content}
            </div>

            {Array.isArray(selectedItem.mediaUrls) && selectedItem.mediaUrls.length > 0 && (
              <div className="grid grid-cols-2 gap-[8px]">
                {selectedItem.mediaUrls.slice(0, 4).map((url, idx) => (
                  <img
                    key={`${url}-${idx}`}
                    src={url}
                    alt={`Attachment ${idx + 1}`}
                    className="h-[160px] w-full rounded-[8px] border border-newTableBorder object-cover"
                  />
                ))}
              </div>
            )}

            {selectedItem.aiSummary && (
              <div className="flex flex-col gap-[8px] rounded-[10px] border border-ai/30 bg-ai/5 p-[14px] text-[13px]">
                <div className="font-[600] text-aiAccent">
                  {t('intel_ai_breakdown', 'AI Strategic Analysis')}
                </div>
                <div className="grid grid-cols-3 gap-[8px] text-[12px]">
                  <div>Relevance: <strong>{selectedItem.aiRelevanceScore ?? '—'}</strong></div>
                  <div>Brand Fit: <strong>{selectedItem.aiBrandFitScore ?? '—'}</strong></div>
                  <div>Engagement: <strong>{selectedItem.aiEngagementScore ?? '—'}</strong></div>
                </div>
                <div>
                  <strong>{t('competitors_ai_summary', 'AI Summary')}:</strong> {selectedItem.aiSummary}
                </div>
                {selectedItem.aiContentAngle && (
                  <div>
                    <strong>{t('competitors_content_angle', 'Recommended Angle')}:</strong>{' '}
                    {selectedItem.aiContentAngle}
                  </div>
                )}
                {selectedItem.aiHookIdea && (
                  <div>
                    <strong>{t('competitors_hook_idea', 'Hook Idea')}:</strong>{' '}
                    {selectedItem.aiHookIdea}
                  </div>
                )}
                {Array.isArray(selectedItem.aiKeyTakeaways) && selectedItem.aiKeyTakeaways.length > 0 && (
                  <ul className="list-disc ps-[18px] text-[12px] text-newTableText">
                    {selectedItem.aiKeyTakeaways.map((tk, i) => (
                      <li key={i}>{tk}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </DetailDrawer>
    </div>
  );
};
