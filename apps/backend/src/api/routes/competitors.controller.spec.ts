import { describe, expect, it } from 'vitest';
import { authenticatedController } from '../api.module';
import { CompetitorsController } from './competitors.controller';
import { GroupDistributionController } from './group-distribution.controller';

describe('CompetitorsController & GroupDistributionController registration', () => {
  it('registers both controllers in authenticatedController for AuthMiddleware + CsrfMiddleware', () => {
    expect(authenticatedController).toContain(CompetitorsController);
    expect(authenticatedController).toContain(GroupDistributionController);
  });
});
