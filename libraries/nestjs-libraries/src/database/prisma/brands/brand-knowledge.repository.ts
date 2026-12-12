import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

export interface KnowledgeMaterial {
  kind: string;
  title: string;
  content: string;
  source: string;
  status: string;
  validFrom: Date | null;
  expiresAt: Date | null;
}

function snapshot(material: KnowledgeMaterial) {
  return { ...material, validFrom: material.validFrom?.toISOString() ?? null, expiresAt: material.expiresAt?.toISOString() ?? null };
}

@Injectable()
export class BrandKnowledgeRepository {
  constructor(private readonly db: PrismaService) {}

  list(organizationId: string, brandId: string, query: string, offset: number) {
    const where = {
      organizationId, brandId, deletedAt: null,
      ...(query ? { OR: ['title', 'content', 'source'].map((field) => ({ [field]: { contains: query, mode: 'insensitive' as const } })) } : {}),
    };
    return this.db.$transaction([
      this.db.brandKnowledgeEntry.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: offset, take: 20 }),
      this.db.brandKnowledgeEntry.count({ where }),
    ]).then(([items, total]) => ({ items, total, offset, limit: 20 }));
  }

  async create(organizationId: string, brandId: string, actorId: string, commandId: string, requestHash: string, material: KnowledgeMaterial) {
    const replay = async () => {
      const existing = await this.db.brandKnowledgeEntry.findUnique({ where: { organizationId_commandId: { organizationId, commandId } } });
      if (!existing) return null;
      if (existing.createdBy !== actorId || existing.requestHash !== requestHash || existing.brandId !== brandId) {
        throw new ConflictException({ code: 'KNOWLEDGE_COMMAND_CONFLICT' });
      }
      return existing;
    };
    const previous = await replay();
    if (previous) return previous;
    try {
      return await this.db.$transaction(async (tx) => {
        const entry = await tx.brandKnowledgeEntry.create({ data: {
          ...material, organizationId, brandId, createdBy: actorId, updatedBy: actorId, commandId, requestHash,
        } });
        await tx.brandKnowledgeRevision.create({ data: {
          organizationId, entryId: entry.id, revision: entry.revision, actorId, snapshot: snapshot(material),
        } });
        return entry;
      });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      const existing = await replay();
      if (!existing) throw error;
      return existing;
    }
  }

  async update(organizationId: string, brandId: string, actorId: string, id: string, revision: number, material: KnowledgeMaterial) {
    return this.db.$transaction(async (tx) => {
      const changed = await tx.brandKnowledgeEntry.updateMany({
        where: { id, organizationId, brandId, revision, deletedAt: null },
        data: { ...material, updatedBy: actorId, revision: { increment: 1 } },
      });
      if (!changed.count) {
        const current = await tx.brandKnowledgeEntry.findFirst({ where: { id, organizationId, brandId, deletedAt: null } });
        if (!current) throw new NotFoundException({ code: 'KNOWLEDGE_NOT_FOUND' });
        throw new ConflictException({ code: 'KNOWLEDGE_REVISION_CONFLICT', currentRevision: current.revision });
      }
      await tx.brandKnowledgeRevision.create({ data: {
        organizationId, entryId: id, revision: revision + 1, actorId, snapshot: snapshot(material),
      } });
      return tx.brandKnowledgeEntry.findFirstOrThrow({ where: { id, organizationId, brandId } });
    });
  }

  async history(organizationId: string, brandId: string, id: string) {
    const entry = await this.db.brandKnowledgeEntry.findFirst({ where: { id, organizationId, brandId, deletedAt: null } });
    if (!entry) throw new NotFoundException({ code: 'KNOWLEDGE_NOT_FOUND' });
    return this.db.brandKnowledgeRevision.findMany({ where: { organizationId, entryId: id }, orderBy: { revision: 'desc' }, take: 50 });
  }

  context(organizationId: string, brandId: string, now: Date) {
    return this.db.brandKnowledgeEntry.findMany({
      where: {
        organizationId, brandId, deletedAt: null, status: 'verified', brand: { enabled: true, organizationId },
        AND: [
          { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        ],
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take: 20,
      select: { id: true, kind: true, title: true, content: true, source: true, revision: true, validFrom: true, expiresAt: true },
    });
  }
}
