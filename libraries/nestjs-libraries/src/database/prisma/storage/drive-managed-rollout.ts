import { getProductProfile } from '../../../feature-flags/product-profile';

export function isDriveManagedUploadEnabled(organizationId: string | undefined, env = process.env): boolean {
  return Boolean(organizationId && organizationId === env.DRIVE_MANAGED_PILOT_ORGANIZATION_ID &&
    env.DRIVE_MANAGED_UPLOAD_ENABLED === 'true' && getProductProfile(env) === 'MARKETING_CORE');
}
