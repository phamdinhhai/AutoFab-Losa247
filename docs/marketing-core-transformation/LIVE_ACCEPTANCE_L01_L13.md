# Live Provider Acceptance Runbook (L01–L13)

This runbook defines the executable acceptance scenarios for live Google Drive, Google Picker, OpenRouter, and Meta Facebook verification on an authorized production deployment.

## Acceptance State Model

Every capability progresses strictly through five evidence-backed states:

`OWNER_READY` → `CONFIGURED` → `CONNECTION_VERIFIED` → `LIVE_JOURNEY_ACCEPTED` → `PRODUCTION_READY`

Synthetic fixtures, unit tests, and mocked CI runs prove contract correctness only; they **never** advance a capability past `CONFIGURED` into `CONNECTION_VERIFIED` or `LIVE_JOURNEY_ACCEPTED`.

## Executable Harness

Run the redacted acceptance runner against an authorized live environment:

```bash
# 1. Read-only connection & readiness verification (safe default — zero paid calls, zero external publishing)
LOSA247_BASE_URL=https://<approved-hostname> \
LOSA247_COOKIE="auth=<session-cookie>; csrf_token=<csrf>" \
LOSA247_CSRF_TOKEN="<csrf>" \
node tools/ops/live-acceptance-suite.mjs --mode=read-only --out=live-acceptance-readonly.json

# 2. Full bounded live verification (ONLY after explicit owner authorization for bounded AI spend and test Page publish)
LOSA247_BASE_URL=https://<approved-hostname> \
LOSA247_COOKIE="auth=<session-cookie>; csrf_token=<csrf>" \
LOSA247_CSRF_TOKEN="<csrf>" \
LOSA247_META_INTEGRATION_ID="<connected-fb-integration-id>" \
LOSA247_APPROVED_DRAFT_ID="<approved-draft-id>" \
LOSA247_APPROVED_REVIEW_ID="<approved-package-review-id>" \
node tools/ops/live-acceptance-suite.mjs --mode=full --confirm-paid --confirm-publish --out=live-acceptance-full.json
```

## Scenario Matrix (L01–L13)

| ID | Scenario | Endpoints / UI Surfaces | Safety Gate | Current Engineering State |
|---|---|---|---|---|
| **L01** | Google OAuth connection | `POST /settings/storage/drive/oauth/start`, `oauth/complete`, `root/prepare`, `root/select`, `folders/initialize`, Integration Center & Drive Settings | Authorized pilot account & private My Drive root | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L02** | Google Picker and authorized Drive import | `GET /settings/storage/drive/picker/config`, `POST /files/drive-uploads/imports`, `PUT .../advance` (Settings + Studio Media Selector) | Verified writable root + Picker API Key + Project Number | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L03** | Original image and video upload to managed Drive | `POST /files/drive-uploads`, `PUT /files/drive-uploads/:commandId/chunk` | `DRIVE_MANAGED_UPLOAD_ENABLED=true` for pilot org | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L04** | Private preview, byte verification and download | `GET /files/drive-uploads/originals/:id`, `GET /content-drafts/:id/attachments/:fileId` | Authenticated org member + SHA-256 readback match | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L05** | Drive revoke, reconnect and failure reconciliation | `DELETE /settings/storage/drive/connection`, `POST .../oauth/start`, `PUT /files/drive-uploads/:commandId/reconcile` | Preserves customer Drive files; references stay fenced until reconnect | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L06** | OpenRouter text generation with verified context | `PUT /settings/ai/config/openrouter`, `POST .../test`, `PUT /settings/ai/budget`, `POST /content-drafts/:id/ai-suggestions` | Bounded OpenRouter key + org budget cap + `--confirm-paid` | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L07** | OpenRouter text-to-image with managed Drive storage | `POST /content-drafts/ai-images`, `POST /content-drafts/ai-executions/:id/reconcile-org` | Bounded key + verified Drive root + `--confirm-paid` | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L08** | Human, AI and hybrid production workflows | `GET /content-drafts/reviews?queue=ALL\|HUMAN\|AI\|HYBRID\|PACKAGE\|CHANGES_REQUESTED`, Studio component slots (TEXT + AI IMAGE) | Independent four-eyes reviewer enforcement | Hosted PG/browser verified (Drive-off); Live Drive+AI pending |
| **L09** | Meta User Token and Page Token verification | `POST /integrations/meta/token/verify`, `POST /integrations/meta/token/connect`, `POST /integrations/meta/:id/verify` | Admin `channels:manage`; redacted diagnostics only (zero raw token echo) | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L10** | Authorized Page discovery and read-only synchronization | `POST /integrations/meta/:id/read-only-sync` | Read-only Graph API v25.0 GET calls only; zero Page mutations | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L11** | Target-approved Facebook Page publishing | `POST /integrations/meta/drafts/:draftId/reviews/:reviewId/publish` | Approved final package + current revision + verified binary byte stream + `confirmPublish: true` + `--confirm-publish` | `OWNER_READY` · Implementation complete · Live pending explicit publish authorization |
| **L12** | Remote publication receipt and performance metrics | `POST /integrations/meta/drafts/:draftId/reviews/:reviewId/metrics/sync` | `PROVIDER_VERIFIED` receipt required; distinguishes `null` unavailable from `0` | `OWNER_READY` · Implementation complete · Live pending L11 |
| **L13** | Performance-to-learning-to-brief workflow | `POST /content-briefs` (`reviewIds` + `performanceNotes`), `POST /content-briefs/:id/draft` | Verified published receipt in same org | Implementation complete · Live pending L12 |
