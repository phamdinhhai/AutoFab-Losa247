'use client';

import { useCallback, useState } from 'react';
import useSWR from 'swr';
import dayjs from 'dayjs';
import { FormProvider, useForm } from 'react-hook-form';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { Input } from '@postmill-ai/react/form/input';
import { Textarea } from '@postmill-ai/react/form/textarea';
import { Select } from '@postmill-ai/react/form/select';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useModals } from '@postmill-ai/frontend/components/layout/new-modal';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { DataTable } from '@postmill-ai/frontend/components/ui/data-table';
import { useBrands } from './use-brands';

interface KnowledgeEntry {
  id: string;
  kind: string;
  title: string;
  content: string;
  source: string;
  status: string;
  revision: number;
  validFrom: string | null;
  expiresAt: string | null;
}

const useKnowledge = (brandId?: string, query = '', page = 0) => {
  const fetch = useFetch();
  const user = useUser();
  const endpoint = `/brands/${encodeURIComponent(brandId || '')}/knowledge?q=${encodeURIComponent(query)}&offset=${page * 20}`;
  const load = useCallback(async () => {
    const response = await fetch(endpoint);
    if (!response.ok) throw new Error('KNOWLEDGE_LOAD_FAILED');
    return response.json();
  }, [fetch, endpoint]);
  return useSWR<{ items: KnowledgeEntry[]; total: number }>(brandId ? ['brand-knowledge', user?.orgId, endpoint] : null, load);
};

const kindLabels = {
  fact: ['knowledge_kind_fact', 'Fact'], faq: ['knowledge_kind_faq', 'FAQ'],
  policy: ['knowledge_kind_policy', 'Policy'], offer: ['knowledge_kind_offer', 'Product / offer'],
  persona: ['knowledge_kind_persona', 'Audience persona'], case_study: ['knowledge_kind_case', 'Case study'],
} as const;
const statusLabels = {
  unverified: ['knowledge_status_unverified', 'Unverified'], verified: ['knowledge_status_verified', 'Verified'],
  disabled: ['knowledge_status_disabled', 'Disabled'],
} as const;

export function KnowledgeForm({ brandId, entry, onSaved }: { brandId: string; entry?: KnowledgeEntry; onSaved: () => void }) {
  const t = useT();
  const fetch = useFetch();
  const { closeCurrent } = useModals();
  const [commandId] = useState(() => crypto.randomUUID());
  const [failure, setFailure] = useState('');
  const form = useForm({ defaultValues: {
    kind: entry?.kind ?? 'fact', title: entry?.title ?? '', content: entry?.content ?? '', source: entry?.source ?? '',
    status: entry?.status ?? 'unverified',
    validFrom: entry?.validFrom ? dayjs(entry.validFrom).format('YYYY-MM-DDTHH:mm') : '',
    expiresAt: entry?.expiresAt ? dayjs(entry.expiresAt).format('YYYY-MM-DDTHH:mm') : '',
  } });
  const save = form.handleSubmit(async (values) => {
    setFailure('');
    try {
      const response = await fetch(`/brands/${encodeURIComponent(brandId)}/knowledge${entry ? `/${entry.id}` : ''}`, {
        method: entry ? 'PUT' : 'POST', body: JSON.stringify({
          ...values, validFrom: values.validFrom ? dayjs(values.validFrom).toISOString() : null,
          expiresAt: values.expiresAt ? dayjs(values.expiresAt).toISOString() : null,
          ...(entry ? { revision: entry.revision } : { commandId }),
        }),
      });
      if (!response.ok) {
        setFailure(response.status === 409 ? t('knowledge_conflict', 'A newer version exists. Your input is preserved; reopen the latest version before saving.') : t('knowledge_save_failed', 'Could not save. Check the source and validity dates, then try again.'));
        return;
      }
      closeCurrent();
      onSaved();
    } catch {
      setFailure(t('knowledge_save_failed', 'Could not save. Check the source and validity dates, then try again.'));
    }
  });
  return <FormProvider {...form}><form onSubmit={save} className="flex flex-col gap-3">
    <Input name="title" label={t('knowledge_title', 'Title')} aria-label={t('knowledge_title', 'Title')} required maxLength={200} />
    <Select name="kind" label={t('knowledge_kind', 'Content type')} aria-label={t('knowledge_kind', 'Content type')}>
      {Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{t(...label)}</option>)}
    </Select>
    <Textarea name="content" label={t('knowledge_content', 'Knowledge content')} aria-label={t('knowledge_content', 'Knowledge content')} required maxLength={12000} />
    <Input name="source" label={t('knowledge_source', 'Source or evidence')} aria-label={t('knowledge_source', 'Source or evidence')} required maxLength={2000} />
    <Select name="status" label={t('knowledge_status', 'Verification status')} aria-label={t('knowledge_status', 'Verification status')}>
      {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{t(...label)}</option>)}
    </Select>
    <div className="grid grid-cols-2 mobile:grid-cols-1 gap-3">
      <Input type="datetime-local" name="validFrom" label={t('knowledge_valid_from', 'Valid from')} aria-label={t('knowledge_valid_from', 'Valid from')} />
      <Input type="datetime-local" name="expiresAt" label={t('knowledge_expires', 'Expires at')} aria-label={t('knowledge_expires', 'Expires at')} />
    </div>
    {failure && <p role="alert" className="text-dangerText">{failure}</p>}
    <Button type="submit" loading={form.formState.isSubmitting}>{t('knowledge_save', 'Save knowledge')}</Button>
  </form></FormProvider>;
}

