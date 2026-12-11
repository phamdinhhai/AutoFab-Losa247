'use client';

import { FormProvider, useForm } from 'react-hook-form';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { Input } from '@postmill-ai/react/form/input';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import type { CompetitorSourceItem } from './use-competitors';

interface SourceFields {
  name: string;
  sourceUrl: string;
  externalSourceId: string;
  syncIntervalMinutes: number;
  accessToken: string;
}

export function SourceEditForm({ source, onSaved }: {
  source: CompetitorSourceItem;
  onSaved: () => Promise<void>;
}) {
  const t = useT();
  const fetch = useFetch();
  const form = useForm<SourceFields>({
    defaultValues: {
      name: source.name,
      sourceUrl: source.sourceUrl || '',
      externalSourceId: source.externalSourceId || '',
      syncIntervalMinutes: source.syncIntervalMinutes ?? 360,
      accessToken: '',
    },
  });
  const canReplaceToken = source.adapterType === 'META_AD_LIBRARY' || source.adapterType === 'FACEBOOK_GRAPH_API';

  const submit = form.handleSubmit(async (fields) => {
    const name = fields.name.trim();
    if (!name) {
      form.setError('name', { message: t('competitors_source_name_required', 'Enter a source name.') });
      return;
    }
    const accessToken = fields.accessToken.trim();
    const sourceUrl = fields.sourceUrl.trim();
    const externalSourceId = fields.externalSourceId.trim();
    const fallback = t('competitors_source_update_failed', 'Could not update source.');
    try {
      const response = await fetch(`/competitors/sources/${encodeURIComponent(source.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          name,
          syncIntervalMinutes: Number(fields.syncIntervalMinutes),
          sourceUrl: sourceUrl !== (source.sourceUrl || '') ? sourceUrl : undefined,
          externalSourceId: externalSourceId !== (source.externalSourceId || '') ? externalSourceId : undefined,
          accessToken: accessToken || undefined,
          tokenExpiresAt: accessToken ? null : undefined,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || fallback);
      }
      await onSaved();
    } catch (error) {
      form.setError('root', { message: error instanceof Error ? error.message : fallback });
    }
  });

  return (
    <FormProvider {...form}>
      <form className="flex flex-col gap-[8px]" onSubmit={submit}>
        <Input name="name" label={t('competitors_source_name', 'Source name')} required />
        <Input name="sourceUrl" label={t('competitors_source_url', 'Source URL')} type="url" />
        <Input name="externalSourceId" label={t('competitors_external_id', 'External source ID')} />
        <Input name="syncIntervalMinutes" label={t('competitors_sync_interval', 'Sync interval (minutes)')}
          type="number" min={15} max={10080} required />
        {canReplaceToken && (
          <Input name="accessToken" label={t('competitors_new_access_token', 'New access token (optional)')}
            type="password" autoComplete="new-password" />
        )}
        {form.formState.errors.root?.message && (
          <p role="alert" className="text-dangerText">{form.formState.errors.root.message}</p>
        )}
        <Button type="submit" loading={form.formState.isSubmitting}>{t('save', 'Save')}</Button>
      </form>
    </FormProvider>
  );
}
