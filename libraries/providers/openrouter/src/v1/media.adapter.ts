import { metadata as providerMetadata } from './metadata';
import { OPENROUTER_API } from './budgeted-openrouter-http';
import { executeOpenRouterImage, quoteOpenRouterImage } from './verified-image';
import {
  MediaProviderAdapter,
  MediaProviderCapabilities,
  MediaGenerationResult,
  MediaGenerateOptions,
  MediaCredentialOptions,
  MediaJobSubmission,
  MediaModelOption,
  MediaOperation,
  resolveApiKey,
  SafeFetchPort,
  ProviderModule,
  mediaUpstreamError,
  mediaUpstreamFromUnknown,
  type VerifiedImageGeneration,
  type VerifiedImageRequest,
  type VerifiedImageQuote,
} from '@postmill-ai/provider-kernel';

// OpenRouter — same key as the OpenRouter LLM provider (registry id `openrouter`), reused via
// the universal-credential fallback. Image generation uses OpenRouter's dedicated
// `POST /api/v1/images` endpoint (response `data[].b64_json`). No video/audio generation.
const BASE = OPENROUTER_API;

interface OpenRouterImageResponse {
  data?: { b64_json?: string; url?: string; media_type?: string }[];
}

interface OpenRouterModelsResponse {
  data?: { id?: string; name?: string; architecture?: { output_modalities?: string[] } }[];
}

// Chat-completions image response (OpenRouter's image-capable chat models,
// e.g. google/gemini-2.5-flash-image): the generated images ride back on the
// assistant message as data-URI image_url parts.
interface OpenRouterChatImageResponse {
  choices?: {
    message?: {
      images?: { type?: string; image_url?: { url?: string } }[];
    };
  }[];
}

export class OpenRouterMediaAdapter implements MediaProviderAdapter, VerifiedImageGeneration {
  constructor(private readonly _fetch: SafeFetchPort) {}
  readonly identifier = 'openrouter';
  readonly name = 'OpenRouter';
  readonly capabilities: MediaProviderCapabilities = {
    image: true,
    video: false,
    audio: false,
    avatar: false,
    tts: false,
    stt: false,
    upscale: false,
    bgRemove: false,
    inpaint: false,
    outpaint: false,
  };

  private _headers(options?: MediaCredentialOptions): Record<string, string> {
    const apiKey = resolveApiKey(options);
    if (!apiKey) throw new Error('OpenRouter API key is required');
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
  }

  quoteTextToImage(request: VerifiedImageRequest, credentials: Record<string, string>) {
    return quoteOpenRouterImage(this._fetch, request, credentials);
  }

