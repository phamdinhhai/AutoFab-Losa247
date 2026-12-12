import type { SafeFetchPort } from '@postmill-ai/provider-kernel';
import { DriveSource, DriveSourceError, parseDriveFileLink } from './drive-source';
import type { DriveImportSourceProof, DriveSourceId } from './drive-source';

/** Source access comes from the caller's OAuth grant. A pasted URL or Picker ID alone carries no authority. */
export async function describeDriveImportSource(
  fetch: SafeFetchPort, accessToken: string, selection: string | DriveSourceId,
  allowedMime: ReadonlySet<string>, maxBytes: number, signal: AbortSignal, maxBytesForMime?: (mime: string) => number,
): Promise<DriveImportSourceProof> {
  const selected = typeof selection === 'string' ? parseDriveFileLink(selection) : selection;
  if (!selected || !accessToken) throw new DriveSourceError('INVALID_SOURCE');
  const source = { fileId: selected.fileId, ...(selected.resourceKey !== undefined ? { resourceKey: selected.resourceKey } : {}) };
  const { mime, version, size, checksum } = await new DriveSource(fetch, accessToken)
    .verify(source, maxBytes, allowedMime, signal, true, maxBytesForMime);
  return { source, mime, version, size, sha256: checksum };
}

/** Fetch the range at the destination's confirmed offset from the persisted, fingerprinted source. */
export async function readDriveImportChunk(
  fetch: SafeFetchPort, accessToken: string, expected: DriveImportSourceProof,
  offset: number, length: number, signal: AbortSignal,
) {
  if (!accessToken) throw new DriveSourceError('INVALID_SOURCE');
  return new DriveSource(fetch, accessToken).readImportChunk(expected, offset, length, signal);
}

/** Extra source permission/metadata fence after the destination verified the complete original SHA-256. */
export async function assertDriveImportSourceCurrent(
  fetch: SafeFetchPort, accessToken: string, expected: DriveImportSourceProof, signal: AbortSignal,
) {
  if (!accessToken) throw new DriveSourceError('INVALID_SOURCE');
  return new DriveSource(fetch, accessToken).assertImportSourceCurrent(expected, signal);
}
