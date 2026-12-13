#!/usr/bin/env node
/**
 * Losa247 Studio — Hardened Staged Live Acceptance Suite (L01–L13)
 *
 * Security & acceptance invariants (Phase V4):
 * 1. Separates connection readiness (`READINESS_ONLY`) from actual journey acceptance (`ACCEPTED`).
 * 2. Requires explicit `--stage=A|B|C|D|E|F` (no unrestricted full-suite invocation).
 * 3. Requires explicit organization identity (`LOSA247_ORG_ID`) and explicit Meta Page integration
 *    ID (`LOSA247_META_INTEGRATION_ID`); never implicitly selects the first connected Page.
 * 4. Requires stable authorized operation keys (`LOSA247_OP_KEY_*`) for paid AI and external
 *    publishing tests and checks existing settled/published receipts before invoking to prevent
 *    accidental duplicate charges or duplicate external posts on rerun.
 * 5. Fences L13 strictly on verified L12 remote metrics provenance.
 * 6. Validates full response material and provenance, not HTTP 2xx status alone.
 * 7. Uses strict 5-state classification: READINESS_ONLY | SKIPPED | BLOCKED | FAILED | ACCEPTED.
 * 8. Keeps cookies, CSRF tokens, API keys, and tokens out of shell history and reports:
 *    prefer `--session-file=/restricted/session.json` (mode 0600) or `--session-stdin`.
 *
 * Usage:
 *   node tools/ops/live-acceptance-suite.mjs \
 *     --stage=A \
 *     --base-url=https://autofa.losa247.vn \
 *     --org-id=<ORG_ID> \
 *     --session-file=/root/.losa247-session.json \
 *     [--meta-integration-id=<INTEGRATION_ID>] \
 *     [--confirm-paid] [--confirm-publish] \
 *     [--require-accepted] \
 *     [--out=stage-a-report.json]
 */

import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const VALID_STAGES = new Set(['A', 'B', 'C', 'D', 'E', 'F']);
const STATUS_SET = new Set(['READINESS_ONLY', 'SKIPPED', 'BLOCKED', 'FAILED', 'ACCEPTED']);

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, envName = '') => {
  const prefix = `--${name}=`;
  const hit = argv.find((a) => a.startsWith(prefix));
  if (hit) return hit.slice(prefix.length).trim();
  return envName ? (process.env[envName] || '').trim() : '';
};

const stage = opt('stage').toUpperCase();
const baseUrl = opt('base-url', 'LOSA247_BASE_URL').replace(/\/$/, '');
const expectedOrgId = opt('org-id', 'LOSA247_ORG_ID');
const targetIntegrationId = opt('meta-integration-id', 'LOSA247_META_INTEGRATION_ID');
const approvedDraftId = opt('approved-draft-id', 'LOSA247_APPROVED_DRAFT_ID');
const approvedReviewId = opt('approved-review-id', 'LOSA247_APPROVED_REVIEW_ID');
const sessionFile = opt('session-file', 'LOSA247_SESSION_FILE');
const outPath = opt('out');
const useStdinSession = flag('session-stdin');
const confirmPaid = flag('confirm-paid');
const confirmPublish = flag('confirm-publish');
const confirmDriveWrite = flag('confirm-drive-write');
const requireAccepted = flag('require-accepted');

const opKeyText = opt('op-key-text', 'LOSA247_OP_KEY_TEXT');
const opKeyImage = opt('op-key-image', 'LOSA247_OP_KEY_IMAGE');
const opKeyPublish = opt('op-key-publish', 'LOSA247_OP_KEY_PUBLISH');
const opKeyBrief = opt('op-key-brief', 'LOSA247_OP_KEY_BRIEF');
const opKeyDriveUpload = opt('op-key-drive-upload', 'LOSA247_OP_KEY_DRIVE_UPLOAD');

const OP_KEY_PATTERN = /^[A-Za-z0-9_-]{8,48}$/;
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const results = [];

