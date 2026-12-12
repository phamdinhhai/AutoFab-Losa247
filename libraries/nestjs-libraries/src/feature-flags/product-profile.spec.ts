import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertProductCapability, getProductProfile } from './product-profile';

afterEach(() => vi.unstubAllEnvs());

describe('Product profile', () => {
  it('selects restrictive admission with a missing production configuration', () => {
    expect(getProductProfile({ NODE_ENV: 'production' })).toBe('MARKETING_CORE');
    expect(getProductProfile({ NODE_ENV: 'test' })).toBe('LEGACY');
    expect(getProductProfile({ NODE_ENV: 'development', PRODUCT_PROFILE: 'MARKETING_CORE' })).toBe('MARKETING_CORE');
  });

  it.each(['', 'marketing_core', 'LEGACY'])('rejects %j as an explicit production profile', (PRODUCT_PROFILE) => {
    expect(() => getProductProfile({ NODE_ENV: 'production', PRODUCT_PROFILE })).toThrow('Invalid PRODUCT_PROFILE');
  });

  it('returns an actionable capability error in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PRODUCT_PROFILE', undefined);

    expect(() => assertProductCapability('media_transform')).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          statusCode: 403,
          code: 'PRODUCT_CAPABILITY_DISABLED',
          capability: 'media_transform',
        }),
      }),
    );
  });
});
