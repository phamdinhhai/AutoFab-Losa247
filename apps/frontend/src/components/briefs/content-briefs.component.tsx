'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormProvider, useForm } from 'react-hook-form';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { Input } from '@postmill-ai/react/form/input';
import { Textarea } from '@postmill-ai/react/form/textarea';
import { Select } from '@postmill-ai/react/form/select';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { usePermissions } from '../layout/use-permissions';
import { useBrandsForCompetitors, useCompetitorItem, useCompetitorItems } from '../competitors/use-competitors';
import { PageHeader } from '../ui/page-header';

export interface ContentBrief {
  id: string; title: string; objective: string; instructions: string; brandId: string | null;
  campaignId: string | null;
  evidence: Array<{ itemId: string; sourceId: string | null; canonicalUrl: string | null; title: string | null; content: string; contentHash: string; observedAt: string }>;
}

export function useContentBrief(id: string | null | undefined) {
  const fetch = useFetch();
  return useSWR<ContentBrief>(id ? '/content-briefs/' + encodeURIComponent(id) : null, async (url: string) => {
    const result = await fetch(url);
    if (!result.ok) throw new Error('BRIEF_READ_FAILED');
    return result.json();
  });
}

function useContentBriefList(page: number) {
  const fetch = useFetch();
  return useSWR<{ items: ContentBrief[]; hasMore: boolean }>('/content-briefs?page=' + page, async (url: string) => {
    const result = await fetch(url);
    if (!result.ok) throw new Error('BRIEF_LIST_FAILED');
    return result.json();
  });
}

export function BriefContext({ id }: { id: string }) {
  const t = useT();
  const { data, error, isLoading, mutate } = useContentBrief(id);
  if (error) return <div role="alert">{t('brief_load_failed', 'Could not load the brief.')} <Button secondary onClick={() => mutate()}>{t('retry', 'Retry')}</Button></div>;
  if (isLoading || !data) return <p role="status">{t('loading', 'Loading...')}</p>;
  return <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]" aria-label={t('brief_context', 'Brief context')}>
    <h2 className="font-[600]"><Link href={'/briefs?briefId=' + encodeURIComponent(id)}>{data.title}</Link></h2>
    <p className="whitespace-pre-wrap">{data.objective}</p>
    <p className="whitespace-pre-wrap">{data.instructions}</p>
    <ul className="mt-[8px] space-y-[8px]">
      {data.evidence.map((item) => <li key={item.itemId}>
        <Link className="text-btnPrimaryAccent underline" href={'/competitors?itemId=' + encodeURIComponent(item.itemId)}>{item.title || item.itemId}</Link>
        <p className="text-[12px] text-newTableText">{item.observedAt}</p>
        <details><summary>{t('brief_saved_evidence', 'Saved evidence')}</summary><p className="whitespace-pre-wrap">{item.content}</p></details>
        {item.canonicalUrl && <a className="text-btnPrimaryAccent underline" href={item.canonicalUrl} target="_blank" rel="noreferrer">{t('original_link', 'Original link')}</a>}
      </li>)}
    </ul>
  </section>;
}