function deterministicUuidV4(seed) {
  if (UUID_V4_PATTERN.test(seed)) return seed.toLowerCase();
  const h = createHash('sha256').update(`losa247-op:${seed}`).digest('hex');
  const variant = ((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}

function loadSessionAuth() {
  if (sessionFile) {
    const st = statSync(sessionFile);
    if (process.platform !== 'win32' && (st.mode & 0o077) !== 0) {
      throw new Error(`Session file ${sessionFile} must be mode 0600 (no group/world permissions).`);
    }
    const parsed = JSON.parse(readFileSync(sessionFile, 'utf8'));
    return {
      cookie: String(parsed.cookie || '').trim(),
      csrfToken: String(parsed.csrfToken || '').trim(),
    };
  }
  if (useStdinSession) {
    const raw = readFileSync(0, 'utf8').trim();
    const parsed = JSON.parse(raw || '{}');
    return {
      cookie: String(parsed.cookie || '').trim(),
      csrfToken: String(parsed.csrfToken || '').trim(),
    };
  }
  return {
    cookie: (process.env.LOSA247_COOKIE || '').trim(),
    csrfToken: (process.env.LOSA247_CSRF_TOKEN || '').trim(),
  };
}

function redact(value) {
  return JSON.parse(
    JSON.stringify(value, (key, v) => {
      if (/token|secret|key|password|cookie|authorization|csrf|session/i.test(key)) return '[REDACTED]';
      if (typeof v === 'string' && /EAA[A-Za-z0-9_-]{10,}|sk-or-v1-[A-Za-z0-9]{10,}|ya29\.[A-Za-z0-9_-]{10,}/.test(v)) {
        return '[REDACTED]';
      }
      return v;
    }),
  );
}

function record(id, name, kind, status, detail = {}) {
  if (!STATUS_SET.has(status)) throw new Error(`Invalid acceptance status: ${status}`);
  results.push({
    id,
    name,
    kind, // 'readiness' | 'journey'
    status,
    timestamp: new Date().toISOString(),
    ...redact(detail),
  });
}

let session = { cookie: '', csrfToken: '' };

async function api(path, init = {}) {
  const headers = new Headers(init.headers || {});
  if (session.cookie) headers.set('Cookie', session.cookie);
  if (session.csrfToken && init.method && init.method !== 'GET') {
    headers.set('x-csrf-token', session.csrfToken);
  }
  if (init.body && !headers.has('Content-Type') && !(init.body instanceof FormData) && !(init.body instanceof Uint8Array)) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}/api${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(45_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json, headers: res.headers };
}

async function verifyPreflightAndOrg() {
  const health = await fetch(`${baseUrl}/api/health/ready`, { signal: AbortSignal.timeout(10_000) })
    .then((r) => ({ ok: r.ok, status: r.status }))
    .catch((err) => ({ ok: false, status: 0, error: String(err?.message || err) }));

  if (!health.ok) {
    record('PREFLIGHT', 'Production health readiness', 'readiness', 'FAILED', health);
    return false;
  }
  record('PREFLIGHT', 'Production health readiness', 'readiness', 'READINESS_ONLY', { httpStatus: health.status });

  if (!session.cookie) {
    record('AUTH_SCOPE', 'Authenticated operator session & org scope', 'readiness', 'BLOCKED', {
      reason: 'Operator session not provided. Supply --session-file (mode 0600) or --session-stdin.',
    });
    return false;
  }
  if (!expectedOrgId) {
    record('AUTH_SCOPE', 'Authenticated operator session & org scope', 'readiness', 'BLOCKED', {
      reason: 'Explicit --org-id / LOSA247_ORG_ID is required to prevent wrong-tenant execution.',
    });
    return false;
  }

  const self = await api('/user/self');
  const actualOrgId = self.json?.orgId || self.json?.organizationId || null;
  if (!self.ok || !actualOrgId) {
    record('AUTH_SCOPE', 'Authenticated operator session & org scope', 'readiness', 'FAILED', {
      httpStatus: self.status,
      reason: 'Could not verify active authenticated session.',
    });
    return false;
  }
  if (actualOrgId !== expectedOrgId) {
    record('AUTH_SCOPE', 'Authenticated operator session & org scope', 'readiness', 'FAILED', {
      reason: 'Active session organization does not match explicit --org-id.',
      expectedOrgId,
      actualOrgId,
    });
    return false;
  }

  record('AUTH_SCOPE', 'Authenticated operator session & org scope', 'readiness', 'READINESS_ONLY', {
    verifiedOrgId: actualOrgId,
    productProfile: self.json?.productProfile ?? null,
  });
  return true;
}

async function runStageA() {
  const drive = await api('/settings/storage/drive/connection');
  record(
    'L01',
    'Google Drive OAuth & root readiness',
    'readiness',
    drive.ok && drive.json?.configured && drive.json?.accountEmail && drive.json?.rootAccess === 'WRITABLE'
      ? 'READINESS_ONLY'
      : 'BLOCKED',
    {
      httpStatus: drive.status,
      configured: Boolean(drive.json?.configured),
      connected: Boolean(drive.json?.accountEmail),
      rootAccess: drive.json?.rootAccess ?? 'UNVERIFIED',
      managedUploadReady: Boolean(drive.json?.managedUploadReady),
      managedFoldersReady: Boolean(drive.json?.managedFoldersReady),
      pickerConfigured: Boolean(drive.json?.pickerConfigured),
    },
  );

  const picker = await api('/settings/storage/drive/picker/config');
  record(
    'L02',
    'Google Picker configuration readiness',
    'readiness',
    picker.ok && picker.json?.developerKey && picker.json?.appId && picker.json?.rootId
      ? 'READINESS_ONLY'
      : 'BLOCKED',
    {
      httpStatus: picker.status,
      hasAppId: Boolean(picker.json?.appId),
      hasRootId: Boolean(picker.json?.rootId),
      cacheControl: picker.headers.get('cache-control') || null,
    },
  );

  const aiModels = await api('/content-drafts/ai-models');
  const aiCatalog = await api('/content-drafts/ai-models/catalog');
  record(
    'L06',
    'OpenRouter text configuration readiness',
    'readiness',
    aiModels.ok && aiModels.json?.credentialConfigured && aiModels.json?.textModel
      ? 'READINESS_ONLY'
      : 'BLOCKED',
    {
      httpStatus: aiModels.status,
      credentialConfigured: Boolean(aiModels.json?.credentialConfigured),
      budgetConfigured: Boolean(aiModels.json?.budgetConfigured),
      textModel: aiModels.json?.textModel ?? null,
      catalogCount: Array.isArray(aiCatalog.json?.models) ? aiCatalog.json.models.length : 0,
    },
  );

  record(
    'L07',
    'OpenRouter text-to-image configuration readiness',
    'readiness',
    aiModels.ok && aiModels.json?.credentialConfigured && aiModels.json?.imageAvailable
      ? 'READINESS_ONLY'
      : 'BLOCKED',
    {
      imageAvailable: Boolean(aiModels.json?.imageAvailable),
      imageModel: aiModels.json?.imageModel ?? null,
    },
  );

  if (!targetIntegrationId) {
    record('L09', 'Meta Page integration readiness', 'readiness', 'BLOCKED', {
      reason: 'Explicit --meta-integration-id / LOSA247_META_INTEGRATION_ID is required (no implicit first-Page selection).',
    });
  } else {
    const list = await api('/integrations/list');
    const match = (list.json?.integrations || []).find(
      (i) => i.id === targetIntegrationId && i.identifier === 'facebook' && !i.disabled,
    );
    record('L09', 'Meta Page integration readiness', 'readiness', match ? 'READINESS_ONLY' : 'BLOCKED', {
      integrationId: targetIntegrationId,
      found: Boolean(match),
      name: match?.name ?? null,
    });
  }
}

async function runStageB() {
  const drive = await api('/settings/storage/drive/connection');
  const l01Ok = Boolean(
    drive.ok &&
      drive.json?.configured &&
      drive.json?.accountEmail &&
      drive.json?.rootAccess === 'WRITABLE' &&
      drive.json?.managedFoldersReady,
  );
  record('L01', 'Google OAuth connection & managed root', 'journey', l01Ok ? 'ACCEPTED' : 'BLOCKED', {
    configured: Boolean(drive.json?.configured),
    connected: Boolean(drive.json?.accountEmail),
    rootAccess: drive.json?.rootAccess ?? 'UNVERIFIED',
    managedFoldersReady: Boolean(drive.json?.managedFoldersReady),
  });

  const picker = await api('/settings/storage/drive/picker/config');
  const pickerOk = Boolean(picker.ok && picker.json?.developerKey && picker.json?.appId && picker.json?.rootId);
  record('L02', 'Google Picker and authorized Drive import', 'journey', pickerOk ? 'READINESS_ONLY' : 'BLOCKED', {
    httpStatus: picker.status,
    hasRootId: Boolean(picker.json?.rootId),
    note: 'Complete interactive Google Picker selection in browser and record imported fileId + verified SHA-256 to mark L02 ACCEPTED.',
  });

  const avail = await api('/files/drive-uploads/availability');
  if (!avail.ok || !avail.json?.ready) {
    record('L03', 'Original image and video upload to managed Drive', 'journey', 'BLOCKED', {
      enabled: Boolean(avail.json?.enabled),
      ready: Boolean(avail.json?.ready),
    });
    record('L04', 'Private preview, byte verification and download', 'journey', 'BLOCKED', {
      reason: 'Requires L03 managed Drive upload readiness.',
    });
  } else if (!confirmDriveWrite || !OP_KEY_PATTERN.test(opKeyDriveUpload)) {
    record('L03', 'Original image and video upload to managed Drive', 'journey', 'SKIPPED', {
      reason: 'Pass --confirm-drive-write and stable --op-key-drive-upload (8-48 chars) to execute managed Drive upload probe.',
    });
    record('L04', 'Private preview, byte verification and download', 'journey', 'SKIPPED', {
      reason: 'Executes automatically against the L03 uploaded original.',
    });
  } else {
    // 1x1 valid PNG binary (67 bytes) for deterministic non-destructive byte custody verification
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const expectedSha = createHash('sha256').update(pngBytes).digest('hex');
    const uploadCmdId = deterministicUuidV4(`l03:${opKeyDriveUpload}`);
    const initRes = await api('/files/drive-uploads', {
      method: 'POST',
      body: JSON.stringify({
        commandId: uploadCmdId,
        name: `losa247-v4-probe-${opKeyDriveUpload}.png`,
        mime: 'image/png',
        size: pngBytes.length,
        sha256: expectedSha,
      }),
    });
    if (!initRes.ok || !initRes.json?.commandId) {
      record('L03', 'Original image and video upload to managed Drive', 'journey', 'FAILED', {
        httpStatus: initRes.status,
        code: initRes.json?.code ?? null,
      });
      record('L04', 'Private preview, byte verification and download', 'journey', 'BLOCKED', {
        reason: 'L03 upload initiation failed.',
      });
    } else {
      let uploadState = initRes.json;
      let chunkHttpStatus = initRes.status;
      if (uploadState.status !== 'READY_VERIFIED') {
        const chunkRes = await api(
          `/files/drive-uploads/${encodeURIComponent(uploadCmdId)}/chunk?offset=${Number(uploadState.nextByte || 0)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: new Uint8Array(pngBytes.subarray(Number(uploadState.nextByte || 0))),
          },
        );
        chunkHttpStatus = chunkRes.status;
        uploadState = chunkRes.json || {};
      }
      const fileId = uploadState?.fileId || null;
      const l03Ok = Boolean(uploadState?.status === 'READY_VERIFIED' && fileId);
      record('L03', 'Original image and video upload to managed Drive', 'journey', l03Ok ? 'ACCEPTED' : 'FAILED', {
        httpStatus: chunkHttpStatus,
        uploadStatus: uploadState?.status ?? null,
        fileId,
        expectedSha256: expectedSha,
        byteLength: pngBytes.length,
      });

      if (l03Ok) {
        const dlRes = await fetch(`${baseUrl}/api/files/drive-uploads/originals/${encodeURIComponent(fileId)}`, {
          headers: { Cookie: session.cookie },
          signal: AbortSignal.timeout(30_000),
        });
        const dlBuf = dlRes.ok ? Buffer.from(await dlRes.arrayBuffer()) : Buffer.alloc(0);
        const dlSha = dlBuf.length ? createHash('sha256').update(dlBuf).digest('hex') : null;
        const cacheControl = dlRes.headers.get('cache-control') || '';
        const l04Ok =
          dlRes.ok &&
          dlSha === expectedSha &&
          dlBuf.length === pngBytes.length &&
          cacheControl.includes('private') &&
          cacheControl.includes('no-store');
        record('L04', 'Private preview, byte verification and download', 'journey', l04Ok ? 'ACCEPTED' : 'FAILED', {
          httpStatus: dlRes.status,
          bytesMatched: dlBuf.length === pngBytes.length,
          sha256Matched: dlSha === expectedSha,
          cacheControl,
        });
      } else {
        record('L04', 'Private preview, byte verification and download', 'journey', 'BLOCKED', {
          reason: 'L03 upload did not reach READY_VERIFIED.',
        });
      }
    }
  }

  record('L05', 'Drive revoke, reconnect and failure reconciliation', 'journey', 'SKIPPED', {
    reason: 'Controlled interactive revoke/reconnect operator scenario — execute via Drive Settings UI to avoid disrupting active uploads.',
  });
}

async function runStageC() {
  const aiModels = await api('/content-drafts/ai-models');
  if (!aiModels.ok || !aiModels.json?.credentialConfigured) {
    record('L06', 'OpenRouter text generation with verified context', 'journey', 'BLOCKED', {
      reason: 'OpenRouter credential not configured for this organization.',
    });
    record('L07', 'OpenRouter text-to-image with managed Drive storage', 'journey', 'BLOCKED', {
      reason: 'OpenRouter credential not configured for this organization.',
    });
  } else if (!confirmPaid || !OP_KEY_PATTERN.test(opKeyText) || !OP_KEY_PATTERN.test(opKeyImage)) {
    record('L06', 'OpenRouter text generation with verified context', 'journey', 'SKIPPED', {
      reason: 'Requires --confirm-paid plus stable --op-key-text and --op-key-image (8-48 chars) to prevent accidental repeated paid calls.',
    });
    record('L07', 'OpenRouter text-to-image with managed Drive storage', 'journey', 'SKIPPED', {
      reason: 'Requires --confirm-paid plus stable --op-key-image (8-48 chars).',
    });
  } else {
    const draftCmd = `l06-draft-${opKeyText}`;
    const draftRes = await api('/content-drafts', {
      method: 'POST',
      body: JSON.stringify({
        commandId: draftCmd,
        content: 'Live acceptance draft for Losa247 Studio Stage C.',
      }),
    });
    if (!draftRes.ok || !draftRes.json?.id) {
      record('L06', 'OpenRouter text generation with verified context', 'journey', 'FAILED', {
        httpStatus: draftRes.status,
      });
    } else {
      const suggestRes = await api(`/content-drafts/${encodeURIComponent(draftRes.json.id)}/ai-suggestions`, {
        method: 'POST',
        body: JSON.stringify({
          commandId: `l06-text-${opKeyText}`,
          revision: draftRes.json.revision,
          task: 'AI_REFINE',
          instructions: 'Write a concise 2-sentence Vietnamese Facebook update for Losa247 internal QA.',
        }),
      });
      const textProvenanceOk = Boolean(
        suggestRes.ok &&
          suggestRes.json?.status === 'SETTLED' &&
          typeof suggestRes.json?.actualModel === 'string' &&
          suggestRes.json.actualModel.length > 0 &&
          typeof suggestRes.json?.candidateText === 'string' &&
          suggestRes.json.candidateText.trim().length > 0,
      );
      record('L06', 'OpenRouter text generation with verified context', 'journey', textProvenanceOk ? 'ACCEPTED' : 'FAILED', {
        httpStatus: suggestRes.status,
        executionId: suggestRes.json?.id ?? null,
        status: suggestRes.json?.status ?? null,
        actualModel: suggestRes.json?.actualModel ?? null,
        costUsd: suggestRes.json?.costUsd ?? null,
        hasCandidateText: Boolean(suggestRes.json?.candidateText?.trim()),
      });
    }

    const imgRes = await api('/content-drafts/ai-images', {
      method: 'POST',
      body: JSON.stringify({
        commandId: `l07-img-${opKeyImage}`,
        prompt: 'Clean minimal flat editorial illustration of a modern marketing calendar workspace in indigo and white.',
        aspectRatio: '1:1',
        resolution: '1K',
        format: 'png',
      }),
    });
    const imgOk = Boolean(
      imgRes.ok &&
        imgRes.json?.status === 'SETTLED' &&
        imgRes.json?.media?.id &&
        typeof imgRes.json?.actualModel === 'string',
    );
    record('L07', 'OpenRouter text-to-image with managed Drive storage', 'journey', imgOk ? 'ACCEPTED' : 'FAILED', {
      httpStatus: imgRes.status,
      executionId: imgRes.json?.id ?? null,
      status: imgRes.json?.status ?? null,
      actualModel: imgRes.json?.actualModel ?? null,
      costUsd: imgRes.json?.costUsd ?? null,
      mediaId: imgRes.json?.media?.id ?? null,
      outcomeCode: imgRes.json?.outcomeCode ?? null,
    });
  }

  const queues = await Promise.all(
    ['ALL', 'HUMAN', 'AI', 'HYBRID', 'PACKAGE', 'CHANGES_REQUESTED'].map(async (q) => {
      const r = await api(`/content-drafts/reviews?queue=${q}`);
      return { queue: q, ok: r.ok, count: Array.isArray(r.json?.items) ? r.json.items.length : null };
    }),
  );
  record(
    'L08',
    'Human, AI and hybrid production workflows',
    'readiness',
    queues.every((q) => q.ok) ? 'READINESS_ONLY' : 'FAILED',
    {
      queues,
      note: 'Review queues verified; complete full distinct-account Human/AI/Hybrid browser campaign to mark L08 ACCEPTED.',
    },
  );
}

async function runStageD() {
  if (!targetIntegrationId) {
    record('L09', 'Meta User Token and Page Token verification', 'journey', 'BLOCKED', {
      reason: 'Explicit --meta-integration-id / LOSA247_META_INTEGRATION_ID is required.',
    });
    record('L10', 'Authorized Page discovery and read-only synchronization', 'journey', 'BLOCKED', {
      reason: 'Requires explicit --meta-integration-id.',
    });
    return;
  }

  const verifyRes = await api(`/integrations/meta/${encodeURIComponent(targetIntegrationId)}/verify`, { method: 'POST' });
  const l09Ok = Boolean(verifyRes.ok && verifyRes.json?.ok && verifyRes.json?.pageId);
  record('L09', 'Meta User Token and Page Token verification', 'journey', l09Ok ? 'ACCEPTED' : 'FAILED', {
    httpStatus: verifyRes.status,
    integrationId: targetIntegrationId,
    pageId: verifyRes.json?.pageId ?? null,
    status: verifyRes.json?.status ?? null,
    capabilities: verifyRes.json?.capabilities ?? null,
    expiresAt: verifyRes.json?.expiresAt ?? null,
  });

  const syncRes = await api(`/integrations/meta/${encodeURIComponent(targetIntegrationId)}/read-only-sync`, { method: 'POST' });
  const l10Ok = Boolean(syncRes.ok && syncRes.json?.ok && typeof syncRes.json?.postCount === 'number');
  record('L10', 'Authorized Page discovery and read-only synchronization', 'journey', l10Ok ? 'ACCEPTED' : 'FAILED', {
    httpStatus: syncRes.status,
    integrationId: targetIntegrationId,
    postCount: syncRes.json?.postCount ?? null,
    insightsAvailable: Boolean(syncRes.json?.insightsAvailable),
  });
}

async function runStageE() {
  if (
    !confirmPublish ||
    !targetIntegrationId ||
    !approvedDraftId ||
    !approvedReviewId ||
    !OP_KEY_PATTERN.test(opKeyPublish)
  ) {
    record('L11', 'Target-approved Facebook Page publishing', 'journey', 'SKIPPED', {
      reason:
        'Requires --confirm-publish, explicit --meta-integration-id, --approved-draft-id, --approved-review-id, and stable --op-key-publish (8-48 chars).',
    });
    return;
  }

  // Pre-check existing review receipt to avoid accidental duplicate external publication on rerun
  const reviewsRes = await api(`/content-drafts/${encodeURIComponent(approvedDraftId)}/reviews?page=0`);
  const existing = (reviewsRes.json?.items || []).find((r) => r.id === approvedReviewId);
  if (existing?.receipt?.status === 'PROVIDER_VERIFIED' && existing?.receipt?.remotePostId) {
    record('L11', 'Target-approved Facebook Page publishing', 'journey', 'ACCEPTED', {
      reusedExistingVerifiedReceipt: true,
      receiptStatus: existing.receipt.status,
      remotePostId: existing.receipt.remotePostId,
      integrationId: targetIntegrationId,
    });
    return;
  }

  const pubRes = await api(
    `/integrations/meta/drafts/${encodeURIComponent(approvedDraftId)}/reviews/${encodeURIComponent(approvedReviewId)}/publish`,
    {
      method: 'POST',
      body: JSON.stringify({
        integrationIds: [targetIntegrationId],
        commandId: `l11-pub-${opKeyPublish}`,
        confirmPublish: true,
      }),
    },
  );
  const receipt = pubRes.json?.receipt;
  const pubOk = Boolean(pubRes.ok && receipt?.status === 'PROVIDER_VERIFIED' && receipt?.remotePostId);
  record('L11', 'Target-approved Facebook Page publishing', 'journey', pubOk ? 'ACCEPTED' : 'FAILED', {
    httpStatus: pubRes.status,
    integrationId: targetIntegrationId,
    receiptStatus: receipt?.status ?? null,
    remotePostId: receipt?.remotePostId ?? null,
    pageReceiptCount: Array.isArray(receipt?.pageReceipts) ? receipt.pageReceipts.length : 0,
  });
}

async function runStageF() {
  if (!approvedDraftId || !approvedReviewId || !OP_KEY_PATTERN.test(opKeyBrief)) {
    record('L12', 'Remote publication receipt and performance metrics', 'journey', 'SKIPPED', {
      reason: 'Requires --approved-draft-id, --approved-review-id, and stable --op-key-brief (8-48 chars).',
    });
    record('L13', 'Performance-to-learning-to-brief workflow', 'journey', 'BLOCKED', {
      reason: 'Fenced on verified L12 metrics provenance.',
    });
    return;
  }

  const metricsRes = await api(
    `/integrations/meta/drafts/${encodeURIComponent(approvedDraftId)}/reviews/${encodeURIComponent(approvedReviewId)}/metrics/sync`,
    { method: 'POST' },
  );
  const metrics = metricsRes.json?.receipt?.metrics ?? null;
  const receiptStatus = metricsRes.json?.receipt?.status ?? null;
  const l12Ok = Boolean(
    metricsRes.ok &&
      receiptStatus === 'PROVIDER_VERIFIED' &&
      metrics &&
      typeof metrics.capturedAt === 'string' &&
      metrics.capturedAt.length > 0,
  );
  record('L12', 'Remote publication receipt and performance metrics', 'journey', l12Ok ? 'ACCEPTED' : 'FAILED', {
    httpStatus: metricsRes.status,
    receiptStatus,
    capturedAt: metrics?.capturedAt ?? null,
    hasMetricsObject: Boolean(metrics),
  });

  if (!l12Ok) {
    record('L13', 'Performance-to-learning-to-brief workflow', 'journey', 'BLOCKED', {
      reason: 'L13 is strictly fenced on verified L12 remote metrics provenance.',
    });
    return;
  }

  const briefRes = await api('/content-briefs', {
    method: 'POST',
    body: JSON.stringify({
      commandId: `l13-brief-${opKeyBrief}`,
      title: `Live Acceptance Learning Brief (${opKeyBrief})`,
      objective: 'Convert verified Meta publication metrics into the next campaign content brief.',
      instructions: 'Apply validated engagement takeaways to the next post.',
      itemIds: [],
      reviewIds: [approvedReviewId],
      performanceNotes: `Captured verified metrics at ${metrics.capturedAt}.`,
    }),
  });
  const evidence = Array.isArray(briefRes.json?.evidence) ? briefRes.json.evidence : [];
  const hasLearningEvidence = evidence.some((e) => e.kind === 'PERFORMANCE_LEARNING' || e.reviewId === approvedReviewId);
  const l13Ok = Boolean(briefRes.ok && briefRes.json?.id && hasLearningEvidence);
  record('L13', 'Performance-to-learning-to-brief workflow', 'journey', l13Ok ? 'ACCEPTED' : 'FAILED', {
    httpStatus: briefRes.status,
    briefId: briefRes.json?.id ?? null,
    evidenceCount: evidence.length,
    hasLearningEvidence,
    evidenceDigest: briefRes.json?.id ? createHash('sha256').update(JSON.stringify(evidence)).digest('hex') : null,
  });
}

function emitReport() {
  const counts = {
    ACCEPTED: results.filter((r) => r.status === 'ACCEPTED').length,
    READINESS_ONLY: results.filter((r) => r.status === 'READINESS_ONLY').length,
    SKIPPED: results.filter((r) => r.status === 'SKIPPED').length,
    BLOCKED: results.filter((r) => r.status === 'BLOCKED').length,
    FAILED: results.filter((r) => r.status === 'FAILED').length,
  };
  const journeyScenarios = results.filter((r) => r.kind === 'journey');
  const stageAccepted =
    counts.FAILED === 0 &&
    counts.BLOCKED === 0 &&
    counts.SKIPPED === 0 &&
    journeyScenarios.length > 0 &&
    journeyScenarios.every((r) => r.status === 'ACCEPTED');

  const summary = {
    executedAt: new Date().toISOString(),
    stage,
    baseUrl,
    orgId: expectedOrgId || null,
    metaIntegrationId: targetIntegrationId || null,
    confirmPaid,
    confirmPublish,
    confirmDriveWrite,
    stageAccepted,
    counts,
    scenarios: results,
  };
  const payload = JSON.stringify(summary, null, 2);
  if (outPath) writeFileSync(outPath, payload + '\n', 'utf8');
  console.log(payload);

  if (counts.FAILED > 0 || (requireAccepted && !stageAccepted)) {
    process.exitCode = 1;
  }
}

async function main() {
  if (!VALID_STAGES.has(stage)) {
    console.error('Explicit --stage=A|B|C|D|E|F is required (unrestricted full-suite execution is disabled).');
    process.exitCode = 2;
    return;
  }
  if (!baseUrl) {
    console.error('--base-url / LOSA247_BASE_URL is required (e.g. https://autofa.losa247.vn).');
    process.exitCode = 2;
    return;
  }

  session = loadSessionAuth();
  const ok = await verifyPreflightAndOrg();
  if (!ok) {
    emitReport();
    return;
  }

  switch (stage) {
    case 'A':
      await runStageA();
      break;
    case 'B':
      await runStageB();
      break;
    case 'C':
      await runStageC();
      break;
    case 'D':
      await runStageD();
      break;
    case 'E':
      await runStageE();
      break;
    case 'F':
      await runStageF();
      break;
  }

  emitReport();
}

main().catch((err) => {
  console.error('Acceptance runner failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
