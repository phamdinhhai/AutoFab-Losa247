'use client';

import { FC } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { useMenuItem } from '@postmill-ai/frontend/components/layout/top.menu';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { Logo } from './logo';
import { Wordmark } from './wordmark';

interface WorkspaceSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const WorkspaceSidebar: FC<WorkspaceSidebarProps> = ({
  collapsed,
  onToggleCollapse,
}) => {
  const pathname = usePathname();
  const user = useUser();
  const permissions = usePermissions();
  const t = useT();
  const { groups = [] } = useMenuItem();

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
        'mobile:hidden shrink-0 flex flex-col border-e border-newTableBorder bg-newBgColorInner transition-[width] duration-200 select-none',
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

      <nav className="flex-1 overflow-y-auto px-[10px] py-[12px] flex flex-col gap-[16px]">
        {(user as any)?.orgId &&
          groups.map((group) => (
            <div key={group.key} className="flex flex-col gap-[3px]">
              {!collapsed && (
                <div className="px-[10px] pb-[4px] text-[10px] font-[700] uppercase tracking-[0.06em] text-newTableText">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const isLifetime = item.path === '/billing' && (user as any)?.isLifetime;
                const href = isLifetime ? '/billing/lifetime' : item.path;
                const label = isLifetime ? t('lifetime', 'Lifetime') : item.name;
                const isActive =
                  pathname === href ||
                  (href !== '/dashboard' && pathname.startsWith(`${href}/`));

                return (
                  <Link
                    key={item.path}
                    href={href}
                    title={label}
                    data-tooltip-id={collapsed ? 'tooltip' : undefined}
                    data-tooltip-content={collapsed ? label : undefined}
                    className={clsx(
                      'group relative flex items-center rounded-[9px] text-[13px] transition-colors',
                      collapsed
                        ? 'h-[38px] justify-center px-[8px]'
                        : 'h-[36px] gap-[10px] px-[10px]',
                      isActive
                        ? 'bg-boxFocused text-textItemFocused font-[600]'
                        : 'text-textItemBlur font-[500] hover:bg-boxHover hover:text-textColor',
                    )}
                  >
                    {isActive && (
                      <span className="absolute start-0 top-1/2 h-[18px] w-[3px] -translate-y-1/2 rounded-e-[3px] bg-btnPrimary" />
                    )}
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
        <div className="border-t border-newTableBorder px-[14px] py-[10px] flex items-center justify-between gap-[8px]">
          <span className="text-[11px] font-[500] text-newTableText truncate">
            {t('workspace_role', 'Role')}
          </span>
          <span className="rounded-[6px] bg-btnPrimary/12 px-[8px] py-[2px] text-[11px] font-[600] text-btnPrimaryAccent capitalize">
            {roleBadge}
          </span>
        </div>
      )}
    </aside>
  );
};
