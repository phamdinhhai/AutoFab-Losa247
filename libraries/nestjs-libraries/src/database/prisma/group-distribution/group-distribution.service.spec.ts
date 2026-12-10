import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { GroupDistributionService } from './group-distribution.service';
import { approvalMaterialHash } from '../posts/approval-material';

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

  it('supports optional-policy community caption generation and logs audit when marked SHARED', async () => {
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
        requirePostApproval: false,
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

  it('blocks AI/custom community captions under mandatory review, including edits of published posts', async () => {
    const material = {
      id: 'post_1', organizationId: 'org_1', integrationId: 'page_1', state: 'PUBLISHED',
      content: 'Approved caption', settings: '{}', image: '[]', approvalStatus: 'approved',
    };
    const post = { ...material, approvalMaterialHash: approvalMaterialHash(material) };
    const repo = {
      findTargetsByIds: vi.fn(), upsertDistribution: vi.fn(),
      findDistributionById: vi.fn().mockResolvedValue({ id: 'dist', postId: post.id, customCaption: post.content }),
      updateDistribution: vi.fn(),
    };
    const ai = { generateText: vi.fn() };
    const posts = {
      getPostById: vi.fn().mockResolvedValue(post),
      getApprovalPolicy: vi.fn().mockResolvedValue({ requirePostApproval: true }),
    };
    const service = new GroupDistributionService(repo as any, posts as any, ai as any, {} as any);
    await expect(service.assignPostToGroups('org_1', { postId: post.id, targetIds: ['group'], generateGroupCaption: true }))
      .rejects.toThrow('Custom community captions are disabled');
    await expect(service.updateDistributionStatus('org_1', 'dist', { status: 'SHARED', customCaption: 'Unreviewed change' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(ai.generateText).not.toHaveBeenCalled();
    expect(repo.updateDistribution).not.toHaveBeenCalled();
  });

  it('checks current post approval again when an existing distribution is marked shared', async () => {
    const repo = {
      findDistributionById: vi.fn().mockResolvedValue({ id: 'dist', postId: 'post', customCaption: 'Previously approved' }),
      updateDistribution: vi.fn(),
    };
    const posts = {
      getPostById: vi.fn().mockResolvedValue({ id: 'post', content: 'Edited', approvalStatus: 'pending' }),
      getApprovalPolicy: vi.fn().mockResolvedValue({ requirePostApproval: true }),
    };
    const service = new GroupDistributionService(repo as any, posts as any, {} as any, {} as any);
    await expect(service.updateDistributionStatus('org', 'dist', { status: 'SHARED' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.updateDistribution).not.toHaveBeenCalled();
  });

  it('rejects cross-organization postId with NotFoundException before touching targets', async () => {
    const repo = { findTargetsByIds: vi.fn(), upsertDistribution: vi.fn() };
    const posts = {
      getPostById: vi.fn().mockResolvedValue(null),
      getApprovalPolicy: vi.fn(),
    };
    const service = new GroupDistributionService(repo as any, posts as any, {} as any, {} as any);
    await expect(
      service.assignPostToGroups('org_b', { postId: 'post_from_org_a', targetIds: ['grp_1'] }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.findTargetsByIds).not.toHaveBeenCalled();
    expect(repo.upsertDistribution).not.toHaveBeenCalled();
  });

  it('rejects cross-organization or inactive targetIds with BadRequestException', async () => {
    const material = {
      id: 'post_1', organizationId: 'org_1', integrationId: 'page_1', state: 'PUBLISHED',
      content: 'Approved caption', settings: '{}', image: '[]', approvalStatus: 'approved',
      createdById: 'author_1', approvedById: 'reviewer_2',
    };
    const post = { ...material, approvalMaterialHash: approvalMaterialHash(material) };
    const repo = {
      findTargetsByIds: vi.fn().mockResolvedValue([]),
      upsertDistribution: vi.fn(),
    };
    const posts = {
      getPostById: vi.fn().mockResolvedValue(post),
      getApprovalPolicy: vi.fn().mockResolvedValue({ requirePostApproval: true, allowSelfApproval: false }),
    };
    const service = new GroupDistributionService(repo as any, posts as any, {} as any, {} as any);
    await expect(
      service.assignPostToGroups('org_1', { postId: 'post_1', targetIds: ['grp_other_org'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.upsertDistribution).not.toHaveBeenCalled();
  });

  it('blocks legacy approved posts missing approvalMaterialHash (fail-closed)', async () => {
    const repo = { findTargetsByIds: vi.fn(), upsertDistribution: vi.fn() };
    const posts = {
      getPostById: vi.fn().mockResolvedValue({
        id: 'post_legacy', organizationId: 'org_1', integrationId: 'page_1',
        state: 'PUBLISHED', content: 'Legacy text', approvalStatus: 'approved',
        approvalMaterialHash: null, createdById: 'author_1', approvedById: 'reviewer_2',
      }),
      getApprovalPolicy: vi.fn().mockResolvedValue({ requirePostApproval: true, allowSelfApproval: false }),
    };
    const service = new GroupDistributionService(repo as any, posts as any, {} as any, {} as any);
    await expect(
      service.assignPostToGroups('org_1', { postId: 'post_legacy', targetIds: ['grp_1'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.upsertDistribution).not.toHaveBeenCalled();
  });

  it('blocks posts whose approvalMaterialHash is stale after a material content edit', async () => {
    const original = {
      id: 'post_1', organizationId: 'org_1', integrationId: 'page_1',
      content: 'Original approved copy', settings: '{}', image: '[]',
    };
    const tampered = {
      ...original,
      content: 'Tampered unreviewed copy',
      state: 'PUBLISHED',
      approvalStatus: 'approved',
      approvalMaterialHash: approvalMaterialHash(original),
      createdById: 'author_1',
      approvedById: 'reviewer_2',
    };
    const repo = { findTargetsByIds: vi.fn(), upsertDistribution: vi.fn() };
    const posts = {
      getPostById: vi.fn().mockResolvedValue(tampered),
      getApprovalPolicy: vi.fn().mockResolvedValue({ requirePostApproval: true, allowSelfApproval: false }),
    };
    const service = new GroupDistributionService(repo as any, posts as any, {} as any, {} as any);
    await expect(
      service.assignPostToGroups('org_1', { postId: 'post_1', targetIds: ['grp_1'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('blocks self-approved posts when allowSelfApproval is false', async () => {
    const material = {
      id: 'post_1', organizationId: 'org_1', integrationId: 'page_1',
      content: 'Self approved copy', settings: '{}', image: '[]',
    };
    const post = {
      ...material,
      state: 'PUBLISHED',
      approvalStatus: 'approved',
      approvalMaterialHash: approvalMaterialHash(material),
      createdById: 'same_user',
      approvedById: 'same_user',
    };
    const repo = { findTargetsByIds: vi.fn(), upsertDistribution: vi.fn() };
    const posts = {
      getPostById: vi.fn().mockResolvedValue(post),
      getApprovalPolicy: vi.fn().mockResolvedValue({ requirePostApproval: true, allowSelfApproval: false }),
    };
    const service = new GroupDistributionService(repo as any, posts as any, {} as any, {} as any);
    await expect(
      service.assignPostToGroups('org_1', { postId: 'post_1', targetIds: ['grp_1'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
