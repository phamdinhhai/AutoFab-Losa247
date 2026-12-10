'use client';

import { FC, ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';

export interface WorkspaceSegmentTab {
  key: string;
  label: string;
  href?: string;
  active?: boolean;
  onClick?: () => void;
}

interface LibraryWorkspaceShellProps {
  segments?: WorkspaceSegmentTab[];
  title: string;
  description?: string;
  primaryAction?: ReactNode;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  viewMode?: 'list' | 'grid';
  onViewModeChange?: (mode: 'list' | 'grid') => void;
  listLabel?: string;
  gridLabel?: string;
  filters?: ReactNode;
  feedback?: ReactNode;
  detailPanel?: ReactNode;
  children: ReactNode;
}

export const LibraryWorkspaceShell: FC<LibraryWorkspaceShellProps> = ({
  segments,
  title,
  description,
  primaryAction,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  viewMode,
  onViewModeChange,
  listLabel = 'List',
  gridLabel = 'Cards',
  filters,
  feedback,
  detailPanel,
  children,
}) => (
  <div className="flex flex-col gap-[16px] p-[16px] lg:p-[24px] text-textColor">
    {segments && segments.length > 0 && (
      <nav
        aria-label="Workspace views"
        className="inline-flex w-fit items-center gap-[4px] rounded-full bg-newBgColorInner border border-newTableBorder p-[4px]"
      >
        {segments.map((seg) => {
          const classes = clsx(
            'inline-flex h-[32px] items-center rounded-full px-[14px] text-[13px] transition-colors',
            seg.active
              ? 'bg-boxFocused text-textItemFocused font-[600]'
              : 'text-newTableText font-[500] hover:bg-boxHover hover:text-textColor',
          );
          if (seg.href) {
            return (
              <Link key={seg.key} href={seg.href} className={classes}>
                {seg.label}
              </Link>
            );
          }
          return (
            <button
              key={seg.key}
              type="button"
              onClick={seg.onClick}
              className={clsx(classes, 'cursor-pointer')}
            >
              {seg.label}
            </button>
          );
        })}
      </nav>
    )}

    <div className="flex flex-wrap items-center justify-between gap-[12px]">
      <div className="min-w-0">
        <h1 className="text-[22px] font-[600] tracking-[-0.015em] text-textColor">
          {title}
        </h1>
        {description && (
          <p className="mt-[2px] text-[13px] text-newTableText">{description}</p>
        )}
      </div>
      {primaryAction && <div className="shrink-0">{primaryAction}</div>}
    </div>

    {(onSearchChange || onViewModeChange) && (
      <div className="flex flex-wrap items-center gap-[10px]">
        {onSearchChange && (
          <div className="relative flex-1 min-w-[220px]">
            <input
              type="search"
              value={searchValue ?? ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="w-full h-[40px] rounded-full border border-newTableBorder bg-newBgColorInner px-[16px] text-[13px] text-textColor placeholder:text-newTableText outline-hidden focus:border-btnPrimary"
            />
          </div>
        )}
        {onViewModeChange && viewMode && (
          <div
            role="group"
            aria-label="Display mode"
            className="inline-flex items-center gap-[2px] rounded-full border border-newTableBorder bg-newBgColorInner p-[3px]"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => onViewModeChange('list')}
              className={clsx(
                'h-[32px] rounded-full px-[14px] text-[13px] transition-colors cursor-pointer',
                viewMode === 'list'
                  ? 'bg-boxFocused text-textItemFocused font-[600]'
                  : 'text-newTableText hover:text-textColor',
              )}
            >
              {listLabel}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'grid'}
              onClick={() => onViewModeChange('grid')}
              className={clsx(
                'h-[32px] rounded-full px-[14px] text-[13px] transition-colors cursor-pointer',
                viewMode === 'grid'
                  ? 'bg-boxFocused text-textItemFocused font-[600]'
                  : 'text-newTableText hover:text-textColor',
              )}
            >
              {gridLabel}
            </button>
          </div>
        )}
      </div>
    )}

    {filters && <div className="flex flex-wrap items-center gap-[8px]">{filters}</div>}

    {feedback}

    <div
      className={clsx(
        'grid grid-cols-1 gap-[16px]',
        detailPanel ? 'lg:grid-cols-12' : '',
      )}
    >
      <div className={detailPanel ? 'lg:col-span-8 min-w-0' : 'min-w-0'}>
        {children}
      </div>
      {detailPanel && <aside className="lg:col-span-4 min-w-0">{detailPanel}</aside>}
    </div>
  </div>
);

interface InboxWorkspaceShellProps {
  header: ReactNode;
  tabs?: ReactNode;
  feedback?: ReactNode;
  list: ReactNode;
  detail: ReactNode;
}

export const InboxWorkspaceShell: FC<InboxWorkspaceShellProps> = ({
  header,
  tabs,
  feedback,
  list,
  detail,
}) => (
  <div className="flex flex-col gap-[16px] p-[16px] lg:p-[24px] text-textColor">
    {header}
    {tabs}
    {feedback}
    <div className="grid grid-cols-1 gap-[16px] lg:grid-cols-12">
      <div className="lg:col-span-5 min-w-0">{list}</div>
      <div className="lg:col-span-7 min-w-0">{detail}</div>
    </div>
  </div>
);

interface OperationsWorkspaceShellProps {
  header: ReactNode;
  tabs?: ReactNode;
  feedback?: ReactNode;
  children: ReactNode;
}

export const OperationsWorkspaceShell: FC<OperationsWorkspaceShellProps> = ({
  header,
  tabs,
  feedback,
  children,
}) => (
  <div className="flex flex-col gap-[16px] p-[16px] lg:p-[24px] text-textColor">
    {header}
    {feedback}
    {tabs}
    {children}
  </div>
);
