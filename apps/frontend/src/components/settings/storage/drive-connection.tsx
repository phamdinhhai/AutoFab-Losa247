'use client';

import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

const connectionPath = '/settings/storage/drive';

interface DriveConnection {
  configured: boolean;
  accountEmail: string | null;
  rootId: string | null;
  lastCheckedAt: string | null;
  needsAttention: boolean;
  healthCode?: string | null;
  managedUploadReady?: boolean;
  rootAccess?: 'UNVERIFIED' | 'WRITABLE' | 'READ_ONLY';
}

declare global {
  interface Window {
    google?: any;
    gapi?: any;
  }
}

export function DriveConnectionCard() {
  const fetch = useFetch();
  const t = useT();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const connection = useSWR<DriveConnection>(connectionPath + '/connection', async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Drive connection status unavailable');
    return response.json();
  });
  const connected = !!connection.data?.accountEmail;
  const healthMessage = connection.data?.rootAccess === 'READ_ONLY'
    ? t('drive_folder_read_only', 'This folder is read-only. Restore write access and check again.')
    : connection.data?.healthCode === 'DRIVE_ROOT_NOT_PRIVATE'
    ? t('drive_folder_not_private', 'Use a private My Drive folder. Check sharing settings and try again.')
    : connection.data?.healthCode === 'DRIVE_PROBE_CLEANUP_UNKNOWN'
    ? t('drive_probe_cleanup_unknown', 'The last test file could not be confirmed removed. Restore access before checking again.')
    : t('drive_root_unavailable', 'The workspace folder needs attention. Check access and try again.');

  async function run(action: 'oauth/start' | 'root/prepare') {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(connectionPath + '/' + action, { method: 'POST' });
      if (!response.ok) throw new Error('Drive request failed');
      if (action === 'oauth/start') {
        const { url } = await response.json();
        if (typeof url !== 'string' || new URL(url).origin !== 'https://accounts.google.com') {
          throw new Error('Invalid OAuth URL');
        }
        window.location.assign(url);
      } else {
        await connection.mutate(await response.json(), { revalidate: false });
      }
    } catch {
      setError(true);
      if (action === 'root/prepare') void connection.mutate();
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  async function openPicker() {
    if (pickerBusy || connection.data?.rootAccess !== 'WRITABLE') return;
    setPickerBusy(true);
    setError(false);
    try {
      const response = await fetch(connectionPath + '/picker/config');
      if (!response.ok) throw new Error('Picker configuration unavailable');
      const config = await response.json();
      await new Promise<void>((resolve, reject) => {
        const finish = () => resolve();
        if (window.google?.picker) return finish();
        const script = document.createElement('script');
        script.src = 'https://apis.google.com/js/api.js';
        script.async = true;
        script.onload = () => window.gapi?.load('picker', { callback: finish }) ?? reject(new Error('Picker unavailable'));
        script.onerror = () => reject(new Error('Picker script unavailable'));
        document.head.appendChild(script);
      });
      const picker = new window.google.picker.PickerBuilder()
        .addView(window.google.picker.ViewId.DOCS)
        .setOAuthToken(config.accessToken)
        .setDeveloperKey(config.developerKey)
        .setAppId(config.appId)
        .setCallback((data: { action?: string; docs?: Array<{ id?: string }> }) => {
          if (data.action === window.google.picker.Action.PICKED) {
            setPickedIds((data.docs ?? []).map((doc) => doc.id).filter((id): id is string => Boolean(id)));
          }
        })
        .build();
      picker.setVisible(true);
    } catch {
      setError(true);
    } finally {
      setPickerBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-newTableBorder bg-newBgColorInner p-4">
      <h3 className="font-semibold">Google Drive</h3>
      {connection.isLoading && <p role="status">{t('loading', 'Loading…')}</p>}
      {(error || connection.error) && <p role="alert" className="text-dangerText">{t('drive_connection_error', 'Could not complete the Google Drive request.')}</p>}
      {connection.data && !connection.data.configured && (
        <p className="text-sm text-newTableText">{t('drive_oauth_unavailable', 'Google Drive connection is not configured on this server.')}</p>
      )}
      {connected && <p className="text-sm">{connection.data?.accountEmail}</p>}
      {connection.data?.rootId && connection.data.lastCheckedAt && (
        <a href={`https://drive.google.com/drive/folders/${encodeURIComponent(connection.data.rootId)}`} target="_blank" rel="noreferrer" className="text-sm underline">
          {t('drive_open_folder', 'Open workspace folder in Drive')}
        </a>
      )}
      {connection.data?.needsAttention && <p role="status">{healthMessage}</p>}
      {connection.data?.lastCheckedAt && (
        <p role="status">{connection.data.managedUploadReady
          ? t('drive_managed_upload_active', 'Studio uploads to Drive are available.')
          : t('drive_folder_checked', 'Folder write and read verified. Media storage is not active yet.')}</p>
      )}
      {connection.data?.configured && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void run('oauth/start')}>
            {connected ? t('drive_reconnect', 'Reconnect Google Drive') : t('drive_connect', 'Connect Google Drive')}
          </Button>
          {connected && <Button secondary disabled={busy} onClick={() => void run('root/prepare')}>
            {connection.data.rootId ? t('drive_check_folder', 'Check folder access') : t('drive_create_folder', 'Create workspace folder')}
          </Button>}
          {connected && connection.data.rootAccess === 'WRITABLE' && (
            <Button secondary disabled={busy || pickerBusy} onClick={() => void openPicker()}>
              {t('drive_open_picker', 'Choose Drive files')}
            </Button>
          )}
        </div>
      )}
      {pickedIds.length > 0 && <p role="status" className="text-sm">{t('drive_picker_selected', 'Selected Drive file IDs')}: {pickedIds.join(', ')}</p>}
    </section>
  );
}

export function DriveConnectionCallback() {
  const fetch = useFetch();
  const t = useT();
  const attempted = useRef(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;
    const query = new URLSearchParams(window.location.search);
    const state = query.get('state');
    const code = query.get('code');
    window.history.replaceState(null, '', window.location.pathname);
    async function complete() {
      if (!state || !code || query.has('error')) throw new Error('Missing Drive authorization');
      const response = await fetch(connectionPath + '/oauth/complete', {
        method: 'POST', body: JSON.stringify({ state, code }),
      });
      if (!response.ok) throw new Error('Drive authorization failed');
      window.location.replace('/settings/storage/providers');
    }
    void complete().catch(() => setFailed(true));
  }, [fetch]);

  return (
    <section className="flex flex-col gap-3 p-4">
      <h1 className="font-semibold">Google Drive</h1>
      {failed ? (
        <>
          <p role="alert">{t('drive_connection_error', 'Could not complete the Google Drive request.')}</p>
          <a href="/settings/storage/providers" className="underline">{t('storage_providers', 'Storage Providers')}</a>
        </>
      ) : <p role="status">{t('drive_connecting', 'Connecting Google Drive…')}</p>}
    </section>
  );
}
