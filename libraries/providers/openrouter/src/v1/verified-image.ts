
import type { SafeFetchPort, VerifiedImageQuote, VerifiedImageRequest } from '@postmill-ai/provider-kernel';
import {
  OpenRouterExecutionError, openRouterIdentifier, openRouterJson, openRouterModelPath,
  openRouterPrice, openRouterReceipt,
} from './budgeted-openrouter-http';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_JSON_BYTES = Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 8192;
const MAX_IMAGE_PROMPT_BYTES = 8_192;

interface ImageCatalog {
  id?: string;
  endpoints?: ImageEndpoint[];
}

interface ImageEndpoint {
  provider_tag?: string;
  supported_parameters?: Record<string, { values?: string[]; min?: number; max?: number }>;
  input_modalities?: Array<{ type?: string }>;
  output_modalities?: Array<{ type?: string }>;
  pricing?: Array<{ billable?: string; unit?: string; cost_usd?: unknown }>;
}

interface ImageResponse {
  id?: unknown;
  model?: unknown;
  usage?: { cost?: unknown; prompt_tokens?: unknown; completion_tokens?: unknown };
  data?: { b64_json?: unknown; media_type?: unknown }[];
}

function assertImageRequest(request: VerifiedImageRequest) {
  const model = openRouterModelPath(request.model);
  if (!request.prompt?.trim() || Buffer.byteLength(request.prompt) > MAX_IMAGE_PROMPT_BYTES ||
    !/^\d{1,2}(?:\.\d)?:\d{1,2}(?:\.\d)?$/.test(request.aspectRatio) ||
    !/^(?:512|768|1K|1\.5K|2K)$/.test(request.resolution) ||
    !['png', 'jpeg', 'webp'].includes(request.format)) {
    throw new OpenRouterExecutionError('AI_IMAGE_OPTIONS_INVALID');
  }
  return model;
}

function quoteEndpoint(endpoint: ImageEndpoint, request: VerifiedImageRequest): VerifiedImageQuote | null {
  const provider = openRouterIdentifier(endpoint.provider_tag);
  const params = endpoint.supported_parameters;
  if (!provider || !params?.aspect_ratio?.values?.includes(request.aspectRatio) ||
    !params.resolution?.values?.includes(request.resolution) ||
    !params.output_format?.values?.includes(request.format) ||
    (params.input_references?.min ?? 0) > 0 ||
    (params.n && (params.n.min !== 1 || (params.n.max ?? 0) < 1)) ||
    !endpoint.input_modalities?.some(({ type }) => type === 'text') ||
    !endpoint.output_modalities?.some(({ type }) => type === 'image') ||
    !Array.isArray(endpoint.pricing)) return null;

  // The image API has no request-side max-price parameter. Reserve the highest
  // published output-image tier for the selected single provider; a server
  // account cap is required before live enablement.
  const outputPrices: number[] = [];
  for (const line of endpoint.pricing) {
    if (line.billable === 'input_image') continue; // No references are sent.
    const price = openRouterPrice(line.cost_usd);
    if (line.billable !== 'output_image' || line.unit !== 'image' || price === null) return null;
    outputPrices.push(price);
  }
  if (!outputPrices.length) return null;
  return {
    model: request.model, provider, aspectRatio: request.aspectRatio, resolution: request.resolution,
    format: request.format, maxUsd: Math.max(...outputPrices),
  };
}

export async function quoteOpenRouterImage(fetch: SafeFetchPort, request: VerifiedImageRequest, credentials: Record<string, string>) {
  const model = assertImageRequest(request);
  const { data } = await openRouterJson<ImageCatalog>(fetch, '/images/models/' + model + '/endpoints', credentials, 512_000);
  if (data?.id !== model || !Array.isArray(data.endpoints)) throw new OpenRouterExecutionError('AI_MODEL_IMAGE_UNSUPPORTED');
  const quotes = data.endpoints.flatMap((endpoint) => {
    const quote = quoteEndpoint(endpoint, request);
    return quote ? [quote] : [];
  });
  quotes.sort((a, b) => a.maxUsd - b.maxUsd || a.provider.localeCompare(b.provider));
  if (!quotes[0]) throw new OpenRouterExecutionError('AI_IMAGE_OPTIONS_UNSUPPORTED');
  return quotes[0];
}

export async function executeOpenRouterImage(
  fetch: SafeFetchPort, request: VerifiedImageRequest, quote: VerifiedImageQuote, credentials: Record<string, string>,
) {
  if (assertImageRequest(request) !== quote.model || request.aspectRatio !== quote.aspectRatio ||
    request.resolution !== quote.resolution || request.format !== quote.format) {
    throw new OpenRouterExecutionError('AI_QUOTE_MISMATCH');
  }
  const { data, requestId } = await openRouterJson<ImageResponse>(fetch, '/images', credentials, MAX_IMAGE_JSON_BYTES, {
    model: request.model, prompt: request.prompt, n: 1, resolution: request.resolution,
    aspect_ratio: request.aspectRatio, output_format: request.format, response_format: 'b64_json', stream: false,
    provider: { only: [quote.provider], allow_fallbacks: false, data_collection: 'deny' },
  });
  const receipt = openRouterReceipt(data, requestId);
  const image = Array.isArray(data?.data) && data.data.length === 1 ? data.data[0] : null;
  if (typeof image?.b64_json !== 'string' || image.b64_json.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 ||
    image.b64_json.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.b64_json) ||
    (image.media_type && image.media_type !== 'image/' + request.format)) {
    return { receipt, bytes: null };
  }
  const result = Buffer.from(image.b64_json, 'base64');
  return { receipt, bytes: result.length <= MAX_IMAGE_BYTES ? result : null };
}
