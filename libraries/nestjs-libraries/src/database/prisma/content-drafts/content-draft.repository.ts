import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma.service';

interface DraftContent {
  content: string;
  brandId?: string | null;
  campaignId?: string | null;
}

@Injectable()
export class ContentDraftRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(organizationId: string, id: string) {
    return this.prisma.contentDraft.findUnique({ where: { id, organizationId } });
  }

  list(organizationId: string, skip: number, take: number) {
    return this.prisma.contentDraft.findMany({
      where: { organizationId },
      select: { id: true, content: true, updatedAt: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  async create(organizationId: string, actorId: string, commandId: string, input: DraftContent) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(commandId)) {
      throw new BadRequestException({ code: 'DRAFT_INVALID_COMMAND' });
    }
    const content = this.normalize(input);
    const requestHash = createHash('sha256')
      .update(JSON.stringify([actorId, content.content, content.brandId, content.campaignId]))
      .digest('hex');

    return this.prisma.$transaction(async (tx) => {
      const where = { organizationId_createCommandId: { organizationId, createCommandId: commandId } };
      const existing = await tx.contentDraft.findUnique({ where });
      if (existing) {
        this.assertReplay(existing.createRequestHash, requestHash);
        return existing;
      }

      await this.assertReferences(tx, organizationId, content);
      await tx.contentDraft.createMany({
        data: {
          ...content,
          organizationId,
          createdById: actorId,
          createCommandId: commandId,
          createRequestHash: requestHash,
        },
        skipDuplicates: true,
      });
      const draft = await tx.contentDraft.findUniqueOrThrow({ where });
      this.assertReplay(draft.createRequestHash, requestHash);
      return draft;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async save(organizationId: string, id: string, expectedRevision: number, input: DraftContent) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || expectedRevision >= 2147483647) {
      throw new BadRequestException({ code: 'DRAFT_INVALID_REVISION' });
    }
    const content = this.normalize(input);

    return this.prisma.$transaction(async (tx) => {
      const where = { id, organizationId };
      const current = await tx.contentDraft.findUnique({ where, select: { revision: true } });
      if (!current) throw new NotFoundException({ code: 'DRAFT_NOT_FOUND' });
      if (current.revision !== expectedRevision) this.revisionConflict(current.revision);

      await this.assertReferences(tx, organizationId, content);
      const result = await tx.contentDraft.updateMany({
        where: { ...where, revision: expectedRevision },
        data: { ...content, revision: { increment: 1 } },
      });
      if (result.count === 0) {
        const latest = await tx.contentDraft.findUnique({ where, select: { revision: true } });
        if (!latest) throw new NotFoundException({ code: 'DRAFT_NOT_FOUND' });
        this.revisionConflict(latest.revision);
      }
      return tx.contentDraft.findUniqueOrThrow({ where });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private normalize(input: DraftContent) {
    if (typeof input.content !== 'string' || Buffer.byteLength(input.content, 'utf8') > 65536) {
      throw new BadRequestException({ code: 'DRAFT_INVALID_CONTENT' });
    }
    return { content: input.content, brandId: input.brandId ?? null, campaignId: input.campaignId ?? null };
  }

  private assertReplay(savedHash: string, requestHash: string) {
    if (savedHash !== requestHash) {
      throw new ConflictException({ code: 'DRAFT_COMMAND_CONFLICT' });
    }
  }

  private revisionConflict(currentRevision: number): never {
    throw new ConflictException({ code: 'DRAFT_REVISION_CONFLICT', currentRevision });
  }

  private async assertReferences(
    tx: Prisma.TransactionClient,
    organizationId: string,
    input: Pick<DraftContent, 'brandId' | 'campaignId'>,
  ) {
    const { brandId, campaignId } = input;
    if (brandId !== null && brandId !== undefined) {
      const brand = await tx.aIBrandProfile.findUnique({ where: { id: brandId, organizationId }, select: { id: true } });
      if (!brand) throw new NotFoundException({ code: 'DRAFT_BRAND_NOT_FOUND' });
    }
    if (campaignId !== null && campaignId !== undefined) {
      const campaign = await tx.campaign.findUnique({
        where: { id: campaignId, organizationId, deletedAt: null, archived: false },
        select: { id: true },
      });
      if (!campaign) throw new NotFoundException({ code: 'DRAFT_CAMPAIGN_NOT_FOUND' });
      if (brandId) {
        const brands = await tx.campaignItem.findMany({
          where: { campaignId, organizationId, entityType: 'AI_BRAND_PROFILE' },
          select: { entityId: true },
        });
        if (brands.length && !brands.some(({ entityId }) => entityId === brandId)) {
          throw new ConflictException({ code: 'DRAFT_CAMPAIGN_BRAND_MISMATCH' });
        }
      }
    }
  }
}
