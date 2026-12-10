import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { PostsService } from './posts.service';
import { approvalMaterialHash } from './approval-material';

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
    createOrUpdatePost: vi.fn().mockResolvedValue({ posts: [{ id: 'post_1', state: 'DRAFT' }] }),
  };
  const campaignsRepository = { findById: vi.fn() };
  const auditService = { create: vi.fn().mockResolvedValue(undefined) };
  const organizationService = {
    getApprovalPolicy: vi.fn().mockResolvedValue(policy),
  };

  const service = new PostsService(
    postRepository as any,
    {} as any,
    { getSocialIntegration: vi.fn().mockResolvedValue({}) } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    { enqueueIndexJob: vi.fn() } as any,
    {} as any,
    campaignsRepository as any,
    auditService as any,
    {} as any,
    organizationService as any,
  );

  vi.spyOn(service, 'mapTypeToPost').mockImplementation(async (raw: any) => raw);
  vi.spyOn(service, 'startWorkflow').mockResolvedValue(undefined as any);
  vi.spyOn(service, 'validatePosts').mockResolvedValue([]);

  return { service, postRepository, auditService, organizationService };
}

describe('PostsService mandatory approval enforcement', () => {
  function reviewedPost() {
    const material = {
      id: 'post_1', organizationId: 'org_1', integrationId: 'int_1', content: 'Reviewed text',
      settings: '{}', image: '[]', delay: 0, state: 'DRAFT', approvalStatus: 'approved',
    };
    return { ...material, approvalMaterialHash: approvalMaterialHash(material) };
  }

  it.each(['now', 'schedule'] as const)('does not reuse approved IDs to %s changed text/media/settings/channel', async (type) => {
    for (const change of [
      { value: [{ id: 'post_1', content: 'Changed text', image: [] }] },
      { value: [{ id: 'post_1', content: 'Reviewed text', image: [{ path: 'new-image' }] }] },
      { settings: { firstComment: 'Unreviewed comment' } },
      { integration: { id: 'other_channel' } },
    ]) {
      const { service, postRepository } = createPostsApprovalHarness({ requirePostApproval: true, allowSelfApproval: false });
      postRepository.getPostById.mockResolvedValue(reviewedPost());
      await expect(service.createPost('org_1', {
        type, date: '2099-01-01T00:00:00Z', tags: [], shortLink: false,
        posts: [{ integration: { id: 'int_1' }, settings: {}, value: [{ id: 'post_1', content: 'Reviewed text', image: [] }], ...change }],
      } as any, 'WEB')).rejects.toBeInstanceOf(ForbiddenException);
      expect(postRepository.createOrUpdatePost).not.toHaveBeenCalled();
    }
  });

  it('invalidates settings-only material updates and passes a pending-draft write to the repository', async () => {
    const { service, postRepository } = createPostsApprovalHarness({ requirePostApproval: true, allowSelfApproval: false });
    postRepository.getPostById.mockResolvedValue(reviewedPost());
    await service.createPost('org_1', {
      type: 'update', date: '2099-01-01T00:00:00Z', tags: [], shortLink: false,
      posts: [{ integration: { id: 'int_1' }, settings: { audience: 'changed' }, value: [{ id: 'post_1', content: 'Reviewed text', image: [] }] }],
    } as any, 'WEB');
    expect(postRepository.createOrUpdatePost.mock.calls[0][12]).toBe(true);
  });

  it('refuses editing a claimed post while external dispatch may be in flight', async () => {
    const { service, postRepository } = createPostsApprovalHarness({ requirePostApproval: true, allowSelfApproval: false });
    postRepository.getPostById.mockResolvedValue({ ...reviewedPost(), state: 'PUBLISHING' });
    await expect(service.createPost('org_1', {
      type: 'update', date: '2099-01-01T00:00:00Z', tags: [], shortLink: false,
      posts: [{ integration: { id: 'int_1' }, settings: {}, value: [{ id: 'post_1', content: 'Changed', image: [] }] }],
    } as any, 'WEB')).rejects.toThrow('being published');
    expect(postRepository.createOrUpdatePost).not.toHaveBeenCalled();
  });

  it('does not approve a material revision that changed during the review write', async () => {
    const { service, postRepository } = createPostsApprovalHarness({ requirePostApproval: true, allowSelfApproval: false });
    postRepository.getPostById.mockResolvedValue({ ...reviewedPost(), approvalStatus: 'pending', createdById: 'creator' });
    postRepository.updateApprovalStatus.mockResolvedValue({ count: 0 });
    await expect(service.approveDraft('org_1', 'post_1', 'reviewer')).rejects.toThrow('changed during review');
  });

  it('rejects approval of delayed threads and legacy flags without a reviewed snapshot', async () => {
    const { service, postRepository } = createPostsApprovalHarness({ requirePostApproval: true, allowSelfApproval: false });
    postRepository.getPostById.mockResolvedValue({ ...reviewedPost(), childrenPost: [{ id: 'child' }] });
    await expect(service.approveDraft('org_1', 'post_1', 'reviewer')).rejects.toThrow('disabled');
    postRepository.getPostById.mockResolvedValue({ ...reviewedPost(), approvalMaterialHash: null });
    await expect(service.changePostStatus('org_1', 'post_1', 'schedule')).rejects.toThrow('current material');
  });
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

    const approvedPost = { id: 'post_1', state: 'DRAFT', createdById: 'user_author', approvalStatus: 'approved', integration: { providerIdentifier: 'facebook' } };
    postRepository.getPostById.mockResolvedValue({ ...approvedPost, approvalMaterialHash: approvalMaterialHash(approvedPost) });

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

  it('preserves approval on a pure scheduling date change when material hash matches (§8)', async () => {
    const { service, postRepository } = createPostsApprovalHarness({
      requirePostApproval: true,
      allowSelfApproval: false,
    });
    const approved = {
      ...reviewedPost(),
      integration: { providerIdentifier: 'facebook', providerVersion: 'v1' },
    };
    approved.approvalMaterialHash = approvalMaterialHash(approved);
    postRepository.getPostById.mockResolvedValue(approved);

    await service.changeDate('org_1', 'post_1', '2099-02-01T10:00:00Z', 'schedule');

    expect(postRepository.changeDate).toHaveBeenCalledWith(
      'org_1',
      'post_1',
      '2099-02-01T10:00:00Z',
      true,
      'schedule',
      approved.approvalMaterialHash,
    );
  });

  it('blocks legacy approved rows with null approvalMaterialHash across promote, reschedule, retry, and createPost (§8)', async () => {
    const { service, postRepository } = createPostsApprovalHarness({
      requirePostApproval: true,
      allowSelfApproval: false,
    });
    const legacyApproved = {
      ...reviewedPost(),
      approvalStatus: 'approved',
      approvalMaterialHash: null,
      integration: { providerIdentifier: 'facebook' },
      publishDate: new Date('2099-01-01T00:00:00Z'),
    };

    postRepository.getPostById.mockResolvedValue(legacyApproved);
    await expect(
      service.promoteApprovedDraft('org_1', 'post_1', 'user_manager'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.changeDate('org_1', 'post_1', '2099-02-01T10:00:00Z', 'schedule'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.createPost(
        'org_1',
        {
          type: 'schedule',
          date: '2099-02-01T10:00:00Z',
          tags: [],
          shortLink: false,
          posts: [
            {
              integration: { id: 'int_1' },
              settings: {},
              value: [{ id: 'post_1', content: 'Reviewed text', image: [] }],
            },
          ],
        } as any,
        'WEB',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    postRepository.getPostById.mockResolvedValue({ ...legacyApproved, state: 'ERROR' });
    await expect(service.retryPost('org_1', 'post_1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('invalidates approval when recurring interval changes on an approved post (§8)', async () => {
    const { service, postRepository } = createPostsApprovalHarness({
      requirePostApproval: true,
      allowSelfApproval: false,
    });
    postRepository.getPostById.mockResolvedValue(reviewedPost());

    await service.createPost(
      'org_1',
      {
        type: 'update',
        date: '2099-01-01T00:00:00Z',
        inter: 7,
        tags: [],
        shortLink: false,
        posts: [
          {
            integration: { id: 'int_1' },
            settings: {},
            value: [{ id: 'post_1', content: 'Reviewed text', image: [] }],
          },
        ],
      } as any,
      'WEB',
    );

    expect(postRepository.createOrUpdatePost.mock.calls[0][12]).toBe(true);
  });

  it('redacts raw draft content from approval and rejection AuditLog details (GR-G24)', async () => {
    const { service, postRepository, auditService } = createPostsApprovalHarness({
      requirePostApproval: true,
      allowSelfApproval: false,
    });
    const secretBody = 'Confidential customer phone 0901234567 and pricing leak';
    postRepository.getPostById.mockResolvedValue({
      id: 'post_secret',
      organizationId: 'org_1',
      integrationId: 'int_1',
      content: secretBody,
      settings: '{}',
      image: '[]',
      delay: 0,
      state: 'DRAFT',
      approvalStatus: 'pending',
      createdById: 'author_1',
    });

    await service.approveDraft('org_1', 'post_secret', 'reviewer_2');
    const approveAudit = auditService.create.mock.calls[0][0];
    expect(approveAudit.action).toBe('post.draft.approve');
    expect(approveAudit.details).not.toContain('0901234567');
    expect(approveAudit.details).not.toContain('Confidential');
    expect(JSON.parse(approveAudit.details)).toEqual(
      expect.objectContaining({
        postId: 'post_secret',
        contentLength: secretBody.length,
        approvalMaterialHash: expect.any(String),
      }),
    );

    await service.rejectDraft('org_1', 'post_secret', 'reviewer_2', 'Remove customer phone number');
    const rejectAudit = auditService.create.mock.calls[1][0];
    expect(rejectAudit.action).toBe('post.draft.reject');
    expect(rejectAudit.details).not.toContain('0901234567');
    expect(rejectAudit.details).not.toContain('Remove customer phone');
    expect(JSON.parse(rejectAudit.details)).toEqual(
      expect.objectContaining({
        postId: 'post_secret',
        hasReason: true,
        contentLength: secretBody.length,
      }),
    );
  });
});
