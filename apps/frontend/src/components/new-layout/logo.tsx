'use client';

import { PRODUCT_BRAND } from './brand.config';

export const Logo = ({
  size = 36,
  className = '',
}: {
  size?: number;
  className?: string;
}) => {
  if (PRODUCT_BRAND.logoUrl) {
    return (
      <img
        src={PRODUCT_BRAND.logoUrl}
        alt={PRODUCT_BRAND.name}
        width={size}
        height={size}
        className={`rounded-[10px] object-contain ${className}`}
        style={{ width: size, height: size, minWidth: size, minHeight: size }}
      />
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      role="img"
      aria-label={PRODUCT_BRAND.name}
      className={className}
      style={{ minWidth: size, minHeight: size }}
    >
      <defs>
        <linearGradient id="ws-brand-grad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#ws-brand-grad)" />
      <path
        d="M12.5 27.5V12.5H16.2V24.2H24.2V27.5H12.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M25.5 11.5L26.9 15.1L30.5 16.5L26.9 17.9L25.5 21.5L24.1 17.9L20.5 16.5L24.1 15.1L25.5 11.5Z"
        fill="#E0E7FF"
      />
    </svg>
  );
};
