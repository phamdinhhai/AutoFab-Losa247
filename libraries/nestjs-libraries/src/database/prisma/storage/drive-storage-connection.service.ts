import { ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  DriveOAuth,
  DriveResumableUpload,
  DriveSource,
  DriveSourceError,
  MANAGED_DRIVE_FOLDERS,
  type DriveStorageQuota,
  type ManagedDriveFolderKey,
  parseUrl,
} from '@postmill-ai/provider-google-drive';
import { safeFetch } from '../../../dtos/webhooks/safe.fetch';
import { isDriveManagedUploadEnabled } from './drive-managed-rollout';
import { EncryptionService } from '../../../encryption/encryption.service';
import { ioRedis } from '../../../redis/redis.service';
import { acquireLockWithOwner, releaseLock } from '../../../redis/redis-lock';
import { StorageRepository } from './storage.repository';

const driveFetch = (url: URL | string, init?: RequestInit) => safeFetch(String(url), init);
const oauthStateKey = (org: string, user: string, state: string) => `drive:oauth:${org}:${user}:${state}`;

type CurrentAccess = { accessToken: string; rootId: string; version: string };
type CachedAccess = { expiresAt: number; connectionCredentials: string; value: CurrentAccess };

interface Grant {
  accountId: string;
  email: string;
  refreshToken: string;
  probeFolderId?: string;
  pendingProbeId?: string;
  probeVerified?: boolean;
  verifiedRootId?: string;
  managedFolders?: Partial<Record<ManagedDriveFolderKey, { id: string; name: string }>>;
  quota?: DriveStorageQuota | null;
}

@Injectable()
export class DriveStorageConnectionService {
  private readonly cachedAccess = new Map<string, CachedAccess>();
  private readonly activeRefreshes = new Map<string, Promise<CurrentAccess>>();

  constructor(private readonly storage: StorageRepository, private readonly crypto: EncryptionService) {}

  private clientConfig() {
    const clientId = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_SECRET;
    const frontend = parseUrl(process.env.FRONTEND_URL || '');
    if (!clientId || !clientSecret || frontend?.protocol !== 'https:' || frontend.username || frontend.password) return null;
    return { clientId, clientSecret, redirectUri: new URL('/settings/storage/drive/callback', frontend).href };
  }

  private oauth() {
    const client = this.clientConfig();
    if (!client || !process.env.REDIS_URL) throw new ServiceUnavailableException({ code: 'DRIVE_OAUTH_NOT_CONFIGURED' });
    return new DriveOAuth(driveFetch, client);
  }

  private grant(encrypted: string): Grant {
    return JSON.parse(this.crypto.decrypt(encrypted)) as Grant;
  }

  async status(org: string) {
    const row = await this.storage.findDriveConnection(org);
    const grant = row?.credentials ? this.grant(row.credentials) : null;
    const verified = !!row?.bucket && grant?.verifiedRootId === row.bucket && !row.lastHealthError;
    const managedFolders = grant?.managedFolders ?? null;
    const managedFoldersReady = Boolean(
      verified &&
      managedFolders &&
      MANAGED_DRIVE_FOLDERS.every(({ key }) => Boolean(managedFolders[key]?.id)),
    );
    return {
      configured: !!this.clientConfig() && !!process.env.REDIS_URL,
      pickerConfigured: Boolean(process.env.GOOGLE_DRIVE_PICKER_API_KEY && process.env.GOOGLE_DRIVE_PICKER_APP_ID),
      accountEmail: grant?.email ?? null,
      rootId: row?.bucket ?? null,
      lastCheckedAt: verified ? row?.lastHealthCheck ?? null : null,
      needsAttention: !!row?.lastHealthError,
      healthCode: row?.lastHealthError ?? null,
      rootAccess: verified ? 'WRITABLE' : row?.lastHealthError === 'DRIVE_ROOT_READ_ONLY' ? 'READ_ONLY' : 'UNVERIFIED',
      storageActive: false,
      managedUploadReady: verified && !!this.clientConfig() && !!process.env.REDIS_URL &&
        isDriveManagedUploadEnabled(org),
      managedFolders,
      managedFoldersReady,
      quota: grant?.quota ?? null,
    };
  }

  async start(org: string, user: string) {
    const { url, state, verifier } = this.oauth().start();
    await ioRedis.set(oauthStateKey(org, user, state), this.crypto.encrypt(verifier), 'EX', 600);
    return { url };
  }

