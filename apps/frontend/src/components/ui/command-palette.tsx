'use client';

import { FC, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

export interface CommandPaletteItem {
  id: string;
  label: string;
  section: string;
  href: string;
  keywords?: string;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: CommandPaletteItem[];
}

// Mount a fresh session on open, so resetting search does not require a state
// update inside an effect and closing cannot retain a stale selected command.
export const CommandPalette: FC<CommandPaletteProps> = (props) =>
  props.open ? <OpenCommandPalette {...props} /> : null;

const OpenCommandPalette: FC<CommandPaletteProps> = ({
  open,
  onClose,
  items,
}) => {
  const t = useT();
  const router = useRouter();
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 12);
    return items
      .filter((item) => {
        const hay = `${item.label} ${item.section} ${item.keywords || ''} ${item.href}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => inputRef.current?.focus(), 10);
    return () => {
      clearTimeout(timer);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'input, button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) =>
          filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        const target = filtered[activeIndex];
        onClose();
        router.push(target.href);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, filtered, activeIndex, onClose, router]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-300 flex items-start justify-center pt-[12vh] px-[16px]"
      role="dialog"
      aria-modal="true"
      aria-label={t('cmd_palette_title', 'Quick navigation & commands')}
    >
      <button
        type="button"
        aria-label={t('close', 'Close')}
        onClick={onClose}
        className="fixed inset-0 bg-newBackdrop/45 backdrop-blur-[1px]"
      />
      <div
        ref={dialogRef}
        className="relative z-10 w-full max-w-[560px] overflow-hidden rounded-[14px] border border-newTableBorder bg-newBgColorInner shadow-menu"
      >
        <div className="flex items-center gap-[10px] border-b border-newTableBorder px-[16px] py-[12px]">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-newTableText shrink-0"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder={t(
              'cmd_palette_placeholder',
              'Search workspaces, approvals, AI studio, integrations...',
            )}
            className="w-full bg-transparent text-[14px] text-textColor placeholder:text-newTableText outline-hidden"
          />
          <kbd className="rounded-[6px] border border-newTableBorder bg-newBgColor px-[6px] py-[2px] text-[10px] font-mono text-newTableText">
            ESC
          </kbd>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-[8px]">
          {filtered.length === 0 ? (
            <div className="py-[28px] text-center text-[13px] text-newTableText">
              {t('cmd_palette_empty', 'No matching workspace command found.')}
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  onClose();
                  router.push(item.href);
                }}
                className={`flex w-full items-center justify-between gap-[12px] rounded-[8px] px-[12px] py-[9px] text-start text-[13px] transition-colors ${
                  idx === activeIndex
                    ? 'bg-boxFocused text-textItemFocused font-[600]'
                    : 'text-textColor hover:bg-boxHover'
                }`}
              >
                <span className="truncate">{item.label}</span>
                <span className="shrink-0 text-[11px] font-[500] text-newTableText">
                  {item.section}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
