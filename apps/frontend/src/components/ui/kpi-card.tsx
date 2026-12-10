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
        'flex flex-col justify-between gap-[10px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[18px] transition-all',
        href && 'hover:border-btnPrimary/45 hover:shadow-xs',
      )}
    >
      <div className="flex items-center justify-between gap-[8px]">
        <span className="text-[13px] font-[500] text-newTableText">{label}</span>
        {icon && (
          <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-boxFocused/70 text-btnPrimaryAccent">
            {icon}
          </span>
        )}
      </div>
      {loading ? (
        <div className="h-[32px] w-[72px] animate-pulse rounded-[8px] bg-newTableHeader" />
      ) : (
        <div className={clsx('text-[28px] font-[700] leading-tight tracking-tight', toneClasses[tone])}>
          {value}
        </div>
      )}
      {hint && <div className="text-[12px] text-newTableText truncate">{hint}</div>}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-btnPrimary/40 rounded-[16px]">
        {body}
      </Link>
    );
  }
  return body;
};
