import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { resolve } from 'path';
import type {
  AdapterFetchContext,
  AdapterFetchResult,
  CompetitorAcquisitionAdapter,
  NormalizedCompetitorItem,
} from '../acquisition-adapter.interface';

interface CollectorResponse {
  ok: boolean;
  mode?: string;
  authMode?: string;
  purged?: boolean;
  sourceProfile?: {
    id?: string | null;
    name?: string | null;
    username?: string | null;
    followers?: string | number | null;
    members?: string | number | null;
    url?: string | null;
  };
  items?: Array<{
    externalId?: string | null;
    platform?: string;
    canonicalUrl?: string | null;
    authorName?: string | null;
    authorUrl?: string | null;
    title?: string | null;
    content: string;
    mediaUrls?: string[];
    publishedAt?: string | null;
    metrics?: {
      likes?: number | null;
      comments?: number | null;
      shares?: number | null;
      views?: number | null;
    } | null;
    rawMetadata?: Record<string, unknown> | null;
  }>;
  error?: string;
}

function sanitizeErrorText(text: string): string {
  return String(text || '')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-+/=]+/gi, '$1[REDACTED]')
    .replace(
      /\b(c_user|xs|fr|datr|sb|fb_dtsg|access_token)\s*[:=]\s*['"]?[^'",;\s}]+['"]?/gi,
      '$1=[REDACTED]',
    )
    .slice(0, 1000);
}

