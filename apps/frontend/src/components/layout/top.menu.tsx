'use client';

import { FC, ReactNode } from 'react';
import { useUser, type RuntimeProductProfile } from '@postmill-ai/frontend/components/layout/user.context';
import { useVariables } from '@postmill-ai/react/helpers/variable.context';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { MenuItem } from '@postmill-ai/frontend/components/new-layout/menu-item';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';

export interface MenuItemInterface {
  name: string;
  icon: ReactNode;
  path: string;
  hide?: boolean;
  requireBilling?: boolean;
  onClick?: () => void;
  sectionKey?: 'workspace' | 'research' | 'operations' | 'performance' | 'system';
  keywords?: string;
}

export interface WorkspaceNavGroup {
  key: 'workspace' | 'workbench' | 'strategy' | 'execution' | 'management' | 'research' | 'operations' | 'performance' | 'system';
  label: string;
  items: MenuItemInterface[];
}

export const isMarketingCoreNavigation = (profile?: RuntimeProductProfile) =>
  (profile ?? process.env.NEXT_PUBLIC_PRODUCT_PROFILE) === 'MARKETING_CORE';

const marketingWorkspacePaths = [
  '/dashboard',
  '/competitors',
  '/brands',
  '/campaigns',
  '/library',
  '/approvals',
  '/posts',
  '/analytics',
  '/settings',
];

