import { describe, expect, it, vi } from 'vitest';
import { ApiKeysRepository } from './api-keys.repository';
import type { PrismaService } from '../prisma.service';

function activeRecord() {
  return {
    id: 'key-1', organizationId: 'org-1', userId: 'user-1',
    user: { organizations: [{ organizationId: 'org-1', roleRef: { organizationId: null } }] },
  };
}

describe('ApiKeysRepository membership and rotation boundary', () => {
  it('requires activated identity and active membership data on key resolution', async () => {
    const findFirst = vi.fn().mockResolvedValue(activeRecord());
    const repository = new ApiKeysRepository({ apiKey: { findFirst } } as unknown as PrismaService);
    expect(await repository.findActiveByHash('hash')).toMatchObject({ id: 'key-1' });
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ hashedKey: 'hash', revokedAt: null, user: { activated: true } }),
      include: expect.objectContaining({ user: { include: { organizations: {
        where: { disabled: false },
        include: { roleRef: { include: { permissions: { include: { permission: true } } } } },
      } } } }),
    }));
  });

  it.each(['removed', 'different-org', 'foreign-role'])('fails closed for a %s membership', async (state) => {
    const record = activeRecord();
    if (state === 'removed') record.user.organizations = [];
    if (state === 'different-org') record.user.organizations[0].organizationId = 'other';
    if (state === 'foreign-role') Object.assign(record.user.organizations[0].roleRef, { organizationId: 'other' });
    const repository = new ApiKeysRepository({ apiKey: { findFirst: vi.fn().mockResolvedValue(record) } } as unknown as PrismaService);
    await expect(repository.findActiveByHash('hash')).resolves.toBeNull();
  });

  it('queries active owned rotation candidates with strict expiry rather than key id alone', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const repository = new ApiKeysRepository({ apiKey: { findFirst } } as unknown as PrismaService);
    await repository.findOwnedActive('key', 'user', 'org');
    expect(findFirst).toHaveBeenCalledWith({ where: {
      id: 'key', userId: 'user', organizationId: 'org', revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
    } });
  });

  it('performs scope-matched revoke and replacement inside one database transaction', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'new-key' });
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) => callback({ apiKey: { create, updateMany } }));
    const outsideCreate = vi.fn();
    const repository = new ApiKeysRepository({ $transaction: transaction, apiKey: { create: outsideCreate } } as unknown as PrismaService);
    const replacement = { name: 'replacement', hashedKey: 'hashed', prefix: 'pm_clip_abcd', expiresAt: null };
    await expect(repository.rotate('old', 'user', 'org', 'competitors:clip', replacement)).resolves.toEqual({ id: 'new-key' });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'old', userId: 'user', organizationId: 'org', scope: 'competitors:clip', revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }] },
      data: { revokedAt: expect.any(Date) },
    });
    expect(create).toHaveBeenCalledWith({ data: { ...replacement, userId: 'user', organizationId: 'org', scope: 'competitors:clip' } });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(outsideCreate).not.toHaveBeenCalled();
  });

  it('does not issue another key after a concurrent conditional revoke loses', async () => {
    let revoked = false;
    const create = vi.fn().mockResolvedValue({ id: 'new-key' });
    const updateMany = vi.fn(async () => {
      if (revoked) return { count: 0 };
      revoked = true;
      return { count: 1 };
    });
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) => callback({ apiKey: { create, updateMany } }));
    const repository = new ApiKeysRepository({ $transaction: transaction } as unknown as PrismaService);
    const replacement = { name: 'new', hashedKey: 'hash', prefix: 'prefix', expiresAt: null };
    const results = await Promise.all([
      repository.rotate('old', 'user', 'org', 'full', replacement),
      repository.rotate('old', 'user', 'org', 'full', replacement),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('propagates insert failure from the same transaction so PostgreSQL rolls back revocation', async () => {
    const create = vi.fn().mockRejectedValue(new Error('insert failed'));
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) => callback({ apiKey: { create, updateMany } }));
    const repository = new ApiKeysRepository({ $transaction: transaction } as unknown as PrismaService);
    await expect(repository.rotate('old', 'user', 'org', 'full', {
      name: 'new', hashedKey: 'hash', prefix: 'prefix', expiresAt: null,
    })).rejects.toThrow('insert failed');
    expect(transaction).toHaveBeenCalledTimes(1);
    // This verifies transaction composition. Actual rollback/locking still needs
    // an authorized PostgreSQL integration run, not this service-free fixture.
  });
});
