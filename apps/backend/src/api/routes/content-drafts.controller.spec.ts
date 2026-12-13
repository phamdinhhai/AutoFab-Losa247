import { describe, expect, it, vi } from 'vitest';
import 'reflect-metadata';
import { REQUIRE_PERMISSION_KEY } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';
import type { ContentDraft, Organization, User } from '@prisma/client';
import { ContentDraftRepository } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft.repository';
import type { MarketingCoreAiService } from '@postmill-ai/nestjs-libraries/ai/marketing-core/marketing-core-ai.service';
import type { FileService } from '@postmill-ai/nestjs-libraries/database/prisma/file/file.service';
import type { GroupDistributionService } from '@postmill-ai/nestjs-libraries/database/prisma/group-distribution/group-distribution.service';
import { ContentDraftService } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft.service';
import { ContentDraftsController } from './content-drafts.controller';

describe('ContentDraftsController', () => {
  it('assigns explicit post permissions to content, review, handoff and original-file routes', () => {
    const permissions = {
      list: ['posts', 'read'],
      studioAiModels: ['ai-config', 'read'],
      studioAiCatalog: ['ai-config', 'read'],
      setStudioAiModels: ['ai-config', 'update'],
      listStudioAiExecutions: ['ai-config', 'read'],
      studioAiExecution: ['posts', 'read'],
      reconcileStudioAiExecution: ['posts', 'update'],
      reconcileOrgStudioAiExecution: ['ai-config', 'update'],
      generateStudioImage: ['media', 'create'],
      suggestDraftText: ['posts', 'update'],
      manualTargets: ['posts', 'read'],
      createManualTarget: ['posts', 'manage'],
      reviewQueue: ['posts', 'read'],
      myWork: ['posts', 'read'],
      read: ['posts', 'read'],
      create: ['posts', 'create'],
      save: ['posts', 'update'],
      versions: ['posts', 'read'],
      reviews: ['posts', 'read'],
      submitReview: ['posts', 'update'],
      submitComponentReview: ['posts', 'update'],
      decideReview: ['posts', 'manage'],
      reportManualReceipt: ['posts', 'manage'],
      readHandoff: ['posts', 'read'],
      draftAttachment: ['posts', 'read'],
      versionAttachment: ['posts', 'read'],
      reviewAttachment: ['posts', 'read'],
    } satisfies Record<keyof ContentDraftsController, [string, string]>;
    for (const [method, [resource, action]] of Object.entries(permissions)) {
      const handler = ContentDraftsController.prototype[method as keyof ContentDraftsController];
      expect(Reflect.getMetadata(REQUIRE_PERMISSION_KEY, handler)).toEqual({ resource, action });
    }
  });
  it('uses the authenticated scope and exposes only the editor fields', async () => {
    const saved: Pick<ContentDraft, 'id' | 'revision' | 'content' | 'brandId' | 'campaignId' | 'briefId' | 'attachments' | 'createRequestHash' | 'createCommandId' | 'organizationId'> = {
      id: 'draft-1', revision: 1, content: 'Text', brandId: null, campaignId: null, briefId: null, attachments: [],
      createRequestHash: 'private', createCommandId: 'private', organizationId: 'org-1',
    };
    const repository = {
      list: vi.fn().mockResolvedValue([{ ...saved, updatedAt: new Date(0) }]),
      create: vi.fn().mockResolvedValue(saved),
      save: vi.fn().mockResolvedValue({ ...saved, revision: 2 }),
      findById: vi.fn().mockResolvedValueOnce(saved).mockResolvedValueOnce(null),
    };
    const controller = new ContentDraftsController(new ContentDraftService(
      repository as unknown as ContentDraftRepository, {} as FileService, {} as GroupDistributionService,
    ), {} as MarketingCoreAiService);
    const org = { id: 'org-1' } as Organization;
    const user = { id: 'user-1' } as User;

    await expect(controller.list(org, 1)).resolves.toEqual({
      items: [{ id: 'draft-1', content: 'Text', updatedAt: new Date(0) }], hasMore: false,
    });
    expect(repository.list).toHaveBeenCalledWith('org-1', 50, 51, undefined);
    await expect(controller.list(org, 2, 'campaign-1')).resolves.toMatchObject({ hasMore: false });
    expect(repository.list).toHaveBeenLastCalledWith('org-1', 100, 51, 'campaign-1');
    await expect(controller.list(org, 0, '')).rejects.toMatchObject({ status: 400 });
    await expect(controller.list(org, -1)).rejects.toMatchObject({ response: { code: 'DRAFT_INVALID_PAGE' } });
    await expect(controller.create(org, user, { content: 'Text', commandId: 'request-1' }))
      .resolves.toEqual({
        id: 'draft-1', revision: 1, content: 'Text', brandId: null, campaignId: null, attachments: [],
        briefId: null, plannedItemId: null, componentReviewRequired: false, driveSnapshots: [], captionProvenance: null,
      });
    expect(repository.create).toHaveBeenCalledWith('org-1', 'user-1', 'request-1', { content: 'Text' });
    await controller.save(org, user, 'draft-1', { revision: 1, content: 'Text' });
    expect(repository.save).toHaveBeenCalledWith('org-1', 'draft-1', 1, { content: 'Text' }, 'user-1');
    await controller.save(org, user, 'draft-1', { revision: 1, content: 'Text', aiExecutionId: 'saved-execution' });
    expect(repository.save).toHaveBeenLastCalledWith('org-1', 'draft-1', 1, { content: 'Text', aiExecutionId: 'saved-execution' }, 'user-1');
    await expect(controller.read(org, 'draft-1')).resolves.toMatchObject({ id: 'draft-1' });
    await expect(controller.read({ id: 'org-2' } as Organization, 'draft-1'))
      .rejects.toMatchObject({ response: { code: 'DRAFT_NOT_FOUND' } });
    expect(repository.findById).toHaveBeenLastCalledWith('org-2', 'draft-1');
  });
});
