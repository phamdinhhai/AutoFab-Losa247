import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ContentDraftRepository } from './content-draft.repository';

interface DraftText {
  content: string;
  brandId?: string | null;
  campaignId?: string | null;
}

function draftResponse(draft: DraftText & { id: string; revision: number }) {
  const { id, revision, content, brandId, campaignId } = draft;
  return { id, revision, content, brandId, campaignId };
}

@Injectable()
export class ContentDraftService {
  constructor(private readonly repository: ContentDraftRepository) {}

  async list(organizationId: string, page: number) {
    if (!Number.isInteger(page) || page < 0 || page > 100) {
      throw new BadRequestException({ code: 'DRAFT_INVALID_PAGE' });
    }
    const pageSize = 50;
    const rows = await this.repository.list(organizationId, page * pageSize, pageSize + 1);
    return {
      items: rows.slice(0, pageSize).map(({ id, content, updatedAt }) => ({
        id,
        content: content.slice(0, 1024),
        updatedAt,
      })),
      hasMore: rows.length > pageSize,
    };
  }

  async read(organizationId: string, id: string) {
    const draft = await this.repository.findById(organizationId, id);
    if (!draft) throw new NotFoundException({ code: 'DRAFT_NOT_FOUND' });
    return draftResponse(draft);
  }

  async create(organizationId: string, actorId: string, commandId: string, input: DraftText) {
    return draftResponse(await this.repository.create(organizationId, actorId, commandId, input));
  }

  async save(organizationId: string, id: string, revision: number, input: DraftText) {
    return draftResponse(await this.repository.save(organizationId, id, revision, input));
  }
}