export const useMenuItem = (profile?: RuntimeProductProfile) => {
  const { isGeneral, billingEnabled } = useVariables();
  const t = useT();
  const permissions = usePermissions();
  const user = useUser();
  const marketingCoreNavigation = isMarketingCoreNavigation(profile ?? user?.productProfile);

  const hiddenPaths = new Set(
    (process.env.NEXT_PUBLIC_HIDDEN_MENU_PATHS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const applyHidden = (items: MenuItemInterface[]) =>
    items.map((item) =>
      hiddenPaths.has(item.path) ||
      (marketingCoreNavigation && !marketingWorkspacePaths.includes(item.path))
        ? { ...item, hide: true }
        : item,
    );

  const canReadPosts =
    !permissions.isResolved || permissions.hasPermission('posts', 'read');
  const canReadMedia =
    !permissions.isResolved || permissions.hasPermission('media', 'read');
  const canReadBrands =
    !permissions.isResolved || permissions.hasPermission('brands', 'read');
  const canReadComments =
    !permissions.isResolved || permissions.hasPermission('comments', 'read');
  const canReadAnalytics =
    !permissions.isResolved || permissions.hasPermission('analytics', 'read');
  const canReadAutopost =
    !permissions.isResolved || permissions.hasPermission('autopost', 'read');
  const canReadSettings =
    !permissions.isResolved || permissions.hasPermission('settings', 'read');
  const canReadBilling =
    !permissions.isResolved || permissions.hasPermission('billing', 'read');

  const firstMenu: MenuItemInterface[] = [
    {
      name: t('home', 'Home'),
      sectionKey: 'workspace',
      keywords: 'overview dashboard home tong quan',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </svg>
      ),
      path: '/dashboard',
    },
    {
      name: t('nav_content_library', 'Content Library'),
      sectionKey: 'operations',
      keywords: 'library content drafts approved posts thu vien noi dung',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
        </svg>
      ),
      path: '/library',
      hide: !canReadPosts,
    },
    {
      name: isGeneral ? t('posts', 'Posts') : t('launches', 'Launches'),
      sectionKey: 'operations',
      keywords: 'posts calendar schedule content lich dang bai viet',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      ),
      path: '/posts',
      hide: !canReadPosts,
    },
    {
      name: t('nav_ai_studio', 'AI Content Studio'),
      sectionKey: 'research',
      keywords: 'ai studio generate copywriter sang tao noi dung',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
        </svg>
      ),
      path: '/studio',
      hide: !canReadPosts,
    },
    {
      name: t('competitors', 'Market Intelligence'),
      sectionKey: 'research',
      keywords: 'competitor research market ads facebook tinh bao doi thu',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
          <path d="M11 8v6" />
          <path d="M8 11h6" />
        </svg>
      ),
      path: '/competitors',
      hide: !canReadPosts,
    },
    {
      name: t('approvals', 'Approval Center'),
      sectionKey: 'operations',
      keywords: 'approval review queue phe duyet',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      ),
      path: '/approvals',
      hide: !canReadPosts,
    },
    {
      name: t('nav_automation', 'Automation Center'),
      sectionKey: 'operations',
      keywords: 'automation rules schedule auto sync tu dong hoa',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      ),
      path: '/automation',
      hide: !canReadAutopost,
    },
    {
      name: t('brand_studio', 'Brand Workspace'),
      sectionKey: 'research',
      keywords: 'brand voice kit guidelines thuong hieu',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
        </svg>
      ),
      path: '/brands',
      hide: !user?.tier?.brand_kits || !canReadBrands,
    },
    {
      name: t('files', 'Media Library'),
      sectionKey: 'research',
      keywords: 'files assets media thu vien anh video',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2a2 2 0 0 0-1.66-.9H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z" />
        </svg>
      ),
      path: '/files',
      hide: !canReadMedia,
    },
    {
      name: t('media', 'Creative Designer'),
      sectionKey: 'research',
      keywords: 'designer creative studio media thiet ke',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="2" width="20" height="20" rx="2.5" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="m21 15-5-5L5 21" />
        </svg>
      ),
      path: '/media',
      hide: !canReadMedia,
    },
    {
      name: t('campaigns', 'Campaigns'),
      sectionKey: 'operations',
      keywords: 'campaigns chien dich',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3 11 18-5v12L3 14v-3Z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        </svg>
      ),
      path: '/campaigns',
      hide: !canReadPosts,
    },
    {
      name: t('replies', 'Engagement'),
      sectionKey: 'performance',
      keywords: 'replies comments inbox tuong tac binh luan',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      ),
      path: '/replies',
      hide: !canReadComments,
    },
    {
      name: t('analytics', 'Analytics'),
      sectionKey: 'performance',
      keywords: 'analytics metrics insights report phan tich hieu qua',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 3v18h18" />
          <path d="m19 9-5 5-4-4-3 3" />
        </svg>
      ),
      path: '/analytics',
      hide: !canReadAnalytics,
    },
    {
      name: t('agent', 'AI Agent'),
      sectionKey: 'research',
      keywords: 'agent copilot assistant tro ly',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="11" width="18" height="10" rx="2" />
          <circle cx="12" cy="5" r="2" />
          <path d="M12 7v4" />
          <line x1="8" y1="16" x2="8" y2="16" />
          <line x1="16" y1="16" x2="16" y2="16" />
        </svg>
      ),
      path: '/agents',
    },
  ];

  const secondMenu: MenuItemInterface[] = [
    {
      name: t('nav_integrations', 'Integration Center'),
      sectionKey: 'system',
      keywords: 'integrations channels facebook ai clipper tich hop',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22v-5" />
          <path d="M9 8V2" />
          <path d="M15 8V2" />
          <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
        </svg>
      ),
      path: '/integrations-hub',
      hide: !canReadPosts,
    },
    {
      name: t('billing', 'Billing'),
      sectionKey: 'system',
      keywords: 'billing plan subscription thanh toan',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      ),
      path: '/billing',
      requireBilling: true,
      hide: !canReadBilling,
    },
    {
      name: t('settings', 'Settings'),
      sectionKey: 'system',
      keywords: 'settings workspace team roles cai dat',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      ),
      path: '/settings',
      hide: !canReadSettings,
    },
  ];

  // Build grouped business IA before alphabetical sort of legacy `firstMenu`
  const visibleCheck = (item: MenuItemInterface) =>
    !item.hide && !(item.requireBilling && !billingEnabled);

  const rawAll = applyHidden([...firstMenu, ...secondMenu]);
  const byPath = (p: string) => rawAll.find((i) => i.path === p);

  const pick = (paths: string[]) =>
    paths
      .map((p) => byPath(p))
      .filter((i): i is MenuItemInterface => Boolean(i && visibleCheck(i)));

  const groups: WorkspaceNavGroup[] = (marketingCoreNavigation ? [
    {
      key: 'workbench' as const,
      label: t('nav_group_workbench', 'Workbench'),
      items: pick(['/dashboard']),
    },
    {
      key: 'strategy' as const,
      label: t('nav_group_strategy', 'Strategy'),
      items: pick(['/competitors', '/brands', '/campaigns']),
    },
    {
      key: 'execution' as const,
      label: t('nav_group_execution', 'Execution'),
      items: pick(['/library', '/approvals', '/posts']),
    },
    {
      key: 'management' as const,
      label: t('nav_group_management', 'Management'),
      items: pick(['/analytics', '/settings']),
    },
  ] : [
    {
      key: 'workspace',
      label: t('nav_group_workspace', 'Workspace'),
      items: pick(['/dashboard']),
    },
    {
      key: 'research',
      label: t('nav_group_research', 'Research & Creation'),
      items: pick(['/competitors', '/brands', '/studio', '/files', '/media', '/agents']),
    },
    {
      key: 'operations',
      label: t('nav_group_operations', 'Content Operations'),
      items: pick(['/library', '/posts', '/approvals', '/automation', '/campaigns']),
    },
    {
      key: 'performance',
      label: t('nav_group_performance', 'Performance'),
      items: pick(['/replies', '/analytics']),
    },
    {
      key: 'system',
      label: t('nav_group_system', 'System'),
      items: pick(['/integrations-hub', '/settings', '/billing']),
    },
  ] satisfies WorkspaceNavGroup[]).filter((g) => g.items.length > 0);

  // Preserve legacy `firstMenu` ordering contract (Home pinned first, remainder sorted)
  firstMenu.sort((a, b) => a.name.localeCompare(b.name));
  const homeIndex = firstMenu.findIndex((item) => item.path === '/dashboard');
  if (homeIndex > 0) {
    const [home] = firstMenu.splice(homeIndex, 1);
    firstMenu.unshift(home);
  }

  const finalFirst = applyHidden(firstMenu);
  const finalSecond = applyHidden(secondMenu);

  return {
    all: [...finalFirst, ...finalSecond],
    firstMenu: finalFirst,
    secondMenu: finalSecond,
    groups,
  };
};

