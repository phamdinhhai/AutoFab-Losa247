import { BrandKnowledgeService } from './brand-knowledge.service';

describe('BrandKnowledgeService', () => {
  const input = { kind: 'fact', title: '  Tuition  ', content: '  Verified pricing  ', source: 'Signed sheet', status: 'unverified' };
  function fixture() {
    const repository = { create: vi.fn().mockResolvedValue({ id: 'entry' }), list: vi.fn(), update: vi.fn(), history: vi.fn(), context: vi.fn() };
    const brands = { getBrandStrict: vi.fn().mockResolvedValue({ id: 'brand' }), getBrandOwnedStrict: vi.fn().mockResolvedValue({ id: 'brand' }) };
    return { service: new BrandKnowledgeService(repository as any, brands as any), repository, brands };
  }
  it('saves without an AI service and hashes normalized idempotent material', async () => {
    const { service, repository } = fixture();
    await service.create('org', 'brand', 'actor', 'command', input);
    expect(repository.create).toHaveBeenCalledWith('org', 'brand', 'actor', 'command', expect.stringMatching(/^[a-f0-9]{64}$/), expect.objectContaining({ title: 'Tuition', content: 'Verified pricing', validFrom: null, expiresAt: null }));
  });
  it('rejects invalid validity periods and empty sources before writing', async () => {
    const { service, repository } = fixture();
    for (const change of [{ source: ' ' }, { validFrom: 'invalid' }, { validFrom: '2026-12-12', expiresAt: '2026-12-11' }, { status: 'silently-approved' }]) {
      await expect(service.create('org', 'brand', 'actor', 'command', { ...input, ...change })).rejects.toMatchObject({ response: { code: 'KNOWLEDGE_INVALID_MATERIAL' } });
    }
    expect(repository.create).not.toHaveBeenCalled();
  });
  it('stops foreign brand reads and writes before touching the knowledge store', async () => {
    const { service, repository, brands } = fixture();
    brands.getBrandStrict.mockRejectedValue(new Error('foreign'));
    brands.getBrandOwnedStrict.mockRejectedValue(new Error('foreign'));
    await expect(service.create('org', 'foreign', 'actor', 'command', input)).rejects.toThrow('foreign');
    await expect(service.list('org', 'foreign')).rejects.toThrow('foreign');
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.list).not.toHaveBeenCalled();
  });
});
