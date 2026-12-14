'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useVariables } from '@postmill-ai/react/helpers/variable.context';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { isMarketingCoreNavigation } from '@postmill-ai/frontend/components/layout/top.menu';
import { useDashboardSummary } from '@postmill-ai/frontend/components/dashboard/hooks/useDashboardSummary';
import {
  SETTINGS_SECTION_ORDER,
  visibleSettingsNav,
  type SettingsNavItem,
} from '@postmill-ai/frontend/components/settings/settings-nav.config';

/**
 * The /settings landing.
 *
 * Cards come from the same `visibleSettingsNav` the rail uses, so what you can
 * see here and what you can see in the rail are always the same set — including
 * `campaigns`, which deliberately links out of /settings.
 *
 * Titles and descriptions reuse the nav's existing i18n keys verbatim; no new
 * copy is invented for them.
 */

/** How a status line reads: done, worth attention, or simply informational. */
type Tone = 'ready' | 'attention' | 'neutral';

const DOT: Record<Tone, string> = {
  ready: 'bg-(--positive,#32d583)',
  attention: 'bg-amber-500',
  neutral: 'bg-newTableText',
};

const StatusLine: React.FC<{ tone: Tone; label: string }> = ({ tone, label }) => (
  <span className="flex items-center gap-[7px] text-[12px] text-newTableText">
    <span className={clsx('w-[6px] h-[6px] rounded-full shrink-0', DOT[tone])} aria-hidden="true" />
    {label}
  </span>
);

const SettingsCard: React.FC<{
  item: SettingsNavItem;
  status?: { tone: Tone; label: string };
  t: ReturnType<typeof useT>;
}> = ({ item, status, t }) => (
  <Link
    href={item.href}
    className="group flex items-start gap-[14px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[18px] hover:border-btnPrimary/50 hover:bg-boxHover/40 transition-all"
  >
    <span className="mt-px w-[32px] h-[32px] rounded-[10px] bg-boxFocused/60 shrink-0 flex items-center justify-center text-btnPrimaryAccent group-hover:bg-btnPrimary group-hover:text-white transition-colors">
      {item.icon}
    </span>
    <span className="min-w-0 flex flex-col gap-[5px]">
      <span className="text-[14px] font-[600] text-textColor">
        {t(item.labelKey, item.labelDefault)}
      </span>
      <span className="text-[13px] leading-[1.5] text-newTableText">
        {t(item.descKey, item.descDefault)}
      </span>
      {status && <StatusLine tone={status.tone} label={status.label} />}
    </span>
  </Link>
);

