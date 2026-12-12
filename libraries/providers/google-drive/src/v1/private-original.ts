import type {
  ManagedOriginalWriteCapability, PrivateOriginalStorageCapability, PrivateOriginalStorageManifest, ProviderModule,
} from '@postmill-ai/provider-kernel';
import { DriveSource, DriveSourceError } from './drive-source';

import { parseDriveOriginalLocator } from './original-locator';
import { DriveManagedOriginal } from './managed-original';

export type DrivePrivateStorageCapability = PrivateOriginalStorageCapability & ManagedOriginalWriteCapability;

export const googleDrivePrivateStorage: ProviderModule<PrivateOriginalStorageManifest, DrivePrivateStorageCapability> = {
  manifest: {
    domain: 'storage',
    providerId: 'google_drive',
    version: 'v1',
    displayName: 'Google Drive',
    status: 'preview',
    authType: 'oauth2',
    credentialFields: [],
    capabilities: { storageAccess: 'private-original-read', managedOriginalWrite: true },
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
    const writer = new DriveManagedOriginal(ctx);
    return {
      reserveManagedOriginalId: writer.reserveManagedOriginalId.bind(writer),
      startManagedOriginal: writer.startManagedOriginal.bind(writer),
      writeManagedOriginalChunk: writer.writeManagedOriginalChunk.bind(writer),
      reconcileManagedOriginal: writer.reconcileManagedOriginal.bind(writer),
      async readPrivateOriginal(locator, expectedSize, accessToken) {
        const parsed = parseDriveOriginalLocator(locator);
        if (!parsed || parsed.size !== expectedSize ||
            typeof ctx.extras?.rootId !== 'string' || !accessToken || !ctx.orgId) {
          throw new DriveSourceError('INVALID_SOURCE');
        }
        const drive = new DriveSource(ctx.fetch, accessToken);
        return drive.readManagedOriginal(
          ctx.extras.rootId, parsed.fileId, parsed,
          AbortSignal.timeout(90_000),
        );
      },
    };
  },
};
