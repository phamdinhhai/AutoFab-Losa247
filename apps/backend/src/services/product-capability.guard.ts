import { applyDecorators, CanActivate, ExecutionContext, Inject, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  assertProductCapability,
  type ProductCapability,
} from '@postmill-ai/nestjs-libraries/feature-flags/product-profile';

const PRODUCT_CAPABILITY = 'product-capability';

@Injectable()
export class ProductCapabilityGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const capability = this.reflector.getAllAndOverride<ProductCapability>(PRODUCT_CAPABILITY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (capability) assertProductCapability(capability);
    return true;
  }
}

export function RequireProductCapability(capability: ProductCapability) {
  return applyDecorators(SetMetadata(PRODUCT_CAPABILITY, capability), UseGuards(ProductCapabilityGuard));
}
