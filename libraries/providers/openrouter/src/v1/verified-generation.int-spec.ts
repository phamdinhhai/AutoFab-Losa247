
// Recorded-shape fixtures based on OpenRouter's public model endpoint metadata
// and API reference. Production credentials, inference and billing are not used.
import { describe, expect, it, vi } from 'vitest';
import type { SafeFetchPort, VerifiedImageRequest, VerifiedTextRequest } from '@postmill-ai/provider-kernel';
import { OpenRouterAdapter } from './ai.adapter';
import { OpenRouterMediaAdapter } from './media.adapter';

const credentials = { apiKey: 'fixture-key-only' };

const text: VerifiedTextRequest = {
  model: 'z-ai/glm-5.3-flash',
  system: 'Write a course notice from supplied facts.',
  input: 'Free trial class starts Monday.',
  maxOutputTokens: 128,
};

const image: VerifiedImageRequest = {
  model: 'bytedance-seed/seedream-5-5',
  prompt: 'Study desks in an empty bright classroom',
  aspectRatio: '4:5',
  resolution: '1K',
  format: 'png',
};

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSx0AAAAASUVORK5CYII=', 'base64');

function textCatalog(outputs: string[] = ['text']) {
  return {
    data: {
      id: text.model,
      architecture: { input_modalities: ['text', 'image', 'video'], output_modalities: outputs },
      endpoints: [
        { tag: 'relace/fp4', context_length: 131072, supported_parameters: ['max_tokens'],
          pricing: { prompt: '0.0000000356', completion: '0.0000000784', input_cache_read: '0.00000003' } },
        { tag: 'more-expensive', context_length: 131072, supported_parameters: ['max_tokens'],
          pricing: { prompt: '0.000001', completion: '0.000002' } },
      ],
    },
  };
}

function imageCatalog() {
  return {
    id: image.model,
    endpoints: [{
      provider_tag: 'seed',
      input_modalities: [{ type: 'text' }, { type: 'image' }],
      output_modalities: [{ type: 'image' }],
      supported_parameters: {
        resolution: { values: ['1K', '1.5K', '2K'] },
        aspect_ratio: { values: ['1:1', '4:5', '16:9'] },
        output_format: { values: ['png', 'jpeg'] },
        input_references: { min: 0, max: 10 },
        n: { min: 1, max: 1 },
      },
      pricing: [
        { billable: 'output_image', unit: 'image', cost_usd: 0.02 },
        { billable: 'output_image', unit: 'image', cost_usd: 0.035 },
        { billable: 'input_image', unit: 'image', cost_usd: 0.008 },
      ],
    }],
  };
}

