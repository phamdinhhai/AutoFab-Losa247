import { ForbiddenException } from '@nestjs/common';

const marketingCoreRestrictions = {
  provider_studio_generate: 'Các studio của nhà cung cấp không nhận yêu cầu tạo mới trong Marketing Core.',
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
