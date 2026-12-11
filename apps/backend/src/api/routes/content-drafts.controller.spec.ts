import { describe, expect, it, vi } from 'vitest';
import type { Organization, User } from '@prisma/client';
import { ContentDraftRepository } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft.repository';
import { ContentDraftService } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft.service';
import { ContentDraftsController } from './content-drafts.controller';

describe('ContentDraftsController', () => {
  it('uses the authenticated scope and exposes only the editor fields', async () => {
    const saved = {
      id: 'draft-1', revision: 1, content: 'Text', brandId: null, campaignId: null,
      createRequestHash: 'private', createCommandId: 'private', organizationId: 'org-1',
    };
    const repository = {
      list: vi.fn().mockResolvedValue([{ ...saved, updatedAt: new Date(0) }]),
      create: vi.fn().mockResolvedValue(saved),
      save: vi.fn().mockResolvedValue({ ...saved, revision: 2 }),
      findById: vi.fn().mockResolvedValueOnce(saved).mockResolvedValueOnce(null),
    };
    const controller = new ContentDraftsController(new ContentDraftService(repository as unknown as ContentDraftRepository));
    const org = { id: 'org-1' } as Organization;
    const user = { id: 'user-1' } as User;

    await expect(controller.list(org, 1)).resolves.toEqual({
      items: [{ id: 'draft-1', content: 'Text', updatedAt: new Date(0) }], hasMore: false,
    });
    expect(repository.list).toHaveBeenCalledWith('org-1', 50, 51);
    await expect(controller.list(org, -1)).rejects.toMatchObject({ response: { code: 'DRAFT_INVALID_PAGE' } });
    await expect(controller.create(org, user, { content: 'Text', commandId: 'request-1' }))
      .resolves.toEqual({ id: 'draft-1', revision: 1, content: 'Text', brandId: null, campaignId: null });
    expect(repository.create).toHaveBeenCalledWith('org-1', 'user-1', 'request-1', { content: 'Text' });
    await controller.save(org, 'draft-1', { revision: 1, content: 'Text' });
    expect(repository.save).toHaveBeenCalledWith('org-1', 'draft-1', 1, { content: 'Text' });
    await expect(controller.read(org, 'draft-1')).resolves.toMatchObject({ id: 'draft-1' });
    await expect(controller.read({ id: 'org-2' } as Organization, 'draft-1'))
      .rejects.toMatchObject({ response: { code: 'DRAFT_NOT_FOUND' } });
    expect(repository.findById).toHaveBeenLastCalledWith('org-2', 'draft-1');
  });
});
