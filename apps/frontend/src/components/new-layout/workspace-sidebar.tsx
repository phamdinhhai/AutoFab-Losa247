'use client';

import { FC, ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { isMarketingCoreNavigation, useMenuItem } from '@postmill-ai/frontend/components/layout/top.menu';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { Logo } from './logo';
import { Wordmark } from './wordmark';

interface WorkspaceSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  createAction?: ReactNode;
}

export const WorkspaceSidebar: FC<WorkspaceSidebarProps> = ({
  collapsed,
  onToggleCollapse,
  createAction,
}) => {
  const pathname = usePathname();
  const user = useUser();
  const permissions = usePermissions();
  const t = useT();
  const { groups = [] } = useMenuItem(user?.productProfile);
  const marketingCore = isMarketingCoreNavigation(user?.productProfile);
  const canCreateAny =
    !permissions.isResolved ||
    permissions.hasPermission('posts', 'create') ||
    permissions.hasPermission('campaigns', 'create') ||
    permissions.hasPermission('media', 'create') ||
    permissions.hasPermission('channels', 'manage');

  const roleBadge = permissions.isSuperAdmin
    ? t('role_super_admin', 'Super Admin')
    : permissions.isOwner
      ? t('role_owner', 'Owner')
      : permissions.isAdmin
        ? t('role_admin', 'Admin')
        : permissions.role || t('role_member', 'Member');

  return (
      <aside
      id="left-menu"
      aria-label={t('workspace_navigation', 'Workspace navigation')}
      className={clsx(
        'mobile:hidden shrink-0 flex flex-col border-e border-newTableBorder bg-newBgColor transition-[width] duration-200 select-none',
        collapsed ? 'w-[72px]' : 'w-[248px]',
      )}
    >
      <div
        className={clsx(
          'flex h-[60px] items-center border-b border-newTableBorder px-[14px]',
          collapsed ? 'justify-center' : 'justify-between gap-[8px]',
        )}
      >
        <Link
          href="/dashboard"
          aria-label={t('home', 'Home')}
          className="flex items-center gap-[10px] min-w-0"
        >
          <Logo size={32} />
          {!collapsed && (
            <Wordmark height={22} showTagline className="text-textColor truncate" />
          )}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={t('collapse_sidebar', 'Collapse sidebar')}
            title={t('collapse_sidebar', 'Collapse sidebar')}
            className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-[7px] text-newTableText hover:bg-boxHover hover:text-textColor"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="9" y1="3" x2="9" y2="21" />
              <path d="m15 15-3-3 3-3" />
            </svg>
          </button>
        )}
      </div>

      {collapsed && (
        <div className="flex justify-center py-[8px] border-b border-newTableBorder">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={t('expand_sidebar', 'Expand sidebar')}
            title={t('expand_sidebar', 'Expand sidebar')}
            className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] text-newTableText hover:bg-boxHover hover:text-textColor"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="9" y1="3" x2="9" y2="21" />
              <path d="m13 9 3 3-3 3" />
            </svg>
          </button>
        </div>
      )}

      {canCreateAny && (createAction || ((user as any)?.orgId && !marketingCore)) && (
        <div className={clsx('px-[12px] pt-[12px] pb-[4px]', collapsed && 'flex justify-center')}>
          {createAction ? (
            createAction
          ) : (
            <Link
              href="/studio"
              title={t('workspace_quick_create', 'Create new')}
              className={clsx(
                'inline-flex items-center justify-center gap-[8px] rounded-[16px] bg-btnPrimary text-white font-[600] text-[13px] shadow-xs hover:bg-btnPrimaryHover transition-colors',
                collapsed ? 'h-[42px] w-[42px]' : 'h-[44px] w-full px-[16px] justify-start',
              )}
            >
              <span className="text-[18px] leading-none font-[500]">+</span>
              {!collapsed && <span>{t('workspace_quick_create', 'Create new')}</span>}
            </Link>
          )}
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-[10px] py-[10px] flex flex-col gap-[16px]">
        {(user as any)?.orgId &&
          groups.map((group) => (
            <div key={group.key} className="flex flex-col gap-[2px]">
              {!collapsed && (
                <div className="px-[12px] pb-[4px] text-[11px] font-[600] uppercase tracking-[0.06em] text-newTableText">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const isLifetime = item.path === '/billing' && (user as any)?.isLifetime;
                const href = isLifetime ? '/billing/lifetime' : item.path;
                const label = isLifetime ? t('lifetime', 'Lifetime') : item.name;
                const allPaths = new Set(groups.flatMap((g) => g.items.map((i) => i.path)));
                const parentActive =
                  (href === '/dashboard' && pathname.startsWith('/my-work')) ||
                  (href === '/campaigns' && pathname.startsWith('/briefs')) ||
                  (href === '/library' &&
                    ((pathname.startsWith('/studio') && !allPaths.has('/studio')) ||
                      (pathname.startsWith('/files') && !allPaths.has('/files')))) ||
                  (href === '/settings' &&
                    ((pathname.startsWith('/automation') && !allPaths.has('/automation')) ||
                      (pathname.startsWith('/integrations-hub') && !allPaths.has('/integrations-hub'))));
                const isActive =
                  pathname === href ||
                  (href !== '/dashboard' && pathname.startsWith(`${href}/`)) ||
                  parentActive;

                return (
                  <Link
                    key={item.path}
                    href={href}
                    title={label}
                    data-tooltip-id={collapsed ? 'tooltip' : undefined}
                    data-tooltip-content={collapsed ? label : undefined}
                    className={clsx(
                      'group relative flex items-center rounded-full text-[13px] transition-colors',
                      collapsed
                        ? 'h-[38px] justify-center px-[8px]'
                        : 'h-[38px] gap-[10px] px-[14px]',
                      isActive
                        ? 'bg-boxFocused text-textItemFocused font-[600]'
                        : 'text-textItemBlur font-[500] hover:bg-boxHover hover:text-textColor',
                    )}
                  >
                    <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                      {item.icon}
                    </span>
                    {!collapsed && <span className="truncate">{label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
      </nav>

      {!collapsed && (
        <div className="border-t border-newTableBorder px-[14px] py-[10px] flex flex-col gap-[6px]">
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[11px] font-[500] text-newTableText truncate">
              {t('workspace_role', 'Role')}
            </span>
            <span className="rounded-[6px] bg-btnPrimary/12 px-[8px] py-[2px] text-[11px] font-[600] text-btnPrimaryAccent capitalize">
              {roleBadge}
            </span>
          </div>
          <a
            href={
              process.env.NEXT_PUBLIC_SOURCE_CODE_URL ||
              'https://github.com/phamdinhhai/AutoFab-Losa247'
            }
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] text-newTableText hover:text-textColor underline w-fit"
          >
            AGPL-3.0 Source
          </a>
        </div>
      )}
    </aside>
  );
};
