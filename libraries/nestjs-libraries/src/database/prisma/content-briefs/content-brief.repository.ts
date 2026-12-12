import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import type { BriefInput, BriefEvidence } from './content-brief.service';

@Injectable()
export class ContentBriefRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(organizationId: string, skip: number) {
    return this.prisma.contentBrief.findMany({
      where: { organizationId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 51, skip,
      select: { id: true, title: true, objective: true, createdAt: true, brandId: true, campaignId: true },
    });
  }

  find(organizationId: string, id: string) {
    return this.prisma.contentBrief.findFirst({ where: { organizationId, id } });
  }

  replay(organizationId: string, commandId: string) {
    return this.prisma.contentBrief.findUnique({ where: { organizationId_commandId: { organizationId, commandId } } });
  }

  async create(organizationId: string, createdById: string, commandHash: string, input: BriefInput, evidence: BriefEvidence[]) {
    return this.prisma.$transaction(async (tx) => {
      if (input.brandId && !await tx.aIBrandProfile.findFirst({ where: { id: input.brandId, organizationId }, select: { id: true } })) {
        throw new NotFoundException({ code: 'BRIEF_BRAND_NOT_FOUND' });
      }
      if (input.campaignId && !await tx.campaign.findFirst({
        where: { id: input.campaignId, organizationId, deletedAt: null, archived: false }, select: { id: true },
      })) throw new NotFoundException({ code: 'BRIEF_CAMPAIGN_NOT_FOUND' });
      await tx.contentBrief.createMany({
        data: {
          organizationId, createdById, commandHash, commandId: input.commandId,
          title: input.title, objective: input.objective, instructions: input.instructions,
          brandId: input.brandId ?? null, campaignId: input.campaignId ?? null,
          evidence: evidence.map((item) => ({ ...item })),
        }, skipDuplicates: true,
      });
      const brief = await tx.contentBrief.findUniqueOrThrow({
        where: { organizationId_commandId: { organizationId, commandId: input.commandId } },
      });
      if (brief.commandHash !== commandHash || brief.createdById !== createdById) {
        throw new ConflictException({ code: 'BRIEF_COMMAND_REUSED' });
      }
      return brief;
    });
  }
}
