import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { CompetitorsService } from '../competitors/competitors.service';
import { ContentDraftService } from '../content-drafts/content-draft.service';
import { DRAFT_COMMAND_ID } from '../content-drafts/content-draft-material';
import { ContentBriefRepository } from './content-brief.repository';

export interface BriefInput {
  commandId: string;
  title: string;
  objective: string;
  instructions: string;
  brandId?: string | null;
  campaignId?: string | null;
  itemIds: string[];
}

export interface BriefEvidence {
  itemId: string;
  sourceId: string | null;
  canonicalUrl: string | null;
  title: string | null;
  content: string;
  contentHash: string;
  observedAt: string;
}

@Injectable()
export class ContentBriefService {
  constructor(
    private readonly repository: ContentBriefRepository,
    private readonly research: CompetitorsService,
    private readonly drafts: ContentDraftService,
  ) {}

  async list(organizationId: string, page: number) {
    if (!Number.isSafeInteger(page) || page < 0 || page > 100000) throw new BadRequestException({ code: 'BRIEF_INVALID_PAGE' });
    const rows = await this.repository.list(organizationId, page * 50);
    return { items: rows.slice(0, 50), hasMore: rows.length > 50 };
  }

  async read(organizationId: string, id: string) {
    const brief = await this.repository.find(organizationId, id);
    if (!brief) throw new NotFoundException({ code: 'BRIEF_NOT_FOUND' });
    const { commandHash, commandId, ...publicBrief } = brief;
    return publicBrief;
  }

  async create(organizationId: string, actorId: string, input: BriefInput) {
    if (!DRAFT_COMMAND_ID.test(input.commandId) || !input.title?.trim() || input.title.length > 200 ||
        !input.objective?.trim() || input.objective.length > 4096 || typeof input.instructions !== 'string' ||
        input.instructions.length > 8192 || !Array.isArray(input.itemIds) || input.itemIds.length > 20 ||
        input.itemIds.some((id) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) ||
        new Set(input.itemIds).size !== input.itemIds.length) {
      throw new BadRequestException({ code: 'BRIEF_INVALID_INPUT' });
    }
    const hash = createHash('sha256').update(JSON.stringify([
      actorId, input.title, input.objective, input.instructions, input.brandId ?? null,
      input.campaignId ?? null, input.itemIds,
    ])).digest('hex');
    const replay = await this.repository.replay(organizationId, input.commandId);
    if (replay) {
      if (replay.commandHash !== hash || replay.createdById !== actorId) throw new ConflictException({ code: 'BRIEF_COMMAND_REUSED' });
      return this.read(organizationId, replay.id);
    }
    const evidence: BriefEvidence[] = await Promise.all(input.itemIds.map(async (id) => {
      const item = await this.research.getItemById(organizationId, id);
      if (Buffer.byteLength(item.content, 'utf8') > 65536) throw new BadRequestException({ code: 'BRIEF_EVIDENCE_TOO_LARGE' });
      return {
        itemId: item.id, sourceId: item.sourceId, canonicalUrl: item.canonicalUrl,
        title: item.title, content: item.content, contentHash: item.contentHash,
        observedAt: item.updatedAt.toISOString(),
      };
    }));
    const created = await this.repository.create(organizationId, actorId, hash, input, evidence);
    return this.read(organizationId, created.id);
  }

  async createDraft(organizationId: string, actorId: string, id: string, commandId: string, plannedItemId?: string) {
    const brief = await this.read(organizationId, id);
    if (plannedItemId && !brief.campaignId) throw new BadRequestException({ code: 'BRIEF_PLAN_REQUIRES_CAMPAIGN' });
    // Evidence remains context. Starting a draft never copies competitor prose into publishable content.
    return this.drafts.create(organizationId, actorId, commandId, {
      content: '', brandId: brief.brandId, campaignId: brief.campaignId, briefId: brief.id,
      ...(plannedItemId && { plannedItemId }),
    });
  }
}
