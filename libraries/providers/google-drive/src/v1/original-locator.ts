export const DRIVE_OBJECT_SCHEME = 'drive-object:';

const locatorPattern = /^drive-object:v1:([A-Za-z0-9_-]{1,256}):([1-9][0-9]{0,19}):([1-9][0-9]{0,15}):([a-f0-9]{64})$/;

export function parseDriveOriginalLocator(locator: string) {
  const match = locator.length <= 400 && locatorPattern.exec(locator);
  if (!match || match[0] !== locator || !Number.isSafeInteger(Number(match[3]))) return null;
  return { fileId: match[1], version: match[2], size: Number(match[3]), checksum: match[4] };
}

export function formatDriveOriginalLocator(fileId: string, version: string, size: number, checksum: string) {
  return `${DRIVE_OBJECT_SCHEME}v1:${fileId}:${version}:${size}:${checksum}`;
}
