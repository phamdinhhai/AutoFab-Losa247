import { Injectable, NotFoundException } from '@nestjs/common';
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