  async complete(org: string, user: string, state: string, code: string) {
    const oauth = this.oauth();
    const verifier = await ioRedis.getdel(oauthStateKey(org, user, state));
    if (!verifier) throw new ForbiddenException({ code: 'DRIVE_OAUTH_STATE_INVALID' });
    const grant = await this.exchangeGrant(oauth, code, verifier);
    const row = await this.storage.findDriveConnection(org);
    if (row?.credentials) {
      const previous = this.grant(row.credentials);
      if (previous.accountId !== grant.accountId) {
        throw new ConflictException({ code: 'DRIVE_RECONNECT_WRONG_ACCOUNT' });
      }
      const encrypted = this.crypto.encrypt(JSON.stringify({ ...previous, ...grant, verifiedRootId: undefined }));
      const updated = await this.storage.updateDriveConnection(org, row.id, row.credentials, encrypted, !!row.bucket);
      if (!updated.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
    } else if (!row) {
      try {
        await this.storage.createDriveConnection(org, this.crypto.encrypt(JSON.stringify(grant)));
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
        }
        throw error;
      }
    } else if (row && !row.credentials) {
      const encrypted = this.crypto.encrypt(JSON.stringify(grant));
      const updated = await this.storage.reconnectDriveConnection(org, row.id, encrypted, !!row.bucket);
      if (!updated.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
      this.cachedAccess.delete(row.id);
    } else {
      throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
    }
    return this.status(org);
  }

  private async exchangeGrant(oauth: DriveOAuth, code: string, verifier: string): Promise<Grant> {
    try {
      const tokens = await oauth.exchange(code, this.crypto.decrypt(verifier));
      const account = await new DriveSource(driveFetch, tokens.accessToken).account(AbortSignal.timeout(15_000));
      return { accountId: account.id, email: account.email, refreshToken: tokens.refreshToken };
    } catch {
      throw new ServiceUnavailableException({ code: 'DRIVE_OAUTH_EXCHANGE_FAILED' });
    }
  }

  async resolveManagedUploadGrant(org: string) {
    const row = await this.storage.findDriveConnection(org);
    if (!row) throw new ConflictException({ code: 'DRIVE_ROOT_UNAVAILABLE' });
    return { connectionId: row.id, ...await this.resolveReadGrant(org, row.id) };
  }

  async pickerConfig(org: string) {
    const developerKey = process.env.GOOGLE_DRIVE_PICKER_API_KEY;
    const appId = process.env.GOOGLE_DRIVE_PICKER_APP_ID;
    if (!developerKey || !appId) throw new ServiceUnavailableException({ code: 'DRIVE_PICKER_NOT_CONFIGURED' });
    const { accessToken, rootId } = await this.resolveReadGrant(org, (await this.storage.findDriveConnection(org))?.id ?? '');
    return { accessToken, developerKey, appId, rootId };
  }

  async resolveReadGrant(org: string, connectionId: string) {
    const row = await this.storage.findDriveConnection(org);
    if (!row?.credentials || row.id !== connectionId || !row.bucket || !row.lastHealthCheck || row.lastHealthError) {
      throw new ConflictException({ code: 'DRIVE_ROOT_UNAVAILABLE' });
    }
    const grant = this.grant(row.credentials);
    if (grant.verifiedRootId !== row.bucket) throw new ConflictException({ code: 'DRIVE_ROOT_UNAVAILABLE' });

    const cached = this.cachedAccess.get(row.id);
    if (cached && cached.expiresAt > Date.now() && cached.connectionCredentials === row.credentials &&
        cached.value.rootId === row.bucket && cached.value.version === row.version) return cached.value;

    // The scope includes the encrypted credential version so a reconnect never
    // joins an older refresh. Mutating token rotation still uses DB CAS.
    const refreshKey = JSON.stringify([org, row.id, row.bucket, row.version, row.credentials]);
    const pending = this.activeRefreshes.get(refreshKey);
    if (pending) return pending;
    const operation = this.refreshAccess({
      org, id: row.id, version: row.version, rootId: row.bucket, credentials: row.credentials, grant,
    });
    this.activeRefreshes.set(refreshKey, operation);
    try {
      return await operation;
    } finally {
      this.activeRefreshes.delete(refreshKey);
    }
  }

  private async refreshAccess({ org, id, version, rootId, credentials, grant }: {
    org: string; id: string; version: string; rootId: string; credentials: string; grant: Grant;
  }): Promise<CurrentAccess> {
    const tokens = await this.oauth().refresh(grant.refreshToken, AbortSignal.timeout(15_000)).catch(() => {
      throw new ConflictException({ code: 'DRIVE_ROOT_UNAVAILABLE' });
    });
    let connectionCredentials = credentials;
    if (tokens.refreshToken !== grant.refreshToken) {
      connectionCredentials = this.crypto.encrypt(JSON.stringify({ ...grant, refreshToken: tokens.refreshToken }));
      const updated = await this.storage.updateDriveConnection(org, id, credentials, connectionCredentials);
      if (!updated.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
    }
    const value = { accessToken: tokens.accessToken, rootId, version };
    const usableFor = Math.min(300_000, tokens.expiresIn * 1_000 - 30_000);
    if (usableFor > 0) {
      this.cachedAccess.delete(id);
      if (this.cachedAccess.size >= 128) {
        const oldest = this.cachedAccess.keys().next().value;
        if (oldest) this.cachedAccess.delete(oldest);
      }
      this.cachedAccess.set(id, { value, connectionCredentials, expiresAt: Date.now() + usableFor });
    }
    return value;
  }

  async prepareRoot(org: string) {
    const oauth = this.oauth();
    const lock = `drive:root-check:${org}`;
    const owner = await acquireLockWithOwner(lock, 120);
    if (!owner) throw new ConflictException({ code: 'DRIVE_ROOT_CHECK_IN_PROGRESS' });
    try {
      await this.checkRoot(org, oauth, AbortSignal.timeout(45_000));
    } finally {
      await releaseLock(lock, owner);
    }
    return this.status(org);
  }

  async selectRoot(org: string, rootId: string) {
    const oauth = this.oauth();
    const lock = `drive:root-check:${org}`;
    const owner = await acquireLockWithOwner(lock, 120);
    if (!owner) throw new ConflictException({ code: 'DRIVE_ROOT_CHECK_IN_PROGRESS' });
    try {
      const row = await this.storage.findDriveConnection(org);
      if (!row?.credentials) throw new ConflictException({ code: 'DRIVE_ACCOUNT_REQUIRED' });
      if (row.bucket && row.bucket !== rootId) {
        throw new ConflictException({ code: 'DRIVE_ROOT_ALREADY_BOUND' });
      }
      if (!row.bucket) {
        const reserved = await this.storage.reserveDriveRoot(org, row.id, row.credentials, rootId);
        if (!reserved.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
      }
      await this.checkRoot(org, oauth, AbortSignal.timeout(45_000));
    } finally {
      await releaseLock(lock, owner);
    }
    return this.status(org);
  }

  async initializeManagedFolders(org: string) {
    const oauth = this.oauth();
    const lock = `drive:root-check:${org}`;
    const owner = await acquireLockWithOwner(lock, 120);
    if (!owner) throw new ConflictException({ code: 'DRIVE_ROOT_CHECK_IN_PROGRESS' });
    try {
      const row = await this.storage.findDriveConnection(org);
      if (!row?.credentials || !row.bucket) throw new ConflictException({ code: 'DRIVE_ROOT_UNAVAILABLE' });
      let credentials = row.credentials;
      let grant = this.grant(credentials);
      if (grant.verifiedRootId !== row.bucket || row.lastHealthError) {
        throw new ConflictException({ code: 'DRIVE_ROOT_UNAVAILABLE' });
      }
      const persist = async (next: Grant) => {
        const encrypted = this.crypto.encrypt(JSON.stringify(next));
        const updated = await this.storage.updateDriveConnection(org, row.id, credentials, encrypted);
        if (!updated.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
        credentials = encrypted;
        grant = next;
      };
      const signal = AbortSignal.timeout(45_000);
      const tokens = await oauth.refresh(grant.refreshToken, signal).catch(() => {
        throw new ServiceUnavailableException({ code: 'DRIVE_ROOT_UNAVAILABLE' });
      });
      if (tokens.refreshToken !== grant.refreshToken) {
        await persist({ ...grant, refreshToken: tokens.refreshToken });
      }
      const drive = new DriveSource(driveFetch, tokens.accessToken);
      const upload = new DriveResumableUpload(driveFetch, tokens.accessToken);
      const managedFolders: Partial<Record<ManagedDriveFolderKey, { id: string; name: string }>> = {
        ...(grant.managedFolders ?? {}),
      };
      for (const spec of MANAGED_DRIVE_FOLDERS) {
        const existingId = managedFolders[spec.key]?.id;
        const folderId = existingId ?? await upload.reserveFileId(signal);
        if (!existingId) {
          managedFolders[spec.key] = { id: folderId, name: spec.name };
          await persist({ ...grant, managedFolders });
        }
        const verifiedFolder = await drive.ensureManagedFolder(folderId, spec.name, row.bucket, spec.key, signal);
        managedFolders[spec.key] = verifiedFolder;
      }
      const quota = await drive.readQuota(signal).catch(() => grant.quota ?? null);
      await persist({ ...grant, managedFolders, quota });
    } catch (error) {
      if (error instanceof ConflictException || error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException({ code: 'DRIVE_FOLDERS_INIT_FAILED' });
    } finally {
      await releaseLock(lock, owner);
    }
    return this.status(org);
  }

  async disconnect(org: string) {
    const row = await this.storage.findDriveConnection(org);
    if (!row) return this.status(org);
    if (row.credentials) {
      const updated = await this.storage.disconnectDriveConnection(org, row.id, row.credentials);
      if (!updated.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
    }
    this.cachedAccess.delete(row.id);
    return this.status(org);
  }

  private async checkRoot(org: string, oauth: DriveOAuth, signal: AbortSignal) {
    const row = await this.storage.findDriveConnection(org);
    if (!row?.credentials) throw new ConflictException({ code: 'DRIVE_ACCOUNT_REQUIRED' });
    let credentials = row.credentials;
    let grant = this.grant(credentials);

    const persist = async (next: Grant, health?: string | null) => {
      const encrypted = this.crypto.encrypt(JSON.stringify(next));
      const result = health === undefined
        ? await this.storage.updateDriveConnection(org, row.id, credentials, encrypted)
        : await this.storage.finishDriveCheck(org, row.id, credentials, encrypted, health);
      if (!result.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
      credentials = encrypted;
      grant = next;
    };

    try {
      const tokens = await oauth.refresh(grant.refreshToken, signal);
      if (tokens.refreshToken !== grant.refreshToken) await persist({ ...grant, refreshToken: tokens.refreshToken });
      const drive = new DriveSource(driveFetch, tokens.accessToken);
      const upload = new DriveResumableUpload(driveFetch, tokens.accessToken);

      let rootId = row.bucket;
      if (!rootId) {
        const reserved = await upload.reserveFileId(signal);
        const result = await this.storage.reserveDriveRoot(org, row.id, credentials, reserved);
        if (!result.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
        rootId = reserved;
      }

      let root;
      try {
        root = await drive.inspectRoot({ fileId: rootId }, signal);
      } catch (error) {
        // Once a root has been reached, a later access failure must never recreate it.
        if (!(error instanceof DriveSourceError) || error.status !== 404 || row.lastHealthCheck ||
            grant.probeFolderId || ['DRIVE_ROOT_READ_ONLY', 'DRIVE_ROOT_NOT_PRIVATE'].includes(row.lastHealthError ?? '')) throw error;
        root = await drive.createRoot(rootId, signal);
      }
      if (!root.privateMyDrive || !root.ownedByMe) throw new ConflictException({ code: 'DRIVE_ROOT_NOT_PRIVATE' });
      if (!root.canAddChildren) throw new ConflictException({ code: 'DRIVE_ROOT_READ_ONLY' });

      const testFolderId = grant.probeFolderId ?? await upload.reserveFileId(signal);
      if (!grant.probeFolderId) await persist({ ...grant, probeFolderId: testFolderId });
      await drive.ensureProbeFolder(testFolderId, rootId, signal);
      const probeId = grant.pendingProbeId ?? await upload.reserveFileId(signal);
      if (!grant.pendingProbeId) await persist({ ...grant, pendingProbeId: probeId, probeVerified: false });
      if (!grant.probeVerified) {
        await drive.ensureProbe(probeId, testFolderId, signal);
        await drive.verifyProbe(probeId, signal);
        await persist({ ...grant, probeVerified: true });
      }
      try {
        await drive.removeProbe(probeId, testFolderId, signal);
      } catch (error) {
        // A lost delete response followed by 404 is ambiguous. Keep the receipt and fail closed.
        if (error instanceof DriveSourceError && error.status === 404) {
          throw new ConflictException({ code: 'DRIVE_PROBE_CLEANUP_UNKNOWN' });
        }
        throw error;
      }
      await persist({ ...grant, pendingProbeId: undefined, probeVerified: undefined, verifiedRootId: rootId }, null);
    } catch (error) {
      const code = error instanceof ConflictException
        ? (error.getResponse() as { code: string }).code
        : 'DRIVE_ROOT_UNAVAILABLE';
      if (code !== 'DRIVE_CONNECTION_CHANGED') await persist(grant, code);
      if (error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException({ code });
    }
  }
}
