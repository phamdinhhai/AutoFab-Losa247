import { type ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductCapabilityGuard, RequireProductCapability } from './product-capability.guard';

@RequireProductCapability('stock_marketplace')
class StockRoutes {
  browse() {}
}

class MixedRoutes {
  @RequireProductCapability('media_transform')
  transform() {}

  readOriginal() {}
}

function httpContext(controller: typeof StockRoutes | typeof MixedRoutes, handler: () => void) {
  return {
    getClass: () => controller,
    getHandler: () => handler,
  } as ExecutionContext;
}

describe('Product capability route guard', () => {
  const guard = new ProductCapabilityGuard(new Reflector());

  beforeEach(() => vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE'));
  afterEach(() => vi.unstubAllEnvs());

  it('attaches a guard to a closed controller and resolves its profile capability', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, StockRoutes)).toContain(ProductCapabilityGuard);
    expect(() => guard.canActivate(httpContext(StockRoutes, StockRoutes.prototype.browse))).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ capability: 'stock_marketplace' }),
      }),
    );
  });

  it('blocks a closed method while permitting the retained original-file read', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, MixedRoutes.prototype.transform)).toContain(ProductCapabilityGuard);
    expect(() => guard.canActivate(httpContext(MixedRoutes, MixedRoutes.prototype.transform))).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ capability: 'media_transform' }),
      }),
    );
    expect(guard.canActivate(httpContext(MixedRoutes, MixedRoutes.prototype.readOriginal))).toBe(true);
  });

  it('permits legacy routes when developers explicitly select the local legacy profile', () => {
    vi.stubEnv('PRODUCT_PROFILE', 'LEGACY');
    expect(guard.canActivate(httpContext(MixedRoutes, MixedRoutes.prototype.transform))).toBe(true);
  });
});
