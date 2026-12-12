'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { Button } from '@postmill-ai/react/form/button';
import type { DraftAttachment } from './draft-review-panel';

interface DraftVersion {
  revision: number;
  content: string;
  brandId: string | null;
  campaignId: string | null;
  attachments: DraftAttachment[];
}

export function DraftVersionsPanel({
  draft,
  content,
  canRestore,
  onRestore,
}: {
  draft: { id: string; revision: number };
  content: string;
  canRestore: boolean;
  onRestore: (version: DraftVersion) => void;
}) {
  const t = useT();
  const fetch = useFetch();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const { data, error, isLoading, mutate } = useSWR<{ items: DraftVersion[]; hasMore: boolean }>(
    open ? ['/content-drafts/' + encodeURIComponent(draft.id) + '/versions?page=' + page, draft.revision] : null,
    async ([url]: [string, number]) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    },
  );
  const version = data?.items.find((item) => item.revision === selected);

  return (
    <details
      className="rounded-xl border border-newTableBorder bg-newBgColorInner p-4"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">{t('draft_version_history', 'Draft history')}</summary>
      {isLoading && <p role="status" className="mt-2 text-sm">{t('loading', 'Loading')}</p>}
      {error && (
        <div className="mt-2 flex items-center gap-2">
          <p role="alert" className="text-sm text-dangerText">{t('studio_load_draft_failed', 'Could not load the requested draft.')}</p>
          <Button secondary onClick={() => void mutate()}>{t('retry', 'Retry')}</Button>
        </div>
      )}
      {data && (
        <div className="mt-3 flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {data.items.map((item) => (
              <Button key={item.revision} secondary={selected !== item.revision} onClick={() => setSelected(item.revision)}>
                {t('draft_review_revision', 'Revision {{number}}', { number: item.revision })}
              </Button>
            ))}
          </div>
          {(page > 0 || data.hasMore) && (
            <div className="flex gap-2">
              <Button secondary disabled={page === 0} onClick={() => setPage(page - 1)}>{t('previous', 'Previous')}</Button>
              <Button secondary disabled={!data.hasMore} onClick={() => setPage(page + 1)}>{t('next', 'Next')}</Button>
            </div>
          )}
          {version && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="min-w-0 rounded-lg bg-newBgColor p-3">
                  <h3 className="font-medium">{t('draft_review_revision', 'Revision {{number}}', { number: version.revision })}</h3>
                  <p className="whitespace-pre-wrap break-words">{version.content}</p>
                </div>
                <div className="min-w-0 rounded-lg bg-newBgColor p-3">
                  <h3 className="font-medium">{t('studio_content_canvas', 'Content Editor')}</h3>
                  <p className="whitespace-pre-wrap break-words">{content}</p>
                </div>
              </div>
              <Button secondary disabled={!canRestore || version.revision === draft.revision} onClick={() => onRestore(version)}>
                {t('draft_version_use', 'Restore to editor')}
              </Button>
            </>
          )}
        </div>
      )}
    </details>
  );
}
