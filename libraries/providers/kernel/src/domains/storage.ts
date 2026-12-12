import type { Readable } from 'stream';

export interface StorageFileEntry {
  key: string;
  name: string;
  size: number;
  mimeType: string;
  lastModified: Date;
}

export interface StorageUploadProvider {
  uploadSimple(path: string): Promise<string>;
  uploadFile(file: unknown): Promise<unknown>;
  removeFile(filePath: string): Promise<void>;
}

export interface StorageCapability extends StorageUploadProvider {
  readonly type: string;
  testConnection(): Promise<{ ok: boolean; error?: string }>;
  listFiles(prefix?: string): Promise<StorageFileEntry[]>;
  getFileUrl(key: string): string;
  deleteFile(key: string): Promise<void>;
  getUsageBytes(): Promise<bigint | null>;
  writeBuffer(buffer: Buffer, contentType?: string): Promise<string>;
  writeFileStream(path: string, contentType?: string): Promise<string>;
  readFile(pathOrKey: string): Promise<Buffer>;
  readFileStream(pathOrKey: string): Promise<Readable>;
}

/** For stored originals accessed through an explicit, organization-scoped connection. */
export interface PrivateOriginalStorageCapability {
  readPrivateOriginal(locator: string, expectedSize: number, accessToken: string): Promise<Readable>;
}

export interface PrivateOriginalStorageManifest {
  storageAccess: 'private-original-read';
  managedOriginalWrite?: true;
}

export function isPrivateOriginalStorageManifest(manifest: { domain: string; capabilities: unknown }): boolean {
  return manifest.domain === 'storage' &&
    (manifest.capabilities as Partial<PrivateOriginalStorageManifest> | null)?.storageAccess === 'private-original-read';
}


/** Server-side intent; reserve and persist fileId, metadata and marker before any upload. */
export interface ManagedOriginalWriteIntent {
  fileId: string;
  parentId: string;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  receiptMarker: string;
}

export interface ManagedOriginalReceipt {
  fileId: string;
  version: string;
  mime: string;
  size: number;
  sha256: string;
  locator: string;
}

export type ManagedOriginalUploadResult =
  | { status: 'VERIFIED'; receipt: ManagedOriginalReceipt }
  | { status: 'INCOMPLETE'; nextByte: number }
  | {
      status: 'UNRESOLVED';
      reason: 'OBJECT_NOT_VISIBLE' | 'SESSION_NOT_VISIBLE' | 'ACCESS_DENIED' | 'INTEGRITY_MISMATCH' | 'PROVIDER_UNKNOWN';
    };

export type ManagedOriginalStartResult = Exclude<ManagedOriginalUploadResult, { status: 'INCOMPLETE' }>
  | { status: 'OPEN'; secretSessionUrl: string };

export interface ManagedOriginalWriteCapability {
  reserveManagedOriginalId(accessToken: string, signal: AbortSignal): Promise<string>;
  startManagedOriginal(
    intent: ManagedOriginalWriteIntent, accessToken: string, signal: AbortSignal,
  ): Promise<ManagedOriginalStartResult>;
  writeManagedOriginalChunk(
    intent: ManagedOriginalWriteIntent, secretSessionUrl: string, offset: number, chunk: Uint8Array,
    accessToken: string, signal: AbortSignal,
  ): Promise<ManagedOriginalUploadResult>;
  reconcileManagedOriginal(
    intent: ManagedOriginalWriteIntent, secretSessionUrl: string | null, accessToken: string, signal: AbortSignal,
  ): Promise<ManagedOriginalUploadResult>;
}
