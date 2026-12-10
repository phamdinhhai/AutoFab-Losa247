'use client';

import { FC, useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import {
  M3FeedbackBanner,
  M3FilterChip,
  M3StatusDot,
} from '@postmill-ai/frontend/components/ui/m3-primitives';
import { LibraryWorkspaceShell } from '@postmill-ai/frontend/components/ui/workspace-shells';

interface LibraryPostItem {
  id: string;
  content: string;
  state: 'DRAFT' | 'QUEUE' | 'PUBLISHED' | 'ERROR';
  approvalStatus?: string | null;
  publishDate?: string | null;
  updatedAt?: string | null;
  releaseURL?: string | null;
  integration?: {
    id: string;
    name: string;
    providerIdentifier: string;
  } | null;
}

type StatusFilter = 'all' | 'draft' | 'pending' | 'approved' | 'scheduled' | 'published' | 'failed';

function stripHtml(raw: string): string {
  return (raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function deriveTitle(content: string, fallback: string): string {
  const plain = stripHtml(content);
  if (!plain) return fallback;
  const firstLine = plain.split(/\n/)[0] || plain;
  return firstLine.length > 72 ? `${firstLine.slice(0, 72)}…` : firstLine;
}

function classifyStatus(item: LibraryPostItem): Exclude<StatusFilter, 'all'> {
  if (item.state === 'ERROR') return 'failed';
  if (item.state === 'PUBLISHED') return 'published';
  if (item.state === 'QUEUE') return 'scheduled';
  if (item.approvalStatus === 'pending') return 'pending';
  if (item.approvalStatus === 'approved') return 'approved';
  return 'draft';
}

function formatRelativeDate(
  iso: string | null | undefined,
  todayLabel: string,
  yesterdayLabel: string,
): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfItem = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfItem) / 86_400_000);
  if (diffDays === 0) return todayLabel;
  if (diffDays === 1) return yesterdayLabel;
  return dt.toLocaleDateString();
}