export const SettingsIndexComponent: React.FC = () => {
  const t = useT();
  const user = useUser();
  const permissions = usePermissions();
  const marketingCore = isMarketingCoreNavigation(user?.productProfile);
  const { isGeneral, billingEnabled } = useVariables();
  // One request for the whole page, and it's already warm from /dashboard.
  const { data: summary } = useDashboardSummary();
  const [searchQuery, setSearchQuery] = useState('');

  // `showLogout` only narrows the Developers item; on the index there is no
  // onboarding query string, so it matches the layout's default.
  const allItems = useMemo(
    () =>
      visibleSettingsNav(
        { user, permissions, isGeneral, billingEnabled, showLogout: true },
        t
      ),
    [user, permissions, isGeneral, billingEnabled, t]
  );

  const items = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter((item) => {
      const label = t(item.labelKey, item.labelDefault).toLowerCase();
      const desc = t(item.descKey, item.descDefault).toLowerCase();
      return label.includes(q) || desc.includes(q) || item.key.toLowerCase().includes(q);
    });
  }, [allItems, searchQuery, t]);

  // Only sections the summary actually knows about get a status line. Absence of
  // a line honestly means "nothing to report" rather than "not configured".
  const statusFor = (key: string): { tone: Tone; label: string } | undefined => {
    if (!summary) return undefined;
    switch (key) {
      case 'channels':
        return summary.channelsConnected > 0
          ? {
              tone: 'ready',
              label: t('settings_index_channels_connected', '{{count}} connected', {
                count: summary.channelsConnected,
              }),
            }
          : { tone: 'attention', label: t('settings_index_none_connected', 'None connected') };
      case 'ai':
        return summary.aiProviderActive
          ? { tone: 'ready', label: t('settings_index_active', 'Active') }
          : { tone: 'attention', label: t('settings_index_not_set_up', 'Not set up') };
      case 'content':
        return summary.mediaProviderActive
          ? { tone: 'ready', label: t('settings_index_active', 'Active') }
          : { tone: 'attention', label: t('settings_index_not_set_up', 'Not set up') };
      case 'storage':
        // Local storage is a working configuration, not a gap — never flag it.
        return summary.storageProviderActive
          ? { tone: 'ready', label: t('settings_index_cloud_storage', 'Cloud provider active') }
          : { tone: 'neutral', label: t('settings_index_local_storage', 'Local storage') };
      case 'team':
        return summary.teamMembers > 1
          ? {
              tone: 'ready',
              label: t('settings_index_team_members', '{{count}} members', {
                count: summary.teamMembers,
              }),
            }
          : { tone: 'neutral', label: t('settings_index_team_solo', 'Just you') };
      default:
        return undefined;
    }
  };

  // Sectionless items lead, unlabelled — exactly how the rail orders them. The
  // labelled groups follow in SETTINGS_SECTION_ORDER.
  const ungrouped = items.filter((i) => !i.section);
  const groups = SETTINGS_SECTION_ORDER.map((section) => ({
    section,
    items: items.filter((i) => i.section === section),
  })).filter((g) => g.items.length > 0);

  const grid = (list: SettingsNavItem[]) => (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-[10px]">
      {list.map((item) => (
        <SettingsCard key={item.key} item={item} status={statusFor(item.key)} t={t} />
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-[24px] max-w-[1180px]">
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-col gap-[6px]">
          <h1 className="text-[26px] mobile:text-[22px] font-[700] tracking-[-0.02em] text-textColor">
            {t('settings', 'Settings')}
          </h1>
          <p className="text-[13px] text-newTableText">
            {t(
              'settings_index_description',
              'Connect your channels, bring your own AI and storage, and set how your workspace runs.'
            )}
          </p>
        </div>

        <div className="relative max-w-[540px]">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label={t('settings_search_placeholder', 'Search settings...')}
            placeholder={t('settings_search_placeholder', 'Search settings...')}
            className="w-full h-[42px] rounded-full border border-newTableBorder bg-newBgColorInner px-[18px] text-[13px] text-textColor placeholder:text-newTableText outline-hidden focus:border-btnPrimary transition-colors"
          />
        </div>
      </div>

      {marketingCore && !searchQuery.trim() && (
        <section className="flex flex-col gap-[12px]">
          <h2 className="text-[11px] font-[600] uppercase tracking-[0.14em] text-newTableText">
            {t('system_pillars_heading', 'System Operations & Integrations')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-[10px]">
            <Link
              href="/integrations-hub"
              className="group flex flex-col gap-[6px] rounded-[16px] border border-btnPrimary/30 bg-boxFocused/30 p-[18px] hover:border-btnPrimary/60 transition-all"
            >
              <span className="text-[14px] font-[600] text-textColor">
                {t('nav_integrations', 'Integration Center')} →
              </span>
              <span className="text-[12px] leading-[1.5] text-newTableText">
                {t(
                  'system_pillar_integrations_desc',
                  'Canonical home for Facebook Pages, Google Drive & Picker, OpenRouter AI models, and Chrome Clipper keys.',
                )}
              </span>
            </Link>
            {(!permissions.isResolved || permissions.hasPermission('autopost', 'read')) && (
              <Link
                href="/automation"
                className="group flex flex-col gap-[6px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[18px] hover:border-btnPrimary/50 hover:bg-boxHover/40 transition-all"
              >
                <span className="text-[14px] font-[600] text-textColor">
                  {t('nav_automation', 'Automation Center')} →
                </span>
                <span className="text-[12px] leading-[1.5] text-newTableText">
                  {t(
                    'system_pillar_automation_desc',
                    'Manage recurring competitor source sync schedules and automated draft rules in one canonical place.',
                  )}
                </span>
              </Link>
            )}
            <div className="flex flex-col gap-[8px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[18px]">
              <span className="text-[14px] font-[600] text-textColor">
                {t('system_pillar_operations', 'Operations, Usage & Audit')}
              </span>
              <span className="text-[12px] leading-[1.5] text-newTableText">
                {t(
                  'system_pillar_operations_desc',
                  'Inspect storage custody, AI execution receipts, organization backups, and audit logs.',
                )}
              </span>
              <div className="flex flex-wrap gap-[8px] pt-[2px] text-[12px] font-[600]">
                {permissions.hasPermission('ai-config', 'read') && (
                  <Link href="/library?view=ai" className="text-btnPrimaryAccent hover:underline">
                    {t('system_ops_ai_receipts', 'AI Receipts')}
                  </Link>
                )}
                {permissions.hasPermission('storage-config', 'manage') && (
                  <>
                    <Link href="/settings/storage/usage" className="text-btnPrimaryAccent hover:underline">
                      {t('system_ops_storage_usage', 'Storage Usage')}
                    </Link>
                    <Link href="/settings/storage/audit" className="text-btnPrimaryAccent hover:underline">
                      {t('system_ops_audit_log', 'Audit Log')}
                    </Link>
                  </>
                )}
                {permissions.role === 'owner' && (
                  <Link href="/settings/data" className="text-btnPrimaryAccent hover:underline">
                    {t('data_export', 'Organization export')}
                  </Link>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {items.length === 0 && (
        <div className="rounded-[16px] border border-dashed border-newTableBorder bg-newBgColorInner p-[24px] text-[13px] text-newTableText">
          {t('settings_search_empty', 'No matching settings found.')}
        </div>
      )}

      {ungrouped.length > 0 && grid(ungrouped)}

      {groups.map((group) => (
        <section key={group.section} className="flex flex-col gap-[12px]">
          <h2 className="text-[11px] font-[600] uppercase tracking-[0.14em] text-newTableText">
            {t(
              `settings_section_${group.section.toLowerCase()}`,
              group.section
            )}
          </h2>
          {grid(group.items)}
        </section>
      ))}
    </div>
  );
};
