import { Injectable } from '@nestjs/common';
import { PrismaService } from '@postmill-ai/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class ApiKeysRepository {
  constructor(private prisma: PrismaService) {}

  async create(data: { organizationId: string; userId: string; name: string; hashedKey: string; prefix: string; scope?: string; expiresAt?: Date | null }) {
    return this.prisma.apiKey.create({ data });
  }

  async listForUserOrg(userId: string, orgId: string) {
    return this.prisma.apiKey.findMany({
      where: { userId, organizationId: orgId },
      orderBy: { createdAt: 'desc' },
    });
  }

  findMembership(userId: string, orgId: string) {
    return this.prisma.userOrganization.findFirst({
      where: { userId, organizationId: orgId, disabled: false, user: { activated: true } },
      include: {
        roleRef: { include: { permissions: { include: { permission: true } } } },
      },
    });
  }

  findOwnedActive(id: string, userId: string, orgId: string) {
    return this.prisma.apiKey.findFirst({
      where: {
        id, userId, organizationId: orgId, revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    });
  }

  // Conditional revoke and replacement are one transaction: a failed insert
  // leaves the old credential usable, and concurrent rotations cannot both win.
  rotate(
    id: string,
    userId: string,
    orgId: string,
    scope: string,
    replacement: { name: string; hashedKey: string; prefix: string; expiresAt: Date | null },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.apiKey.updateMany({
        where: {
          id, userId, organizationId: orgId, scope, revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) return null;
      return tx.apiKey.create({
        data: { ...replacement, userId, organizationId: orgId, scope },
      });
    });
  }

  async findActiveByHash(hash: string) {
    const key = await this.prisma.apiKey.findFirst({
      where: {
        hashedKey: hash,
        revokedAt: null,
        AND: [
          { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        ],
        user: { activated: true },
      },
      include: {
        organization: {
          include: {
            subscription: {
              select: {
                subscriptionTier: true,
                totalChannels: true,
                isLifetime: true,
              },
            },
          },
        },
        user: {
          include: {
            organizations: {
              where: { disabled: false },
              include: {
                roleRef: { include: { permissions: { include: { permission: true } } } },
              },
            },
          },
        },
      },
    });
    // A credential never substitutes for current tenant membership. Keep this
    // check centrally so MCP/enterprise consumers cannot bypass removal either.
    if (!key || !key.user.organizations.some((membership) =>
      membership.organizationId === key.organizationId && membership.roleRef &&
      (membership.roleRef.organizationId === null || membership.roleRef.organizationId === key.organizationId),
    )) return null;
    return key;
  }

  async revoke(id: string, userId: string, orgId: string) {
    return this.prisma.apiKey.update({
      where: { id, userId, organizationId: orgId },
      data: { revokedAt: new Date() },
    });
  }

  async touchLastUsed(id: string, organizationId: string) {
    // Throttle writes: only update when lastUsedAt is null or older than a minute,
    // so a busy key doesn't write on every request.
    const oneMinuteAgo = new Date(Date.now() - 60_000);
    return this.prisma.apiKey.updateMany({
      where: {
        id,
        organizationId,
        OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: oneMinuteAgo } }],
      },
      data: { lastUsedAt: new Date() },
    });
  }
}
