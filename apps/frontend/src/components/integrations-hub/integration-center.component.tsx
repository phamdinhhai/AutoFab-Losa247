'use client';

import { sourceAuthorizationLabel, sourceCredentialLabel } from '@postmill-ai/frontend/components/competitors/research-notices';

import { useApiKeys } from '@postmill-ai/frontend/components/api-keys/api-keys.component';
import { useDecisionModal } from '@postmill-ai/frontend/components/layout/new-modal';
import { useIntegrationList, type ConnectedIntegration } from '@postmill-ai/frontend/components/launches/helpers/use.integration.list';

import { FC, useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useAiActive } from '@postmill-ai/frontend/components/layout/use-ai-active';
import { useAddProvider } from '@postmill-ai/frontend/components/launches/add.provider.component';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import {
  useCompetitorSources,
} from '@postmill-ai/frontend/components/competitors/use-competitors';
import { MetaManualTokenPanel } from './meta-manual-token.panel';
import { OpenRouterOperationsPanel } from './openrouter-operations.panel';

interface DriveConnectionStatus {
  configured: boolean;
  pickerConfigured?: boolean;
  accountEmail: string | null;
  rootId: string | null;
  lastCheckedAt: string | null;
  needsAttention: boolean;
  healthCode?: string | null;
  rootAccess?: 'UNVERIFIED' | 'WRITABLE' | 'READ_ONLY';
  managedUploadReady?: boolean;
  managedFolders?: Record<string, { id: string; name: string }> | null;
  managedFoldersReady?: boolean;
  quota?: { limitBytes: string | null; usageBytes: string | null } | null;
}

