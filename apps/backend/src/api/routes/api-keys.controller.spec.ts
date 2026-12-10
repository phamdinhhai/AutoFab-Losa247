import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiKeysController } from './api-keys.controller';
import { OrgRbacGuard } from '../../services/auth/rbac/org-rbac.guard';
import { REQUIRE_PERMISSION_KEY } from '../../services/auth/rbac/require-permission.decorator';

describe('API key issuance permission', () => {
  it('requires settings:manage to create a full-scope public API key', () => {
    expect(Reflect.getMetadata(REQUIRE_PERMISSION_KEY, ApiKeysController.prototype.createKey))
      .toEqual({ resource: 'settings', action: 'manage' });
  });

  it('denies full issuance to a read-only viewer using the real RBAC guard', async () => {
    const roles = { getEffectivePermissions: vi.fn().mockResolvedValue({ role: 'viewer', permissions: ['settings:read'] }) };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const guard = new OrgRbacGuard(new Reflector(), roles as never, audit as never);
    const context = {
      getHandler: () => ApiKeysController.prototype.createKey,
      getClass: () => ApiKeysController,
      switchToHttp: () => ({ getRequest: () => ({ user: { id: 'viewer' }, org: { id: 'org-1' } }) }),
    } as unknown as ExecutionContext;
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