describe('OpenRouter verified Text and Image', () => {
  it('looks up an exact generation receipt with a read-only request and rejects a different id', async () => {
    const fetch = vi.fn<SafeFetchPort>()
      .mockResolvedValueOnce(Response.json({ data: {
        id: 'gen-observed', model: text.model, total_cost: 0.004, tokens_prompt: 20, tokens_completion: 4,
      } }))
      .mockResolvedValueOnce(Response.json({ data: { id: 'gen-other', total_cost: 0 } }));
    const adapter = new OpenRouterAdapter();
    adapter.setSafeFetch(fetch);
    await expect(adapter.readGenerationReceipt('gen-observed', credentials)).resolves.toEqual({
      requestId: 'gen-observed', model: text.model, costUsd: 0.004, inputTokens: 20, outputTokens: 4,
    });
    await expect(adapter.readGenerationReceipt('gen-observed', credentials))
      .rejects.toMatchObject({ code: 'AI_PROVIDER_RECEIPT_CONFLICT' });
    expect(fetch.mock.calls.every(([url, init]) => url === 'https://openrouter.ai/api/v1/generation?id=gen-observed' && init?.method === 'GET')).toBe(true);
  });
  it('uses a read-only key probe and refuses custom credential destinations', async () => {
    const fetch = vi.fn<SafeFetchPort>().mockResolvedValue(Response.json({ data: {} }));
    const adapter = new OpenRouterAdapter();
    adapter.setSafeFetch(fetch);
    await expect(adapter.validateCredentials(credentials)).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledExactlyOnceWith('https://openrouter.ai/api/v1/key', expect.objectContaining({
      method: 'GET', redirect: 'error',
    }));
    await expect(adapter.validateCredentials({ ...credentials, baseURL: 'https://other.test/api/v1' }))
      .resolves.toMatchObject({ ok: false });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('quotes a single text endpoint and records the observed receipt from one non-stream request', async () => {
    const fetch = vi.fn<SafeFetchPort>()
      .mockResolvedValueOnce(Response.json(textCatalog()))
      .mockResolvedValueOnce(Response.json({
        id: 'gen-text-1', model: text.model, choices: [{ finish_reason: 'stop', message: { content: 'Start Monday.' } }],
        usage: { prompt_tokens: 18, completion_tokens: 5, cost: 0.00000112 },
      }));
    const adapter = new OpenRouterAdapter();
    adapter.setSafeFetch(fetch);
    const quote = await adapter.quoteText(text, credentials);
    expect(quote).toMatchObject({ provider: 'relace/fp4', model: text.model });
    expect(quote.maxUsd).toBeGreaterThan(0);
    await expect(adapter.executeText(text, quote, credentials)).resolves.toEqual({
      text: 'Start Monday.', receipt: { requestId: 'gen-text-1', model: text.model, costUsd: 0.00000112, inputTokens: 18, outputTokens: 5 },
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://openrouter.ai/api/v1/models/z-ai/glm-5.3-flash/endpoints',
      'https://openrouter.ai/api/v1/chat/completions',
    ]);
    expect(JSON.parse(fetch.mock.calls[1][1]!.body as string)).toEqual({
      model: text.model, messages: [{ role: 'system', content: text.system }, { role: 'user', content: text.input }],
      stream: false, max_tokens: 128, usage: { include: true },
      provider: { only: ['relace/fp4'], allow_fallbacks: false, require_parameters: true, data_collection: 'deny', max_price: quote.maxPrice },
    });
    await expect(adapter.executeText({ ...text, maxOutputTokens: 256 }, quote, credentials))
      .rejects.toMatchObject({ code: 'AI_QUOTE_MISMATCH' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects an image-only model for text and enforces the image endpoint capabilities before dispatch', async () => {
    const textFetch = vi.fn<SafeFetchPort>().mockResolvedValueOnce(Response.json(textCatalog(['image'])));
    const textAdapter = new OpenRouterAdapter();
    textAdapter.setSafeFetch(textFetch);
    await expect(textAdapter.quoteText(text, credentials)).rejects.toMatchObject({ code: 'AI_MODEL_TEXT_UNSUPPORTED' });
    expect(textFetch.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);

    const fetch = vi.fn<SafeFetchPort>().mockResolvedValueOnce(Response.json(imageCatalog()));
    const adapter = new OpenRouterMediaAdapter(fetch);
    await expect(adapter.quoteTextToImage({ ...image, format: 'webp' }, credentials))
      .rejects.toMatchObject({ code: 'AI_IMAGE_OPTIONS_UNSUPPORTED' });
    expect(fetch.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
  });

  it('sends a single text-to-image request with no references and accounts missing cost as unknown', async () => {
    const fetch = vi.fn<SafeFetchPort>()
      .mockResolvedValueOnce(Response.json(imageCatalog()))
      .mockResolvedValueOnce(Response.json({
        model: image.model, data: [{ b64_json: png.toString('base64'), media_type: 'image/png' }],
      }, { headers: { 'x-generation-id': 'gen-image-1' } }));
    const adapter = new OpenRouterMediaAdapter(fetch);
    const quote = await adapter.quoteTextToImage(image, credentials);
    expect(quote).toMatchObject({ provider: 'seed', maxUsd: 0.035 });
    await expect(adapter.executeTextToImage(image, quote, credentials)).resolves.toEqual({
      bytes: png, receipt: { requestId: 'gen-image-1', model: image.model, costUsd: null, inputTokens: null, outputTokens: null },
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://openrouter.ai/api/v1/images/models/bytedance-seed/seedream-5-5/endpoints',
      'https://openrouter.ai/api/v1/images',
    ]);
    expect(JSON.parse(fetch.mock.calls[1][1]!.body as string)).toEqual({
      model: image.model, prompt: image.prompt, n: 1, resolution: '1K', aspect_ratio: '4:5',
      output_format: 'png', response_format: 'b64_json', stream: false,
      provider: { only: ['seed'], allow_fallbacks: false, data_collection: 'deny' },
    });
  });

  it('reports a single uncertain execution when a dispatch times out', async () => {
    const fetch = vi.fn<SafeFetchPort>()
      .mockResolvedValueOnce(Response.json(imageCatalog()))
      .mockRejectedValueOnce(new Error('provider fixture timeout'));
    const adapter = new OpenRouterMediaAdapter(fetch);
    const quote = await adapter.quoteTextToImage(image, credentials);
    await expect(adapter.executeTextToImage(image, quote, credentials))
      .rejects.toMatchObject({ code: 'AI_DISPATCH_OUTCOME_UNKNOWN' });
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  });
});
