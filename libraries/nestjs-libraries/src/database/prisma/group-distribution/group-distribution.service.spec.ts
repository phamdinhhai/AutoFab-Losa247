import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { GroupDistributionService } from './group-distribution.service';

describe('GroupDistributionService', () => {
  it('blocks assigning an unapproved draft when org requires post approval', async () => {
    const repo = { findTargetsByIds: vi.fn(), upsertDistribution: vi.fn() };
    const postsService = {
      getPostById: vi.fn().mockResolvedValue({
        id: 'post_1',
        state: 'DRAFT',
        approvalStatus: 'pending',
        content: 'Draft',
      }),
      getApprovalPolicy: vi.fn().mockResolvedValue({
        requirePostApproval: true,
        allowSelfApproval: false,
      }),
    };
    const service = new GroupDistributionService(
      repo as any,
      postsService as any,
      {} as any,
      { create: vi.fn() } as any,
    );

    await expect(
      service.assignPostToGroups('org_1', { postId: 'post_1', targetIds: ['grp_1'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('queues an approved post to target Facebook groups and logs audit when marked SHARED', async () => {
    const repo = {
      findTargetsByIds: vi.fn().mockResolvedValue([
        { id: 'grp_1', name: 'Marketing VN Community', notes: 'No hard sell' },
      ]),
      upsertDistribution: vi.fn().mockResolvedValue({
        id: 'dist_1',
        postId: 'post_1',
        targetId: 'grp_1',
        status: 'PENDING',
        customCaption: 'Natural community caption',
      }),
      findDistributionById: vi.fn().mockResolvedValue({
        id: 'dist_1',
        postId: 'post_1',
        targetId: 'grp_1',
        status: 'SHARED',
        target: { name: 'Marketing VN Community' },
      }),
      updateDistribution: vi.fn().mockResolvedValue({ count: 1 }),
    };
    const postsService = {
      getPostById: vi.fn().mockResolvedValue({
        id: 'post_1',
        state: 'PUBLISHED',
        approvalStatus: 'approved',
        content: 'Page post content',
      }),
      getApprovalPolicy: vi.fn().mockResolvedValue({
        requirePostApproval: true,
        allowSelfApproval: false,
      }),
    };
    const aiModelProvider = {
      generateText: vi.fn().mockResolvedValue('Natural community caption'),
    };
    const auditService = { create: vi.fn().mockResolvedValue(undefined) };

    const service = new GroupDistributionService(
      repo as any,
      postsService as any,
      aiModelProvider as any,
      auditService as any,
    );

    const assigned = await service.assignPostToGroups(
      'org_1',
      {
        postId: 'post_1',
        targetIds: ['grp_1'],
        generateGroupCaption: true,
        language: 'vi',
      },
      'user_1',
    );
    expect(assigned.distributions).toHaveLength(1);
    expect(aiModelProvider.generateText).toHaveBeenCalled();

    const shared = await service.updateDistributionStatus(
      'org_1',
      'dist_1',
      { status: 'SHARED', externalPostUrl: 'https://facebook.com/groups/1/posts/99' },
      'user_1',
    );
    expect(shared?.status).toBe('SHARED');
    expect(auditService.create).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'group_distribution.shared' }),
    );
  });
});
