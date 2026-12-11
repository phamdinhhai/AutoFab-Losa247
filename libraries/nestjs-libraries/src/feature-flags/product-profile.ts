import { ForbiddenException } from '@nestjs/common';

const marketingCoreRestrictions = {
  provider_studio_generate: 'C?c studio c?a nh? cung c?p kh?ng nh?n y?u c?u t?o m?i trong Marketing Core.',
} as const;

export function assertProductCapability(capability: keyof typeof marketingCoreRestrictions): void {
  if (process.env.PRODUCT_PROFILE === 'MARKETING_CORE') {
    throw new ForbiddenException({
      statusCode: 403,
      code: 'PRODUCT_CAPABILITY_DISABLED',
      capability,
      message: marketingCoreRestrictions[capability],
    });
  }
}
