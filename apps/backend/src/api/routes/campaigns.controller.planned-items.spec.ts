import { describe, expect, it, vi } from 'vitest';
import { CampaignsController } from './campaigns.controller';

describe('CampaignsController planned-item slots contract', () => {
  const org = { id: 'org-1' } as any;
  const user = { id: 'user-1' } as any;
  const plan = { draftId: null, plannedItemId: 'item-1', target: 'FACEBOOK', title: 'Launch', revision: 1, slots: [] };

  function make() {
    const slots = {
      list: vi.fn().mockResolvedValue({ items: [plan], hasMore: false }),
      create: vi.fn().mockResolvedValue(plan),
      read: vi.fn().mockResolvedValue(plan),
      set: vi.fn().mockResolvedValue({ ...plan, revision: 2 }),
    };
    return { controller: new (CampaignsController as any)({}, {}, {}, {}, {}, {}, slots), slots };
  }

  it('scopes list and create to the authenticated campaign and actor', async () => {
    const { controller, slots } = make();
    const body = { commandId: 'command-1', title: 'Launch' };
    await expect(controller.createPlannedItem(org, user, 'campaign-1', body)).resolves.toEqual(plan);
    await expect(controller.listPlannedItems(org, 'campaign-1', 0)).resolves.toEqual({ items: [plan], hasMore: false });
    expect(slots.create).toHaveBeenCalledWith('org-1', 'campaign-1', 'user-1', body);
    expect(slots.list).toHaveBeenCalledWith('org-1', 'campaign-1', 0);
  });

  it('passes the planned item identity and expected revision to the service', async () => {
    const { controller, slots } = make();
    await expect(controller.listComponentSlots(org, 'campaign-1', 'item-1')).resolves.toEqual(plan);
    const body = { expectedRevision: 1, slots: [] };
    await expect(controller.setComponentSlots(org, 'campaign-1', 'item-1', body)).resolves.toEqual({ ...plan, revision: 2 });
    expect(slots.read).toHaveBeenCalledWith('org-1', 'campaign-1', 'item-1');
    expect(slots.set).toHaveBeenCalledWith('org-1', 'campaign-1', 'item-1', body);
  });
});