export const IntegrationCenterComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const { mutate } = useSWRConfig();
  const permissions = usePermissions();
  const decision = useDecisionModal();
  const { data: keys, error: keysError, mutate: mutateKeys } = useApiKeys();
  const canMintClipper = permissions.hasPermission('posts', 'create');
  const clipperKeys = (keys || []).filter((key) =>
    key.scope === 'competitors:clip' && !key.revokedAt &&
    (!key.expiresAt || Date.parse(key.expiresAt) > Date.now()),
  );
  const aiActive = useAiActive();
  const addChannel = useAddProvider(() => mutate('/integrations/list'), false);

  const {
    data: integrationsData,
    error: integrationsError,
    isLoading: integrationsLoading,
    mutate: mutateIntegrations,
  } = useIntegrationList<ConnectedIntegration[]>();
  const {
    data: sources,
    error: sourcesError,
    isLoading: sourcesLoading,
    mutate: mutateSources,
  } = useCompetitorSources();
  const { data: driveStatus, error: driveStatusError, mutate: mutateDriveStatus } = useSWR<DriveConnectionStatus>(
    '/settings/storage/drive/connection',
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Drive status unavailable');
      return response.json();
    },
    { revalidateOnFocus: false },
  );

  const [mintedKey, setMintedKey] = useState<string | null>(null);
  const [clipperError, setClipperError] = useState<string | null>(null);
  const [busyClipper, setBusyClipper] = useState(false);
  const [driveActionBusy, setDriveActionBusy] = useState<'prepare' | 'folders' | null>(null);
  const [driveFeedback, setDriveFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [channelActionBusy, setChannelActionBusy] = useState<string | null>(null);
  const [channelFeedback, setChannelFeedback] = useState<Record<string, { error: boolean; text: string }>>({});
  const [platformSearch, setPlatformSearch] = useState('');
  const [selectedPlatform, setSelectedPlatform] = useState<'facebook' | 'instagram' | 'drive' | 'ai' | 'clipper'>('facebook');
  const [selectedIntent, setSelectedIntent] = useState<'publish' | 'research' | 'analytics'>('publish');
  const [metaAuthMode, setMetaAuthMode] = useState<'token' | 'oauth'>('token');

  const channels = useMemo(
    () => integrationsData || [],
    [integrationsData],
  );
  const isAdmin =
    permissions.isResolved && permissions.isAdmin;
  const canManageChannels =
    permissions.isResolved && permissions.hasPermission('channels', 'manage');
  const canManageStorage =
    permissions.isResolved && permissions.hasPermission('storage-config', 'manage');
  const canReadAiConfig =
    permissions.isResolved && permissions.hasPermission('ai-config', 'read');
  const canUpdateAiConfig =
    permissions.isResolved && permissions.hasPermission('ai-config', 'update');

  const handleDriveAction = async (action: 'prepare' | 'folders') => {
    setDriveActionBusy(action);
    setDriveFeedback(null);
    try {
      const endpoint = action === 'prepare'
        ? '/settings/storage/drive/root/prepare'
        : '/settings/storage/drive/folders/initialize';
      const res = await fetch(endpoint, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof body?.code === 'string' ? body.code : t('drive_connection_error', 'Could not complete the Google Drive request.'));
      }
      await mutateDriveStatus(body, { revalidate: false });
      setDriveFeedback({
        error: false,
        text: action === 'prepare'
          ? t('drive_folder_checked', 'Folder write and read verified.')
          : t('drive_managed_folders_ready', 'Managed Drive folders initialized and verified.'),
      });
    } catch (err) {
      setDriveFeedback({
        error: true,
        text: err instanceof Error ? err.message : t('drive_connection_error', 'Could not complete the Google Drive request.'),
      });
      await mutateDriveStatus();
    } finally {
      setDriveActionBusy(null);
    }
  };

  const handleChannelVerify = async (channelId: string, mode: 'verify' | 'read-only-sync') => {
    setChannelActionBusy(`${channelId}:${mode}`);
    try {
      const res = await fetch(`/integrations/meta/${encodeURIComponent(channelId)}/${mode}`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.ok === false) {
        throw new Error(
          typeof body?.error === 'string'
            ? body.error
            : typeof body?.message === 'string'
              ? body.message
              : t('meta_verify_failed', 'Verification failed.'),
        );
      }
      await mutateIntegrations();
      const text = mode === 'verify'
        ? t('meta_channel_verified_msg', 'Verified ({{caps}})', {
            caps: [
              body?.capabilities?.canRead ? 'Read' : null,
              body?.capabilities?.canPublish ? 'Publish' : null,
              body?.capabilities?.canAnalyze ? 'Analytics' : null,
            ].filter(Boolean).join(', ') || 'Read',
          })
        : t('meta_readonly_sync_msg', 'Read-only sync OK · {{count}} recent posts · Insights: {{insights}}', {
            count: body?.postCount ?? 0,
            insights: body?.insightsAvailable ? t('available', 'Available') : t('unavailable', 'Unavailable'),
          });
      setChannelFeedback((prev) => ({ ...prev, [channelId]: { error: false, text } }));
    } catch (err) {
      setChannelFeedback((prev) => ({
        ...prev,
        [channelId]: {
          error: true,
          text: err instanceof Error ? err.message : t('meta_verify_failed', 'Verification failed.'),
        },
      }));
    } finally {
      setChannelActionBusy(null);
    }
  };

  const handleMintClipperKey = async () => {
    setBusyClipper(true);
    setClipperError(null);
    try {
      const res = await fetch('/competitors/clipper-keys', {
        method: 'POST',
        body: JSON.stringify({
          name: `Chrome Clipper (${new Date().toISOString().slice(0, 10)})`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.message ||
            t('integ_clipper_key_failed', 'Could not generate Chrome Clipper key.'),
        );
      }
      if (!data.plaintext) {
        throw new Error(
          t('integ_clipper_key_failed', 'Could not generate Chrome Clipper key.'),
        );
      }
      setMintedKey(data.plaintext);
      await mutateKeys();
    } catch (err: any) {
      setClipperError(
        err?.message ||
          t('integ_clipper_key_failed', 'Could not generate Chrome Clipper key.'),
      );
    } finally {
      setBusyClipper(false);
    }
  };

  const revokeClipperKey = async (id: string, name: string) => {
    if (!await decision.open({
      title: t('revoke_api_key', 'Revoke API Key?'),
      description: t('revoke_api_key_description', 'This will permanently revoke "{{name}}". Any integrations using this key will stop working immediately.', { name }),
      approveLabel: t('revoke', 'Revoke'),
      cancelLabel: t('cancel', 'Cancel'),
    })) return;
    setBusyClipper(true);
    setClipperError(null);
    try {
      const response = await fetch(`/user/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || t('failed_to_revoke_api_key', 'Failed to revoke API key'));
      }
      setMintedKey(null);
      await mutateKeys();
    } catch (error) {
      setClipperError(error instanceof Error ? error.message : t('failed_to_revoke_api_key', 'Failed to revoke API key'));
    } finally {
      setBusyClipper(false);
    }
  };

  return (
    <div className="flex flex-col gap-[20px] p-[16px] lg:p-[24px] text-textColor">
      <PageHeader
        title={t('nav_integrations', 'Integration Center')}
        description={t(
          'integrations_hub_desc',
          'Connect social publishing channels, configure organization AI providers, authorize competitor data sources, and manage browser connectors.',
        )}
        action={
          isAdmin ? (
            <Button onClick={addChannel}>
              + {t('new_channel', 'Connect Social Channel')}
            </Button>
          ) : undefined
        }
      />

      {/* Intent-First Platform Setup Guide (M3 / Image 7) */}
      <section className="rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[20px] flex flex-col gap-[16px]">
        <div className="flex flex-col gap-[10px]">
          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <div>
              <h2 className="text-[16px] font-[600] text-textColor">
                {t('integ_platform_guide_title', 'Connect Platforms by Workflow')}
              </h2>
              <p className="text-[13px] text-newTableText">
                {t(
                  'integ_platform_guide_desc',
                  'Choose a platform and intended business capability to launch the right authorized setup.',
                )}
              </p>
            </div>
          </div>
          <input
            value={platformSearch}
            onChange={(e) => setPlatformSearch(e.target.value)}
            placeholder={t('integ_search_platforms', 'Search platforms or services...')}
            className="w-full rounded-full border border-newTableBorder bg-newBgColor px-[16px] py-[10px] text-[13px] text-textColor outline-hidden focus:border-btnPrimary"
          />
        </div>

        <div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              key: 'facebook' as const,
              name: 'Facebook',
              category: t('integ_cat_social', 'Social Platform'),
              connected: channels.some((c) => c.identifier === 'facebook' && !c.disabled),
            },
            {
              key: 'instagram' as const,
              name: 'Instagram',
              category: t('integ_cat_social', 'Social Platform'),
              connected: channels.some((c) => c.identifier.includes('instagram') && !c.disabled),
            },
            {
              key: 'drive' as const,
              name: 'Google Drive',
              category: t('integ_cat_storage', 'Managed asset storage'),
              connected: Boolean(driveStatus?.managedUploadReady),
            },
            {
              key: 'ai' as const,
              name: t('integ_group_ai', 'AI Providers (BYOK)'),
              category: t('integ_cat_ai', 'Artificial Intelligence'),
              connected: Boolean(aiActive),
            },
            {
              key: 'clipper' as const,
              name: 'Chrome Clipper',
              category: t('integ_cat_browser', 'Browser Extension'),
              connected: canMintClipper && clipperKeys.length > 0,
            },
          ]
            .filter((p) =>
              !platformSearch.trim() ||
              `${p.name} ${p.category}`.toLowerCase().includes(platformSearch.trim().toLowerCase()),
            )
            .map((p) => {
              const active = selectedPlatform === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setSelectedPlatform(p.key)}
                  className={`flex flex-col items-start gap-[6px] rounded-[14px] border p-[14px] text-start transition-all cursor-pointer ${
                    active
                      ? 'border-btnPrimary bg-boxFocused/50 shadow-xs'
                      : 'border-newTableBorder bg-newBgColor hover:bg-boxHover/60'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-[8px]">
                    <span className="text-[14px] font-[600] text-textColor">{p.name}</span>
                    <StatusPill
                      status={p.connected ? 'green' : 'amber'}
                      label={p.connected ? t('workspace_status_connected', 'Connected') : t('workspace_status_setup', 'Set up')}
                    />
                  </div>
                  <span className="text-[12px] text-newTableText">{p.category}</span>
                  <span className="text-[12px] font-[600] text-btnPrimaryAccent mt-[2px]">
                    {t('integ_select_to_configure', 'Configure →')}
                  </span>
                </button>
              );
            })}
        </div>

        <div className="rounded-[14px] border border-newTableBorder bg-newBgColor p-[16px] flex flex-col gap-[12px]">
          <div className="text-[14px] font-[600] text-textColor">
            {selectedPlatform === 'facebook' && t('integ_setup_facebook', 'Facebook Connection Setup')}
            {selectedPlatform === 'instagram' && t('integ_setup_instagram', 'Instagram Connection Setup')}
            {selectedPlatform === 'drive' && t('integ_setup_drive', 'Google Drive Storage Setup')}
            {selectedPlatform === 'ai' && t('integ_setup_ai', 'AI Provider Configuration (BYOK)')}
            {selectedPlatform === 'clipper' && t('integ_setup_clipper', 'Chrome Clipper Extension Setup')}
          </div>

          {(selectedPlatform === 'facebook' || selectedPlatform === 'instagram') ? (
            <>
              <div className="grid grid-cols-1 gap-[8px] md:grid-cols-3">
                {[
                  {
                    id: 'publish' as const,
                    title: t('integ_intent_publish', 'Page & Content Management'),
                    desc: t('integ_intent_publish_desc', 'Schedule, approve, publish posts and manage replies.'),
                  },
                  {
                    id: 'research' as const,
                    title: t('integ_intent_research', 'Market Intelligence'),
                    desc: t('integ_intent_research_desc', 'Track authorized competitor sources and active ads.'),
                  },
                  {
                    id: 'analytics' as const,
                    title: t('integ_intent_analytics', 'Performance Analytics'),
                    desc: t('integ_intent_analytics_desc', 'Sync supported post and channel performance metrics.'),
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedIntent(opt.id)}
                    className={`rounded-[12px] border p-[12px] text-start transition-colors cursor-pointer ${
                      selectedIntent === opt.id
                        ? 'border-btnPrimary bg-boxFocused/60'
                        : 'border-newTableBorder bg-newBgColorInner hover:bg-boxHover/50'
                    }`}
                  >
                    <div className="text-[13px] font-[600] text-textColor">{opt.title}</div>
                    <div className="text-[12px] text-newTableText mt-[2px]">{opt.desc}</div>
                  </button>
                ))}
              </div>
              {selectedIntent === 'publish' && canManageChannels && selectedPlatform === 'facebook' && (
                <div className="flex flex-col gap-[12px]">
                  <div className="flex flex-wrap gap-[8px]">
                    <button
                      type="button"
                      onClick={() => setMetaAuthMode('token')}
                      className={`rounded-full border px-[14px] py-[6px] text-[12px] font-[600] transition-colors ${
                        metaAuthMode === 'token'
                          ? 'border-btnPrimary bg-btnPrimary text-white'
                          : 'border-newTableBorder bg-newBgColorInner text-textColor hover:bg-boxHover/60'
                      }`}
                    >
                      {t('meta_method_system_token', 'System User / Page Token (Recommended)')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetaAuthMode('oauth')}
                      className={`rounded-full border px-[14px] py-[6px] text-[12px] font-[600] transition-colors ${
                        metaAuthMode === 'oauth'
                          ? 'border-btnPrimary bg-btnPrimary text-white'
                          : 'border-newTableBorder bg-newBgColorInner text-textColor hover:bg-boxHover/60'
                      }`}
                    >
                      {t('meta_method_oauth', 'Facebook OAuth Login')}
                    </button>
                  </div>

                  {metaAuthMode === 'token' ? (
                    <MetaManualTokenPanel defaultExpanded onConnected={() => mutateIntegrations()} />
                  ) : (
                    <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] flex flex-wrap items-center justify-between gap-[10px]">
                      <div className="max-w-[560px]">
                        <div className="text-[13px] font-[600] text-textColor">
                          {t('meta_oauth_card_title', 'Interactive Facebook OAuth Login')}
                        </div>
                        <p className="text-[12px] text-newTableText mt-[2px]">
                          {t(
                            'meta_oauth_card_desc',
                            'Supports Classic Facebook Login (leave Config ID blank) or Facebook Login for Business (with Config ID configured in Channel Settings).',
                          )}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-[10px]">
                        <Link href="/settings/channels" className="text-[12px] font-[600] underline">
                          {t('integ_configure_facebook_app', 'Configure Facebook App (App ID and Secret)')}
                        </Link>
                        <Button onClick={addChannel}>
                          {t('integ_continue_oauth', 'Continue OAuth Connection')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {selectedIntent === 'publish' && canManageChannels && selectedPlatform === 'instagram' && (
                <div className="flex flex-wrap items-center justify-end gap-[10px]">
                  <Link href="/settings/channels" className="text-[13px] font-[600] underline">
                    {t('integ_configure_facebook_app', 'Configure Facebook App (App ID and Secret)')}
                  </Link>
                  <Button onClick={addChannel}>
                    {t('integ_continue_oauth', 'Continue OAuth Connection')}
                  </Button>
                </div>
              )}
              {selectedIntent === 'research' && (
                <div className="flex flex-wrap items-center justify-end gap-[10px]">
                  <Link
                    href="/competitors?tab=sources"
                    className="inline-flex h-[38px] items-center rounded-full bg-btnPrimary px-[18px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover"
                  >
                    {t('integ_open_sources_setup', 'Open Competitor Sources →')}
                  </Link>
                </div>
              )}
              {selectedIntent === 'analytics' && (
                <div className="flex flex-wrap items-center justify-end gap-[10px]">
                  <Link
                    href="/analytics"
                    className="inline-flex h-[38px] items-center rounded-full bg-btnPrimary px-[18px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover"
                  >
                    {t('integ_open_analytics', 'Open Performance Analytics →')}
                  </Link>
                </div>
              )}
            </>
          ) : selectedPlatform === 'drive' ? (
            <div className="flex flex-col gap-[10px]">
              <div className="flex flex-wrap items-center gap-[8px]">
                <StatusPill
                  status={driveStatus?.managedUploadReady ? 'green' : driveStatus?.needsAttention ? 'red' : 'amber'}
                  label={driveStatus?.managedUploadReady
                    ? t('workspace_status_connected', 'Connected')
                    : driveStatus?.needsAttention
                      ? t('workspace_status_attention', 'Needs attention')
                      : t('workspace_status_setup', 'Set up')}
                />
                {driveStatus?.accountEmail && <span className="text-[12px] text-newTableText">{driveStatus.accountEmail}</span>}
                {driveStatus?.rootAccess && <span className="text-[12px] text-newTableText">{driveStatus.rootAccess}</span>}
                {driveStatus?.managedFoldersReady && (
                  <StatusPill status="green" label={t('drive_managed_folders_badge', 'Managed folders ready')} />
                )}
                {driveStatus?.pickerConfigured && (
                  <StatusPill status="blue" label="Google Picker" />
                )}
              </div>
              {driveStatus?.rootId && driveStatus.lastCheckedAt && (
                <div className="flex flex-wrap items-center gap-[10px] text-[12px] text-newTableText">
                  <a
                    href={`https://drive.google.com/drive/folders/${encodeURIComponent(driveStatus.rootId)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-[600] text-btnPrimaryAccent underline"
                  >
                    {t('drive_open_folder', 'Open workspace folder in Drive')}
                  </a>
                  <span>{t('drive_last_verified', 'Last verified: {{date}}', { date: new Date(driveStatus.lastCheckedAt).toLocaleString() })}</span>
                </div>
              )}
              {driveStatusError && (
                <p role="alert" className="text-[12px] text-dangerText">
                  {t('integ_drive_status_unavailable', 'Drive status is unavailable for this member.')}
                </p>
              )}
              {driveFeedback && (
                <p role={driveFeedback.error ? 'alert' : 'status'} className={`text-[12px] ${driveFeedback.error ? 'text-dangerText' : 'text-positive'}`}>
                  {driveFeedback.text}
                </p>
              )}
              <p className="text-[13px] text-newTableText">
                {driveStatus?.managedUploadReady
                  ? t('integ_drive_ready_desc', 'Managed uploads, Picker imports, and private previews are available after the verified root probe.')
                  : t('integ_drive_setup_desc', 'Connect a private My Drive root and complete the write/read/hash probe before enabling managed uploads.')}
              </p>
              <div className="flex flex-wrap items-center justify-end gap-[10px]">
                <Button secondary onClick={() => void mutateDriveStatus()}>
                  {t('refresh', 'Refresh')}
                </Button>
                {canManageStorage && driveStatus?.accountEmail && (
                  <Button
                    secondary
                    loading={driveActionBusy === 'prepare'}
                    disabled={driveActionBusy !== null}
                    onClick={() => void handleDriveAction('prepare')}
                  >
                    {t('drive_check_folder', 'Check folder access')}
                  </Button>
                )}
                {canManageStorage && driveStatus?.rootAccess === 'WRITABLE' && (
                  <Button
                    secondary
                    loading={driveActionBusy === 'folders'}
                    disabled={driveActionBusy !== null}
                    onClick={() => void handleDriveAction('folders')}
                  >
                    {driveStatus.managedFoldersReady
                      ? t('drive_verify_managed_folders', 'Verify managed folders')
                      : t('drive_init_managed_folders', 'Initialize managed folders')}
                  </Button>
                )}
                <Link
                  href="/settings/storage/providers"
                  className="inline-flex h-[38px] items-center rounded-full bg-btnPrimary px-[18px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover"
                >
                  {t('integ_manage_drive', 'Manage Google Drive →')}
                </Link>
              </div>
            </div>
          ) : selectedPlatform === 'ai' ? (
            <div className="flex flex-col gap-[10px]">
              <p className="text-[13px] text-newTableText">
                {t(
                  'integ_group_ai_desc',
                  'Bring-your-own API key (encrypted at rest) powers competitor scoring, AI Content Studio, Daily Brief, and image generation. No hidden fallback keys.',
                )}
              </p>
              <OpenRouterOperationsPanel
                canReadConfig={canReadAiConfig}
                canUpdateConfig={canUpdateAiConfig}
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-[10px]">
              <p className="text-[13px] text-newTableText">
                {t(
                  'integ_group_browser_desc',
                  'Clip any Facebook post or web article in 1 click using the native Chrome Extension with a minimal-privilege scoped key.',
                )}
              </p>
              <Button disabled={!canMintClipper} loading={busyClipper} onClick={handleMintClipperKey}>
                {t('competitors_mint_clipper_key', 'Generate Scoped Chrome Clipper Key')}
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* 1. Social Platforms */}
      <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
        <div className="flex flex-wrap items-center justify-between gap-[8px]">
          <div>
            <h2 className="text-[15px] font-[600]">
              {t('integ_group_social', 'Social Platforms')}
            </h2>
            <p className="text-[12px] text-newTableText">
              {t(
                'integ_group_social_desc',
                'Connected Facebook Pages and social channels used for scheduling, publishing, and insights.',
              )}
            </p>
          </div>
          {isAdmin && (
            <Button secondary onClick={addChannel}>
              + {t('new_channel', 'Add Channel')}
            </Button>
          )}
        </div>

        {integrationsLoading ? (
          <div className="h-[64px] animate-pulse rounded-[10px] border border-newTableBorder bg-newBgColor" />
        ) : integrationsError ? (
          <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[10px] border border-dangerText/40 bg-dangerText/10 p-[12px] text-[13px] text-dangerText">
            <span>
              {integrationsError.message ||
                t('integ_channels_load_failed', 'Failed to load connected social channels.')}
            </span>
            <Button secondary onClick={() => mutateIntegrations()}>
              {t('retry', 'Retry')}
            </Button>
          </div>
        ) : channels.length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-newTableBorder bg-newBgColor p-[16px] text-[13px] text-newTableText">
            {t(
              'integ_no_social',
              'No social channels connected yet. Connect a Facebook Page to start scheduling and publishing approved drafts.',
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-2 lg:grid-cols-3">
            {channels.map((ch) => (
              <div
                key={ch.id}
                className="flex flex-col gap-[8px] rounded-[10px] border border-newTableBorder bg-newBgColor p-[12px]"
              >
                <div className="flex items-center justify-between gap-[10px]">
                  <div className="min-w-0">
                    <div className="text-[13px] font-[600] truncate">{ch.name}</div>
                    <div className="text-[11px] uppercase text-newTableText">
                      {ch.identifier}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-[4px]">
                    <StatusPill
                      status={ch.disabled || ch.refreshNeeded ? 'red' : ch.inBetweenSteps ? 'amber' : 'green'}
                      label={ch.disabled
                        ? t('workspace_status_disabled', 'Disabled')
                        : ch.refreshNeeded
                          ? t('workspace_status_reconnect', 'Reconnect required')
                          : ch.inBetweenSteps
                            ? t('workspace_status_page_pending', 'Page selection pending')
                            : t('workspace_status_connected', 'Connected')}
                    />
                    {ch.identifier === 'facebook' && !ch.disabled && !ch.inBetweenSteps && !ch.refreshNeeded && (
                      <span className="text-[10px] text-newTableText">{t('meta_page_binding_ready', 'Page binding ready')}</span>
                    )}
                  </div>
                </div>
                {ch.identifier === 'facebook' && canManageChannels && (
                  <div className="flex flex-wrap items-center gap-[6px]">
                    <Button
                      secondary
                      type="button"
                      loading={channelActionBusy === `${ch.id}:verify`}
                      disabled={channelActionBusy !== null}
                      onClick={() => void handleChannelVerify(ch.id, 'verify')}
                    >
                      {t('verify', 'Verify')}
                    </Button>
                    <Button
                      secondary
                      type="button"
                      loading={channelActionBusy === `${ch.id}:read-only-sync`}
                      disabled={channelActionBusy !== null || ch.disabled || ch.inBetweenSteps}
                      onClick={() => void handleChannelVerify(ch.id, 'read-only-sync')}
                    >
                      {t('meta_readonly_sync_btn', 'Read-only Sync')}
                    </Button>
                    {ch.refreshNeeded && (
                      <Button secondary type="button" onClick={addChannel}>
                        {t('reconnect', 'Reconnect')}
                      </Button>
                    )}
                  </div>
                )}
                {channelFeedback[ch.id] && (
                  <p
                    role={channelFeedback[ch.id].error ? 'alert' : 'status'}
                    className={`text-[11px] ${channelFeedback[ch.id].error ? 'text-dangerText' : 'text-positive'}`}
                  >
                    {channelFeedback[ch.id].text}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. AI Providers & 3. Browser / External Connectors */}
      <div className="grid grid-cols-1 gap-[16px] lg:grid-cols-2">
        <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col justify-between gap-[12px]">
          <div className="flex flex-col gap-[6px]">
            <div className="flex items-center justify-between gap-[8px]">
              <h2 className="text-[15px] font-[600]">
                {t('integ_group_ai', 'AI Providers')}
              </h2>
              <StatusPill
                status={aiActive ? 'green' : 'amber'}
                label={aiActive ? t('workspace_status_connected', 'Connected') : t('studio_not_configured', 'Not configured')}
              />
            </div>
            <p className="text-[12px] text-newTableText">
              {t(
                'integ_group_ai_desc',
                'Bring-your-own API key (encrypted at rest) powers competitor scoring, AI Content Studio, Daily Brief, and image generation. No hidden fallback keys.',
              )}
            </p>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-newTableText">
              {t('integ_secrets_hidden', 'API keys are encrypted and hidden by default.')}
            </span>
            <Link
              href="/settings/ai/llm-providers"
              className="inline-flex h-[34px] items-center rounded-[8px] border border-newTableBorder px-[12px] text-[12px] font-[600] text-btnPrimaryAccent hover:bg-boxHover"
            >
              {t('integ_manage_ai', 'Configure AI Providers →')}
            </Link>
          </div>
        </section>

        <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col justify-between gap-[12px]">
          <div className="flex flex-col gap-[6px]">
            <div className="flex items-center justify-between gap-[8px]">
              <h2 className="text-[15px] font-[600]">
                {t('integ_group_browser', 'Browser & External Connectors')}
              </h2>
              <StatusPill status="blue" label="MV3 EXTENSION" />
            </div>
            <p className="text-[12px] text-newTableText">
              {t(
                'integ_group_browser_desc',
                'Clip any Facebook post or web article in 1 click using the native Chrome Extension with a minimal-privilege scoped key.',
              )}
            </p>
          </div>
          {clipperError && (
            <div className="rounded-[8px] border border-dangerText/40 bg-dangerText/10 p-[8px] text-[12px] text-dangerText">
              {clipperError}
            </div>
          )}
          {mintedKey && (
            <div className="rounded-[8px] border border-positive/40 bg-positive/10 p-[8px] text-[11px] font-mono break-all">
              {mintedKey}
            </div>
          )}
          {keysError && (
            <p role="alert" className="text-[12px] text-dangerText">
              {t('integ_clipper_keys_load_failed', 'Could not load your Clipper keys.')}
              <Button secondary onClick={() => mutateKeys()}>{t('retry', 'Retry')}</Button>
            </p>
          )}
          {clipperKeys.map((key) => (
            <div key={key.id} className="flex items-center justify-between gap-[8px]">
              <span>{key.name}</span>
              <Button danger disabled={busyClipper} onClick={() => revokeClipperKey(key.id, key.name)}>
                {t('revoke', 'Revoke')}
              </Button>
            </div>
          ))}
          <div className="flex justify-end">
            <Button secondary disabled={!canMintClipper} loading={busyClipper} onClick={handleMintClipperKey}>
              {t('competitors_mint_clipper_key', 'Generate Scoped Chrome Clipper Key')}
            </Button>
          </div>
        </section>
      </div>

      {/* 4. Competitor Data Sources */}
      <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
        <div className="flex flex-wrap items-center justify-between gap-[8px]">
          <div>
            <h2 className="text-[15px] font-[600]">
              {t('integ_group_sources', 'Competitor Data Sources')}
            </h2>
            <p className="text-[12px] text-newTableText">
              {t(
                'integ_group_sources_desc',
                'Connectivity status and collection authorization are tracked independently. Unauthorized sources remain disabled until approved.',
              )}
            </p>
          </div>
          <Link
            href="/competitors?tab=sources"
            className="inline-flex h-[34px] items-center rounded-[8px] border border-newTableBorder px-[12px] text-[12px] font-[600] text-btnPrimaryAccent hover:bg-boxHover"
          >
            {t('integ_manage_sources', 'Manage Sources →')}
          </Link>
        </div>

        {sourcesLoading ? (
          <div className="h-[64px] animate-pulse rounded-[10px] border border-newTableBorder bg-newBgColor" />
        ) : sourcesError ? (
          <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[10px] border border-dangerText/40 bg-dangerText/10 p-[12px] text-[13px] text-dangerText">
            <span>
              {sourcesError.message ||
                t('integ_sources_load_failed', 'Failed to load competitor data sources.')}
            </span>
            <Button secondary onClick={() => mutateSources()}>
              {t('retry', 'Retry')}
            </Button>
          </div>
        ) : (sources || []).length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-newTableBorder bg-newBgColor p-[16px] text-[13px] text-newTableText">
            {t('integ_no_sources', 'No competitor sources configured yet.')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-2">
            {(sources || []).map((src) => (
              <div
                key={src.id}
                className="flex items-center justify-between gap-[10px] rounded-[10px] border border-newTableBorder bg-newBgColor p-[12px]"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-[600] truncate">{src.name}</div>
                  <div className="text-[11px] text-newTableText truncate">
                    {src.platform} · {src._count?.items ?? 0} items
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
                        ? 'blue'
                        : 'red'
                    }
                    label={sourceCredentialLabel(t, src.authStatus)}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. Media & Storage + 6. Advanced Integrations */}
      <div className="grid grid-cols-1 gap-[16px] lg:grid-cols-2">
        <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex items-center justify-between gap-[12px]">
          <div>
            <h2 className="text-[14px] font-[600]">
              {t('integ_group_media', 'Media & Storage')}
            </h2>
            <p className="text-[12px] text-newTableText">
              {t('integ_group_media_desc', 'Configure object storage, stock media libraries, and Creative Designer studios.')}
            </p>
            <div className="mt-[8px] flex flex-wrap items-center gap-[8px] text-[12px] text-newTableText">
              <StatusPill
                status={driveStatus?.managedUploadReady ? 'green' : driveStatus?.needsAttention ? 'red' : 'amber'}
                label={driveStatus?.managedUploadReady ? t('workspace_status_connected', 'Connected') : t('workspace_status_setup', 'Set up')}
              />
              <span>{driveStatus?.accountEmail || t('drive_not_connected', 'Google Drive is not connected')}</span>
            </div>
          </div>
          <Link
            href="/settings/storage/providers"
            className="shrink-0 text-[12px] font-[600] text-btnPrimaryAccent underline"
          >
            {t('open', 'Open')} →
          </Link>
        </section>

        <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex items-center justify-between gap-[12px]">
          <div>
            <h2 className="text-[14px] font-[600]">
              {t('integ_group_advanced', 'Advanced Integrations')}
            </h2>
            <p className="text-[12px] text-newTableText">
              {t('integ_group_advanced_desc', 'Webhooks, Public REST API keys, MCP endpoints, and team RBAC roles.')}
            </p>
          </div>
          <Link
            href="/settings/developers"
            className="shrink-0 text-[12px] font-[600] text-btnPrimaryAccent underline"
          >
            {t('settings', 'Settings')} →
          </Link>
        </section>
      </div>
    </div>
  );
};
