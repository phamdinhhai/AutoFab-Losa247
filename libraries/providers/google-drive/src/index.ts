export * from './v1/drive-oauth';
export * from './v1/drive-import';
export * from './v1/drive-resumable-upload';
export * from './v1/drive-source';
export * from './v1/parse-url';
export * from './v1/private-original';
export * from './v1/original-locator';

import { googleDrivePrivateStorage } from './v1/private-original';

const modules = [googleDrivePrivateStorage];
export default modules;
