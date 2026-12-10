'use client';

import { FC, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSWRConfig } from 'swr';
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
  useIntegrationsForCompetitors,
} from '@postmill-ai/frontend/components/competitors/use-competitors';

export const IntegrationCenterComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const { mutate } = useSWRConfig();
  const permissions = usePermissions();
  const aiActive = useAiActive();
  const addChannel = useAddProvider(() => mutate('/integrations/list'), false);

  const {
    data: integrationsData,
    error: integrationsError,
    isLoading: integrationsLoading,
    mutate: mutateIntegrations,
  } = useIntegrationsForCompetitors();
  const {
    data: sources,
    error: sourcesError,
    isLoading: sourcesLoading,
    mutate: mutateSources,
  } = useCompetitorSources();

  const [mintedKey, setMintedKey] = useState<string | null>(null);
  const [clipperError, setClipperError] = useState<string | null>(null);
  const [busyClipper, setBusyClipper] = useState(false);

  const channels = useMemo(
    () => integrationsData?.integrations || [],
    [integrationsData],
  );
  const isAdmin =
    !permissions.isResolved || permissions.isAdmin || permissions.isOwner || permissions.isSuperAdmin;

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
    } catch (err: any) {
      setClipperError(
        err?.message ||
          t('integ_clipper_key_failed', 'Could not generate Chrome Clipper key.'),
      );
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
                className="flex items-center justify-between gap-[10px] rounded-[10px] border border-newTableBorder bg-newBgColor p-[12px]"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-[600] truncate">{ch.name}</div>
                  <div className="text-[11px] uppercase text-newTableText">
                    {ch.providerIdentifier}
                  </div>
                </div>
                <StatusPill
                  status={ch.disabled ? 'red' : 'green'}
                  label={ch.disabled ? 'DISABLED' : 'CONNECTED'}
                />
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
                label={aiActive ? 'CONNECTED' : 'NOT CONFIGURED'}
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
          <div className="flex justify-end">
            <Button secondary loading={busyClipper} onClick={handleMintClipperKey}>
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
                    label={src.authorizationStatus || 'PENDING'}
                  />
                  <StatusPill
                    status={
                      src.authStatus === 'CONNECTED' || src.authStatus === 'NONE'
                        ? 'blue'
                        : 'red'
                    }
                    label={src.authStatus}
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
