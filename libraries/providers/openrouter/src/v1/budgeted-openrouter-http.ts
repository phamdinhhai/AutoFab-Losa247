
import { readCappedArrayBuffer, type GenerationReceipt, type SafeFetchPort } from '@postmill-ai/provider-kernel';

export const OPENROUTER_API = 'https://openrouter.ai/api/v1';

interface ReceiptFields {
  id?: unknown;
  model?: unknown;
  usage?: { cost?: unknown; prompt_tokens?: unknown; completion_tokens?: unknown };
}

export class OpenRouterExecutionError extends Error {
  constructor(readonly code: string, readonly providerRequestId?: string) {
    super(code);
  }
}

export function openRouterModelPath(model: string) {
  if (!/^[a-z0-9][a-z0-9_.-]{0,63}\/[a-z0-9][a-z0-9_.-]{0,127}$/.test(model) || model.includes('..')) {
    throw new OpenRouterExecutionError('AI_MODEL_INVALID');
  }
  return model;
}

export function openRouterHeaders(credentials: Record<string, string>) {
  if (!credentials.apiKey) throw new OpenRouterExecutionError('AI_CREDENTIAL_REQUIRED');
  if (credentials.baseURL && credentials.baseURL.replace(/\/$/, '') !== OPENROUTER_API) {
    throw new OpenRouterExecutionError('AI_ENDPOINT_INVALID');
  }
  return { Authorization: 'Bearer ' + credentials.apiKey, 'Content-Type': 'application/json' };
}

export function openRouterIdentifier(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_./:-]{1,256}$/.test(value) ? value : null;
}

export async function openRouterJson<T>(
  fetch: SafeFetchPort, route: string, credentials: Record<string, string>,
  limit: number, body?: Record<string, unknown>,
) {
  const headers = openRouterHeaders(credentials);
  let response: Response;
  try {
    response = await fetch(OPENROUTER_API + route, {
      headers, ...(body ? { method: 'POST', body: JSON.stringify(body), timeoutMs: 120_000 } : { method: 'GET' }),
      redirect: 'error',
    });
  } catch {
    throw new OpenRouterExecutionError(body ? 'AI_DISPATCH_OUTCOME_UNKNOWN' : 'AI_CATALOG_UNAVAILABLE');
  }
  const requestId = openRouterIdentifier(response.headers.get('x-generation-id'));
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new OpenRouterExecutionError(
      body ? 'AI_PROVIDER_HTTP_' + response.status : 'AI_CATALOG_UNAVAILABLE', requestId ?? undefined,
    );
  }
  try {
    const bytes = await readCappedArrayBuffer(response, limit);
    return { data: JSON.parse(bytes.toString()) as T, requestId };
  } catch {
    await response.body?.cancel().catch(() => undefined);
    throw new OpenRouterExecutionError('AI_PROVIDER_RESPONSE_INVALID', requestId ?? undefined);
  }
}

export async function verifyOfficialOpenRouterKey(fetch: SafeFetchPort | undefined, credentials: Record<string, string>) {
  if (!credentials.apiKey) return { ok: false, error: 'API key is required' };
  if (!fetch) return { ok: false, error: 'OpenRouter key verification is unavailable' };
  try {
    const response = await fetch(OPENROUTER_API + '/key', {
      method: 'GET', headers: openRouterHeaders(credentials), redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, error: 'OpenRouter key verification failed (HTTP ' + response.status + ')' };
    }
    try {
      const bytes = await readCappedArrayBuffer(response, 8_192);
      const parsed = JSON.parse(bytes.toString()) as {
        data?: { limit?: number | null; limit_remaining?: number | null; is_management_key?: boolean; is_provisioning_key?: boolean };
      };
      const key = parsed?.data;
      if (
        key &&
        typeof key === 'object' &&
        ('limit' in key || 'limit_remaining' in key || 'is_management_key' in key || 'is_provisioning_key' in key)
      ) {
        const limitUsd = typeof key.limit === 'number' && Number.isFinite(key.limit) ? key.limit : null;
        const limitRemainingUsd = typeof key.limit_remaining === 'number' && Number.isFinite(key.limit_remaining)
          ? key.limit_remaining
          : null;
        const isManagementKey = Boolean(key.is_management_key || key.is_provisioning_key);
        const boundedKeyReady = limitUsd !== null && limitUsd > 0 && limitRemainingUsd !== null && !isManagementKey;
        return { ok: true, boundedKeyReady, limitUsd, limitRemainingUsd, isManagementKey };
      }
    } catch {
      // Empty or minimal 200 OK body still proves key authentication succeeded.
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'OpenRouter key verification is unavailable' };
  }
}

export async function verifyOpenRouterSpendLimit(fetch: SafeFetchPort, quoteUsd: number, credentials: Record<string, string>) {
  const { data } = await openRouterJson<{
    data?: { limit?: number | null; limit_remaining?: number | null; is_management_key?: boolean; is_provisioning_key?: boolean };
  }>(fetch, '/key', credentials, 8_192);
  const key = data?.data;
  if (!key || typeof key.limit !== 'number' || !Number.isFinite(key.limit) || key.limit <= 0 ||
    typeof key.limit_remaining !== 'number' || !Number.isFinite(key.limit_remaining) ||
    key.is_management_key || key.is_provisioning_key) {
    throw new OpenRouterExecutionError('AI_BOUNDED_PROVIDER_KEY_REQUIRED');
  }
  if (key.limit_remaining < quoteUsd) throw new OpenRouterExecutionError('AI_PROVIDER_BUDGET_EXCEEDED');
}
export function openRouterReceipt(body: ReceiptFields | undefined, headerId: string | null): GenerationReceipt {
  const tokens = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 &&
    value < 2147483647 ? value : null;
  const cost = body?.usage?.cost;
  return {
    requestId: openRouterIdentifier(body?.id) ?? headerId,
    model: openRouterIdentifier(body?.model),
    costUsd: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null,
    inputTokens: tokens(body?.usage?.prompt_tokens), outputTokens: tokens(body?.usage?.completion_tokens),
  };
}

export function openRouterPrice(value: unknown) {
  const amount = typeof value === 'number' || typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) ?
    Number(value) : NaN;
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

// Receipt lookup is read-only. An absent or delayed receipt never authorizes redispatch.
export async function readOpenRouterGenerationReceipt(
  fetch: SafeFetchPort, requestId: string, credentials: Record<string, string>,
): Promise<GenerationReceipt> {
  if (openRouterIdentifier(requestId) !== requestId) throw new OpenRouterExecutionError('AI_PROVIDER_RECEIPT_INVALID');
  const { data: body } = await openRouterJson<{ data?: {
    id?: unknown; model?: unknown; total_cost?: unknown; tokens_prompt?: unknown; tokens_completion?: unknown;
  } }>(fetch, '/generation?id=' + encodeURIComponent(requestId), credentials, 32_768);
  if (body?.data?.id !== requestId) throw new OpenRouterExecutionError('AI_PROVIDER_RECEIPT_CONFLICT');
  return openRouterReceipt({
    id: body.data.id, model: body.data.model,
    usage: { cost: body.data.total_cost, prompt_tokens: body.data.tokens_prompt, completion_tokens: body.data.tokens_completion },
  }, null);
}
