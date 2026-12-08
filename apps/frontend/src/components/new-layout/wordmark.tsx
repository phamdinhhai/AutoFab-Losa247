'use client';

import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { PRODUCT_BRAND } from './brand.config';

export const Wordmark = ({
  height = 24,
  className = '',
  showTagline = false,
}: {
  height?: number;
  className?: string;
  showTagline?: boolean;
}) => {
  const t = useT();
  const fontSize = Math.max(15, Math.round(height * 0.68));
  return (
    <span
      role="img"
      aria-label={t('wordmark_aria_label', PRODUCT_BRAND.name)}
      className={`inline-flex flex-col leading-none select-none ${className}`}
    >
      <span className="inline-flex items-center gap-[6px] tracking-tight font-[700]" style={{ fontSize }}>
        <span>{PRODUCT_BRAND.name}</span>
        <span className="rounded-[5px] bg-ai/15 px-[5px] py-[2px] text-[10px] font-[700] uppercase tracking-wider text-aiAccent">
          AI
        </span>
      </span>
      {showTagline && (
        <span className="text-[11px] font-[500] text-newTableText mt-[2px]">
          {t('workspace_tagline', PRODUCT_BRAND.tagline)}
        </span>
      )}
    </span>
  );
};
