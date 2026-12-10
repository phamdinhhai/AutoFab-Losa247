import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CompetitorsController } from './competitors.controller';
import { GroupDistributionController } from './group-distribution.controller';
import { REQUIRE_PERMISSION_KEY } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';

describe('CompetitorsController & GroupDistributionController registration', () => {
  it('requires source-management permission before external verification', () => {
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        CompetitorsController.prototype.verifySource,
      ),
    ).toEqual({ resource: 'posts', action: 'manage' });
  });

  it('registers both controllers in authenticatedController for AuthMiddleware + CsrfMiddleware', () => {
    const apiModuleSource = readFileSync(
      resolve(__dirname, '../api.module.ts'),
      'utf8',
    );
    const block = apiModuleSource.match(
      /authenticatedController = \[([\s\S]*?)\];/,
    );
    expect(block, 'authenticatedController array not found').toBeTruthy();
    expect(block![1]).toContain('CompetitorsController');
    expect(block![1]).toContain('GroupDistributionController');
    expect(CompetitorsController.name).toBe('CompetitorsController');
    expect(GroupDistributionController.name).toBe('GroupDistributionController');
  });
});
