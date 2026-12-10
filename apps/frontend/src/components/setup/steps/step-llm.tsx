'use client';

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { StepFrame } from '@postmill-ai/frontend/components/setup/step-frame';
import { ProviderSettingsPanel } from '@postmill-ai/frontend/components/settings/shared/kit/provider-settings-panel';
import { aiDescriptor } from '@postmill-ai/frontend/components/settings/shared/kit/descriptors/ai.descriptor';
import { useProviderSurface } from '@postmill-ai/frontend/components/settings/shared/kit/use-provider-surface';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

export function StepLlm({
  onProviderChange,
  onActiveChange,
}: {
  onProviderChange?: () => void;
  onActiveChange?: (active: boolean) => void;
}) {
  const t = useT();

  // Shares the SWR cache ('org-ai-config') with the panel below, so this sees the
  // provider the instant it is saved. The setup gate ("Next") requires an ACTIVE
  // provider, but the backend only auto-activates the org's very first row and swallows
  // any failure (isFirstProvider + best-effort setActive in OrgAiSettingsService.upsert).
  // When that heuristic misses, the provider is saved-but-inactive and Next stays disabled
  // with no obvious remedy. Deterministically activate a configured provider here so that
  // adding one always flips the gate — mirrors the panel's manual "Make Primary" condition.
  const surface = useProviderSurface(aiDescriptor);
  const { data, setPrimary, mutate } = surface;

  const rows = data?.rows ?? [];
  const hasActive = rows.some((r) => r.isConfigured && r.isPrimary);
  const target = useMemo(
    () => rows.find((r) => r.isConfigured && r.enabled && !r.isPrimary),
    [rows]
  );
  const targetId = hasActive ? undefined : target?.identifier;
  const targetVersion = target?.version;

  // One activation attempt per provider — if set-active rejects we don't hot-retry
  // (the panel's manual "Make Primary" remains as a fallback).
  const attemptedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!targetId || attemptedRef.current === targetId) return;
    attemptedRef.current = targetId;
    setPrimary(targetId, targetVersion).then(() => {
      mutate();
      onProviderChange?.();
    });
  }, [targetId, targetVersion, setPrimary, mutate, onProviderChange]);

  // Drive the wizard's "Next"/"Finish" gate from this uncached, authoritative surface
  // rather than the Redis-cached (60s) /dashboard/summary — otherwise the gate reflects
  // a stale `aiProviderActive:false` for up to a minute after the provider goes active.
  useEffect(() => {
    onActiveChange?.(hasActive);
  }, [hasActive, onActiveChange]);

  const handleChange = useCallback(() => {
    mutate();
    onProviderChange?.();
  }, [mutate, onProviderChange]);

  return (
    <StepFrame
      title={t('setup_llm_title', 'Connect AI Assistant')}
      subtitle={t(
        'setup_llm_subtitle_optional',
        'Connect an AI provider to assist with research, content creation, and automation. Your API key is stored encrypted at rest. You can also skip this step and configure it later in Integration Center.'
      )}
    >
      <div className="mb-[14px] rounded-[10px] border border-newTableBorder bg-newBgColor px-[14px] py-[10px] text-[13px] text-newTableText">
        {t(
          'setup_llm_non_ai_notice',
          'You can still use content management, brands, media, calendar, and approvals without connecting AI. AI features stay disabled until you add a provider.'
        )}
      </div>
      <ProviderSettingsPanel
        descriptor={aiDescriptor}
        hideHeader
        onChange={handleChange}
      />
    </StepFrame>
  );
}
