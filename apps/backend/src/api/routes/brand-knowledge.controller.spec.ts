import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BrandKnowledgeController, CreateKnowledgeDto, UpdateKnowledgeDto } from './brand-knowledge.controller';
import { REQUIRE_PERMISSION_KEY } from '../../services/auth/rbac/require-permission.decorator';

describe('BrandKnowledgeController validation and access', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  const payload = { commandId: randomUUID(), kind: 'fact', title: 'Tuition', content: '100 units', source: 'Price list', status: 'unverified' };

  it('accepts bounded sourced material and rejects unknown scope fields', async () => {
    await expect(pipe.transform(payload, { type: 'body', metatype: CreateKnowledgeDto })).resolves.toMatchObject(payload);
    await expect(pipe.transform({ ...payload, organizationId: 'foreign' }, { type: 'body', metatype: CreateKnowledgeDto })).rejects.toMatchObject({ status: 400 });
    await expect(pipe.transform({ ...payload, status: 'auto-approved' }, { type: 'body', metatype: CreateKnowledgeDto })).rejects.toMatchObject({ status: 400 });
    await expect(pipe.transform({ ...payload, content: 'x'.repeat(12001) }, { type: 'body', metatype: CreateKnowledgeDto })).rejects.toMatchObject({ status: 400 });
  });
  it('requires a positive revision for updates and gates all actions', async () => {
    const { commandId, ...material } = payload;
    await expect(pipe.transform({ ...material, revision: 0 }, { type: 'body', metatype: UpdateKnowledgeDto })).rejects.toMatchObject({ status: 400 });
    for (const method of ['list', 'context', 'history'] as const) {
      expect(Reflect.getMetadata(REQUIRE_PERMISSION_KEY, BrandKnowledgeController.prototype[method])).toEqual({ resource: 'brands', action: 'read' });
    }
    for (const method of ['create', 'update'] as const) {
      expect(Reflect.getMetadata(REQUIRE_PERMISSION_KEY, BrandKnowledgeController.prototype[method])).toEqual({ resource: 'brands', action: 'update' });
    }
  });
});
