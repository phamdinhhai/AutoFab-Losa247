import { HttpException, HttpStatus } from '@nestjs/common';
import type { BigIntStatsFs } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { isMarketingCore } from '@postmill-ai/nestjs-libraries/feature-flags/product-profile';

const DEFAULT_FREE_RESERVE_BYTES = 1024n ** 3n;
const DEFAULT_GROWTH_LIMIT_PERCENT = 85n;

function unavailable() {
  return new HttpException({
    code: 'STORAGE_HEADROOM_UNAVAILABLE',
    message: 'Chưa xác minh được dung lượng trống. Hãy thử lại hoặc liên hệ quản trị viên.',
  }, HttpStatus.SERVICE_UNAVAILABLE);
}

export async function assertStorageHeadroom(
  directory: string | undefined,
  incomingBytes: number,
) {
  if (!isMarketingCore()) return;
  if (!Number.isSafeInteger(incomingBytes) || incomingBytes < 0) throw unavailable();

  const rawLimit = process.env.MARKETING_CORE_STORAGE_GROWTH_LIMIT_PERCENT;
  const rawReserve = process.env.MARKETING_CORE_STORAGE_RESERVE_BYTES;
  if ((rawLimit !== undefined && !/^\d+$/.test(rawLimit)) ||
      (rawReserve !== undefined && !/^\d+$/.test(rawReserve))) {
    throw unavailable();
  }
  const limit = BigInt(rawLimit ?? DEFAULT_GROWTH_LIMIT_PERCENT);
  const reserve = BigInt(rawReserve ?? DEFAULT_FREE_RESERVE_BYTES);
  if (limit < 1n || limit > 90n) throw unavailable();

  // A missing default local root will be created by the adapter. A configured
  // mount must already be readable so its absence cannot redirect writes.
  const stats: BigIntStatsFs | null = await statfs(directory ?? './uploads', { bigint: true }).catch(async (error) => {
    if (directory !== undefined || error?.code !== 'ENOENT') return null;
    return statfs('.', { bigint: true }).catch(() => null);
  });
  if (!stats || stats.bsize <= 0n || stats.blocks < stats.bfree ||
      stats.bfree < stats.bavail || stats.bavail < 0n ||
      stats.files < stats.ffree || stats.ffree < 0n) {
    throw unavailable();
  }

  const available = stats.bavail * stats.bsize;
  const used = (stats.blocks - stats.bfree) * stats.bsize;
  const projected = BigInt(incomingBytes);
  const blocksRestricted = available - projected < reserve ||
    (used + projected) * 100n >= (used + available) * limit;
  const inodesRestricted = stats.files > 0n &&
    (stats.files - stats.ffree + 1n) * 100n >= stats.files * limit;
  if (blocksRestricted || inodesRestricted) {
    throw new HttpException({
      code: 'STORAGE_HEADROOM_LOW',
      message: 'Dung lượng lưu trữ đang thấp. Liên hệ quản trị viên trước khi tải thêm tệp.',
    }, HttpStatus.INSUFFICIENT_STORAGE);
  }
}
