import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRIVE_FILE_SCOPE } from '@postmill-ai/provider-google-drive';
import type { EncryptionService } from '../../../encryption/encryption.service';
import type { StorageRepository } from './storage.repository';
import { DriveStorageConnectionService } from './drive-storage-connection.service';

const { safeFetch, states, acquireLock } = vi.hoisted(() => ({ safeFetch: vi.fn(), acquireLock: vi.fn(), states: new Map<string, string>() }));
vi.mock('../../../dtos/webhooks/safe.fetch', () => ({ safeFetch }));
vi.mock('../../../redis/redis-lock', () => ({
  acquireLockWithOwner: acquireLock,
  releaseLock: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../redis/redis.service', () => ({
  ioRedis: {
    set: async (key: string, value: string) => states.set(key, value),
    getdel: async (key: string) => {
      const value = states.get(key);
      states.delete(key);
      return value ?? null;
    },
  },
}));

const crypto = {
  encrypt: (value: string) => Buffer.from(value).toString('base64'),
  decrypt: (value: string) => Buffer.from(value, 'base64').toString(),
} as EncryptionService;

function fixture() {
  const repository = {
    findDriveConnection: vi.fn().mockResolvedValue(null),
    createDriveConnection: vi.fn().mockResolvedValue({}),
    updateDriveConnection: vi.fn().mockResolvedValue({ count: 1 }),
    reconnectDriveConnection: vi.fn().mockResolvedValue({ count: 1 }),
    disconnectDriveConnection: vi.fn().mockResolvedValue({ count: 1 }),
    reserveDriveRoot: vi.fn().mockResolvedValue({ count: 1 }),
    finishDriveCheck: vi.fn().mockResolvedValue({ count: 1 }),
  };
  return { repository, service: new DriveStorageConnectionService(repository as unknown as StorageRepository, crypto) };
}

const tokens = { access_token: 'access-token', refresh_token: 'test-grant', token_type: 'Bearer', expires_in: 600, scope: DRIVE_FILE_SCOPE };

beforeEach(() => {
  states.clear();
  acquireLock.mockReset().mockResolvedValue('owner');
  safeFetch.mockReset();
  vi.stubEnv('FRONTEND_URL', 'https://studio.example');
  vi.stubEnv('GOOGLE_DRIVE_OAUTH_CLIENT_ID', 'test-client');
  vi.stubEnv('GOOGLE_DRIVE_OAUTH_CLIENT_SECRET', 'test-secret');
  vi.stubEnv('REDIS_URL', 'redis://test');
});
afterEach(() => vi.unstubAllEnvs());