  executeTextToImage(request: VerifiedImageRequest, quote: VerifiedImageQuote, credentials: Record<string, string>) {
    return executeOpenRouterImage(this._fetch, request, quote, credentials);
  }
  async generateImage(prompt: string, options?: MediaGenerateOptions): Promise<MediaGenerationResult> {
    const model = options?.model;
    if (!model) throw new Error('OpenRouter image generation requires a model');
    if (options?.sourceUrl) {
      return this._generateImageToImage(prompt, model, options.sourceUrl, options);
    }
    const input: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(options?.input || {})) {
      if (v !== undefined && v !== '') input[k] = v;
    }
    let res: Response;
    try {
      res = await this._fetch(`${BASE}/images`, {
        method: 'POST',
        headers: this._headers(options),
        body: JSON.stringify({ ...input, model, prompt }),
        // Slow image models (gpt-image-1 & co. routinely take 60s+) outrun the
        // 30s default — same 120s allowance as the OpenAI adapter.
        timeoutMs: 120_000,
      });
    } catch (err) {
      // safeFetch timeouts / network failures → attributed ProviderUpstreamError
      // (502 via the exception filter) instead of a bare Postmill 500.
      throw mediaUpstreamFromUnknown(this, err, 'image');
    }
    if (!res.ok) throw await mediaUpstreamError(this, res, 'image');
    const data = (await res.json()) as OpenRouterImageResponse;
    const urls = (data.data || [])
      .map((image) => {
        if (image.url) return image.url;
        if (!image.b64_json) return undefined;
        const mime = image.media_type ?? 'image/png';
        if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') {
          return undefined;
        }
        return `data:${mime};base64,${image.b64_json}`;
      })
      .filter((u): u is string => !!u);
    if (!urls.length) throw new Error('OpenRouter returned no image');
    return {
      multi: urls.length > 1,
      image: urls[0],
      images: urls,
      metadata: { provider: this.identifier, model, prompt },
    };
  }

  // The gemini-image family (google/gemini-2.5-flash-image, …) accepts image
  // input — OpenRouter's image-to-image route for these models is the
  // chat-completions surface: the source image rides as an image_url content
  // part (https or data URI) and `modalities: ['image','text']` asks for an
  // image back. Any other model handed a `sourceUrl` throws rather than
  // silently dropping the conditioning — an unconditioned image must never
  // ship labelled as reference-matched; the caller falls back to
  // text-to-image explicitly.
  private static _acceptsImageInput(model: string): boolean {
    return model.includes('gemini') && model.includes('image');
  }

  private async _generateImageToImage(
    prompt: string,
    model: string,
    sourceUrl: string,
    options?: MediaGenerateOptions,
  ): Promise<MediaGenerationResult> {
    if (!OpenRouterMediaAdapter._acceptsImageInput(model)) {
      throw new Error(
        `OpenRouter model ${model} does not accept image input through this adapter`,
      );
    }
    let res: Response;
    try {
      res = await this._fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        headers: this._headers(options),
        body: JSON.stringify({
          model,
          modalities: ['image', 'text'],
          messages: [
            {
              role: 'user',
              content: [
                { type: 'image_url', image_url: { url: sourceUrl } },
                { type: 'text', text: prompt },
              ],
            },
          ],
        }),
        // Same 120s allowance as text-to-image — chat-completions image models
        // are just as slow.
        timeoutMs: 120_000,
      });
    } catch (err) {
      throw mediaUpstreamFromUnknown(this, err, 'image');
    }
    if (!res.ok) throw await mediaUpstreamError(this, res, 'image');
    const data = (await res.json()) as OpenRouterChatImageResponse;
    const urls = (data.choices?.[0]?.message?.images || [])
      .map((img) => img?.image_url?.url)
      .filter((u): u is string => !!u);
    if (!urls.length) throw new Error('OpenRouter returned no image');
    return {
      multi: urls.length > 1,
      image: urls[0],
      images: urls,
      metadata: { provider: this.identifier, model, prompt },
    };
  }

  async generateVideo(_prompt: string, _options?: MediaGenerateOptions): Promise<MediaJobSubmission> {
    throw new Error('OpenRouter does not support video generation');
  }

  async generateAudio(_prompt: string, _options?: MediaGenerateOptions): Promise<MediaJobSubmission> {
    throw new Error('OpenRouter does not support audio generation');
  }

  async generateAvatar(_prompt: string, _options?: MediaGenerateOptions): Promise<MediaJobSubmission> {
    throw new Error('OpenRouter does not support avatar generation');
  }

  async listModels(operation: MediaOperation, options?: MediaCredentialOptions): Promise<MediaModelOption[]> {
    if (operation !== 'image') return [];
    try {
      const res = await this._fetch(`${BASE}/models`, { headers: this._headers(options) });
      if (!res.ok) return [];
      const body = (await res.json()) as OpenRouterModelsResponse;
      return (body.data || [])
        .filter((m) => m.id && m.architecture?.output_modalities?.includes('image'))
        .map((m) => ({ id: m.id as string, label: m.name || (m.id as string) }));
    } catch {
      return [];
    }
  }

  async testConnection(options?: MediaCredentialOptions): Promise<{ ok: boolean; message: string }> {
    if (!resolveApiKey(options)) return { ok: false, message: 'OpenRouter API key is required' };

    try {
      const res = await this._fetch(`${BASE}/key`, {
        method: 'GET',
        headers: this._headers(options),
      });
      await res.body?.cancel().catch(() => undefined);
      if (res.status === 200) return { ok: true, message: 'OpenRouter API key verified' };
      if (res.status === 401 || res.status === 403) {
        return { ok: false, message: 'OpenRouter rejected the API key' };
      }
      return { ok: false, message: `Could not verify the OpenRouter API key (HTTP ${res.status})` };
    } catch {
      return { ok: false, message: 'Could not reach OpenRouter to verify the API key' };
    }
  }
}

const _meta = new OpenRouterMediaAdapter(undefined as unknown as SafeFetchPort);

export const openrouterMediaModule: ProviderModule<any, any> = {
  metadata: providerMetadata,
  manifest: {
    domain: 'media',
    providerId: _meta.identifier,
    version: 'v1',
    displayName: _meta.name,
    status: 'active',
    credentialFields: (_meta as any).credentialFields || [],
    capabilities: (_meta as any).capabilities,
  },
  create: (rt) => new OpenRouterMediaAdapter(rt.fetch),
};
