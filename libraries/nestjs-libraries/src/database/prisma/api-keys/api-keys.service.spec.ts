import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as crypto from 'crypto';
import { ApiKeysService } from './api-keys.service';
import { ApiKeysRepository } from './api-keys.repository';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

const sha256 = (value: string) =>
  crypto.createHash('sha256').update(value).digest('hex');

function membership(permissions = ['settings:manage', 'posts:create']) {
  return {
    organizationId: 'org-1', userId: 'user-1', disabled: false,
    roleRef: {
      organizationId: null, key: 'admin',
      permissions: permissions.map((value) => {
        const [resource, action] = value.split(':');
        return { permission: { resource, action } };
      }),
    },
  };
}

function activeKey(scope: 'full' | 'competitors:clip' = 'full') {
  return { id: 'key-1', organizationId: 'org-1', scope, revokedAt: null, expiresAt: null,
    user: { activated: true, organizations: [membership()] } };
}

describe('ApiKeysService', () => {
  let repo: {
    create: ReturnType<typeof vi.fn>;
    listForUserOrg: ReturnType<typeof vi.fn>;
    findActiveByHash: ReturnType<typeof vi.fn>;
    revoke: ReturnType<typeof vi.fn>;
    touchLastUsed: ReturnType<typeof vi.fn>;
    findMembership: ReturnType<typeof vi.fn>;
    findOwnedActive: ReturnType<typeof vi.fn>;
    rotate: ReturnType<typeof vi.fn>;
  };
  let service: ApiKeysService;

  beforeEach(() => {
    repo = {
      create: vi.fn().mockResolvedValue({ id: 'key-1' }),
      listForUserOrg: vi.fn().mockResolvedValue([]),
      findActiveByHash: vi.fn().mockResolvedValue(null),
      revoke: vi.fn().mockResolvedValue({ id: 'key-1', revokedAt: new Date() }),
      touchLastUsed: vi.fn().mockResolvedValue({ count: 1 }),
      findMembership: vi.fn().mockResolvedValue(membership()),
      findOwnedActive: vi.fn().mockResolvedValue(activeKey()),
      rotate: vi.fn().mockResolvedValue({ id: 'replacement' }),
    };
    service = new ApiKeysService(repo as unknown as ApiKeysRepository);
  });

  describe('createKey', () => {
    it('returns a pm_live_ plaintext once and stores only the sha256 hash + prefix', async () => {
      const result = await service.createKey('user-1', 'org-1', 'My key');

      expect(result.plaintext).toMatch(/^pm_live_/);
      expect(result.name).toBe('My key');

      expect(repo.create).toHaveBeenCalledTimes(1);
      const stored = repo.create.mock.calls[0][0];
      expect(stored.organizationId).toBe('org-1');
      expect(stored.userId).toBe('user-1');
      expect(stored.name).toBe('My key');
      // only the sha256 of the plaintext is persisted — never the plaintext
      expect(stored.hashedKey).toBe(sha256(result.plaintext));
      expect(stored.hashedKey).not.toBe(result.plaintext);
      expect(Object.values(stored)).not.toContain(result.plaintext);
      expect(stored).not.toHaveProperty('plaintext');
    });

    it('stores a display prefix derived from the plaintext', async () => {
      const result = await service.createKey('user-1', 'org-1', 'My key');
      const stored = repo.create.mock.calls[0][0];

      expect(stored.prefix).toBe(`pm_live_${result.plaintext.slice(8, 12)}`);
      expect(result.prefix).toBe(stored.prefix);
      // the prefix alone is not enough to reconstruct the key
      expect(stored.prefix.length).toBeLessThan(result.plaintext.length);
    });

    it('generates a unique key each call', async () => {
      const first = await service.createKey('user-1', 'org-1', 'a');
      const second = await service.createKey('user-1', 'org-1', 'b');
      expect(first.plaintext).not.toBe(second.plaintext);
    });

    it('passes expiresAt through as a Date, or null when omitted', async () => {
      await service.createKey('user-1', 'org-1', 'expiring', '2030-01-01T00:00:00.000Z');
      expect(repo.create.mock.calls[0][0].expiresAt).toEqual(
        new Date('2030-01-01T00:00:00.000Z'),
      );

      await service.createKey('user-1', 'org-1', 'forever');
      expect(repo.create.mock.calls[1][0].expiresAt).toBeNull();
    });
  });

  describe('rotateKey', () => {
    it('replaces a full key through the conditional atomic repository operation', async () => {
      const result = await service.rotateKey('old-key-id', 'user-1', 'org-1', 'rotated');

      expect(repo.findOwnedActive).toHaveBeenCalledWith('old-key-id', 'user-1', 'org-1');
      expect(repo.rotate).toHaveBeenCalledWith('old-key-id', 'user-1', 'org-1', 'full',
        expect.objectContaining({ hashedKey: sha256(result.plaintext), name: 'rotated', expiresAt: null }));
      expect(result.plaintext).toMatch(/^pm_live_/);
      expect(repo.revoke).not.toHaveBeenCalled();
      expect(repo.create).not.toHaveBeenCalled();
    });

    it.each(['foreign', 'revoked', 'expired'])('does not rotate an unavailable %s key', async () => {
      repo.findOwnedActive.mockResolvedValue(null);
      await expect(
        service.rotateKey('someone-elses-key', 'user-1', 'org-1', 'rotated'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.rotate).not.toHaveBeenCalled();
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('retains competitors:clip scope and expiry for a member who can clip', async () => {
      const expiresAt = new Date('2030-01-01T00:00:00.000Z');
      repo.findOwnedActive.mockResolvedValue({ ...activeKey('competitors:clip'), expiresAt });
      repo.findMembership.mockResolvedValue(membership(['posts:create']));
      const result = await service.rotateKey('clip-key', 'user-1', 'org-1', 'replacement');
      expect(result.scope).toBe('competitors:clip');
      expect(result.plaintext).toMatch(/^pm_clip_/);
      expect(repo.rotate).toHaveBeenCalledWith('clip-key', 'user-1', 'org-1', 'competitors:clip',
        expect.objectContaining({ expiresAt, hashedKey: sha256(result.plaintext) }));
    });

    it('denies full key rotation after role demotion', async () => {
      repo.findMembership.mockResolvedValue(membership(['posts:create']));
      await expect(service.rotateKey('full', 'user-1', 'org-1', 'replacement')).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.rotate).not.toHaveBeenCalled();
    });

    it('returns no replacement plaintext if a concurrent rotation already won', async () => {
      repo.rotate.mockResolvedValue(null);
      await expect(service.rotateKey('key-1', 'user-1', 'org-1', 'replacement')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('propagates an atomic replacement failure without a separate revoke call', async () => {
      repo.rotate.mockRejectedValue(new Error('replacement insert failed'));
      await expect(service.rotateKey('key-1', 'user-1', 'org-1', 'replacement')).rejects.toThrow('replacement insert failed');
      expect(repo.revoke).not.toHaveBeenCalled();
    });
  });

  describe('revokeKey', () => {
    it('revokes scoped to the requesting user and org', async () => {
      await service.revokeKey('key-1', 'user-1', 'org-1');
      expect(repo.revoke).toHaveBeenCalledWith('key-1', 'user-1', 'org-1');
    });
  });

  describe('listKeys', () => {
    it('lists only the requesting user\'s keys in the current org', async () => {
      await service.listKeys('user-1', 'org-1');
      expect(repo.listForUserOrg).toHaveBeenCalledWith('user-1', 'org-1');
    });
  });

  describe('findActiveByHash', () => {
    it('returns the active key for a hash', async () => {
      const active = activeKey();
      repo.findActiveByHash.mockResolvedValue(active);

      const result = await service.findActiveByHash('some-hash');
      expect(repo.findActiveByHash).toHaveBeenCalledWith('some-hash');
      expect(result).toBe(active);
    });

    it('returns null for revoked/expired keys (repository filters them out)', async () => {
      // revoked/expired filtering lives in the repository's findActiveByHash
      // where clause; the service contract is simply: filtered key → null.
      repo.findActiveByHash.mockResolvedValue(null);
      await expect(service.findActiveByHash('revoked-or-expired')).resolves.toBeNull();
    });

    it('does not accept clipper keys for default full-scope consumers such as MCP/enterprise', async () => {
      repo.findActiveByHash.mockResolvedValue(activeKey('competitors:clip'));
      await expect(service.findActiveByHash('clip-hash')).resolves.toBeNull();
      await expect(service.findActiveByHash('clip-hash', ['full', 'competitors:clip'])).resolves.toMatchObject({ scope: 'competitors:clip' });
    });

    it.each(['removed', 'disabled', 'role-removed', 'role-demoted', 'foreign-role'])('rejects key authority after membership %s', async (state) => {
      const active = activeKey();
      if (state === 'removed') active.user.organizations = [];
      if (state === 'disabled') active.user.organizations[0].disabled = true;
      if (state === 'role-removed') Object.assign(active.user.organizations[0], { roleRef: null });
      if (state === 'role-demoted') active.user.organizations = [membership(['posts:read'])];
      if (state === 'foreign-role') Object.assign(active.user.organizations[0].roleRef, { organizationId: 'foreign-org' });
      repo.findActiveByHash.mockResolvedValue(active);
      await expect(service.findActiveByHash('hash')).resolves.toBeNull();
    });
  });

  describe('issuance authorization', () => {
    it.each([null, membership(['posts:read']), membership(['posts:create'])])('denies full issuance without current settings:manage authority', async (member) => {
      repo.findMembership.mockResolvedValue(member);
      await expect(service.createKey('user-1', 'org-1', 'full')).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('allows scoped clipper issuance without granting full key authority', async () => {
      repo.findMembership.mockResolvedValue(membership(['posts:create']));
      const result = await service.createKey('user-1', 'org-1', 'clip', undefined, 'competitors:clip');
      expect(result.scope).toBe('competitors:clip');
      expect(result.plaintext).toMatch(/^pm_clip_/);
      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ scope: 'competitors:clip' }));
    });

    it.each(['not-a-date', '2020-01-01'])('rejects invalid or already-expired issuance: %s', async (expiry) => {
      await expect(service.createKey('user-1', 'org-1', 'key', expiry)).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.create).not.toHaveBeenCalled();
    });
  });

  describe('touchLastUsed', () => {
    it('delegates to the repository scoped by org', async () => {
      await service.touchLastUsed('key-1', 'org-1');
      expect(repo.touchLastUsed).toHaveBeenCalledWith('key-1', 'org-1');
    });
  });
});
