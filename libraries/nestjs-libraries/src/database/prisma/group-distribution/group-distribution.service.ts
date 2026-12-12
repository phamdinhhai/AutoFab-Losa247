import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { GroupDistributionRepository } from './group-distribution.repository';
import { PostsService } from '@postmill-ai/nestjs-libraries/database/prisma/posts/posts.service';
import { AIModelProvider } from '@postmill-ai/nestjs-libraries/ai/ai-model.provider';
import { AuditService } from '@postmill-ai/nestjs-libraries/database/prisma/audit/audit.service';
import type {
  AssignPostGroupsDto,
  CreateGroupTargetDto,
  UpdateGroupDistributionStatusDto,
  UpdateGroupTargetDto,
} from '@postmill-ai/nestjs-libraries/dtos/group-distribution/group-distribution.dto';
import { hasCurrentApproval, isApprovalModeSupported } from '../posts/approval-material';

@Injectable()
export class GroupDistributionService {
  constructor(
    private _repo: GroupDistributionRepository,
    private _postsService: PostsService,
    private _aiModelProvider: AIModelProvider,
    private _auditService: AuditService,
  ) {}

  async lockActiveDraftTarget(tx: Prisma.TransactionClient, organizationId: string, id: string) {
    const [target] = await this._repo.lockActiveDraftTarget(tx, organizationId, id);
    return target ?? null;
  }

  listActiveDraftTargets(organizationId: string, skip: number, take: number) {
    return this._repo.listActiveDraftTargets(organizationId, skip, take);
  }

  registerDraftTarget(organizationId: string, name: string, groupUrl: string, groupId: string) {
    return this._repo.registerDraftTarget(organizationId, name, groupUrl, groupId);
  }
  listTargets(orgId: string) {
    return this._repo.listTargets(orgId);
  }

  createTarget(orgId: string, dto: CreateGroupTargetDto) {
    return this._repo.createTarget(orgId, {
      name: dto.name.trim(),
      groupUrl: dto.groupUrl.trim(),
      groupId: dto.groupId?.trim() || null,
      category: dto.category?.trim() || null,
      notes: dto.notes?.trim() || null,
      active: dto.active ?? true,
    });
  }

  async updateTarget(orgId: string, id: string, dto: UpdateGroupTargetDto) {
    const existing = await this._repo.findTargetById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Group distribution target not found');
    }
    await this._repo.updateTarget(orgId, id, {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.groupUrl !== undefined ? { groupUrl: dto.groupUrl.trim() } : {}),
      ...(dto.groupId !== undefined ? { groupId: dto.groupId?.trim() || null } : {}),
      ...(dto.category !== undefined ? { category: dto.category?.trim() || null } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
      ...(dto.active !== undefined ? { active: dto.active } : {}),
    });
    return this._repo.findTargetById(orgId, id);
  }

  async deleteTarget(orgId: string, id: string) {
    const existing = await this._repo.findTargetById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Group distribution target not found');
    }
    await this._repo.deleteTarget(orgId, id);
    return { deleted: true, id };
  }

  listDistributions(orgId: string, postId?: string, status?: string) {
    return this._repo.listDistributions(orgId, postId, status);
  }

  async assignPostToGroups(
    orgId: string,
    dto: AssignPostGroupsDto,
    userId?: string,
  ) {
    const post = await this._postsService.getPostById(dto.postId, orgId);
    if (!post) {
      throw new NotFoundException('Post not found');
    }

    // Respect org approval policy: do not queue unapproved drafts or queued posts for group sharing
    const policy = await this._postsService.getApprovalPolicy(orgId);
    if (
      (policy.requirePostApproval || post.campaignId) &&
      (!hasCurrentApproval(post) || !isApprovalModeSupported(post) ||
        (policy.requirePostApproval && !policy.allowSelfApproval && post.createdById && post.createdById === post.approvedById))
    ) {
      throw new ForbiddenException(
        'Post must be approved before queuing for Facebook Group distribution',
      );
    }
    if ((policy.requirePostApproval || post.campaignId) && dto.generateGroupCaption) {
      throw new ForbiddenException('Custom community captions are disabled under approval policy; use the approved post text');
    }

    const targets = await this._repo.findTargetsByIds(orgId, dto.targetIds);
    if (targets.length === 0) {
      throw new BadRequestException('No active target groups found');
    }

    const results = [];
    for (const target of targets) {
      let customCaption: string | null = post.content;
      if (dto.generateGroupCaption) {
        try {
          customCaption = await this._aiModelProvider.generateText(
            'utility',
            [
              `Rewrite this approved social post into a natural, community-friendly Facebook Group post for "${target.name}".`,
              target.notes ? `Group guidelines/notes: ${target.notes}` : '',
              `Language: ${dto.language || 'vi'}`,
              'Keep the core message and CTA, avoid sounding spammy.',
              '',
              'Original post:',
              post.content,
            ]
              .filter(Boolean)
              .join('\n'),
            {
              orgId,
              userId,
              brandId: post.brandId ?? undefined,
              platform: 'facebook',
            },
          );
        } catch {
          customCaption = post.content;
        }
      }

      const dist = await this._repo.upsertDistribution(
        orgId,
        post.id,
        target.id,
        customCaption,
      );
      results.push(dist);
    }

    return { postId: post.id, distributions: results };
  }

  async updateDistributionStatus(
    orgId: string,
    id: string,
    dto: UpdateGroupDistributionStatusDto,
    userId?: string,
  ) {
    const existing = await this._repo.findDistributionById(orgId, id);
    if (!existing) {
      throw new NotFoundException('Group distribution entry not found');
    }

    const post = await this._postsService.getPostById(existing.postId, orgId);
    if (!post) throw new NotFoundException('Post not found');
    const policy = await this._postsService.getApprovalPolicy(orgId);
    const requiresApproval = policy.requirePostApproval || Boolean(post.campaignId);
    if (requiresApproval) {
      const caption = dto.customCaption ?? existing.customCaption ?? post.content;
      if (!hasCurrentApproval(post) || !isApprovalModeSupported(post) || caption !== post.content ||
        (policy.requirePostApproval && !policy.allowSelfApproval && post.createdById && post.createdById === post.approvedById)) {
        throw new ForbiddenException('Community sharing requires current approved material and an unchanged approved caption');
      }
    }

    const updated = await this._repo.updateDistribution(orgId, id, {
      status: dto.status,
      ...(dto.customCaption !== undefined ? { customCaption: dto.customCaption } : {}),
      ...(dto.externalPostUrl !== undefined
        ? { externalPostUrl: dto.externalPostUrl?.trim() || null }
        : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
      sharedAt: dto.status === 'SHARED' ? new Date() : null,
      sharedById: dto.status === 'SHARED' ? (userId ?? null) : null,
    }, requiresApproval ? post : undefined, requiresApproval ? existing.customCaption : undefined);
    if (updated.count !== 1) throw new ForbiddenException('Post changed before community distribution was recorded');

    if (dto.status === 'SHARED') {
      await this._auditService.create({
        organizationId: orgId,
        userId,
        action: 'group_distribution.shared',
        entity: 'post_group_distribution',
        entityId: id,
        entityName: existing.target?.name,
        details: JSON.stringify({
          postId: existing.postId,
          targetId: existing.targetId,
          externalPostUrl: dto.externalPostUrl || null,
        }),
      });
    }

    return this._repo.findDistributionById(orgId, id);
  }
}
