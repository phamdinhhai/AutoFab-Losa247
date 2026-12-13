'use client';

import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { DriveUploadClientError, driveUploadCommandStore, importDriveFile } from '@postmill-ai/frontend/components/media-tools/drive-upload';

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
interface PickerDocument { id?: string; name?: string; url?: string; resourceKey?: string }

declare global {
  interface Window {
    google?: any;
    gapi?: any;
  }
}

export function DriveConnectionCard() {
  const fetch = useFetch();
  const t = useT();
  const user = useUser();
  const inFlight = useRef(false);
  const commands = useRef(driveUploadCommandStore());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [pickedDocuments, setPickedDocuments] = useState<PickerDocument[]>([]);
  const [importing, setImporting] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<Record<string, string>>({});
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
    if (pickerBusy || !connection.data?.managedUploadReady) return;
    setPickerBusy(true);
    setError(false);
    try {
      const response = await fetch(connectionPath + '/picker/config');
      if (!response.ok) throw new Error('Picker configuration unavailable');
      const config = await response.json();
      await new Promise<void>((resolve, reject) => {
        if (window.google?.picker) {
          resolve();
          return;
        }
        const script = document.createElement('script');
        const timer = window.setTimeout(() => fail(), 15_000);
        function fail() {
          window.clearTimeout(timer);
          script.remove();
          reject(new Error('Picker unavailable'));
        }
        script.src = 'https://apis.google.com/js/api.js';
        script.async = true;
        script.onload = () => {
          if (!window.gapi?.load) {
            fail();
            return;
          }
          window.gapi.load('picker', { callback: () => {
            if (!window.google?.picker) {
              fail();
              return;
            }
            window.clearTimeout(timer);
            resolve();
          } });
        };
        script.onerror = fail;
        document.head.appendChild(script);
      });
      const picker = new window.google.picker.PickerBuilder()
        .addView(window.google.picker.ViewId.DOCS)
        .setOAuthToken(config.accessToken)
        .setDeveloperKey(config.developerKey)
        .setAppId(config.appId)
        .setCallback((data: { action?: string; docs?: PickerDocument[] }) => {
          if (data.action === window.google.picker.Action.PICKED) {
            setPickedDocuments(data.docs ?? []);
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

  async function importPicked(document: PickerDocument) {
    const fileId = document.id;
    if (!fileId || importing || !connection.data?.managedUploadReady) return;
    setImporting(fileId);
    setImportStatus((current) => ({ ...current, [fileId]: t('drive_picker_importing', 'Importing…') }));
    try {
      const link = new URL('https://drive.google.com/open');
      link.searchParams.set('id', fileId);
      let resourceKey = document.resourceKey;
      if (!resourceKey && document.url) {
        try {
          const sourceUrl = new URL(document.url);
          if (sourceUrl.protocol === 'https:' && /(^|\.)google\.com$/i.test(sourceUrl.hostname)) {
            resourceKey = sourceUrl.searchParams.get('resourcekey') || undefined;
          }
        } catch {
          resourceKey = undefined;
        }
      }
      if (resourceKey) link.searchParams.set('resourcekey', resourceKey);
      const scope = JSON.stringify([user?.orgId, user?.id, 'picker']);
      await importDriveFile(fetch, link.href, document.name || fileId, scope, commands.current, new AbortController().signal);
      setImportStatus((current) => ({ ...current, [fileId]: t('drive_picker_import_verified', 'Managed copy verified') }));
    } catch (error) {
      const status = error instanceof DriveUploadClientError && error.kind === 'pending'
        ? t('drive_picker_import_pending', 'Import pending reconciliation')
        : t('drive_picker_import_failed', 'Import failed. Check access and retry.');
      setImportStatus((current) => ({ ...current, [fileId]: status }));
    } finally {
      setImporting(null);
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
          {connected && connection.data.managedUploadReady && (
            <Button secondary disabled={busy || pickerBusy} onClick={() => void openPicker()}>
              {t('drive_open_picker', 'Choose Drive files')}
            </Button>
          )}
        </div>
      )}
      {pickedDocuments.length > 0 && <div className="flex flex-col gap-2">
        <p className="text-sm">{t('drive_picker_selected', 'Selected Drive files')}</p>
        {pickedDocuments.map((document) => document.id && <div key={document.id} className="flex flex-wrap items-center gap-2 text-sm">
          <span>{document.name || document.id}</span>
          <Button secondary disabled={Boolean(importing) || !connection.data?.managedUploadReady} onClick={() => void importPicked(document)}>{t('drive_import_selected', 'Import managed copy')}</Button>
          {importStatus[document.id] && <span role="status">{importStatus[document.id]}</span>}
        </div>)}
      </div>}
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
