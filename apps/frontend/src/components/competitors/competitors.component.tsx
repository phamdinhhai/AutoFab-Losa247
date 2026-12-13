'use client';

import { researchErrorMessage, researchSyncNotice, sourceAuthorizationLabel, sourceCredentialLabel } from '@postmill-ai/frontend/components/competitors/research-notices';

import { useIntegrationList, type ConnectedIntegration } from '@postmill-ai/frontend/components/launches/helpers/use.integration.list';

import { FC, useEffect, useMemo, useRef, useState } from 'react';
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
  type CompetitorSourceItem,
  type GroupTargetRecord,
  useBrandsForCompetitors,
  useCompetitorAdapters,
  useCompetitorHistory,
  useCompetitorItem,
  useCompetitorItems,
  useCompetitorSources,
  canAccessCompetitorSource,
  useGroupDistributionQueue,
  useGroupTargets,
} from './use-competitors';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { SourceEditForm } from './source-edit.form';
import { ResearchWeeklyPlanPanel } from './research-weekly-plan.panel';
import { useDecisionModal, useModals } from '@postmill-ai/frontend/components/layout/new-modal';

const RESEARCH_PAGE_SIZE = 30;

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
  const permissions = usePermissions();
  const modal = useModals();
  const decision = useDecisionModal();
  const canCreate = permissions.hasPermission('posts', 'create');
  const canManage = permissions.hasPermission('posts', 'manage');
  const canUpdate = permissions.hasPermission('posts', 'update');
  const canDelete = permissions.hasPermission('posts', 'delete');
  const searchParams = useSearchParams();

  const [tab, setTab] = useState<ActiveTab>('inbox');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [selectedItem, setSelectedItem] = useState<CompetitorContentItemRecord | null>(null);
  const [selectedPlanItems, setSelectedPlanItems] = useState<Record<string, CompetitorContentItemRecord>>({});
  const [showWeeklyPlan, setShowWeeklyPlan] = useState(false);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const selectedPlanList = useMemo(() => Object.values(selectedPlanItems), [selectedPlanItems]);
  const togglePlanItem = (item: CompetitorContentItemRecord) => {
    setSelectedPlanItems((prev) => {
      const next = { ...prev };
      if (next[item.id]) {
        delete next[item.id];
      } else if (Object.keys(next).length < 20) {
        next[item.id] = item;
      }
      return next;
    });
  };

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

  const baseQuery = useMemo(() => {
    const p = new URLSearchParams();
    p.set('limit', String(RESEARCH_PAGE_SIZE));
    if (tab === 'ads') p.set('adsOnly', 'true');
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

  const [page, setPage] = useState({ query: '', offset: 0 });
  const offset = page.query === baseQuery ? page.offset : 0;
  const queryString = `${baseQuery}&offset=${offset}`;

  const { data: adaptersData } = useCompetitorAdapters();
  const { data: sources, error: sourcesError, mutate: mutateSources } = useCompetitorSources();
  const { data: itemsData, error: itemsError, mutate: mutateItems } = useCompetitorItems(queryString);
  const linkedItemId = searchParams.get('itemId');
  const { data: linkedItem, error: linkedItemError, mutate: reloadLinkedItem } = useCompetitorItem(linkedItemId);
  const openedLinkedItem = useRef<string | null>(null);
  const { data: historyLogs, error: historyError, mutate: mutateHistory } = useCompetitorHistory();
  const { data: groupTargets, error: targetsError, mutate: mutateTargets } = useGroupTargets();
  const { data: groupQueue, error: queueError, mutate: mutateQueue } = useGroupDistributionQueue();
  const { data: approvedPostsData } = useSWR<{
    items?: Array<{ id: string; content: string; integration?: { name: string } }>;
  }>(tab === 'groups' ? '/posts/approvals?status=approved' : null, async (url: string) => {
    const r = await fetch(url);
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body?.message || `HTTP ${r.status}`);
    return body;
  });
  const loadError = tab === 'sources' ? sourcesError : tab === 'history' ? historyError :
    tab === 'groups' ? targetsError || queueError : itemsError;
  const retryLoad = () => {
    if (tab === 'sources') return mutateSources();
    if (tab === 'history') return mutateHistory();
    if (tab === 'groups') return Promise.all([mutateTargets(), mutateQueue()]);
    return mutateItems();
  };

  const [assignPostId, setAssignPostId] = useState('');
  const [assignTargetId, setAssignTargetId] = useState('');
  const { data: integrationsData } = useIntegrationList<ConnectedIntegration[]>();
  const { data: brands } = useBrandsForCompetitors();

  const integrations = useMemo(
    () => (integrationsData || []).filter((i) => !i.disabled),
    [integrationsData],
  );

  const visibleItems = itemsData?.items || [];

  useEffect(() => {
    if (!linkedItemId) {
      openedLinkedItem.current = null;
    } else if (linkedItem?.id === linkedItemId && openedLinkedItem.current !== linkedItemId) {
      openedLinkedItem.current = linkedItemId;
      setSelectedItem(linkedItem);
    }
  }, [linkedItem, linkedItemId]);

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

  // Guided 3-step Source-First Wizard state (§24 P0)
  type SourceWizardCategory = 'facebook_page' | 'web_rss' | 'ad_library' | 'manual_clipper';
  const [sourceWizardStep, setSourceWizardStep] = useState<1 | 2 | 3>(1);
  const [sourceWizardCategory, setSourceWizardCategory] =
    useState<SourceWizardCategory>('facebook_page');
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

  const selectWizardCategory = (cat: SourceWizardCategory) => {
    setSourceWizardCategory(cat);
    setSourceToken('');
    if (cat === 'facebook_page') {
      setSourceAdapter('FACEBOOK_GQL_COLLECTOR');
      setSourcePlatform('facebook');
      setCollectorMode('page');
    } else if (cat === 'web_rss') {
      setSourceAdapter('RSS_FEED');
      setSourcePlatform('web');
    } else if (cat === 'ad_library') {
      setSourceAdapter('FACEBOOK_GQL_COLLECTOR');
      setSourcePlatform('facebook');
      setCollectorMode('ad_library');
    } else {
      setSourceAdapter('MANUAL_IMPORT');
      setSourcePlatform('facebook');
      setSourceAutoSync(false);
    }
  };

  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupUrl, setGroupUrl] = useState('');
  const [groupCategory, setGroupCategory] = useState('');
  const [groupNotes, setGroupNotes] = useState('');

  const notify = (type: 'ok' | 'err', text: string) => setFeedback({ type, text });

  const handleManualImport = async () => {
    if (importMode === 'single' && !importContent.trim()) {
      notify('err', t('competitors_content_required', 'Enter content to import.'));
      return;
    }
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
              content: importContent.trim(),
            }
          : {
              defaultPlatform: importPlatform,
              csvText,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(researchErrorMessage(t, data?.message) || t('research_import_failed', 'Import failed'));
      notify(
        'ok',
        t(
          'competitor_import_result',
          'Imported {{inserted}} item(s), {{duplicates}} duplicate(s) skipped.',
          { inserted: data.inserted ?? 0, duplicates: data.duplicates ?? 0 },
        ),
      );
      setImportContent('');
      setImportTitle('');
      setImportUrl('');
      setCsvText('');
      setShowImport(false);
      await mutateItems();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('research_import_failed', 'Import failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleSaveItem = async (item: CompetitorContentItemRecord, dismiss = false) => {
    const nextStatus = dismiss ? 'DISMISSED' : item.status !== 'SELECTED' ? 'SELECTED'
      : item.generatedPostId ? 'GENERATED' : item.aiOverallScore != null ? 'ANALYZED' : 'NEW';
    setBusyId(`save-${item.id}`);
    try {
      const res = await fetch(`/competitors/items/${item.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || t('research_update_status_failed', 'Could not update status'));
      if (selectedItem?.id === item.id) {
        setSelectedItem({ ...selectedItem, status: nextStatus });
      }
      notify(
        'ok',
        dismiss ? t('competitors_item_dismissed', 'Content dismissed.') : nextStatus === 'SELECTED'
          ? t('intel_saved_item_ok', 'Saved to Saved Content.')
          : t('intel_unsaved_item_ok', 'Removed from Saved Content.'),
      );
      await mutateItems();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('workspace_update_failed', 'Update failed'));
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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(researchErrorMessage(t, data?.message) || t('research_analysis_failed', 'AI analysis failed'));
      notify('ok', t('research_score_complete', 'AI scored "{{title}}": {{score}}/100.', {
        title: item.title || item.id,
        score: data.aiOverallScore,
      }));
      if (selectedItem?.id === item.id) {
        setSelectedItem(data);
      }
      await mutateItems();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('research_analysis_failed', 'AI analysis failed'));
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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(researchErrorMessage(t, data?.message) || t('research_draft_failed', 'Draft generation failed'));
      notify(
        'ok',
        t('research_draft_ready', 'Draft created and ready in Approval Center.'),
      );
      await mutateItems();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('research_draft_failed', 'Draft generation failed'));
    } finally {
      setBusyId(null);
    }
  };

  const validateSource = () => {
    if (!sourceName.trim()) {
      notify('err', t('competitors_source_name_required', 'Enter a source name.'));
      return false;
    }
    if ((sourceWizardCategory === 'web_rss' ||
        (sourceWizardCategory === 'facebook_page' && !sourceExternalId.trim())) &&
        !/^https?:\/\/[^\s]+$/i.test(sourceUrl.trim())) {
      notify('err', t('competitors_source_url_required', 'Enter a valid HTTP or HTTPS source URL.'));
      return false;
    }
    if (sourceWizardCategory === 'ad_library' && !collectorSearchQuery.trim()) {
      notify('err', t('competitors_ad_query_required', 'Enter an Ad Library keyword.'));
      return false;
    }
    return true;
  };

  const handleCreateSource = async () => {
    if (!validateSource()) return;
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
        metadata.countries = [collectorCountry.trim().toUpperCase() || 'VN'];
        metadata.searchTerms = collectorSearchQuery.trim();
      }

      const res = await fetch('/competitors/sources', {
        method: 'POST',
        body: JSON.stringify({
          name: sourceName,
          adapterType: sourceAdapter,
          platform: sourcePlatform,
          sourceUrl: sourceUrl.trim() || undefined,
          externalSourceId: sourceExternalId.trim() || undefined,
          accessToken: sourceToken || undefined,
          autoSyncEnabled: sourceAutoSync,
          syncIntervalMinutes: Number(sourceIntervalMins) || 360,
          metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(researchErrorMessage(t, data?.message) || t('research_create_source_failed', 'Could not create source'));
      setSourceName('');
      setSourceUrl('');
      setSourceExternalId('');
      setSourceToken('');
      setCollectorSearchQuery('');
      setSourceAutoSync(false);
      setSourceWizardStep(1);
      notify('ok', t('research_source_added', 'Added competitor source "{{name}}".', { name: data.name }));
      await mutateSources();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('research_create_source_failed', 'Could not create source'));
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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(researchErrorMessage(t, data?.message) || t('integ_clipper_key_failed', 'Could not create clipper key'));
      setMintedClipperKey(data.plaintext);
      notify(
        'ok',
        t(
          'competitors_clipper_key_created',
          'Created minimal-privilege Clipper Key (competitors:clip only). Copy it now — it will not be shown again.',
        ),
      );
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('integ_clipper_key_failed', 'Failed to mint clipper key'));
    } finally {
      setBusyId(null);
    }
  };

  const openEditSource = (source: CompetitorSourceItem) => {
    modal.openModal({
      title: t('competitors_edit_source', 'Edit source'),
      withCloseButton: true,
      children: (close) => (
        <SourceEditForm source={source} onSaved={async () => {
          await mutateSources();
          close();
          notify('ok', t('competitors_source_updated', 'Source updated.'));
        }} />
      ),
    });
  };

  const confirmDeleteSource = async (source: CompetitorSourceItem) => {
    const confirmed = await decision.open({
      title: t('competitors_delete_source', 'Delete source'),
      description: t('competitors_delete_source_confirm', 'Delete the collection source "{{name}}"?', { name: source.name }),
      approveLabel: t('delete', 'Delete'),
      cancelLabel: t('cancel', 'Cancel'),
    });
    if (confirmed) await deleteSource(source.id);
  };

  const deleteSource = async (id: string) => {
    setBusyId(`delete-${id}`);
    try {
      const res = await fetch(`/competitors/sources/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || t('competitors_delete_source_failed', 'Could not delete source.'));
      }
      await Promise.all([mutateSources(), mutateItems()]);
      notify('ok', t('competitors_source_deleted', 'Source deleted.'));
    } catch (error) {
      notify('err', error instanceof Error ? error.message : t('competitors_delete_source_failed', 'Could not delete source.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifySource = async (id: string) => {
    setBusyId(`verify-${id}`);
    try {
      const res = await fetch(`/competitors/sources/${id}/verify`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data?.message || t('research_verify_failed', 'Verification failed'));
      }
      notify('ok', data.connectivityVerified === false
        ? t('research_source_configured', 'Adapter configured. External connectivity has not been verified.')
        : t('research_verified', 'Source connection verified.'));
      await mutateSources();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('research_verify_failed', 'Verification failed'));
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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(researchErrorMessage(t, data?.message) || t('research_authorization_failed', 'Authorization update failed'));
      notify(
        'ok',
        authorizationStatus === 'AUTHORIZED'
          ? t('competitors_source_authorized_ok', 'Source authorized for automated collection.')
          : t('competitors_source_suspended_ok', 'Source collection suspended.'),
      );
      await mutateSources();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('research_authorization_failed', 'Authorization update failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncSource = async (id: string) => {
    setBusyId(`sync-${id}`);
    try {
      const storageKey = 'research:sync-command:' + id;
      const command = sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
      sessionStorage.setItem(storageKey, command);
      const res = await fetch(`/competitors/sources/${id}/sync`, {
        method: 'POST',
        headers: { 'x-idempotency-key': command },
      });
      const data = await res.json().catch(() => ({}));
      const unresolved = data.status === 'running' || data.status === 'unknown';
      if (res.status < 500 && !unresolved) sessionStorage.removeItem(storageKey);
      if (!res.ok) throw new Error(researchErrorMessage(t, data?.message) || t('research_sync_failed', 'Sync failed'));
      notify(data.status === 'unknown' ? 'err' : 'ok', researchSyncNotice(t, data));
      await Promise.all([mutateSources(), mutateItems(), mutateHistory()]);
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('research_sync_failed', 'Sync failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeSourceCreds = async (id: string) => {
    setBusyId(`revoke-${id}`);
    try {
      const res = await fetch(`/competitors/sources/${id}/revoke-credentials`, { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || t('research_revoke_failed', 'Revoke failed'));
      notify('ok', t('research_credentials_revoked', 'Stored credentials revoked and cleared.'));
      await mutateSources();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('research_revoke_failed', 'Revoke failed'));
    } finally {
      setBusyId(null);
    }
  };

  const editGroup = (group: GroupTargetRecord) => {
    setEditingGroup(group.id);
    setGroupName(group.name);
    setGroupUrl(group.groupUrl);
    setGroupCategory(group.category || '');
    setGroupNotes(group.notes || '');
  };

  const resetGroup = () => {
    setEditingGroup(null);
    setGroupName('');
    setGroupUrl('');
    setGroupCategory('');
    setGroupNotes('');
  };

  const deleteGroup = async (group: GroupTargetRecord) => {
    if (!await decision.open({
      title: t('group_dist_delete', 'Delete group target'),
      description: t('group_dist_delete_confirm', 'Delete the target "{{name}}" from community distribution?', { name: group.name }),
      approveLabel: t('delete', 'Delete'),
      cancelLabel: t('cancel', 'Cancel'),
    })) return;
    setBusyId(`delete-group-${group.id}`);
    try {
      const response = await fetch(`/group-distribution/targets/${encodeURIComponent(group.id)}`, { method: 'DELETE' });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || t('group_dist_delete_failed', 'Could not delete group target.'));
      }
      if (editingGroup === group.id) resetGroup();
      await Promise.all([mutateTargets(), mutateQueue()]);
    } catch (error) {
      notify('err', error instanceof Error ? error.message : t('group_dist_delete_failed', 'Could not delete group target.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateGroupTarget = async () => {
    if (!groupName.trim() || !groupUrl.trim()) {
      notify('err', t('group_dist_group_name_url_required', 'Group name and Facebook Group URL are required.'));
      return;
    }
    setBusyId('create-group');
    try {
      const res = await fetch(editingGroup
        ? `/group-distribution/targets/${encodeURIComponent(editingGroup)}`
        : '/group-distribution/targets', {
        method: editingGroup ? 'PUT' : 'POST',
        body: JSON.stringify({
          name: groupName,
          groupUrl,
          category: groupCategory.trim(),
          notes: groupNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(researchErrorMessage(t, data?.message) || t('group_dist_save_failed', 'Failed to add group'));
      resetGroup();
      notify('ok', t('group_dist_saved', 'Saved Facebook Group "{{name}}".', { name: data.name }));
      await mutateTargets();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('group_dist_save_failed', 'Failed to add group'));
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
      if (!res.ok) throw new Error(researchErrorMessage(t, data?.message) || t('group_dist_assign_failed', 'Failed to assign post to group'));
      notify('ok', t('group_dist_assigned_ok', 'Assigned approved post to Facebook Group queue.'));
      await mutateQueue();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('group_dist_assign_failed', 'Assignment failed'));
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
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || t('workspace_update_failed', 'Update failed'));
      }
      notify('ok', t('group_dist_status_updated', 'Distribution status updated.'));
      await mutateQueue();
    } catch (err: any) {
      notify('err', researchErrorMessage(t, err?.message) || t('workspace_update_failed', 'Update failed'));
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
            <Link href="/briefs" className="inline-flex h-[36px] items-center rounded-[8px] border border-newTableBorder px-[12px] text-[13px] text-btnPrimaryAccent">{t('brief_library', 'Content briefs')}</Link>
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

      {loadError && (
        <div role="alert" className="flex items-center gap-[12px] text-dangerText">
          {loadError.message || t('competitors_load_failed', 'Could not load competitor research.')}
          <Button secondary onClick={retryLoad}>{t('retry', 'Retry')}</Button>
        </div>
      )}
      {linkedItemId && linkedItemError && (
        <div role="alert" className="flex items-center gap-[12px] text-dangerText">
          {t('competitors_linked_item_failed', 'Could not open the linked research evidence.')}
          <Button secondary onClick={() => void reloadLinkedItem()}>{t('retry', 'Retry')}</Button>
        </div>
      )}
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
              <option value="tiktok">TikTok</option>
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
                <option value="NEW">{t('competitors_status_new', 'New')}</option>
                <option value="ANALYZED">{t('competitors_status_analyzed', 'Analyzed')}</option>
                <option value="SELECTED">{t('competitors_status_saved', 'Saved')}</option>
                <option value="DISMISSED">{t('competitors_status_dismissed', 'Dismissed')}</option>
                <option value="GENERATED">{t('competitors_status_generated', 'Generated')}</option>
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
                value={selectedIntegrationId || integrations[0]?.id || ''}
                onChange={(e) => setSelectedIntegrationId(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[8px] py-[5px] text-[12px] text-textColor"
              >
                {!integrations.length && <option value="">{t('competitors_no_channels', 'No connected channel')}</option>}
                {integrations.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.identifier})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-[6px]">
              {canCreate && (
                <Button
                  secondary={selectedPlanList.length === 0}
                  onClick={() => setShowWeeklyPlan((v) => !v)}
                >
                  {selectedPlanList.length > 0
                    ? t('research_weekly_plan_cta_count', 'Weekly Plan ({{count}})', {
                        count: selectedPlanList.length,
                      })
                    : t('research_weekly_plan_cta', 'Build Weekly Plan')}
                </Button>
              )}
              {selectedPlanList.length > 0 && (
                <Button secondary onClick={() => setSelectedPlanItems({})}>
                  {t('clear_selection', 'Clear')}
                </Button>
              )}
              <Button secondary={viewMode !== 'cards'} onClick={() => setViewMode('cards')}>
                {t('intel_view_cards', 'Cards')}
              </Button>
              <Button secondary={viewMode !== 'table'} onClick={() => setViewMode('table')}>
                {t('intel_view_table', 'Table')}
              </Button>
            </div>
          </div>

          {showWeeklyPlan && (
            <ResearchWeeklyPlanPanel
              selectedItems={selectedPlanList.length > 0 ? selectedPlanList : visibleItems.slice(0, 5)}
              brands={brands || []}
              defaultBrandId={selectedBrandId}
              onClose={() => setShowWeeklyPlan(false)}
              onCompleted={({ plannedCount }) => {
                setSelectedPlanItems({});
                notify(
                  'ok',
                  plannedCount > 0
                    ? t(
                        'research_weekly_plan_created_both',
                        'Created Content Brief and {{count}} planned Facebook posts with TEXT + IMAGE slots (UTC+7).',
                        { count: plannedCount },
                      )
                    : t(
                        'research_weekly_plan_created_brief_only',
                        'Created grounded Content Brief from selected research items.',
                      ),
                );
              }}
            />
          )}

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
                    <th className="w-[36px] px-[10px] py-[10px]" aria-label={t('select', 'Select')} />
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
                      <td
                        className="px-[10px] py-[12px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(selectedPlanItems[item.id])}
                          onChange={() => togglePlanItem(item)}
                          aria-label={t('research_select_for_plan', 'Select for weekly plan')}
                          className="h-[15px] w-[15px] accent-btnPrimary"
                        />
                      </td>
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
                          <input
                            type="checkbox"
                            checked={Boolean(selectedPlanItems[item.id])}
                            onChange={() => togglePlanItem(item)}
                            aria-label={t('research_select_for_plan', 'Select for weekly plan')}
                            className="h-[15px] w-[15px] shrink-0 accent-btnPrimary"
                          />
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

      {isResearchListTab && (offset > 0 || offset + RESEARCH_PAGE_SIZE < (itemsData?.total ?? 0)) && (
        <nav aria-label={t('competitors_pagination', 'Research pages')} className="flex justify-end gap-[8px]">
          <Button secondary disabled={offset === 0}
            onClick={() => setPage({ query: baseQuery, offset: offset - RESEARCH_PAGE_SIZE })}>
            {t('previous', 'Previous')}
          </Button>
          <Button secondary disabled={offset + RESEARCH_PAGE_SIZE >= (itemsData?.total ?? 0)}
            onClick={() => setPage({ query: baseQuery, offset: offset + RESEARCH_PAGE_SIZE })}>
            {t('next', 'Next')}
          </Button>
        </nav>
      )}

      {tab === 'sources' && (
        <div className="flex flex-col gap-[16px]">
          <div className="rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[20px] flex flex-col gap-[16px]">
            <div className="flex flex-wrap items-center justify-between gap-[8px]">
              <div>
                <h3 className="text-[16px] font-[600] text-textColor">
                  {t('competitors_wizard_title', 'Add Research Source')}
                </h3>
                <p className="text-[12px] text-newTableText mt-[2px]">
                  {t(
                    'competitors_wizard_subtitle',
                    'Choose the business source you want to monitor. Only authorized, supported collection modes are enabled.',
                  )}
                </p>
              </div>
              <span className="rounded-full bg-boxFocused px-[10px] py-[3px] text-[12px] font-[600] text-textItemFocused">
                {t('competitors_wizard_step_label', 'Step')} {sourceWizardStep}/3
              </span>
            </div>

            <div className="grid grid-cols-3 gap-[6px]">
              {[1, 2, 3].map((step) => (
                <div
                  key={step}
                  className={`h-[4px] rounded-full transition-colors ${
                    step <= sourceWizardStep ? 'bg-btnPrimary' : 'bg-newTableBorder'
                  }`}
                />
              ))}
            </div>

            {sourceWizardStep === 1 && (
              <div className="flex flex-col gap-[12px]">
                <div className="text-[13px] font-[600] text-textColor">
                  {t('competitors_wizard_step1_q', 'Where do you want to research content from?')}
                </div>
                <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-2">
                  {[
                    {
                      id: 'facebook_page' as const,
                      title: t('competitors_src_cat_fb', 'Facebook Page / Public Content'),
                      desc: t(
                        'competitors_src_cat_fb_desc',
                        'Collect public posts from authorized competitor Pages via Direct Collector or Meta Graph API.',
                      ),
                    },
                    {
                      id: 'web_rss' as const,
                      title: t('competitors_src_cat_web', 'Website or RSS / Blog'),
                      desc: t(
                        'competitors_src_cat_web_desc',
                        'Subscribe to industry blogs, news feeds, or public web pages.',
                      ),
                    },
                    {
                      id: 'ad_library' as const,
                      title: t('competitors_src_cat_ads', 'Meta Ad Library'),
                      desc: t(
                        'competitors_src_cat_ads_desc',
                        'Monitor active competitor ads by keyword or brand in your target country.',
                      ),
                    },
                    {
                      id: 'manual_clipper' as const,
                      title: t('competitors_src_cat_manual', 'Manual Import / Chrome Clipper'),
                      desc: t(
                        'competitors_src_cat_manual_desc',
                        'Import posts via form, CSV, or 1-click Losa247 Chrome Extension Clipper.',
                      ),
                    },
                  ].map((opt) => {
                    const active = sourceWizardCategory === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => selectWizardCategory(opt.id)}
                        className={`flex items-start justify-between gap-[10px] rounded-[14px] border p-[14px] text-start transition-all cursor-pointer ${
                          active
                            ? 'border-btnPrimary bg-boxFocused/60 shadow-xs'
                            : 'border-newTableBorder bg-newBgColor hover:bg-boxHover/50'
                        }`}
                      >
                        <div className="flex flex-col gap-[3px]">
                          <span className="text-[13px] font-[600] text-textColor">{opt.title}</span>
                          <span className="text-[12px] text-newTableText leading-snug">{opt.desc}</span>
                        </div>
                        <span
                          className={`mt-[2px] h-[16px] w-[16px] shrink-0 rounded-full border-2 flex items-center justify-center ${
                            active ? 'border-btnPrimary bg-btnPrimary' : 'border-newTableBorder'
                          }`}
                        >
                          {active && <span className="h-[5px] w-[5px] rounded-full bg-white" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-[8px] pt-[4px]">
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
                  <Button onClick={() => setSourceWizardStep(2)}>
                    {t('next', 'Next')}
                  </Button>
                </div>
              </div>
            )}

            {sourceWizardStep === 2 && (
              <div className="flex flex-col gap-[12px]">
                <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2">
                  <label className="flex flex-col gap-[4px]">
                    <span className="text-[12px] font-[500] text-newTableText">
                      {t('competitors_source_name_label', 'Source Name')} *
                    </span>
                    <input
                      value={sourceName}
                      onChange={(e) => setSourceName(e.target.value)}
                      placeholder={t('competitors_source_name', 'e.g. Competitor A Fanpage')}
                      className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                    />
                  </label>

                  <label className="flex flex-col gap-[4px]">
                    <span className="text-[12px] font-[500] text-newTableText">
                      {t('competitors_method_label', 'Collection Method')}
                    </span>
                    <select
                      value={sourceAdapter}
                      onChange={(e) => {
                        setSourceAdapter(e.target.value);
                        setSourceToken('');
                        if (sourceWizardCategory === 'facebook_page') setCollectorMode('page');
                      }}
                      className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                    >
                      {sourceWizardCategory === 'facebook_page' && (
                        <>
                          <option value="FACEBOOK_GQL_COLLECTOR">
                            {FRIENDLY_SOURCE_LABELS.FACEBOOK_GQL_COLLECTOR}
                          </option>
                          <option value="FACEBOOK_GRAPH_API">
                            {FRIENDLY_SOURCE_LABELS.FACEBOOK_GRAPH_API}
                          </option>
                        </>
                      )}
                      {sourceWizardCategory === 'web_rss' && (
                        <>
                          <option value="RSS_FEED">{FRIENDLY_SOURCE_LABELS.RSS_FEED}</option>
                          <option value="WEBSITE_URL">{FRIENDLY_SOURCE_LABELS.WEBSITE_URL}</option>
                        </>
                      )}
                      {sourceWizardCategory === 'ad_library' && (
                        <>
                          <option value="FACEBOOK_GQL_COLLECTOR">
                            {t('competitors_collector_mode_ad_library', 'Facebook Ad Library (Direct)')}
                          </option>
                          <option value="META_AD_LIBRARY">
                            {FRIENDLY_SOURCE_LABELS.META_AD_LIBRARY}
                          </option>
                        </>
                      )}
                      {sourceWizardCategory === 'manual_clipper' && (
                        <>
                          <option value="MANUAL_IMPORT">
                            {FRIENDLY_SOURCE_LABELS.MANUAL_IMPORT}
                          </option>
                          <option value="BROWSER_CLIP">
                            {FRIENDLY_SOURCE_LABELS.BROWSER_CLIP}
                          </option>
                        </>
                      )}
                    </select>
                  </label>

                  {sourceWizardCategory === 'facebook_page' && sourceAdapter === 'FACEBOOK_GQL_COLLECTOR' && (
                    <label className="flex flex-col gap-[4px] text-[13px]">
                      {t('competitors_fb_target_type', 'Facebook source type')}
                      <select value={collectorMode}
                        onChange={(event) => setCollectorMode(event.target.value === 'group' ? 'group' : 'page')}
                        className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px]">
                        <option value="page">{t('competitors_fb_page', 'Facebook Page')}</option>
                        <option value="group">{t('competitors_fb_group', 'Public Facebook Group')}</option>
                      </select>
                    </label>
                  )}

                  {(sourceWizardCategory === 'facebook_page' || sourceWizardCategory === 'web_rss') && (
                    <label className="flex flex-col gap-[4px]">
                      <span className="text-[12px] font-[500] text-newTableText">
                        {sourceWizardCategory === 'facebook_page'
                          ? collectorMode === 'group'
                            ? t('competitors_fb_group_url', 'Facebook Group URL')
                            : t('competitors_fb_page_url', 'Facebook Page URL')
                          : t('competitors_source_url', 'Feed / Website URL')}
                      </span>
                      <input
                        value={sourceUrl}
                        onChange={(e) => setSourceUrl(e.target.value)}
                        placeholder={
                          sourceWizardCategory === 'facebook_page'
                            ? collectorMode === 'group' ? 'https://www.facebook.com/groups/groupname' : 'https://www.facebook.com/pagename'
                            : 'https://example.com/feed.xml'
                        }
                        className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                      />
                    </label>
                  )}

                  {sourceWizardCategory === 'facebook_page' && (
                    <label className="flex flex-col gap-[4px]">
                      <span className="text-[12px] font-[500] text-newTableText">
                        {t('competitors_external_id', 'Facebook Page ID / Username (optional)')}
                      </span>
                      <input
                        value={sourceExternalId}
                        onChange={(e) => setSourceExternalId(e.target.value)}
                        placeholder="e.g. brandpage"
                        className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                      />
                    </label>
                  )}

                  {sourceWizardCategory === 'ad_library' && (
                    <>
                      <label className="flex flex-col gap-[4px]">
                        <span className="text-[12px] font-[500] text-newTableText">
                          {t('competitors_ad_search_query', 'Ad Library Keyword / Brand')}
                        </span>
                        <input
                          value={collectorSearchQuery}
                          onChange={(e) => setCollectorSearchQuery(e.target.value)}
                          placeholder="e.g. skincare, shopee..."
                          className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                        />
                      </label>
                      <label className="flex flex-col gap-[4px]">
                        <span className="text-[12px] font-[500] text-newTableText">
                          {t('competitors_ad_country', 'Country Code (ISO)')}
                        </span>
                        <input
                          value={collectorCountry}
                          onChange={(e) => setCollectorCountry(e.target.value)}
                          placeholder="VN"
                          className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                        />
                      </label>
                    </>
                  )}

                  {(sourceAdapter === 'FACEBOOK_GRAPH_API' ||
                    sourceAdapter === 'META_AD_LIBRARY') && (
                    <label className="flex flex-col gap-[4px] md:col-span-2">
                      <span className="text-[12px] font-[500] text-newTableText">
                        {t(
                          'competitors_access_token',
                          'Official Meta Graph Access Token (encrypted at rest, optional)',
                        )}
                      </span>
                      <input
                        type="password"
                        value={sourceToken}
                        onChange={(e) => setSourceToken(e.target.value)}
                        placeholder="EAAB..."
                        className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                      />
                    </label>
                  )}
                </div>

                <div className="flex items-center justify-between gap-[8px] pt-[4px]">
                  <Button secondary onClick={() => setSourceWizardStep(1)}>
                    {t('back', 'Back')}
                  </Button>
                  <Button onClick={() => { if (validateSource()) setSourceWizardStep(3); }}>
                    {t('next', 'Next')}
                  </Button>
                </div>
              </div>
            )}

            {sourceWizardStep === 3 && (
              <div className="flex flex-col gap-[12px]">
                {sourceAdapter !== 'MANUAL_IMPORT' && sourceAdapter !== 'BROWSER_CLIP' ? (
                  <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2 items-end">
                    <label className="flex items-center gap-[8px] text-[13px] text-textColor py-[8px]">
                      <input
                        type="checkbox"
                        checked={sourceAutoSync}
                        onChange={(e) => setSourceAutoSync(e.target.checked)}
                      />
                      {t('competitors_auto_sync', 'Enable scheduled background sync (after authorization)')}
                    </label>
                    <label className="flex flex-col gap-[4px]">
                      <span className="text-[12px] font-[500] text-newTableText">
                        {t('competitors_sync_interval_label', 'Sync Interval (minutes)')}
                      </span>
                      <input
                        type="number"
                        min={15}
                        max={10080}
                        value={sourceIntervalMins}
                        onChange={(e) => setSourceIntervalMins(e.target.value)}
                        className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
                      />
                    </label>
                  </div>
                ) : (
                  <div className="rounded-[12px] border border-newTableBorder bg-newBgColor p-[12px] text-[12px] text-newTableText">
                    {sourceAdapter === 'MANUAL_IMPORT'
                      ? t(
                          'competitors_manual_step3_note',
                          'Manual Import sources collect content whenever you paste posts or upload CSV rows. No background polling is needed.',
                        )
                      : t(
                          'competitors_clipper_step3_note',
                          'Chrome Clipper sources receive posts directly from your team via the Losa247 Chrome Extension using a scoped Clipper Key.',
                        )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-[8px] pt-[4px]">
                  <Button secondary onClick={() => setSourceWizardStep(2)}>
                    {t('back', 'Back')}
                  </Button>
                  <Button loading={busyId === 'create-source'} onClick={handleCreateSource}>
                    {t('competitors_create_source', 'Create Source')}
                  </Button>
                </div>
              </div>
            )}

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
            {(sources || []).map((src) => {
              const isManualOrClip =
                src.adapterType === 'MANUAL_IMPORT' || src.adapterType === 'BROWSER_CLIP';
              return (
                <div
                  key={src.id}
                  className="rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[10px]"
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
                        label={sourceAuthorizationLabel(t, src.authorizationStatus)}
                      />
                      <StatusPill
                        status={
                          src.authStatus === 'CONNECTED' || src.authStatus === 'NONE'
                            ? 'green'
                            : src.authStatus === 'EXPIRED'
                              ? 'amber'
                              : 'red'
                        }
                        label={sourceCredentialLabel(t, src.authStatus)}
                      />
                    </div>
                  </div>
                  {src.lastSyncError && (
                    <p className="text-[12px] text-dangerText">{src.lastSyncError}</p>
                  )}
                  <div className="flex flex-wrap gap-[8px]">
                    {!isManualOrClip && src.authorizationStatus !== 'AUTHORIZED' && (
                      <p className="basis-full text-[12px] text-newTableText">
                        {t('competitors_authorize_before_verify', 'Authorize collection before verifying or syncing.')}
                      </p>
                    )}
                    {canManage && !isManualOrClip && (
                      <Button
                        secondary
                        disabled={!canAccessCompetitorSource(src)}
                        loading={busyId === `verify-${src.id}`}
                        onClick={() => handleVerifySource(src.id)}
                      >
                        {t('competitors_verify_source', 'Verify Connection')}
                      </Button>
                    )}
                    {src.adapterType === 'MANUAL_IMPORT' && (
                      <Button secondary onClick={() => setShowImport(true)}>
                        {t('competitors_import_content', 'Import Content')}
                      </Button>
                    )}
                    {src.adapterType === 'BROWSER_CLIP' && (
                      <Button
                        secondary
                        loading={busyId === 'clipper-key'}
                        onClick={handleMintClipperKey}
                      >
                        {t('competitors_mint_clipper_key', 'Generate Scoped Chrome Clipper Key')}
                      </Button>
                    )}
                    {canManage && src.authorizationStatus !== 'AUTHORIZED' && (
                      <Button
                        loading={busyId === `authz-${src.id}`}
                        onClick={() => handleSetSourceAuthorization(src.id, 'AUTHORIZED')}
                      >
                        {t('competitors_authorize_source', 'Authorize Collection')}
                      </Button>
                    )}
                    {src.authorizationStatus === 'AUTHORIZED' && (
                      <>
                        {canCreate && !isManualOrClip && (
                          <Button
                            secondary
                            disabled={!canAccessCompetitorSource(src)}
                            loading={busyId === `sync-${src.id}`}
                            onClick={() => handleSyncSource(src.id)}
                          >
                            {t('competitors_sync_now', 'Sync Now')}
                          </Button>
                        )}
                        {canManage && (
                          <Button danger loading={busyId === `authz-${src.id}`}
                            onClick={() => handleSetSourceAuthorization(src.id, 'SUSPENDED')}>
                            {t('competitors_suspend_source', 'Suspend')}
                          </Button>
                        )}
                      </>
                    )}
                    {canManage && src.hasCredentials && (
                      <Button
                        danger
                        loading={busyId === `revoke-${src.id}`}
                        onClick={() => handleRevokeSourceCreds(src.id)}
                      >
                        {t('competitors_revoke_token', 'Revoke Token')}
                      </Button>
                    )}
                    {canUpdate && (
                      <Button secondary onClick={() => openEditSource(src)}>
                        {t('competitors_edit_source', 'Edit source')}
                      </Button>
                    )}
                    {canDelete && (
                      <Button danger loading={busyId === `delete-${src.id}`}
                        onClick={() => confirmDeleteSource(src)}>
                        {t('competitors_delete_source', 'Delete source')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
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
                            : log.status === 'error' || log.status === 'unknown'
                              ? 'red'
                              : 'blue'
                      }
                      label={log.status === 'unknown'
                        ? t('research_sync_status_unknown', 'Unknown result')
                        : log.status === 'running'
                          ? t('processing_label', 'In progress')
                          : log.status}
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
                {log.kind === 'SOURCE_SYNC' && (
                  <div className="break-all text-[12px] text-newTableText">
                    {t('research_sync_receipt', 'Run ID')} <code>{log.id}</code>
                  </div>
                )}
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
              <Button disabled={editingGroup ? !canUpdate : !canCreate}
                loading={busyId === 'create-group'} onClick={handleCreateGroupTarget}>
                {editingGroup ? t('save_changes', 'Save changes') : t('group_dist_add_btn', 'Add Group')}
              </Button>
              {editingGroup && <Button secondary onClick={resetGroup}>{t('cancel', 'Cancel')}</Button>}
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
                {canUpdate && <Button secondary onClick={() => editGroup(g)}>{t('edit', 'Edit')}</Button>}
                {canDelete && <Button danger loading={busyId === `delete-group-${g.id}`}
                  onClick={() => deleteGroup(g)}>{t('delete', 'Delete')}</Button>}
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
                value={assignPostId || approvedPostsData?.items?.[0]?.id || ''}
                onChange={(e) => setAssignPostId(e.target.value)}
                className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
              >
                {!approvedPostsData?.items?.length && <option value="">{t('group_dist_no_approved_posts', 'No approved posts available yet')}</option>}
                {(approvedPostsData?.items || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.integration?.name ? `[${p.integration.name}] ` : ''}
                    {p.content.slice(0, 70)}
                  </option>
                ))}
              </select>
              <select
                value={assignTargetId || groupTargets?.[0]?.id || ''}
                onChange={(e) => setAssignTargetId(e.target.value)}
                className="rounded-[10px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[13px] text-textColor"
              >
                {!groupTargets?.length && <option value="">{t('group_dist_no_targets', 'Add a target group above first')}</option>}
                {(groupTargets || []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <div className="flex justify-end">
                <Button
                  loading={busyId === 'assign-group'}
                  disabled={!canUpdate || !approvedPostsData?.items?.length || !groupTargets?.length}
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
                        notify('ok', t('group_dist_caption_copied', 'Copied caption to clipboard.'));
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
                  disabled={!canUpdate}
                  loading={busyId === `save-${selectedItem.id}`}
                  onClick={() => handleToggleSaveItem(selectedItem)}
                >
                  {selectedItem.status === 'SELECTED'
                    ? t('intel_unsave_btn', 'Saved ✓')
                    : t('intel_save_btn', 'Save Content')}
                </Button>
                {canUpdate && selectedItem.status !== 'DISMISSED' && (
                  <Button secondary onClick={() => handleToggleSaveItem(selectedItem, true)}>
                    {t('competitors_dismiss_item', 'Dismiss')}
                  </Button>
                )}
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
                  disabled={Boolean(selectedItem.generatedPostId)}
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
                <Link href={'/briefs?itemId=' + encodeURIComponent(selectedItem.id)} className="inline-flex h-[36px] items-center rounded-[8px] border border-newTableBorder px-[14px] text-[13px] text-btnPrimaryAccent">{t('brief_from_research', 'Create brief from evidence')}</Link>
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