export const TopMenu: FC = () => {
  const user = useUser();
  const { firstMenu, secondMenu } = useMenuItem();
  const { billingEnabled } = useVariables();
  const t = useT();
  return (
    <>
      <div className="flex flex-1 flex-col minCustom:gap-[16px] blurMe">
        {
          // @ts-ignore
          user?.orgId &&
            firstMenu
              .filter((f) => {
                if (f.hide) return false;
                if (f.requireBilling && !billingEnabled) return false;
                return true;
              })
              .map((item) => {
                const path =
                  item.name === 'Billing' && user?.isLifetime
                    ? '/billing/lifetime'
                    : item.path;
                const label =
                  item.name === 'Billing' && user?.isLifetime
                    ? t('lifetime', 'Lifetime')
                    : item.name;
                return (
                  <MenuItem
                    path={path}
                    label={label}
                    icon={item.icon}
                    key={item.name}
                    onClick={item.onClick}
                  />
                );
              })
        }
      </div>
      <div className="flex flex-col minCustom:gap-[20px] custom:gap-[8px] blurMe">
        {secondMenu
          .filter((f) => {
            if (f.hide) return false;
            if (f.requireBilling && !billingEnabled) return false;
            return true;
          })
          .map((item) => {
            const path =
              item.name === 'Billing' && user?.isLifetime
                ? '/billing/lifetime'
                : item.path;
            const label =
              item.name === 'Billing' && user?.isLifetime
                ? t('lifetime', 'Lifetime')
                : item.name;
            return (
              <MenuItem
                path={path}
                label={label}
                icon={item.icon}
                key={item.name}
                onClick={item.onClick}
              />
            );
          })}
      </div>
    </>
  );
};