export function ContentBriefsComponent() {
  const t = useT();
  const fetch = useFetch();
  const router = useRouter();
  const params = useSearchParams();
  const briefId = params.get('briefId');
  const initialItemId = params.get('itemId');
  const permissions = usePermissions();
  const form = useForm({ defaultValues: { title: '', objective: '', instructions: '', brandId: '' } });
  const { data: brands } = useBrandsForCompetitors();
  const { data: recent, error: researchError } = useCompetitorItems('limit=30');
  const { data: referenced } = useCompetitorItem(initialItemId);
  const [selected, setSelected] = useState<string[]>(initialItemId ? [initialItemId] : []);
  const [page, setPage] = useState(0);
  const { data: list, error: listError, mutate } = useContentBriefList(page);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const intent = useRef<{ payload: string; commandId: string } | null>(null);
  const draftIntent = useRef<{ briefId: string; commandId: string } | null>(null);
  const candidates = new Map((recent?.items ?? []).map((item) => [item.id, item]));
  if (referenced) candidates.set(referenced.id, referenced);
  const create = form.handleSubmit(async (values) => {
    const body = { ...values, brandId: values.brandId || null, itemIds: selected };
    const payload = JSON.stringify(body);
    if (!intent.current || intent.current.payload !== payload) intent.current = { payload, commandId: crypto.randomUUID() };
    setBusy(true); setError(false);
    try {
      const response = await fetch('/content-briefs', { method: 'POST', body: JSON.stringify({ ...body, commandId: intent.current.commandId }) });
      if (!response.ok) throw new Error();
      const brief = await response.json();
      await mutate();
      router.replace('/briefs?briefId=' + encodeURIComponent(brief.id));
    } catch { setError(true); } finally { setBusy(false); }
  });
  const startDraft = async () => {
    if (!briefId) return;
    if (draftIntent.current?.briefId !== briefId) draftIntent.current = { briefId, commandId: crypto.randomUUID() };
    setBusy(true); setError(false);
    try {
      const response = await fetch('/content-briefs/' + encodeURIComponent(briefId) + '/draft', {
        method: 'POST', body: JSON.stringify({ commandId: draftIntent.current.commandId }),
      });
      if (!response.ok) throw new Error();
      const draft = await response.json();
      router.push('/studio?draftId=' + encodeURIComponent(draft.id));
    } catch { setError(true); } finally { setBusy(false); }
  };
  return <div className="flex flex-col gap-[16px] p-[20px]">
    <PageHeader title={t('brief_library', 'Content briefs')} description={t('brief_library_description', 'Keep objectives and saved research together before writing.')} />
    {error && <p role="alert" className="text-dangerText">{t('brief_save_failed', 'Could not save. Your input is preserved. Retry the action.')}</p>}
    {briefId ? <>
      <BriefContext id={briefId} />
      {permissions.hasPermission('posts', 'create') && <Button loading={busy} onClick={startDraft}>{t('brief_start_draft', 'Start content draft')}</Button>}
      <Link href="/briefs" className="text-btnPrimaryAccent underline">{t('brief_new', 'New brief')}</Link>
    </> : permissions.hasPermission('posts', 'create') && <FormProvider {...form}>
      <form onSubmit={create} className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]">
        <Input name="title" label={t('brief_title', 'Brief title')} required maxLength={200} />
        <Textarea name="objective" label={t('brief_objective', 'Objective')} required maxLength={4096} />
        <Textarea name="instructions" label={t('brief_instructions', 'Message, audience, format and required claims')} maxLength={8192} />
        <Select name="brandId" label={t('brand', 'Brand')}><option value="">{t('none', 'None')}</option>{brands?.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</Select>
        <fieldset><legend>{t('brief_evidence', 'Research evidence (up to 20)')}</legend>
          {researchError && <p role="alert">{t('brief_research_failed', 'Could not load research. You can save a manual brief or retry later.')}</p>}
          {[...candidates.values()].map((item) => <label key={item.id} className="flex items-start gap-[8px] py-[4px]">
            <input type="checkbox" checked={selected.includes(item.id)} disabled={!selected.includes(item.id) && selected.length >= 20} onChange={(event) => setSelected((previous) => event.target.checked ? [...previous, item.id] : previous.filter((id) => id !== item.id))} />
            <span>{item.title || item.content.slice(0, 120)}</span>
          </label>)}
        </fieldset>
        <Button type="submit" loading={busy}>{t('brief_save', 'Save brief')}</Button>
      </form>
    </FormProvider>}
    <section aria-label={t('brief_library', 'Content briefs')}>
      {listError && <p role="alert">{t('brief_load_failed', 'Could not load the brief.')} <Button secondary onClick={() => mutate()}>{t('retry', 'Retry')}</Button></p>}
      {!list && !listError && <p role="status">{t('loading', 'Loading...')}</p>}
      {list?.items.length === 0 && <p>{t('brief_empty', 'No saved briefs yet.')}</p>}
      <ul>{list?.items.map((brief) => <li key={brief.id} className="border-b border-newTableBorder py-[12px]"><Link className="text-btnPrimaryAccent underline" href={'/briefs?briefId=' + encodeURIComponent(brief.id)}>{brief.title}</Link><p>{brief.objective}</p></li>)}</ul>
      <div className="mt-[12px] flex gap-[8px]"><Button secondary disabled={page === 0} onClick={() => setPage(page - 1)}>{t('previous', 'Previous')}</Button><Button secondary disabled={!list?.hasMore} onClick={() => setPage(page + 1)}>{t('next', 'Next')}</Button></div>
    </section>
  </div>;
}
