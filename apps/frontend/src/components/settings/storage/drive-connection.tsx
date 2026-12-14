'use client';

import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { useDecisionModal } from '@postmill-ai/frontend/components/layout/new-modal';
import { DriveUploadClientError, driveUploadCommandStore, importDriveFile } from '@postmill-ai/frontend/components/media-tools/drive-upload';

const connectionPath = '/settings/storage/drive';

export interface DriveStorageQuota {
  limitBytes: string | null;
  usageBytes: string | null;
  usageInDriveBytes: string | null;
  usageInDriveTrashBytes: string | null;
}

export interface DriveConnection {
  configured: boolean;
  pickerConfigured?: boolean;
  accountEmail: string | null;
  rootId: string | null;
  lastCheckedAt: string | null;
  needsAttention: boolean;
  healthCode?: string | null;
  managedUploadReady?: boolean;
  rootAccess?: 'UNVERIFIED' | 'WRITABLE' | 'READ_ONLY';
  managedFolders?: Record<string, { id: string; name: string }> | null;
  managedFoldersReady?: boolean;
  quota?: DriveStorageQuota | null;
}
export interface PickerDocument { id?: string; name?: string; url?: string; resourceKey?: string }

function formatBytes(value: string | null | undefined): string {
  if (!value) return '—';
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return '—';
  if (num < 1024) return `${num} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let n = num / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  return `${n.toFixed(1)} ${units[i]}`;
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
  const user = useUser();
  const decision = useDecisionModal();
  const inFlight = useRef(false);
  const commands = useRef(driveUploadCommandStore());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [customRootId, setCustomRootId] = useState('');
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
  const healthMessage = connection.data?.healthCode === 'DRIVE_DISCONNECTED'
    ? t('drive_disconnected_notice', 'Google Drive is disconnected. Existing Drive file references remain protected until you reconnect.')
    : connection.data?.healthCode === 'DRIVE_ROOT_RECHECK_REQUIRED'
    ? t('drive_root_recheck_required', 'Google Drive was reconnected. Click "Check folder access" to verify workspace permissions.')
    : connection.data?.rootAccess === 'READ_ONLY'
    ? t('drive_folder_read_only', 'This folder is read-only. Restore write access and check again.')
    : connection.data?.healthCode === 'DRIVE_ROOT_NOT_PRIVATE'
    ? t('drive_folder_not_private', 'Use a private My Drive folder. Check sharing settings and try again.')
    : connection.data?.healthCode === 'DRIVE_PROBE_CLEANUP_UNKNOWN'
    ? t('drive_probe_cleanup_unknown', 'The last test file could not be confirmed removed. Restore access before checking again.')
    : t('drive_root_unavailable', 'The workspace folder needs attention. Check access and try again.');

  async function run(action: 'oauth/start' | 'root/prepare' | 'root/select' | 'folders/initialize' | 'disconnect') {
    if (inFlight.current) return;
    if (action === 'disconnect') {
      const confirmed = await decision.open({
        title: t('drive_disconnect_title', 'Disconnect Google Drive?'),
        description: t(
          'drive_disconnect_desc',
          'This revokes the stored Google Drive token from this workspace. Your files in Google Drive are never deleted, and existing references stay marked unavailable until you reconnect.',
        ),
        approveLabel: t('disconnect', 'Disconnect'),
        cancelLabel: t('cancel', 'Cancel'),
      });
      if (!confirmed) return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(false);
    try {
      const response = action === 'disconnect'
        ? await fetch(connectionPath + '/connection', { method: 'DELETE' })
        : action === 'root/select'
          ? await fetch(connectionPath + '/root/select', {
              method: 'POST',
              body: JSON.stringify({ rootId: customRootId.trim() }),
            })
          : await fetch(connectionPath + '/' + action, { method: 'POST' });
      if (!response.ok) throw new Error('Drive request failed');
      if (action === 'oauth/start') {
        const { url } = await response.json();
        if (typeof url !== 'string' || new URL(url).origin !== 'https://accounts.google.com') {
          throw new Error('Invalid OAuth URL');
        }
        window.location.assign(url);
      } else {
        let nextData: DriveConnection = await response.json();
        if (
          (action === 'root/prepare' || action === 'root/select') &&
          nextData?.rootAccess === 'WRITABLE' &&
          !nextData?.managedFoldersReady
        ) {
          const initRes = await fetch(connectionPath + '/folders/initialize', { method: 'POST' }).catch(() => null);
          if (initRes?.ok) {
            nextData = await initRes.json().catch(() => nextData);
          }
        }
        await connection.mutate(nextData, { revalidate: false });
        if (action === 'root/select') setCustomRootId('');
      }
    } catch {
      setError(true);
      if (action !== 'oauth/start') void connection.mutate();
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Google Drive</h3>
        {connection.data?.configured && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className={`rounded-full px-2 py-0.5 border ${connected ? 'border-positive/40 bg-positive/10 text-positive' : 'border-newTableBorder text-newTableText'}`}>
              1. {t('drive_step_oauth', 'Account')}
            </span>
            <span className={`rounded-full px-2 py-0.5 border ${connection.data.rootAccess === 'WRITABLE' ? 'border-positive/40 bg-positive/10 text-positive' : 'border-newTableBorder text-newTableText'}`}>
              2. {t('drive_step_root', 'Workspace folder')}
            </span>
            <span className={`rounded-full px-2 py-0.5 border ${connection.data.managedFoldersReady && connection.data.managedUploadReady ? 'border-positive/40 bg-positive/10 text-positive' : 'border-newTableBorder text-newTableText'}`}>
              3. {t('drive_step_managed', 'Managed folders & Picker')}
            </span>
          </div>
        )}
      </div>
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
      {connection.data?.quota && (
        <p className="text-xs text-newTableText">
          {t('drive_quota_summary', 'Drive storage: {{used}} / {{limit}}', {
            used: formatBytes(connection.data.quota.usageBytes),
            limit: connection.data.quota.limitBytes ? formatBytes(connection.data.quota.limitBytes) : t('drive_quota_unknown', 'Unknown'),
          })}
        </p>
      )}
      {connection.data?.managedFolders && Object.keys(connection.data.managedFolders).length > 0 && (
        <div className="flex flex-wrap gap-1.5 text-xs text-newTableText">
          {Object.values(connection.data.managedFolders).map((folder) => (
            <span key={folder.id} className="rounded-md border border-newTableBorder bg-newBgColor px-2 py-0.5">
              {folder.name}
            </span>
          ))}
        </div>
      )}
      {connection.data?.configured && connected && !connection.data.rootId && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={customRootId}
            onChange={(event) => setCustomRootId(event.target.value)}
            placeholder={t('drive_custom_root_placeholder', 'Optional existing private My Drive folder ID')}
            className="min-w-[240px] flex-1 rounded-lg border border-newTableBorder bg-newBgColor px-3 py-1.5 text-sm text-textColor"
            maxLength={256}
          />
          <Button secondary disabled={busy || !customRootId.trim()} onClick={() => void run('root/select')}>
            {t('drive_bind_existing_root', 'Use existing private folder')}
          </Button>
        </div>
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
            <Button secondary disabled={busy} onClick={() => void run('folders/initialize')}>
              {connection.data.managedFoldersReady
                ? t('drive_verify_managed_folders', 'Verify managed folders')
                : t('drive_init_managed_folders', 'Initialize managed folders')}
            </Button>
          )}
          {connected && connection.data.managedUploadReady && (
            <Button secondary disabled={busy || pickerBusy} onClick={() => void openPicker()}>
              {t('drive_open_picker', 'Choose Drive files')}
            </Button>
          )}
          {connected && (
            <Button danger disabled={busy} onClick={() => void run('disconnect')}>
              {t('disconnect', 'Disconnect')}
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
