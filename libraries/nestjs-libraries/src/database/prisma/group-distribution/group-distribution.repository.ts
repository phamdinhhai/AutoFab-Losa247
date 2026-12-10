import { Injectable } from '@nestjs/common';
import { Post, Prisma } from '@prisma/client';
import { PrismaRepository } from '@postmill-ai/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class GroupDistributionRepository {
  constructor(
    private _target: PrismaRepository<'groupDistributionTarget'>,
    private _dist: PrismaRepository<'postGroupDistribution'>,
  ) {}

  listTargets(orgId: string) {
    return this._target.model.groupDistributionTarget.findMany({
      where: { organizationId: orgId },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      include: {
        _count: { select: { distributions: true } },
      },
    });
  }

  findTargetById(orgId: string, id: string) {
    return this._target.model.groupDistributionTarget.findFirst({
      where: { id, organizationId: orgId },
    });
  }

  findTargetsByIds(orgId: string, ids: string[]) {
    return this._target.model.groupDistributionTarget.findMany({
      where: { organizationId: orgId, id: { in: ids }, active: true },
    });
  }

  createTarget(
    orgId: string,
    data: Omit<
      Prisma.GroupDistributionTargetUncheckedCreateInput,
      'organizationId'
    >,
  ) {
    return this._target.model.groupDistributionTarget.create({
      data: { ...data, organizationId: orgId },
    });
  }

  updateTarget(
    orgId: string,
    id: string,
    data: Prisma.GroupDistributionTargetUncheckedUpdateInput,
  ) {
    return this._target.model.groupDistributionTarget.updateMany({
      where: { id, organizationId: orgId },
      data,
    });
  }

  deleteTarget(orgId: string, id: string) {
    return this._target.model.groupDistributionTarget.deleteMany({
      where: { id, organizationId: orgId },
    });
  }

  listDistributions(orgId: string, postId?: string, status?: string) {
    return this._dist.model.postGroupDistribution.findMany({
      where: {
        organizationId: orgId,
        ...(postId ? { postId } : {}),
        ...(status ? { status } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      include: {
        target: true,
        post: {
          select: {
            id: true,
            content: true,
            state: true,
            approvalStatus: true,
            publishDate: true,
            releaseURL: true,
            image: true,
          },
        },
      },
    });
  }

  findDistributionById(orgId: string, id: string) {
    return this._dist.model.postGroupDistribution.findFirst({
      where: { id, organizationId: orgId },
      include: { target: true },
    });
  }

  upsertDistribution(
    orgId: string,
    postId: string,
    targetId: string,
    customCaption?: string | null,
  ) {
    return this._dist.model.postGroupDistribution.upsert({
      where: { postId_targetId: { postId, targetId } },
      create: {
        organizationId: orgId,
        postId,
        targetId,
        status: 'PENDING',
        customCaption: customCaption ?? null,
      },
      update: {
        ...(customCaption !== undefined ? { customCaption } : {}),
      },
      include: { target: true },
    });
  }

  updateDistribution(
    orgId: string,
    id: string,
    data: Prisma.PostGroupDistributionUncheckedUpdateInput,
    approvedPost?: Post,
    expectedCaption?: string | null,
  ) {
    return this._dist.model.postGroupDistribution.updateMany({
      where: {
        id, organizationId: orgId,
        ...(approvedPost ? {
          customCaption: expectedCaption ?? null,
          post: {
            organizationId: orgId, approvalStatus: 'approved',
            approvalMaterialHash: approvedPost.approvalMaterialHash,
            content: approvedPost.content, image: approvedPost.image,
            settings: approvedPost.settings, integrationId: approvedPost.integrationId,
            campaignId: approvedPost.campaignId, brandId: approvedPost.brandId,
            parentPostId: null, intervalInDays: null,
          },
        } : {}),
      },
      data,
    });
  }
}
