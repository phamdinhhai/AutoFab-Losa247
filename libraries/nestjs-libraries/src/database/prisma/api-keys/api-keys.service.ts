import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ApiKeysRepository } from '@postmill-ai/nestjs-libraries/database/prisma/api-keys/api-keys.repository';
import * as crypto from 'crypto';

export type ApiKeyScope = 'full' | 'competitors:clip';

type Membership = NonNullable<Awaited<ReturnType<ApiKeysRepository['findMembership']>>>;

function permitsScope(membership: Membership | undefined | null, orgId: string, scope: ApiKeyScope) {
  const role = membership?.roleRef;
  if (!membership || membership.disabled || !role ||
      (role.organizationId !== null && role.organizationId !== orgId)) return false;
  const permissions = role.permissions.map(({ permission }) => `${permission.resource}:${permission.action}`);
  return scope === 'full'
    ? permissions.includes('settings:manage')
    : permissions.includes('posts:create') || permissions.includes('posts:manage');
}

@Injectable()
export class ApiKeysService {
  constructor(private repo: ApiKeysRepository) {}

  private generateKey(scope: 'full' | 'competitors:clip' = 'full'): { plaintext: string; hashedKey: string; prefix: string } {
    const random = crypto.randomBytes(32).toString('base64').replace(/[+/=]/g, '').slice(0, 43);
    const kindPrefix = scope === 'competitors:clip' ? 'pm_clip_' : 'pm_live_';
    const plaintext = `${kindPrefix}${random}`;
    const hashedKey = crypto.createHash('sha256').update(plaintext).digest('hex');
    const prefix = `${kindPrefix}${plaintext.slice(8, 12)}`;
    return { plaintext, hashedKey, prefix };
  }

  async createKey(
    userId: string,
    orgId: string,
    name: string,
    expiresAt?: string,
    scope: 'full' | 'competitors:clip' = 'full',
  ) {
    if (!permitsScope(await this.repo.findMembership(userId, orgId), orgId, scope)) {
      throw new ForbiddenException('Insufficient permission to issue this API key scope');
    }
    const { plaintext, hashedKey, prefix } = this.generateKey(scope);
    const expiresAtDate = this.parseExpiry(expiresAt);
    await this.repo.create({ organizationId: orgId, userId, name, hashedKey, prefix, scope, expiresAt: expiresAtDate });
    return { plaintext, prefix, name, scope };
  }

  async listKeys(userId: string, orgId: string) {
    return this.repo.listForUserOrg(userId, orgId);
  }

  async findActiveByHash(hash: string, allowedScopes: readonly ApiKeyScope[] = ['full']) {
    const key = await this.repo.findActiveByHash(hash);
    if (!key || !key.user.activated || (key.scope !== 'full' && key.scope !== 'competitors:clip') || !allowedScopes.includes(key.scope)) return null;
    const membership = key.user.organizations.find((member) => member.organizationId === key.organizationId);
    // Re-evaluate issuance authority on every use: role demotion, disabled or
    // removed membership immediately removes the delegated authority. The
    // default lookup excludes scoped clipper keys from MCP/enterprise consumers.
    if (!permitsScope(membership, key.organizationId, key.scope)) return null;
    return key;
  }

  async revokeKey(id: string, userId: string, orgId: string) {
    return this.repo.revoke(id, userId, orgId);
  }

  async rotateKey(id: string, userId: string, orgId: string, name: string, expiresAt?: string) {
    const current = await this.repo.findOwnedActive(id, userId, orgId);
    if (!current) throw new NotFoundException('Active API key not found');
    if (current.scope !== 'full' && current.scope !== 'competitors:clip') {
      throw new ForbiddenException('Unsupported API key scope');
    }
    if (!permitsScope(await this.repo.findMembership(userId, orgId), orgId, current.scope)) {
      throw new ForbiddenException('Insufficient permission to rotate this API key scope');
    }
    const { plaintext, hashedKey, prefix } = this.generateKey(current.scope);
    const replacement = await this.repo.rotate(id, userId, orgId, current.scope, {
      name, hashedKey, prefix,
      // Omitted expiry retains the original lifetime rather than extending it.
      expiresAt: expiresAt === undefined ? current.expiresAt : this.parseExpiry(expiresAt),
    });
    if (!replacement) throw new NotFoundException('Active API key not found');
    return { plaintext, prefix, name, scope: current.scope };
  }

  private parseExpiry(expiresAt?: string) {
    if (!expiresAt) return null;
    const date = new Date(expiresAt);
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
      throw new BadRequestException('API key expiry must be a future date');
    }
    return date;
  }

  async touchLastUsed(id: string, orgId: string) {
    return this.repo.touchLastUsed(id, orgId);
  }
}
