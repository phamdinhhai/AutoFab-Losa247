import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRIVE_FILE_SCOPE } from '@postmill-ai/provider-google-drive';
import type { EncryptionService } from '../../../encryption/encryption.service';
import type { StorageRepository } from './storage.repository';
import { DriveStorageConnectionService } from './drive-storage-connection.service';

const { safeFetch, states } = vi.hoisted(() => ({ safeFetch: vi.fn(), states: new Map<string, string>() }));
vi.mock('../../../dtos/webhooks/safe.fetch', () => ({ safeFetch }));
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
    reserveDriveRoot: vi.fn().mockResolvedValue({ count: 1 }),
    updateHealthCheck: vi.fn().mockResolvedValue(undefined),
  };
  return { repository, service: new DriveStorageConnectionService(repository as unknown as StorageRepository, crypto) };
}

const tokens = { access_token: 'access-token', refresh_token: 'test-grant', token_type: 'Bearer', expires_in: 600, scope: DRIVE_FILE_SCOPE };

beforeEach(() => {
  states.clear();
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

  it('reserves the root ID before writing and does not recreate a previously verified root', async () => {
    const { repository, service } = fixture();
    const credentials = crypto.encrypt(JSON.stringify({ accountId: 'a', email: 'a@example.test', refreshToken: 'test-grant' }));
    const row = { id: 'connection', credentials, bucket: null, lastHealthCheck: null };
    repository.findDriveConnection.mockResolvedValue(row);
    safeFetch.mockResolvedValueOnce(Response.json(tokens))
      .mockResolvedValueOnce(Response.json({ ids: ['stable_root'] }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ id: 'stable_root' }))
      .mockResolvedValueOnce(Response.json({
        id: 'stable_root', mimeType: 'application/vnd.google-apps.folder', name: 'Losa247 Marketing',
        trashed: false, capabilities: { canAddChildren: true },
      }));
    await service.prepareRoot('org-a');
    expect(repository.reserveDriveRoot).toHaveBeenCalledWith('org-a', 'connection', 'stable_root');
    expect(repository.reserveDriveRoot.mock.invocationCallOrder[0]).toBeLessThan(safeFetch.mock.invocationCallOrder[3]);
    expect(repository.updateHealthCheck).toHaveBeenCalledWith('org-a', 'connection', true);

    repository.findDriveConnection.mockResolvedValue({ ...row, bucket: 'stable_root', lastHealthCheck: new Date() });
    safeFetch.mockClear().mockResolvedValueOnce(Response.json(tokens)).mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(service.prepareRoot('org-a')).rejects.toMatchObject({ response: { code: 'DRIVE_ROOT_UNAVAILABLE' } });
    expect(safeFetch).toHaveBeenCalledTimes(2);
  });
});
