
import type { SafeFetchPort, VerifiedTextQuote, VerifiedTextRequest } from '@postmill-ai/provider-kernel';
import {
  OpenRouterExecutionError, openRouterIdentifier, openRouterJson, openRouterModelPath,
  openRouterPrice, openRouterReceipt,
} from './budgeted-openrouter-http';

const CATALOG_CAP = 2 * 1024 * 1024;
const RESPONSE_CAP = 128 * 1024;
const MAX_TEXT_INPUT_BYTES = 24_000;
const MAX_TEXT_OUTPUT_TOKENS = 2_048;

interface Endpoint {
  tag?: string;
  supported_parameters?: string[];
  context_length?: number;
  pricing?: Record<string, unknown>;
}

interface TextCatalog {
  data?: {
    id?: string;
    architecture?: { input_modalities?: string[]; output_modalities?: string[] };
    endpoints?: Endpoint[];
  };
}

interface TextResponse {
  id?: unknown;
  model?: unknown;
  usage?: { cost?: unknown; prompt_tokens?: unknown; completion_tokens?: unknown };
  choices?: { finish_reason?: string; message?: { content?: unknown; tool_calls?: unknown[] } }[];
}

function tokenBound(request: VerifiedTextRequest) {
  const bytes = Buffer.byteLength(request.system) + Buffer.byteLength(request.input);
  if (bytes === 0 || bytes > MAX_TEXT_INPUT_BYTES || !Number.isInteger(request.maxOutputTokens) ||
    request.maxOutputTokens < 1 || request.maxOutputTokens > MAX_TEXT_OUTPUT_TOKENS) {
    throw new OpenRouterExecutionError('AI_TEXT_LIMIT_EXCEEDED');
  }
  // Bound byte fallback tokenization plus system/user framing. Only plain text messages are sent.
  return bytes + 256;
}

function quoteEndpoint(endpoint: Endpoint, model: string, inputBound: number, maxOutputTokens: number): VerifiedTextQuote | null {
  const provider = openRouterIdentifier(endpoint.tag);
  const pricing = endpoint.pricing;
  if (!provider || !pricing || !endpoint.supported_parameters?.includes('max_tokens') ||
    !Number.isSafeInteger(endpoint.context_length) || endpoint.context_length! < inputBound + maxOutputTokens) return null;
  const input = openRouterPrice(pricing.prompt);
  const output = openRouterPrice(pricing.completion);
  const request = pricing.request === undefined ? 0 : openRouterPrice(pricing.request);
  const inputCacheRead = pricing.input_cache_read === undefined ? 0 : openRouterPrice(pricing.input_cache_read);
  const inputCacheWrite = pricing.input_cache_write === undefined ? 0 : openRouterPrice(pricing.input_cache_write);
  if (input === null || output === null || request === null || inputCacheRead === null || inputCacheWrite === null) return null;
  const maxInputPrice = Math.max(input, inputCacheRead, inputCacheWrite);
  const estimated = Math.ceil((inputBound * maxInputPrice + maxOutputTokens * output + request) * 1e12) / 1e12;
  return {
    model, provider, inputBound, maxOutputTokens, maxUsd: estimated,
    maxPrice: { prompt: input * 1e6, completion: output * 1e6, request },
  };
}

export async function quoteOpenRouterText(fetch: SafeFetchPort, request: VerifiedTextRequest, credentials: Record<string, string>) {
  const model = openRouterModelPath(request.model);
  const inputBound = tokenBound(request);
  const { data: result } = await openRouterJson<TextCatalog>(fetch, '/models/' + model + '/endpoints', credentials, CATALOG_CAP);
  const modelInfo = result?.data;
  if (modelInfo?.id !== model || !modelInfo.architecture?.input_modalities?.includes('text') ||
    modelInfo.architecture?.output_modalities?.length !== 1 || modelInfo.architecture?.output_modalities[0] !== 'text' ||
    !Array.isArray(modelInfo.endpoints)) {
    throw new OpenRouterExecutionError('AI_MODEL_TEXT_UNSUPPORTED');
  }
  const quotes = modelInfo.endpoints.flatMap((endpoint) => {
    const quote = quoteEndpoint(endpoint, model, inputBound, request.maxOutputTokens);
    return quote ? [quote] : [];
  });
  quotes.sort((a, b) => a.maxUsd - b.maxUsd || a.provider.localeCompare(b.provider));
  if (!quotes[0]) throw new OpenRouterExecutionError('AI_MODEL_PRICE_UNAVAILABLE');
  return quotes[0];
}

export async function executeOpenRouterText(
  fetch: SafeFetchPort, request: VerifiedTextRequest, quote: VerifiedTextQuote, credentials: Record<string, string>,
) {
  if (openRouterModelPath(request.model) !== quote.model || quote.inputBound !== tokenBound(request) ||
    request.maxOutputTokens !== quote.maxOutputTokens) {
    throw new OpenRouterExecutionError('AI_QUOTE_MISMATCH');
  }
  const { data, requestId } = await openRouterJson<TextResponse>(fetch, '/chat/completions', credentials, RESPONSE_CAP, {
    model: request.model,
    messages: [{ role: 'system', content: request.system }, { role: 'user', content: request.input }],
    max_tokens: request.maxOutputTokens,
    stream: false,
    usage: { include: true },
    provider: {
      only: [quote.provider], allow_fallbacks: false, require_parameters: true, data_collection: 'deny',
      max_price: quote.maxPrice,
    },
  });
  const receipt = openRouterReceipt(data, requestId);
  const choice = Array.isArray(data?.choices) && data.choices.length === 1 ? data.choices[0] : null;
  const text = choice?.message?.content;
  const valid = choice?.finish_reason === 'stop' && !choice.message?.tool_calls?.length &&
    typeof text === 'string' && text.trim() && Buffer.byteLength(text) <= RESPONSE_CAP;
  return { receipt, text: valid ? text as string : null };
}
