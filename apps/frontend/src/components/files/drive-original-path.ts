export function driveOriginalPath(backendUrl: string, fileId: string) {
  return backendUrl.replace(/\/$/, '') + '/files/drive-uploads/originals/' + encodeURIComponent(fileId);
}

export function withPrivateOriginalPath<T extends { id: string; path: string }>(file: T, backendUrl: string): T {
  if (!file.path.startsWith('drive-object:')) return file;
  return { ...file, path: driveOriginalPath(backendUrl, file.id) };
}
