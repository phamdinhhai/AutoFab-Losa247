import { createHash } from 'crypto';

/** Stored input material, scoped to one channel. Operational state/date/receipts are excluded. */
export interface ApprovalMaterial {
  organizationId?: string;
  integrationId?: string;
  content?: string;
  image?: unknown;
  settings?: unknown;
  delay?: number;
  parentPostId?: string | null;
  campaignId?: string | null;
  brandId?: string | null;
  intervalInDays?: number | null;
  integration?: { providerIdentifier?: string; providerVersion?: string | null; internalId?: string };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, canonical(v)]));
  }
  return value;
}

function json(raw: unknown, fallback: unknown): unknown {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { return { invalidJson: raw }; }
}

export function approvalMaterialHash(post: ApprovalMaterial): string {
  return createHash('sha256').update(JSON.stringify(canonical({
    version: 1,
    organizationId: post.organizationId,
    integrationId: post.integrationId,
    channel: {
      provider: post.integration?.providerIdentifier ?? null,
      version: post.integration?.providerVersion ?? null,
      account: post.integration?.internalId ?? null,
    },
    content: post.content || '',
    image: json(post.image, []),
    settings: json(post.settings, {}),
    delay: post.delay || 0,
    parentPostId: post.parentPostId || null,
    campaignId: post.campaignId || null,
    brandId: post.brandId || null,
    intervalInDays: post.intervalInDays || null,
  }))).digest('hex');
}

export function hasCurrentApproval(post: ApprovalMaterial & {
  approvalStatus?: string | null;
  approvalMaterialHash?: string | null;
}): boolean {
  return post.approvalStatus === 'approved' && Boolean(post.approvalMaterialHash) &&
    post.approvalMaterialHash === approvalMaterialHash(post);
}

/** Threads/repeats are deliberately unaccepted under approval until per-dispatch acceptance. */
export function isApprovalModeSupported(post: ApprovalMaterial & { childrenPost?: unknown[] }): boolean {
  const settings = json(post.settings, {});
  const firstComment = settings && typeof settings === 'object' && 'firstComment' in settings && settings.firstComment;
  return !post.parentPostId && !post.intervalInDays && !(post.childrenPost?.length) && !firstComment &&
    !/\(post:[a-zA-Z0-9_-]+\)/.test(post.content || '');
}
