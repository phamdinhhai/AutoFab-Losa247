import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { BrandKnowledgeRepository, KnowledgeMaterial } from '../database/prisma/brands/brand-knowledge.repository';
import { BrandsService } from './brands.service';

export interface KnowledgeInput {
  kind: string;
  title: string;
  content: string;
  source: string;
  status: string;
  validFrom?: string | null;
  expiresAt?: string | null;
}

function material(input: KnowledgeInput): KnowledgeMaterial {
  const result = {
    kind: input.kind, title: input.title.trim(), content: input.content.trim(), source: input.source.trim(), status: input.status,
    validFrom: input.validFrom ? new Date(input.validFrom) : null,
    expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
  };
  if (!['fact', 'faq', 'policy', 'offer', 'persona', 'case_study'].includes(result.kind) ||
      !['unverified', 'verified', 'disabled'].includes(result.status) ||
      !result.title || !result.content || !result.source || result.content.length > 12000 ||
      (result.validFrom && !Number.isFinite(result.validFrom.getTime())) ||
      (result.expiresAt && !Number.isFinite(result.expiresAt.getTime())) ||
      (result.validFrom && result.expiresAt && result.validFrom >= result.expiresAt)) {
    throw new BadRequestException({ code: 'KNOWLEDGE_INVALID_MATERIAL' });
  }
  return result;
}

@Injectable()
export class BrandKnowledgeService {
  constructor(private readonly repository: BrandKnowledgeRepository, private readonly brands: BrandsService) {}

  async list(organizationId: string, brandId: string, query = '', offset = 0) {
    await this.brands.getBrandOwnedStrict(organizationId, brandId);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000 || query.length > 200) {
      throw new BadRequestException({ code: 'KNOWLEDGE_INVALID_QUERY' });
    }
    return this.repository.list(organizationId, brandId, query.trim(), offset);
  }

  async create(organizationId: string, brandId: string, actorId: string, commandId: string, input: KnowledgeInput) {
    await this.brands.getBrandStrict(organizationId, brandId);
    const values = material(input);
    const requestHash = createHash('sha256').update(JSON.stringify([brandId, values])).digest('hex');
    return this.repository.create(organizationId, brandId, actorId, commandId, requestHash, values);
  }

  async update(organizationId: string, brandId: string, actorId: string, id: string, revision: number, input: KnowledgeInput) {
    await this.brands.getBrandStrict(organizationId, brandId);
    return this.repository.update(organizationId, brandId, actorId, id, revision, material(input));
  }

  async history(organizationId: string, brandId: string, id: string) {
    await this.brands.getBrandOwnedStrict(organizationId, brandId);
    return this.repository.history(organizationId, brandId, id);
  }

  async getContext(organizationId: string, brandId: string) {
    await this.brands.getBrandStrict(organizationId, brandId);
    return this.repository.context(organizationId, brandId, new Date());
  }
}
