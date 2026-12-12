import type { PrivateOriginalStorageCapability, PrivateOriginalStorageManifest, ProviderModule } from '@postmill-ai/provider-kernel';
import { DriveSource, DriveSourceError } from './drive-source';

export const DRIVE_OBJECT_SCHEME = 'drive-object:';

const locatorPattern = /^drive-object:v1:([A-Za-z0-9_-]{1,256}):([1-9][0-9]{0,19}):([1-9][0-9]{0,15}):([a-f0-9]{64})$/;

export const googleDrivePrivateStorage: ProviderModule<PrivateOriginalStorageManifest, PrivateOriginalStorageCapability> = {
  manifest: {
    domain: 'storage',
    providerId: 'google_drive',
    version: 'v1',
    displayName: 'Google Drive',
    status: 'preview',
    authType: 'oauth2',
    credentialFields: [],
    capabilities: { storageAccess: 'private-original-read' },
  },
  metadata: {
    id: 'google_drive',
    displayName: 'Google Drive',
    website: 'https://drive.google.com/',
    kind: 'action',
    domains: [],
    hasModelList: false,
  },
  create(ctx) {
    return {
      async readPrivateOriginal(locator, expectedSize, accessToken) {
        const match = locator.length <= 400 && locatorPattern.exec(locator);
        if (!match || !Number.isSafeInteger(expectedSize) || expectedSize <= 0 || Number(match[3]) !== expectedSize ||
            typeof ctx.extras?.rootId !== 'string' || !accessToken || !ctx.orgId) {
          throw new DriveSourceError('INVALID_SOURCE');
        }
        const drive = new DriveSource(ctx.fetch, accessToken);
        return drive.readManagedOriginal(
          ctx.extras.rootId, match[1], { version: match[2], size: expectedSize, checksum: match[4] },
          AbortSignal.timeout(90_000),
        );
      },
    };
  },
};