export const ContentLibraryComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data, error, isLoading, mutate } = useSWR<LibraryPostItem[]>(
    'content-library-workspace',
    async () => {
      const [approvalsRes, upcomingRes, publishedRes] = await Promise.all([
        fetch('/posts/approvals?status=all'),
        fetch('/posts/list?state=all&limit=50'),
        fetch('/posts/list?state=published&limit=50'),
      ]);

      const responses = [approvalsRes, upcomingRes, publishedRes];
      const failed = responses.filter((r) => !r.ok);
      if (failed.length === responses.length) {
        const body = await failed[0].json().catch(() => ({}));
        throw new Error(
          body?.message ||
            t('library_load_failed', 'Could not load content library items.'),
        );
      }

      const [approvalsData, upcomingData, publishedData] = await Promise.all([
        approvalsRes.ok ? approvalsRes.json().catch(() => ({ items: [] })) : { items: [] },
        upcomingRes.ok ? upcomingRes.json().catch(() => ({ posts: [] })) : { posts: [] },
        publishedRes.ok ? publishedRes.json().catch(() => ({ posts: [] })) : { posts: [] },
      ]);

      const merged = new Map<string, LibraryPostItem>();
      const ingest = (rows: LibraryPostItem[]) => {
        for (const row of rows || []) {
          if (!row?.id) continue;
          const prev = merged.get(row.id);
          merged.set(row.id, {
            ...prev,
            ...row,
            approvalStatus: row.approvalStatus ?? prev?.approvalStatus ?? null,
            updatedAt: row.updatedAt ?? prev?.updatedAt ?? row.publishDate ?? null,
          });
        }
      };

      ingest(upcomingData?.posts || []);
      ingest(publishedData?.posts || []);
      ingest(approvalsData?.items || []);

      return Array.from(merged.values()).sort((a, b) => {
        const timeA = new Date(a.updatedAt || a.publishDate || 0).getTime();
        const timeB = new Date(b.updatedAt || b.publishDate || 0).getTime();
        return timeB - timeA;
      });
    },
    { revalidateOnFocus: false },
  );

  const items = useMemo(() => data || [], [data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const bucket = classifyStatus(item);
      if (statusFilter !== 'all' && bucket !== statusFilter) return false;
      if (!q) return true;
      const haystack = `${stripHtml(item.content)} ${item.integration?.name || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [items, search, statusFilter]);

  const selectedItem = useMemo(
    () => filtered.find((i) => i.id === selectedId) || null,
    [filtered, selectedId],
  );

  const statusMeta = (
    bucket: Exclude<StatusFilter, 'all'>,
  ): { tone: 'neutral' | 'warning' | 'success' | 'primary' | 'danger'; label: string } => {
    switch (bucket) {
      case 'pending':
        return { tone: 'warning', label: t('status_pending_approval', 'Pending approval') };
      case 'approved':
        return { tone: 'success', label: t('status_approved', 'Approved') };
      case 'scheduled':
        return { tone: 'primary', label: t('status_scheduled', 'Scheduled') };
      case 'published':
        return { tone: 'success', label: t('status_published', 'Published') };
      case 'failed':
        return { tone: 'danger', label: t('status_failed', 'Failed') };
      default:
        return { tone: 'neutral', label: t('status_draft', 'Draft') };
    }
  };

  const todayLabel = t('library_today', 'Today');
  const yesterdayLabel = t('library_yesterday', 'Yesterday');
  const untitledLabel = t('library_untitled', 'Untitled content');

  const detailPanel = selectedItem ? (
    <div className="rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[18px] flex flex-col gap-[14px]">
      <div className="flex items-start justify-between gap-[8px]">
        <div className="min-w-0">
          <h2 className="text-[15px] font-[600] text-textColor">
            {deriveTitle(selectedItem.content, untitledLabel)}
          </h2>
          <div className="mt-[4px] flex flex-wrap items-center gap-[8px] text-[12px] text-newTableText">
            <M3StatusDot {...statusMeta(classifyStatus(selectedItem))} />
            {selectedItem.integration?.name && (
              <span>· {selectedItem.integration.name}</span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSelectedId(null)}
          aria-label={t('close', 'Close')}
          className="text-[13px] text-newTableText hover:text-textColor cursor-pointer px-[6px]"
        >
          ✕
        </button>
      </div>

      <div className="rounded-[12px] border border-newTableBorder bg-newBgColor p-[12px] text-[13px] whitespace-pre-wrap text-textColor max-h-[260px] overflow-y-auto">
        {stripHtml(selectedItem.content) || untitledLabel}
      </div>

      <div className="flex flex-col gap-[8px]">
        <Link
          href={`/studio?postId=${encodeURIComponent(selectedItem.id)}`}
          className="inline-flex h-[38px] items-center justify-center rounded-full bg-btnPrimary px-[16px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover"
        >
          {t('library_open_in_studio', 'Open in AI Studio')}
        </Link>
        {selectedItem.state === 'DRAFT' && (
          <Link
            href="/approvals"
            className="inline-flex h-[36px] items-center justify-center rounded-full border border-newTableBorder bg-newBgColor px-[16px] text-[13px] font-[500] text-textColor hover:bg-boxHover"
          >
            {t('approvals', 'Approval Center')}
          </Link>
        )}
        {selectedItem.releaseURL && (
          <a
            href={selectedItem.releaseURL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-[36px] items-center justify-center rounded-full border border-newTableBorder bg-newBgColor px-[16px] text-[13px] font-[500] text-btnPrimaryAccent hover:bg-boxHover"
          >
            {t('library_view_published', 'View Published Post →')}
          </a>
        )}
      </div>
    </div>
  ) : undefined;

  return (
    <LibraryWorkspaceShell
      segments={[
        { key: 'content', label: t('library_seg_content', 'Content'), href: '/library', active: true },
        { key: 'media', label: t('library_seg_media', 'Media'), href: '/files', active: false },
        { key: 'research', label: t('library_seg_research', 'Research'), href: '/competitors', active: false },
      ]}
      title={t('nav_content_library', 'Content Library')}
      description={t(
        'library_description',
        'Browse drafts, approval items, scheduled posts, and published content in one workspace.',
      )}
      primaryAction={
        <Link
          href="/studio"
          className="inline-flex h-[40px] items-center rounded-full bg-btnPrimary px-[20px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover transition-colors"
        >
          + {t('library_create_content', 'Create Content')}
        </Link>
      }
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={t('library_search_placeholder', 'Search content...')}
      viewMode={viewMode}
      onViewModeChange={setViewMode}
      listLabel={t('library_view_list', 'List')}
      gridLabel={t('library_view_grid', 'Cards')}
      filters={
        <>
          {(
            [
              ['all', t('all', 'All')],
              ['draft', t('status_draft', 'Draft')],
              ['pending', t('status_pending_approval', 'Pending approval')],
              ['approved', t('status_approved', 'Approved')],
              ['scheduled', t('status_scheduled', 'Scheduled')],
              ['published', t('status_published', 'Published')],
              ['failed', t('status_failed', 'Failed')],
            ] as [StatusFilter, string][]
          ).map(([key, label]) => (
            <M3FilterChip
              key={key}
              label={label}
              selected={statusFilter === key}
              onClick={() => setStatusFilter(key)}
            />
          ))}
        </>
      }
      feedback={
        error ? (
          <M3FeedbackBanner
            tone="error"
            title={t('library_load_failed', 'Could not load content library items.')}
            message={error.message}
            actionLabel={t('retry', 'Retry')}
            onAction={() => {
              void mutate();
            }}
          />
        ) : undefined
      }
      detailPanel={detailPanel}
    >
      {isLoading ? (
        <div className="flex flex-col gap-[10px]">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-[52px] animate-pulse rounded-[12px] border border-newTableBorder bg-newBgColorInner"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={t('library_empty_title', 'No matching content found')}
          description={t(
            'library_empty_desc',
            'Create a new draft in AI Content Studio or clear your active search and status filters.',
          )}
        />
      ) : viewMode === 'list' ? (
        <div className="overflow-x-auto rounded-[16px] border border-newTableBorder bg-newBgColorInner">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-newTableBorder text-[12px] font-[600] text-newTableText">
                <th className="px-[16px] py-[12px] text-start">
                  {t('library_col_name', 'Name')}
                </th>
                <th className="px-[16px] py-[12px] text-start">
                  {t('library_col_status', 'Status')}
                </th>
                <th className="px-[16px] py-[12px] text-start">
                  {t('library_col_updated', 'Updated')}
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const bucket = classifyStatus(item);
                const meta = statusMeta(bucket);
                const active = selectedId === item.id;
                return (
                  <tr
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`border-b border-newTableBorder/70 last:border-b-0 cursor-pointer transition-colors ${
                      active ? 'bg-boxFocused/60' : 'hover:bg-boxHover/60'
                    }`}
                  >
                    <td className="px-[16px] py-[13px] text-[13px] font-[500] text-textColor">
                      <div className="flex items-center gap-[10px] min-w-0">
                        <span className="truncate">
                          {deriveTitle(item.content, untitledLabel)}
                        </span>
                        {item.integration?.name && (
                          <span className="shrink-0 text-[11px] text-newTableText">
                            {item.integration.name}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-[16px] py-[13px] whitespace-nowrap">
                      <M3StatusDot tone={meta.tone} label={meta.label} />
                    </td>
                    <td className="px-[16px] py-[13px] text-[12px] text-newTableText whitespace-nowrap">
                      {formatRelativeDate(
                        item.updatedAt || item.publishDate,
                        todayLabel,
                        yesterdayLabel,
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2">
          {filtered.map((item) => {
            const bucket = classifyStatus(item);
            const meta = statusMeta(bucket);
            const active = selectedId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`flex flex-col items-start gap-[8px] rounded-[16px] border p-[16px] text-start transition-colors cursor-pointer ${
                  active
                    ? 'border-btnPrimary bg-boxFocused/50'
                    : 'border-newTableBorder bg-newBgColorInner hover:bg-boxHover/50'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-[8px]">
                  <M3StatusDot tone={meta.tone} label={meta.label} />
                  <span className="text-[11px] text-newTableText">
                    {formatRelativeDate(
                      item.updatedAt || item.publishDate,
                      todayLabel,
                      yesterdayLabel,
                    )}
                  </span>
                </div>
                <div className="text-[14px] font-[600] text-textColor line-clamp-2">
                  {deriveTitle(item.content, untitledLabel)}
                </div>
                {stripHtml(item.content) !== deriveTitle(item.content, untitledLabel) && (
                  <p className="text-[12px] text-newTableText line-clamp-2">
                    {stripHtml(item.content)}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      )}
    </LibraryWorkspaceShell>
  );
};
