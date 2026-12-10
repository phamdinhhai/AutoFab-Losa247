import { describe, expect, it } from 'vitest';
import { approvalMaterialHash, hasCurrentApproval, isApprovalModeSupported } from './approval-material';

describe('approval material binding', () => {
  const material = { organizationId: 'org', integrationId: 'page', content: 'Reviewed', image: '[]', settings: '{"a":1,"b":2}' };
  it('canonicalizes JSON property order without treating array order as equivalent', () => {
    expect(approvalMaterialHash(material)).toBe(approvalMaterialHash({ ...material, settings: { b: 2, a: 1 } }));
    expect(approvalMaterialHash({ ...material, image: ['a', 'b'] })).not.toBe(approvalMaterialHash({ ...material, image: ['b', 'a'] }));
  });
  it.each([
    { content: 'Edited' }, { integrationId: 'another-page' }, { organizationId: 'foreign' },
    { settings: '{"a":2}' }, { image: '[{"path":"changed"}]' }, { delay: 60 },
    { campaignId: 'campaign' }, { brandId: 'brand' }, { parentPostId: 'parent' }, { intervalInDays: 7 },
    { integration: { internalId: 'new-remote-account', providerIdentifier: 'facebook', providerVersion: 'v1' } },
  ])('invalidates approval when material or channel context changes: %j', (change) => {
    const approved = { ...material, approvalStatus: 'approved', approvalMaterialHash: approvalMaterialHash(material) };
    expect(hasCurrentApproval(approved)).toBe(true);
    expect(hasCurrentApproval({ ...approved, ...change })).toBe(false);
  });
  it('requires reapproval of legacy approved rows without a material snapshot', () => {
    expect(hasCurrentApproval({ ...material, approvalStatus: 'approved' })).toBe(false);
  });
  it.each([{ parentPostId: 'parent' }, { childrenPost: [{ id: 'reply' }] }, { intervalInDays: 7 }, { settings: '{"firstComment":"afterward"}' }, { content: 'See (post:dynamic)' }])(
    'explicitly gates unaccepted approval publishing mode: %j', (mode) => {
      expect(isApprovalModeSupported({ ...material, ...mode })).toBe(false);
    },
  );
});
