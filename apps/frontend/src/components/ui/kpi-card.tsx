'use client';

import { FC, ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';

interface WorkspaceKpiCardProps {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'default' | 'primary' | 'ai' | 'success' | 'warning' | 'danger';
  href?: string;
  icon?: ReactNode;
  loading?: boolean;
}

const toneClasses: Record<NonNullable<WorkspaceKpiCardProps['tone']>, string> = {
  default: 'text-textColor',
  primary: 'text-btnPrimaryAccent',
  ai: 'text-aiAccent',
  success: 'text-positive',
  warning: 'text-priorityMedium',
  danger: 'text-dangerText',
};

export const WorkspaceKpiCard: FC<WorkspaceKpiCardProps> = ({
  label,
  value,
  hint,
  tone = 'default',
  href,
  icon,
  loading,
}) => {
  const body = (
    <div
      className={clsx(
        'flex flex-col justify-between gap-[8px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] transition-colors',
        href && 'hover:border-btnPrimary/40 hover:bg-boxHover/40',
      )}
    >
      <div className="flex items-center justify-between gap-[8px]">
        <span className="text-[12px] font-[500] text-newTableText">{label}</span>
        {icon && (
          <span className="flex h-[28px] w-[28px] items-center justify-center rounded-[8px] bg-newTableHeader text-newTableText">
            {icon}
          </span>
        )}
      </div>
      {loading ? (
        <div className="h-[28px] w-[64px] animate-pulse rounded-[6px] bg-newTableHeader" />
      ) : (
        <div className={clsx('text-[24px] font-[700] leading-tight tracking-tight', toneClasses[tone])}>
          {value}
        </div>
      )}
      {hint && <div className="text-[11px] text-newTableText truncate">{hint}</div>}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-btnPrimary/40 rounded-[12px]">
        {body}
      </Link>
    );
  }
  return body;
};
