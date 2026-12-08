'use client';

import { FC, ReactNode, useEffect } from 'react';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

interface DetailDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerBadge?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  widthClass?: string;
}

export const DetailDrawer: FC<DetailDrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerBadge,
  footer,
  children,
  widthClass = 'max-w-[640px]',
}) => {
  const t = useT();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-250 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label={t('close', 'Close')}
        onClick={onClose}
        className="fixed inset-0 bg-newBackdrop/45 backdrop-blur-[1px]"
      />
      <div
        className={`relative z-10 flex h-full w-full ${widthClass} flex-col border-s border-newTableBorder bg-newBgColorInner text-textColor shadow-menu`}
      >
        <div className="flex items-start justify-between gap-[12px] border-b border-newTableBorder px-[20px] py-[16px]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-[8px]">
              <h2 className="text-[16px] font-[600] text-textColor truncate">{title}</h2>
              {headerBadge}
            </div>
            {subtitle && (
              <p className="mt-[2px] text-[12px] text-newTableText truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close', 'Close')}
            className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[8px] border border-newTableBorder text-newTableText hover:bg-boxHover hover:text-textColor"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-[20px] py-[16px]">{children}</div>

        {footer && (
          <div className="border-t border-newTableBorder bg-newBgColor/60 px-[20px] py-[12px]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
