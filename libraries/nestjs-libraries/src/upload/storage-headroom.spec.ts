import { statfs } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertStorageHeadroom } from './storage-headroom';

vi.mock('node:fs/promises', () => ({ statfs: vi.fn() }));

const sample = {
  type: 0n,
  bsize: 4096n,
  blocks: 100000n,
  bfree: 35000n,
  bavail: 30000n,
  files: 4000n,
  ffree: 1500n,
};

describe('Marketing Core storage headroom', () => {
  beforeEach(() => {
    vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
    vi.stubEnv('MARKETING_CORE_STORAGE_RESERVE_BYTES', '32768');
    vi.stubEnv('MARKETING_CORE_STORAGE_GROWTH_LIMIT_PERCENT', '85');
    vi.mocked(statfs).mockReset();
    vi.mocked(statfs).mockResolvedValue(sample);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('admits a bounded write when capacity and inodes meet the policy', async () => {
    await expect(assertStorageHeadroom('/fixture', 4096)).resolves.toBeUndefined();
    expect(statfs).toHaveBeenCalledWith('/fixture', { bigint: true });
  });

  it('checks projected blocks and blocks growth before consuming the reserve', async () => {
    await expect(assertStorageHeadroom('/fixture', 30000 * 4096)).rejects.toMatchObject({
      response: { code: 'STORAGE_HEADROOM_LOW' },
    });
  });

  it('blocks growth when inodes are nearly exhausted', async () => {
    vi.mocked(statfs).mockResolvedValue({ ...sample, ffree: 1n });
    await expect(assertStorageHeadroom('/fixture', 4096)).rejects.toMatchObject({
      response: { code: 'STORAGE_HEADROOM_LOW' },
    });
  });

  it('does not substitute the root filesystem for a configured missing mount', async () => {
    vi.mocked(statfs).mockRejectedValue(Object.assign(new Error(), { code: 'ENOENT' }));
    await expect(assertStorageHeadroom('/missing-mount', 4096)).rejects.toMatchObject({
      response: { code: 'STORAGE_HEADROOM_UNAVAILABLE' },
    });
    expect(statfs).toHaveBeenCalledTimes(1);
  });
});