function KnowledgeHistory({ brandId, entry }: { brandId: string; entry: KnowledgeEntry }) {
  const fetch = useFetch();
  const t = useT();
  const user = useUser();
  const load = useCallback(async () => {
    const response = await fetch(`/brands/${encodeURIComponent(brandId)}/knowledge/${entry.id}/history`);
    if (!response.ok) throw new Error('KNOWLEDGE_HISTORY_FAILED');
    return response.json();
  }, [fetch, brandId, entry.id]);
  const { data, error, isLoading, mutate } = useSWR<Array<{ id: string; revision: number; snapshot: KnowledgeEntry }>>(['knowledge-history', user?.orgId, brandId, entry.id], load);
  return <DataTable columns={[
    { key: 'revision', header: t('knowledge_revision', 'Version'), render: (row) => row.revision },
    { key: 'material', header: t('knowledge_content', 'Knowledge content'), render: (row) => <div className="whitespace-pre-wrap"><strong>{row.snapshot.title}</strong><p>{row.snapshot.content}</p><p>{row.snapshot.source}</p></div> },
  ]} data={data ?? []} keyExtractor={(row) => row.id} loading={isLoading} error={error} onRetry={() => mutate()} />;
}

export function MarketingKnowledge({ brandId: fixedBrandId }: { brandId?: string }) {
  const t = useT();
  const modals = useModals();
  const permissions = usePermissions();
  const brands = useBrands();
  const [selectedBrandId, setSelectedBrandId] = useState('');
  const brandId = fixedBrandId || selectedBrandId || brands.data?.[0]?.id;
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const { data, error, isLoading, mutate } = useKnowledge(brandId, query, page);
  const canEdit = permissions.isResolved && permissions.hasPermission('brands', 'update');
  const edit = (entry?: KnowledgeEntry) => {
    if (!brandId) return;
    modals.openModal({
      title: t('knowledge_edit', 'Knowledge entry'),
      size: 700,
      askClose: true,
      children: <KnowledgeForm brandId={brandId} entry={entry} onSaved={() => { void mutate(); }} />,
    });
  };
  return <section className="flex flex-col gap-4" aria-label={t('knowledge_library', 'Knowledge library')}>
    <h2 className="text-xl font-semibold">{t('knowledge_library', 'Knowledge library')}</h2>
    <p className="text-newTableText">{t('knowledge_context_policy', 'Only verified, active knowledge within its validity period is used as AI context. You can manage knowledge without an AI connection.')}</p>
    {!fixedBrandId && <Select disableForm name="knowledgeBrand" label={t('knowledge_brand', 'Brand')} aria-label={t('knowledge_brand', 'Brand')} value={brandId ?? ''} onChange={(event) => { setSelectedBrandId(event.target.value); setPage(0); }}>
      {(brands.data ?? []).map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
    </Select>}
    <div className="flex gap-3 items-center mobile:flex-col mobile:items-stretch">
      <Input disableForm name="knowledgeSearch" label={t('knowledge_search', 'Search knowledge')} aria-label={t('knowledge_search', 'Search knowledge')} value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} maxLength={200} />
      {canEdit && brandId && <Button onClick={() => edit()}>{t('knowledge_add', 'Add knowledge')}</Button>}
    </div>
    <DataTable<KnowledgeEntry> data={data?.items ?? []} loading={isLoading || brands.isLoading} error={error || brands.error} onRetry={() => { mutate(); brands.mutate(); }} keyExtractor={(row) => row.id}
      page={page} total={data?.total ?? 0} limit={20} onPageChange={setPage}
      emptyState={{ title: t('knowledge_empty', 'No knowledge entries'), description: t('knowledge_empty_hint', 'Select a brand and add facts, offers or policies with their original sources.') }}
      columns={[
        { key: 'title', header: t('knowledge_title', 'Title'), render: (row) => <div><strong>{row.title}</strong><p className="text-newTableText whitespace-pre-wrap">{row.content.slice(0, 240)}</p><p className="break-all text-newTableText">{row.source}</p></div> },
        { key: 'status', header: t('knowledge_status', 'Verification status'), render: (row) => <span>{row.expiresAt && dayjs(row.expiresAt).isBefore(dayjs()) ? t('knowledge_expired', 'Expired') : row.validFrom && dayjs(row.validFrom).isAfter(dayjs()) ? t('knowledge_future', 'Not yet valid') : t(...(statusLabels[row.status as keyof typeof statusLabels] ?? statusLabels.unverified))}</span> },
        { key: 'revision', header: t('knowledge_revision', 'Version'), render: (row) => row.revision },
        { key: 'actions', header: t('actions', 'Actions'), render: (row) => <div className="flex flex-wrap gap-2">{canEdit && <Button secondary onClick={() => edit(row)}>{t('edit', 'Edit')}</Button>}<Button secondary onClick={() => modals.openModal({ title: row.title, size: 750, children: <KnowledgeHistory brandId={brandId!} entry={row} /> })}>{t('knowledge_history', 'Version history')}</Button></div> },
      ]} />
  </section>;
}
