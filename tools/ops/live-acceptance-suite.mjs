#!/usr/bin/env node
/**
 * Losa247 Studio — Executable Live Provider Acceptance Suite (L01–L13)
 *
 * Security invariants:
 * - Never prints, logs, or writes raw credentials, cookies, or access tokens.
 * - Read-only by default. Paid AI calls require `--confirm-paid`.
 * - External Facebook publishing requires `--confirm-publish` plus an already-approved
 *   package review ID (`LOSA247_APPROVED_REVIEW_ID`) and target integration ID (`LOSA247_META_INTEGRATION_ID`).
 * - Never fabricates PASS from mock responses; unconfigured or gated scenarios record BLOCKED/SKIPPED.
 *
 * Usage:
 *   LOSA247_BASE_URL=https://autofa.losa247.vn \
 *   LOSA247_COOKIE="auth=...; csrf_token=..." \
 *   LOSA247_CSRF_TOKEN="..." \
 *   node tools/ops/live-acceptance-suite.mjs [--mode=read-only|full] [--confirm-paid] [--confirm-publish] [--out=report.json]
 */

import { writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';

const args = new Set(process.argv.slice(2));
const modeArg = process.argv.slice(2).find((a) => a.startsWith('--mode='))?.split('=')[1] || 'read-only';
const outPath = process.argv.slice(2).find((a) => a.startsWith('--out='))?.split('=')[1] || null;
const confirmPaid = args.has('--confirm-paid');
const confirmPublish = args.has('--confirm-publish');

const baseUrl = (process.env.LOSA247_BASE_URL || '').replace(/\/$/, '');
const cookie = process.env.LOSA247_COOKIE || '';
const csrfToken = process.env.LOSA247_CSRF_TOKEN || '';

const results = [];

function record(id, name, status, detail = {}) {
  const sanitized = JSON.parse(
    JSON.stringify(detail, (key, value) => {
      if (/token|secret|key|password|cookie|authorization/i.test(key)) return '[REDACTED]';
      if (typeof value === 'string' && /EAA[A-Za-z0-9_-]{10,}|sk-or-v1-[A-Za-z0-9]{10,}/.test(value)) {
        return '[REDACTED]';
      }
      return value;
    }),
  );
  results.push({ id, name, status, timestamp: new Date().toISOString(), ...sanitized });
}

async function api(path, init = {}) {
  const headers = new Headers(init.headers || {});
  if (cookie) headers.set('Cookie', cookie);
  if (csrfToken && init.method && init.method !== 'GET') headers.set('x-csrf-token', csrfToken);
  if (init.body && !headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}/api${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json };
}

async function main() {
  if (!baseUrl) {
    console.error('LOSA247_BASE_URL is required (e.g. https://autofa.losa247.vn).');
    process.exitCode = 2;
    return;
  }

  // Preflight readiness
  const health = await fetch(`${baseUrl}/api/health/ready`, { signal: AbortSignal.timeout(10_000) })
    .then(async (r) => ({ ok: r.ok, status: r.status }))
    .catch((err) => ({ ok: false, status: 0, error: String(err?.message || err) }));

  if (!health.ok) {
    record('PREFLIGHT', 'Production health readiness', 'FAIL', health);
    emitReport();
    process.exitCode = 1;
    return;
  }

  if (!cookie) {
    for (const [id, name] of [
      ['L01', 'Google OAuth connection'],
      ['L02', 'Google Picker and authorized Drive import'],
      ['L03', 'Original image and video upload to managed Drive'],
      ['L04', 'Private preview, byte verification and download'],
      ['L05', 'Drive revoke, reconnect and failure reconciliation'],
      ['L06', 'OpenRouter text generation with verified context'],
      ['L07', 'OpenRouter text-to-image with managed Drive storage'],
      ['L08', 'Human, AI and hybrid production workflows'],
      ['L09', 'Meta User Token and Page Token verification'],
      ['L10', 'Authorized Page discovery and read-only synchronization'],
      ['L11', 'Target-approved Facebook Page publishing'],
      ['L12', 'Remote publication receipt and performance metrics'],
      ['L13', 'Performance-to-learning-to-brief workflow'],
    ]) {
      record(id, name, 'BLOCKED', { reason: 'Authenticated operator session (LOSA247_COOKIE) not provided.' });
    }
    emitReport();
    return;
  }

  // L01 — Google OAuth connection & managed root status
  const driveStatus = await api('/settings/storage/drive/connection');
  if (!driveStatus.ok) {
    record('L01', 'Google OAuth connection', 'FAIL', { httpStatus: driveStatus.status });
  } else if (!driveStatus.json?.configured || !driveStatus.json?.accountEmail) {
    record('L01', 'Google OAuth connection', 'BLOCKED', {
      configured: Boolean(driveStatus.json?.configured),
      connected: Boolean(driveStatus.json?.accountEmail),
      rootAccess: driveStatus.json?.rootAccess ?? 'UNVERIFIED',
    });
  } else {
    record('L01', 'Google OAuth connection', driveStatus.json.rootAccess === 'WRITABLE' ? 'PASS' : 'BLOCKED', {
      rootAccess: driveStatus.json.rootAccess,
      managedUploadReady: Boolean(driveStatus.json.managedUploadReady),
      managedFoldersReady: Boolean(driveStatus.json.managedFoldersReady),
      pickerConfigured: Boolean(driveStatus.json.pickerConfigured),
    });
  }

  // L02 — Google Picker config & Drive import readiness
  const picker = await api('/settings/storage/drive/picker/config');
  record(
    'L02',
    'Google Picker and authorized Drive import',
    picker.ok && picker.json?.developerKey && picker.json?.appId && picker.json?.rootId ? 'PASS' : 'BLOCKED',
    { httpStatus: picker.status, hasRootId: Boolean(picker.json?.rootId) },
  );

  // L03 & L04 — Managed Drive upload availability & byte verification check
  const uploadAvail = await api('/files/drive-uploads/availability');
  record(
    'L03',
    'Original image and video upload to managed Drive',
    uploadAvail.ok && uploadAvail.json?.ready ? 'READY_FOR_UPLOAD_PROBE' : 'BLOCKED',
    { enabled: Boolean(uploadAvail.json?.enabled), ready: Boolean(uploadAvail.json?.ready) },
  );
  record(
    'L04',
    'Private preview, byte verification and download',
    uploadAvail.ok && uploadAvail.json?.ready ? 'READY_FOR_BYTE_PROBE' : 'BLOCKED',
    { note: 'Execute authenticated GET /files/drive-uploads/originals/:id after L03 upload and assert SHA-256.' },
  );
  record('L05', 'Drive revoke, reconnect and failure reconciliation', 'MANUAL_OPERATOR_STEP', {
    endpointDisconnect: 'DELETE /settings/storage/drive/connection',
    endpointReconnect: 'POST /settings/storage/drive/oauth/start',
    endpointReconcile: 'PUT /files/drive-uploads/:commandId/reconcile',
  });

  // L06 & L07 — OpenRouter text & text-to-image readiness
  const aiModels = await api('/content-drafts/ai-models');
  const aiCatalog = await api('/content-drafts/ai-models/catalog');
  if (!aiModels.ok || !aiModels.json?.credentialConfigured) {
    record('L06', 'OpenRouter text generation with verified context', 'BLOCKED', {
      httpStatus: aiModels.status,
      credentialConfigured: Boolean(aiModels.json?.credentialConfigured),
    });
    record('L07', 'OpenRouter text-to-image with managed Drive storage', 'BLOCKED', {
      credentialConfigured: Boolean(aiModels.json?.credentialConfigured),
      imageAvailable: Boolean(aiModels.json?.imageAvailable),
    });
  } else if (!confirmPaid || modeArg !== 'full') {
    record('L06', 'OpenRouter text generation with verified context', 'SKIPPED_REQUIRES_CONFIRMATION', {
      textModel: aiModels.json.textModel,
      budgetConfigured: Boolean(aiModels.json.budgetConfigured),
      catalogSource: aiCatalog.json?.source ?? null,
      hint: 'Pass --mode=full --confirm-paid to execute a bounded text call.',
    });
    record('L07', 'OpenRouter text-to-image with managed Drive storage', 'SKIPPED_REQUIRES_CONFIRMATION', {
      imageModel: aiModels.json.imageModel,
      imageAvailable: Boolean(aiModels.json.imageAvailable),
      hint: 'Pass --mode=full --confirm-paid to execute a bounded text-to-image call.',
    });
  } else {
    const draftRes = await api('/content-drafts', {
      method: 'POST',
      body: JSON.stringify({
        commandId: `l06-draft-${randomUUID().slice(0, 12)}`,
        content: 'Live acceptance draft for Losa247 Studio.',
      }),
    });
    if (!draftRes.ok || !draftRes.json?.id) {
      record('L06', 'OpenRouter text generation with verified context', 'FAIL', { httpStatus: draftRes.status });
    } else {
      const suggestRes = await api(`/content-drafts/${encodeURIComponent(draftRes.json.id)}/ai-suggestions`, {
        method: 'POST',
        body: JSON.stringify({
          commandId: `l06-text-${randomUUID().slice(0, 12)}`,
          revision: draftRes.json.revision,
          task: 'AI_REFINE',
          instructions: 'Rewrite concisely in Vietnamese for internal QA verification.',
        }),
      });
      record('L06', 'OpenRouter text generation with verified context', suggestRes.ok && suggestRes.json?.status === 'SETTLED' ? 'PASS' : 'FAIL', {
        httpStatus: suggestRes.status,
        executionId: suggestRes.json?.id ?? null,
        status: suggestRes.json?.status ?? null,
        actualModel: suggestRes.json?.actualModel ?? null,
        costUsd: suggestRes.json?.costUsd ?? null,
      });
    }

    const imgRes = await api('/content-drafts/ai-images', {
      method: 'POST',
      body: JSON.stringify({
        commandId: `l07-img-${randomUUID().slice(0, 12)}`,
        prompt: 'Minimal clean geometric studio workspace illustration in indigo and white.',
        aspectRatio: '1:1',
        resolution: '1K',
        format: 'png',
      }),
    });
    record('L07', 'OpenRouter text-to-image with managed Drive storage', imgRes.ok && imgRes.json?.status === 'SETTLED' ? 'PASS' : 'FAIL', {
      httpStatus: imgRes.status,
      executionId: imgRes.json?.id ?? null,
      status: imgRes.json?.status ?? null,
      outcomeCode: imgRes.json?.outcomeCode ?? null,
      costUsd: imgRes.json?.costUsd ?? null,
    });
  }

  // L08 — Human, AI and hybrid production queues check
  const queues = await Promise.all(
    ['ALL', 'HUMAN', 'AI', 'HYBRID', 'PACKAGE', 'CHANGES_REQUESTED'].map(async (q) => {
      const r = await api(`/content-drafts/reviews?queue=${q}`);
      return { queue: q, ok: r.ok, count: Array.isArray(r.json?.items) ? r.json.items.length : null };
    }),
  );
  record('L08', 'Human, AI and hybrid production workflows', queues.every((q) => q.ok) ? 'PASS' : 'FAIL', { queues });

  // L09 & L10 — Meta Facebook token verification & read-only Page sync
  const integrations = await api('/integrations/list');
  const fbPages = (integrations.json?.integrations || []).filter((i) => i.identifier === 'facebook' && !i.disabled);
  const targetIntegrationId = process.env.LOSA247_META_INTEGRATION_ID || fbPages[0]?.id || null;

  if (!targetIntegrationId) {
    record('L09', 'Meta User Token and Page Token verification', 'BLOCKED', {
      reason: 'No connected Facebook Page integration found. Connect via Integration Center OAuth or Admin Token panel.',
    });
    record('L10', 'Authorized Page discovery and read-only synchronization', 'BLOCKED', {
      reason: 'Requires connected Facebook Page integration.',
    });
  } else {
    const verifyRes = await api(`/integrations/meta/${encodeURIComponent(targetIntegrationId)}/verify`, { method: 'POST' });
    record('L09', 'Meta User Token and Page Token verification', verifyRes.ok && verifyRes.json?.ok ? 'PASS' : 'FAIL', {
      httpStatus: verifyRes.status,
      status: verifyRes.json?.status ?? null,
      capabilities: verifyRes.json?.capabilities ?? null,
      expiresAt: verifyRes.json?.expiresAt ?? null,
    });

    const syncRes = await api(`/integrations/meta/${encodeURIComponent(targetIntegrationId)}/read-only-sync`, { method: 'POST' });
    record('L10', 'Authorized Page discovery and read-only synchronization', syncRes.ok && syncRes.json?.ok ? 'PASS' : 'FAIL', {
      httpStatus: syncRes.status,
      postCount: syncRes.json?.postCount ?? null,
      insightsAvailable: Boolean(syncRes.json?.insightsAvailable),
    });
  }

  // L11, L12, L13 — Controlled Facebook Page publishing, metrics sync & learning-to-brief
  const approvedDraftId = process.env.LOSA247_APPROVED_DRAFT_ID || '';
  const approvedReviewId = process.env.LOSA247_APPROVED_REVIEW_ID || '';

  if (!confirmPublish || modeArg !== 'full' || !targetIntegrationId || !approvedDraftId || !approvedReviewId) {
    record('L11', 'Target-approved Facebook Page publishing', 'SKIPPED_REQUIRES_CONFIRMATION', {
      hint: 'Requires --mode=full --confirm-publish plus LOSA247_META_INTEGRATION_ID, LOSA247_APPROVED_DRAFT_ID, LOSA247_APPROVED_REVIEW_ID.',
    });
    record('L12', 'Remote publication receipt and performance metrics', 'SKIPPED_REQUIRES_CONFIRMATION', {
      hint: 'Executes automatically after L11 produces a PROVIDER_VERIFIED receipt.',
    });
    record('L13', 'Performance-to-learning-to-brief workflow', 'SKIPPED_REQUIRES_CONFIRMATION', {
      hint: 'Creates a ContentBrief linked to the observed L12 published review receipt.',
    });
  } else {
    const pubRes = await api(
      `/integrations/meta/drafts/${encodeURIComponent(approvedDraftId)}/reviews/${encodeURIComponent(approvedReviewId)}/publish`,
      {
        method: 'POST',
        body: JSON.stringify({
          integrationId: targetIntegrationId,
          commandId: `l11-pub-${randomUUID().slice(0, 12)}`,
          confirmPublish: true,
        }),
      },
    );
    const pubOk = pubRes.ok && pubRes.json?.receipt?.status === 'PROVIDER_VERIFIED';
    record('L11', 'Target-approved Facebook Page publishing', pubOk ? 'PASS' : 'FAIL', {
      httpStatus: pubRes.status,
      receiptStatus: pubRes.json?.receipt?.status ?? null,
      remotePostId: pubRes.json?.receipt?.remotePostId ?? null,
    });

    if (pubOk) {
      const metricsRes = await api(
        `/integrations/meta/drafts/${encodeURIComponent(approvedDraftId)}/reviews/${encodeURIComponent(approvedReviewId)}/metrics/sync`,
        { method: 'POST' },
      );
      record('L12', 'Remote publication receipt and performance metrics', metricsRes.ok ? 'PASS' : 'FAIL', {
        httpStatus: metricsRes.status,
        metrics: metricsRes.json?.receipt?.metrics ?? null,
      });

      const briefRes = await api('/content-briefs', {
        method: 'POST',
        body: JSON.stringify({
          commandId: `l13-brief-${randomUUID().slice(0, 12)}`,
          title: 'Live Acceptance Performance Learning Brief',
          objective: 'Convert observed post metrics into next campaign brief.',
          instructions: 'Apply validated engagement takeaways to the next post.',
          itemIds: [],
          reviewIds: [approvedReviewId],
          performanceNotes: 'Observed live metrics captured via Meta Graph API.',
        }),
      });
      record('L13', 'Performance-to-learning-to-brief workflow', briefRes.ok && briefRes.json?.id ? 'PASS' : 'FAIL', {
        httpStatus: briefRes.status,
        briefId: briefRes.json?.id ?? null,
        evidenceDigest: briefRes.json?.id ? createHash('sha256').update(JSON.stringify(briefRes.json.evidence || [])).digest('hex') : null,
      });
    } else {
      record('L12', 'Remote publication receipt and performance metrics', 'BLOCKED', { reason: 'L11 did not produce PROVIDER_VERIFIED receipt.' });
      record('L13', 'Performance-to-learning-to-brief workflow', 'BLOCKED', { reason: 'Requires L11/L12 verified receipt.' });
    }
  }

  emitReport();
}

function emitReport() {
  const summary = {
    executedAt: new Date().toISOString(),
    mode: modeArg,
    confirmPaid,
    confirmPublish,
    baseUrl,
    counts: {
      pass: results.filter((r) => r.status === 'PASS').length,
      fail: results.filter((r) => r.status === 'FAIL').length,
      blocked: results.filter((r) => r.status === 'BLOCKED').length,
      skipped: results.filter((r) => r.status.startsWith('SKIPPED') || r.status.startsWith('READY') || r.status === 'MANUAL_OPERATOR_STEP').length,
    },
    scenarios: results,
  };
  const payload = JSON.stringify(summary, null, 2);
  if (outPath) writeFileSync(outPath, payload + '\n', 'utf8');
  console.log(payload);
  if (summary.counts.fail > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Acceptance runner failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
