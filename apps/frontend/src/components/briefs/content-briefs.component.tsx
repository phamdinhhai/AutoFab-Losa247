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
import { useCampaigns } from '../campaigns/hooks/campaign.hooks';
import { PageHeader } from '../ui/page-header';
import { StrategyPlanningTabs } from '../campaigns/strategy-planning-tabs';

export interface ContentBrief {
  id: string; title: string; objective: string; instructions: string; brandId: string | null;
  campaignId: string | null;
  evidence: Array<{
    itemId: string;
    sourceId: string | null;
    canonicalUrl: string | null;
    title: string | null;
    content: string;
    contentHash: string;
    observedAt: string;
    kind?: 'RESEARCH' | 'PERFORMANCE_LEARNING';
  }>;
}
interface PlannedBriefItem { plannedItemId: string; title: string; draftId: string | null; }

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
      {data.evidence.map((item) => <li key={item.itemId} className="rounded-[8px] border border-newTableBorder bg-newBgColor p-[10px]">
        <div className="flex flex-wrap items-center gap-[8px]">
          <Link
            className="text-btnPrimaryAccent underline font-[500]"
            href={item.kind === 'PERFORMANCE_LEARNING'
              ? '/approvals?reviewId=' + encodeURIComponent(item.itemId)
              : '/competitors?itemId=' + encodeURIComponent(item.itemId)}
          >
            {item.title || item.itemId}
          </Link>
          {item.kind === 'PERFORMANCE_LEARNING' && (
            <span className="rounded-full bg-btnPrimary/15 px-[8px] py-[2px] text-[11px] font-[600] text-btnPrimaryAccent">
              {t('brief_evidence_learning_badge', 'Performance learning')}
            </span>
          )}
        </div>
        <p className="text-[12px] text-newTableText">{item.observedAt}</p>
        <details><summary>{t('brief_saved_evidence', 'Saved evidence')}</summary><p className="whitespace-pre-wrap text-[13px] mt-[4px]">{item.content}</p></details>
        {item.canonicalUrl && <a className="text-btnPrimaryAccent underline text-[12px]" href={item.canonicalUrl} target="_blank" rel="noreferrer">{t('original_link', 'Original link')}</a>}
      </li>)}
    </ul>
  </section>;
}

