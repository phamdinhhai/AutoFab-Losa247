import { BadRequestException, Injectable } from '@nestjs/common';
import {
  CampaignComponentPlanDto, CampaignPlannedItemsPageDto,
  CreateCampaignPlannedItemDto, SetCampaignComponentSlotsDto,
} from '../../../dtos/campaigns/campaign-component-slots.dto';
import { CampaignItemRepository } from './campaign-item.repository';

const PAGE_SIZE = 25;

function planDetails(item: {
  id: string;
  plannedDraftId: string | null;
  plannedTitle: string | null;
  planningRevision: number;
  componentSlots: CampaignComponentPlanDto['slots'];
}): CampaignComponentPlanDto {
  return {
    plannedItemId: item.id, draftId: item.plannedDraftId, title: item.plannedTitle ?? '',
    revision: item.planningRevision, slots: item.componentSlots, target: 'FACEBOOK',
  };
}

@Injectable()
export class CampaignComponentSlotsService {
  constructor(private readonly items: CampaignItemRepository) {}

  async list(organizationId: string, campaignId: string, page: number): Promise<CampaignPlannedItemsPageDto> {
    if (!Number.isSafeInteger(page) || page < 0 || page > 1000) throw new BadRequestException({ code: 'PLAN_INVALID_PAGE' });
    const rows = await this.items.listFacebookPlans(organizationId, campaignId, page * PAGE_SIZE, PAGE_SIZE + 1);
    return { items: rows.slice(0, PAGE_SIZE).map(planDetails), hasMore: rows.length > PAGE_SIZE };
  }

  async create(organizationId: string, campaignId: string, actorId: string, input: CreateCampaignPlannedItemDto): Promise<CampaignComponentPlanDto> {
    const title = input.title.trim();
    if (!title) throw new BadRequestException({ code: 'PLAN_TITLE_REQUIRED' });
    const item = await this.items.createFacebookPlan(organizationId, campaignId, actorId, input.commandId, title);
    return planDetails(item);
  }

  async read(organizationId: string, campaignId: string, itemId: string): Promise<CampaignComponentPlanDto> {
    const item = await this.items.findFacebookPlan(organizationId, campaignId, itemId);
    return planDetails(item);
  }

  async set(organizationId: string, campaignId: string, itemId: string, input: SetCampaignComponentSlotsDto): Promise<CampaignComponentPlanDto> {
    const textSlots = input.slots.filter(({ role }) => role === 'TEXT').length;
    if (textSlots > 1 || input.slots.length - textSlots > 10) throw new BadRequestException({ code: 'PLAN_SLOT_LIMIT' });
    const data = input.slots.map(({ id, role, required, assignment, assigneeUserId, dueAt }, position) => {
      if (assignment === 'AI' && (role === 'USER_VIDEO' || (role === 'IMAGE' && assigneeUserId))) {
        throw new BadRequestException({ code: 'PLAN_INVALID_AI_ASSIGNMENT' });
      }
      return {
        id, role, required, assignment, position, assigneeUserId: assigneeUserId ?? null,
        dueAt: dueAt ? new Date(dueAt) : null,
      };
    });
    const item = await this.items.replaceFacebookPlan(organizationId, campaignId, itemId, input.expectedRevision, data);
    return planDetails(item);
  }
}
