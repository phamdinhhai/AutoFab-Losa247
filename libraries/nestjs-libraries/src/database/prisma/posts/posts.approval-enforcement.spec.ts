import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { PostsService } from './posts.service';

function createPostsApprovalHarness(policy: {
  requirePostApproval: boolean;
  allowSelfApproval: boolean;
}) {
  const postRepository = {
    getPostById: vi.fn(),
    updateApprovalStatus: vi.fn().mockResolvedValue({ count: 1 }),
    changeState: vi.fn().mockResolvedValue(undefined),
    changeDate: vi.fn().mockResolvedValue(undefined),
    getOrgApprovalQueue: vi.fn().mockResolvedValue([]),
  };
  const campaignsRepository = { findById: vi.fn() };
  const auditService = { create: vi.fn().mockResolvedValue(undefined) };
  const organizationService = {
    getApprovalPolicy: vi.fn().mockResolvedValue(policy),
  };

  const service = new PostsService(
    postRepository as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    campaignsRepository as any,
    auditService as any,
    {} as any,
    organizationService as any,
  );

  vi.spyOn(service, 'mapTypeToPost').mockImplementation(async (raw: any) => raw);
  vi.spyOn(service, 'startWorkflow').mockResolvedValue(undefined as any);

  return { service, postRepository, auditService, organizationService };
}

describe('PostsService mandatory approval enforcement', () => {
  it('blocks direct scheduling or immediate publishing when requirePostApproval is true', async () => {
    const { service } = createPostsApprovalHarness({
      requirePostApproval: true,
      allowSelfApproval: false,
    });

    await expect(
      service.validateAndCreatePost(
        'org_1',
        {
          type: 'now',
          date: new Date().toISOString(),
          posts: [{ integration: { id: 'int_1' }, value: [{ content: 'Hi', image: [] }] }],
        },
        'WEB',
        false,
        'user_author',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('blocks promoting or rescheduling an unapproved draft when requirePostApproval is true', async () => {
    const { service, postRepository } = createPostsApprovalHarness({
      requirePostApproval: true,
      allowSelfApproval: false,
    });

    postRepository.getPostById.mockResolvedValue({
      id: 'post_1',
      state: 'DRAFT',
      campaignId: null,
      approvalStatus: 'pending',
      integration: { providerIdentifier: 'facebook' },
    });

    await expect(
      service.changePostStatus('org_1', 'post_1', 'schedule'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      service.changeDate('org_1', 'post_1', '2026-12-10T10:00:00Z', 'schedule'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('blocks self-approval when allowSelfApproval is false, allows a distinct approver, and promotes approved draft', async () => {
    const { service, postRepository, auditService } = createPostsApprovalHarness({
      requirePostApproval: true,
      allowSelfApproval: false,
    });

    postRepository.getPostById.mockResolvedValueOnce({
      id: 'post_1',
      state: 'DRAFT',
      createdById: 'user_author',
      approvalStatus: 'pending',
      content: 'Draft text',
    });

    await expect(
      service.approveDraft('org_1', 'post_1', 'user_author'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    postRepository.getPostById.mockResolvedValueOnce({
      id: 'post_1',
      state: 'DRAFT',
      createdById: 'user_author',
      approvalStatus: 'pending',
      content: 'Draft text',
    });

    const approved = await service.approveDraft('org_1', 'post_1', 'user_manager');
    expect(approved.approvalStatus).toBe('approved');
    expect(auditService.create).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'post.draft.approve', userId: 'user_manager' }),
    );

    postRepository.getPostById.mockResolvedValue({
      id: 'post_1',
      state: 'DRAFT',
      createdById: 'user_author',
      approvalStatus: 'approved',
      integration: { providerIdentifier: 'facebook' },
    });

    const promoted = await service.promoteApprovedDraft('org_1', 'post_1', 'user_manager');
    expect(promoted).toEqual({ id: 'post_1', state: 'QUEUE' });
  });

  it('blocks retrying an unapproved ERROR post when requirePostApproval is true', async () => {
    const { service, postRepository } = createPostsApprovalHarness({
      requirePostApproval: true,
      allowSelfApproval: false,
    });

    postRepository.getPostById.mockResolvedValue({
      id: 'post_err',
      organizationId: 'org_1',
      state: 'ERROR',
      approvalStatus: 'pending',
      publishDate: new Date(),
    });

    await expect(service.retryPost('org_1', 'post_err')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