function findCollectorScriptPath(): string {
  const candidates = [
    process.env.FB_COLLECTOR_SCRIPT,
    resolve(process.cwd(), 'tools/fb-collector/collector.py'),
    resolve(process.cwd(), '../../tools/fb-collector/collector.py'),
    '/app/tools/fb-collector/collector.py',
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return resolve(process.cwd(), 'tools/fb-collector/collector.py');
}

function resolvePythonBin(): string {
  if (process.env.FB_COLLECTOR_PYTHON) return process.env.FB_COLLECTOR_PYTHON;
  return process.platform === 'win32' ? 'py' : 'python3';
}

async function invokeCollectorSidecar(
  baseUrl: string,
  path: '/collect' | '/verify' | '/purge-state',
  payload: Record<string, unknown>,
): Promise<CollectorResponse> {
  const secret = process.env.FB_COLLECTOR_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error(
      'FB_COLLECTOR_SECRET (>= 16 chars) is required when FB_COLLECTOR_URL sidecar is configured.',
    );
  }

  const url = `${baseUrl.replace(/\/+$/, '')}${path}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${secret}`,
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as CollectorResponse;
    if (!res.ok && !data.error) {
      return { ok: false, error: `Sidecar HTTP ${res.status}`, items: [] };
    }
    if (data.error) {
      data.error = sanitizeErrorText(data.error);
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

function invokeCollectorCli(
  payload: Record<string, unknown>,
): Promise<CollectorResponse> {
  return new Promise((resolvePromise, rejectPromise) => {
    const scriptPath = findCollectorScriptPath();
    if (!existsSync(scriptPath)) {
      rejectPromise(
        new Error(
          `Facebook collector script not found at ${scriptPath}. Start the postmill-fb-collector sidecar (FB_COLLECTOR_URL) or ensure tools/fb-collector/collector.py is present.`,
        ),
      );
      return;
    }

    const pythonBin = resolvePythonBin();
    const child = spawn(pythonBin, ['-u', scriptPath, '--stdin-json'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 180_000,
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      rejectPromise(
        new Error(
          `Failed to spawn Python collector (${pythonBin}): ${sanitizeErrorText(err.message)}. Configure FB_COLLECTOR_URL sidecar or FB_COLLECTOR_PYTHON.`,
        ),
      );
    });

    child.on('close', () => {
      const trimmed = stdout.trim();
      if (!trimmed) {
        rejectPromise(
          new Error(
            'Facebook collector exited without a result; inspect operator diagnostics without exposing request content.',
          ),
        );
        return;
      }
      try {
        const parsed = JSON.parse(trimmed) as CollectorResponse;
        if (parsed.error) {
          parsed.error = sanitizeErrorText(parsed.error);
        }
        resolvePromise(parsed);
      } catch {
        rejectPromise(
          new Error(
            'Invalid JSON from Facebook collector; response content was withheld.',
          ),
        );
      }
    });

    // Pass full payload (including optional decrypted session cookies) over stdin only
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

function normalizeMetrics(
  raw?: {
    likes?: number | null;
    comments?: number | null;
    shares?: number | null;
    views?: number | null;
  } | null,
): NormalizedCompetitorItem['metrics'] {
  if (!raw) return null;
  const out: NonNullable<NormalizedCompetitorItem['metrics']> = {};
  if (typeof raw.likes === 'number' && Number.isFinite(raw.likes)) out.likes = raw.likes;
  if (typeof raw.comments === 'number' && Number.isFinite(raw.comments)) out.comments = raw.comments;
  if (typeof raw.shares === 'number' && Number.isFinite(raw.shares)) out.shares = raw.shares;
  if (typeof raw.views === 'number' && Number.isFinite(raw.views)) out.views = raw.views;
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Integrated Facebook GraphQL Competitor Collector backed by `tools/fb-collector`
 * (`XD-MHLOO/facebook-gql-scraper==0.13.0`, MIT License).
 *
 * Security invariants:
 *  - Requires `FB_COLLECTOR_SECRET` (>= 16 chars) when calling `FB_COLLECTOR_URL` sidecar.
 *  - Passes `organizationId` so authenticated state caches (`fb_dtsg`) stay isolated per org.
 *  - Optional session cookies are AES-256-GCM encrypted at rest and never logged.
 */
export class FacebookGqlCollectorAdapter
  implements CompetitorAcquisitionAdapter
{
  readonly capability = {
    adapterType: 'FACEBOOK_GQL_COLLECTOR' as const,
    label: 'Facebook Direct Collector (Pages, Groups & Ad Library — Built-In)',
    description:
      'Collects authorized public Facebook content through the embedded MIT collector. Anonymous mode is available; authenticated sessions and proxy mode are disabled pending safety and live-access acceptance.',
    supportedPlatforms: ['facebook'] as const as any,
    authMode: 'user_browser_session' as const,
    supportsAutomatedSync: true,
    requiresCredentials: false,
    disabledModes: ['authenticated_session', 'proxy'],
    complianceNote:
      'Built-in MIT facebook-gql-scraper collector (anonymous public mode or user-controlled encrypted session cookies). Requires explicit organization authorization before automated collection.',
  };

  private buildPayload(
    context: AdapterFetchContext,
    overrideMode?: 'verify',
  ): Record<string, unknown> {
    const meta = (context.metadata || {}) as {
      collectorMode?: 'page' | 'group' | 'ad_library';
      searchQuery?: string;
      country?: string;
      activeStatus?: string;
      limit?: number;
    };

    const mode = overrideMode || meta.collectorMode || 'page';
    const externalId = context.externalSourceId?.trim();
    const target = (meta.collectorMode ?? 'page') === 'page' && /^\d+$/.test(externalId || '')
      ? externalId
      : (context.sourceUrl || externalId || '').trim();

    return {
      organizationId: context.organizationId,
      mode,
      ...(overrideMode === 'verify'
        ? { verifyTargetMode: meta.collectorMode || 'page' }
        : {}),
      target,
      query: meta.searchQuery || '',
      country: meta.country || 'VN',
      activeStatus: meta.activeStatus || 'ACTIVE',
      limit: meta.limit || 10,
      ...(context.decryptedAccessToken
        ? { cookies: context.decryptedAccessToken }
        : {}),
    };
  }

  private async execute(
    payload: Record<string, unknown>,
    path: '/collect' | '/verify' | '/purge-state' = '/collect',
  ): Promise<CollectorResponse> {
    if (path !== '/purge-state') {
      if (process.env.FB_COLLECTOR_PROXY?.trim()) {
        throw new Error('Collector proxy mode is disabled: the pinned dependency disables TLS certificate verification when a proxy is configured.');
      }
      if (payload.cookies) {
        throw new Error('Authenticated collector mode is disabled pending session-identity and authorized live-access acceptance.');
      }
    }
    const sidecarUrl = process.env.FB_COLLECTOR_URL?.trim();
    if (sidecarUrl) {
      return invokeCollectorSidecar(sidecarUrl, path, payload);
    }
    return invokeCollectorCli(payload);
  }

  async purgeOrgAuthState(organizationId: string): Promise<void> {
    const result = await this.execute({ organizationId, mode: 'purge_state' }, '/purge-state');
    if (!result.ok) throw new Error('Collector state cleanup failed; operator attention required.');
  }

  async verifyConnection(context: AdapterFetchContext): Promise<{
    ok: boolean;
    authStatus: 'NONE' | 'CONNECTED' | 'EXPIRED' | 'ERROR';
    profile?: CollectorResponse['sourceProfile'];
    message: string;
  }> {
    const payload = this.buildPayload(context, 'verify');
    const res = await this.execute(payload, '/verify');

    if (!res.ok) {
      const errMsg = sanitizeErrorText(res.error || 'Verification failed');
      const isAuthErr = /cookie|login|auth|checkpoint|access/i.test(errMsg);
      return {
        ok: false,
        authStatus: isAuthErr && context.decryptedAccessToken ? 'EXPIRED' : 'ERROR',
        message: errMsg,
      };
    }

    return {
      ok: true,
      authStatus: 'NONE',
      profile: res.sourceProfile,
      message: res.sourceProfile?.name
        ? `Verified "${res.sourceProfile.name}" (${res.authMode || 'anonymous_public'})`
        : 'Anonymous target connectivity verified; authenticated identity is not verified.',
    };
  }

  async fetchItems(context: AdapterFetchContext): Promise<AdapterFetchResult> {
    const payload = this.buildPayload(context);
    const res = await this.execute(payload, '/collect');

    if (!res.ok) {
      const errMsg = sanitizeErrorText(res.error || 'Facebook collector failed');
      const isAuthErr = /cookie|login|auth|checkpoint|expired/i.test(errMsg);
      if (isAuthErr && context.decryptedAccessToken) {
        return {
          items: [],
          authStatus: 'EXPIRED',
          warning: `Session cookies expired or challenged: ${errMsg}`,
        };
      }
      throw new Error(errMsg);
    }

    const items: NormalizedCompetitorItem[] = (res.items || [])
      .filter((item) => Boolean(item?.content?.trim()))
      .map((item) => {
        const parsedDate = item.publishedAt ? new Date(item.publishedAt) : null;
        return {
          externalId: item.externalId ?? null,
          platform: 'facebook',
          canonicalUrl: item.canonicalUrl ?? null,
          authorName: item.authorName ?? res.sourceProfile?.name ?? null,
          authorUrl: item.authorUrl ?? res.sourceProfile?.url ?? null,
          title: item.title ?? item.content.slice(0, 120),
          content: item.content,
          mediaUrls: Array.isArray(item.mediaUrls) ? item.mediaUrls : [],
          publishedAt:
            parsedDate && !Number.isNaN(parsedDate.getTime())
              ? parsedDate
              : null,
          metrics: normalizeMetrics(item.metrics),
          rawMetadata: {
            ...(item.rawMetadata || {}),
            authMode: res.authMode,
            sourceProfile: res.sourceProfile,
          },
        };
      });

    return {
      items,
      authStatus: 'NONE',
    };
  }
}
