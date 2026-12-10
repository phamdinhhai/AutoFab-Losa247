'use client';

import { FC, ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';

interface M3FilterChipProps {
  label: string;
  selected?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  icon?: ReactNode;
}

export const M3FilterChip: FC<M3FilterChipProps> = ({
  label,
  selected = false,
  onClick,
  disabled,
  icon,
}) => (
  <button
    type="button"
    aria-pressed={selected}
    disabled={disabled}
    onClick={onClick}
    className={clsx(
      'inline-flex h-[34px] items-center gap-[6px] rounded-full border px-[14px] text-[13px] font-[500] transition-colors cursor-pointer disabled:opacity-50',
      selected
        ? 'border-btnPrimary/30 bg-boxFocused text-textItemFocused font-[600]'
        : 'border-newTableBorder bg-newBgColorInner text-textColor hover:bg-boxHover',
    )}
  >
    {icon}
    <span>{label}</span>
  </button>
);

interface M3FeedbackBannerProps {
  tone: 'success' | 'error' | 'warning' | 'info';
  title?: string;
  message: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
}

const bannerToneStyles: Record<M3FeedbackBannerProps['tone'], string> = {
  success: 'border-positive/25 bg-positive/8 text-positive',
  error: 'border-dangerText/25 bg-dangerText/8 text-dangerText',
  warning: 'border-priorityMedium/30 bg-priorityMedium/10 text-priorityMedium',
  info: 'border-btnPrimary/25 bg-boxFocused/60 text-textItemFocused',
};

export const M3FeedbackBanner: FC<M3FeedbackBannerProps> = ({
  tone,
  title,
  message,
  actionLabel,
  actionHref,
  onAction,
}) => (
  <div
    role="status"
    className={clsx(
      'flex flex-wrap items-start justify-between gap-[12px] rounded-[14px] border px-[16px] py-[12px] text-[13px]',
      bannerToneStyles[tone],
    )}
  >
    <div className="flex flex-col gap-[2px] min-w-0">
      {title && <div className="font-[600] text-textColor">{title}</div>}
      <div className={clsx(title ? 'text-newTableText' : 'font-[500]')}>{message}</div>
    </div>
    {actionLabel && actionHref && (
      <Link
        href={actionHref}
        className="shrink-0 text-[13px] font-[600] text-btnPrimaryAccent hover:underline"
      >
        {actionLabel}
      </Link>
    )}
    {actionLabel && !actionHref && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="shrink-0 text-[13px] font-[600] text-btnPrimaryAccent hover:underline cursor-pointer"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

interface M3StatusDotProps {
  tone: 'neutral' | 'warning' | 'success' | 'primary' | 'danger';
  label: string;
}

const dotColors: Record<M3StatusDotProps['tone'], string> = {
  neutral: 'bg-newTableText',
  warning: 'bg-priorityMedium',
  success: 'bg-positive',
  primary: 'bg-btnPrimary',
  danger: 'bg-dangerText',
};

export const M3StatusDot: FC<M3StatusDotProps> = ({ tone, label }) => (
  <span className="inline-flex items-center gap-[6px] text-[12px] font-[500] text-textColor">
    <span className={clsx('h-[7px] w-[7px] rounded-full shrink-0', dotColors[tone])} />
    <span>{label}</span>
  </span>
);
