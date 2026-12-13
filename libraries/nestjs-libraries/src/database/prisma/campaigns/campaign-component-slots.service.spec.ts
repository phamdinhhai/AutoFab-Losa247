import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { SetCampaignComponentSlotsDto } from '../../../dtos/campaigns/campaign-component-slots.dto';
import type { CampaignItemRepository } from './campaign-item.repository';
import { CampaignComponentSlotsService } from './campaign-component-slots.service';

const image = { id: 'fdb2b61c-5e5e-42ab-a7a3-1b1cc9536465', role: 'IMAGE', required: false, assignment: 'AI' } as const;
const secondId = '4aebf952-b21a-42be-b257-cde90dfca6e8';
const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
const validate = (body: unknown) => pipe.transform(body, { type: 'body', metatype: SetCampaignComponentSlotsDto });

function setup() {
  const repository = { createFacebookPlan: vi.fn(), replaceFacebookPlan: vi.fn() };
  return { repository, service: new CampaignComponentSlotsService(repository as unknown as CampaignItemRepository) };
}

describe('Facebook planning slots', () => {
  it('creates a plan item without allocating a draft', async () => {
    const { repository, service } = setup();
    repository.createFacebookPlan.mockResolvedValue({
      id: 'item', plannedDraftId: null, plannedTitle: 'Launch', planningRevision: 1, componentSlots: [],
    });
    await expect(service.create('workspace', 'campaign', 'actor', { title: ' Launch ', commandId: image.id })).resolves.toEqual({
      draftId: null, plannedItemId: 'item', title: 'Launch', revision: 1, target: 'FACEBOOK', slots: [],
    });
    expect(repository.createFacebookPlan).toHaveBeenCalledWith('workspace', 'campaign', 'actor', image.id, 'Launch');
  });

  it('passes the expected revision and accepts distinct members of the same media role', async () => {
    const { repository, service } = setup();
    repository.replaceFacebookPlan.mockResolvedValue({
      id: 'item', plannedDraftId: null, plannedTitle: 'Launch', planningRevision: 3, componentSlots: [],
    });
    const body = await validate({
      expectedRevision: 2,
      slots: [
        { ...image, dueAt: '2026-12-13T01:00:00+01:00' },
        { ...image, id: secondId, assignment: 'HUMAN', assigneeUserId: 'creator' },
      ],
    });
    await service.set('workspace', 'campaign', 'item', body);
    expect(repository.replaceFacebookPlan).toHaveBeenCalledWith('workspace', 'campaign', 'item', 2, [
      { ...image, position: 0, dueAt: new Date('2026-12-13T00:00:00Z'), assigneeUserId: null },
      { ...image, id: secondId, position: 1, dueAt: null, assignment: 'HUMAN', assigneeUserId: 'creator' },
    ]);
  });

  it.each([
    { slots: [image] }, { expectedRevision: 0, slots: [] }, { expectedRevision: 1, slots: [null] },
    { expectedRevision: 1, slots: [image, { ...image, id: image.id.toUpperCase() }] }, { expectedRevision: 1, slots: [{ ...image, quantity: 2 }] },
    { expectedRevision: 1, slots: [{ ...image, dueAt: '2026-02-31T12:00:00Z' }] },
    { expectedRevision: 1, slots: [{ ...image, dueAt: '2026-12-13T00:00:00' }] },
  ])('rejects malformed or missing versions and slot material: %j', async (body) => {
    await expect(validate(body)).rejects.toMatchObject({ status: 400 });
  });

  it.each([
    [{ ...image, role: 'USER_VIDEO' }],
    [{ ...image, assigneeUserId: 'human' }],
    [{ ...image, role: 'USER_VIDEO', assigneeUserId: 'human' }],
    [{ ...image, role: 'TEXT' }, { ...image, id: secondId, role: 'TEXT' }],
  ])('rejects unsupported slot combinations: %j', async (...slots) => {
    const { repository, service } = setup();
    const body = await validate({ expectedRevision: 1, slots });
    await expect(service.set('workspace', 'campaign', 'item', body)).rejects.toMatchObject({ status: 400 });
    expect(repository.replaceFacebookPlan).not.toHaveBeenCalled();
  });

  it('assigns an AI caption to a workspace operator through the revisioned plan write', async () => {
    const { repository, service } = setup();
    const caption = { ...image, id: secondId, role: 'TEXT', required: true, assigneeUserId: 'ai-operator' } as const;
    repository.replaceFacebookPlan.mockResolvedValue({
      id: 'item', plannedDraftId: null, plannedTitle: 'Launch', planningRevision: 2,
      componentSlots: [caption],
    });
    const body = await validate({ expectedRevision: 1, slots: [caption] });
    await expect(service.set('workspace', 'campaign', 'item', body)).resolves.toMatchObject({
      slots: [caption],
    });
    expect(repository.replaceFacebookPlan).toHaveBeenCalledWith('workspace', 'campaign', 'item', 1, [
      { ...caption, position: 0, dueAt: null },
    ]);
  });
});
