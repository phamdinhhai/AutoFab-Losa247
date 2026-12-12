import { ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DriveOAuth, DriveResumableUpload, DriveSource, DriveSourceError } from '@postmill-ai/provider-google-drive';
import { safeFetch } from '../../../dtos/webhooks/safe.fetch';
import { EncryptionService } from '../../../encryption/encryption.service';
import { ioRedis } from '../../../redis/redis.service';
import { StorageRepository } from './storage.repository';

const driveFetch = (url: URL | string, init?: RequestInit) => safeFetch(String(url), init);
const oauthStateKey = (org: string, user: string, state: string) => `drive:oauth:${org}:${user}:${state}`;

interface Grant {
  accountId: string;
  email: string;
  refreshToken: string;
}

@Injectable()
export class DriveStorageConnectionService {
  constructor(private readonly storage: StorageRepository, private readonly crypto: EncryptionService) {}

  private clientConfig() {
    const clientId = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_SECRET;
    const frontend = URL.parse(process.env.FRONTEND_URL || '');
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
    return {
      configured: !!this.clientConfig() && !!process.env.REDIS_URL,
      accountEmail: row?.credentials ? this.grant(row.credentials).email : null,
      rootId: row?.bucket ?? null,
      lastCheckedAt: row?.lastHealthError ? null : row?.lastHealthCheck ?? null,
      needsAttention: !!row?.lastHealthError,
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
    const encrypted = this.crypto.encrypt(JSON.stringify(grant));
    if (row?.credentials) {
      if (this.grant(row.credentials).accountId !== grant.accountId) {
        throw new ConflictException({ code: 'DRIVE_RECONNECT_WRONG_ACCOUNT' });
      }
      const updated = await this.storage.updateDriveConnection(org, row.id, row.credentials, encrypted, !!row.bucket);
      if (!updated.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
    } else if (!row) {
      try {
        await this.storage.createDriveConnection(org, encrypted);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
        }
        throw error;
      }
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

  async prepareRoot(org: string) {
    const row = await this.storage.findDriveConnection(org);
    if (!row?.credentials) throw new ConflictException({ code: 'DRIVE_ACCOUNT_REQUIRED' });
    const grant = this.grant(row.credentials);
    try {
      const tokens = await this.oauth().refresh(grant.refreshToken);
      if (tokens.refreshToken !== grant.refreshToken) {
        const updated = await this.storage.updateDriveConnection(
          org, row.id, row.credentials, this.crypto.encrypt(JSON.stringify({ ...grant, refreshToken: tokens.refreshToken })),
        );
        if (!updated.count) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
      }
      const drive = new DriveSource(driveFetch, tokens.accessToken);
      let fileId = row.bucket;
      if (!fileId) {
        const upload = new DriveResumableUpload(driveFetch, tokens.accessToken);
        const reserved = await upload.reserveFileId(AbortSignal.timeout(15_000));
        const result = await this.storage.reserveDriveRoot(org, row.id, reserved);
        fileId = result.count ? reserved : (await this.storage.findDriveConnection(org))?.bucket ?? null;
      }
      if (!fileId) throw new ConflictException({ code: 'DRIVE_CONNECTION_CHANGED' });
      let root;
      try {
        root = await drive.inspectRoot({ fileId }, AbortSignal.timeout(15_000));
      } catch (error) {
        // Reconcile a lost creation result against the same provider-generated ID.
        // An already checked root that becomes inaccessible must never be recreated.
        if (!(error instanceof DriveSourceError) || error.status !== 404 || row.lastHealthCheck) throw error;
        root = await drive.createRoot(fileId, AbortSignal.timeout(15_000));
      }
      if (!root.canAddChildren) throw new ConflictException({ code: 'DRIVE_ROOT_READ_ONLY' });
      await this.storage.updateHealthCheck(org, row.id, true);
    } catch (error) {
      await this.storage.updateHealthCheck(org, row.id, false, 'DRIVE_ROOT_UNAVAILABLE');
      if (error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException({ code: 'DRIVE_ROOT_UNAVAILABLE' });
    }
    return this.status(org);
  }
}
