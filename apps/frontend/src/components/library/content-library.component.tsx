'use client';

import { FC, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { isMarketingCoreNavigation } from '../layout/top.menu';
import { ProductionViewsPanel } from './production-views.panel';
import useSWR from 'swr';
import { expandPostsList } from '@postmill-ai/helpers/utils/posts.list.minify';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { useDecisionModal } from '@postmill-ai/frontend/components/layout/new-modal';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { useToaster } from '@postmill-ai/react/toaster/toaster';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { EmptyState } from '@postmill-ai/frontend/components/ui/empty-state';
import {
  M3FeedbackBanner,
  M3FilterChip,
  M3StatusDot,
} from '@postmill-ai/frontend/components/ui/m3-primitives';
import { LibraryWorkspaceShell } from '@postmill-ai/frontend/components/ui/workspace-shells';

interface LibraryPostItem {
  textDraftId?: string;
  id: string;
  content: string;
  group?: string | null;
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

interface LibraryLoadResult {
  items: LibraryPostItem[];
  partialErrors: string[];
  hasMore: boolean;
  totalEstimated: number;
}

type StatusFilter = 'all' | 'draft' | 'pending' | 'approved' | 'rejected' | 'scheduled' | 'published' | 'failed';

const PAGE_LIMIT = 50;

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
  if (item.approvalStatus === 'rejected') return 'rejected';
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
  const searchParams = useSearchParams();
  const rawView = searchParams?.get('view') ?? null;
  const productionView: 'human' | 'ai' | 'hybrid' | null =
    rawView === 'human' || rawView === 'ai' || rawView === 'hybrid' ? rawView : null;
  const textDraftsEnabled = isMarketingCoreNavigation(useUser()?.productProfile);
  const fetch = useFetch();
  const decision = useDecisionModal();
  const permissions = usePermissions();
  const toaster = useToaster();
  const [deleting, setDeleting] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pageDepth, setPageDepth] = useState(1);

  const { data, error, isLoading, mutate } = useSWR<LibraryLoadResult>(
    ['content-library-workspace', pageDepth, textDraftsEnabled],
    async () => {
      const pageIndices = Array.from({ length: pageDepth }, (_, i) => i);
      const [approvalsRes, upcomingPages, publishedPages, textDraftPages] = await Promise.all([
        fetch('/posts/approvals?status=all'),
        Promise.all(
          pageIndices.map((p) => fetch(`/posts/list?state=all&page=${p}&limit=${PAGE_LIMIT}`)),
        ),
        Promise.all(
          pageIndices.map((p) => fetch(`/posts/list?state=published&page=${p}&limit=${PAGE_LIMIT}`)),
        ),
        textDraftsEnabled
          ? Promise.all(pageIndices.map((page) => fetch('/content-drafts?page=' + page)))
          : [],
      ]);

      const allResponses = [approvalsRes, ...upcomingPages, ...publishedPages, ...textDraftPages];
      const failedResponses = allResponses.filter((r) => !r.ok);
      if (failedResponses.length === allResponses.length) {
        const body = await failedResponses[0].json().catch(() => ({}));
        throw new Error(
          body?.message ||
            t('library_load_failed', 'Could not load content library items.'),
        );
      }

      const partialErrors: string[] = [];
      if (!approvalsRes.ok) {
        partialErrors.push(
          `${t('approvals', 'Approval Center')} (HTTP ${approvalsRes.status})`,
        );
      }
      if (upcomingPages.some((r) => !r.ok)) {
        const bad = upcomingPages.find((r) => !r.ok);
        partialErrors.push(
          `${t('status_scheduled', 'Scheduled')} (HTTP ${bad?.status ?? 500})`,
        );
      }
      if (publishedPages.some((r) => !r.ok)) {
        const bad = publishedPages.find((r) => !r.ok);
        partialErrors.push(
          `${t('status_published', 'Published')} (HTTP ${bad?.status ?? 500})`,
        );
      }

      if (textDraftPages.some((page) => !page.ok)) {
        partialErrors.push(t('library_text_drafts_unavailable', 'Text drafts could not be loaded.'));
      }
      const textPages = await Promise.all(textDraftPages.map(async (page) =>
        page.ok ? await page.json() : { items: [], hasMore: false },
      ));

      const approvalsData = approvalsRes.ok
        ? await approvalsRes.json().catch(() => ({ items: [] }))
        : { items: [] };
      const loadPostPage = async (response: Response) =>
        expandPostsList(response.ok ? await response.json() : {});
      const upcomingJsons = await Promise.all(
        upcomingPages.map(loadPostPage),
      );
      const publishedJsons = await Promise.all(
        publishedPages.map(loadPostPage),
      );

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

      for (const page of upcomingJsons) ingest(page?.posts || []);
      for (const page of publishedJsons) ingest(page?.posts || []);
      ingest(approvalsData?.items || []);
      for (const page of textPages) {
        for (const draft of page.items || []) {
          if (typeof draft.id !== 'string' || typeof draft.content !== 'string') continue;
          merged.set('text-draft:' + draft.id, {
            id: 'text-draft:' + draft.id,
            textDraftId: draft.id,
            content: draft.content,
            state: 'DRAFT',
            updatedAt: draft.updatedAt,
          });
        }
      }

      const upcomingTotal = Number(upcomingJsons[0]?.total || 0);
      const publishedTotal = Number(publishedJsons[0]?.total || 0);
      const loadedCapacity = pageDepth * PAGE_LIMIT;
      const hasMore = upcomingTotal > loadedCapacity || publishedTotal > loadedCapacity || Boolean(textPages.at(-1)?.hasMore);

      const sorted = Array.from(merged.values()).sort((a, b) => {
        const timeA = new Date(a.updatedAt || a.publishDate || 0).getTime();
        const timeB = new Date(b.updatedAt || b.publishDate || 0).getTime();
        return timeB - timeA;
      });

      return {
        items: sorted,
        partialErrors,
        hasMore,
        totalEstimated: Math.max(sorted.length, upcomingTotal + publishedTotal),
      };
    },
    { revalidateOnFocus: false },
  );

  const deleteGroup = async (group: string) => {
    const confirmed = await decision.open({
      title: t('library_delete_post_group', 'Delete post group?'),
      description: t('library_delete_post_group_confirm', 'This removes all posts and replies in this group from Losa247.'),
      approveLabel: t('delete', 'Delete'),
      cancelLabel: t('cancel', 'Cancel'),
    });
    if (!confirmed) return;
    setDeleting(true);
    const fallback = t('library_delete_post_failed', 'Could not delete post group.');
    try {
      const response = await fetch(`/posts/${encodeURIComponent(group)}`, { method: 'DELETE' });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || fallback);
      }
      setSelectedId(null);
      await mutate();
      toaster.show(t('library_post_group_deleted', 'Post group deleted.'), 'success');
    } catch (error) {
      toaster.show(error instanceof Error ? error.message : fallback, 'warning');
    } finally {
      setDeleting(false);
    }
  };

  const items = useMemo(() => data?.items || [], [data]);
  const partialErrors = data?.partialErrors || [];
  const hasMore = Boolean(data?.hasMore);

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
      case 'rejected':
        return { tone: 'danger', label: t('approval_rejected', 'Rejected') };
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
        {!selectedItem.textDraftId && permissions.hasPermission('posts', 'create') && (
          <Link href={`/studio?copyPostId=${encodeURIComponent(selectedItem.id)}`}
            className="inline-flex h-[36px] items-center justify-center rounded-full border border-newTableBorder px-[16px] text-[13px]">
            {t('library_duplicate_to_draft', 'Duplicate as draft')}
          </Link>
        )}
        {selectedItem.group && permissions.hasPermission('posts', 'delete') && (
          <Button danger loading={deleting} onClick={() => deleteGroup(selectedItem.group!)}>
            {t('library_delete_post_group_action', 'Delete post group')}
          </Button>
        )}
        {selectedItem.state === 'DRAFT' && (
          <Link
            href={selectedItem.textDraftId
              ? '/studio?draftId=' + encodeURIComponent(selectedItem.textDraftId)
              : '/studio?postId=' + encodeURIComponent(selectedItem.id)}
            className="inline-flex h-[38px] items-center justify-center rounded-full bg-btnPrimary px-[16px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover"
          >
            {t('library_open_in_studio', 'Open in AI Studio')}
          </Link>
        )}
        {!selectedItem.textDraftId && selectedItem.state === 'DRAFT' && (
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

  const segments = textDraftsEnabled
    ? [
        { key: 'content', label: t('library_seg_content', 'Content'), href: '/library', active: productionView === null },
        { key: 'human', label: t('production_tab_human', 'Human Production'), href: '/library?view=human', active: productionView === 'human' },
        { key: 'ai', label: t('production_tab_ai', 'AI Production'), href: '/library?view=ai', active: productionView === 'ai' },
        { key: 'hybrid', label: t('production_tab_hybrid', 'Hybrid Production'), href: '/library?view=hybrid', active: productionView === 'hybrid' },
        { key: 'media', label: t('library_seg_media', 'Media'), href: '/files', active: false },
      ]
    : [
        { key: 'content', label: t('library_seg_content', 'Content'), href: '/library', active: true },
        { key: 'media', label: t('library_seg_media', 'Media'), href: '/files', active: false },
        { key: 'research', label: t('library_seg_research', 'Research'), href: '/competitors', active: false },
      ];

  if (textDraftsEnabled && productionView) {
    return (
      <LibraryWorkspaceShell
        segments={segments}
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
      >
        <ProductionViewsPanel mode={productionView} />
      </LibraryWorkspaceShell>
    );
  }

  return (
    <LibraryWorkspaceShell
      segments={segments}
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
              ['rejected', t('approval_rejected', 'Rejected')],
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
        ) : partialErrors.length > 0 ? (
          <M3FeedbackBanner
            tone="warning"
            title={t('library_partial_failed', 'Some content slices could not be loaded')}
            message={partialErrors.join(' · ')}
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
      ) : (
        <div className="flex flex-col gap-[12px]">
          {viewMode === 'list' ? (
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
                const title = deriveTitle(item.content, untitledLabel);
                const plain = stripHtml(item.content);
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
                      {title}
                    </div>
                    {plain !== title && (
                      <p className="text-[12px] text-newTableText line-clamp-2">
                        {plain}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {hasMore && (
            <div className="flex items-center justify-center pt-[4px]">
              <Button secondary onClick={() => setPageDepth((p) => p + 1)}>
                {t('library_load_more', 'Load more content')}
              </Button>
            </div>
          )}
        </div>
      )}
    </LibraryWorkspaceShell>
  );
};