function BriefDraftHandoff({ brief }: { brief: ContentBrief }) {
  const t = useT();
  const fetch = useFetch();
  const router = useRouter();
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<PlannedBriefItem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<'conflict' | 'request'>();
  const inFlight = useRef(false);
  const commands = useRef(new Map<string, string>());
  const { data, error, mutate } = useSWR<{ items: PlannedBriefItem[]; hasMore: boolean }>(
    brief.campaignId ? '/campaigns/' + encodeURIComponent(brief.campaignId) + '/planned-items?page=' + page : null,
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('PLAN_ITEMS_FAILED');
      return response.json();
    },
  );
  const options = (data?.items ?? []).filter((item) => !item.draftId);
  if (selection && !options.some((item) => item.plannedItemId === selection.plannedItemId)) options.push(selection);
  const planLabel = t('brief_plan_item', 'Existing planned item');

  function changePage(next: number) {
    setSelection(undefined);
    setFailure(undefined);
    setPage(next);
  }

  async function startDraft() {
    if (inFlight.current || failure === 'conflict') return;
    inFlight.current = true;
    const plannedItemId = selection?.plannedItemId;
    const key = plannedItemId ?? '';
    const commandId = commands.current.get(key) ?? crypto.randomUUID();
    commands.current.set(key, commandId);
    setBusy(true);
    setFailure(undefined);
    try {
      const response = await fetch('/content-briefs/' + encodeURIComponent(brief.id) + '/draft', {
        method: 'POST', body: JSON.stringify({ commandId, ...(plannedItemId && { plannedItemId }) }),
      });
      if (plannedItemId && (response.status === 404 || response.status === 409)) {
        setFailure('conflict');
        void mutate();
        return;
      }
      if (!response.ok) throw new Error('BRIEF_DRAFT_FAILED');
      const draft = await response.json();
      router.push('/studio?draftId=' + encodeURIComponent(draft.id));
    } catch {
      setFailure('request');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <div className="flex flex-col gap-2">
    {brief.campaignId && <>
      <Select disableForm hideErrors name="plannedItemId" label={planLabel} aria-label={planLabel}
        value={selection?.plannedItemId ?? ''} disabled={busy} onChange={(event) => {
          setSelection(options.find((item) => item.plannedItemId === event.target.value));
          setFailure(undefined);
        }}>
        <option value="">{t('brief_standalone_draft', 'Standalone draft')}</option>
        {options.map((item) => <option key={item.plannedItemId} value={item.plannedItemId}>{item.title}</option>)}
      </Select>
      {error && <p role="alert" className="text-dangerText">{t('brief_plan_load_failed', 'Could not load planned items.')} <Button secondary onClick={() => mutate()}>{t('retry', 'Retry')}</Button></p>}
      {(page > 0 || data?.hasMore) && <div className="flex gap-2">
        <Button secondary disabled={busy || page === 0} onClick={() => changePage(page - 1)}>{t('previous', 'Previous')}</Button>
        <Button secondary disabled={busy || !data?.hasMore} onClick={() => changePage(page + 1)}>{t('next', 'Next')}</Button>
      </div>}
    </>}
    {failure && <p role="alert" className="text-dangerText">{failure === 'conflict'
      ? t('brief_plan_conflict', 'This item is no longer available. Choose a different item or start a standalone draft.')
      : t('brief_draft_failed', 'Could not start the draft. Retry the action.')}</p>}
    <Button className="self-start" loading={busy} disabled={failure === 'conflict'} onClick={startDraft}>{t('brief_start_draft', 'Start content draft')}</Button>
  </div>;
}

export function ContentBriefsComponent() {
  const t = useT();
  const fetch = useFetch();
  const router = useRouter();
  const params = useSearchParams();
  const briefId = params.get('briefId');
  const initialItemId = params.get('itemId');
  const permissions = usePermissions();
  const form = useForm({ defaultValues: { title: '', objective: '', instructions: '', brandId: '', campaignId: '' } });
  const { data: brands } = useBrandsForCompetitors();
  const { data: campaigns } = useCampaigns();
  const { data: recent, error: researchError } = useCompetitorItems('limit=30');
  const { data: referenced } = useCompetitorItem(initialItemId);
  const { data: savedBrief } = useContentBrief(briefId);
  const [selected, setSelected] = useState<string[]>(initialItemId ? [initialItemId] : []);
  const [page, setPage] = useState(0);
  const { data: list, error: listError, mutate } = useContentBriefList(page);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const intent = useRef<{ payload: string; commandId: string } | null>(null);
  const campaignLabel = t('campaign', 'Campaign');
  const candidates = new Map((recent?.items ?? []).map((item) => [item.id, item]));
  if (referenced) candidates.set(referenced.id, referenced);
  const create = form.handleSubmit(async (values) => {
    const body = { ...values, brandId: values.brandId || null, campaignId: values.campaignId || null, itemIds: selected };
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
  return <div className="flex flex-col gap-[16px] p-[20px]">
    <StrategyPlanningTabs active="briefs" />
    <PageHeader title={t('brief_library', 'Content briefs')} description={t('brief_library_description', 'Keep objectives and saved research together before writing.')} />
    {error && <p role="alert" className="text-dangerText">{t('brief_save_failed', 'Could not save. Your input is preserved. Retry the action.')}</p>}
    {briefId ? <>
      <BriefContext id={briefId} />
      {savedBrief?.id === briefId && permissions.hasPermission('posts', 'create') && <BriefDraftHandoff key={briefId} brief={savedBrief} />}
      <Link href="/briefs" className="text-btnPrimaryAccent underline">{t('brief_new', 'New brief')}</Link>
    </> : permissions.hasPermission('posts', 'create') && <FormProvider {...form}>
      <form onSubmit={create} className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]">
        <Input name="title" label={t('brief_title', 'Brief title')} required maxLength={200} />
        <Textarea name="objective" label={t('brief_objective', 'Objective')} required maxLength={4096} />
        <Textarea name="instructions" label={t('brief_instructions', 'Message, audience, format and required claims')} maxLength={8192} />
        <Select name="brandId" label={t('brand', 'Brand')}><option value="">{t('none', 'None')}</option>{brands?.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</Select>
        <Select name="campaignId" label={campaignLabel} aria-label={campaignLabel}><option value="">{t('none', 'None')}</option>{campaigns?.filter((campaign) => !campaign.archived).map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}</Select>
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