describe('Drive storage setup', () => {
  it('binds single-use OAuth state to the initiating organization and user', async () => {
    const { repository, service } = fixture();
    const url = new URL((await service.start('org-a', 'owner')).url);
    const state = url.searchParams.get('state')!;
    expect(url.searchParams.get('redirect_uri')).toBe('https://studio.example/settings/storage/drive/callback');
    await expect(service.complete('org-b', 'owner', state, 'code')).rejects.toMatchObject({ status: 403 });
    await expect(service.complete('org-a', 'other', state, 'code')).rejects.toMatchObject({ status: 403 });
    expect(safeFetch).not.toHaveBeenCalled();
    safeFetch.mockResolvedValueOnce(Response.json(tokens))
      .mockResolvedValueOnce(Response.json({ user: { permissionId: 'account-a', emailAddress: 'a@example.test' } }));
    await service.complete('org-a', 'owner', state, 'code');
    expect(repository.createDriveConnection).toHaveBeenCalledOnce();
    const [org, encrypted] = repository.createDriveConnection.mock.calls[0];
    expect(org).toBe('org-a');
    expect(encrypted).not.toContain(tokens.refresh_token);
    expect(JSON.parse(crypto.decrypt(encrypted))).toEqual({
      accountId: 'account-a', email: 'a@example.test', refreshToken: 'test-grant',
    });
    await expect(service.complete('org-a', 'owner', state, 'code')).rejects.toMatchObject({ status: 403 });
    expect(safeFetch).toHaveBeenCalledTimes(2);
  });

  it('refuses to replace a previously bound account', async () => {
    const { repository, service } = fixture();
    repository.findDriveConnection.mockResolvedValue({ id: 'connection', credentials: crypto.encrypt(JSON.stringify({ accountId: 'different' })) });
    safeFetch.mockResolvedValueOnce(Response.json(tokens))
      .mockResolvedValueOnce(Response.json({ user: { permissionId: 'account-a', emailAddress: 'a@example.test' } }));
    const state = new URL((await service.start('org-a', 'owner')).url).searchParams.get('state')!;
    await expect(service.complete('org-a', 'owner', state, 'code'))
      .rejects.toMatchObject({ response: { code: 'DRIVE_RECONNECT_WRONG_ACCOUNT' } });
    expect(repository.updateDriveConnection).not.toHaveBeenCalled();
  });

  const credentials = crypto.encrypt(JSON.stringify({ accountId: 'a', email: 'a@example.test', refreshToken: 'test-grant' }));
  const row = { id: 'connection', credentials, bucket: 'stable_root', lastHealthCheck: null };
  const missing = () => new Response(null, { status: 404 });
  const root = (canAddChildren = true, shared = false, ownedByMe = true) => Response.json({
    id: 'stable_root', mimeType: 'application/vnd.google-apps.folder', name: 'Losa247 Marketing',
    trashed: false, shared, ownedByMe, capabilities: { canAddChildren },
  });
  const testFolder = () => Response.json({
    id: 'checks', mimeType: 'application/vnd.google-apps.folder', parents: ['stable_root'],
    trashed: false, capabilities: { canAddChildren: true },
    appProperties: { losa247Purpose: 'storage-probe-folder' },
  });
  const probe = () => Response.json({
    id: 'test_file', mimeType: 'text/plain', parents: ['checks'], trashed: false,
    capabilities: { canDelete: true }, appProperties: { losa247Purpose: 'storage-probe' },
  });
  const content = 'Losa247 Drive storage verification\n';
  const metadata = () => Response.json({
    id: 'test_file', mimeType: 'text/plain', size: String(Buffer.byteLength(content)), version: '1',
    trashed: false, capabilities: { canDownload: true },
  });

  it('coalesces concurrent access refreshes without trusting a changed connection', async () => {
    const { repository, service } = fixture();
    const verifiedGrant = crypto.encrypt(JSON.stringify({
      accountId: 'a', email: 'a@example.test', refreshToken: 'test-grant', verifiedRootId: row.bucket,
    }));
    repository.findDriveConnection.mockResolvedValue({
      ...row, version: 'v1', credentials: verifiedGrant, lastHealthCheck: new Date(),
    });
    safeFetch.mockResolvedValueOnce(Response.json(tokens));
    const access = await Promise.all([
      service.resolveReadGrant('org-a', row.id), service.resolveReadGrant('org-a', row.id),
    ]);
    expect(access).toEqual([
      { accessToken: 'access-token', rootId: row.bucket, version: 'v1' },
      { accessToken: 'access-token', rootId: row.bucket, version: 'v1' },
    ]);
    await service.resolveReadGrant('org-a', row.id);
    expect(safeFetch).toHaveBeenCalledOnce();
    repository.findDriveConnection.mockResolvedValue({
      ...row, version: 'v1', credentials: verifiedGrant, lastHealthCheck: new Date(), lastHealthError: 'DRIVE_ROOT_RECHECK_REQUIRED',
    });
    await expect(service.resolveReadGrant('org-a', row.id)).rejects.toMatchObject({ status: 409 });
    expect(safeFetch).toHaveBeenCalledOnce();
  });

  it('persists IDs before writes, checks actual bytes, and deletes only the private probe', async () => {
    const { repository, service } = fixture();
    repository.findDriveConnection.mockResolvedValue({ ...row, bucket: null });
    safeFetch.mockResolvedValueOnce(Response.json(tokens))
      .mockResolvedValueOnce(Response.json({ ids: ['stable_root'] }))
      .mockResolvedValueOnce(missing())
      .mockResolvedValueOnce(Response.json({ id: 'stable_root' }))
      .mockResolvedValueOnce(root())
      .mockResolvedValueOnce(Response.json({ ids: ['checks'] }))
      .mockResolvedValueOnce(missing())
      .mockResolvedValueOnce(Response.json({ id: 'checks' }))
      .mockResolvedValueOnce(testFolder())
      .mockResolvedValueOnce(Response.json({ ids: ['test_file'] }))
      .mockResolvedValueOnce(missing())
      .mockResolvedValueOnce(Response.json({ id: 'test_file' }))
      .mockResolvedValueOnce(probe())
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(content))
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(probe())
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await service.prepareRoot('org-a');

    expect(repository.reserveDriveRoot).toHaveBeenCalledWith('org-a', 'connection', credentials, 'stable_root');
    expect(repository.reserveDriveRoot.mock.invocationCallOrder[0]).toBeLessThan(safeFetch.mock.invocationCallOrder[3]);
    const pending = JSON.parse(crypto.decrypt(repository.updateDriveConnection.mock.calls[1][3]));
    expect(pending).toMatchObject({ probeFolderId: 'checks', pendingProbeId: 'test_file', probeVerified: false });
    expect(repository.updateDriveConnection.mock.invocationCallOrder[1]).toBeLessThan(safeFetch.mock.invocationCallOrder[11]);
    expect(safeFetch.mock.calls[11][1].body).toContain('"parents":["checks"]');
    const deletes = safeFetch.mock.calls.filter(([, init]) => init?.method === 'DELETE');
    expect(deletes).toHaveLength(1);
    expect(deletes[0][0]).toBe('https://www.googleapis.com/drive/v3/files/test_file?supportsAllDrives=true');
    const [, , , saved, health] = repository.finishDriveCheck.mock.calls[0];
    expect(health).toBeNull();
    expect(JSON.parse(crypto.decrypt(saved))).toMatchObject({ verifiedRootId: 'stable_root', probeFolderId: 'checks' });
    expect(JSON.parse(crypto.decrypt(saved))).not.toHaveProperty('pendingProbeId');
  });

  it('reuses a pending ID after an uncertain create and refuses to remove unmarked files', async () => {
    const { repository, service } = fixture();
    const grant = { ...JSON.parse(crypto.decrypt(credentials)), probeFolderId: 'checks',
      pendingProbeId: 'test_file', probeVerified: false };
    repository.findDriveConnection.mockResolvedValue({ ...row, credentials: crypto.encrypt(JSON.stringify(grant)) });
    safeFetch.mockResolvedValueOnce(Response.json(tokens))
      .mockResolvedValueOnce(root())
      .mockResolvedValueOnce(testFolder())
      .mockResolvedValueOnce(probe())
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(content))
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(Response.json({
        id: 'test_file', mimeType: 'text/plain', parents: ['checks'], trashed: false, capabilities: { canDelete: true },
      }));
    await expect(service.prepareRoot('org-a')).rejects.toMatchObject({ response: { code: 'DRIVE_ROOT_UNAVAILABLE' } });
    expect(safeFetch.mock.calls.filter(([, init]) => ['DELETE', 'POST'].includes(init?.method))).toHaveLength(1); // OAuth only
    const [, , , saved, health] = repository.finishDriveCheck.mock.calls[0];
    expect(health).toBe('DRIVE_ROOT_UNAVAILABLE');
    expect(JSON.parse(crypto.decrypt(saved))).toMatchObject({ pendingProbeId: 'test_file', probeVerified: true });
  });

  it('reports read-only roots and does not recreate an inaccessible checked root', async () => {
    const { repository, service } = fixture();
    repository.findDriveConnection.mockResolvedValue({ ...row, lastHealthCheck: new Date() });
    safeFetch.mockResolvedValueOnce(Response.json(tokens)).mockResolvedValueOnce(root(false));
    await expect(service.prepareRoot('org-a')).rejects.toMatchObject({ response: { code: 'DRIVE_ROOT_READ_ONLY' } });
    expect(repository.finishDriveCheck.mock.calls[0][4]).toBe('DRIVE_ROOT_READ_ONLY');
    expect(safeFetch).toHaveBeenCalledTimes(2);

    safeFetch.mockClear().mockResolvedValueOnce(Response.json(tokens)).mockResolvedValueOnce(missing());
    await expect(service.prepareRoot('org-a')).rejects.toMatchObject({ response: { code: 'DRIVE_ROOT_UNAVAILABLE' } });
    expect(safeFetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['shared', () => root(true, true)],
    ['not owned by the connected account', () => root(true, false, false)],
  ])('does not create probes in a root that is %s', async (_reason, rootResponse) => {
    const { repository, service } = fixture();
    repository.findDriveConnection.mockResolvedValue(row);
    safeFetch.mockResolvedValueOnce(Response.json(tokens)).mockResolvedValueOnce(rootResponse());

    await expect(service.prepareRoot('org-a')).rejects.toMatchObject({ response: { code: 'DRIVE_ROOT_NOT_PRIVATE' } });
    expect(safeFetch).toHaveBeenCalledTimes(2);
    expect(repository.updateDriveConnection).not.toHaveBeenCalled();
  });

  it('holds the verified probe when a missing file makes cleanup ambiguous', async () => {
    const { repository, service } = fixture();
    const grant = { ...JSON.parse(crypto.decrypt(credentials)), probeFolderId: 'checks',
      pendingProbeId: 'test_file', probeVerified: true };
    repository.findDriveConnection.mockResolvedValue({ ...row, credentials: crypto.encrypt(JSON.stringify(grant)) });
    safeFetch.mockResolvedValueOnce(Response.json(tokens))
      .mockResolvedValueOnce(root())
      .mockResolvedValueOnce(testFolder())
      .mockResolvedValueOnce(missing());

    await expect(service.prepareRoot('org-a')).rejects.toMatchObject({ response: { code: 'DRIVE_PROBE_CLEANUP_UNKNOWN' } });
    const [, , , saved, health] = repository.finishDriveCheck.mock.calls[0];
    expect(health).toBe('DRIVE_PROBE_CLEANUP_UNKNOWN');
    expect(JSON.parse(crypto.decrypt(saved))).toEqual(grant);
    expect(safeFetch).toHaveBeenCalledTimes(4);
  });

  it('does not promote the previous metadata-only health check to write verification', async () => {
    const { repository, service } = fixture();
    repository.findDriveConnection.mockResolvedValue({ ...row, lastHealthCheck: new Date() });
    expect(await service.status('org-a')).toMatchObject({ rootAccess: 'UNVERIFIED', lastCheckedAt: null, storageActive: false });
  });

  it('returns short-lived Picker configuration only for a verified root', async () => {
    const { repository, service } = fixture();
    vi.stubEnv('GOOGLE_DRIVE_PICKER_API_KEY', 'browser-key');
    vi.stubEnv('GOOGLE_DRIVE_PICKER_APP_ID', '1234567890');
    repository.findDriveConnection.mockResolvedValue({
      ...row, version: 'v1', lastHealthCheck: new Date(),
      credentials: crypto.encrypt(JSON.stringify({ ...JSON.parse(crypto.decrypt(credentials)), verifiedRootId: row.bucket })),
    });
    safeFetch.mockResolvedValueOnce(Response.json(tokens));

    const config = await service.pickerConfig('org-a');
    expect(config).toEqual({
      accessToken: 'access-token', developerKey: 'browser-key', appId: '1234567890', rootId: row.bucket,
    });
    expect(JSON.stringify(config)).not.toContain('refreshToken');
  });

  it('initializes all 6 managed folders idempotently and stores storage quota', async () => {
    const { repository, service } = fixture();
    const verifiedGrant = crypto.encrypt(JSON.stringify({
      accountId: 'a', email: 'a@example.test', refreshToken: 'test-grant', verifiedRootId: row.bucket,
    }));
    repository.findDriveConnection.mockResolvedValue({
      ...row, version: 'v1', credentials: verifiedGrant, lastHealthCheck: new Date(),
    });
    safeFetch.mockResolvedValueOnce(Response.json(tokens));
    const specs = [
      ['brandKnowledge', '01_Brand_Knowledge'],
      ['research', '02_Research'],
      ['assets', '03_Assets'],
      ['campaigns', '04_Campaigns'],
      ['exports', '05_Exports'],
      ['systemReceipts', '99_System_Receipts'],
    ];
    for (const [key, name] of specs) {
      const folderId = `fld_${key}`;
      safeFetch
        .mockResolvedValueOnce(Response.json({ ids: [folderId] }))
        .mockResolvedValueOnce(missing())
        .mockResolvedValueOnce(Response.json({ id: folderId }))
        .mockResolvedValueOnce(Response.json({
          id: folderId, name, mimeType: 'application/vnd.google-apps.folder',
          parents: [row.bucket], trashed: false, capabilities: { canAddChildren: true },
          appProperties: { losa247Purpose: 'managed-folder', losa247FolderKey: key },
        }));
    }
    safeFetch.mockResolvedValueOnce(Response.json({
      storageQuota: { limit: '16106127360', usage: '1048576', usageInDrive: '524288', usageInDriveTrash: '0' },
    }));

    await service.initializeManagedFolders('org-a');
    expect(repository.updateDriveConnection).toHaveBeenCalled();
    const lastSaved = JSON.parse(crypto.decrypt(repository.updateDriveConnection.mock.calls.at(-1)![3]));
    expect(Object.keys(lastSaved.managedFolders)).toHaveLength(6);
    expect(lastSaved.quota).toEqual({
      limitBytes: '16106127360',
      usageBytes: '1048576',
      usageInDriveBytes: '524288',
      usageInDriveTrashBytes: '0',
    });
  });

  it('disconnects stored credentials without deleting customer root reference and permits reconnect', async () => {
    const { repository, service } = fixture();
    repository.findDriveConnection.mockResolvedValueOnce(row);
    repository.findDriveConnection.mockResolvedValueOnce({
      ...row, credentials: null, lastHealthError: 'DRIVE_DISCONNECTED',
    });
    const statusAfterDisconnect = await service.disconnect('org-a');
    expect(repository.disconnectDriveConnection).toHaveBeenCalledWith('org-a', row.id, credentials);
    expect(statusAfterDisconnect.accountEmail).toBeNull();
    expect(statusAfterDisconnect.healthCode).toBe('DRIVE_DISCONNECTED');

    const state = new URL((await service.start('org-a', 'owner')).url).searchParams.get('state')!;
    repository.findDriveConnection.mockResolvedValueOnce({
      ...row, credentials: null, lastHealthError: 'DRIVE_DISCONNECTED',
    });
    repository.findDriveConnection.mockResolvedValueOnce({
      ...row, lastHealthError: 'DRIVE_ROOT_RECHECK_REQUIRED',
    });
    safeFetch.mockResolvedValueOnce(Response.json(tokens))
      .mockResolvedValueOnce(Response.json({ user: { permissionId: 'a', emailAddress: 'a@example.test' } }));
    await service.complete('org-a', 'owner', state, 'code');
    expect(repository.reconnectDriveConnection).toHaveBeenCalledOnce();
  });
});
